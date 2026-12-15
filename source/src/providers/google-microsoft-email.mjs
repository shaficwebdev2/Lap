import { fetchBoundedBytes, ProviderDownloadError } from './bounded-fetch.mjs';

export async function downloadGmailAttachment({ messageId, attachmentId, accessToken, fetchImpl = fetch, maxBytes = 50 * 1024 * 1024 }) {
  if (!messageId || !attachmentId || !accessToken) throw new ProviderDownloadError('GMAIL_ATTACHMENT_ARGUMENTS_MISSING');
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`;
  const result = await fetchBoundedBytes(url, { bearerToken: accessToken, allowedHosts: ['gmail.googleapis.com'], maxBytes: Math.min(Math.ceil(maxBytes * 4 / 3) + 4096, 70 * 1024 * 1024), fetchImpl, accept: 'application/json' });
  let payload;
  try { payload = JSON.parse(result.bytes.toString('utf8')); } catch { throw new ProviderDownloadError('GMAIL_ATTACHMENT_RESPONSE_INVALID'); }
  if (typeof payload.data !== 'string') throw new ProviderDownloadError('GMAIL_ATTACHMENT_DATA_MISSING');
  const encodedUrlSafe = payload.data;
  const match = /^([A-Za-z0-9+/_-]*)(={0,2})$/.exec(encodedUrlSafe);
  if (!match || match[1].length % 4 === 1 || (match[2] && (match[1].length + match[2].length) % 4 !== 0)) throw new ProviderDownloadError('GMAIL_ATTACHMENT_BASE64_INVALID');
  let encoded = match[1].replace(/-/g, '+').replace(/_/g, '/');
  encoded += match[2] || '='.repeat((4 - encoded.length % 4) % 4);
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length) throw new ProviderDownloadError('PROVIDER_EMPTY_RESPONSE');
  if (bytes.length > maxBytes || (Number.isSafeInteger(payload.size) && payload.size !== bytes.length)) throw new ProviderDownloadError('GMAIL_ATTACHMENT_SIZE_INVALID');
  return { bytes, declaredSizeBytes: bytes.length, declaredMediaType: null };
}

export async function downloadGraphAttachment({ messageId, attachmentId, accessToken, fetchImpl = fetch, maxBytes = 50 * 1024 * 1024 }) {
  if (!messageId || !attachmentId || !accessToken) throw new ProviderDownloadError('GRAPH_ATTACHMENT_ARGUMENTS_MISSING');
  const url = `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/$value`;
  return fetchBoundedBytes(url, { bearerToken: accessToken, allowedHosts: ['graph.microsoft.com'], maxBytes, fetchImpl });
}

export async function fetchGmailMessage({ messageId, accessToken, fetchImpl = fetch, maxBytes = 40 * 1024 * 1024 }) {
  if (!messageId || !accessToken) throw new ProviderDownloadError('GMAIL_MESSAGE_ARGUMENTS_MISSING');
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`;
  const result = await fetchBoundedBytes(url, { bearerToken: accessToken, allowedHosts: ['gmail.googleapis.com'], maxBytes, fetchImpl, accept: 'application/json' });
  try { return JSON.parse(result.bytes.toString('utf8')); }
  catch { throw new ProviderDownloadError('GMAIL_MESSAGE_RESPONSE_INVALID'); }
}

export async function fetchGraphMessage({ messageId, accessToken, fetchImpl = fetch, maxBytes = 1024 * 1024 }) {
  if (!messageId || !accessToken) throw new ProviderDownloadError('GRAPH_MESSAGE_ARGUMENTS_MISSING');
  const select = 'id,subject,from,receivedDateTime,hasAttachments';
  const expand = 'attachments($select=id,name,contentType,size,isInline)';
  const url = `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}?$select=${encodeURIComponent(select)}&$expand=${encodeURIComponent(expand)}`;
  const result = await fetchBoundedBytes(url, { bearerToken: accessToken, allowedHosts: ['graph.microsoft.com'], maxBytes, fetchImpl, accept: 'application/json' });
  try { return JSON.parse(result.bytes.toString('utf8')); }
  catch { throw new ProviderDownloadError('GRAPH_MESSAGE_RESPONSE_INVALID'); }
}

export async function listGmailHistory({ startHistoryId, accessToken, pageToken, fetchImpl = fetch, maxBytes = 1024 * 1024 }) {
  if (!/^\d+$/.test(String(startHistoryId ?? '')) || !accessToken) throw new ProviderDownloadError('GMAIL_HISTORY_ARGUMENTS_INVALID');
  const params = new URLSearchParams({ startHistoryId: String(startHistoryId), historyTypes: 'messageAdded', maxResults: '500' });
  if (pageToken) params.set('pageToken', pageToken);
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/history?${params.toString()}`;
  const result = await fetchBoundedBytes(url, { bearerToken: accessToken, allowedHosts: ['gmail.googleapis.com'], maxBytes, fetchImpl, accept: 'application/json' });
  try { return JSON.parse(result.bytes.toString('utf8')); }
  catch { throw new ProviderDownloadError('GMAIL_HISTORY_RESPONSE_INVALID'); }
}
