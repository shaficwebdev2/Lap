import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCommercialInvoiceFields } from '../src/document-processing/commercial-invoice-extractor.mjs';

function extract(text) {
  return extractCommercialInvoiceFields({ pages: [{ pageNumber: 1, text }] });
}
function byName(result) { return Object.fromEntries(result.fields.map((field) => [field.field_name, field])); }

test('commercial invoice extractor handles European number formatting with exact cent arithmetic', () => {
  const result = extract([
    'INVOICE', 'Praxis Example GmbH Invoice No: INV-TEST-001',
    'Date: 15 April 2026', 'Due: 15 May 2026', 'Bill to:', 'Customer Example Ltd',
    'Subtotal: 1.234,56 EUR', 'Plus statutory VAT of 246,91 EUR.',
    'Less discount: -12,35 EUR', 'TOTAL: 1.469,12 EUR', 'Payment terms: Net 30 days',
  ].join('\n'));
  const fields = byName(result);
  assert.equal(fields.subtotal.value_json, '1234.56');
  assert.equal(fields.vat_amount.value_json, '246.91');
  assert.equal(fields.discount_amount.value_json, '12.35');
  assert.equal(fields.total.value_json, '1469.12');
  assert.equal(fields.subtotal_vat_treatment.value_json, 'excluded');
  assert.equal(result.arithmetic.status, 'pass');
});

test('commercial invoice extractor handles Swiss separators and negative credit-note amounts', () => {
  const result = extract([
    'CREDIT NOTE', 'Vendor Example AG Credit Note No: CN-2026-001',
    'Date: 12 January 2026', 'Bill to:', 'Buyer Example GmbH',
    'Net prices. Plus 20% VAT on the subtotal.', 'Subtotal: -1\'234.56 EUR', 'VAT (20%): -246.91 EUR', 'TOTAL: -1\'481.47 EUR',
  ].join('\n'));
  const fields = byName(result);
  assert.equal(fields.document_kind.value_json, 'credit_note');
  assert.equal(fields.invoice_number.value_json, 'CN-2026-001');
  assert.equal(fields.subtotal.value_json, '-1234.56');
  assert.equal(fields.vat_amount.value_json, '-246.91');
  assert.equal(fields.total.value_json, '-1481.47');
  assert.equal(result.arithmetic.status, 'pass');
});

test('VAT-included subtotal is not duplicated into the VAT amount field', () => {
  const result = extract([
    'Invoice No: INV-TEST-002', 'Vendor Example Ltd', 'All prices include 20% VAT.',
    'Subtotal (incl. VAT): EUR 120.00', 'Discount (5%): -EUR 5.00', 'TOTAL: EUR 115.00',
  ].join('\n'));
  const fields = byName(result);
  assert.equal(fields.subtotal.value_json, '120.00');
  assert.equal(fields.subtotal_vat_treatment.value_json, 'included');
  assert.equal(fields.vat_amount.field_state, 'missing');
  assert.equal(fields.vat_amount.value_json, null);
  assert.equal(result.arithmetic.status, 'pass');
});

test('multiple VAT rates are preserved as a breakdown and summed without losing source evidence', () => {
  const result = extract([
    'Invoice No: INV-TEST-003', 'Vendor Example Ltd', 'Subtotal: 1,000.00 EUR',
    'Plus statutory VAT as detailed below.', 'VAT (20%): 100.00 EUR', 'VAT (10%): 50.00 EUR',
    'Adjustment: -5.00 EUR', 'TOTAL: 1,145.00 EUR',
  ].join('\n'));
  const fields = byName(result);
  assert.equal(fields.vat_amount.value_json, '150.00');
  assert.deepEqual(fields.vat_rate.value_json, ['20%', '10%']);
  assert.deepEqual(fields.vat_breakdown.value_json, [
    { rate: '20%', amount: '100.00' }, { rate: '10%', amount: '50.00' },
  ]);
  assert.equal(result.evidence.filter((item) => item.field_name === 'vat_amount').length, 2);
  assert.equal(result.arithmetic.status, 'pass');
});

test('ambiguous VAT inclusion flags a total inconsistent with both plausible calculations', () => {
  const result = extract([
    'Invoice No: INV-TEST-004', 'Vendor Example Ltd', 'Subtotal: 100.00 EUR',
    'VAT (20%): 20.00 EUR', 'TOTAL: 125.00 EUR',
  ].join('\n'));
  assert.equal(result.arithmetic.status, 'warning');
  assert.equal(result.arithmetic.reason, 'TOTAL_MISMATCH_UNDER_ALL_SUPPORTED_VAT_TREATMENTS');
});

