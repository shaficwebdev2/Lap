import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/migrations/20261212094932_phase_37_output_profile_preview_tests.sql',import.meta.url),'utf8');
test('phase 37 stores tenant-scoped output preview test metadata with RLS',()=>{
 assert.match(sql,/create table if not exists public\.tenant_output_profile_preview_runs/i);
 assert.match(sql,/foreign key \(tenant_id,profile_id\)/i);
 assert.match(sql,/shipment_id uuid not null references public\.shipments\(id\)/i);
 assert.match(sql,/alter table public\.tenant_output_profile_preview_runs enable row level security/i);
});
test('phase 37 records preview hashes and validates the current shipment revision',()=>{
 assert.match(sql,/OUTPUT_PREVIEW_REVISION_STALE/);
 assert.match(sql,/output_sha256_hex/);
 assert.match(sql,/schema_validated/);
 assert.match(sql,/output\.profile_preview_passed/);
 assert.match(sql,/output\.profile_preview_failed/);
});
test('phase 37 blocks submission until exact draft has a recent successful current-revision preview',()=>{
 assert.match(sql,/OUTPUT_PROFILE_PREVIEW_REQUIRED/);
 assert.match(sql,/r\.profile_id=v_draft\.id and r\.passed=true/);
 assert.match(sql,/r\.tested_at>=now\(\)-interval '14 days'/);
 assert.match(sql,/r\.revision_number=s\.current_revision/);
});

test('phase 37 rechecks preview freshness at independent approval, not only at submission',()=>{
 assert.match(sql,/create or replace function public\.review_decide_output_profile_change_request/);
 assert.match(sql,/order by r\.tested_at desc limit 1 for update of r,s/);
 assert.match(sql,/preview_run_id=v_preview\.id/);
});
