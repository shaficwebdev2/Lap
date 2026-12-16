import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/migrations/20261212094841_phase_36_output_profile_change_approval.sql',import.meta.url),'utf8');
test('phase 36 creates tenant-isolated change requests and restricts visibility',()=>{
 assert.match(sql,/create table if not exists public\.tenant_output_profile_change_requests/i);
 assert.match(sql,/foreign key \(tenant_id,draft_profile_id\)/i);
 assert.match(sql,/tenant_output_profile_one_open_change_request_idx/i);
 assert.match(sql,/alter table public\.tenant_output_profile_change_requests enable row level security/i);
 assert.match(sql,/outputs\.approve_profile_change/i);
});
test('phase 36 forbids self-approval and checks the active base version has not changed',()=>{
 assert.match(sql,/v_request\.requested_by=p_actor_user_id[\s\S]*OUTPUT_PROFILE_CHANGE_SELF_APPROVAL_FORBIDDEN/);
 assert.match(sql,/v_active_id is distinct from v_request\.base_profile_id[\s\S]*OUTPUT_CHANGE_BASE_VERSION_STALE/);
 assert.match(sql,/p_decision is null or p_decision not in \('approve','reject'\)/);
});
test('phase 36 publishes by cloning the immutable draft and switching only its exact scope atomically',()=>{
 assert.match(sql,/update public\.tenant_output_profiles set is_active=false where tenant_id=p_tenant_id and target_system=v_request\.target_system/);
 assert.match(sql,/insert into public\.tenant_output_profiles\(tenant_id,name,version,target_system,message_type,profile_key,csv_columns,xml_mapping/);
 assert.match(sql,/status='published',reviewed_by=p_actor_user_id/);
 assert.match(sql,/output\.profile_change_published/);
});
test('phase 36 exposes decision RPCs only to service_role',()=>{
 assert.match(sql,/revoke all on function public\.review_submit_output_profile_change_request[\s\S]*from public,anon,authenticated/i);
 assert.match(sql,/revoke all on function public\.review_decide_output_profile_change_request[\s\S]*from public,anon,authenticated/i);
 assert.match(sql,/grant execute on function public\.review_decide_output_profile_change_request[\s\S]*to service_role/i);
});

test('phase 36 allows company admins to invite a second company administrator',()=>{
 assert.match(sql,/p_role_code not in \('company_admin','document_officer','reviewer_approver','operations_manager','read_only_auditor'\)/);
 assert.match(sql,/create or replace function public\.review_invite_tenant_member/);
});
