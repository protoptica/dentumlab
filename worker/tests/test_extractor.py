import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from extractor import validate, extract_text, parse_invoice_table, process
class ExtractionTests(unittest.TestCase):
    def test_rounding(self):
        result={'date':'2026-10-17','lines':[{'name':'A','quantity':'0.125','unit_price':100,'total':13}]}
        self.assertEqual(validate(result)['lines'][0]['total'],13)
        result['lines'][0]['total']=12
        with self.assertRaises(ValueError): validate(result)
    def test_payment_does_not_create_purchase(self):
        self.assertEqual(validate({'kind':'payment'})['kind'],'payment')
    def test_reject_float_money(self):
        with self.assertRaises(ValueError): validate({'date':'2026-10-17','lines':[{'quantity':'1','unit_price':1.1,'total':1}]})
    def test_pdf_text(self):
        from reportlab.pdfgen import canvas
        import io
        buf=io.BytesIO(); c=canvas.Canvas(buf); c.drawString(40,800,'Invoice 123 supplier Test quantity 10 price 25 total 250');c.save()
        data=extract_text(buf.getvalue());self.assertIn('Invoice 123',data['text']);self.assertTrue(data['pages'][0]['words'])
    def test_table_columns_preserve_quantity_price_and_wrapped_name(self):
        table=[['№','Товары (работы, услуги)','Кол-во','Ед.','Цена','Сумма'],
               ['1','Тит. основание Geo для Osstem SS Regular\nС позиционером, TiN Grade 5','2','шт','550,00','1 100,00']]
        line=parse_invoice_table(table,1)[0]
        self.assertEqual((line['quantity'],line['unit_price'],line['total']),('2',55000,110000))
        self.assertIn('Regular С позиционером',line['name'])
        table[1][4]='220,00'
        self.assertIsNone(parse_invoice_table(table,1))
    def test_verified_table_overrides_model_columns_and_packaging(self):
        from unittest.mock import patch
        class BadProvider:
            def parse(self,text):
                return {'kind':'invoice','date':'2026-11-23','delivery':0,'discount':0,
                        'lines':[{'name':'bad','quantity':'5','unit':'шт','unit_price':22000,'total':110000,'factor':'2','base_unit':'шт.'}]}
        raw={'text':'Итого: 1 100,00','pages':[], 'invoice_lines':[
            {'name':'Тит. основание Geo для Osstem SS Regular, G/H - 1,3 mm','quantity':'2','unit':'шт','unit_price':55000,'total':110000,'page':1}]}
        with patch('extractor.extract_text',return_value=raw):
            line=process(b'test',BadProvider())['lines'][0]
        self.assertEqual((line['quantity'],line['unit_price'],line['factor'],line['base_unit']),('2',55000,'1','шт.'))
    def test_incomplete_supplier_table_requires_review(self):
        from unittest.mock import patch
        from types import SimpleNamespace
        from contextlib import nullcontext
        text='Москвин Артем Валерьевич ИП\nВсего наименований 2, на сумму 1 100,00 RUB'
        table=[['№','Товары (работы, услуги)','Кол-во','Ед.','Цена','Сумма'],['1','Основание','2','шт','550,00','1 100,00']]
        page=SimpleNamespace(extract_text=lambda **kwargs:text,extract_words=lambda **kwargs:[],extract_tables=lambda:[table])
        with patch('extractor.pdfplumber.open',return_value=nullcontext(SimpleNamespace(pages=[page]))):
            with self.assertRaisesRegex(ValueError,'Не удалось однозначно прочитать таблицу'):
                extract_text(b'%PDF-test')
if __name__=='__main__': unittest.main()
