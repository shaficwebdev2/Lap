import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const m36=await readFile(new URL('../supabase/migrations/20261212094841_phase_36_output_profile_change_approval.sql',import.meta.url),'utf8');
const m50=await readFile(new URL('../supabase/migrations/20261212095159_phase_50_audit_and_storage_retention_guards.sql',import.meta.url),'utf8');
const m90=await readFile(new URL('../supabase/migrations/20261214090849_phases_90_to_99_demo_release_controls.sql',import.meta.url),'utf8');

test('migration descriptions escape apostrophes using SQL string doubling',()=>{
 assert.match(m36,/another user''s output-format/);
 assert.match(m50,/company''s audit history/);
});

test('demo workspace expiry event uses qualified joined-row references',()=>{
 assert.match(m90,/select changed\.id,changed\.prospect_id,w\.created_by,'lifecycle_expire'/);
});

const forward=await readFile(new URL('../supabase/migrations/20261231120000_phase_208_demo_database_repairs.sql',import.meta.url),'utf8');

test('forward migration repairs already-applied demo functions and preserves security grants',()=>{
 for(const fn of ['platform_complete_demo_processing_job','platform_expire_demo_workspaces','platform_convert_demo_prospect','platform_record_demo_output_preview']){
  assert.match(forward,new RegExp(`create or replace function public\.${fn}\\(`));
  assert.match(forward,new RegExp(`revoke all on function public\.${fn}`));
  assert.match(forward,new RegExp(`grant execute on function public\.${fn}`));
 }
 assert.doesNotMatch(forward,/p_job\.id/);
 assert.match(forward,/converted_tenant_id=v_conversion\.tenant_id/);
 assert.match(forward,/output_content,watermark,created_by/);
 assert.match(forward,/SEPARATE_TRANSFER_WORKFLOW_NOT_IMPLEMENTED/);
 assert.match(forward,/select changed\.id,changed\.prospect_id,w\.created_by/);
});
