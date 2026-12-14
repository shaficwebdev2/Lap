import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/migrations/20261214101000_phase_102_manual_upload_worker_scan_handoff.sql', import.meta.url), 'utf8');
const service = await readFile(new URL('../src/services/manual-upload.mjs', import.meta.url), 'utf8');
const worker = await readFile(new URL('../src/services/intake-worker.mjs', import.meta.url), 'utf8');

test('Phase 102 allows manual intake jobs only after every attachment is stored', () => {
  assert.match(sql, /e\.provider <> 'manual'[\s\S]*?or \([\s\S]*?a\.status <> 'stored' or a\.storage_object_key is null/i);
  assert.match(sql, /exists \([\s\S]*?from public\.inbound_attachments a[\s\S]*?\)/i);
  assert.match(sql, /for update of j skip locked/i);
});

test('manual upload leaves its attachment job queued for scanning, receipts and materialization', () => {
  assert.match(service, /intakeQueued: true/);
  assert.doesNotMatch(service, /complete_manual_upload_intake/);
  assert.match(worker, /if\(requireSecurityScan&&!fileScanner\)throw new Error\('MALWARE_SCANNER_NOT_CONFIGURED'\)/);
  assert.match(worker, /recordDocumentSecurityScan/);
  assert.match(worker, /markIntakeReceiptVerified/);
});

test('manual attachment claim RPC remains service-role-only', () => {
  assert.match(sql, /revoke all on function public\.claim_attachment_ingest_jobs[\s\S]*?from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.claim_attachment_ingest_jobs[\s\S]*?to service_role/i);
});
