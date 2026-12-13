import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { inspectDocument } from '../core/file-inspection.mjs';
import { createImmutableStorageKey } from '../core/storage-key.mjs';
import { createInboundIdempotencyKey } from '../core/idempotency.mjs';
import { registerInboundIntake, uploadOriginalDocument, markInboundAttachmentStored } from '../infra/intake-repository.mjs';

/**
 * Durable intake coordinator. Event + attachment metadata + job are registered
 * first. Each original is then validated, uploaded create-only, and committed
 * to the attachment row. A retry can safely resume already stored attachments.
 */
export async function ingestProviderEvent({
  adminClient, tenantId, integrationId, provider, channel, providerEventId,
  rawPayload, payloadMetadata = {}, attachments, downloadAttachment,
  maxConcurrentDownloads = 3, correlationId = randomUUID(),
}) {
  if (!Buffer.isBuffer(rawPayload) || rawPayload.length === 0) throw new Error('RAW_PROVIDER_PAYLOAD_REQUIRED');
  if (!Array.isArray(attachments) || attachments.length < 1 || attachments.length > 25) throw new Error('ATTACHMENT_COUNT_OUT_OF_RANGE');
  if (typeof downloadAttachment !== 'function') throw new Error('ATTACHMENT_DOWNLOADER_REQUIRED');
  if (!Number.isSafeInteger(maxConcurrentDownloads) || maxConcurrentDownloads < 1 || maxConcurrentDownloads > 5) throw new Error('INVALID_DOWNLOAD_CONCURRENCY');
  const idempotencyKey = createInboundIdempotencyKey({ tenantId, provider, providerEventId, payloadBytes: rawPayload });
  const registered = await registerInboundIntake(adminClient, {
    tenantId, integrationId, provider, channel, providerEventId, idempotencyKey,
    rawPayload, payloadMetadata, correlationId,
    attachments: attachments.map((a) => ({
      providerAttachmentId: a.providerAttachmentId,
      originalFilename: a.originalFilename,
      declaredMediaType: a.declaredMediaType ?? null,
      declaredSizeBytes: a.declaredSizeBytes ?? null,
    })),
  });

  const results = new Array(attachments.length);
  let next = 0;
  let firstError = null;
  async function worker() {
    while (true) {
      const index = next++;
      if (index >= attachments.length || firstError) return;
      const descriptor = attachments[index];
      try {
        const downloaded = await downloadAttachment(descriptor);
        const inspected = inspectDocument({
          bytes: downloaded.bytes,
          originalFilename: descriptor.originalFilename,
          declaredMediaType: descriptor.declaredMediaType ?? downloaded.declaredMediaType ?? null,
        });
        if (descriptor.declaredSizeBytes != null && descriptor.declaredSizeBytes !== inspected.byteSize) throw new Error('DECLARED_ACTUAL_SIZE_MISMATCH');
        const extension = extname(descriptor.originalFilename).slice(1).toLowerCase();
        const attachmentId = registered.attachment_ids[index];
        const objectKey = createImmutableStorageKey({ tenantId, documentId: attachmentId, versionNumber: 1, sha256Hex: inspected.sha256Hex, extension });
        await uploadOriginalDocument(adminClient, {
          tenantId, objectKey, bytes: downloaded.bytes,
          contentType: inspected.detectedMediaType, sha256: inspected.sha256Hex,
        });
        await markInboundAttachmentStored(adminClient, {
          tenantId, attachmentId, objectKey, sha256: inspected.sha256Hex,
          byteSize: inspected.byteSize, detectedMediaType: inspected.detectedMediaType,
        });
        results[index] = { attachmentId, objectKey, ...inspected, status: 'stored' };
      } catch (error) {
        firstError ??= error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(maxConcurrentDownloads, attachments.length) }, worker));
  if (firstError) {
    const wrapped = new Error(`INTAKE_ATTACHMENT_PROCESSING_FAILED:${firstError.code ?? firstError.message}`);
    wrapped.cause = firstError;
    wrapped.inboundEventId = registered.inbound_event_id;
    wrapped.jobId = registered.job_id;
    wrapped.attachmentResults = results;
    throw wrapped;
  }
  return { ...registered, attachments: results, status: 'stored' };
}
