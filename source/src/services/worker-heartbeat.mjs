
export function workerOperationalStatus({ status = 'healthy', scannerConfigured = false, ocrConfigured = false, requireSecurityScan = true } = {}) {
  if (status !== 'healthy') return status;
  if ((requireSecurityScan && !scannerConfigured) || !ocrConfigured) return 'degraded';
  return 'healthy';
}

const CAPABILITY_KEYS = ['intake','document_processing','notification_delivery','account_recovery','scanner_configured','ocr_configured','demo_processing_enabled'];

export function workerHeartbeatPayload({ workerId, status = 'healthy', capabilities = {}, now = new Date().toISOString() }) {
  if (typeof workerId !== 'string' || workerId.trim().length < 3 || workerId.length > 160) throw new Error('WORKER_ID_INVALID');
  if (!['starting','healthy','degraded','stopping','stopped'].includes(status)) throw new Error('WORKER_STATUS_INVALID');
  const safeCapabilities = Object.fromEntries(CAPABILITY_KEYS.map(key => [key, capabilities[key] === true]));
  return { worker_id: workerId, service_name: 'lap-worker', status, last_seen_at: now, updated_at: now, capabilities: safeCapabilities };
}

export async function persistWorkerHeartbeat(adminClient, input) {
  if (!adminClient?.from) throw new Error('WORKER_HEARTBEAT_CLIENT_REQUIRED');
  const payload = workerHeartbeatPayload(input);
  const { error } = await adminClient.from('worker_heartbeats').upsert(payload, { onConflict: 'worker_id' });
  if (error) throw Object.assign(new Error('WORKER_HEARTBEAT_WRITE_FAILED'), { code: 'WORKER_HEARTBEAT_WRITE_FAILED' });
  return payload;
}
