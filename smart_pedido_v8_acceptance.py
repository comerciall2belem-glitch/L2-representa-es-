"""Run native order checks against the isolated Render database, then roll back."""
from uuid import uuid4

from fastapi import HTTPException
from psycopg import errors, sql
from psycopg.types.json import Jsonb

import cpq
import smart_pedido_v8 as smart
import server


def main():
    with server.db() as con:
        smart.guard(con, official=False)
        cpq.lock(con)
        label = 'QA-SMART-' + uuid4().hex
        user = label + '-VENDEDOR'
        con.execute(
            "INSERT INTO app_users(username,password_hash,role,sectors,active) "
            "VALUES(%s,%s,'Vendedor',%s,true)",
            (user, server.password_hash(uuid4().hex), Jsonb(['commercial'])),
        )
        table = label + '|PA'
        client_id = label + '-CLIENTE'
        cpq.put(con, 'client', {'id': client_id, 'name': label, 'owner': user,
                                'state': 'PA', 'city': 'Belém', 'taxId': '11222333000181'})
        con.execute('INSERT INTO clientes(id,razao_social,documento) VALUES(%s,%s,%s)',
                    (client_id, label, '11222333000181'))
        cpq.put(con, 'industry', {'id': label, 'name': label, 'active': True, 'packSize': 2,
                                  'saleUnit': 'UN', 'minimumByState': {'PA': '100'}, 'freight': 'CIF',
                                  'paymentOptions': ['30']})
        cpq.put(con, 'price_table', {'id': table, 'brand': label, 'state': 'PA',
                                     'title': label, 'active': True, 'taxIncluded': True})
        cpq.put(con, 'price', {'id': table + '|QA', 'tableId': table, 'brand': label,
                               'state': 'PA', 'sku': 'QA', 'price': '100.00', 'description': label})
        draft = smart.Draft(clientId=client_id, priceTable='PA', channel='B2B',
                            paymentTerms='30', items=[{'brand': label, 'tableId': table, 'sku': 'QA',
                                                      'quantity': 2, 'saleUnit': 'UN'}])
        server.check_client_scope(con, user, client_id)

        def persist(order):
            server.sync_on_connection(con, server.Sync(changes=[
                server.Change(type='order', data=order, changeId=order['id'])
            ]), user, smart_creation=True)

        def check_rejected(operation, status):
            try:
                operation()
            except HTTPException as exc:
                if exc.status_code == status:
                    return
                raise
            raise AssertionError('Smart v8 acceptance: operação inválida foi aceita')

        check_rejected(lambda: server.check_client_scope(con, user, label + '-fora'), 403)
        bad_unit = draft.model_copy(update={'items': [draft.items[0].model_copy(update={'saleUnit': 'CX'})]})
        check_rejected(lambda: smart.calculate(con, user, bad_unit), 422)
        review = smart.calculate(con, user, draft)
        data = smart.Confirmation(draft=draft, requestId=uuid4(), review=smart.sign('review', review))
        tampered = data.model_copy(update={'review': '0' * 64})
        check_rejected(lambda: smart.record(con, user, tampered, persist), 409)
        result = smart.record(con, user, data, persist)
        identifier = result['orderId']
        assert smart.record(con, user, data, persist) == result
        order = cpq.get(con, 'order', identifier)
        assert order['clientId'] == client_id and order['amount'] == 200.0
        payload, signature = con.execute(
            'SELECT payload_json, assinatura_hmac FROM smart_pedido_auditoria WHERE pedido_oficial_id=%s',
            (identifier,),
        ).fetchone()
        assert smart.sign('audit', payload) == signature
        assert payload['orderNumber'] == order['orderNumber']
        for statement in (
            "UPDATE smart_pedido_auditoria SET versao_chave='QA' WHERE pedido_oficial_id=%s",
            "DELETE FROM smart_pedido_auditoria WHERE pedido_oficial_id=%s",
            "TRUNCATE smart_pedido_auditoria",
        ):
            try:
                with con.transaction():
                    con.execute(statement, (identifier,) if '%s' in statement else ())
            except (errors.ObjectNotInPrerequisiteState, errors.InsufficientPrivilege):
                continue
            raise AssertionError('Smart v8 acceptance: auditoria permitiu mutação')
        failed = data.model_copy(update={'requestId': uuid4()})
        failed_id = 'smart-v8-' + str(failed.requestId)

        def persist_before_audit_failure(order):
            persist(order)
            assert cpq.get(con, 'order', failed_id)['id'] == failed_id

        try:
            with con.transaction():
                con.execute(sql.SQL(
                    'ALTER TABLE smart_pedido_auditoria ADD CONSTRAINT smart_qa_reject '
                    'CHECK (pedido_oficial_id <> {}) NOT VALID'
                ).format(sql.Literal(failed_id)))
                smart.record(con, user, failed, persist_before_audit_failure)
        except errors.CheckViolation as exc:
            assert exc.diag.constraint_name == 'smart_qa_reject'
        else:
            raise AssertionError('Smart v8 acceptance: falha de auditoria não ocorreu')
        assert con.execute("SELECT 1 FROM entities WHERE kind='order' AND id=%s", (failed_id,)).fetchone() is None
        con.rollback()
    with server.db() as check:
        assert check.execute("SELECT 1 FROM entities WHERE kind='order' AND id=%s", (identifier,)).fetchone() is None
        assert check.execute('SELECT 1 FROM smart_pedido_auditoria WHERE pedido_oficial_id=%s',
                             (identifier,)).fetchone() is None
    print('Smart v8 QA: banco, carteira, unidade, revisão, pedido, HMAC, repetição, imutabilidade e rollback por falha de auditoria aprovados', flush=True)
