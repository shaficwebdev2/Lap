import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {handlePlatformDemoReleaseApi} from '../src/http/platform-demo-release-api.mjs';
import {runDemoProcessingBatch,reconcileDemoUploadReservations} from '../src/services/demo-processing-worker.mjs';

const migration=await readFile(new URL('../supabase/migrations/20261214090849_phases_90_to_99_demo_release_controls.sql',import.meta.url),'utf8');
const releaseApi=await readFile(new URL('../src/http/platform-demo-release-api.mjs',import.meta.url),'utf8');
const server=await readFile(new URL('../src/server.mjs',import.meta.url),'utf8');
const ui=await readFile(new URL('../public/admin.js',import.meta.url),'utf8');
const worker=await readFile(new URL('../src/services/demo-processing-worker.mjs',import.meta.url),'utf8');
const workerMain=await readFile(new URL('../src/worker.mjs',import.meta.url),'utf8');
const plan=await readFile(new URL('../docs/PHASES_78_TO_99_BUILD_PLAN.md',import.meta.url),'utf8');

function request(path,method='GET',headers={}){return {url:path,method,headers,resume(){}};}

test('Phase 90 release API requires authentication and platform-admin configuration',async()=>{
 const unauth=await handlePlatformDemoReleaseApi({request:request('/api/v1/platform/demo-workspaces/11111111-1111-4111-8111-111111111111/report')});
 assert.equal(unauth.statusCode,401);
 const unconfigured=await handlePlatformDemoReleaseApi({request:request('/api/v1/platform/demo-workspaces/11111111-1111-4111-8111-111111111111/report','GET',{authorization:'Bearer token'}),userClientFactory:async()=>({auth:{getUser:async()=>({data:{user:{id:'user-1'}},error:null})}}),env:{PLATFORM_ADMIN_USER_IDS:''}});
 assert.equal(unconfigured.statusCode,503);
});

test('Phase 90 persists immutable, source-hash-bound, watermarked preview-only output',()=>{
 assert.match(migration,/create table if not exists public\.platform_demo_output_profiles/);
 assert.match(migration,/create table if not exists public\.platform_demo_output_previews/);
 assert.match(migration,/source_sha256_hex text not null/);
 assert.match(migration,/output_sha256_hex text not null/);
 assert.match(migration,/preview_only boolean not null default true check\(preview_only\)/);
 assert.match(migration,/DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION/);
 assert.match(releaseApi,/ALL_EXTRACTED_FIELDS_REQUIRE_HUMAN_DECISION/);
 assert.match(releaseApi,/validateXmlAgainstXsd/);
 assert.match(releaseApi,/production_writes:false/);
 assert.match(releaseApi,/asycuda_submission:false/);
 assert.doesNotMatch(releaseApi,/submitToAsycuda|submit_asycuda|customsSubmission/);
});

test('Phase 91 reports observed run/document/decision metrics without claiming accuracy',()=>{
 assert.match(releaseApi,/correctness_rate:null/);
 assert.match(releaseApi,/accuracy_claim:null/);
 assert.match(releaseApi,/OCR confidence and extraction confidence are not correctness/);
 assert.match(releaseApi,/human_review_coverage/);
 assert.match(releaseApi,/average_processing_seconds/);
 assert.match(releaseApi,/average_recording_window_seconds/);
 assert.match(releaseApi,/One sample is not an accuracy measurement/);
 assert.match(releaseApi,/sample_comparison/);
 assert.match(releaseApi,/correctness_rate:null/);
});

test('Phase 92 enforces bounded global demo quotas atomically at insert time',()=>{
 assert.match(migration,/platform_demo_quota_policies/);
 assert.match(migration,/max_documents integer not null default 25/);
 assert.match(migration,/max_total_bytes bigint not null default 262144000/);
 assert.match(migration,/platform_demo_document_quota_before_insert/);
 assert.match(migration,/platform_demo_job_quota_before_insert/);
 assert.match(migration,/platform_demo_preview_quota_before_insert/);
 assert.match(migration,/platform_demo_page_quota_before_update/);
 assert.match(migration,/platform_update_demo_quota_policy/);
 assert.match(migration,/DEMO_UPLOAD_RATE_LIMITED/);
 assert.match(server,/quota-policy/);
 assert.match(ui,/demo-settings-quota-form/);
 assert.match(ui,/demo-settings-evidence-form/);
 assert.doesNotMatch(ui,/data-demo-quota/);
});

test('Phase 93 lifecycle actions require reasons and legal holds block closure/expiry',()=>{
 assert.match(migration,/platform_set_demo_workspace_lifecycle/);
 assert.match(migration,/DEMO_LIFECYCLE_REASON_REQUIRED/);
 assert.match(migration,/DEMO_LEGAL_HOLD_BLOCKS_CLOSURE/);
 assert.match(migration,/DEMO_LEGAL_HOLD_BLOCKS_EXPIRY/);
 assert.match(migration,/platform_set_demo_legal_hold/);
 assert.match(migration,/retention_due_at/);
 assert.match(migration,/platform_set_demo_retention_due/);
 assert.match(ui,/No data was deleted/);
 assert.match(ui,/Delete demo data now/);
});

