import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/migrations/20261212095738_phase_51_direct_account_lifecycle.sql',import.meta.url),'utf8');

test('phase 51 creates a server-only account-action ledger without credential columns',()=>{
 assert.match(sql,/create table if not exists public\.tenant_member_account_actions/i);
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/revoke all on public\.tenant_member_account_actions from anon,authenticated/i);
 assert.match(sql,/grant all on public\.tenant_member_account_actions to service_role/i);
 assert.doesNotMatch(sql,/password_hash|password_plaintext|reset_token|access_token|refresh_token/i);
});

test('phase 51 direct employee creation creates an active operational employee by default',()=>{
 assert.match(sql,/review_create_tenant_member/i);
 assert.match(sql,/case when coalesce\(p_make_company_admin,false\) then 'company_admin' else 'operations_manager' end/i);
 assert.match(sql,/values\(p_tenant_id,p_new_user_id,'active'\)/i);
 assert.match(sql,/USER_ALREADY_LINKED_TO_COMPANY/i);
 assert.match(sql,/tenant\.member_created/i);
});

test('phase 51 platform tenant creation creates the first company administrator as active',()=>{
 assert.match(sql,/platform_create_tenant_with_owner/i);
 assert.match(sql,/values\(v_tenant\.id,p_owner_user_id,'active'\)/i);
 assert.match(sql,/owner_role','company_admin'/i);
 assert.match(sql,/PLATFORM_CHANGE_REASON_REQUIRED/i);
});

test('phase 51 deactivation and reactivation revoke sessions and preserve history',()=>{
 assert.match(sql,/delete from auth\.sessions where user_id=v_member\.user_id/i);
 assert.match(sql,/update public\.tenant_memberships set status='revoked'/i);
 assert.match(sql,/update public\.tenant_memberships set status='active'/i);
 assert.match(sql,/LAST_ACTIVE_COMPANY_ADMIN_REQUIRED/i);
 assert.match(sql,/tenant\.member_'\|\|p_action_type/i);
 assert.match(sql,/v_new_status:='revoked'/i);
 assert.doesNotMatch(sql,/delete from public\.tenant_memberships/i);
 assert.doesNotMatch(sql,/delete from auth\.users/i);
});

test('phase 51 password reset uses action tracking and never stores or audits the password',()=>{
 assert.match(sql,/password_reset/i);
 assert.match(sql,/review_begin_member_account_action/i);
 assert.match(sql,/review_finish_member_account_action/i);
 assert.doesNotMatch(sql,/p_password|new_password|password_value/i);
});

test('phase 51 removes legacy invitation RPCs and blocks invited membership status',()=>{
 assert.match(sql,/drop function if exists public\.review_invite_tenant_member/i);
 assert.match(sql,/drop function if exists public\.review_accept_pending_tenant_memberships/i);
 assert.match(sql,/status in \('active','suspended','revoked'\)/i);
 assert.match(sql,/PENDING_INVITATIONS_MUST_BE_RESOLVED_BEFORE_PHASE_51/i);
});

test('phase 51 privileged RPCs are service-role-only',()=>{
 for(const name of ['review_create_tenant_member','platform_create_tenant_with_owner','review_begin_member_account_action','review_finish_member_account_action']){
  assert.match(sql,new RegExp(`revoke all on function public\\.${name}\\([\\s\\S]*?from public,anon,authenticated`,'i'));
  assert.match(sql,new RegExp(`grant execute on function public\\.${name}\\([\\s\\S]*?to service_role`,'i'));
 }
});
