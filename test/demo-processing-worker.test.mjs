import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { processDemoProcessingJob, claimDemoProcessingJobs, runDemoProcessingBatch } from '../src/services/demo-processing-worker.mjs';
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',DEMO='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',DOC='cccccccc-cccc-4ccc-8ccc-cccccccccccc',JOB='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const bytes=Buffer.from('Commercial Invoice\nInvoice Number: INV-12345\nSeller: Example Trading Company\nBuyer: Example Importers Limited\nInvoice Date: 12 December 2026\nCurrency: USD\nSubtotal: 100.00\nTotal: 100.00');
const hash=createHash('sha256').update(bytes).digest('hex');
function builder(data,error=null){const q={select(){return q;},eq(){return q;},maybeSingle(){return Promise.resolve({data,error});}};return q;}
function adminFactory({docHash=hash,workspaceStatus='ready',workspaceLegalHold=false,consentStatus='active',completeError=null}={}){
 const calls=[];const rows={platform_demo_workspaces:{id:DEMO,prospect_id:USER,consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:workspaceStatus,legal_hold:workspaceLegalHold,expires_at:'2099-12-31T00:00:00Z',processing_profile_version:'demo-v1'},platform_prospect_consents:{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:consentStatus,permitted_scopes:['receive','store','process','display','retain'],expires_at:null},platform_demo_documents:{id:DOC,demo_workspace_id:DEMO,prospect_id:USER,consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',storage_key:`demos/${DEMO}/quarantine/${DOC}/${hash}.xml`,sha256_hex:docHash,byte_size:bytes.length,detected_media_type:'text/csv',upload_status:'clean',scan_status:'clean'},platform_demo_processing_runs:{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',source_sha256_hex:docHash,processing_profile_version:'demo-v1',status:'queued'}};
 return {calls,from(table){return builder(rows[table]);},storage:{from:()=>({download:async()=>({data:new Blob([bytes]),error:null})})},rpc:async(name,args)=>{calls.push({name,args});if(name==='platform_start_demo_processing_job')return {data:true,error:null};if(name==='platform_complete_demo_processing_job')return completeError?{data:null,error:{message:completeError}}:{data:true,error:null};if(name==='platform_fail_demo_processing_job')return {data:'retry_wait',error:null};if(name==='platform_heartbeat_demo_processing_job')return {data:true,error:null};return {data:[],error:null};}};
}
const job={id:JOB,status:'leased',lease_owner:'demo-worker-01',demo_workspace_id:DEMO,demo_document_id:DOC,consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'};
test('demo worker reuses the real classifier and extractor but writes only demo-scoped records',async()=>{
 const admin=adminFactory();const result=await processDemoProcessingJob({adminClient:admin,job,workerId:'demo-worker-01',heartbeatIntervalMs:60000});
 assert.equal(result.status,'needs_review');assert.equal(result.document_type,'commercial_invoice');assert.ok(result.field_count>0);
 const complete=admin.calls.find(x=>x.name==='platform_complete_demo_processing_job');assert.ok(complete);assert.equal(complete.args.p_run_status,'needs_review');assert.equal(complete.args.p_extraction_payload.document_type,'commercial_invoice');assert.equal(JSON.stringify(complete.args).includes('tenant_id'),false);
});
test('demo worker blocks withdrawn consent and schedules a controlled retry without extraction',async()=>{
 const admin=adminFactory({consentStatus:'withdrawn'});const result=await processDemoProcessingJob({adminClient:admin,job,workerId:'demo-worker-01',heartbeatIntervalMs:60000});
 assert.equal(result.status,'failed_or_retry_scheduled');assert.equal(result.error_code,'ACTIVE_PROSPECT_CONSENT_REQUIRED');assert.ok(admin.calls.some(x=>x.name==='platform_fail_demo_processing_job'));assert.equal(admin.calls.some(x=>x.name==='platform_complete_demo_processing_job'),false);
});
test('demo worker verifies the original bytes against the immutable SHA-256 before extraction',async()=>{
 const admin=adminFactory({docHash:'0'.repeat(64)});const result=await processDemoProcessingJob({adminClient:admin,job,workerId:'demo-worker-01',heartbeatIntervalMs:60000});
 assert.equal(result.error_code,'DEMO_ORIGINAL_HASH_MISMATCH');assert.equal(admin.calls.some(x=>x.name==='platform_complete_demo_processing_job'),false);
});
test('demo worker refuses a workspace on legal hold before starting processing',async()=>{
 const admin=adminFactory({workspaceLegalHold:true});const result=await processDemoProcessingJob({adminClient:admin,job,workerId:'demo-worker-01',heartbeatIntervalMs:60000});
 assert.equal(result.error_code,'DEMO_WORKSPACE_NOT_ACTIVE');assert.equal(admin.calls.some(x=>x.name==='platform_start_demo_processing_job'),false);assert.equal(admin.calls.some(x=>x.name==='platform_complete_demo_processing_job'),false);
});

test('demo worker refuses a workspace outside the ready state',async()=>{
 const admin=adminFactory({workspaceStatus:'paused'});const result=await processDemoProcessingJob({adminClient:admin,job,workerId:'demo-worker-01',heartbeatIntervalMs:60000});
 assert.equal(result.error_code,'DEMO_WORKSPACE_NOT_ACTIVE');
});
test('demo job claim uses bounded worker leases',async()=>{
 let call;const jobs=[job];const result=await claimDemoProcessingJobs({rpc:async(name,args)=>{call={name,args};return {data:jobs,error:null};}},{workerId:'demo-worker-01',limit:2,leaseSeconds:120});
 assert.deepEqual(result,jobs);assert.equal(call.name,'platform_claim_demo_processing_jobs');assert.equal(call.args.p_limit,2);
});


test('demo worker batch is disabled by default until explicit release configuration',async()=>{
 let calls=0;const result=await runDemoProcessingBatch({adminClient:{rpc:async()=>{calls++;return {data:[job],error:null};}},workerId:'base-worker-01'});
 assert.equal(result.claimed,0);assert.equal(calls,0);
});

test('demo worker batch claims and processes jobs only when explicitly enabled',async()=>{
 const admin=adminFactory();const originalRpc=admin.rpc;admin.rpc=async(name,args)=>{if(name==='platform_claim_demo_processing_jobs'){admin.calls.push({name,args});return {data:[{...job,lease_owner:'demo-base-worker-01'}],error:null};}return originalRpc(name,args);};
 const result=await runDemoProcessingBatch({adminClient:admin,workerId:'base-worker-01',enabled:true,limit:1});
 assert.equal(result.claimed,1);assert.equal(result.failed,0);assert.equal(result.results[0].status,'needs_review');
});
