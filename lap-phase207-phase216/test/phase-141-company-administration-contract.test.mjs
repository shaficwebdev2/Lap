import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const api = await readFile(new URL('../src/http/tenant-admin-api.mjs', import.meta.url), 'utf8');
const onboarding = await readFile(new URL('../src/services/tenant-onboarding.mjs', import.meta.url), 'utf8');

 test('company Team navigation is permission-gated and all onboarding/configuration stays in platform admin', () => {
  assert.match(html, /data-company-view="team"/);
  assert.doesNotMatch(html, /data-company-view="settings"|manage-company|manage-output/);
  assert.match(js, /team:'users\.manage'/);
  assert.doesNotMatch(js, /company\.settings\.manage|showCompanyConfiguration|output-profile|validation-profile/);
  assert.match(js, /if\(view==='team'\)return showStaffPanel\(\)/);
  assert.match(js, /if\(view==='team'\)return showStaffPanel\(\)/);
});

test('company administrator creates employee accounts directly; no invitation flow is introduced', () => {
  assert.match(js, /Create user account/);
  assert.match(js, /credentials to the employee manually/);
  assert.doesNotMatch(js, /send.*invitation|invite.*employee/i);
  assert.match(api, /createTenantMember\(userClient, admin/);
  assert.match(onboarding, /createAuthAccount\(adminClient, memberEmail, memberPassword\)/);
});

test('employee account listing and creation are guarded by users.manage on the server', () => {
  assert.match(onboarding, /requireTenantPermission\(userClient, \{ tenantId, userId: actorUserId, permission: 'users\.manage' \}\)/);
  assert.match(api, /listTenantMembers\(userClient, admin/);
  assert.match(api, /createTenantMember\(userClient, admin/);
});

test('company member role selection keeps supervisor and company-admin roles mutually exclusive', () => {
  assert.match(js, /make_company_admin&&make_supervisor/);
  assert.match(onboarding, /makeCompanyAdmin && makeSupervisor/);
  assert.match(onboarding, /makeCompanyAdmin \? 'company_admin' : makeSupervisor \? 'supervisor' : 'operations_manager'/);
});
