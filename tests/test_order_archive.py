"""Verifica a recuperação de pedido arquivado sem perder o registro comercial."""
import ast
from datetime import datetime, timezone
from pathlib import Path
import unittest
from types import SimpleNamespace
from financial_visibility import hide_industry_commissions

source=ast.parse(Path(__file__).resolve().parents[1].joinpath('server.py').read_text())
function=next(n for n in source.body if isinstance(n,ast.FunctionDef) and n.name=='restore_archived_order')
function.decorator_list=[]
sync_functions=[n for n in source.body if isinstance(n,ast.FunctionDef) and n.name in ('sync','sync_on_connection')]
for node in sync_functions: node.decorator_list=[]

class HTTPException(Exception):
    def __init__(self,status_code,detail):
        self.status_code=status_code
        self.detail=detail

def Header(*args,**kwargs): return None

class Cursor:
    def __init__(self,row=None): self.row=row
    def fetchone(self): return self.row
    def __iter__(self): return iter(())

class FakeCon:
    def __init__(self): self.queries=[]
    def execute(self,sql,params=None):
        self.queries.append((sql,params))
        if "SELECT payload FROM archived_entities" in sql:return Cursor(({'id':'p1','status':'Faturado','amount':53.55},))
        if "SELECT 1 FROM entities" in sql:return Cursor()
        return Cursor()

class FakeDB:
    def __init__(self,con): self.con=con
    def __enter__(self):return self.con
    def __exit__(self,*args):return False

namespace={'strategic_crm':SimpleNamespace(event=lambda *a:None,refresh_client=lambda *a:None,changed=lambda *a:None),'hide_industry_commissions':hide_industry_commissions,'HTTPException':HTTPException,'Header':Header,'Jsonb':lambda x:x,'Sync':object,'FINANCE_USERS':{'Ana Paula','Euler','Laís'},'admin_access':lambda user:user in ('Ana Paula','Marlene')}
exec(compile(ast.Module(body=[function,*sync_functions],type_ignores=[]),'<archive>','exec'),namespace)

class ArchiveCon(FakeCon):
    def execute(self,sql,params=None):
        self.queries.append((sql,params))
        if "SELECT payload FROM entities WHERE kind='order'" in sql:
            return Cursor(({'id':'p1','status':'Faturado','amount':53.55},))
        return Cursor()

class ArchiveTests(unittest.TestCase):
    def test_admin_delete_archives_order_without_removing_attachments(self):
        con=ArchiveCon();namespace['db']=lambda:FakeDB(con);namespace['auth']=lambda _: 'Ana Paula'
        change=type('Change',(),{'type':'delete_order','data':{'id':'p1'},'changeId':'delete-1'})()
        namespace['sync'](type('Sync',(),{'changes':[change]})(),'token')
        statements='\n'.join(sql for sql,_ in con.queries)
        self.assertIn("INSERT INTO archived_entities(kind,id,payload,reason)",statements)
        self.assertIn('DELETE FROM entities WHERE kind=%s AND id=%s',statements)
        self.assertNotIn('DELETE FROM order_attachments',statements)

    def test_other_user_cannot_delete_invoiced_order(self):
        con=ArchiveCon();namespace['db']=lambda:FakeDB(con);namespace['auth']=lambda _: 'Euler'
        change=type('Change',(),{'type':'delete_order','data':{'id':'p1'},'changeId':'delete-2'})()
        with self.assertRaises(HTTPException) as caught:
            namespace['sync'](type('Sync',(),{'changes':[change]})(),'token')
        self.assertEqual(caught.exception.status_code,403)
        self.assertFalse(any(sql.startswith('DELETE FROM entities') for sql,_ in con.queries))

    def test_admin_can_restore_order_without_deleting_attachments(self):
        con=FakeCon();namespace['db']=lambda:FakeDB(con);namespace['auth']=lambda _: 'Ana Paula'
        result=namespace['restore_archived_order']('p1','token')
        self.assertTrue(result['restored'])
        statements='\n'.join(sql for sql,_ in con.queries)
        self.assertIn("INSERT INTO entities(kind,id,payload)",statements)
        self.assertIn("DELETE FROM archived_entities",statements)
        self.assertNotIn("DELETE FROM order_attachments",statements)

    def test_marlene_can_restore_commercial_order(self):
        con=FakeCon();namespace['db']=lambda:FakeDB(con);namespace['auth']=lambda _: 'Marlene'
        self.assertTrue(namespace['restore_archived_order']('p1','token')['restored'])

    def test_other_user_cannot_restore(self):
        namespace['auth']=lambda _: 'Euler'
        with self.assertRaises(HTTPException) as caught:
            namespace['restore_archived_order']('p1','token')
        self.assertEqual(caught.exception.status_code,403)

