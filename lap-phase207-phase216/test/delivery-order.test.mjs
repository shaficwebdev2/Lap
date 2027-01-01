import test from 'node:test';
import assert from 'node:assert/strict';
import { extractDeliveryOrderFields } from '../src/document-processing/delivery-order-extractor.mjs';
import { classifyDocument } from '../src/document-processing/classifier.mjs';

const byName = result => Object.fromEntries(result.fields.map(field => [field.field_name, field]));

test('delivery order extracts explicitly labelled values and preserves evidence', () => {
  const text = `DELIVERY ORDER\nIssued by (Carrier / Agent): Ocean Star Shipping Ltd.\nTo (Terminal / CFS / Warehouse): Mombasa Container Terminal\nD/O Number: DO-UG-2026-0081\nDate: 08 December 2026\nB/L Number: OSLMBS260081\nVessel / Voyage: MV Lake Victoria / 026E\nConsignee: Kampala Imports Ltd.\nRelease Cargo To (Trucker / Party): Nile Hauliers Ltd.\nMarks & Numbers: KIL/0081\nNo. of Packages: 120 cartons\nDescription of Goods: Ceramic tiles\nGross Weight: 18,450 KG\nPort of Discharge: Mombasa\nPlace of Delivery: Kampala ICD\nFree Time / Valid Until: 15 December 2026`;
  const result = extractDeliveryOrderFields({ pages: [{ pageNumber: 1, text, confidence: 0.93 }], ocrEngine: 'google_document_ai' });
  const f = byName(result);
  assert.equal(classifyDocument(text).type, 'delivery_order');
  assert.equal(f.delivery_order_number.value_json, 'DO-UG-2026-0081');
  assert.equal(f.issued_by.value_json, 'Ocean Star Shipping Ltd.');
  assert.equal(f.release_to_party.value_json, 'Nile Hauliers Ltd.');
  assert.equal(f.gross_weight.value_json, '18,450 KG');
  assert.equal(f.delivery_order_number.ocr_confidence, 0.93);
  assert.equal(f.delivery_order_number.extraction_confidence, null);
  assert.equal(f.delivery_order_number.confidence_status, 'uncalibrated');
  assert.ok(result.evidence.some(e => e.field_name === 'delivery_order_number' && e.source_text.includes('DO-UG-2026-0081')));
  assert.equal(result.requiresHumanReview, true);
});

test('delivery order does not invent values from the supplied blank template', () => {
  const text = `DELIVERY ORDER [ Company name / letterhead ]\nAn instruction authorizing a terminal or warehouse to release cargo to the named party.\nISSUED BY (CARRIER / AGENT) TO (TERMINAL / CFS / WAREHOUSE)\nD/O NUMBER DATE B/L NUMBER VESSEL / VOYAGE\nCONSIGNEE RELEASE CARGO TO (TRUCKER / PARTY)\nMARKS & NUMBERS NO. OF PACKAGES DESCRIPTION OF GOODS GROSS WEIGHT\nPORT OF DISCHARGE PLACE OF DELIVERY FREE TIME / VALID UNTIL\nPlease release the above cargo to the party named. All freight and terminal charges must be paid before release.`;
  const result = extractDeliveryOrderFields({ pages: [{ pageNumber: 1, text }] });
  const f = byName(result);
  assert.equal(classifyDocument(text).type, 'delivery_order');
  assert.equal(f.delivery_order_number.field_state, 'missing');
  assert.equal(f.consignee.field_state, 'missing');
  assert.equal(f.gross_weight.field_state, 'missing');
  assert.equal(result.evidence.length, 0);
  assert.equal(result.requiresHumanReview, true);
});

test('delivery order extracts container-shaped references without claiming check-digit validation', () => {
  const text = `DELIVERY ORDER\nRelease cargo to: Example Transport\nB/L Number: BL-100\nContainer: MSCU 1234567`;
  const f = byName(extractDeliveryOrderFields({ pages: [{ pageNumber: 2, text }] }));
  assert.deepEqual(f.container_numbers.value_json.map(x => x.container_number), ['MSCU1234567']);
  assert.ok(f.container_numbers.reason_codes.includes('ISO_6346_SHAPE_MATCH_ONLY_CHECK_DIGIT_NOT_VERIFIED'));
});
