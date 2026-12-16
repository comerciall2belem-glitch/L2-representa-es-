from datetime import datetime, timezone
"""Números são atribuídos no servidor e permanecem estáveis em edições."""
import ast
from decimal import Decimal, InvalidOperation
from pathlib import Path
import re
import unittest
from types import SimpleNamespace
from access_policy import effective_sectors, attribute_order
from seller_commission import apply_seller_commission
from financial_visibility import hide_industry_commissions
import cpq
import monthly_goals

tree=ast.parse(Path(__file__).resolve().parents[1].joinpath('server.py').read_text())
functions=[node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name in ('sync','next_order_number')]
for node in functions: node.decorator_list=[]

class HTTPException(Exception):
    def __init__(self,status_code,detail):
        self.status_code=status_code
        self.detail=detail

class Cursor:
    def __init__(self,row=None,rows=()): self.row,self.rows=row,rows
    def fetchone(self): return self.row
    def __iter__(self): return iter(self.rows)

class FakeCon:
    def __init__(self): self.orders={};self.number=0;self.client_state='PA';self.catalog_price='35.52'
    def execute(self,sql,params=None):
        if sql.startswith('SELECT role,sectors FROM app_users WHERE username='):
            return Cursor(('Administradora', ['commercial', 'office']))
        if sql.startswith('SELECT role FROM app_users'):
            return Cursor(('Administradora' if params[0]=='Ana Paula' else 'Vendedor',))
        if sql.startswith('UPDATE order_counter SET value=value+1'):
            self.number+=1
            return Cursor((self.number,))
        if "SELECT payload FROM entities WHERE kind='client'" in sql:return Cursor(({'state':self.client_state},))
        if "SELECT payload FROM entities WHERE kind='price_table'" in sql:return Cursor(({'id':'Bruna Tavares|PA','brand':'Bruna Tavares','state':'PA','active':True},))
        if "SELECT payload FROM entities WHERE kind='price'" in sql:return Cursor(({'price':self.catalog_price},) if self.catalog_price is not None else None)
        if sql == 'SELECT payload FROM entities WHERE kind=%s AND id=%s' and params[0]=='order':
            return Cursor((self.orders[params[1]],) if params[1] in self.orders else None)
        if "SELECT payload FROM entities WHERE kind='order'" in sql:return Cursor((self.orders[params[0]],) if params[0] in self.orders else None)
        if "SELECT 1 FROM archived_entities WHERE kind='order'" in sql:return Cursor()
        if sql.startswith('INSERT INTO entities(kind,id,payload)'):
            self.orders[params[1]]=dict(params[2])
            return Cursor()
        if sql.startswith('SELECT payload FROM entities WHERE kind=%s ORDER BY'):
            return Cursor(rows=[(order,) for order in self.orders.values()] if params[0]=='order' else [])
        return Cursor()

class FakeDB:
    def __init__(self,con): self.con=con
    def __enter__(self):return self.con
    def __exit__(self,*args):return False

namespace={'strategic_crm':SimpleNamespace(event=lambda *a:None,refresh_client=lambda *a:None,changed=lambda *a:None),'datetime':datetime,'TZ':timezone.utc,'hide_industry_commissions':hide_industry_commissions,'apply_seller_commission':apply_seller_commission,'effective_sectors':effective_sectors,'attribute_order':attribute_order,'Sync':object,'Header':lambda *args,**kwargs:None,'HTTPException':HTTPException,
           'FINANCE_USERS':{'Ana Paula'},'Decimal':Decimal,'InvalidOperation':InvalidOperation,
           'normalize_uf':lambda value:value,'price_table_matches_client':lambda a,b:a==b or (a=='AP' and b=='PA'),
           'Jsonb':lambda value:value,'re':re,'project_order':lambda con,identifier,obj:None,
           'check_client_scope':lambda con,user,client_id:None,'scoped_rows':lambda con,kind,user:[row[0] for row in con.execute('SELECT payload FROM entities WHERE kind=%s ORDER BY updated_at,id',(kind,))]}
