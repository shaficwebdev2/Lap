import { extname } from 'node:path';
import { inspectDocument } from '../core/file-inspection.mjs';
import { createImmutableStorageKey } from '../core/storage-key.mjs';
import { uploadOriginalDocument, markInboundAttachmentStored, claimProcessingJobs, claimIntegrationSyncJobs } from '../infra/intake-repository.mjs';
import { completeJob, failJob, heartbeatJob, yieldJob } from '../infra/job-lease.mjs';
import { downloadMetaMedia } from '../providers/meta-whatsapp.mjs';
import { downloadGmailAttachment, downloadGraphAttachment, fetchGmailMessage, listGmailHistory, fetchGraphMessage } from '../providers/google-microsoft-email.mjs';
import { registerGmailMessage, registerGraphMessage } from './provider-registration.mjs';
import { saveIntegrationCredentials } from '../infra/integration-credentials.mjs';
import { registerIntakeReceipt, markIntakeReceiptVerified, markIntakeReceiptQuarantined } from './intake-receipts.mjs';
import { scanFileBuffer } from '../providers/file-scanner.mjs';
import { recordDocumentSecurityScan } from './document-security.mjs';
import { classifyJobFailure } from '../core/retry-policy.mjs';

async function readRegisteredEvent(adminClient, job) {
  const { data: event, error: eventError } = await adminClient.from('inbound_events')
    .select('id,tenant_id,integration_id,provider,provider_event_id,payload_metadata,channel')
    .eq('id', job.entity_id).eq('tenant_id', job.tenant_id).single();
  if (eventError || !event) throw new Error('INBOUND_EVENT_NOT_FOUND');
  const { data: attachments, error: attachmentError } = await adminClient.from('inbound_attachments')
    .select('id,provider_attachment_id,original_filename,declared_media_type,declared_size_bytes,status,storage_object_key,attachment_index')
    .eq('inbound_event_id', event.id).eq('tenant_id', event.tenant_id)
    .order('attachment_index', { ascending: true });
  if (attachmentError || !Array.isArray(attachments) || attachments.length < 1) throw new Error('INBOUND_ATTACHMENTS_NOT_FOUND');
  const { data: integration, error: integrationError } = await adminClient.from('integrations')
    .select('id,provider,channel,status,secret_ref,external_account_ref,config_version')
    .eq('id', event.integration_id).eq('tenant_id', event.tenant_id).single();
  if (integrationError || !integration || integration.status !== 'active' || integration.provider !== event.provider || integration.channel !== event.channel) throw new Error('ACTIVE_INTEGRATION_NOT_FOUND');
  return { event, attachments, integration };
}

async function downloadForAttachment({ event, attachment, credentials, fetchImpl, env = process.env }) {
  if (event.provider === 'meta_whatsapp') {
    return downloadMetaMedia({ mediaId: attachment.provider_attachment_id, accessToken: credentials.accessToken, graphVersion: credentials.graphVersion ?? env.META_GRAPH_VERSION ?? 'v27.0', fetchImpl });
  }
  if (event.provider === 'gmail') {
    return downloadGmailAttachment({ messageId: event.payload_metadata.messageId, attachmentId: attachment.provider_attachment_id, accessToken: credentials.accessToken, fetchImpl });
  }
  if (event.provider === 'microsoft_graph') {
    return downloadGraphAttachment({ messageId: event.payload_metadata.messageId, attachmentId: attachment.provider_attachment_id, accessToken: credentials.accessToken, fetchImpl });
  }
  throw new Error('UNSUPPORTED_INTAKE_PROVIDER');
}

