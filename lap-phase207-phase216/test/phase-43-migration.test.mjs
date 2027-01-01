import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/migrations/20261212095030_phase_43_platform_company_configuration.sql', import.meta.url), 'utf8');

test('phase 43 exposes only service-role platform configuration RPCs', () => {
  assert.match(sql, /platform_save_tenant_operational_profile/);
  assert.match(sql, /platform_set_tenant_onboarding_step/);
  assert.match(sql, /revoke all on function public\.platform_save_tenant_operational_profile[\s\S]*from public,anon,authenticated/i);
  assert.match(sql, /revoke all on function public\.platform_set_tenant_onboarding_step[\s\S]*from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\.platform_save_tenant_operational_profile[\s\S]*to service_role/i);
  assert.match(sql, /grant execute on function public\.platform_set_tenant_onboarding_step[\s\S]*to service_role/i);
});

test('phase 43 records platform actor, reason and metadata in same transaction', () => {
  assert.equal((sql.match(/'platform_support'/g) ?? []).length, 2);
  assert.match(sql, /platform\.company_operational_profile_updated/);
  assert.match(sql, /platform\.company_onboarding_step_updated/);
  assert.match(sql, /reason,metadata/);
  assert.match(sql, /for update/);
});
