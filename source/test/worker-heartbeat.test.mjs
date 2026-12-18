import test from 'node:test';
import assert from 'node:assert/strict';
import { persistWorkerHeartbeat, workerHeartbeatPayload, workerOperationalStatus } from '../src/services/worker-heartbeat.mjs';

test('worker heartbeat payload is bounded to lifecycle and boolean capability data', () => {
  const row = workerHeartbeatPayload({ workerId: 'lap-worker-1', status: 'healthy', now: '2026-12-16T10:00:00.000Z', capabilities: { scanner_configured: true, ocr_configured: false, access_token: 'must-not-leak' } });
  assert.equal(row.status, 'healthy');
  assert.equal(row.capabilities.scanner_configured, true);
  assert.equal(row.capabilities.ocr_configured, false);
  assert.equal('access_token' in row.capabilities, false);
  assert.doesNotMatch(JSON.stringify(row), /must-not-leak/);
});

test('worker heartbeat rejects invalid identity and lifecycle state', () => {
  assert.throws(() => workerHeartbeatPayload({ workerId: 'x' }), /WORKER_ID_INVALID/);
  assert.throws(() => workerHeartbeatPayload({ workerId: 'lap-worker', status: 'running' }), /WORKER_STATUS_INVALID/);
});

test('worker heartbeat upserts by stable worker id', async () => {
  let observed;
  const client = { from(table) { assert.equal(table, 'worker_heartbeats'); return { async upsert(row, options) { observed = { row, options }; return { error: null }; } }; } };
  const result = await persistWorkerHeartbeat(client, { workerId: 'lap-worker-1', status: 'starting' });
  assert.equal(observed.options.onConflict, 'worker_id');
  assert.equal(observed.row.worker_id, 'lap-worker-1');
  assert.equal(result.status, 'starting');
});

test('heartbeat write failures are surfaced as a stable non-sensitive code', async () => {
  const client = { from: () => ({ upsert: async () => ({ error: { message: 'secret backend details' } }) }) };
  await assert.rejects(() => persistWorkerHeartbeat(client, { workerId: 'lap-worker-1' }), error => error.code === 'WORKER_HEARTBEAT_WRITE_FAILED' && !error.message.includes('secret backend'));
});


test('worker reports degraded when mandatory scanner or OCR capability is unavailable', () => {
  assert.equal(workerOperationalStatus({ scannerConfigured: false, ocrConfigured: true, requireSecurityScan: true }), 'degraded');
  assert.equal(workerOperationalStatus({ scannerConfigured: true, ocrConfigured: false, requireSecurityScan: true }), 'degraded');
  assert.equal(workerOperationalStatus({ scannerConfigured: true, ocrConfigured: true, requireSecurityScan: true }), 'healthy');
  assert.equal(workerOperationalStatus({ scannerConfigured: false, ocrConfigured: true, requireSecurityScan: false }), 'healthy');
  assert.equal(workerOperationalStatus({ status: 'starting', scannerConfigured: false, ocrConfigured: false }), 'starting');
});
