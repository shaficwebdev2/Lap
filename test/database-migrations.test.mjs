import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const runner=await readFile(new URL('../scripts/run-database-migrations.mjs',import.meta.url),'utf8');
const journey=await readFile(new URL('../scripts/database-journeys.sql',import.meta.url),'utf8');
const workflow=await readFile(new URL('../.github/workflows/quality.yml',import.meta.url),'utf8');
const acceptance=await readFile(new URL('../scripts/release-acceptance.mjs',import.meta.url),'utf8');
const pkg=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));

test('fresh PostgreSQL CI bootstraps pgcrypto in the extensions schema before applying all migrations',()=>{
 assert.match(runner,/CREATE SCHEMA IF NOT EXISTS extensions/);
 assert.match(runner,/CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions/);
 assert.match(runner,/migrationFiles\.length/);
 assert.match(runner,/scripts\/database-journeys\.sql/);
 assert.match(workflow,/image: postgres:17/);
 assert.match(workflow,/node scripts\/run-database-migrations\.mjs/);
 assert.equal(pkg.scripts.test,'node --test --test-concurrency=1');
 assert.match(acceptance,/DATABASE_URL/);
 assert.match(acceptance,/fresh PostgreSQL migrations and synthetic database journey/);
 assert.match(acceptance,/Production acceptance remains blocked/);
});

test('synthetic database journey covers demo processing, review, output, conversion, activation, withdrawal and purge',()=>{
 for(const token of ['platform_create_prospect','platform_record_prospect_consent','platform_create_demo_workspace','platform_activate_demo_workspace','platform_reserve_demo_document','platform_finalize_demo_document_scan','platform_request_demo_processing','platform_claim_demo_processing_jobs','platform_start_demo_processing_job','platform_complete_demo_processing_job','platform_record_demo_field_decision','platform_create_demo_output_profile','platform_record_demo_output_preview','platform_convert_demo_prospect_by_email','platform_activate_tenant','platform_mark_tenant_live','platform_withdraw_prospect_consent','platform_get_demo_purge_manifest','platform_finalize_demo_purge'])assert.ok(journey.includes(token),token);
 assert.match(journey,/CI_GO_LIVE_GATE_WAS_BYPASSED/);
 assert.match(journey,/CI_DEMO_PURGE_LEFT_CUSTOMER_PAYLOADS/);
 assert.match(journey,/ROLLBACK/);
});
