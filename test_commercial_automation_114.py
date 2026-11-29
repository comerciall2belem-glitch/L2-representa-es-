import unittest
from datetime import date, timedelta
from routine_alerts import Preferences, select_alerts

class CommercialAutomationTests(unittest.TestCase):
    def setUp(self):
        self.today = date(2026, 11, 29)
        self.clients = [{'id': 'a', 'name': 'A'}, {'id': 'b', 'name': 'B'}]
        self.orders = [
            {'clientId': c, 'status': 'Faturado', 'date': (self.today-timedelta(days=d)).isoformat(), 'amount': 100}
            for c,d in [('a',50),('b',70)]
        ]
    def test_reactivation_priority(self):
        rows, remaining = select_alerts(self.clients,self.orders,[],Preferences(),self.today)
        self.assertEqual([r['actionType'] for r in rows],['Reativação','Reposição'])
        self.assertEqual(rows[0]['priority'],'Alta')
    def test_latest_review(self):
        reviews = [{'clientId':'b','date':(self.today-timedelta(days=d)).isoformat()} for d in (30,1)]
        rows,_ = select_alerts(self.clients,self.orders,reviews,Preferences(),self.today)
        self.assertEqual([r['clientId'] for r in rows],['a'])
    def test_disabled(self):
        rows,_ = select_alerts(self.clients,self.orders,[],Preferences(enabled=False),self.today)
        self.assertEqual(rows,[])
    def test_no_history(self):
        rows,_ = select_alerts(self.clients,[],[],Preferences(),self.today)
        self.assertEqual(rows,[])
if __name__ == '__main__':
    unittest.main()
