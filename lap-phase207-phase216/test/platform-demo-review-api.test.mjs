import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformDemoReviewApi } from '../src/http/platform-demo-review-api.mjs';
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',DEMO='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',DOC='cccccccc-cccc-4ccc-8ccc-cccccccccccc',RUN='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const env={PLATFORM_ADMIN_USER_IDS:USER};
function request(path,method='GET',body=null){return {url:path,method,headers:{authorization:'Bearer ok',...(body?{'content-type':'application/json'}:{})},resume(){},async *[Symbol.asyncIterator](){if(body)yield Buffer.from(JSON.stringify(body));}};}
function userFactory(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}};}
function builder(data,error=null){const q={select(){return q;},eq(){return q;},order(){return q;},limit(){return Promise.resolve({data,error});},maybeSingle(){return Promise.resolve({data,error});}};return q;}
function adminFactory({workspace=null,consent=null,document=null,runs=[],decisions=[],rpcData=null,rpcError=null,auditError=null}={}){
 const calls=[];return {calls,from(table){if(table==='platform_demo_workspaces')return builder(workspace);if(table==='platform_prospect_consents')return builder(consent);if(table==='platform_demo_documents')return builder(document);if(table==='platform_demo_processing_runs')return builder(runs);if(table==='platform_demo_field_decisions')return builder(decisions);if(table==='platform_demo_workspace_events')return {insert:async row=>{calls.push(row);return {data:row,error:auditError?{message:'audit failed'}:null};}};throw new Error(`unexpected table ${table}`);},storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'https://storage.example/demo-review'},error:null})})},rpc:async(name,args)=>{calls.push({name,args});return {data:rpcData,error:rpcError?{message:rpcError}:null};}};
}
const workspace={id:DEMO,prospect_id:USER,consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'ready',expires_at:'2099-12-31T00:00:00Z'};
const consent={id:workspace.consent_id,status:'active',permitted_scopes:['receive','store','process','display','retain'],expires_at:null};
const document={id:DOC,demo_workspace_id:DEMO,prospect_id:USER,storage_key:'demos/demo/quarantine/doc/hash.pdf',original_filename:'manifest.pdf',detected_media_type:'application/pdf',byte_size:123,sha256_hex:'a'.repeat(64),upload_status:'clean',scan_status:'clean'};
const run={id:RUN,job_id:'ffffffff-ffff-4fff-8fff-ffffffffffff',source_sha256_hex:'a'.repeat(64),processing_profile_version:'demo-v1',status:'needs_review',document_type:'commercial_invoice',classification_confidence:0.91,language_status:'probable_english',raw_text_sha256_hex:'b'.repeat(64),ocr_engine:'native_utf8',ocr_engine_version:'1',extraction_payload:{fields:[{field_name:'invoice_number',value_json:'INV-123',field_state:'present',_evidence:[]}]},review_revision:0,created_at:'2026-12-12T12:00:00Z'};

test('demo review returns source document and extracted fields side by side with short-lived URL',async()=>{
 const admin=adminFactory({workspace,consent,document,runs:[run],decisions:[]});const result=await handlePlatformDemoReviewApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/review`),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.run.id,RUN);assert.equal(result.body.run.extraction_payload.fields[0].field_name,'invoice_number');assert.equal(result.body.expires_in_seconds,60);assert.ok(admin.calls.some(x=>x.event_type==='review_opened'));
});

test('demo review rejects documents outside clean scan status',async()=>{
 const admin=adminFactory({workspace,consent,document:{...document,scan_status:'infected'}});const result=await handlePlatformDemoReviewApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/review`),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'DEMO_DOCUMENT_NOT_CLEAN');
});

test('demo field decision records a reason and optimistic review revision',async()=>{
 const decision={id:'99999999-9999-4999-8999-999999999999',field_name:'invoice_number',decision_type:'confirmed',revision_number:1};const admin=adminFactory({workspace,consent,document,rpcData:decision});
 const result=await handlePlatformDemoReviewApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/field-decisions`,'POST',{processing_run_id:RUN,expected_revision:0,field_name:'invoice_number',decision_type:'confirmed',reason:'Compared with the original invoice and confirmed the printed number.'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(admin.calls[0].name,'platform_record_demo_field_decision');assert.equal(admin.calls[0].args.p_actor_user_id,USER);assert.equal(admin.calls[0].args.p_expected_revision,0);
});

test('stale review revision is rejected and never silently overwrites a correction',async()=>{
 const admin=adminFactory({workspace,consent,document,rpcError:'DEMO_REVIEW_REVISION_CONFLICT'});const result=await handlePlatformDemoReviewApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/field-decisions`,'POST',{processing_run_id:RUN,expected_revision:0,field_name:'invoice_number',decision_type:'corrected',value_json:'INV-124',reason:'Corrected against the source document.'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'DEMO_REVIEW_REVISION_CONFLICT');
});

test('demo review fails closed when audit event cannot be recorded',async()=>{
 const admin=adminFactory({workspace,consent,document,runs:[run],auditError:true});const result=await handlePlatformDemoReviewApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/review`),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'DEMO_REVIEW_OPERATION_FAILED');
});
