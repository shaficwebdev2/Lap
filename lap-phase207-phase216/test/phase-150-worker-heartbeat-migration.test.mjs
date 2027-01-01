import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('worker heartbeat migration is service-role-only and excludes tenant/document payloads', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261218100836_phase_150_worker_heartbeat_and_release_evidence.sql', import.meta.url), 'utf8');
  assert.match(sql, /create table if not exists public\.worker_heartbeats/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /revoke all on public\.worker_heartbeats from anon, authenticated/i);
  assert.match(sql, /grant select, insert, update on public\.worker_heartbeats to service_role/i);
  assert.match(sql, /check \(jsonb_typeof\(capabilities\) = 'object'\)/i);
  assert.doesNotMatch(sql, /document_content|access_token|refresh_token|tenant_id/i);
});
