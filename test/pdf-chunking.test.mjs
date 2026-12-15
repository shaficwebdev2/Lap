import test from 'node:test';
import assert from 'node:assert/strict';
import { recognizePdfInOnlineChunks } from '../src/document-processing/pdf-chunking.mjs';

test('online OCR chunks a 23-page PDF into bounded requests and restores original page numbers', async () => {
  const calls = [];
  const provider = {
    name: 'google_document_ai',
    async recognizeDocument({ bytes }) {
      const marker = bytes.toString();
      const count = marker === '%PDF-chunk-1' ? 15 : 8;
      calls.push(count);
      const pages = Array.from({ length: count }, (_, i) => ({ pageNumber: i + 1, text: `OCR page ${i + 1}`, confidence: 0.98 }));
      return { text: pages.map(x => x.text).join('\n'), pages, engine: 'google_document_ai', engineVersion: 'v1' };
    },
  };
  const forEachChunk = async (_bytes, { onChunk }) => {
    await onChunk({ bytes: Buffer.from('%PDF-chunk-1'), startPage: 1, endPage: 15 });
    await onChunk({ bytes: Buffer.from('%PDF-chunk-2'), startPage: 16, endPage: 23 });
  };
  const result = await recognizePdfInOnlineChunks({ bytes: Buffer.from('%PDF-original'), pageCount: 23, provider, forEachChunk });
  assert.deepEqual(calls, [15, 8]);
  assert.equal(result.pages.length, 23);
  assert.equal(result.pages[0].pageNumber, 1);
  assert.equal(result.pages[14].pageNumber, 15);
  assert.equal(result.pages[15].pageNumber, 16);
  assert.equal(result.pages[22].pageNumber, 23);
  assert.equal(result.engine, 'google_document_ai');
});

test('online OCR refuses incomplete page coverage rather than silently accepting partial OCR', async () => {
  const provider = { async recognizeDocument() { return { text: 'only one', pages: [{ pageNumber: 1, text: 'only one' }], engine: 'google_document_ai', engineVersion: 'v1' }; } };
  const forEachChunk = async (_bytes, { onChunk }) => onChunk({ bytes: Buffer.from('%PDF-chunk'), startPage: 1, endPage: 2 });
  await assert.rejects(() => recognizePdfInOnlineChunks({ bytes: Buffer.from('%PDF-original'), pageCount: 2, provider, forEachChunk }), /OCR_PROVIDER_PAGE_COVERAGE_INCOMPLETE/);
});