test('conditional payment terms are not silently applied as a discount', () => {
  const result = extract([
    'Invoice No: INV-TEST-005', 'Vendor Example Ltd', 'Net prices. Plus 20% VAT on the subtotal.',
    'Subtotal: 100.00 EUR', 'VAT (20%): 20.00 EUR', 'TOTAL: 120.00 EUR', 'Payment terms: 2/10 net 30',
  ].join('\n'));
  const fields = byName(result);
  assert.equal(fields.discount_amount.field_state, 'missing');
  assert.equal(fields.discount_amount.value_json, null);
  assert.equal(fields.payment_terms.value_json, '2/10 net 30');
  assert.equal(result.arithmetic.status, 'pass');
});

test('reverse-charge wording does not create an invented zero VAT amount', () => {
  const result = extract([
    'Invoice No: INV-TEST-006', 'Vendor Example Ltd', 'VAT reverse charge mechanism applies per Article 196.',
    'Subtotal: 100.00 EUR', 'TOTAL: 100.00 EUR',
  ].join('\n'));
  const fields = byName(result);
  assert.equal(fields.vat_amount.field_state, 'missing');
  assert.equal(fields.vat_amount.value_json, null);
  assert.equal(fields.subtotal_vat_treatment.value_json, 'unspecified');
  assert.equal(result.arithmetic.status, 'not_evaluated');
});

test('OCR invoice fields keep page confidence separate from correctness and retain evidence geometry', () => {
  const text = 'COMMERCIAL INVOICE\nExample Exporter Ltd Invoice No: INV-OCR-001\nBill to:\nExample Importer Ltd\nSubtotal: 100.00 EUR\nVAT (20%): 20.00 EUR\nThe total amount due is EUR 120.00';
  const result = extractCommercialInvoiceFields({
    pages: [{ pageNumber: 1, text, confidence: 0.93, blocks: [
      { text: 'Example Exporter Ltd Invoice No: INV-OCR-001', boundingBox: [0.1, 0.1, 0.8, 0.15] },
      { text: 'Bill to:\nExample Importer Ltd', boundingBox: [0.1, 0.2, 0.5, 0.3] },
      { text: 'Subtotal: 100.00 EUR', boundingBox: [0.1, 0.7, 0.6, 0.75] },
      { text: 'VAT (20%): 20.00 EUR', boundingBox: [0.1, 0.76, 0.6, 0.8] },
      { text: 'The total amount due is EUR 120.00', boundingBox: [0.1, 0.82, 0.6, 0.86] },
    ] }],
    ocrEngine: 'google_document_ai',
  });
  const invoiceNumber = result.fields.find((item) => item.field_name === 'invoice_number');
  assert.equal(invoiceNumber.ocr_confidence, 0.93);
  assert.equal(invoiceNumber.extraction_confidence, null);
  assert.equal(invoiceNumber.confidence_status, 'uncalibrated');
  assert.ok(invoiceNumber.reason_codes.includes('OCR_PAGE_CONFIDENCE_PROXY_NOT_FIELD_ACCURACY'));
  const evidence = result.evidence.find((item) => item.field_name === 'invoice_number');
  assert.deepEqual(evidence.bounding_box, [0.1, 0.1, 0.8, 0.15]);
  assert.equal(evidence.evidence_kind, 'ocr_text');
});

test('commercial invoice table line items preserve exact quantity, unit price, amount and source evidence', () => {
  const result = extractCommercialInvoiceFields({
    pages: [{ pageNumber: 1, text: 'Invoice No: INV-LINE-001\nSubtotal: 200.00 EUR\nVAT (20%): 40.00 EUR\nTotal amount due: 240.00 EUR' }],
    layoutPages: [{ pageNumber: 1, text: [
      'Description                         Qty       Unit Price      Amount',
      'Consulting hours — Senior Partner    2          100.00        200.00',
    ].join('\n') }],
  });
  const lineItems = result.fields.find((field) => field.field_name === 'line_items');
  assert.deepEqual(lineItems.value_json, [{
    description: 'Consulting hours — Senior Partner', quantity: 2,
    unit_price: '100.00', amount: '200.00', vat_treatment: 'unspecified', arithmetic_status: 'pass',
  }]);
  assert.equal(lineItems.validation_status, 'pass');
  assert.ok(result.evidence.some((item) => item.field_name === 'line_items' && item.source_text.includes('Consulting hours')));
});

