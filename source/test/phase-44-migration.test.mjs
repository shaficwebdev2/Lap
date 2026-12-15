import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/migrations/20261212095102_phase_44_suspend_tenant_background_work.sql', import.meta.url), 'utf8');

test('phase 44 restricts all background job claims to active tenants', () => {
  const functions = ['claim_processing_jobs','claim_attachment_ingest_jobs','claim_integration_sync_jobs','claim_document_processing_jobs','claim_notification_outbox'];
  for (const name of functions) assert.match(sql, new RegExp(`create or replace function public\\.${name}`));
  assert.ok((sql.match(/t\.status='active'/g) ?? []).length >= 5);
  assert.match(sql, /join public\.tenants t on t\.id=j\.tenant_id and t\.status='active'/);
  assert.match(sql, /join public\.tenants t on t\.id=o\.tenant_id and t\.status='active'/);
});

test('phase 44 does not delete or immediately dead-letter suspended tenant work', () => {
  assert.doesNotMatch(sql, /delete\s+from\s+public\.(jobs|outbox)/i);
  assert.match(sql, /Existing leased work is allowed to expire/);
  assert.match(sql, /created_at<now\(\)-interval '30 days'/);
});
