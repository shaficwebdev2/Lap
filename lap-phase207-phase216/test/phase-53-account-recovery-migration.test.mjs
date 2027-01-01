import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql=await readFile(new URL('../supabase/migrations/20261212103641_phase_53_member_account_action_recovery.sql',import.meta.url),'utf8');
const workerSql=await readFile(new URL('../supabase/migrations/20261212103739_phase_53_member_account_recovery_worker.sql',import.meta.url),'utf8');
const leaseSql=await readFile(new URL('../supabase/migrations/20261212103959_phase_53_expired_recovery_lease_reclaim.sql',import.meta.url),'utf8');
const allSql=sql+'\n'+workerSql+'\n'+leaseSql;

test('Phase 53 records durable Auth progress without storing credential material',()=>{
  for(const field of ['auth_step','recovery_status','recovery_attempt_count','last_recovery_attempt_at','last_recovery_error_code','recovery_lease_token','recovery_lease_expires_at'])assert.match(sql,new RegExp(`add column if not exists ${field}`));
  assert.match(sql,/password_updated/);assert.match(sql,/legacy_unknown/);assert.doesNotMatch(sql,/password_hash|reset_token|new_password\s+text/i);
});

test('Phase 53 recovery RPCs are service-role-only and lease guarded',()=>{
  for(const name of ['platform_record_member_account_action_step','platform_record_member_account_action_error','platform_claim_member_account_action_recovery','platform_finish_member_account_action_recovery','platform_list_stale_member_account_actions']){
    assert.match(allSql,new RegExp(`revoke all on function public\\.${name}\\(`));
    assert.match(allSql,new RegExp(`grant execute on function public\\.${name}\\(`));
  }
  assert.match(sql,/for update skip locked/i);
  assert.match(workerSql,/platform_list_stale_member_account_actions/);
  assert.match(leaseSql,/recovery_status in \('pending','leased'\)/);
  assert.match(leaseSql,/recovery_lease_expires_at<=now\(\)/);
  assert.match(sql,/recovery_lease_token is distinct from p_lease_token/i);
  assert.match(sql,/manual_review_required/);
});

test('Phase 53 does not delete company, shipment, document or audit history',()=>{
  assert.doesNotMatch(sql,/\b(drop\s+table|truncate|delete\s+from)\s+public\.(tenants|tenant_memberships|shipments|documents|document_versions|audit_events)\b/i);
});
