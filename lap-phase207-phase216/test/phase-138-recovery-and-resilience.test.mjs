import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { canClaimJob, retryDelaySeconds } from '../src/core/retry-policy.mjs';
import { failJob } from '../src/infra/job-lease.mjs';

const migration = await readFile(new URL('../supabase/migrations/20261212095102_phase_44_suspend_tenant_background_work.sql', import.meta.url), 'utf8');

test('active leases cannot be double-claimed while expired leases are eligible for recovery', () => {
  const now = Date.parse('2026-12-15T10:00:00.000Z');
  assert.equal(canClaimJob({ status:'leased', lease_expires_at:'2026-12-15T10:01:00.000Z' }, now), false);
  assert.equal(canClaimJob({ status:'leased', lease_expires_at:'2026-12-15T09:59:00.000Z' }, now), true);
  assert.equal(canClaimJob({ status:'succeeded', lease_expires_at:'2026-12-15T09:00:00.000Z' }, now), false);
  assert.equal(canClaimJob({ status:'dead_letter' }, now), false);
});

test('retry delay is exponential, capped and rejects invalid attempt numbers', () => {
  assert.equal(retryDelaySeconds(1), 15);
  assert.equal(retryDelaySeconds(4), 120);
  assert.equal(retryDelaySeconds(8), 1920);
  assert.equal(retryDelaySeconds(20, { maxAttempts:20 }), 3600);
  assert.throws(() => retryDelaySeconds(0), /RETRY_ATTEMPT_OUT_OF_RANGE/);
});

test('exhausted jobs are dead-lettered and their leases are cleared', async () => {
  const calls=[];
  const client={from:()=>({select:()=>({eq:()=>({eq:()=>({eq:()=>({gt:()=>({maybeSingle:async()=>({data:{attempts:4,max_attempts:4},error:null})})})})})}),update(patch){calls.push(patch);return {eq(){return this;},gt(){return this;},select(){return this;},maybeSingle:async()=>({data:{id:'job-1'},error:null})};}})};
  assert.equal(await failJob(client,{jobId:'job-1',workerId:'worker-1',errorCode:'PROVIDER_TEMPORARILY_UNAVAILABLE'}),true);
  assert.equal(calls[0].status,'dead_letter');
  assert.equal(calls[0].lease_owner,null);
  assert.equal(calls[0].lease_expires_at,null);
});

test('stale or reassigned worker cannot mutate a job after lease ownership is lost', async () => {
  let updates=0;
  const client={from:()=>({select:()=>({eq:()=>({eq:()=>({eq:()=>({gt:()=>({maybeSingle:async()=>({data:null,error:null})})})})})}),update(){updates++;return this;}})};
  assert.equal(await failJob(client,{jobId:'job-1',workerId:'old-worker',errorCode:'PROVIDER_TEMPORARILY_UNAVAILABLE'}),false);
  assert.equal(updates,0);
});

test('all production queue claims use row locking, tenant lifecycle checks and bounded attempt recovery', () => {
  for (const name of ['claim_processing_jobs','claim_attachment_ingest_jobs','claim_integration_sync_jobs','claim_document_processing_jobs']) {
    const start=migration.indexOf(`function public.${name}`);
    assert.notEqual(start,-1,`missing ${name}`);
    const next=migration.indexOf('create or replace function public.',start+20);
    const body=migration.slice(start,next===-1?undefined:next);
    assert.match(body,/for update of j skip locked/i,`${name} must avoid duplicate concurrent claims`);
    assert.match(body,/join public\.tenants t on t\.id=j\.tenant_id and t\.status='active'/i,`${name} must exclude inactive tenants`);
    assert.match(body,/j\.attempts<j\.max_attempts/i,`${name} must enforce attempt ceiling`);
    assert.match(body,/lease_expires_at<=now\(\)/i,`${name} must recover expired leases`);
  }
});

test('notification outbox uses unique lease tokens and excludes inactive tenants and routes', () => {
  const start=migration.indexOf('function public.claim_notification_outbox');
  const end=migration.indexOf('revoke all on function public.claim_notification_outbox',start);
  const body=migration.slice(start,end);
  assert.match(body,/for update of o skip locked/i);
  assert.match(body,/lease_token=gen_random_uuid\(\)/i);
  assert.match(body,/join public\.tenants t on t\.id=o\.tenant_id and t\.status='active'/i);
  assert.match(body,/r\.enabled=true/);
  assert.match(body,/i\.status='active'/);
});