test('paragraph line items retain explicit amounts but do not invent quantity or unit price', () => {
  const result = extractCommercialInvoiceFields({ pages: [{ pageNumber: 1, text: [
    'Invoice No: INV-LINE-002', 'For services rendered, we invoice as follows:',
    'For Security audit — annual review, we invoice 150.00 EUR.',
    'Travel expenses: 2 × 30.00 EUR = 60.00 EUR.',
    'Subtotal: 210.00 EUR', 'Net prices. Plus 20% VAT on the subtotal.',
    'VAT: 42.00 EUR', 'Total amount due: 252.00 EUR',
  ].join('\n') }] });
  const lineItems = result.fields.find((field) => field.field_name === 'line_items');
  assert.equal(lineItems.value_json.length, 2);
  assert.equal(lineItems.value_json[0].description, 'Security audit — annual review');
  assert.equal(lineItems.value_json[0].quantity, null);
  assert.equal(lineItems.value_json[0].unit_price, null);
  assert.equal(lineItems.value_json[0].amount, '150.00');
  assert.equal(lineItems.value_json[1].quantity, 2);
  assert.equal(lineItems.value_json[1].unit_price, '30.00');
  assert.equal(lineItems.validation_status, 'not_evaluated');
  assert.ok(lineItems.reason_codes.includes('LINE_ITEM_QUANTITY_OR_UNIT_PRICE_NOT_EXPLICITLY_PRINTED'));
});


test('paragraph invoice extraction joins a wrapped amount after EUR and does not shift subsequent line items',()=>{
 const result=extractCommercialInvoiceFields({pages:[{pageNumber:1,text:[
  'Invoice No: INV-LINE-003',
  'Emergency weekend support call: 10 × EUR -472.60 = EUR',
  '-4,726.00.',
  'For Annual subscription — enterprise tier, we invoice EUR',
  '43,466.40.',
  'Subtotal: 38,740.40 EUR',
  'Plus 20% VAT on the subtotal.',
  'VAT: 7,748.08 EUR',
  'TOTAL: 46,488.48 EUR',
 ].join('\n')}]});
 const items=result.fields.find(x=>x.field_name==='line_items').value_json;
 assert.equal(items.length,2);
 assert.deepEqual(items[0],{description:'Emergency weekend support call',quantity:10,unit_price:'-472.60',amount:'-4726.00',vat_treatment:'excluded',arithmetic_status:'pass'});
 assert.deepEqual(items[1],{description:'Annual subscription — enterprise tier',quantity:null,unit_price:null,amount:'43466.40',vat_treatment:'excluded',arithmetic_status:'not_evaluated'});
});


test('separate mixed-rate VAT wording marks invoice prices as VAT-excluded with source evidence',()=>{
 const result=extract('Invoice No: INV-MIXED-001\nSubtotal: 100.00 EUR\nStatutory VAT at mixed rates is applied, totalling 23.00 EUR.\nVAT: 23.00 EUR\nTOTAL: 123.00 EUR');
 const treatment=result.fields.find(x=>x.field_name==='subtotal_vat_treatment');
 assert.equal(treatment.value_json,'excluded');
 assert.ok(result.evidence.some(x=>x.field_name==='subtotal_vat_treatment'&&x.source_text.includes('Statutory VAT at mixed rates is applied')));
});


test('paragraph extraction joins wrapped currency-prefixed amounts and wrapped no-quantity invoice lines',()=>{
 const result=extractCommercialInvoiceFields({pages:[{pageNumber:1,text:[
  'Invoice No: INV-LINE-004',
  'Annual subscription — enterprise tier: 5 × EUR 1,003.40 =',
  'EUR 5,017.00.',
  'For Compliance audit preparation, we invoice',
  "48'112.90 EUR.",
  'Subtotal: 53,129.90 EUR',
  'Plus 20% VAT on the subtotal.',
  'VAT: 10,625.98 EUR',
  'TOTAL: 63,755.88 EUR',
 ].join('\n')}]});
 const items=result.fields.find(x=>x.field_name==='line_items').value_json;
 assert.equal(items.length,2);
 assert.equal(items[0].amount,'5017.00');assert.equal(items[0].quantity,5);
 assert.equal(items[1].description,'Compliance audit preparation');assert.equal(items[1].amount,'48112.90');assert.equal(items[1].quantity,null);
});
