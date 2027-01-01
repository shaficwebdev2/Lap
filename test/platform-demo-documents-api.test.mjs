import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformDemoDocumentsApi } from '../src/http/platform-demo-documents-api.mjs';

const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DEMO='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DOC='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const env={PLATFORM_ADMIN_USER_IDS:USER};
function request(path,method='GET'){return {url:path,method,headers:{authorization:'Bearer ok'},resume(){this.drained=true;}};}
function userFactory(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}};}
function builder(data,error=null){const q={select(){return q;},eq(){return q;},order(){return q;},limit(){return Promise.resolve({data,error});},lt(){return q;},maybeSingle(){return Promise.resolve({data,error});},upsert:async row=>({data:row,error:null}),delete(){return q;}};return q;}
function adminFactory({workspace=null,consent=null,document=null,documents=[],signedUrl='https://storage.example/signed',auditError=null}={}){
 const calls=[];return {calls,from(table){if(table==='platform_demo_workspaces')return builder(workspace);if(table==='platform_prospect_consents')return builder(consent);if(table==='platform_demo_documents')return builder(document??documents);if(table==='platform_demo_workspace_events')return {insert:async row=>{calls.push(row);return {data:row,error:auditError?{message:'audit failed'}:null};}};throw new Error(`unexpected table ${table}`);},storage:{from(bucket){return {createSignedUrl:async(key,ttl,opts)=>{calls.push({bucket,key,ttl,opts});return {data:{signedUrl},error:null};}};}}};
}
const workspace={id:DEMO,prospect_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',consent_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'ready',expires_at:'2099-12-31T00:00:00Z',storage_prefix:`demos/${DEMO}`};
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

test('withdrawn consent permits metadata-only document listing but redacts names and hashes',async()=>{
 const admin=adminFactory({workspace,consent:{...consent,status:'withdrawn'},documents:[{id:DOC,original_filename:'private-manifest.pdf',sha256_hex:'a'.repeat(64),upload_status:'clean',scan_status:'clean',detected_media_type:'application/pdf',byte_size:1024}]});
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents`),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.consent_active,false);assert.equal(result.body.documents[0].original_filename,'Hidden while consent is inactive');assert.equal(result.body.documents[0].sha256_hex,null);assert.equal(admin.calls[0].metadata.metadata_only,true);
});

test('demo preview fails closed if audit persistence fails',async()=>{
 const admin=adminFactory({workspace,consent,document:{id:DOC,demo_workspace_id:DEMO,prospect_id:workspace.prospect_id,storage_key:'safe/path',original_filename:'manifest.pdf',detected_media_type:'application/pdf',upload_status:'clean',scan_status:'clean'},auditError:true});
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/preview`,'POST'),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'DEMO_DOCUMENT_OPERATION_FAILED');
});


test('PDF page endpoint renders a bounded private page image, records its hash and signs it briefly',async()=>{
 const {createHash}=await import('node:crypto');
 const bytes=Buffer.from('%PDF-test-bytes');
 const document={id:DOC,demo_workspace_id:DEMO,prospect_id:workspace.prospect_id,storage_key:`demos/${DEMO}/original.pdf`,original_filename:'manifest.pdf',detected_media_type:'application/pdf',byte_size:bytes.length,sha256_hex:createHash('sha256').update(bytes).digest('hex'),upload_status:'clean',scan_status:'clean'};
 const calls=[];
 const admin={
  from(table){
   if(table==='platform_demo_workspaces')return builder(workspace);
   if(table==='platform_prospect_consents')return builder(consent);
   if(table==='platform_demo_documents')return builder(document);
   if(table==='platform_demo_document_page_previews')return {upsert:async(row,opts)=>{calls.push({table,row,opts});return {data:row,error:null};}};
   if(table==='platform_demo_workspace_events')return {insert:async row=>{calls.push({event:row});return {data:row,error:null};}};
   throw new Error(table);
  },
  storage:{
   from(){return {
    download:async()=>({data:new Blob([bytes]),error:null}),
    upload:async(key,data,options)=>{calls.push({upload:key,bytes:data.length,options});return {data:{path:key},error:null};},
    createSignedUrl:async(key,ttl)=>{calls.push({signed:key,ttl});return {data:{signedUrl:'https://storage.example/page.png'},error:null};}
   };}
  }
 };
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/pages?page=2`),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin,pdfRenderer:async(_bytes,page)=>({pageNumber:page,pageCount:3,png:Buffer.from('png-page')})});
 assert.equal(result.statusCode,200);assert.equal(result.body.page_number,2);assert.equal(result.body.page_count,3);assert.equal(result.body.render_mode,'image');assert.equal(result.body.signed_url,'https://storage.example/page.png');assert.ok(calls.some(x=>x.table==='platform_demo_document_page_previews'));assert.ok(calls.some(x=>x.signed&&x.ttl===60));
});

test('PDF page endpoint rejects page numbers outside the supported range before rendering',async()=>{
 const result=await handlePlatformDemoDocumentsApi({request:request(`/api/v1/platform/demo-workspaces/${DEMO}/documents/${DOC}/pages?page=101`),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory({workspace,consent,document:{id:DOC,demo_workspace_id:DEMO,storage_key:'private/path',original_filename:'manifest.pdf',detected_media_type:'application/pdf',upload_status:'clean',scan_status:'clean'}}),pdfRenderer:async()=>{throw new Error('must not render');}});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'DEMO_PDF_PAGE_INVALID');
});
