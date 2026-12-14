import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migration=await readFile(new URL('../supabase/migrations/20261212180000_phases_78_to_84_prospect_demo_foundation.sql',import.meta.url),'utf8');

test('prospect CRM data is platform-scoped, RLS-enabled and not exposed to browser roles',()=>{
 for(const table of ['platform_prospects','platform_prospect_notes','platform_prospect_events'])assert.match(migration,new RegExp(`create table if not exists public\\.${table}`));
 assert.match(migration,/alter table public\.platform_prospects enable row level security/i);
 assert.match(migration,/revoke all on public\.platform_prospects, public\.platform_prospect_notes, public\.platform_prospect_events from anon, authenticated/i);
 assert.doesNotMatch(migration,/grant delete on public\.platform_prospect/i);
});

test('prospect lifecycle is audited transactionally and conversion cannot be a simple status update',()=>{
 assert.match(migration,/create or replace function public\.platform_create_prospect/i);
 assert.match(migration,/create or replace function public\.platform_update_prospect/i);
 assert.match(migration,/create or replace function public\.platform_add_prospect_note/i);
 assert.match(migration,/PROSPECT_CONVERSION_REQUIRES_CONVERSION_WORKFLOW/);
 assert.match(migration,/INVALID_PROSPECT_STATUS_TRANSITION/);
 assert.match(migration,/insert into public\.platform_prospect_events/i);
});

test('prospect consent requires authority, exact text, purpose and minimum processing scopes',()=>{
 assert.match(migration,/create table if not exists public\.platform_prospect_consents/i);
 assert.match(migration,/authority_confirmed boolean not null check \(authority_confirmed = true\)/i);
 assert.match(migration,/consent_text_snapshot text not null/i);
 assert.match(migration,/PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING/);
 assert.match(migration,/create or replace function public\.platform_withdraw_prospect_consent/i);
});

test('demo workspace has no tenant identity, deterministic isolated prefix and consent-bound expiry',()=>{
 assert.match(migration,/create table if not exists public\.platform_demo_workspaces/i);
 const table=migration.slice(migration.indexOf('create table if not exists public.platform_demo_workspaces'),migration.indexOf('create index if not exists platform_demo_workspaces_prospect_idx'));
 assert.doesNotMatch(table,/tenant_id/i);
 assert.match(table,/storage_prefix text not null unique/i);
 assert.match(table,/storage_prefix = 'demos\/'\|\|id::text\|\|'\//);
 assert.match(migration,/create or replace function public\.platform_create_demo_workspace/i);
 assert.match(migration,/ACTIVE_PROSPECT_CONSENT_REQUIRED/);
 assert.match(migration,/v_workspace\.legal_hold/);
 assert.match(migration,/p_expires_at>v_consent\.expires_at/);
});

test('all privileged prospect RPCs are restricted to service_role execution',()=>{
 for(const fn of ['platform_create_prospect','platform_update_prospect','platform_add_prospect_note','platform_list_prospects','platform_record_prospect_consent','platform_create_demo_workspace','platform_withdraw_prospect_consent']) {
   assert.match(migration,new RegExp(`revoke all on function public\\.${fn}\\(`));
   assert.match(migration,new RegExp(`grant execute on function public\\.${fn}\\(`));
 }
});

test('demo document storage is private and database metadata has no browser access or delete path',()=>{
 assert.match(migration,/insert into storage\.buckets\(id,name,public,file_size_limit,allowed_mime_types\)[\s\S]*?values\('prospect-demo-documents','prospect-demo-documents',false/i);
 assert.match(migration,/create table if not exists public\.platform_demo_documents/i);
 assert.match(migration,/alter table public\.platform_demo_documents enable row level security/i);
 assert.match(migration,/revoke all on public\.platform_demo_documents,public\.platform_demo_document_events from anon,authenticated/i);
 assert.doesNotMatch(migration,/grant delete on public\.platform_demo_documents/i);
});

test('demo document reservation binds consent, workspace prefix, hash and idempotency',()=>{
 assert.match(migration,/create or replace function public\.platform_reserve_demo_document/i);
 assert.match(migration,/unique\(demo_workspace_id,idempotency_key\)/i);
 assert.match(migration,/unique\(demo_workspace_id,sha256_hex\)/i);
 assert.match(migration,/ACTIVE_PROSPECT_CONSENT_REQUIRED/);
 assert.match(migration,/demos\/\'\|\|p_demo_workspace_id::text\|\|\'\/quarantine\//);
 assert.match(migration,/create or replace function public\.platform_finalize_demo_document_scan/i);
 assert.match(migration,/upload_status=case when p_scan_status='clean' then 'clean' else 'quarantined' end/i);
});

test('demo workspace activation requires private storage and active consent',()=>{
 assert.match(migration,/create or replace function public\.platform_activate_demo_workspace/i);
 assert.match(migration,/DEMO_PRIVATE_STORAGE_NOT_READY/);
 assert.match(migration,/DEMO_WORKSPACE_NOT_PROVISIONING/);
 assert.match(migration,/workspace_activated/);
});
