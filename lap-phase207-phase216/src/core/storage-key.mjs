import { isUUID } from './validation.mjs';
export function createImmutableStorageKey({ tenantId, documentId, versionNumber, sha256Hex, extension }) {
  if (!isUUID(tenantId) || !isUUID(documentId)) throw new Error('Tenant and document IDs must be UUIDs.');
  if (!Number.isSafeInteger(versionNumber) || versionNumber < 1) throw new Error('Version number must be a positive integer.');
  if (!/^[a-f0-9]{64}$/i.test(sha256Hex)) throw new Error('SHA-256 must be 64 hexadecimal characters.');
  const ext = extension.toLowerCase().replace(/^\./, '');
  if (!/^(pdf|jpe?g|png|tiff?|webp|csv|xml)$/.test(ext)) throw new Error('Unsupported storage extension.');
  return `${tenantId}/${documentId}/v${versionNumber}/${sha256Hex.toLowerCase()}.${ext}`;
}
