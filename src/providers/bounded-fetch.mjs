/**
 * Strict HTTPS downloader for provider-controlled URLs. Redirects are rejected so
 * a trusted API endpoint cannot bounce the worker to an untrusted host.
 */
export class ProviderDownloadError extends Error {
  constructor(code, message = code) { super(message); this.name = 'ProviderDownloadError'; this.code = code; }
}

function hostAllowed(hostname, allowedHosts) {
  const host = hostname.toLowerCase();
  return allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export async function fetchBoundedBytes(urlValue, {
  bearerToken,
  allowedHosts,
  maxBytes = 50 * 1024 * 1024,
  timeoutMs = 20_000,
  fetchImpl = fetch,
  accept = '*/*',
} = {}) {
  let url;
  try { url = new URL(urlValue); } catch { throw new ProviderDownloadError('PROVIDER_URL_INVALID'); }
  if (url.protocol !== 'https:' || url.username || url.password || !Array.isArray(allowedHosts) || !hostAllowed(url.hostname, allowedHosts)) {
    throw new ProviderDownloadError('PROVIDER_URL_NOT_ALLOWED');
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 70 * 1024 * 1024) throw new ProviderDownloadError('INVALID_DOWNLOAD_LIMIT');
  const headers = { accept };
  if (bearerToken) headers.authorization = `Bearer ${bearerToken}`;
  let response;
  try {
    response = await fetchImpl(url, { method: 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new ProviderDownloadError('PROVIDER_DOWNLOAD_TIMEOUT');
    throw new ProviderDownloadError('PROVIDER_DOWNLOAD_NETWORK_ERROR');
  }
  if (response.status >= 300 && response.status < 400) throw new ProviderDownloadError('PROVIDER_REDIRECT_REJECTED');
  if (!response.ok) throw new ProviderDownloadError(`PROVIDER_HTTP_${response.status}`);
  const length = response.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw new ProviderDownloadError('PROVIDER_FILE_TOO_LARGE');
  if (!response.body) throw new ProviderDownloadError('PROVIDER_EMPTY_RESPONSE');
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ProviderDownloadError('PROVIDER_FILE_TOO_LARGE');
      }
      chunks.push(Buffer.from(value));
    }
  } catch (error) {
    if (error instanceof ProviderDownloadError) throw error;
    throw new ProviderDownloadError('PROVIDER_DOWNLOAD_STREAM_ERROR');
  }
  if (total === 0) throw new ProviderDownloadError('PROVIDER_EMPTY_RESPONSE');
  return {
    bytes: Buffer.concat(chunks, total),
    declaredMediaType: response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? null,
    declaredSizeBytes: total,
  };
}
