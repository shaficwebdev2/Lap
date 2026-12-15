import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformDemoDocumentsApi } from '../src/http/platform-demo-documents-api.mjs';

const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DEMO='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DOC='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const env={PLATFORM_ADMIN_USER_IDS:USER};
function request(path,method='GET'){return {url:path,method,headers:{authorization:'Bearer ok'},resume(){this.drained=true;}};}
function userFactory(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}};}
function builder(data,error=null){const q={select(){return q;},eq(){return q;},order(){return q;},limit(){return Promise.resolve({data,error});},maybeSingle(){return Promise.resolve({data,error});}};return q;}
function adminFactory({workspace=null,consent=null,document=null,documents=[],signedUrl='https://storage.example/signed',auditError=null}={}){
 const calls=[];return {calls,from(table){if(table==='platform_demo_workspaces')return builder(workspace);if(table==='platform_prospect_consents')return builder(consent);if(table==='platform_demo_documents')return builder(document??documents);if(table==='platform_demo_workspace_events')return {insert:async row=>{calls.push(row);return {data:row,error:auditError?{message:'audit failed'}:null};}};throw new Error(`unexpected table ${table}`);},storage:{from(bucket){return {createSignedUrl:async(key,ttl,opts)=>{calls.push({bucket,key,ttl,opts});return {data:{signedUrl},error:null};}};}}};
}
const workspace={id:DEMO,prospect_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'ready',expires_at:'2099-12-31T00:00:00Z'};
const consent={id:workspace.consent_id,status:'active',permitted_scopes:['receive','store','process','display','retain'],expires_at:null};

test('demo document list requires allowlisted platform administrator',async()=>{
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents`),env:{PLATFORM_ADMIN_USER_IDS:'ffffffff-ffff-4fff-8fff-ffffffffffff'},userClientFactory:async()=>userFactory()});
 assert.equal(result.statusCode,403);
});

test('demo document listing verifies consent and records the access event',async()=>{
 const admin=adminFactory({workspace,consent,documents:[{id:DOC,original_filename:'manifest.pdf',upload_status:'clean',scan_status:'clean'}]});
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents`),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.documents.length,1);assert.equal(admin.calls[0].event_type,'documents_listed');assert.equal(admin.calls[0].actor_user_id,USER);
});

test('demo preview refuses unscanned or infected documents',async()=>{
 const admin=adminFactory({workspace,consent,document:{id:DOC,demo_workspace_id:DEMO,prospect_id:workspace.prospect_id,storage_key:'private/path',upload_status:'quarantined',scan_status:'infected'}});
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/preview`,'POST'),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'DEMO_DOCUMENT_NOT_CLEAN');assert.equal(admin.calls.length,0);
});

test('demo preview issues a 60-second signed URL only after clean scan and records audit',async()=>{
 const admin=adminFactory({workspace,consent,document:{id:DOC,demo_workspace_id:DEMO,prospect_id:workspace.prospect_id,storage_key:`demos/${DEMO}/quarantine/${DOC}/hash.pdf`,original_filename:'manifest.pdf',detected_media_type:'application/pdf',upload_status:'clean',scan_status:'clean'}});
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/preview`,'POST'),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.signed_url,'https://storage.example/signed');assert.equal(result.body.expires_in_seconds,60);assert.equal(admin.calls[0].ttl,60);assert.equal(admin.calls[1].event_type,'preview_url_issued');
});

test('withdrawn consent blocks demo document access before listing or signing',async()=>{
 const admin=adminFactory({workspace,consent:{...consent,status:'withdrawn'}});
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents`),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'ACTIVE_PROSPECT_CONSENT_REQUIRED');
});

test('demo preview fails closed if audit persistence fails',async()=>{
 const admin=adminFactory({workspace,consent,document:{id:DOC,demo_workspace_id:DEMO,prospect_id:workspace.prospect_id,storage_key:'safe/path',original_filename:'manifest.pdf',detected_media_type:'application/pdf',upload_status:'clean',scan_status:'clean'},auditError:true});
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/preview`,'POST'),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'DEMO_DOCUMENT_OPERATION_FAILED');
});
