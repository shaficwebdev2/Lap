/** Provider contract: implementations return text plus per-page evidence and engine metadata. */
export function createOcrProvider({ name, recognize }) {
  if (typeof recognize !== 'function' || typeof name !== 'string' || !/^[a-z][a-z0-9_-]{1,63}$/.test(name)) throw new Error('OCR_PROVIDER_CONFIGURATION_INVALID');
  return Object.freeze({
    name,
    async recognizeDocument({ bytes, mediaType, tenantId, documentId }) {
      if (!Buffer.isBuffer(bytes) || !tenantId || !documentId || typeof mediaType !== 'string') throw new Error('OCR_INPUT_INVALID');
      const result = await recognize({ bytes, mediaType, tenantId, documentId });
      if (!result || typeof result.text !== 'string' || !Array.isArray(result.pages)
          || Buffer.byteLength(result.text, 'utf8') > 8 * 1024 * 1024 || result.pages.length > 500) throw new Error('OCR_RESULT_INVALID');
      let previousPage = 0;
      for (const page of result.pages) {
        if (!Number.isInteger(page.pageNumber) || page.pageNumber < 1 || page.pageNumber <= previousPage
            || typeof page.text !== 'string' || Buffer.byteLength(page.text, 'utf8') > 1024 * 1024) throw new Error('OCR_PAGE_RESULT_INVALID');
        previousPage = page.pageNumber;
        if (page.confidence != null && (!Number.isFinite(page.confidence) || page.confidence < 0 || page.confidence > 1)) throw new Error('OCR_PAGE_CONFIDENCE_INVALID');
      }
      return { text: result.text, pages: result.pages, engine: result.engine ?? name, engineVersion: result.engineVersion ?? 'unknown' };
    },
  });
}
