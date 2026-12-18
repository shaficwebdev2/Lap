import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const adminHtml=await readFile(new URL('../public/admin.html',import.meta.url),'utf8');
const adminJs=await readFile(new URL('../public/admin.js',import.meta.url),'utf8');
const reviewHtml=await readFile(new URL('../public/review.html',import.meta.url),'utf8');
const reviewJs=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
const migration=await readFile(new URL('../supabase/migrations/20261218100852_phase_158_platform_validation_profile_control.sql',import.meta.url),'utf8');

test('validation profiles and confidence calibration live in the platform company workspace',()=>{
 assert.match(adminHtml,/data-company-tab="validation"/);
 assert.match(adminJs,/renderCompanyValidation/);
 assert.match(adminJs,/validation-profiles/);
 assert.match(adminJs,/extraction-calibration/);
 assert.doesNotMatch(reviewHtml,/manage-validation|Validation rules/);
 assert.doesNotMatch(reviewJs,/validation-profile|extraction-calibration|manage-validation/);
});

test('platform validation RPCs are service-role-only and record platform audit evidence',()=>{
 assert.match(migration,/platform_admin_save_validation_profile/);
 assert.match(migration,/platform_admin_record_calibration_evaluation/);
 assert.match(migration,/platform_admin_audit/);
 assert.match(migration,/select id into v_previous_id[\s\S]*?insert into public\.tenant_validation_profiles/);
 assert.doesNotMatch(migration,/update public\.tenant_validation_profiles set name=trim\(p_name\)/);
 assert.match(migration,/revoke all on function public\.platform_admin_save_validation_profile/);
 assert.match(migration,/grant execute on function public\.platform_admin_save_validation_profile.*to service_role/);
 assert.match(migration,/grant execute on function public\.platform_admin_record_calibration_evaluation.*to service_role/);
});
