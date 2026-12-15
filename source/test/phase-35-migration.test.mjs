import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/migrations/20261212094724_phase_35_tenant_onboarding_configuration.sql',import.meta.url),'utf8');
test('phase 35 migration creates tenant-scoped operational profile and ordered checklist with RLS',()=>{
 assert.match(sql,/create table if not exists public\.tenant_operational_profiles/i);
 assert.match(sql,/create table if not exists public\.tenant_onboarding_steps/i);
 assert.match(sql,/alter table public\.tenant_operational_profiles enable row level security/i);
 assert.match(sql,/alter table public\.tenant_onboarding_steps enable row level security/i);
 assert.match(sql,/after insert on public\.tenants/i);
});
test('phase 35 migration grants settings permission only to company administrators',()=>{
 assert.match(sql,/company\.settings\.manage/i);
 assert.match(sql,/where scope='tenant' and code='company_admin'/i);
 assert.match(sql,/revoke all on function public\.review_save_tenant_operational_profile[\s\S]*from public,anon,authenticated/i);
 assert.match(sql,/revoke all on function public\.review_set_tenant_onboarding_step[\s\S]*from public,anon,authenticated/i);
});
test('phase 35 migration requires ordered onboarding evidence and published/generated outputs',()=>{
 assert.match(sql,/ONBOARDING_PREVIOUS_STEP_INCOMPLETE/);
 assert.match(sql,/ONBOARDING_EVIDENCE_REQUIRED/);
 assert.match(sql,/ONBOARDING_PUBLISHED_OUTPUT_PROFILE_REQUIRED/);
 assert.match(sql,/ONBOARDING_SAMPLE_OUTPUT_REQUIRED/);
});

test('phase 35 onboarding gates require company identity, an active administrator and a real intake source',()=>{
 assert.match(sql,/ONBOARDING_COMPANY_PROFILE_REQUIRED/);
 assert.match(sql,/ONBOARDING_ACTIVE_COMPANY_ADMIN_REQUIRED/);
 assert.match(sql,/ONBOARDING_DOCUMENT_INTAKE_SOURCE_REQUIRED/);
 assert.match(sql,/public\.documents[\s\S]*public\.integrations/);
});

test('phase 35 stores blocker reasons as well as completion evidence',()=>{
 assert.match(sql,/p_status in \('completed','blocked'\)/);
 assert.match(sql,/evidence_summary=case when p_status in \('completed','blocked'\)/);
});

test('phase 35 installs its tenant-initialization trigger in the existing app_private schema',()=>{
 assert.match(sql,/create or replace function app_private\.initialize_tenant_onboarding\(\)/i);
 assert.match(sql,/execute function app_private\.initialize_tenant_onboarding\(\)/i);
 assert.match(sql,/revoke all on function app_private\.initialize_tenant_onboarding\(\)/i);
 assert.doesNotMatch(sql,/public\.app_private\./i);
});

test('phase 35 function grants and revokes match the exact 11-argument profile RPC signature',()=>{
 const signature='uuid,uuid,text,text,text,text,text,text,text,text[],text[]';
 assert.ok(sql.includes(`revoke all on function public.review_save_tenant_operational_profile(${signature}) from public,anon,authenticated;`));
 assert.ok(sql.includes(`grant execute on function public.review_save_tenant_operational_profile(${signature}) to service_role;`));
});