/** Processes one already-leased attachment_ingest job. Secrets are resolved outside the database. */
export async function processAttachmentIngestJob({ adminClient, job, workerId, resolveIntegrationCredentials, fetchImpl = fetch, maxConcurrentDownloads = 3, env = process.env, trackIntakeReceipts = false, fileScanner = null, requireSecurityScan = false }) {
  if (!job?.id || job.status !== 'leased' || job.lease_owner !== workerId) throw new Error('JOB_LEASE_NOT_OWNED');
  if (!Number.isSafeInteger(maxConcurrentDownloads) || maxConcurrentDownloads < 1 || maxConcurrentDownloads > 5) throw new Error('INVALID_DOWNLOAD_CONCURRENCY');
  try {
    const { event, attachments, integration } = await readRegisteredEvent(adminClient, job);
    if(requireSecurityScan&&!fileScanner)throw new Error('MALWARE_SCANNER_NOT_CONFIGURED');
    const scanResults=new Map();
    const downloadedFiles=new Map();
    const pendingAttachments = attachments.filter((a) => !(a.status === 'stored' && a.storage_object_key));
    const credentials = pendingAttachments.length ? await resolveIntegrationCredentials(integration.secret_ref, integration.provider, event.tenant_id) : null;
    if (pendingAttachments.length && !credentials?.accessToken) throw new Error('PROVIDER_CREDENTIALS_UNAVAILABLE');
    let next = 0;
    let firstError = null;
    async function worker() {
      while (true) {
        const index = next++;
        if (index >= attachments.length || firstError) return;
        const attachment = attachments[index];
        if (attachment.status === 'stored' && attachment.storage_object_key) continue;
        try {
          const leaseAlive = await heartbeatJob(adminClient, { jobId: job.id, workerId, extendSeconds: 90 });
          if (!leaseAlive) throw new Error('JOB_LEASE_LOST_DURING_PROCESSING');
          const downloaded = await downloadForAttachment({ event, attachment, credentials, fetchImpl, env });
          const inspected = inspectDocument({ bytes: downloaded.bytes, originalFilename: attachment.original_filename, declaredMediaType: attachment.declared_media_type ?? downloaded.declaredMediaType ?? null });
          downloadedFiles.set(attachment.id,{bytes:downloaded.bytes,inspected});
          if(requireSecurityScan){const scan=await scanFileBuffer({buffer:downloaded.bytes,scanner:fileScanner});scanResults.set(attachment.id,scan);}
          if (attachment.declared_size_bytes != null && Number(attachment.declared_size_bytes) !== inspected.byteSize) throw new Error('DECLARED_ACTUAL_SIZE_MISMATCH');
          const extension = extname(attachment.original_filename).slice(1).toLowerCase();
          const objectKey = createImmutableStorageKey({ tenantId: event.tenant_id, documentId: attachment.id, versionNumber: 1, sha256Hex: inspected.sha256Hex, extension });
          await uploadOriginalDocument(adminClient, { tenantId: event.tenant_id, objectKey, bytes: downloaded.bytes, contentType: inspected.detectedMediaType, sha256: inspected.sha256Hex });
          await markInboundAttachmentStored(adminClient, { tenantId: event.tenant_id, attachmentId: attachment.id, objectKey, sha256: inspected.sha256Hex, byteSize: inspected.byteSize, detectedMediaType: inspected.detectedMediaType });
        } catch (error) { firstError ??= error; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(maxConcurrentDownloads, attachments.length) }, worker));
    if (firstError) throw firstError;
    const { data: materialized, error: materializeError } = await adminClient.rpc('materialize_documents_for_inbound_event', {
      p_tenant_id: event.tenant_id, p_event_id: event.id,
    });
    if (materializeError || materialized?.count !== attachments.length) throw new Error('DOCUMENT_MATERIALIZATION_FAILED');
    if(requireSecurityScan){
      for(const attachment of attachments){
        let stored=downloadedFiles.get(attachment.id);
        if(!stored){const {data:document}=await adminClient.from('documents').select('id,current_version').eq('tenant_id',event.tenant_id).eq('source_attachment_id',attachment.id).maybeSingle();if(!document?.id)throw new Error('DOCUMENT_SECURITY_DOCUMENT_NOT_FOUND');const {data:version}=await adminClient.from('document_versions').select('id,sha256_hex,detected_media_type').eq('tenant_id',event.tenant_id).eq('document_id',document.id).eq('version_number',document.current_version).maybeSingle();if(!version?.id)throw new Error('DOCUMENT_SECURITY_VERSION_NOT_FOUND');const storage=await adminClient.storage.from('shipment-documents').download((await adminClient.from('inbound_attachments').select('storage_object_key').eq('tenant_id',event.tenant_id).eq('id',attachment.id).maybeSingle()).data?.storage_object_key);if(storage.error||!storage.data)throw new Error('DOCUMENT_SECURITY_ORIGINAL_DOWNLOAD_FAILED');stored={bytes:Buffer.from(await storage.data.arrayBuffer()),inspected:{sha256:version.sha256_hex,detectedMediaType:version.detected_media_type}};const rescanned=await scanFileBuffer({buffer:stored.bytes,scanner:fileScanner});scanResults.set(attachment.id,rescanned);}
        const {data:document,error:documentError}=await adminClient.from('documents').select('id,current_version').eq('tenant_id',event.tenant_id).eq('source_attachment_id',attachment.id).maybeSingle();if(documentError||!document?.id)throw new Error('DOCUMENT_SECURITY_DOCUMENT_NOT_FOUND');
        const {data:version,error:versionError}=await adminClient.from('document_versions').select('id,sha256_hex,detected_media_type').eq('tenant_id',event.tenant_id).eq('document_id',document.id).eq('version_number',document.current_version).maybeSingle();if(versionError||!version?.id)throw new Error('DOCUMENT_SECURITY_VERSION_NOT_FOUND');
        const scan=scanResults.get(attachment.id)??{status:'error',scannerName:fileScanner?.name??'configured_scanner',scannerVersion:null,errorCode:'SCANNER_RESULT_MISSING'};
        const recorded=await recordDocumentSecurityScan(adminClient,{tenantId:event.tenant_id,documentId:document.id,documentVersionId:version.id,buffer:stored.bytes,detectedMimeType:version.detected_media_type,sha256:version.sha256_hex,scanResult:{...scan,scannerName:scan.scannerName??fileScanner?.name??'configured_scanner'}});
        if(recorded.quarantined){await adminClient.from('inbound_attachments').update({status:'quarantined'}).eq('tenant_id',event.tenant_id).eq('id',attachment.id);const {data:runs}=await adminClient.from('document_processing_runs').select('id').eq('tenant_id',event.tenant_id).eq('document_id',document.id);for(const run of runs??[])await adminClient.from('jobs').update({status:'cancelled',last_error_code:'DOCUMENT_QUARANTINED',updated_at:new Date().toISOString()}).eq('tenant_id',event.tenant_id).eq('entity_type','document_processing_run').eq('entity_id',run.id).in('status',['queued','retry_wait']);}
      }
    }
    if(trackIntakeReceipts){
      const receiptProvider=event.provider==='manual'?'manual_upload':event.provider;
      for(const attachment of attachments){
        const {data:document,error:documentError}=await adminClient.from('documents').select('id,current_version').eq('tenant_id',event.tenant_id).eq('source_attachment_id',attachment.id).maybeSingle();
        if(documentError||!document?.id)throw new Error('INTAKE_RECEIPT_DOCUMENT_NOT_MATERIALIZED');
        const {data:version,error:versionError}=await adminClient.from('document_versions').select('id,sha256_hex').eq('tenant_id',event.tenant_id).eq('document_id',document.id).eq('version_number',document.current_version).maybeSingle();
        if(versionError||!version?.id||!version.sha256_hex)throw new Error('INTAKE_RECEIPT_VERSION_NOT_VERIFIED');
        const receipt=await registerIntakeReceipt(adminClient,{tenantId:event.tenant_id,provider:receiptProvider,providerEventId:event.provider_event_id,attachmentReference:attachment.id,inboundEventId:event.id});
        await markIntakeReceiptVerified(adminClient,{tenantId:event.tenant_id,receiptId:receipt.id,documentId:document.id,documentVersionId:version.id,sha256:version.sha256_hex});
        if(requireSecurityScan&&scanResults.get(attachment.id)?.status!=='clean')await markIntakeReceiptQuarantined(adminClient,{tenantId:event.tenant_id,receiptId:receipt.id,errorCode:scanResults.get(attachment.id)?.errorCode??'MALWARE_DETECTED'});
      }
    }
    const completed = await completeJob(adminClient, { jobId: job.id, workerId });
    if (!completed) throw new Error('JOB_LEASE_LOST_BEFORE_COMPLETION');
    return { jobId: job.id, eventId: event.id, attachmentCount: attachments.length, documentCount: materialized.count, status: 'succeeded' };
  } catch (error) {
    const errorCode = /^[A-Z0-9_]{3,80}$/.test(error.message) ? error.message : (/^[A-Z0-9_]{3,80}$/.test(error.code ?? '') ? error.code : 'ATTACHMENT_INGEST_FAILED');
    await failJob(adminClient, { jobId: job.id, workerId, errorCode, ...(errorCode==='MALWARE_SCANNER_NOT_CONFIGURED'?{maxAttempts:1}:{}) });
    throw error;
  }
}

