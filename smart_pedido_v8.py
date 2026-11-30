"""Authenticated review and atomic recording through the native order service."""
import hashlib
import hmac
import json
import os
from datetime import date
from uuid import UUID

from fastapi import HTTPException
from psycopg.types.json import Jsonb
from pydantic import Field

import cpq
from commercial_tables import price_id, validate_table
from smart_pedido_v8_preflight import EXPECTED_BRANCH, EXPECTED_DB, EXPECTED_USER


class OrderLine(cpq.Line):
    saleUnit: str = Field(min_length=1, max_length=40)


class Draft(cpq.Strict):
    clientId: str = Field(min_length=1, max_length=128)
    priceTable: str = Field(pattern='^(PA|AP)$')
    channel: str = Field(pattern='^(B2B|VAREJO|REVENDA|ATACADO)$')
    paymentTerms: str = Field(pattern=r'^\d+(?:/\d+)*$', max_length=80)
    items: list[OrderLine] = Field(min_length=1, max_length=200)


class Confirmation(cpq.Strict):
    draft: Draft
    requestId: UUID
    review: str = Field(pattern='^[0-9a-f]{64}$')


def available():
    return (
        os.getenv('ENVIRONMENT') == 'homologacao'
        and os.getenv('RENDER_GIT_BRANCH') == EXPECTED_BRANCH
        and os.getenv('L2_EXPECTED_DATABASE') == EXPECTED_DB
    )


def enabled():
    return (
        available()
        and os.getenv('SMART_PEDIDO_OFICIAL_ATIVO') == 'true'
        and os.getenv('L2_SMART_CONTRACT_VALIDATED') == 'true'
        and os.getenv('L2_AUDIT_KEY_VERSION') == 'v1-homolog'
        and bool(os.getenv('L2_AUDIT_SIGNING_KEY', '').strip())
    )


def guard(con, *, official=True):
    if not (enabled() if official else available()):
        raise HTTPException(404, 'Smart Pedido indisponível')
    if con.execute('SELECT current_database(), current_user').fetchone() != (EXPECTED_DB, EXPECTED_USER):
        raise HTTPException(503, 'Ambiente Smart Pedido incompatível')


def calculate(con, user, draft):
    request = cpq.QuoteRequest(
        **draft.model_dump(exclude={'items'}), sellerResponsible=user,
        items=[cpq.Line(**line.model_dump(exclude={'saleUnit'})) for line in draft.items],
    )
    customer = cpq.get(con, 'client', draft.clientId)
    result = cpq.calculate(con, request, customer)
    for line, item in zip(draft.items, result['items']):
        table = validate_table(con, item, item['brand'], draft.priceTable)
        if table.get('effectiveDate') and date.fromisoformat(table['effectiveDate']) > cpq.now().date():
            raise HTTPException(422, f'Tabela ainda fora da vigência para {item["sku"]}')
        price = cpq.get(con, 'price', price_id(item))
        industry = cpq.get(con, 'industry', item['brand'])
        unit = price.get('saleUnit') or industry.get('saleUnit')
        pack = price.get('packSize', industry.get('packSize'))
        if not unit or line.saleUnit != unit or type(pack) is not int or pack < 1:
            raise HTTPException(422, f'Confira a unidade de venda e a embalagem de {item["sku"]}')
        if price.get('taxIncluded', table.get('taxIncluded')) is not True:
            raise HTTPException(422, f'Falta regra fiscal aplicável ao preço de {item["sku"]}')
        item.update(saleUnit=unit, packSize=pack, taxIncluded=True)
    for policy in result['policies'].values():
        if policy.get('freight') not in ('CIF', 'FOB'):
            raise HTTPException(422, 'Frete oficial pendente')
    return result


def sign(domain, payload):
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    message = (domain + '\n' + canonical).encode('utf-8')
    return hmac.new(os.environ['L2_AUDIT_SIGNING_KEY'].encode(), message, hashlib.sha256).hexdigest()


def record(con, user, data, sync_order):
    identifier = 'smart-v8-' + str(data.requestId)
    draft = data.draft.model_dump(mode='json')
    existing = con.execute(
        'SELECT vendedor_id, payload_json FROM smart_pedido_auditoria WHERE pedido_oficial_id=%s',
        (identifier,),
    ).fetchone()
    if existing:
        seller, payload = existing
        if seller != user or payload['draft'] != draft or not hmac.compare_digest(payload['review'], data.review):
            raise HTTPException(409, 'Identificador de confirmação já utilizado')
        return {'orderId': identifier}
    review = calculate(con, user, data.draft)
    if not hmac.compare_digest(sign('review', review), data.review):
        raise HTTPException(409, 'Preços ou condições mudaram. Revise novamente.')
    brands = list(review['policies'])
    order = {
        'id': identifier, 'clientId': data.draft.clientId, 'sellerResponsible': user,
        'date': cpq.now().date().isoformat(), 'status': 'Confirmado',
        'brand': brands[0] if len(brands) == 1 else 'Multimarcas',
        'priceTable': data.draft.priceTable, 'channel': data.draft.channel,
        'paymentTerms': data.draft.paymentTerms, 'items': review['items'],
        'freightByBrand': review['policies'],
    }
    sync_order(order)
    saved = cpq.get(con, 'order', identifier)
    expected_lines = [(i['tableId'], i['sku'], i['quantity'], i['unitPrice']) for i in review['items']]
    saved_lines = [(i['tableId'], i['sku'], i['quantity'], str(cpq.money(i['unitPrice']))) for i in saved['items']]
    if expected_lines != saved_lines or cpq.money(saved['amount']) != cpq.money(review['amount']):
        raise HTTPException(409, 'Pedido gravado difere da revisão. Operação revertida.')
    version = os.environ['L2_AUDIT_KEY_VERSION']
    payload = {
        'orderId': identifier, 'orderNumber': saved['orderNumber'], 'seller': user,
        'keyVersion': version, 'draft': draft, 'review': data.review,
        'commercial': review, 'createdAt': cpq.now().isoformat(),
    }
    con.execute(
        'INSERT INTO smart_pedido_auditoria '
        '(pedido_oficial_id,cliente_id,vendedor_id,industria_id,payload_json,assinatura_hmac,versao_chave) '
        'VALUES (%s,%s,%s,%s,%s,%s,%s)',
        (identifier, data.draft.clientId, user, order['brand'], Jsonb(payload), sign('audit', payload), version),
    )
    return {'orderId': identifier}


def read_photo(photo):
    import pymupdf
    from pdf_price_import import _OCR_LOCK, ocr_page

    limit = 5 * 1024 * 1024
    content = photo.file.read(limit + 1)
    if len(content) > limit or photo.content_type not in ('image/jpeg', 'image/png', 'image/webp'):
        raise HTTPException(422, 'Use foto JPG, PNG ou WebP de até 5 MB')
    image_type = {'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp'}[photo.content_type]
    try:
        with pymupdf.open(stream=content, filetype=image_type) as image:
            pdf = image.convert_to_pdf()
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(422, 'Não foi possível abrir a foto') from exc
    with _OCR_LOCK:
        return [text[:250] for text, confidence in ocr_page(pdf, 0)[:100] if confidence >= 0.55]
