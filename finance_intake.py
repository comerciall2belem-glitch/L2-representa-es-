"""Document review and bank reconciliation for the L2 office ledger."""
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import unicodedata
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Literal

import httpx
from fastapi import File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import PlainTextResponse, Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

LIMIT = 8 * 1024 * 1024
REVIEWERS = {'Laís', 'Euler'}
CATEGORIES = ('Escritório', 'Trade Marketing', 'Visitas e viagens', 'Serviços', 'Comissão de indústria', 'Outros')
DOCUMENT_COLUMNS = 'id, filename, sender, note, suggestion, state, ledger_id, created_at'
log = logging.getLogger(__name__)


def setup(con):
    con.execute("""
        CREATE TABLE IF NOT EXISTS finance_documents (
            id text PRIMARY KEY, digest text UNIQUE NOT NULL, filename text NOT NULL,
            media_type text NOT NULL, content bytea NOT NULL, sender text NOT NULL,
            note text NOT NULL, suggestion jsonb NOT NULL, state text NOT NULL DEFAULT 'pending',
            ledger_id text, created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    con.execute("""
        CREATE TABLE IF NOT EXISTS finance_bank_matches (
            bank_key text PRIMARY KEY, ledger_id text UNIQUE NOT NULL,
            matched_by text NOT NULL, movement jsonb NOT NULL, matched_at timestamptz NOT NULL DEFAULT now()
        )
    """)


def money_value(value):
    try:
        decimal = Decimal(str(value))
        if decimal.is_finite() and 0 < abs(decimal) <= 10_000_000_000 and decimal == decimal.quantize(Decimal('.01')):
            return decimal.quantize(Decimal('.01'))
    except (ValueError, InvalidOperation):
        pass
    raise ValueError('Valor inválido')


def fold(text):
    return unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode().lower()


def labeled_line(text, labels, pattern):
    return re.findall(r'(?im)^[ \t]*(?:' + labels + r')[ \t]*:?[ \t]*' + pattern, text)


def suggest(text, note):
    clean = fold(text)
    values = labeled_line(clean, r'valor[ \t]*(?:do[ \t]*documento|total(?:[ \t]*a[ \t]*pagar)?|a[ \t]*pagar|pago)|total[ \t]*a[ \t]*pagar|total',
                          r'(?:r\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?!\d)')
    amounts = set()
    for value in values:
        try:
            amount = money_value(value.replace('.', '').replace(',', '.'))
            if amount > 0:
                amounts.add(str(amount))
        except ValueError:
            continue
    suppliers = labeled_line(text, r'benefici[aá]rio|(?:nome do )?fornecedor|emitente|raz[aã]o social', r'([^\n]{2,160})')
    dates = labeled_line(clean, r'(?:data[ \t]*de[ \t]*)?vencimento', r'(\d{2}/\d{2}/\d{4}|\d{4}-\d{2}-\d{2})')
    valid_dates = set()
    for day in dates:
        try:
            valid_dates.add(date.fromisoformat('-'.join(reversed(day.split('/'))) if '/' in day else day).isoformat())
        except ValueError:
            continue
    context = fold(note + '\n' + text)
    category = next((category for pattern, category in (
        (r'\b(?:acao|campanha|pdv|magazan|promotora)\b', 'Trade Marketing'),
        (r'\b(?:combustivel|pedagio|estacionamento|hospedagem|uber)\b', 'Visitas e viagens'),
        (r'\b(?:papelaria|aluguel|escritorio)\b', 'Escritório'),
    ) if re.search(pattern, context)), '')
    return {'amount': next(iter(amounts)) if len(amounts) == 1 else '',
            'supplier': suppliers[0].strip() if len(suppliers) == 1 else '',
            'due': next(iter(valid_dates)) if len(valid_dates) == 1 else '',
            'category': category, 'evidenceFound': bool(text.strip())}


def file_type(content):
    if content.startswith(b'%PDF-'):
        return 'application/pdf', '.pdf'
    if content.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg', '.jpg'
    if content.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png', '.png'
    if content.startswith(b'RIFF') and content[8:12] == b'WEBP':
        return 'image/webp', '.webp'
    raise HTTPException(400, 'Envie um PDF ou uma foto JPG, PNG ou WebP')


def extract(content, media_type):
    import pymupdf
    from pdf_price_import import _OCR_LOCK, ocr_page

    with pymupdf.open(stream=content, filetype=media_type.split('/')[1]) as source:
        if source.needs_pass:
            raise ValueError('Documento protegido')
        if media_type != 'application/pdf':
            content = source.convert_to_pdf()
    with pymupdf.open(stream=content, filetype='pdf') as document:
        pages = []
        for index in range(min(len(document), 3)):
            page = document[index]
            text = page.get_text(sort=True)
            if len(text.strip()) < 24:
                with _OCR_LOCK:
                    text = '\n'.join(line for line, confidence in ocr_page(content, index) if confidence >= .65)
            pages.append(text)
    return '\n'.join(pages)


def store_document(db, actor, filename, content, note):
    if not content or len(content) > LIMIT:
        raise HTTPException(400, 'Envie um documento de até 8 MB')
    media_type, extension = file_type(content)
    filename = (Path(filename or '').stem.strip()[:130] or 'documento') + extension
    filename = re.sub(r'[\x00-\x1f\x7f]', '', filename)
    digest = hashlib.sha256(content).hexdigest()
    with db() as con:
        if con.execute('SELECT 1 FROM finance_documents WHERE digest=%s', (digest,)).fetchone():
            raise HTTPException(409, 'Este arquivo já foi recebido pelo financeiro')
    try:
        text = extract(content, media_type)
    except Exception:
        log.warning('Leitura de documento financeiro indisponível; arquivo preservado para conferência')
        text = ''
    with db() as con:
        row = con.execute("""
            INSERT INTO finance_documents(id,digest,filename,media_type,content,sender,note,suggestion)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(digest) DO NOTHING RETURNING id
        """, (secrets.token_hex(16), digest, filename, media_type, content, actor, note, Jsonb(suggest(text, note)))).fetchone()
        if not row:
            raise HTTPException(409, 'Este arquivo já foi recebido pelo financeiro')
        audit(con, actor, row[0], 'submitted')
    return {'id': row[0], 'state': 'pending'}


def audit(con, user, item_id, action):
    con.execute("INSERT INTO audit_log(username,kind,entity_id,action) VALUES(%s,'finance_document',%s,%s)",
                (user, item_id, action))


def ledger(con, ledger_id):
    row = con.execute("SELECT payload FROM entities WHERE kind='office_finance' AND id=%s FOR UPDATE", (ledger_id,)).fetchone()
    if not row:
        raise HTTPException(404, 'Lançamento não encontrado')
    return row[0]


class Review(BaseModel):
    action: Literal['expense', 'commission', 'attach', 'dismiss']
    amount: Decimal | None = None
    supplier: str = Field(default='', max_length=160)
    description: str = Field(default='', max_length=240)
    category: str = ''
    center: str = Field(default='', max_length=120)
    issue: date | None = None
    due: date | None = None
    ledger_id: str = Field(default='', max_length=128)
    settlement_id: str = Field(default='', max_length=128)


def new_entry(data, doc_id, user, created_at):
    try:
        amount = money_value(data.amount)
        if amount <= 0:
            raise ValueError
    except ValueError as exc:
        raise HTTPException(400, 'Informe um valor positivo com até duas casas decimais') from exc
    supplier, description = data.supplier.strip(), data.description.strip()
    if not supplier or not description or not data.issue:
        raise HTTPException(400, 'Informe contraparte, descrição e data do documento')
    commission = data.action == 'commission'
    category = 'Comissão de indústria' if commission else data.category
    if category not in CATEGORIES or (not commission and category == 'Comissão de indústria'):
        raise HTTPException(400, 'Selecione a categoria do lançamento')
    entry = {'id': 'documento:' + doc_id, 'Tipo': 'Receita' if commission else 'Despesa',
             'Situação': 'Previsto', 'Valor': str(amount), 'Data': data.issue.isoformat(),
             'Competência': data.issue.strftime('%Y-%m'), 'Vencimento': data.due.isoformat() if data.due else '',
             'Contraparte': supplier, 'Descrição': description, 'Categoria': category,
             'Grupo DRE': 'Receita operacional' if commission else 'Despesa operacional',
             'Centro de custo': data.center.strip(), 'Responsável': user,
             'createdAt': created_at.isoformat(), 'financialDocumentId': doc_id}
    if commission:
        entry['Marca/Indústria'] = supplier
    return entry


def strip_ofx(value, tag):
    found = re.findall(r'<'+tag+r'>\s*([^<\r\n]+)', value, re.I)
    return found[0].strip() if len(found) == 1 else ''


def parse_ofx(content):
    try:
        source = content.decode('utf-8-sig')
    except UnicodeDecodeError:
        source = content.decode('cp1252', errors='replace')
    currency = strip_ofx(source, 'CURDEF')
    account = strip_ofx(source, 'ACCTID')
    if currency.upper() != 'BRL' or not account:
        raise ValueError('Envie um OFX em BRL com uma única conta identificada')
    bank = strip_ofx(source, 'BANKID') or strip_ofx(source, 'ORG')
    transactions = {}
    for block in re.findall(r'<STMTTRN>(.*?)</STMTTRN>', source, re.S | re.I):
        ref, when = strip_ofx(block, 'FITID'), strip_ofx(block, 'DTPOSTED')[:8]
        try:
            day = date.fromisoformat(f'{when[:4]}-{when[4:6]}-{when[6:8]}')
            signed = money_value(strip_ofx(block, 'TRNAMT'))
        except ValueError:
            continue
        if not ref:
            continue
        key = hashlib.sha256(f'{bank}|{account}|{ref}'.encode()).hexdigest()
        movement = {'id': key, 'date': day.isoformat(), 'value': str(signed),
                    'memo': (strip_ofx(block, 'MEMO') or strip_ofx(block, 'NAME'))[:160]}
        if key in transactions and transactions[key] != movement:
            raise ValueError('Identificador repetido com movimentações diferentes no OFX')
        transactions[key] = movement
    if not transactions or len(transactions) > 2000:
        raise ValueError('O OFX deve conter de 1 a 2.000 movimentações válidas')
    return list(transactions.values())


def open_entries(con):
    return [r[0] for r in con.execute("""
        SELECT payload FROM entities WHERE kind='office_finance'
        AND payload->>'Situação'='Previsto'
        AND payload->>'Tipo' IN ('Receita','Despesa')
        ORDER BY updated_at DESC
    """)]


def liquidate(con, movement, ledger_id, user):
    entry = ledger(con, ledger_id)
    if entry.get('Situação') != 'Previsto':
        raise HTTPException(409, 'O lançamento já foi liquidado ou mudou de situação')
    try:
        amount = money_value(entry['Valor'])
    except (KeyError, ValueError) as exc:
        raise HTTPException(400, 'Confira o valor do lançamento') from exc
    signed = Decimal(movement['value'])
    expected = 'Receita' if signed > 0 else 'Despesa'
    if entry.get('Tipo') != expected or amount != abs(signed):
        raise HTTPException(400, 'O valor e o sentido da movimentação devem corresponder ao lançamento')
    inserted = con.execute("""
        INSERT INTO finance_bank_matches(bank_key,ledger_id,matched_by,movement) VALUES(%s,%s,%s,%s)
        ON CONFLICT DO NOTHING RETURNING bank_key
    """, (movement['id'], ledger_id, user, Jsonb(movement))).fetchone()
    if not inserted:
        raise HTTPException(409, 'Movimentação ou lançamento já conciliado')
    entry.update({'Situação': 'Pago/Recebido', 'Liquidação': movement['date']})
    con.execute("UPDATE entities SET payload=%s,updated_at=now() WHERE kind='office_finance' AND id=%s",
                (Jsonb(entry), ledger_id))
    con.execute("SELECT pg_notify('l2_records_changed','')")
    audit(con, user, ledger_id, 'bank_matched')


def install(app, db, auth, sectors_for):
    def access(header, financial=False):
        user = auth(header)
        sectors = sectors_for(user)
        if financial:
            if user not in REVIEWERS or 'finance' not in sectors:
                raise HTTPException(403, 'Acesso restrito ao financeiro da L2')
        elif not sectors & {'office', 'finance', 'commercial', 'routes', 'management'}:
            raise HTTPException(403, 'Perfil sem acesso ao envio de documentos')
        return user, sectors

    @app.post('/api/finance/intake')
    async def upload(file: UploadFile = File(...), note: str = Form(default='', max_length=300),
                     authorization: str | None = Header(default=None)):
        user, _ = access(authorization)
        content = await file.read(LIMIT + 1)
        return await run_in_threadpool(store_document, db, user, file.filename, content, note.strip())

    @app.get('/api/finance/intake')
    def queue(offset: int = Query(default=0, ge=0, le=1000000), authorization: str | None = Header(default=None)):
        user, _ = access(authorization, financial=True)
        with db() as con:
            rows = con.execute(f"""SELECT {DOCUMENT_COLUMNS} FROM finance_documents
                ORDER BY (state='pending') DESC, created_at DESC, id LIMIT 51 OFFSET %s""", (offset,)).fetchall()
            pending = con.execute("SELECT count(*) FROM finance_documents WHERE state='pending'").fetchone()[0]
        return {'pending': pending, 'canDismiss': user == 'Euler', 'categories': CATEGORIES,
                'hasMore': len(rows) > 50,
                'documents': [dict(zip(('id','filename','sender','note','suggestion','state','ledgerId','createdAt'), row))
                              for row in rows[:50]]}

    @app.get('/api/finance/intake/tasks')
    def review_tasks(authorization: str | None = Header(default=None)):
        access(authorization, financial=True)
        with db() as con:
            pending = con.execute("SELECT count(*) FROM finance_documents WHERE state='pending'").fetchone()[0]
            divergences = con.execute('''SELECT count(*) FROM entities WHERE kind='office_finance'
                AND coalesce(payload->>'commissionDifference', '0.00') NOT IN ('0.00','0')
                AND payload->>'Situação'='Previsto' ''').fetchone()[0]
        return {'pending': pending, 'divergences': divergences}

    @app.get('/api/finance/intake/{doc_id}/file')
    def download(doc_id: str, authorization: str | None = Header(default=None)):
        access(authorization, financial=True)
        with db() as con:
            row = con.execute('SELECT filename, media_type, content FROM finance_documents WHERE id=%s', (doc_id,)).fetchone()
        if not row:
            raise HTTPException(404, 'Documento não encontrado')
        from urllib.parse import quote
        return Response(row[2], media_type=row[1], headers={
            'Content-Disposition': "attachment; filename*=UTF-8''" + quote(row[0]),
            'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        })

    @app.post('/api/finance/intake/{doc_id}/review')
    def review(doc_id: str, data: Review, authorization: str | None = Header(default=None)):
        user, _ = access(authorization, financial=True)
        with db() as con:
            row = con.execute("SELECT state,created_at FROM finance_documents WHERE id=%s FOR UPDATE", (doc_id,)).fetchone()
            if not row:
                raise HTTPException(404, 'Documento não encontrado')
            if row[0] != 'pending':
                raise HTTPException(409, 'Documento já conferido')
            ledger_id = None
            if data.action == 'dismiss':
                if user != 'Euler':
                    raise HTTPException(403, 'Somente Euler pode arquivar documentos sem lançamento')
            elif data.action == 'attach':
                ledger(con, data.ledger_id)
                ledger_id = data.ledger_id
            else:
                entry = new_entry(data, doc_id, user, row[1])
                ledger_id = entry['id']
                if data.action == 'commission' and data.settlement_id:
                    source = con.execute("SELECT payload FROM entities WHERE kind='settlement' AND id=%s FOR UPDATE",
                                         (data.settlement_id,)).fetchone()
                    if not source:
                        raise HTTPException(404, 'Conciliação de referência não encontrada')
                    source = source[0]
                    if fold(source.get('brand', '')).strip() != fold(entry['Contraparte']):
                        raise HTTPException(400, 'A indústria deve corresponder à conciliação selecionada')
                    if con.execute("SELECT 1 FROM entities WHERE kind='office_finance' AND payload->>'commissionReference'=%s",
                                   (data.settlement_id,)).fetchone():
                        raise HTTPException(409, 'Esta comissão já tem um lançamento vinculado')
                    expected = Decimal(str(source['commissionDue']))
                    received = Decimal(str(source.get('commissionReceived') or 0))
                    if received:
                        raise HTTPException(409, 'Já houve recebimento nesta conciliação. Vincule o documento ao lançamento existente.')
                    entry.update(commissionReference=data.settlement_id, commissionExpected=str(expected),
                                 commissionDifference=str(Decimal(entry['Valor']) - expected))
                con.execute("INSERT INTO entities(kind,id,payload) VALUES('office_finance',%s,%s)",
                            (ledger_id, Jsonb(entry)))
                con.execute("SELECT pg_notify('l2_records_changed','')")
            state = 'dismissed' if data.action == 'dismiss' else 'reviewed'
            con.execute('UPDATE finance_documents SET state=%s,ledger_id=%s WHERE id=%s', (state, ledger_id, doc_id))
            audit(con, user, doc_id, data.action)
        return {'state': state, 'ledgerId': ledger_id}

    async def read_ofx(file):
        content = await file.read(2 * 1024 * 1024 + 1)
        if len(content) > 2 * 1024 * 1024:
            raise HTTPException(400, 'O limite do extrato OFX é 2 MB')
        try:
            return parse_ofx(content)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc

    @app.post('/api/finance/bank/preview')
    async def preview_ofx(file: UploadFile = File(...), authorization: str | None = Header(default=None)):
        access(authorization, financial=True)
        movements = await read_ofx(file)
        with db() as con:
            matched = {r[0] for r in con.execute("SELECT bank_key FROM finance_bank_matches WHERE bank_key=ANY(%s)",
                                                 ([movement['id'] for movement in movements],))}
            candidates = {}
            for entry in open_entries(con):
                try:
                    amount = money_value(entry.get('Valor'))
                except ValueError:
                    continue
                if entry['Tipo'] == 'Despesa':
                    amount = -amount
                candidates.setdefault(str(amount), []).append({
                    'id': entry['id'], 'description': entry.get('Descrição', ''), 'due': entry.get('Vencimento', '')})
        return [{'movement': movement, 'matched': movement['id'] in matched,
                 'candidates': candidates.get(movement['value'], [])} for movement in movements]

    @app.post('/api/finance/bank/match')
    async def match_ofx(file: UploadFile = File(...), movement_id: str = Form(...), ledger_id: str = Form(...),
                        authorization: str | None = Header(default=None)):
        user, _ = access(authorization, financial=True)
        movement = next((item for item in await read_ofx(file) if item['id'] == movement_id), None)
        if not movement:
            raise HTTPException(400, 'Movimentação não encontrada neste OFX')
        with db() as con:
            liquidate(con, movement, ledger_id, user)
        return {'ledgerId': ledger_id, 'state': 'matched'}

    install_whatsapp(app, db)


def whatsapp_config():
    keys = ('APP_SECRET', 'VERIFY_TOKEN', 'ACCESS_TOKEN', 'PHONE_NUMBER_ID', 'ALLOWED_SENDERS', 'API_VERSION')
    cfg = {key: os.getenv('L2_FINANCE_WA_' + key, '').strip() for key in keys}
    if not all(cfg.values()) or not re.fullmatch(r'v\d+\.\d+', cfg['API_VERSION']):
        raise HTTPException(503, 'Canal financeiro do WhatsApp não configurado')
    return cfg


async def fetch_media(client, cfg, media_id):
    if not re.fullmatch(r'\d{4,35}', media_id):
        raise HTTPException(400, 'Identificador de documento inválido')
    headers = {'Authorization': 'Bearer ' + cfg['ACCESS_TOKEN']}
    lookup = await client.get('https://graph.facebook.com/' + cfg['API_VERSION'] + '/' + media_id,
                              headers=headers, params={'phone_number_id': cfg['PHONE_NUMBER_ID']})
    lookup.raise_for_status()
    url = httpx.URL(lookup.json()['url'])
    if url.scheme != 'https' or url.host not in {'lookaside.fbsbx.com', 'lookaside.facebook.com'}:
        raise HTTPException(502, 'A origem do documento do WhatsApp é inválida')
    content = bytearray()
    async with client.stream('GET', url, headers=headers) as response:
        response.raise_for_status()
        async for chunk in response.aiter_bytes():
            content.extend(chunk)
            if len(content) > LIMIT:
                raise HTTPException(400, 'Documento do WhatsApp acima de 8 MB')
    return bytes(content)


def signed_message(raw, signature, secret):
    expected = 'sha256=' + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return bool(signature and re.fullmatch(r'sha256=[0-9a-f]{64}', signature) and hmac.compare_digest(expected, signature))


def install_whatsapp(app, db):
    @app.get('/api/finance/intake/whatsapp/webhook', response_class=PlainTextResponse)
    def verify(mode: str = Query('', alias='hub.mode'), token: str = Query('', alias='hub.verify_token'),
               challenge: str = Query('', alias='hub.challenge')):
        cfg = whatsapp_config()
        if mode != 'subscribe' or not hmac.compare_digest(token.encode(), cfg['VERIFY_TOKEN'].encode()):
            raise HTTPException(403, 'Verificação recusada')
        return challenge

    @app.post('/api/finance/intake/whatsapp/webhook')
    async def receive(request: Request, x_hub_signature_256: str | None = Header(default=None)):
        cfg = whatsapp_config()
        raw = bytearray()
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw) > 262144:
                raise HTTPException(413, 'Evento acima do limite')
        if not signed_message(raw, x_hub_signature_256, cfg['APP_SECRET']):
            raise HTTPException(403, 'Assinatura inválida')
        try:
            event = json.loads(raw)
        except ValueError as exc:
            raise HTTPException(400, 'Evento inválido') from exc
        if not isinstance(event, dict) or event.get('object') != 'whatsapp_business_account':
            return {'ok': True}
        allow = {number.strip() for number in cfg['ALLOWED_SENDERS'].split(',')}
        async with httpx.AsyncClient(timeout=12, follow_redirects=False) as client:
            for entry in event.get('entry', []):
                for change in entry.get('changes', []):
                    value = change.get('value', {})
                    if value.get('metadata', {}).get('phone_number_id') != cfg['PHONE_NUMBER_ID']:
                        continue
                    for message in value.get('messages', []):
                        sender, kind = message.get('from'), message.get('type')
                        if sender not in allow or kind not in {'image', 'document'}:
                            continue
                        media = message.get(kind, {})
                        try:
                            content = await fetch_media(client, cfg, media.get('id', ''))
                            await run_in_threadpool(store_document, db, 'WhatsApp autorizado',
                                                    media.get('filename') or 'documento', content,
                                                    str(media.get('caption', ''))[:300])
                        except HTTPException as exc:
                            if exc.status_code not in (400, 409):
                                raise
                        except (httpx.HTTPError, ValueError, KeyError) as exc:
                            raise HTTPException(502, 'Falha ao buscar documento do WhatsApp') from exc
        return {'ok': True}


def assign_invoice_followup(con, item, previous_stage):
    if item.get('stage') != 'Enviado à indústria' or previous_stage in {'Enviado à indústria', 'Confirmado pela indústria'}:
        return
    if con.execute("SELECT 1 FROM app_users WHERE username='Marlene' AND active").fetchone():
        item['owner'] = 'Marlene'
    if not item.get('due'):
        item['due'] = con.execute("SELECT (now() AT TIME ZONE 'America/Belem')::date + 2").fetchone()[0].isoformat()


def check_ledger_deletion(con, ledger_id):
    if (con.execute('SELECT 1 FROM finance_bank_matches WHERE ledger_id=%s', (ledger_id,)).fetchone()
            or con.execute('SELECT 1 FROM finance_documents WHERE ledger_id=%s', (ledger_id,)).fetchone()):
        raise HTTPException(409, 'Lançamento vinculado a documento ou extrato. Preserve-o para manter o histórico.')


def check_settlement_reference(con, settlement_id):
    if con.execute("""SELECT 1 FROM entities WHERE kind='office_finance' AND payload->>'commissionReference'=%s""",
                   (settlement_id,)).fetchone():
        raise HTTPException(409, 'Comissão confirmada pelo financeiro. Consulte o lançamento vinculado.')


def preserve_ledger_links(con, ledger_id, incoming, previous):
    protected = ('financialDocumentId', 'commissionReference', 'commissionExpected', 'commissionDifference')
    for key in protected:
        incoming.pop(key, None)
        if key in previous:
            incoming[key] = previous[key]
    if previous.get('commissionReference'):
        try:
            difference = money_value(incoming.get('Valor')) - Decimal(previous['commissionExpected'])
        except ValueError as exc:
            raise HTTPException(400, 'Confira o valor da comissão') from exc
        incoming['commissionDifference'] = str(difference)
        for key in ('Tipo', 'Contraparte', 'Marca/Indústria', 'Categoria'):
            incoming[key] = previous[key]
    if con.execute('SELECT 1 FROM finance_bank_matches WHERE ledger_id=%s', (ledger_id,)).fetchone():
        if any(str(incoming.get(key)) != str(previous.get(key))
               for key in ('Tipo', 'Valor', 'Situação', 'Liquidação')):
            raise HTTPException(409, 'Valor, situação e data da baixa estão vinculados ao extrato conciliado.')
