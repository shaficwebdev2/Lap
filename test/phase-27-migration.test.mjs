import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationUrl=new URL('../supabase/migrations/20261209062938_phase_27_xsd_bundle_provenance.sql',import.meta.url);
test('Phase 27 migration persists bundle provenance and provides service-role-only versioned RPCs',async()=>{
 const sql=await readFile(migrationUrl,'utf8');
 assert.match(sql,/add column if not exists xsd_bundle_manifest_object_key text/i);
 assert.match(sql,/add column if not exists schema_bundle_sha256_hex text/i);
 assert.match(sql,/create or replace function public\.review_save_output_profile_v3/i);
 assert.match(sql,/create or replace function public\.review_record_generated_output_v3/i);
 assert.match(sql,/grant execute on function public\.review_save_output_profile_v3\([^;]+\) to service_role/i);
 assert.match(sql,/grant execute on function public\.review_record_generated_output_v3\([^;]+\) to service_role/i);
 assert.match(sql,/v_profile\.xsd_bundle_manifest_object_key is not null/i);
 assert.match(sql,/v_existing\.schema_bundle_sha256_hex is distinct from p_schema_bundle_sha256_hex/i);
 assert.match(sql,/schema_bundle_sha256_hex',p_schema_bundle_sha256_hex/i);
});