test('Phase 94 conversion is explicit, atomic and creates a fresh production tenant without demo file copying',()=>{
 assert.match(migration,/platform_convert_demo_prospect/);
 assert.match(migration,/public\.platform_create_tenant_with_owner\(p_actor_user_id,p_owner_user_id,p_tenant_name,p_tenant_slug,p_conversion_reason\)/);
 assert.match(migration,/demo_documents_transferred',false/);
 assert.match(releaseApi,/confirm_conversion!==true\|\|body\.confirm_fresh_tenant!==true/);
 assert.match(releaseApi,/fresh pending production tenant was created using the existing confirmed owner account/);
});

test('Phase 95 release matrix exposes all required isolation and security gate categories',()=>{
 for(const gate of ['isolation','recovery','e2e','security','privacy','operations','backup_restore','cost','release'])assert.ok(migration.includes(`'${gate}'`),`missing gate ${gate}`);
 assert.match(migration,/platform_demo_release_evidence/);
 assert.match(migration,/platform_create_demo_output_profile/);
 assert.match(migration,/platform_record_demo_release_evidence/);
 assert.match(migration,/platform_demo_release_gate_status/);
 assert.match(migration,/distinct on\(e\.gate_code\)/);
});

test('Phase 96 reclaims expired leases and reconciles interrupted uploads with hash checks',async()=>{
 assert.match(migration,/platform_reclaim_expired_demo_jobs/);
 assert.match(migration,/platform_cancel_ineligible_demo_jobs/);
 assert.match(migration,/consent_id uuid references public\.platform_prospect_consents/);
 assert.match(migration,/DEMO_RUN_CONSENT_SCOPE_REVOKED/);
 assert.match(migration,/DEMO_DOCUMENT_IDENTITY_IMMUTABLE/);
 assert.match(migration,/DEMO_JOB_IDENTITY_IMMUTABLE/);
 assert.match(migration,/DEMO_RUN_IDENTITY_IMMUTABLE/);
 assert.match(migration,/DEMO_WORKER_LEASE_EXPIRED/);
 assert.match(migration,/DEMO_SCOPE_REVOKED_DURING_LEASE/);
 assert.match(worker,/reconcileDemoUploadReservations/);
 assert.match(worker,/DEMO_UPLOAD_HASH_MISMATCH/);
 const result=await reconcileDemoUploadReservations({adminClient:{},scanner:null});
 assert.deepEqual(result,{checked:0,recovered:0,failed:0});
});

test('Phase 97–99 release remains blocked until every evidence gate passes; no automatic activation',()=>{
 assert.match(migration,/release_ready/);
 assert.match(migration,/worker_activation_authorized',false/);
 assert.match(migration,/live_asycuda_submission_authorized',false/);
 assert.match(releaseApi,/activation_allowed:false/);
 assert.match(worker,/ENABLE_DEMO_PROCESSING==='true'/);
 assert.match(plan,/Phases 90–99: source controls implemented/);
});

test('demo processing remains disabled by default and the server routes the new platform-only API',()=>{
 assert.match(workerMain,/ENABLE_DEMO_PROCESSING === 'true'/);
 assert.match(server,/handlePlatformDemoReleaseApi/);
 assert.match(server,/release-gate/);
 assert.match(ui,/Create verified CSV preview profile/);
 assert.match(ui,/Create verified XML preview profile/);
});


test('demo preview persistence supplies the required immutable watermark exactly once',()=>{
 const finalDefinition=migration.slice(migration.lastIndexOf('create or replace function public.platform_record_demo_output_preview'));
 assert.match(finalDefinition,/output_content,watermark,created_by/);
 assert.match(finalDefinition,/p_output_content,'DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION',p_actor_user_id/);
});

test('prospect conversion atomically records the new tenant reference',()=>{
 assert.match(migration,/pipeline_status='converted',converted_tenant_id=v_conversion\.tenant_id,updated_at=now\(\)/);
});

test('demo expiry event insert qualifies columns shared by both joined relations',()=>{
 assert.match(migration,/select changed\.id,changed\.prospect_id,w\.created_by,'lifecycle_expire'/);
});

test('preview quota is reserved only by the database insert trigger',()=>{
 assert.match(migration,/create trigger platform_demo_preview_quota_before_insert before insert on public\.platform_demo_output_previews/);
 assert.doesNotMatch(releaseApi,/platform_reserve_demo_usage/);
});

test('demo centre uses explicit row actions without the stale positional row click handler',()=>{
 assert.match(ui,/data-demo-open-prospect/);
 assert.equal(ui.includes("$('demo-prospects').addEventListener('click'"),false);
});
