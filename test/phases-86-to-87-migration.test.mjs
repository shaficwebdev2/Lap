import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migration=await readFile(new URL('../supabase/migrations/20261214090834_phases_86_to_87_demo_processing.sql',import.meta.url),'utf8');

test('demo processing jobs and runs are isolated from production tenant schema',()=>{
 assert.match(migration,/create table if not exists public\.platform_demo_processing_jobs/i);
 assert.match(migration,/create table if not exists public\.platform_demo_processing_runs/i);
 const jobs=migration.slice(migration.indexOf('create table if not exists public.platform_demo_processing_jobs'),migration.indexOf('create index if not exists platform_demo_processing_jobs_claim_idx'));
 const runs=migration.slice(migration.indexOf('create table if not exists public.platform_demo_processing_runs'),migration.indexOf('create index if not exists platform_demo_processing_runs_workspace_idx'));
 assert.doesNotMatch(jobs,/tenant_id/i);assert.doesNotMatch(runs,/tenant_id/i);
 assert.match(migration,/alter table public\.platform_demo_processing_jobs enable row level security/i);
 assert.match(migration,/revoke all on public\.platform_demo_processing_jobs,public\.platform_demo_processing_runs from anon,authenticated/i);
});

test('processing request requires ready workspace, active consent and clean scanned document',()=>{
 assert.match(migration,/platform_request_demo_processing/i);
 assert.match(migration,/v_workspace\.status<>'ready'/);
 assert.match(migration,/ACTIVE_PROSPECT_CONSENT_REQUIRED/);
 assert.match(migration,/v_document\.upload_status<>'clean' or v_document\.scan_status<>'clean'/);
 assert.match(migration,/DEMO_PROCESSING_IDEMPOTENCY_CONFLICT/);
});

test('worker queue uses bounded SKIP LOCKED leases and rechecks scope at completion',()=>{
 assert.match(migration,/for update of j skip locked limit p_limit/i);
 assert.match(migration,/not w\.legal_hold/);
 assert.match(migration,/p_lease_seconds not between 30 and 300/i);
 assert.match(migration,/v_workspace\.legal_hold/);
 assert.match(migration,/platform_heartbeat_demo_processing_job/i);
 assert.match(migration,/DEMO_PROCESSING_SCOPE_REVOKED/);
 assert.match(migration,/platform_fail_demo_processing_job/i);
});

test('processing completion persists only demo extraction payload and audit events',()=>{
 assert.match(migration,/extraction_payload jsonb/i);
 assert.match(migration,/platform_complete_demo_processing_job/i);
 assert.match(migration,/processing_job_completed/);
 assert.match(migration,/processing_job_failed/);
});


test('processing completion consistently uses the declared job id parameter',()=>{
 assert.match(migration,/where job_id=p_job_id and status in \('queued','running'\)/);
 assert.match(migration,/where id=p_job_id;/);
 assert.doesNotMatch(migration,/p_job\.id/);
});
