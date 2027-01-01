import { createSign } from 'node:crypto';
import { createOcrProvider } from './ocr-provider.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const MAX_TOKEN_RESPONSE_BYTES = 256 * 1024;

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function parseServiceAccount(raw) {
  let account;
  try { account = JSON.parse(raw); } catch { throw new Error('GOOGLE_DOCUMENT_AI_SERVICE_ACCOUNT_INVALID_JSON'); }
  if (!account || typeof account.client_email !== 'string' || !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(account.client_email)
      || typeof account.private_key !== 'string' || !account.private_key.includes('PRIVATE KEY')) {
    throw new Error('GOOGLE_DOCUMENT_AI_SERVICE_ACCOUNT_INVALID');
  }
  return account;
}

async function readJsonLimited(response, maxBytes, errorCode) {
  if (!response.ok) throw new Error(errorCode);
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error(`${errorCode}_RESPONSE_TOO_LARGE`);
  let bytes;
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel(); throw new Error(`${errorCode}_RESPONSE_TOO_LARGE`); }
        chunks.push(Buffer.from(value));
      }
    } finally { reader.releaseLock?.(); }
    bytes = Buffer.concat(chunks, total);
  } else {
    bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > maxBytes) throw new Error(`${errorCode}_RESPONSE_TOO_LARGE`);
  }
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { throw new Error(`${errorCode}_INVALID_JSON`); }
}

function createAssertion(account, nowSeconds) {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify({
    iss: account.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${signer.sign(account.private_key, 'base64url')}`;
}

function anchorText(documentText, anchor) {
  const segments = anchor?.textSegments;
  if (!Array.isArray(segments)) return '';
  return segments.map((segment) => {
    const start = Number(segment.startIndex ?? 0);
    const end = Number(segment.endIndex);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > documentText.length) return '';
    return documentText.slice(start, end);
  }).join('');
}

function normalizedBoundingBox(layout, page) {
  const polygon = layout?.boundingPoly;
  const normalized = polygon?.normalizedVertices;
  const vertices = Array.isArray(normalized) && normalized.length ? normalized : polygon?.vertices;
  if (!Array.isArray(vertices) || vertices.length < 2) return null;
  const width = Number(page.dimension?.width);
  const height = Number(page.dimension?.height);
  const points = vertices.map((point) => {
    const x = point.x === undefined ? 0 : Number(point.x);
    const y = point.y === undefined ? 0 : Number(point.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return normalized === vertices ? [x, y] : (width > 0 && height > 0 ? [x / width, y / height] : null);
  });
  if (points.some((point) => !point)) return null;
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (box.some((value) => value < 0 || value > 1) || box[0] > box[2] || box[1] > box[3]) return null;
  return box.map((value) => Number(value.toFixed(6)));
}

function mapDocumentPages(document) {
  const fullText = typeof document.text === 'string' ? document.text : '';
  const pages = Array.isArray(document.pages) ? document.pages : [];
  return pages.map((page, index) => {
    const paragraphs = (page.paragraphs ?? []).map((item) => ({
      text: anchorText(fullText, item.layout?.textAnchor).trim(),
      boundingBox: normalizedBoundingBox(item.layout, page),
    })).filter((item) => item.text);
    const tokens = (page.tokens ?? []).map((item) => ({
      text: anchorText(fullText, item.layout?.textAnchor),
      confidence: item.layout?.confidence,
    })).filter((item) => item.text);
    const text = (paragraphs.length ? paragraphs.map((item) => item.text).join('\n') : tokens.map((item) => item.text).join(' ')).trim();
    const scores = tokens.map((item) => item.confidence).filter((n) => Number.isFinite(n) && n >= 0 && n <= 1);
    const confidence = scores.length ? scores.reduce((sum, n) => sum + n, 0) / scores.length : null;
    return { pageNumber: index + 1, text, blocks: paragraphs, confidence };
  });
}

export function createGoogleDocumentAiProvider({ env = process.env, fetchImpl = fetch, now = () => Date.now() } = {}) {
  const rawAccount = env.GOOGLE_DOCUMENT_AI_SERVICE_ACCOUNT_JSON;
  const projectId = env.GOOGLE_DOCUMENT_AI_PROJECT_ID;
  const location = env.GOOGLE_DOCUMENT_AI_LOCATION;
  const processorId = env.GOOGLE_DOCUMENT_AI_PROCESSOR_ID;
  const configured = [rawAccount, projectId, location, processorId].filter(Boolean).length;
  if (configured === 0) return null;
  if (configured !== 4) throw new Error('GOOGLE_DOCUMENT_AI_CONFIGURATION_INCOMPLETE');
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)
      || !/^(us|eu|[a-z]+-[a-z]+[0-9])$/.test(location)
      || !/^[a-f0-9-]{8,64}$/i.test(processorId)) throw new Error('GOOGLE_DOCUMENT_AI_CONFIGURATION_INVALID');
  const account = parseServiceAccount(rawAccount);
  let cachedToken = null;
  let tokenExpiresAt = 0;

  async function accessToken() {
    const nowMs = now();
    if (cachedToken && tokenExpiresAt - nowMs > 60_000) return cachedToken;
    const assertion = createAssertion(account, Math.floor(nowMs / 1000));
    const response = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    });
    const payload = await readJsonLimited(response, MAX_TOKEN_RESPONSE_BYTES, 'GOOGLE_OAUTH_TOKEN_FAILED');
    if (typeof payload.access_token !== 'string' || !payload.access_token || !Number.isFinite(Number(payload.expires_in))) {
      throw new Error('GOOGLE_OAUTH_TOKEN_RESPONSE_INVALID');
    }
    cachedToken = payload.access_token;
    tokenExpiresAt = nowMs + Math.max(60, Number(payload.expires_in)) * 1000;
    return cachedToken;
  }

  return createOcrProvider({
    name: 'google_document_ai',
    recognize: async ({ bytes, mediaType }) => {
      if (!['application/pdf', 'image/jpeg', 'image/png', 'image/tiff', 'image/webp'].includes(mediaType)) {
        throw new Error('GOOGLE_DOCUMENT_AI_MEDIA_TYPE_UNSUPPORTED');
      }
      if (bytes.length > 40 * 1024 * 1024) throw new Error('GOOGLE_DOCUMENT_AI_FILE_SIZE_LIMIT_EXCEEDED');
      const token = await accessToken();
      const endpoint = `https://${location}-documentai.googleapis.com/v1/projects/${projectId}/locations/${location}/processors/${processorId}:process`;
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ rawDocument: { content: bytes.toString('base64'), mimeType: mediaType } }),
        signal: AbortSignal.timeout(90_000),
        redirect: 'error',
      });
      const payload = await readJsonLimited(response, MAX_RESPONSE_BYTES, 'GOOGLE_DOCUMENT_AI_PROCESS_FAILED');
      const document = payload.document;
      if (!document || typeof document.text !== 'string' || !document.text.trim()) throw new Error('GOOGLE_DOCUMENT_AI_EMPTY_RESULT');
      return { text: document.text, pages: mapDocumentPages(document), engine: 'google_document_ai', engineVersion: document.revisions?.[0]?.processorVersion ?? 'unknown' };
    },
  });
}