async function readIntegrationSyncRequest(adminClient, job) {
  const { data: request, error: requestError } = await adminClient.from('integration_sync_requests')
    .select('id,tenant_id,integration_id,provider,payload,status')
    .eq('id', job.entity_id).eq('tenant_id', job.tenant_id).single();
  if (requestError || !request) throw new Error('INTEGRATION_SYNC_REQUEST_NOT_FOUND');
  const { data: integration, error: integrationError } = await adminClient.from('integrations')
    .select('id,tenant_id,provider,channel,status,secret_ref,config_version')
    .eq('id', request.integration_id).eq('tenant_id', request.tenant_id).single();
  if (integrationError || !integration || integration.status !== 'active' || integration.provider !== request.provider || integration.channel !== 'email') throw new Error('ACTIVE_EMAIL_INTEGRATION_NOT_FOUND');
  return { request, integration };
}

async function markIntegrationSyncRequestSucceeded(adminClient, request) {
  const { data, error } = await adminClient.from('integration_sync_requests')
    .update({ status: 'succeeded', processed_at: new Date().toISOString() })
    .eq('id', request.id).eq('tenant_id', request.tenant_id).select('id').maybeSingle();
  if (error || !data?.id) throw new Error('INTEGRATION_SYNC_REQUEST_FINALIZATION_FAILED');
}

