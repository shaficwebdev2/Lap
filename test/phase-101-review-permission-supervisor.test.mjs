import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/migrations/20261214100000_phase_101_review_permission_and_supervisor_role.sql', import.meta.url), 'utf8');
const service = await readFile(new URL('../src/services/tenant-onboarding.mjs', import.meta.url), 'utf8');
const ui = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');

test('Phase 101 creates shipments.review and assigns it to operational roles, not read-only auditors', () => {
  assert.match(sql, /insert into public\.permissions\(code, description\)[\s\S]*?'shipments\.review'/i);
  assert.match(sql, /r\.code in \('company_admin','operations_manager','document_officer','reviewer_approver','supervisor'\)/i);
  assert.doesNotMatch(sql, /r\.code in \([^)]*read_only_auditor[^)]*\)[\s\S]*?'shipments\.review'/i);
});

test('supervisor inherits operations permissions and alone receives validation blocker override outside company admin', () => {
  assert.match(sql, /join public\.role_permissions manager_permissions on manager_permissions\.role_id = manager\.id/i);
  assert.match(sql, /select r\.id, 'validation\.override_blocker'[\s\S]*?r\.code = 'supervisor'/i);
  assert.doesNotMatch(sql, /r\.code in \([^)]*operations_manager[^)]*\)[\s\S]*?'validation\.override_blocker'/i);
  assert.match(sql, /delete from public\.role_permissions rp[\s\S]*?r\.code = 'company_admin'[\s\S]*?rp\.permission_code = 'validation\.override_blocker'/i);
});

test('direct account creation RPC accepts only the three intended account roles and audits the selected role', () => {
  assert.match(sql, /review_create_tenant_member_v2/i);
  assert.match(sql, /p_role_code not in \('operations_manager','supervisor','company_admin'\)/i);
  assert.match(sql, /jsonb_build_object\('target_user_id', p_new_user_id, 'role_code', p_role_code/i);
  assert.match(sql, /revoke all on function public\.review_create_tenant_member_v2[\s\S]*?from public, anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.review_create_tenant_member_v2[\s\S]*?to service_role/i);
});

test('account service and staff UI expose an explicit supervisor choice without storing passwords', () => {
  assert.match(service, /p_role_code: roleCode/);
  assert.match(ui, /id="staff-supervisor"/);
  assert.match(ui, /make_supervisor/);
  assert.match(ui, /make_company_admin&&make_supervisor/);
});
