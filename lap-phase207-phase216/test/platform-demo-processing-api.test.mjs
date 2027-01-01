import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformDemoProcessingApi } from '../src/http/platform-demo-processing-api.mjs';
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',DEMO='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',DOC='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const env={PLATFORM_ADMIN_USER_IDS:USER};
function request({token='ok',key='process-1234'}={}){return {url:`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/process`,method:'POST',headers:{authorization:`Bearer ${token}`,'idempotency-key':key,'content-length':'0'},resume(){}};}
function userFactory(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}};}
test('demo processing request is allowlist protected and requires an idempotency key',async()=>{
 const denied=await handlePlatformDemoProcessingApi({request:request(),env:{PLATFORM_ADMIN_USER_IDS:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'},userClientFactory:async()=>userFactory()});assert.equal(denied.statusCode,403);
 const invalid=await handlePlatformDemoProcessingApi({request:request({key:'bad'}),env,userClientFactory:async()=>userFactory()});assert.equal(invalid.statusCode,400);assert.equal(invalid.body.error,'INVALID_DEMO_PROCESSING_IDEMPOTENCY_KEY');
});
test('demo processing request delegates clean-file, consent and ready-workspace gates to database transaction',async()=>{
 let call;const result=await handlePlatformDemoProcessingApi({request:request(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>({rpc:async(name,args)=>{call={name,args};return {data:{replayed:false,job:{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'queued',attempts:0},run:{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',status:'queued'}},error:null};}})});
 assert.equal(result.statusCode,202);assert.equal(result.body.processing_started,false);assert.equal(call.name,'platform_request_demo_processing');assert.equal(call.args.p_actor_user_id,USER);assert.equal(call.args.p_demo_workspace_id,DEMO);assert.equal(call.args.p_demo_document_id,DOC);
});
test('replayed processing requests return the existing job without duplicate submission',async()=>{
 const result=await handlePlatformDemoProcessingApi({request:request(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>({rpc:async()=>({data:{replayed:true,job:{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'queued'},run:{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',status:'queued'}},error:null})})});
 assert.equal(result.statusCode,200);assert.equal(result.body.replayed,true);
});
test('consent withdrawal, workspace state and scan failures block job creation',async()=>{
 for(const code of ['ACTIVE_PROSPECT_CONSENT_REQUIRED','DEMO_WORKSPACE_NOT_READY','DEMO_DOCUMENT_NOT_CLEAN']){
  const result=await handlePlatformDemoProcessingApi({request:request(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>({rpc:async()=>({data:null,error:{message:code}})})});assert.equal(result.statusCode,409);assert.equal(result.body.error,code);
 }
});

function statusRequest(){return {url:`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/processing-status`,method:'GET',headers:{authorization:'Bearer ok'},resume(){}};}
function query(data,error=null){const q={select(){return q;},eq(){return q;},order(){return q;},limit(){return q;},maybeSingle:async()=>({data,error})};return q;}
test('demo processing status endpoint returns bounded job state without requiring an idempotency key',async()=>{
 const rows={platform_demo_workspaces:{id:DEMO,status:'ready',expires_at:'2099-12-31T00:00:00Z',legal_hold:false,consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'},platform_prospect_consents:{status:'active',permitted_scopes:['receive','store','process','display','retain'],expires_at:null},platform_demo_processing_jobs:{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',status:'succeeded',attempts:1,max_attempts:3,last_error_code:null,available_at:null,updated_at:'2026-12-31T00:00:00Z'},platform_demo_processing_runs:{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',status:'needs_review',error_code:null,document_type:'commercial_invoice',updated_at:'2026-12-31T00:00:00Z',extraction_payload:{secret:'not returned'}}};
 const result=await handlePlatformDemoProcessingApi({request:statusRequest(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>({from:table=>query(rows[table])})});
 assert.equal(result.statusCode,200);assert.equal(result.body.status,'needs_review');assert.equal(result.body.consent_active,true);assert.equal(result.body.run.document_type,'commercial_invoice');assert.equal(JSON.stringify(result.body).includes('extraction_payload'),false);
});

test('demo processing status reports withdrawn consent without exposing document content',async()=>{
 const rows={platform_demo_workspaces:{id:DEMO,status:'paused',expires_at:'2099-12-31T00:00:00Z',legal_hold:false,consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'},platform_prospect_consents:{status:'withdrawn',permitted_scopes:['receive','store','process','display','retain'],expires_at:null},platform_demo_processing_jobs:{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',status:'cancelled',attempts:1,max_attempts:3,last_error_code:'PROSPECT_CONSENT_WITHDRAWN',available_at:null,updated_at:'2026-12-31T00:00:00Z'},platform_demo_processing_runs:{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',status:'failed',error_code:'PROSPECT_CONSENT_WITHDRAWN',document_type:null,updated_at:'2026-12-31T00:00:00Z'}};
 const result=await handlePlatformDemoProcessingApi({request:statusRequest(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>({from:table=>query(rows[table])})});
 assert.equal(result.statusCode,200);assert.equal(result.body.consent_active,false);assert.equal(result.body.job.status,'cancelled');assert.equal(result.body.run.error_code,'PROSPECT_CONSENT_WITHDRAWN');
});


test('server dispatch includes the processing status endpoint', async()=>{
 const server=await (await import('node:fs/promises')).readFile(new URL('../src/server.mjs',import.meta.url),'utf8');
 assert.match(server,/process\|processing-status/);
});