export async function processIntegrationSyncJob({ adminClient, job, workerId, resolveIntegrationCredentials, fetchImpl = fetch, env = process.env }) {
  if (!job?.id || job.status !== 'leased' || job.lease_owner !== workerId || job.entity_type !== 'integration_sync_request' || job.stage !== 'integration_sync') throw new Error('INTEGRATION_SYNC_JOB_LEASE_INVALID');
  try {
    const { request, integration } = await readIntegrationSyncRequest(adminClient, job);
    if (request.status === 'succeeded') {
      const completed = await completeJob(adminClient, { jobId: job.id, workerId });
      if (!completed) throw new Error('JOB_LEASE_LOST_BEFORE_COMPLETION');
      return { jobId: job.id, requestId: request.id, status: 'succeeded', duplicate: true };
    }
    const credentials = await resolveIntegrationCredentials(integration.secret_ref, integration.provider, integration.tenant_id);
    if (!credentials?.accessToken) throw new Error('PROVIDER_CREDENTIALS_UNAVAILABLE');
    if (!(await heartbeatJob(adminClient, { jobId: job.id, workerId, extendSeconds: 90 }))) throw new Error('JOB_LEASE_LOST_DURING_SYNC');
    if (request.provider === 'gmail') {
      const targetHistoryId = String(request.payload.historyId ?? '');
      if (!/^\d+$/.test(targetHistoryId) || !/^\d+$/.test(String(credentials.historyId ?? ''))) throw new Error('GMAIL_HISTORY_CURSOR_INVALID');
      let latestHistoryId = String(request.payload.latestHistoryId ?? credentials.historyId);
      if (BigInt(targetHistoryId) > BigInt(credentials.historyId)) {
        let initialized = request.payload.historySyncInitialized === true;
        let pageToken = request.payload.nextPageToken ?? null;
        let pagesThisRun = 0;
        while (!initialized || pageToken) {
          if (!(await heartbeatJob(adminClient, { jobId: job.id, workerId, extendSeconds: 90 }))) throw new Error('JOB_LEASE_LOST_DURING_SYNC');
          const page = await listGmailHistory({ startHistoryId: credentials.historyId, pageToken, accessToken: credentials.accessToken, fetchImpl });
          if (page.historyId && BigInt(page.historyId) > BigInt(latestHistoryId)) latestHistoryId = String(page.historyId);
          const messageIds = new Set();
          for (const history of page.history ?? []) for (const added of history.messagesAdded ?? []) if (added.message?.id) messageIds.add(added.message.id);
          for (const messageId of messageIds) {
            if (!(await heartbeatJob(adminClient, { jobId: job.id, workerId, extendSeconds: 90 }))) throw new Error('JOB_LEASE_LOST_DURING_SYNC');
            const message = await fetchGmailMessage({ messageId, accessToken: credentials.accessToken, fetchImpl });
            await registerGmailMessage({ adminClient, tenantId: integration.tenant_id, integrationId: integration.id, message });
          }
          initialized = true;
          pageToken = page.nextPageToken ?? null;
          const { data: progress, error: progressError } = await adminClient.from('integration_sync_requests')
            .update({ payload: { ...request.payload, historySyncInitialized: true, nextPageToken: pageToken, latestHistoryId } })
            .eq('id', request.id).eq('tenant_id', request.tenant_id).select('id').maybeSingle();
          if (progressError || !progress?.id) throw new Error('GMAIL_HISTORY_PROGRESS_SAVE_FAILED');
          request.payload = { ...request.payload, historySyncInitialized: true, nextPageToken: pageToken, latestHistoryId };
          pagesThisRun++;
          if (pageToken && pagesThisRun >= 5) {
            const yielded = await yieldJob(adminClient, { jobId: job.id, workerId, delaySeconds: 2 });
            if (!yielded) throw new Error('JOB_LEASE_LOST_DURING_SYNC_YIELD');
            return { jobId: job.id, requestId: request.id, status: yielded === 'dead_letter' ? 'dead_letter' : 'yielded', nextPagePending: yielded !== 'dead_letter' };
          }
        }
        if (BigInt(latestHistoryId) < BigInt(targetHistoryId)) latestHistoryId = targetHistoryId;
        await saveIntegrationCredentials(adminClient, {
          tenantId: integration.tenant_id, integrationId: integration.id,
          credentials: { ...credentials, historyId: latestHistoryId }, env,
        });
      }
    } else if (request.provider === 'microsoft_graph') {
      const messageId = request.payload.messageId;
      if (typeof messageId !== 'string' || !messageId) throw new Error('GRAPH_MESSAGE_ID_INVALID');
      if (!(await heartbeatJob(adminClient, { jobId: job.id, workerId, extendSeconds: 90 }))) throw new Error('JOB_LEASE_LOST_DURING_SYNC');
      const message = await fetchGraphMessage({ messageId, accessToken: credentials.accessToken, fetchImpl });
      await registerGraphMessage({ adminClient, tenantId: integration.tenant_id, integrationId: integration.id, message });
    } else throw new Error('INTEGRATION_SYNC_PROVIDER_UNSUPPORTED');
    await markIntegrationSyncRequestSucceeded(adminClient, request);
    const completed = await completeJob(adminClient, { jobId: job.id, workerId });
    if (!completed) throw new Error('JOB_LEASE_LOST_BEFORE_COMPLETION');
    return { jobId: job.id, requestId: request.id, status: 'succeeded' };
  } catch (error) {
    const errorCode = /^[A-Z0-9_]{3,80}$/.test(error.message) ? error.message : (/^[A-Z0-9_]{3,80}$/.test(error.code ?? '') ? error.code : 'INTEGRATION_SYNC_FAILED');
    await failJob(adminClient, { jobId: job.id, workerId, errorCode });
    throw error;
  }
}

