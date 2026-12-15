import { createHash } from 'node:crypto';
import { extname } from 'node:path';

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
export class FileRejectedError extends Error {
  constructor(code, message) { super(message); this.name = 'FileRejectedError'; this.code = code; }
}

const signatures = [
  { type: 'application/pdf', test: b => b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-' },
  { type: 'image/jpeg', test: b => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/png', test: b => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) },
  { type: 'image/tiff', test: b => b.length >= 4 && (b.subarray(0,4).equals(Buffer.from([0x49,0x49,0x2a,0])) || b.subarray(0,4).equals(Buffer.from([0x4d,0x4d,0,0x2a]))) },
  { type: 'image/webp', test: b => b.length >= 12 && b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP' },
];
const extensionTypes = {
  '.pdf': ['application/pdf'], '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'], '.png': ['image/png'],
  '.tif': ['image/tiff'], '.tiff': ['image/tiff'], '.webp': ['image/webp'], '.csv': ['text/csv'], '.xml': ['application/xml','text/xml'],
};
function plausibleText(buffer) {
  if (!buffer.length) return false;
  for (const byte of buffer.subarray(0, Math.min(buffer.length, 8192))) if (byte === 0 || byte < 9 || (byte > 13 && byte < 32)) return false;
  return true;
}
export function inspectDocument({ bytes, originalFilename, declaredMediaType = null, maxBytes = MAX_DOCUMENT_BYTES }) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new FileRejectedError('EMPTY_FILE', 'The uploaded file is empty.');
  if (bytes.length > maxBytes) throw new FileRejectedError('FILE_TOO_LARGE', `File exceeds the ${maxBytes} byte limit.`);
  if (typeof originalFilename !== 'string' || originalFilename.trim().length === 0 || originalFilename.length > 240) throw new FileRejectedError('INVALID_FILENAME', 'Filename is missing or too long.');
  if (/[\\/\0]/.test(originalFilename) || originalFilename === '.' || originalFilename === '..') throw new FileRejectedError('UNSAFE_FILENAME', 'Filename contains unsafe path characters.');
  const extension = extname(originalFilename).toLowerCase();
  let detected = signatures.find(s => s.test(bytes))?.type;
  if (!detected && (extension === '.csv' || extension === '.xml')) {
    if (!plausibleText(bytes)) throw new FileRejectedError('BINARY_TEXT_FILE', 'The file extension indicates text, but its contents look binary.');
    const content = bytes.toString('utf8');
    if (content.includes('\ufffd')) throw new FileRejectedError('INVALID_TEXT_ENCODING', 'CSV/XML files must be valid UTF-8.');
    if (extension === '.xml' && !/^\s*(<\?xml\b|<[A-Za-z_:])/u.test(content)) throw new FileRejectedError('INVALID_XML_CONTENT', 'The XML file does not begin with an XML declaration or element.');
    detected = extension === '.csv' ? 'text/csv' : 'application/xml';
  }
  if (!detected) throw new FileRejectedError('UNKNOWN_FILE_CONTENT', 'File content is not a supported, recognizable document type.');
  if (!extensionTypes[extension]?.includes(detected)) throw new FileRejectedError('EXTENSION_CONTENT_MISMATCH', 'The filename extension does not match the detected file content.');
  const declared = declaredMediaType?.split(';')[0]?.trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream' && declared !== detected && !(declared === 'text/xml' && detected === 'application/xml') && !(declared === 'application/xml' && detected === 'text/xml')) throw new FileRejectedError('DECLARED_TYPE_MISMATCH', 'The declared media type conflicts with the detected file content.');
  return { sha256Hex: createHash('sha256').update(bytes).digest('hex'), byteSize: bytes.length, detectedMediaType: detected, originalFilename };
}
