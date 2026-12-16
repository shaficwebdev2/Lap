import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDocument, assessLanguage } from '../src/document-processing/classifier.mjs';
import { extractPdfPages, extractPdfText, extractPlainText } from '../src/document-processing/pdf-text.mjs';
import { createOcrProvider } from '../src/document-processing/ocr-provider.mjs';

const billText = 'BILL OF LADING Shipper: Example Export Ltd. Consignee: Example Import Ltd. Notify Party: Agent. Port of Loading: Shanghai. Port of Discharge: Mombasa. Goods description and container details.';

test('document classification identifies a clear bill of lading without pretending confidence is calibrated', () => {
  const result = classifyDocument(billText);
  assert.equal(result.type, 'bill_of_lading');
  assert.equal(result.confidence, null);
  assert.equal(result.calibrated, false);
});

test('ambiguous or short content remains unknown', () => {
  assert.equal(classifyDocument('random short text').type, 'unknown');
  assert.equal(classifyDocument('Invoice shipment bill of lading').type, 'unknown');
});

test('language assessment is conservative and does not equate Latin script with English', () => {
  assert.equal(assessLanguage('').status, 'unknown');
  assert.equal(assessLanguage('Это документ для перевозки груза и таможенного оформления').status, 'non_english_or_mixed');
  assert.equal(assessLanguage('Factura comercial para exportación de mercancías y transporte internacional').status, 'unknown');
  assert.equal(assessLanguage(billText).status, 'probable_english');
});

test('PDF extractor rejects invalid signatures before invoking an external process', async () => {
  await assert.rejects(extractPdfText(Buffer.from('not a pdf')), { message: 'PDF_SIGNATURE_INVALID' });
});

test('plain text extraction accepts only declared text formats and valid UTF-8', () => {
  assert.equal(extractPlainText(Buffer.from('a,b\n1,2'), 'text/csv'), 'a,b\n1,2');
  assert.throws(() => extractPlainText(Buffer.from([0xff]), 'text/csv'));
  assert.throws(() => extractPlainText(Buffer.from('<x/>'), 'application/pdf'), { message: 'UNSUPPORTED_TEXT_MEDIA_TYPE' });
});

test('OCR adapter validates provider result and page-level evidence shape', async () => {
  const provider = createOcrProvider({ name: 'test_ocr', recognize: async () => ({ text: 'recognized', pages: [{ pageNumber: 1, text: 'recognized', confidence: 0.91 }] }) });
  const result = await provider.recognizeDocument({ bytes: Buffer.from('image'), mediaType: 'image/png', tenantId: 'tenant', documentId: 'doc' });
  assert.equal(result.engine, 'test_ocr');
  assert.equal(result.pages[0].confidence, 0.91);
  const invalid = createOcrProvider({ name: 'bad_ocr', recognize: async () => ({ text: 'x', pages: [{ pageNumber: 0, text: 'x' }] }) });
  await assert.rejects(invalid.recognizeDocument({ bytes: Buffer.from('x'), mediaType: 'image/png', tenantId: 't', documentId: 'd' }), { message: 'OCR_PAGE_RESULT_INVALID' });
});

