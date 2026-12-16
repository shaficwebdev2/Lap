import { execFile as execFileCallback } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const execFile = promisify(execFileCallback);
const MAX_PDF_BYTES = 40 * 1024 * 1024;
const MAX_PAGES = 500;

/**
 * Splits an already size-checked PDF into bounded online-OCR requests.
 * Uses fixed Poppler arguments (no shell), private temp directories, strict
 * page/byte limits, and guaranteed cleanup.
 */
export async function forEachPdfPageChunk(bytes, { pageCount, chunkSize = 15, onChunk }) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') throw new Error('PDF_SIGNATURE_INVALID');
  if (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > MAX_PAGES) throw new Error('PDF_OCR_PAGE_LIMIT_EXCEEDED');
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > 15) throw new Error('PDF_OCR_CHUNK_SIZE_INVALID');
  if (typeof onChunk !== 'function') throw new Error('PDF_OCR_CHUNK_HANDLER_REQUIRED');
  if (bytes.length > MAX_PDF_BYTES) throw new Error('GOOGLE_DOCUMENT_AI_FILE_SIZE_LIMIT_EXCEEDED');

  const directory = await mkdtemp(path.join(os.tmpdir(), 'logistics-pdf-'));
  const inputPath = path.join(directory, 'source.pdf');
  try {
    await writeFile(inputPath, bytes, { mode: 0o600, flag: 'wx' });
    for (let startPage = 1; startPage <= pageCount; startPage += chunkSize) {
      const endPage = Math.min(pageCount, startPage + chunkSize - 1);
      const outputPattern = path.join(directory, 'page-%d.pdf');
      try {
        await execFile('pdfseparate', ['-f', String(startPage), '-l', String(endPage), inputPath, outputPattern], {
          timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true,
        });
      } catch {
        throw new Error('PDF_PAGE_SPLIT_FAILED');
      }
      const pagePaths = [];
      for (let page = startPage; page <= endPage; page++) {
        const pagePath = path.join(directory, `page-${page}.pdf`);
        try { await readFile(pagePath); } catch { throw new Error('PDF_PAGE_SPLIT_OUTPUT_MISSING'); }
        pagePaths.push(pagePath);
      }
      const chunkPath = path.join(directory, `chunk-${startPage}-${endPage}.pdf`);
      try {
        await execFile('pdfunite', [...pagePaths, chunkPath], { timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true });
      } catch {
        throw new Error('PDF_PAGE_CHUNK_COMBINE_FAILED');
      }
      let chunkBytes;
      try { chunkBytes = await readFile(chunkPath); } catch { throw new Error('PDF_PAGE_CHUNK_OUTPUT_MISSING'); }
      if (chunkBytes.length < 5 || chunkBytes.subarray(0, 5).toString('ascii') !== '%PDF-' || chunkBytes.length > MAX_PDF_BYTES) throw new Error('PDF_PAGE_CHUNK_OUTPUT_INVALID');
      await onChunk({ bytes: chunkBytes, startPage, endPage });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Sequential OCR calls keep provider load bounded and restore original page numbers. */
export async function recognizePdfInOnlineChunks({ bytes, pageCount, provider, forEachChunk = forEachPdfPageChunk }) {
  if (!provider || typeof provider.recognizeDocument !== 'function') throw new Error('OCR_PROVIDER_NOT_CONFIGURED');
  const pages = [];
  const textParts = [];
  let engine = null, engineVersion = null;
  await forEachChunk(bytes, {
    pageCount, chunkSize: 15,
    onChunk: async ({ bytes: chunkBytes, startPage }) => {
      const result = await provider.recognizeDocument({ bytes: chunkBytes, mediaType: 'application/pdf' });
      if (!result || !Array.isArray(result.pages) || !result.pages.length) throw new Error('OCR_PROVIDER_RESULT_INVALID');
      for (const page of result.pages) {
        const localPage = Number(page.pageNumber);
        if (!Number.isSafeInteger(localPage) || localPage < 1 || localPage > 15 || typeof page.text !== 'string') throw new Error('OCR_PROVIDER_PAGE_INVALID');
        pages.push({ ...page, pageNumber: startPage + localPage - 1 });
      }
      textParts.push(result.text ?? result.pages.map(x => x.text).join('\n'));
      if (engine && engine !== result.engine) throw new Error('OCR_PROVIDER_ENGINE_CHANGED_DURING_DOCUMENT');
      if (engineVersion && engineVersion !== result.engineVersion) throw new Error('OCR_PROVIDER_VERSION_CHANGED_DURING_DOCUMENT');
      engine = result.engine; engineVersion = result.engineVersion;
    },
  });
  pages.sort((a, b) => a.pageNumber - b.pageNumber);
  if (pages.length !== pageCount || pages.some((p, i) => p.pageNumber !== i + 1)) throw new Error('OCR_PROVIDER_PAGE_COVERAGE_INCOMPLETE');
  const text = textParts.join('\n');
  if (Buffer.byteLength(text, 'utf8') > 8 * 1024 * 1024) throw new Error('OCR_TEXT_OUTPUT_LIMIT_EXCEEDED');
  return { text, pages, engine, engineVersion };
}
