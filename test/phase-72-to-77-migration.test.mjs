import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/migrations/20261212160000_phases_72_to_77_platform_managed_output_profiles.sql',import.meta.url),'utf8');
test('Phases 72-77 migration adds immutable onboarding evidence and CSV options to profile versions',()=>{
 assert.match(sql,/add column if not exists csv_options jsonb not null default '\{\}'::jsonb/i);
 assert.match(sql,/add column if not exists onboarding_session_id uuid/i);
 assert.match(sql,/add column if not exists onboarding_evidence jsonb not null default '\[\]'::jsonb/i);
 assert.match(sql,/allowed_mime_types=array\['application\/xml','text\/xml','application\/json'\]/i);
});
test('platform output-profile RPCs are restricted to service_role and audited',()=>{
 for(const fn of ['platform_record_format_sample_scan','platform_record_xsd_bundle_upload','platform_save_company_output_profile_draft','platform_record_output_profile_preview','platform_publish_company_output_profile']){
  assert.match(sql,new RegExp(`revoke all on function public\\.${fn}\\(`));
  assert.match(sql,new RegExp(`grant execute on function public\\.${fn}\\([^;]+ to service_role;`));
 }
 assert.match(sql,/platform\.output_profile_published/);
 assert.match(sql,/ONBOARDING_BOTH_XML_AND_CSV_PROFILES_REQUIRED/);
 assert.match(sql,/PLATFORM_ADMIN_REQUIRED_FOR_OUTPUT_FORMATS/);
 assert.match(sql,/platform\.output_profile_preview_passed/);
});
test('publication requires a recent successful preview against the current shipment revision',()=>{
 assert.match(sql,/r\.passed=true and r\.tested_at>=now\(\)-interval '14 days'/);
 assert.match(sql,/r\.revision_number=s\.current_revision/);
 assert.match(sql,/OUTPUT_PROFILE_PREVIEW_REQUIRED/);
});
