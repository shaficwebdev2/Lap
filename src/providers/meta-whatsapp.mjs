import { fetchBoundedBytes, ProviderDownloadError } from './bounded-fetch.mjs';

const GRAPH_HOSTS = ['graph.facebook.com'];
const MEDIA_HOSTS = ['lookaside.fbsbx.com', 'fbcdn.net'];

export function parseMetaWebhook(payload) {
  if (!payload || payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
    throw new ProviderDownloadError('META_WEBHOOK_SHAPE_INVALID');
  }
  const events = [];
  for (const entry of payload.entry) {
    if (!Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      const value = change?.value;
      if (change?.field !== 'messages' || !Array.isArray(value?.messages)) continue;
      const metadata = value.metadata ?? {};
      for (const message of value.messages) {
        const media = ['document', 'image'].find((kind) => message?.[kind]?.id);
        if (!media) continue;
        const item = message[media];
        const imageExtensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/tiff': 'tiff' };
        const imageExtension = imageExtensions[item.mime_type];
        if (media === 'image' && !imageExtension) throw new ProviderDownloadError('META_IMAGE_MEDIA_TYPE_UNSUPPORTED');
        const originalFilename = media === 'document' ? item.filename : `${item.id}.${imageExtension}`;
        if (typeof originalFilename !== 'string' || !originalFilename.trim()) throw new ProviderDownloadError('META_ATTACHMENT_FILENAME_MISSING');
        events.push({
          providerEventId: message.id,
          providerAttachmentId: item.id,
          originalFilename,
          declaredMediaType: item.mime_type ?? null,
          declaredSizeBytes: null,
          sender: message.from ?? null,
          phoneNumberId: metadata.phone_number_id ?? null,
          messageTimestamp: message.timestamp ?? null,
          mediaKind: media,
        });
      }
    }
  }
  return events;
}

export async function downloadMetaMedia({ mediaId, accessToken, graphVersion = 'v27.0', fetchImpl = fetch, maxBytes }) {
  if (!/^\d+$/.test(String(mediaId)) && !/^[A-Za-z0-9_-]{8,256}$/.test(String(mediaId))) throw new ProviderDownloadError('META_MEDIA_ID_INVALID');
  if (!accessToken) throw new ProviderDownloadError('META_ACCESS_TOKEN_MISSING');
  if (!/^v\d+\.\d+$/.test(graphVersion)) throw new ProviderDownloadError('META_GRAPH_VERSION_INVALID');
  const metadataUrl = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(mediaId)}`;
  const metadata = await fetchBoundedBytes(metadataUrl, { bearerToken: accessToken, allowedHosts: GRAPH_HOSTS, maxBytes: 64 * 1024, fetchImpl, accept: 'application/json' });
  let parsed;
  try { parsed = JSON.parse(metadata.bytes.toString('utf8')); } catch { throw new ProviderDownloadError('META_MEDIA_METADATA_INVALID'); }
  if (typeof parsed.url !== 'string') throw new ProviderDownloadError('META_MEDIA_URL_MISSING');
  const media = await fetchBoundedBytes(parsed.url, { bearerToken: accessToken, allowedHosts: MEDIA_HOSTS, maxBytes, fetchImpl });
  if (parsed.file_size && Number(parsed.file_size) !== media.bytes.length) throw new ProviderDownloadError('META_MEDIA_SIZE_MISMATCH');
  return { ...media, declaredMediaType: parsed.mime_type ?? media.declaredMediaType };
}
