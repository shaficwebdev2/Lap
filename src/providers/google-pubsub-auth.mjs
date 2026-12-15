import { createPublicKey, verify as verifySignature } from 'node:crypto';

let cachedKeys = null;
let cacheExpiresAt = 0;

async function loadGoogleKeys(fetchImpl) {
  if (cachedKeys && Date.now() < cacheExpiresAt) return cachedKeys;
  const response = await fetchImpl('https://www.googleapis.com/oauth2/v3/certs', {
    method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000),
    headers: { accept: 'application/json' },
  });
  if (response.status >= 300 && response.status < 400) throw new Error('GOOGLE_JWKS_REDIRECT_REJECTED');
  if (!response.ok) throw new Error('GOOGLE_JWKS_UNAVAILABLE');
  const raw = Buffer.from(await response.arrayBuffer());
  if (raw.length > 1024 * 1024) throw new Error('GOOGLE_JWKS_TOO_LARGE');
  let data;
  try { data = JSON.parse(raw.toString('utf8')); } catch { throw new Error('GOOGLE_JWKS_INVALID'); }
  if (!Array.isArray(data.keys) || data.keys.length < 1 || data.keys.length > 20) throw new Error('GOOGLE_JWKS_INVALID');
  const cacheControl = response.headers.get('cache-control') ?? '';
  const maxAge = Number(/max-age=(\d+)/i.exec(cacheControl)?.[1] ?? 300);
  cachedKeys = data.keys;
  cacheExpiresAt = Date.now() + Math.min(Math.max(maxAge, 60), 3600) * 1000;
  return cachedKeys;
}

/** Verify Google's signed Pub/Sub push OIDC bearer token. */
export async function verifyGooglePubSubBearer({ authorization, audience, expectedEmail, fetchImpl = fetch, nowSeconds = Math.floor(Date.now() / 1000) }) {
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/i.exec(authorization ?? '');
  if (!match || !audience || !expectedEmail) throw new Error('PUBSUB_AUTH_CONFIGURATION_OR_TOKEN_MISSING');
  const token = match[1];
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('PUBSUB_JWT_INVALID');
  let header; let claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch { throw new Error('PUBSUB_JWT_INVALID'); }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('PUBSUB_JWT_ALGORITHM_INVALID');
  let keys = await loadGoogleKeys(fetchImpl);
  let jwk = keys.find((key) => key.kid === header.kid && key.kty === 'RSA' && key.use === 'sig');
  if (!jwk) {
    cachedKeys = null; cacheExpiresAt = 0;
    keys = await loadGoogleKeys(fetchImpl);
    jwk = keys.find((key) => key.kid === header.kid && key.kty === 'RSA' && key.use === 'sig');
  }
  if (!jwk) throw new Error('PUBSUB_JWT_KEY_UNKNOWN');
  const key = createPublicKey({ key: jwk, format: 'jwk' });
  const valid = verifySignature('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
  if (!valid) throw new Error('PUBSUB_JWT_SIGNATURE_INVALID');
  const issuerValid = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  const audienceValid = claims.aud === audience || (Array.isArray(claims.aud) && claims.aud.includes(audience));
  if (!issuerValid || !audienceValid || claims.email !== expectedEmail || claims.email_verified !== true) throw new Error('PUBSUB_JWT_CLAIMS_INVALID');
  if (!Number.isFinite(claims.exp) || claims.exp <= nowSeconds || !Number.isFinite(claims.iat) || claims.iat > nowSeconds + 60 || claims.iat < nowSeconds - 600) throw new Error('PUBSUB_JWT_EXPIRED_OR_STALE');
  return claims;
}
