import { randomUUID, createHash } from 'node:crypto';
import { isUUID } from '../core/validation.mjs';
import { ingestProviderEvent } from './intake-orchestrator.mjs';

/**
 * Authenticated manual upload boundary. Tenant access is checked using the
 * caller's RLS-scoped client before the server-only admin client is used.
 */
export async function authorizeManualUpload({ userClient, accessToken, tenantId }) {
  if (!isUUID(tenantId)) throw new Error('INVALID_TENANT_ID');
  if (typeof accessToken !== 'string' || !accessToken) throw new Error('AUTHENTICATION_REQUIRED');
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  const user = authData?.user;
  if (authError || !user?.id) throw new Error('AUTHENTICATION_INVALID');
  const { data: membership, error: membershipError } = await userClient
    .from('tenant_memberships').select('tenant_id,tenants!inner(status)')
    .eq('tenant_id', tenantId).eq('user_id', user.id).eq('status', 'active').maybeSingle();
  if (membershipError || !membership) throw new Error('TENANT_ACCESS_DENIED');
  if (membership.tenants && membership.tenants.status !== 'active') throw new Error('TENANT_SUSPENDED');
  return user.id;
}

export async function acceptManualUpload({ userClient, adminClient, accessToken, tenantId, files, requestId = randomUUID(), authorizedUserId = null }) {
  if (!isUUID(tenantId)) throw new Error('INVALID_TENANT_ID');
  if (!Array.isArray(files) || files.length < 1 || files.length > 25) throw new Error('ATTACHMENT_COUNT_OUT_OF_RANGE');
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(requestId)) throw new Error('INVALID_CLIENT_REQUEST_ID');
  const userId = authorizedUserId ?? await authorizeManualUpload({ userClient, accessToken, tenantId });
  if (typeof userId !== 'string' || !userId) throw new Error('AUTHENTICATION_INVALID');
  for (const file of files) {
    if (!Buffer.isBuffer(file.bytes) || file.bytes.length === 0) throw new Error('UPLOAD_FILE_BYTES_REQUIRED');
    if (typeof file.originalFilename !== 'string' || !file.originalFilename.trim()) throw new Error('UPLOAD_FILENAME_REQUIRED');
  }
  const { data: integrationId, error: integrationError } = await adminClient.rpc('ensure_manual_upload_integration', { p_tenant_id: tenantId });
  if (integrationError || !integrationId) throw new Error(`MANUAL_INTEGRATION_PROVISION_FAILED:${integrationError?.code ?? 'NOT_CONFIRMED'}`);
  const rawPayload = Buffer.from(JSON.stringify({
    tenantId, userId, requestId,
    files: files.map((f) => ({ name: f.originalFilename, size: f.bytes.length, sha256: createHash('sha256').update(f.bytes).digest('hex') })),
  }));
  const providerEventId = `manual:${requestId}`;
  const result = await ingestProviderEvent({
    adminClient, tenantId, integrationId,
    provider: 'manual', channel: 'manual_upload', providerEventId,
    rawPayload, payloadMetadata: { source: 'manual_upload', submittedBy: userId, fileCount: files.length, requestDigest: createHash('sha256').update(rawPayload).digest('hex') },
    attachments: files.map((f, index) => ({ providerAttachmentId: `manual-${index}`, originalFilename: f.originalFilename, declaredMediaType: f.declaredMediaType ?? null, declaredSizeBytes: f.bytes.length })),
    downloadAttachment: async (descriptor) => {
      const match = /^manual-(\d+)$/.exec(descriptor.providerAttachmentId ?? '');
      const index = match ? Number(match[1]) : -1;
      if (index < 0 || index >= files.length) throw new Error('MANUAL_UPLOAD_FILE_MAPPING_FAILED');
      return { bytes: files[index].bytes, declaredMediaType: files[index].declaredMediaType ?? null };
    },
  });
  const { data: completed, error: completionError } = await adminClient.rpc('complete_manual_upload_intake', {
    p_tenant_id: tenantId, p_event_id: result.inbound_event_id,
  });
  if (completionError || completed !== true) throw new Error(`MANUAL_UPLOAD_FINALIZATION_FAILED:${completionError?.code ?? 'NOT_CONFIRMED'}`);
  return { ...result, jobCompleted: true };
}
