import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const sql = await readFile(new URL('../supabase/migrations/20261214114119_phase_111_platform_owner_control_plane.sql', import.meta.url), 'utf8');
test('platform control plane creates server-only admin, settings, history, support and audit tables', () => {
  for (const table of ['platform_admin_registry','platform_settings','platform_setting_versions','platform_support_sessions','platform_admin_audit']) assert.match(sql, new RegExp(`create table if not exists public\\.${table}`));
  for (const table of ['platform_admin_registry','platform_settings','platform_setting_versions','platform_support_sessions','platform_admin_audit']) assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
  assert.match(sql,/revoke all on public\.platform_admin_registry[\s\S]*from anon, authenticated/);
  assert.match(sql,/grant select, insert, update, delete on public\.platform_admin_registry[\s\S]*to service_role/);
});
test('privileged mutations use atomic RPCs with service-role-only execution', () => {
  for (const fn of ['platform_admin_registry_grant','platform_admin_registry_set_status','platform_admin_set_setting','platform_admin_support_session_open','platform_admin_support_session_close']) {
    assert.match(sql,new RegExp(`create or replace function public\\.${fn}\\(`));
    assert.match(sql,new RegExp(`grant execute on function public\\.${fn}\\(`));
    assert.match(sql,new RegExp(`revoke all on function public\\.${fn}\\(`));
    assert.match(sql,new RegExp(`create or replace function public\\.${fn}\\([\\s\\S]*?security invoker`));
  }
  assert.match(sql,/insert into public\.platform_setting_versions/);
  assert.match(sql,/insert into public\.platform_admin_audit/);
});
test('support sessions are metadata-only and expire within one hour', () => {
  assert.match(sql,/scope text not null default 'metadata_read_only' check \(scope = 'metadata_read_only'\)/);
  assert.match(sql,/expires_at <= starts_at \+ interval '60 minutes'/);
});

test('repeatable live verification SQL checks table and RPC grants without mutating data', async () => {
  const verify = await readFile(new URL('../supabase/verify_platform_admin_control_plane.sql', import.meta.url), 'utf8');
  assert.match(verify,/has_table_privilege\('anon'/);
  assert.match(verify,/has_function_privilege\('authenticated'/);
  assert.doesNotMatch(verify,/\b(insert|update|delete|drop|alter)\s+(into|table|function)/i);
});
