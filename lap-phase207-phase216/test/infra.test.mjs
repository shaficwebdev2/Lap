import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { registerInboundIntake, uploadOriginalDocument, claimProcessingJobs } from '../src/infra/intake-repository.mjs';
import { heartbeatJob, completeJob, failJob } from '../src/infra/job-lease.mjs';

const tenantId='123e4567-e89b-42d3-a456-426614174000';
const testBytes=Buffer.from('pdf');
const testHash=createHash('sha256').update(testBytes).digest('hex');
const integrationId='123e4567-e89b-42d3-a456-426614174001';
const eventInput={tenantId,integrationId,provider:'meta_whatsapp',providerEventId:'wamid.123',idempotencyKey:'v1:abc',channel:'whatsapp',rawPayload:Buffer.from('payload'),originalFilename:'manifest.pdf'};

test('intake registration calls one atomic RPC and normalizes manual_upload to DB manual', async()=>{
  let args;
  const client={rpc:async(name,p)=>{args={name,p};return {data:[{inbound_event_id:'event',attachment_ids:['attachment'],job_id:'job',duplicate:false}],error:null};}};
  const result=await registerInboundIntake(client,{...eventInput,channel:'manual_upload',provider:'manual'});
  assert.equal(args.name,'register_inbound_intake_v2');
  assert.equal(args.p.p_channel,'manual');
  assert.equal(args.p.p_attachments[0].original_filename,'manifest.pdf');
  assert.equal(args.p.p_attachments[0].declared_size_bytes,7);
  assert.equal(result.job_id,'job');
});

test('intake registration fails closed on database error', async()=>{
  const client={rpc:async()=>({data:null,error:{code:'23503'}})};
  await assert.rejects(registerInboundIntake(client,eventInput),/INBOUND_REGISTRATION_FAILED:23503/);
});

test('storage upload is tenant scoped and create-only', async()=>{
  let uploaded;
  const client={storage:{from:bucket=>({upload:async(key,bytes,opts)=>{uploaded={bucket,key,bytes,opts};return {data:{path:key},error:null};}})}};
  await uploadOriginalDocument(client,{tenantId,objectKey:`${tenantId}/123e4567-e89b-42d3-a456-426614174002/v1/${testHash}.pdf`,bytes:testBytes,contentType:'application/pdf',sha256:testHash});
  assert.equal(uploaded.bucket,'shipment-documents');
  assert.equal(uploaded.opts.upsert,false);
  await assert.rejects(uploadOriginalDocument(client,{tenantId,integrationId,objectKey:`${integrationId}/123e4567-e89b-42d3-a456-426614174002/v1/${testHash}.pdf`,bytes:testBytes,contentType:'application/pdf',sha256:testHash}),/INVALID_STORAGE_OBJECT_KEY/);
});

test('claim jobs uses bounded lease RPC',async()=>{
 let call; const client={rpc:async(n,p)=>{call={n,p};return {data:[{id:'j'}],error:null};}};
 const jobs=await claimProcessingJobs(client,{workerId:'worker-a',limit:4,leaseSeconds:60});
 assert.equal(call.n,'claim_attachment_ingest_jobs'); assert.equal(call.p.p_limit,4); assert.equal(jobs.length,1);
});

function updateClient(response={data:{id:'j'},error:null},job={attempts:1,max_attempts:4}) {
 const calls=[]; const q={update(v){calls.push(['update',v]);return this;},eq(k,v){calls.push(['eq',k,v]);return this;},gt(k,v){calls.push(['gt',k,v]);return this;},select(){return this;},maybeSingle:async()=>response};
 return {calls,from:t=>({update:v=>{calls.push(['table',t,v]);return q;},select:()=>({eq:()=>({eq:()=>({eq:()=>({gt:()=>({maybeSingle:async()=>({data:job,error:null})})})})})})})};
}

test('heartbeat and completion are owner- and lease-conditional',async()=>{
 const c=updateClient();
 assert.equal(await heartbeatJob(c,{jobId:'j',workerId:'w'}),true);
 assert.equal(await completeJob(c,{jobId:'j',workerId:'w'}),true);
});

