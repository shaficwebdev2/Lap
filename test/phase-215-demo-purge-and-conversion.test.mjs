import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const migration=await readFile(new URL('../supabase/migrations/20261231170000_phase_215_demo_retention_safe_purge.sql',import.meta.url),'utf8');
const api=await readFile(new URL('../src/http/platform-demo-purge-api.mjs',import.meta.url),'utf8');
const ui=await readFile(new URL('../public/admin.js',import.meta.url),'utf8');
const html=await readFile(new URL('../public/admin.html',import.meta.url),'utf8');
const release=await readFile(new URL('../src/http/platform-demo-release-api.mjs',import.meta.url),'utf8');

test('demo purge is dry-run first, blocked by legal hold or active consent, and confirms exact company name',()=>{
 assert.match(migration,/LEGAL_HOLD_ACTIVE/);
 assert.match(migration,/PROSPECT_CONSENT_MUST_BE_WITHDRAWN_OR_EXPIRED/);
 assert.match(migration,/DEMO_WORKSPACE_MUST_BE_PAUSED_CLOSED_OR_EXPIRED/);
 assert.match(migration,/p_typed_company_name/);
 assert.match(migration,/p_manifest_digest/);
 assert.match(migration,/platform_begin_demo_purge/);
 assert.match(migration,/purge_lease_expires_at/);
 assert.match(migration,/DEMO_PURGE_IN_PROGRESS/);
 assert.match(api,/platform_get_demo_purge_manifest/);
 assert.match(api,/removeObjectsIdempotently/);
 assert.match(api,/platform_finalize_demo_purge/);
 assert.match(ui,/purge-preview/);
 assert.match(html,/Type the exact company name to confirm/);
});

test('purge removes child data explicitly while retaining minimal audit, consent, conversion and usage history',()=>{
 const childTables=['platform_demo_field_decisions','platform_demo_output_previews','platform_demo_document_page_previews','platform_demo_processing_runs','platform_demo_processing_jobs','platform_demo_output_profiles','platform_demo_document_events','platform_demo_documents','platform_demo_workspace_events'];
 let previous=-1;for(const table of childTables){const position=migration.indexOf(`delete from public.${table}`);assert.ok(position>previous,`${table} must be deleted in child-first order`);previous=position;}
 assert.match(migration,/platform_demo_purge_audit/);
 assert.match(migration,/usage_aggregate_retained/);
 assert.match(migration,/consent_history_retained/);
 assert.match(migration,/conversion_history_retained/);
 assert.match(migration,/purged_at/);
});

test('prospect conversion uses an email rather than a typed UUID and does not lock the existing owner out',()=>{
 assert.match(release,/platform_convert_demo_prospect_by_email/);
 assert.match(migration,/update public\.tenant_memberships set must_change_password=false/);
 assert.match(migration,/initial_password_change_required',false/);
 assert.match(migration,/platform_save_tenant_operational_profile/);
 assert.match(migration,/platform_set_tenant_intake_preference/);
 assert.match(ui,/demo-convert-owner-email/);
 assert.doesNotMatch(ui,/owner_user_id.*uiPrompt/);
});