test('Google Document AI adapter exchanges a signed service-account assertion and maps page OCR confidence', async () => {
  const { generateKeyPairSync } = await import('node:crypto');
  const { createGoogleDocumentAiProvider } = await import('../src/document-processing/google-document-ai.mjs');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const account = JSON.stringify({ client_email: 'ocr-worker@example-project.iam.gserviceaccount.com', private_key: privateKey, token_uri: 'https://attacker.invalid/token' });
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'temporary-token', expires_in: 3600 }), { status: 200 });
    }
    return new Response(JSON.stringify({ document: {
      text: 'BILL OF LADING Shipper Consignee Notify Party Port of Loading Port of Discharge',
      pages: [{ paragraphs: [{ layout: { textAnchor: { textSegments: [{ startIndex: 0, endIndex: 15 }] }, boundingPoly: { normalizedVertices: [{ y: 0.2 }, { x: 0.7, y: 0.2 }, { x: 0.7, y: 0.3 }, { x: 0.1, y: 0.3 }] } } }], tokens: [
        { layout: { textAnchor: { textSegments: [{ startIndex: 0, endIndex: 4 }] }, confidence: 0.95 } },
      ] }],
    } }), { status: 200 });
  };
  const provider = createGoogleDocumentAiProvider({ env: {
    GOOGLE_DOCUMENT_AI_SERVICE_ACCOUNT_JSON: account,
    GOOGLE_DOCUMENT_AI_PROJECT_ID: 'example-project',
    GOOGLE_DOCUMENT_AI_LOCATION: 'eu',
    GOOGLE_DOCUMENT_AI_PROCESSOR_ID: 'abcdef12-1234',
  }, fetchImpl });
  const first = await provider.recognizeDocument({ bytes: Buffer.from('%PDF-1.7'), mediaType: 'application/pdf', tenantId: 'tenant', documentId: 'doc' });
  const second = await provider.recognizeDocument({ bytes: Buffer.from('%PDF-1.7'), mediaType: 'application/pdf', tenantId: 'tenant', documentId: 'doc' });
  assert.equal(first.engine, 'google_document_ai');
  assert.equal(first.pages[0].pageNumber, 1);
  assert.equal(first.pages[0].confidence, 0.95);
  assert.deepEqual(first.pages[0].blocks[0].boundingBox, [0, 0.2, 0.7, 0.3]);
  assert.equal(first.text.length > 0, true);
  assert.equal(second.engine, 'google_document_ai');
  assert.equal(calls.filter((call) => call.url === 'https://oauth2.googleapis.com/token').length, 1, 'token should be cached');
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token', 'token_uri from key JSON must not control outbound host');
  assert.match(calls[1].url, /^https:\/\/eu-documentai\.googleapis\.com\//);
  assert.equal(calls[1].options.headers.authorization, 'Bearer temporary-token');
});

test('Google Document AI provider remains disabled until all server-side settings exist', async () => {
  const { createGoogleDocumentAiProvider } = await import('../src/document-processing/google-document-ai.mjs');
  assert.equal(createGoogleDocumentAiProvider({ env: {} }), null);
});


test('PDF text extraction preserves page boundaries for source evidence', async () => {
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  const spawnImpl = () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stdin = new PassThrough();
    child.kill = () => {};
    queueMicrotask(() => { child.stdout.end(Buffer.from('BILL OF LADING\fPAGE TWO')); child.emit('close', 0); });
    return child;
  };
  const result = await extractPdfPages(Buffer.from('%PDF-1.7\nmock'), { spawnImpl });
  assert.equal(result.pages.length, 2);
  assert.equal(result.pages[1].pageNumber, 2);
  assert.match(result.text, /PAGE TWO/);
  assert.equal(await extractPdfText(Buffer.from('%PDF-1.7\nmock'), { spawnImpl }), result.text);
});


test('PDF page-count inspection reads bounded Poppler metadata', async () => {
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  const { getPdfPageCount } = await import('../src/document-processing/pdf-text.mjs');
  const spawnImpl = () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stdin = new PassThrough();
    child.kill = () => {};
    queueMicrotask(() => child.stdout.end(Buffer.from('Title: Sample\nPages:          17\n'), () => child.emit('close', 0)));
    return child;
  };
  assert.equal(await getPdfPageCount(Buffer.from('%PDF-1.7\nmock'), { spawnImpl }), 17);
});

import { extractBillOfLadingFields } from '../src/document-processing/bill-of-lading-extractor.mjs';

test('B/L extractor preserves evidence, separates master/house type, and never invents missing values', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 1, confidence: 0.96, text: [
    'MASTER BILL OF LADING', 'B/L No: ABCD123456', 'SHIPPER:', 'ACME EXPORTS LTD',
    'Consignee: UGANDA IMPORTS LTD', 'Port of Loading: Shanghai', 'Port of Discharge: Mombasa',
    'Container No: ABCU1234567', 'Gross Weight: 12,500 KGS',
  ].join('\n') }], ocrEngine: 'google_document_ai' });
  const byName = Object.fromEntries(result.fields.map((field) => [field.field_name, field]));
  assert.equal(byName.bill_of_lading_type.value_json, 'master');
  assert.equal(byName.bill_of_lading_number.value_json, 'ABCD123456');
  assert.equal(byName.shipper.value_json, 'ACME EXPORTS LTD');
  assert.equal(byName.consignee.value_json, 'UGANDA IMPORTS LTD');
  assert.equal(byName.notify_party.field_state, 'missing');
  assert.equal(byName.notify_party.value_json, null);
  assert.equal(byName.bill_of_lading_number.ocr_confidence, 0.96);
  assert.equal(byName.bill_of_lading_number.extraction_confidence, null);
  assert.equal(byName.bill_of_lading_number.confidence_status, 'uncalibrated');
  assert.equal(byName.bill_of_lading_number.review_required, true);
  assert.ok(result.evidence.some((item) => item.field_name === 'shipper' && item.page_number === 1 && item.source_text.includes('ACME EXPORTS')));
});