export async function runIntakeWorkerBatch({ adminClient, workerId, resolveIntegrationCredentials, limit = 4, leaseSeconds = 90, fetchImpl = fetch, env = process.env, trackIntakeReceipts = false, fileScanner = null, requireSecurityScan = false }) {
  const perQueueLimit = Math.max(1, Math.min(12, Math.floor(limit / 2)));
  const [attachmentJobs, syncJobs] = await Promise.all([
    claimProcessingJobs(adminClient, { workerId, limit: perQueueLimit, leaseSeconds }),
    claimIntegrationSyncJobs(adminClient, { workerId, limit: perQueueLimit, leaseSeconds }),
  ]);
  const work = [
    ...attachmentJobs.map((job) => async () => processAttachmentIngestJob({ adminClient, job, workerId, resolveIntegrationCredentials, fetchImpl, env, trackIntakeReceipts, fileScanner, requireSecurityScan })),
    ...syncJobs.map((job) => async () => processIntegrationSyncJob({ adminClient, job, workerId, resolveIntegrationCredentials, fetchImpl, env })),
  ];
  const results = await Promise.all(work.map(async (run, index) => {
    const job = [...attachmentJobs, ...syncJobs][index];
    const startedAt=new Date().toISOString();let outcome='retryable_failure';let errorCode=null;
    try {
      const result = await run();
      const ok = result?.status !== 'dead_letter';
      outcome=result?.status==='yielded'?'yielded':ok?'succeeded':'permanent_failure';
      return { ok, result, ...(ok ? {} : { jobId: job.id, errorCode: 'MAX_SYNC_YIELDS_REACHED' }) };
    } catch (error) { errorCode=error.code??error.message??'INTAKE_JOB_FAILED';outcome=classifyJobFailure(errorCode)==='dead_letter'?'permanent_failure':'retryable_failure';return { ok: false, jobId: job.id, errorCode }; }
    finally { try{await adminClient.from('job_attempt_history').insert({tenant_id:job.tenant_id,job_id:job.id,attempt_number:Math.max(1,Number(job.attempts??1)),worker_id:workerId,started_at:startedAt,finished_at:new Date().toISOString(),outcome,error_code:errorCode,duration_ms:Math.max(0,Date.now()-Date.parse(startedAt))});}catch{/* job state and lease remain the authoritative recovery record */} }
  }));
  return { claimed: work.length, results };
}
