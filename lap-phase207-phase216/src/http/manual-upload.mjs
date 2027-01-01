import { isUUID } from '../core/validation.mjs';
import { readRawBody } from './raw-body.mjs';
import { acceptManualUpload, authorizeManualUpload } from '../services/manual-upload.mjs';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_CONCURRENT_UPLOADS = 2;
const MAX_IN_FLIGHT_UPLOAD_BYTES = 60 * 1024 * 1024;
let activeUploads = 0;
let reservedUploadBytes = 0;

function drainRequest(request) { if (typeof request.resume === 'function') request.resume(); }

function reserveUpload(bytes) {
  if (activeUploads >= MAX_CONCURRENT_UPLOADS || reservedUploadBytes + bytes > MAX_IN_FLIGHT_UPLOAD_BYTES) return false;
  activeUploads++; reservedUploadBytes += bytes; return true;
}

function releaseUpload(bytes) { activeUploads = Math.max(0, activeUploads - 1); reservedUploadBytes = Math.max(0, reservedUploadBytes - bytes); }

/** One file per request keeps memory bounded and makes retries independently idempotent. */
export async function handleManualUpload({ request, env = process.env, adminClientFactory, userClientFactory }) {
  const match = /^\/api\/v1\/tenants\/([0-9a-f-]{36})\/uploads$/.exec(new URL(request.url, 'http://localhost').pathname);
  if (!match || !isUUID(match[1])) { drainRequest(request); return { statusCode: 404, body: { error: 'NOT_FOUND' } }; }
  const tenantId = match[1];
  const authorization = request.headers.authorization ?? '';
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!tokenMatch) { drainRequest(request); return { statusCode: 401, body: { error: 'AUTHENTICATION_REQUIRED' } }; }
  const requestId = request.headers['idempotency-key'];
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(requestId)) { drainRequest(request); return { statusCode: 400, body: { error: 'IDEMPOTENCY_KEY_REQUIRED' } }; }
  let filename;
  try { filename = decodeURIComponent(request.headers['x-file-name'] ?? ''); } catch { drainRequest(request); return { statusCode: 400, body: { error: 'INVALID_FILENAME' } }; }
  const declaredMediaType = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() ?? null;
  if (!filename || filename.length > 240 || /[\\/\0]/.test(filename)) { drainRequest(request); return { statusCode: 400, body: { error: 'INVALID_FILENAME' } }; }
  let declaredBytes = 0;
  let reservationHeld = false;
  try {
    const userFactory = userClientFactory ?? (async (token, runtimeEnv) => (await import('../infra/supabase-user.mjs')).createSupabaseUserClient(token, runtimeEnv));
    const adminFactory = adminClientFactory ?? (async (runtimeEnv) => (await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(runtimeEnv));
    const userClient = await userFactory(tokenMatch[1], env);
    // Authenticate and check tenant membership before accepting a potentially large body.
    const authorizedUserId = await authorizeManualUpload({ userClient, accessToken: tokenMatch[1], tenantId });
    const contentLengthHeader = request.headers['content-length'];
    if (!contentLengthHeader || !/^\d+$/.test(contentLengthHeader) || Number(contentLengthHeader) < 1) { drainRequest(request); return { statusCode: 411, body: { error: 'CONTENT_LENGTH_REQUIRED' } }; }
    declaredBytes = Number(contentLengthHeader);
    if (!Number.isSafeInteger(declaredBytes) || declaredBytes > MAX_UPLOAD_BYTES) { drainRequest(request); return { statusCode: 413, body: { error: 'PAYLOAD_TOO_LARGE' } }; }
    if (!reserveUpload(declaredBytes)) { drainRequest(request); return { statusCode: 429, body: { error: 'UPLOAD_CAPACITY_BUSY' } }; }
    reservationHeld = true;
    const bytes = await readRawBody(request, MAX_UPLOAD_BYTES);
    const adminClient = await adminFactory(env);
    const result = await acceptManualUpload({
      userClient, adminClient, accessToken: tokenMatch[1], tenantId, requestId, authorizedUserId,
      files: [{ originalFilename: filename, declaredMediaType, bytes }],
    });
    return { statusCode: 202, body: { accepted: true, eventId: result.inbound_event_id, attachmentIds: result.attachment_ids, intakeQueued: result.intakeQueued === true } };
  } catch (error) {
    const code = error.code ?? error.message?.split(':')[0] ?? 'UPLOAD_FAILED';
    if (code === 'REQUEST_BODY_TOO_LARGE' || code === 'REQUEST_CONTENT_LENGTH_MISMATCH') { drainRequest(request); return { statusCode: 413, body: { error: 'PAYLOAD_TOO_LARGE' } }; }
    if (code.startsWith('AUTHENTICATION_')) { drainRequest(request); return { statusCode: 401, body: { error: 'AUTHENTICATION_FAILED' } }; }
    if (code === 'TENANT_ACCESS_DENIED' || code === 'TENANT_SUSPENDED') { drainRequest(request); return { statusCode: 403, body: { error: 'TENANT_ACCESS_DENIED' } }; }
    if (['INVALID_TENANT_ID','INVALID_CLIENT_REQUEST_ID','ATTACHMENT_COUNT_OUT_OF_RANGE','UPLOAD_FILE_BYTES_REQUIRED','UPLOAD_FILENAME_REQUIRED','EMPTY_FILE','FILE_TOO_LARGE','INVALID_FILENAME','UNSAFE_FILENAME','UNKNOWN_FILE_CONTENT','EXTENSION_CONTENT_MISMATCH','DECLARED_TYPE_MISMATCH','INVALID_TEXT_ENCODING','BINARY_TEXT_FILE','INVALID_XML_CONTENT'].includes(code)) return { statusCode: 400, body: { error: code } };
    if (typeof request.resume === 'function') request.resume();
    return { statusCode: 503, body: { error: 'UPLOAD_TEMPORARILY_UNAVAILABLE' } };
  } finally {
    if (reservationHeld) releaseUpload(declaredBytes);
  }
}