test('B/L extractor marks conflicting label values ambiguous and stores both evidence snippets', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 1, text: 'B/L No: FIRST123\nB/L No: SECOND456' }] });
  const field = result.fields.find((item) => item.field_name === 'bill_of_lading_number');
  assert.equal(field.field_state, 'ambiguous');
  assert.equal(field.value_json, null);
  assert.equal(field.conflict_status, 'possible');
  assert.equal(result.evidence.filter((item) => item.field_name === 'bill_of_lading_number').length, 2);
});

test('B/L extractor handles container list as a multi-value field without a false conflict', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 1, text: 'Container No: ABCU1234567, TGHU7654321' }] });
  const field = result.fields.find((item) => item.field_name === 'container_numbers');
  assert.equal(field.field_state, 'present');
  assert.deepEqual(field.value_json, ['ABCU1234567', 'TGHU7654321']);
  assert.equal(field.conflict_status, 'none');
});

test('B/L extractor distinguishes place of receipt from port of loading and flags weak OCR separately', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 2, confidence: 0.62, text: 'Place of Receipt: Inland Depot\nPort of Loading: Shanghai' }], ocrEngine: 'google_document_ai' });
  const fields = Object.fromEntries(result.fields.map((field) => [field.field_name, field]));
  assert.equal(fields.place_of_receipt.value_json, 'Inland Depot');
  assert.equal(fields.port_of_loading.value_json, 'Shanghai');
  assert.equal(fields.place_of_receipt.ocr_confidence, 0.62);
  assert.equal(fields.place_of_receipt.extraction_confidence, null);
  assert.ok(fields.place_of_receipt.reason_codes.includes('LOW_OCR_PAGE_CONFIDENCE'));
  assert.equal(result.evidence.find((item) => item.field_name === 'place_of_receipt').evidence_kind, 'ocr_text');
});


test('B/L evidence preserves OCR bounding boxes for source-document highlighting', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 1, text: 'Shipper: Example Ltd', blocks: [{ text: 'Shipper: Example Ltd', boundingBox: [0.1, 0.2, 0.7, 0.3] }] }], ocrEngine: 'google_document_ai' });
  const evidence = result.evidence.find((item) => item.field_name === 'shipper');
  assert.deepEqual(evidence.bounding_box, [0.1, 0.2, 0.7, 0.3]);
});


test('B/L evidence combines adjacent label/value OCR boxes into one source region', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 1, text: 'Shipper:\nExample Ltd', blocks: [
    { text: 'Shipper:', boundingBox: [0.1, 0.1, 0.3, 0.2] },
    { text: 'Example Ltd', boundingBox: [0.1, 0.21, 0.5, 0.3] },
  ] }], ocrEngine: 'google_document_ai' });
  const evidence = result.evidence.find((item) => item.field_name === 'shipper');
  assert.deepEqual(evidence.bounding_box, [0.1, 0.1, 0.5, 0.3]);
  assert.match(evidence.source_text, /Shipper:\nExample Ltd/);
});

test('B/L extractor does not mistake following legal prose for an empty labelled field value', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 1, text: 'Shipper:\nThis document is subject to the terms and conditions of the carrier printed on the reverse side.' }] });
  const shipper = result.fields.find((field) => field.field_name === 'shipper');
  assert.equal(shipper.field_state, 'unreadable');
  assert.equal(shipper.value_json, null);
  assert.equal(result.evidence.find((item) => item.field_name === 'shipper').source_text, 'Shipper:');
});

test('B/L extractor retains a short adjacent value on a separate line but keeps Master/House conflict unresolved', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 1, text: 'MASTER BILL OF LADING\nHOUSE BILL OF LADING\nShipper:\nACME EXPORTS LTD' }] });
  const fields = Object.fromEntries(result.fields.map((field) => [field.field_name, field]));
  assert.equal(fields.shipper.value_json, 'ACME EXPORTS LTD');
  assert.equal(fields.bill_of_lading_type.field_state, 'ambiguous');
  assert.equal(fields.bill_of_lading_type.value_json, null);
  assert.equal(fields.bill_of_lading_type.review_required, true);
});

