import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectFormatSample, FormatSampleRejectedError } from '../src/core/format-sample-inspection.mjs';

function inspect(name, value, options = {}) { return inspectFormatSample({ bytes: Buffer.from(value), originalFilename: name, ...options }); }
function rejects(name, value, code) {
  assert.throws(() => inspect(name, value), error => error instanceof FormatSampleRejectedError && error.code === code);
}

test('CSV samples are structurally processed and hashed from bytes', () => {
  const result = inspect('manifest.csv', 'Bill,Container\nBOL-1,CONT-1\n');
  assert.equal(result.format, 'csv');
  assert.equal(result.processingStrategy, 'structural');
  assert.equal(result.contentSafety, 'basic_content_checks_passed');
  assert.match(result.sha256Hex, /^[a-f0-9]{64}$/);
});

test('XML and XSD samples use structural processing and reject DTD/entity declarations', () => {
  assert.equal(inspect('sample.xml', '<?xml version="1.0"?><Manifest/>').format, 'xml');
  assert.equal(inspect('schema.xsd', '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>').format, 'xsd');
  rejects('unsafe.xml', '<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>', 'FORMAT_SAMPLE_XML_DTD_FORBIDDEN');
});

test('scanned PDFs and image formats are routed to OCR, not structural parsing', () => {
  const pdf = inspectFormatSample({ bytes: Buffer.from('%PDF-1.7\n'), originalFilename: 'scan.pdf' });
  assert.equal(pdf.processingStrategy, 'text_then_ocr');
  const png = inspectFormatSample({ bytes: Buffer.from([137,80,78,71,13,10,26,10]), originalFilename: 'scan.png' });
  assert.equal(png.processingStrategy, 'ocr');
});

test('XLSX and DOCX ZIP containers are quarantined until bounded archive inspection', () => {
  const xlsx = inspectFormatSample({ bytes: Buffer.from([0x50,0x4b,0x03,0x04,0,0]), originalFilename: 'format.xlsx' });
  assert.equal(xlsx.format, 'xlsx');
  assert.equal(xlsx.archiveInspectionRequired, true);
  assert.equal(xlsx.contentSafety, 'quarantined_pending_archive_inspection');
  const docx = inspectFormatSample({ bytes: Buffer.from([0x50,0x4b,0x03,0x04,0,0]), originalFilename: 'example.docx' });
  assert.equal(docx.format, 'docx');
});

test('rejects unsupported archives, extension spoofing, malformed text and oversized samples', () => {
  rejects('payload.zip', Buffer.from([0x50,0x4b,0x03,0x04]), 'FORMAT_SAMPLE_EXTENSION_UNSUPPORTED');
  rejects('fake.csv', Buffer.from([0x50,0x4b,0x03,0x04]), 'FORMAT_SAMPLE_ARCHIVE_TYPE_UNSUPPORTED');
  rejects('broken.csv', Buffer.from([0xff,0xfe,0x00]), 'FORMAT_SAMPLE_INVALID_TEXT_ENCODING');
  assert.throws(() => inspectFormatSample({ bytes: Buffer.alloc(100), originalFilename: 'large.csv', maxBytes: 10 }), /FORMAT_SAMPLE_TOO_LARGE/);
  rejects('../manifest.csv', 'a,b\n1,2', 'FORMAT_SAMPLE_FILENAME_UNSAFE');
});

test('rejects excessive CSV row counts and conflicting declared media types', () => {
  assert.throws(() => inspectFormatSample({ bytes: Buffer.from(('a\n').repeat(100_001)), originalFilename: 'large.csv' }), /FORMAT_SAMPLE_ROW_LIMIT_EXCEEDED/);
  assert.throws(() => inspectFormatSample({ bytes: Buffer.from('a,b'), originalFilename: 'small.csv', declaredMediaType: 'application/pdf' }), /FORMAT_SAMPLE_DECLARED_TYPE_MISMATCH/);
});