test('failure codes reject unsafe strings',async()=>{
 await assert.rejects(failJob({}, {jobId:'j',workerId:'w',errorCode:'bad message'}),/INVALID_ERROR_CODE/);
});

test('job retries use capped exponential backoff rather than synchronized fixed retries',async()=>{const c=updateClient({data:{id:'j'},error:null},{attempts:3,max_attempts:8});const before=Date.now();await failJob(c,{jobId:'j',workerId:'w',errorCode:'TEMPORARY_PROVIDER_FAILURE'});const patch=c.calls.find(x=>x[0]==='table')[2];const delay=Date.parse(patch.available_at)-before;assert.ok(delay>=55000&&delay<=65000,`unexpected retry delay ${delay}`);assert.equal(patch.status,'retry_wait')});

test('stored attachment metadata is committed through the immutable RPC',async()=>{
 let call; const client={rpc:async(n,p)=>{call={n,p};return {data:true,error:null};}};
 const result=await (await import('../src/infra/intake-repository.mjs')).markInboundAttachmentStored(client,{tenantId,attachmentId:'123e4567-e89b-42d3-a456-426614174002',objectKey:`${tenantId}/doc/v1/${'b'.repeat(64)}.pdf`,sha256:'b'.repeat(64),byteSize:123,detectedMediaType:'application/pdf'});
 assert.equal(result,true); assert.equal(call.n,'mark_inbound_attachment_stored'); assert.equal(call.p.p_tenant_id,tenantId);
});


test('one inbound event registers multiple attachments in one RPC',async()=>{
 let call;
 const client={rpc:async(name,args)=>{call={name,args};return {data:[{inbound_event_id:'evt',attachment_ids:['a1','a2','a3'],job_id:'job',duplicate:false}],error:null};}};
 const result=await registerInboundIntake(client,{...eventInput,attachments:[
  {providerAttachmentId:'p1',originalFilename:'manifest.pdf',declaredSizeBytes:100},
  {providerAttachmentId:'p2',originalFilename:'invoice.pdf',declaredSizeBytes:200},
  {providerAttachmentId:'p3',originalFilename:'packing-list.pdf',declaredSizeBytes:300},
 ]});
 assert.equal(call.name,'register_inbound_intake_v2');
 assert.equal(call.args.p_attachments.length,3);
 assert.equal(result.attachment_ids.length,3);
});

test('multi-attachment registration rejects unsafe names and out-of-range counts before RPC',async()=>{
 let calls=0; const client={rpc:async()=>{calls++;return {data:[],error:null};}};
 await assert.rejects(registerInboundIntake(client,{...eventInput,attachments:[{originalFilename:'../evil.pdf'}]}),/INVALID_ATTACHMENT_FILENAME/);
 await assert.rejects(registerInboundIntake(client,{...eventInput,attachments:Array.from({length:26},(_,i)=>({originalFilename:`${i}.pdf`}))}),/ATTACHMENT_COUNT_OUT_OF_RANGE/);
 assert.equal(calls,0);
});

test('long-running job heartbeat extends the lease and fails closed when ownership is lost', async () => {
  const { startJobLeaseHeartbeat } = await import('../src/infra/job-lease.mjs');
  let update;
  const client = { from: () => ({ update: (value) => { update = value; return { eq() { return this; }, gt() { return this; }, select() { return this; }, maybeSingle: async () => ({ data: { id: 'job-1' }, error: null }) }; } }) };
  const lease = startJobLeaseHeartbeat(client, { jobId: 'job-1', workerId: 'worker-1', extendSeconds: 120, intervalMs: 10_000 });
  await lease.pulse();
  lease.assertOwned();
  assert.equal(typeof update.lease_expires_at, 'string');
  lease.stop();

  const lostClient = { from: () => ({ update: () => ({ eq() { return this; }, gt() { return this; }, select() { return this; }, maybeSingle: async () => ({ data: null, error: null }) }) }) };
  const lostLease = startJobLeaseHeartbeat(lostClient, { jobId: 'job-2', workerId: 'worker-1', extendSeconds: 120, intervalMs: 10_000 });
  await assert.rejects(lostLease.pulse(), { message: 'JOB_LEASE_LOST_DURING_PROCESSING' });
  lostLease.stop();
});