test('B/L table extraction uses column positions and does not mix package, description, weight, or volume cells', () => {
  const pages = [{ pageNumber: 1, text: [
    'BILL OF LADING', 'B/L Number: MAEU 2026 HKG 04517', 'Vessel Name: MAERSK EDMONTON',
    'Voyage No: 026E', 'Container No.', 'Seal No.', 'No. of Packages',
    'Description of Goods Gross Weight', 'Measurement', 'MSCU 7234567', 'SL-88421',
    '30 Cartons', 'Stainless Steel Fasteners', '(Bolts, Nuts, Washers) 198.0 KG', '0.85 CBM',
  ].join('\n') }];
  const layoutPages = [{ pageNumber: 1, text: [
    'BILL OF LADING',
    'Container No.          Seal No.       No. of Packages      Description of Goods Gross Weight         Measurement',
    '                                                           Stainless Steel Fasteners',
    'MSCU 7234567           SL-88421       30 Cartons           (Bolts, Nuts, Washers) 198.0 KG           0.85 CBM',
  ].join('\n') }];
  const result = extractBillOfLadingFields({ pages, layoutPages, ocrEngine: 'poppler_pdftotext' });
  const fields = Object.fromEntries(result.fields.map((field) => [field.field_name, field]));
  assert.equal(fields.vessel_name.value_json, 'MAERSK EDMONTON');
  assert.equal(fields.voyage_number.value_json, '026E');
  assert.deepEqual(fields.container_numbers.value_json, ['MSCU 7234567']);
  assert.equal(fields.package_count.value_json, '30');
  assert.equal(fields.package_type.value_json, 'Cartons');
  assert.equal(fields.goods_description.value_json, 'Stainless Steel Fasteners\n(Bolts, Nuts, Washers)');
  assert.equal(fields.gross_weight.value_json, '198.0 KG');
  assert.equal(fields.measurement.value_json, '0.85 CBM');
  assert.ok(result.evidence.some((item) => item.field_name === 'gross_weight' && item.source_text.includes('198.0 KG')));
});

test('B/L parser treats To Order of as consignee value and does not infer Master from a generic B/L title', () => {
  const result = extractBillOfLadingFields({ pages: [{ pageNumber: 1, text: 'BILL OF LADING\nConsignee:\nTo Order of Shipper\nVessel Name:\nMV Example' }] });
  const fields = Object.fromEntries(result.fields.map((field) => [field.field_name, field]));
  assert.equal(fields.consignee.value_json, 'To Order of Shipper');
  assert.equal(fields.bill_of_lading_type.field_state, 'missing');
  assert.equal(fields.bill_of_lading_type.value_json, null);
  assert.equal(fields.vessel_name.value_json, 'MV Example');
});


test('document classifier recognizes invoice and credit-note layouts with bill-to and financial totals', () => {
  const result = classifyDocument('CREDIT NOTE\nExample Exporter Credit Note No: CN-001\nBill to: Example Importer\nSubtotal: EUR 100.00\nVAT: EUR 20.00\nTotal amount due: EUR 120.00');
  assert.equal(result.type, 'commercial_invoice');
  assert.equal(result.calibrated, false);
  assert.equal(result.confidence, null);
});

test('Phase 59: house B/L extraction separates its own number from the parent master B/L number',async()=>{
 const {extractBillOfLadingFields}=await import('../src/document-processing/bill-of-lading-extractor.mjs');
 const result=extractBillOfLadingFields({pages:[{pageNumber:1,text:'HOUSE BILL OF LADING\nHouse B/L No: HBL-7788\nMaster B/L No: MBL-4455\nShipper: Exporter Ltd\nConsignee: Importer Ltd'}]});
 const values=Object.fromEntries(result.fields.map(x=>[x.field_name,x.value_json]));
 assert.equal(values.house_bill_number,'HBL-7788');
 assert.equal(values.master_bill_number,'MBL-4455');
 assert.equal(values.parent_master_bill_number,'MBL-4455');
 assert.equal(values.bill_of_lading_type,'house');
});