namespace['cpq']=cpq
namespace['monthly_goals']=monthly_goals
namespace['is_seller']=lambda con,user:False
exec(compile(ast.Module(body=functions,type_ignores=[]),'<order-numbering>','exec'),namespace)
commercial=ast.parse(Path(__file__).resolve().parents[1].joinpath('commercial_tables.py').read_text())
exec(compile(ast.Module(body=[node for node in commercial.body if isinstance(node,(ast.FunctionDef,ast.Assign))],type_ignores=[]),'<commercial-tables>','exec'),namespace)

class OrderNumberTests(unittest.TestCase):
    def test_new_orders_start_at_one_and_edit_keeps_number(self):
        con=FakeCon();namespace['db']=lambda:FakeDB(con);namespace['auth']=lambda token:'Ana Paula'
        for identifier in ('first','second'):
            data={'id':identifier,'clientId':'client','brand':'Bruna Tavares','priceTable':'PA',
                  'sellerResponsible':'Erika','items':[{'sku':'BBBL01B','quantity':2}],'orderNumber':999}
            change=type('Change',(),{'type':'order','data':data,'changeId':'change-'+identifier})()
            namespace['sync'](type('Sync',(),{'changes':[change]})(),'token')
        self.assertEqual([con.orders[key]['orderNumber'] for key in ('first','second')],[1,2])
        edited=dict(con.orders['first'],orderNumber=999,status='Pendente')
        change=type('Change',(),{'type':'order','data':edited,'changeId':'change-edit'})()
        namespace['sync'](type('Sync',(),{'changes':[change]})(),'token')
        self.assertEqual(con.orders['first']['orderNumber'],1)
        self.assertEqual(con.number,2)

    def test_amapa_can_use_para_without_changing_delivery_state(self):
        con=FakeCon();con.client_state='AP'
        namespace['db']=lambda:FakeDB(con);namespace['auth']=lambda token:'Ana Paula'
        states=[];original=namespace['validate_bella_order']
        namespace['validate_bella_order']=lambda con,obj,state,user,previous=None:states.append(state)
        try:
            data={'id':'ap-pa','clientId':'client','brand':'Bruna Tavares','priceTable':'PA','sellerResponsible':'Erika','items':[{'sku':'BBBL01B','quantity':2}]}
            change=type('Change',(),{'type':'order','data':data,'changeId':'change-ap-pa'})()
            namespace['sync'](type('Sync',(),{'changes':[change]})(),'token')
            self.assertEqual(con.orders['ap-pa']['clientState'],'AP')
            self.assertEqual(con.orders['ap-pa']['priceTable'],'PA')
            self.assertEqual(states,['AP'])
        finally:namespace['validate_bella_order']=original


    def test_faturamento_preserves_confirmed_snapshot_when_catalog_price_is_missing(self):
        con = FakeCon()
        namespace['db'] = lambda: FakeDB(con)
        namespace['auth'] = lambda token: 'Ana Paula'
        original = {
            'id': 'confirmed', 'clientId': 'client', 'brand': 'Bruna Tavares', 'priceTable': 'PA',
            'sellerResponsible': 'Erika', 'orderNumber': 122, 'status': 'Confirmado', 'amount': 71.04,
            'items': [{'brand': 'Bruna Tavares', 'sku': 'TESTE', 'quantity': 2, 'unitPrice': '35.52'}],
            'stageHistory': [{'stage': 'Confirmado', 'at': '2026-11-18T15:00:00Z'}],
        }
        con.orders['confirmed'] = original
        con.catalog_price = None
        change = SimpleNamespace(type='order', data={**original, 'status': 'Faturado'}, changeId='billing')
        namespace['sync'](SimpleNamespace(changes=[change]), 'token')
        saved = con.orders['confirmed']
        self.assertEqual(saved['status'], 'Faturado')
        self.assertEqual(saved['stageHistory'][-1]['stage'], 'Faturado')
        self.assertEqual(saved['orderNumber'], 122)
        self.assertEqual(saved['items'], original['items'])
        self.assertEqual(saved['amount'], original['amount'])
