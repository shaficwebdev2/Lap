import { spawn } from 'node:child_process';

const MAX_EXTRACTED_TEXT_BYTES = 8 * 1024 * 1024;

/** Uses Poppler without a shell; stdin and stdout are bounded by caller limits. */
function runPdfText(bytes, { timeoutMs = 20_000, maxOutputBytes = MAX_EXTRACTED_TEXT_BYTES, spawnImpl = spawn, layout = false } = {}) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
    return Promise.reject(new Error('PDF_SIGNATURE_INVALID'));
  }
  return new Promise((resolve, reject) => {
    const args = layout ? ['-layout', '-enc', 'UTF-8', '-', '-'] : ['-enc', 'UTF-8', '-', '-'];
    const child = spawnImpl('pdftotext', args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks = [];
    let total = 0;
    let settled = false;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(new Error('PDF_TEXT_EXTRACTION_TIMEOUT')); }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxOutputBytes) { child.kill('SIGKILL'); finish(new Error('PDF_TEXT_OUTPUT_LIMIT_EXCEEDED')); return; }
      chunks.push(chunk);
    });
    child.on('error', (error) => finish(new Error(error.code === 'ENOENT' ? 'PDF_TEXT_EXTRACTOR_UNAVAILABLE' : 'PDF_TEXT_EXTRACTION_FAILED')));
    child.on('close', (code) => {
      if (settled) return;
      if (code !== 0) return finish(new Error('PDF_TEXT_EXTRACTION_FAILED'));
      finish(null, Buffer.concat(chunks).toString('utf8').replace(/\u0000/g, ''));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(bytes);
  });
}

/** Returns page-bounded text so later field evidence can retain its source page. */
export async function extractPdfPages(bytes, options = {}) {
  const raw = await runPdfText(bytes, options);
  const pageTexts = raw.split('\f').map((page) => page.trim()).filter((page) => page.length > 0);
  const pages = pageTexts.map((text, index) => ({ pageNumber: index + 1, text, confidence: null }));
  return { text: pageTexts.join('\n\n'), pages };
}

export async function extractPdfText(bytes, options = {}) {
  const result = await extractPdfPages(bytes, options);
  return result.text;
}

export function extractPlainText(bytes, mediaType) {
  if (!Buffer.isBuffer(bytes)) throw new Error('DOCUMENT_BYTES_REQUIRED');
  if (!['text/csv', 'application/xml', 'text/xml'].includes(mediaType)) throw new Error('UNSUPPORTED_TEXT_MEDIA_TYPE');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\u0000')) throw new Error('TEXT_FILE_CONTAINS_NUL');
  return text.slice(0, MAX_EXTRACTED_TEXT_BYTES);
}

/** Reads the PDF page count with Poppler without invoking a shell. */
export function getPdfPageCount(bytes, { timeoutMs = 5_000, maxOutputBytes = 64 * 1024, spawnImpl = spawn } = {}) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
    return Promise.reject(new Error('PDF_SIGNATURE_INVALID'));
  }
  return new Promise((resolve, reject) => {
    const child = spawnImpl('pdfinfo', ['-'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks = [];
    let total = 0;
    let settled = false;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(new Error('PDF_INFO_TIMEOUT')); }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxOutputBytes) { child.kill('SIGKILL'); finish(new Error('PDF_INFO_OUTPUT_LIMIT_EXCEEDED')); return; }
      chunks.push(chunk);
    });
    child.on('error', (error) => finish(new Error(error.code === 'ENOENT' ? 'PDF_INFO_UNAVAILABLE' : 'PDF_INFO_FAILED')));
    child.on('close', (code) => {
      if (settled) return;
      if (code !== 0) return finish(new Error('PDF_INFO_FAILED'));
      const output = Buffer.concat(chunks).toString('utf8');
      const match = output.match(/^Pages:\s+(\d+)\s*$/m);
      const count = match ? Number(match[1]) : NaN;
      if (!Number.isSafeInteger(count) || count < 1 || count > 10_000) return finish(new Error('PDF_PAGE_COUNT_UNAVAILABLE'));
      finish(null, count);
    });
    child.stdin.on('error', () => {});
    child.stdin.end(bytes);
  });
}
