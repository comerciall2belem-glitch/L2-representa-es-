import unittest

from finance_intake import parse_ofx, signed_message, suggest
import hashlib
import hmac


class FinanceIntakeTests(unittest.TestCase):
    def test_ocr_joined_words_and_review_fields(self):
        result = suggest('Fornecedor:TRUSS\nValortotal:R$1.480,00\nVencimento:16/12/2026', 'Ação Magazan')
        self.assertEqual(result['amount'], '1480.00')
        self.assertEqual(result['supplier'], 'TRUSS')
        self.assertEqual(result['due'], '2026-12-16')
        self.assertEqual(result['category'], 'Trade Marketing')

    def test_conflicting_values_and_invalid_date_require_manual_review(self):
        result = suggest('Valor total: R$ 120,00\nValor pago: R$ 110,00\nVencimento: 31/02/2026', '')
        self.assertEqual(result['amount'], '')
        self.assertEqual(result['due'], '')

    def test_ofx_reimports_have_the_same_identity(self):
        statement = b'<CURDEF>BRL<ACCTID>0001<BANKID>001'
        entry = b'<STMTTRN><DTPOSTED>20261204120000<TRNAMT>-120.50<FITID>abc</STMTTRN>'
        result = parse_ofx(statement + entry + entry)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]['value'], '-120.50')
        self.assertEqual(result[0]['date'], '2026-12-04')
        self.assertNotEqual(result[0]['id'], parse_ofx(statement.replace(b'0001', b'0002') + entry)[0]['id'])

    def test_signature_must_match_the_original_body(self):
        body = b'{"object":"whatsapp_business_account"}'
        signature = 'sha256=' + hmac.new(b'test-key', body, hashlib.sha256).hexdigest()
        self.assertTrue(signed_message(body, signature, 'test-key'))
        self.assertFalse(signed_message(body + b' ', signature, 'test-key'))
        self.assertFalse(signed_message(body, None, 'test-key'))
