/** Read request bytes with a hard cap before parsing or verifying signatures. */
export async function readRawBody(request, maxBytes) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('INVALID_BODY_LIMIT');
  const declared = request.headers?.['content-length'];
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) throw new Error('REQUEST_BODY_TOO_LARGE');
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > maxBytes) throw new Error('REQUEST_BODY_TOO_LARGE');
    chunks.push(bytes);
  }
  if (declared && Number(declared) !== total) throw new Error('REQUEST_CONTENT_LENGTH_MISMATCH');
  return Buffer.concat(chunks, total);
}
