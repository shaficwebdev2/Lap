import { isUUID } from './validation.mjs';

export function createFormatSampleStorageKey({ tenantId, sampleId, sha256Hex, extension }) {
  if (!isUUID(tenantId) || !isUUID(sampleId)) throw new Error('FORMAT_SAMPLE_STORAGE_ID_INVALID');
  if (!/^[a-f0-9]{64}$/i.test(sha256Hex ?? '')) throw new Error('FORMAT_SAMPLE_STORAGE_HASH_INVALID');
  const ext = String(extension ?? '').toLowerCase().replace(/^\./, '');
  if (!/^(csv|xlsx|xml|xsd|pdf|png|jpe?g|tiff?|webp|docx|txt)$/.test(ext)) throw new Error('FORMAT_SAMPLE_STORAGE_EXTENSION_INVALID');
  return `${tenantId}/format-onboarding/${sampleId}/${sha256Hex.toLowerCase()}.${ext}`;
}
