import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformProspectsApi } from '../src/http/platform-prospects-api.mjs';

const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROSPECT='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW='2026-12-12T12:00:00.000Z';
function request(path,method='GET',body=null,headers={}){
  return {url:path,method,headers:{authorization:'Bearer valid-token',...(body?{'content-type':'application/json'}:{}),...headers},resume(){},async *[Symbol.asyncIterator](){if(body)yield Buffer.from(JSON.stringify(body));}};
}
function userFactory(){return {auth:{getUser:async token=>token==='valid-token'?{data:{user:{id:USER}},error:null}:{data:null,error:new Error('bad token')}}};}
function adminFactory(rpcImpl=async()=>({data:null,error:null}),fromImpl=()=>{throw new Error('unexpected table query');}){
 return {rpc:rpcImpl,from:fromImpl};
}
const env={PLATFORM_ADMIN_USER_IDS:USER};

test('prospect CRM refuses unauthenticated requests',async()=>{
 const result=await handlePlatformProspectsApi({request:{url:'/api/v1/platform/prospects',method:'GET',headers:{},resume(){}},env,userClientFactory:async()=>userFactory()});
 assert.equal(result.statusCode,401);assert.equal(result.body.error,'AUTHENTICATION_REQUIRED');
});

test('prospect CRM is restricted to the configured platform-admin allowlist',async()=>{
 const result=await handlePlatformProspectsApi({request:request('/api/v1/platform/prospects'),env:{PLATFORM_ADMIN_USER_IDS:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'},userClientFactory:async()=>userFactory()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');
});

test('prospect creation calls the transactional RPC with authenticated actor identity',async()=>{
 let call;const prospect={id:PROSPECT,company_name:'Lake Logistics',pipeline_status:'lead',created_by:USER};
 const result=await handlePlatformProspectsApi({request:request('/api/v1/platform/prospects','POST',{company_name:'Lake Logistics',business_email:'ops@example.com'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async(name,args)=>{call={name,args};return {data:prospect,error:null};})});
 assert.equal(result.statusCode,201);assert.equal(result.body.prospect.id,PROSPECT);assert.equal(call.name,'platform_create_prospect');assert.equal(call.args.p_actor_user_id,USER);assert.equal(call.args.p_company_name,'Lake Logistics');assert.equal(call.args.p_business_email,'ops@example.com');
});

test('prospect listing uses validated keyset cursor and returns a next cursor',async()=>{
 let call;const row={id:PROSPECT,created_at:NOW,company_name:'Lake Logistics'};
 const result=await handlePlatformProspectsApi({request:request('/api/v1/platform/prospects?limit=10&q=Lake'),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async(name,args)=>{call={name,args};return {data:{items:[row],has_more:true},error:null};})});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_list_prospects');assert.equal(call.args.p_limit,10);assert.equal(call.args.p_query,'Lake');assert.ok(result.body.next_cursor);
 const bad=await handlePlatformProspectsApi({request:request('/api/v1/platform/prospects?cursor=bad'),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory()});
 assert.equal(bad.statusCode,400);assert.equal(bad.body.error,'INVALID_PROSPECT_CURSOR');
});

test('prospect status updates use the authenticated actor and never permit implicit conversion',async()=>{
 let call;const result=await handlePlatformProspectsApi({request:request(`/api/v1/platform/prospects/${PROSPECT}`,'PATCH',{pipeline_status:'contacted'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async(name,args)=>{call={name,args};return {data:{id:PROSPECT,pipeline_status:'contacted'},error:null};})});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_update_prospect');assert.equal(call.args.p_actor_user_id,USER);assert.equal(call.args.p_pipeline_status,'contacted');
 const conversion=await handlePlatformProspectsApi({request:request(`/api/v1/platform/prospects/${PROSPECT}`,'PATCH',{pipeline_status:'converted'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async()=>({data:null,error:{message:'PROSPECT_CONVERSION_REQUIRES_CONVERSION_WORKFLOW'}}))});
 assert.equal(conversion.statusCode,409);assert.equal(conversion.body.error,'PROSPECT_CONVERSION_REQUIRES_CONVERSION_WORKFLOW');
});

test('prospect notes are persisted through the audit-producing RPC',async()=>{
 let call;const result=await handlePlatformProspectsApi({request:request(`/api/v1/platform/prospects/${PROSPECT}/notes`,'POST',{body:'Called the operations manager; requested a demo meeting.'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async(name,args)=>{call={name,args};return {data:{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',body:args.p_body},error:null};})});
 assert.equal(result.statusCode,201);assert.equal(call.name,'platform_add_prospect_note');assert.equal(call.args.p_actor_user_id,USER);assert.match(result.body.note.body,/operations manager/);
});

test('oversized prospect requests are rejected before database calls',async()=>{
 const large={company_name:'A'.repeat(20000)};const result=await handlePlatformProspectsApi({request:request('/api/v1/platform/prospects','POST',large),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory()});
 assert.equal(result.statusCode,413);assert.equal(result.body.error,'REQUEST_BODY_TOO_LARGE');
});


test('prospect consent records the exact accepted text and required scopes through a privileged RPC',async()=>{
 let call;const consent={id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'active'};
 const result=await handlePlatformProspectsApi({request:request(`/api/v1/platform/prospects/${PROSPECT}/consent`,'POST',{grantor_name:'Jane Doe',grantor_role:'Operations Director',consent_method:'email',consent_text_version:'v1',consent_text_snapshot:'Exact consent wording accepted by the prospect in the email.',purpose_description:'Process representative shipment documents for a product demonstration.',permitted_scopes:['receive','store','process','display','retain'],granted_at:NOW}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async(name,args)=>{call={name,args};return {data:consent,error:null};})});
 assert.equal(result.statusCode,201);assert.equal(call.name,'platform_record_prospect_consent');assert.equal(call.args.p_actor_user_id,USER);assert.equal(call.args.p_consent_text_snapshot,'Exact consent wording accepted by the prospect in the email.');assert.deepEqual(call.args.p_permitted_scopes,['receive','store','process','display','retain']);
});

test('demo workspace provisioning delegates consent and expiry enforcement to a transaction',async()=>{
 let call;const workspace={id:'ffffffff-ffff-4fff-8fff-ffffffffffff',status:'provisioning',storage_prefix:'demos/ffffffff-ffff-4fff-8fff-ffffffffffff/'};
 const result=await handlePlatformProspectsApi({request:request(`/api/v1/platform/prospects/${PROSPECT}/demo-workspaces`,'POST',{expires_at:'2026-12-26T12:00:00.000Z',processing_profile_version:'demo-v1'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async(name,args)=>{call={name,args};return {data:workspace,error:null};})});
 assert.equal(result.statusCode,201);assert.equal(call.name,'platform_create_demo_workspace');assert.equal(call.args.p_actor_user_id,USER);assert.equal(call.args.p_prospect_id,PROSPECT);assert.equal(workspace.status,'provisioning');
});

test('consent withdrawal invokes the guarded transaction and records the reason',async()=>{
 let call;const result=await handlePlatformProspectsApi({request:request('/api/v1/platform/prospect-consents/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/withdraw','POST',{reason:'Prospect asked us to stop processing their sample documents.'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async(name,args)=>{call={name,args};return {data:{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'withdrawn'},error:null};})});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_withdraw_prospect_consent');assert.equal(call.args.p_actor_user_id,USER);assert.match(call.args.p_reason,/stop processing/);
});

test('demo workspace activation is delegated to a consent- and storage-guarded RPC',async()=>{
 let call;const result=await handlePlatformProspectsApi({request:request(`/api/v1/platform/demo-workspaces/${PROSPECT}/activate`,'POST',{}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>adminFactory(async(name,args)=>{call={name,args};return {data:{id:PROSPECT,status:'ready'},error:null};})});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_activate_demo_workspace');assert.equal(call.args.p_actor_user_id,USER);assert.equal(call.args.p_demo_workspace_id,PROSPECT);
});
