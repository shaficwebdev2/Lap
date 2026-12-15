import { createHash } from 'node:crypto';
import { extname } from 'node:path';

export const FORMAT_SAMPLE_LIMITS = Object.freeze({
  defaultBytes: 20 * 1024 * 1024,
  pdfBytes: 50 * 1024 * 1024,
  xmlBytes: 10 * 1024 * 1024,
  csvRows: 100_000,
  textBytes: 20 * 1024 * 1024,
});

const ZIP_SIGNATURES = [Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.from([0x50, 0x4b, 0x07, 0x08])];
const EXTENSIONS = new Set(['.csv', '.xlsx', '.xml', '.xsd', '.pdf', '.png', '.jpg', '.jpeg', '.tif', '.tiff', '.webp', '.docx', '.txt']);

export class FormatSampleRejectedError extends Error {
  constructor(code) { super(code); this.name = 'FormatSampleRejectedError'; this.code = code; }
}
function reject(code) { throw new FormatSampleRejectedError(code); }
function starts(bytes, signature) { return bytes.length >= signature.length && bytes.subarray(0, signature.length).equals(signature); }
function validUtf8(bytes) {
  const text = bytes.toString('utf8');
  return !text.includes('\ufffd') && !bytes.includes(0) && !/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/u.test(text);
}
function countRows(text) {
  if (!text.length) return 0;
  let rows = 1;
  for (const char of text) if (char === '\n') rows++;
  return rows;
}

/** Inspect untrusted format samples using bytes, not the browser-supplied MIME type. */
export function inspectFormatSample({ bytes, originalFilename, declaredMediaType = null, maxBytes = FORMAT_SAMPLE_LIMITS.defaultBytes }) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) reject('FORMAT_SAMPLE_EMPTY');
  if (typeof originalFilename !== 'string' || !originalFilename.trim() || originalFilename.length > 240) reject('FORMAT_SAMPLE_FILENAME_INVALID');
  if (/[\\/\0]/u.test(originalFilename) || originalFilename === '.' || originalFilename === '..') reject('FORMAT_SAMPLE_FILENAME_UNSAFE');
  const extension = extname(originalFilename).toLowerCase();
  if (!EXTENSIONS.has(extension)) reject('FORMAT_SAMPLE_EXTENSION_UNSUPPORTED');
  const limit = extension === '.pdf' ? FORMAT_SAMPLE_LIMITS.pdfBytes : extension === '.xml' || extension === '.xsd' ? FORMAT_SAMPLE_LIMITS.xmlBytes : maxBytes;
  if (bytes.length > limit) reject('FORMAT_SAMPLE_TOO_LARGE');

  let mediaType;
  let format;
  let strategy;
  let archiveInspectionRequired = false;
  if (starts(bytes, Buffer.from('%PDF-'))) { mediaType = 'application/pdf'; format = 'pdf'; strategy = 'text_then_ocr'; }
  else if (starts(bytes, Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) { mediaType = 'image/png'; format = 'image'; strategy = 'ocr'; }
  else if (starts(bytes, Buffer.from([0xff,0xd8,0xff]))) { mediaType = 'image/jpeg'; format = 'image'; strategy = 'ocr'; }
  else if (bytes.length >= 4 && (starts(bytes, Buffer.from('II*\0','binary')) || starts(bytes, Buffer.from('MM\0*','binary')))) { mediaType = 'image/tiff'; format = 'image'; strategy = 'ocr'; }
  else if (bytes.length >= 12 && bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP') { mediaType = 'image/webp'; format = 'image'; strategy = 'ocr'; }
  else if (ZIP_SIGNATURES.some(sig => starts(bytes, sig))) {
    if (extension === '.xlsx') { mediaType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; format = 'xlsx'; strategy = 'structural'; archiveInspectionRequired = true; }
    else if (extension === '.docx') { mediaType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'; format = 'docx'; strategy = 'text_then_ocr'; archiveInspectionRequired = true; }
    else reject('FORMAT_SAMPLE_ARCHIVE_TYPE_UNSUPPORTED');
  } else {
    if (!validUtf8(bytes)) reject('FORMAT_SAMPLE_INVALID_TEXT_ENCODING');
    const text = bytes.toString('utf8');
    if (extension === '.csv') {
      if (countRows(text) > FORMAT_SAMPLE_LIMITS.csvRows) reject('FORMAT_SAMPLE_ROW_LIMIT_EXCEEDED');
      mediaType = 'text/csv'; format = 'csv'; strategy = 'structural';
    } else if (extension === '.xml' || extension === '.xsd') {
      if (/<\s*!DOCTYPE\b|<\s*!ENTITY\b/i.test(text)) reject('FORMAT_SAMPLE_XML_DTD_FORBIDDEN');
      if (/<\s*(?:[A-Za-z_][\w.-]*:)?(?:schema|[A-Za-z_][\w.-]*)\b/i.test(text) === false) reject('FORMAT_SAMPLE_XML_ROOT_MISSING');
      mediaType = 'application/xml'; format = extension === '.xsd' ? 'xsd' : 'xml'; strategy = 'structural';
    } else if (extension === '.txt') {
      mediaType = 'text/plain'; format = 'text'; strategy = 'structural';
    } else reject('FORMAT_SAMPLE_CONTENT_UNRECOGNIZED');
  }

  const declared = declaredMediaType?.split(';')[0]?.trim().toLowerCase();
  const acceptedDeclared = new Set([mediaType, 'application/octet-stream', 'text/xml']);
  if (declared && !acceptedDeclared.has(declared) && !(declared === 'application/xml' && mediaType === 'application/xml')) reject('FORMAT_SAMPLE_DECLARED_TYPE_MISMATCH');
  return Object.freeze({
    sha256Hex: createHash('sha256').update(bytes).digest('hex'),
    byteSize: bytes.length,
    originalFilename,
    extension,
    detectedMediaType: mediaType,
    format,
    processingStrategy: strategy,
    archiveInspectionRequired,
    contentSafety: archiveInspectionRequired ? 'quarantined_pending_archive_inspection' : 'basic_content_checks_passed',
  });
}
