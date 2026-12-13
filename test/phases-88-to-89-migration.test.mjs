import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migration=await readFile(new URL('../supabase/migrations/20261212193000_phases_88_89_demo_review_and_decisions.sql',import.meta.url),'utf8');

test('demo field decisions are append-only and revision bound',()=>{
 assert.match(migration,/create table if not exists public\.platform_demo_field_decisions/i);
 assert.match(migration,/revision_number integer not null/i);
 assert.match(migration,/unique\(processing_run_id,revision_number,field_name\)/i);
 assert.match(migration,/DEMO_REVIEW_REVISION_CONFLICT/);
 assert.match(migration,/DEMO_FIELD_NOT_IN_EXTRACTION/);
 assert.match(migration,/DEMO_CORRECTED_VALUE_REQUIRED/);
 assert.match(migration,/grant select,insert on public\.platform_demo_field_decisions to service_role/i);
 assert.doesNotMatch(migration,/grant update on public\.platform_demo_field_decisions/i);
 assert.doesNotMatch(migration,/grant delete on public\.platform_demo_field_decisions/i);
});

test('field decision RPC rechecks consent, workspace and clean original document',()=>{
 assert.match(migration,/v_workspace\.status<>'ready'/);
 assert.match(migration,/ACTIVE_PROSPECT_CONSENT_REQUIRED/);
 assert.match(migration,/v_document\.upload_status<>'clean' or v_document\.scan_status<>'clean'/);
 assert.match(migration,/DEMO_PROCESSING_RUN_NOT_REVIEWABLE/);
});
