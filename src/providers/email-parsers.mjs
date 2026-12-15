import { ProviderDownloadError } from './bounded-fetch.mjs';

function decodeBase64Url(value) {
  if (typeof value !== 'string') throw new ProviderDownloadError('EMAIL_BASE64_INVALID');
  const match = /^([A-Za-z0-9+/_-]*)(={0,2})$/.exec(value);
  if (!match || match[1].length % 4 === 1 || (match[2] && (match[1].length + match[2].length) % 4 !== 0)) throw new ProviderDownloadError('EMAIL_BASE64_INVALID');
  let encoded = match[1].replace(/-/g, '+').replace(/_/g, '/');
  encoded += match[2] || '='.repeat((4 - encoded.length % 4) % 4);
  return Buffer.from(encoded, 'base64');
}

function safeName(value, fallback) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 240 || /[\\/\0]/.test(name) || name === '.' || name === '..') return fallback;
  return name;
}

/** Extracts attachment metadata from a Gmail message payload; no message body is trusted as instructions. */
export function parseGmailAttachmentMetadata(message) {
  if (!message || typeof message.id !== 'string' || !message.payload) throw new ProviderDownloadError('GMAIL_MESSAGE_SHAPE_INVALID');
  const found = [];
  function visit(part) {
    if (!part || typeof part !== 'object') return;
    const body = part.body ?? {};
    if (part.filename && body.attachmentId) {
      found.push({
        providerAttachmentId: body.attachmentId,
        originalFilename: safeName(part.filename, `gmail-attachment-${found.length + 1}.bin`),
        declaredMediaType: typeof part.mimeType === 'string' ? part.mimeType : null,
        declaredSizeBytes: Number.isSafeInteger(body.size) && body.size >= 0 ? body.size : null,
        messageId: message.id,
      });
    }
    for (const child of part.parts ?? []) visit(child);
  }
  visit(message.payload);
  if (found.length > 25) throw new ProviderDownloadError('EMAIL_ATTACHMENT_COUNT_EXCEEDED');
  return found;
}

/** Microsoft Graph attachment metadata; inline signature images are excluded by default. */
export function parseGraphAttachmentMetadata(message) {
  if (!message || typeof message.id !== 'string' || !Array.isArray(message.attachments)) throw new ProviderDownloadError('GRAPH_MESSAGE_SHAPE_INVALID');
  const found = message.attachments.filter((a) => a && a.isInline !== true && a['@odata.type'] === '#microsoft.graph.fileAttachment').map((a, i) => ({
    providerAttachmentId: a.id,
    originalFilename: safeName(a.name, `graph-attachment-${i + 1}.bin`),
    declaredMediaType: typeof a.contentType === 'string' ? a.contentType : null,
    declaredSizeBytes: Number.isSafeInteger(a.size) && a.size >= 0 ? a.size : null,
    messageId: message.id,
  }));
  if (found.length > 25) throw new ProviderDownloadError('EMAIL_ATTACHMENT_COUNT_EXCEEDED');
  return found;
}

export function decodeGraphBase64Attachment(contentBytes, maxBytes = 50 * 1024 * 1024) {
  const bytes = decodeBase64Url(contentBytes);
  if (!bytes.length || bytes.length > maxBytes) throw new ProviderDownloadError('GRAPH_ATTACHMENT_SIZE_INVALID');
  return bytes;
}
