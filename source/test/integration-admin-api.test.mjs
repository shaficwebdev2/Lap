import test from 'node:test';import assert from 'node:assert/strict';import {Readable} from 'node:stream';import {handleIntegrationAdminApi} from '../src/http/integration-admin-api.mjs';
import {listTenantIntegrations} from '../src/services/integration-admin.mjs';
const T='11111111-1111-4111-8111-111111111111',U='33333333-3333-4333-8333-333333333333',I='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
class Q{constructor(rows=[]){this.rows=rows;this.filters=[];}select(){return this;}eq(k,v){this.filters.push([k,v]);if(this.rows.every(x=>x&&Object.hasOwn(x,k)))this.rows=this.rows.filter(x=>x[k]===v);return this;}in(k,vals){if(this.rows.every(x=>x&&Object.hasOwn(x,k)))this.rows=this.rows.filter(x=>vals.includes(x[k]));return this;}order(){return this;}limit(n){this.rows=this.rows.slice(0,n);return this;}maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}then(resolve,reject){return Promise.resolve({data:this.rows,error:null}).then(resolve,reject);}}
function req(path,method='GET',body=''){const r=Readable.from(body?[Buffer.from(body)]:[]);r.url=path;r.method=method;r.headers={authorization:'Bearer access','content-type':'application/json'};return r;}
function userClient(permission){return {auth:{getUser:async()=>({data:{user:{id:U}},error:null})},from:t=>new Q(t==='tenant_memberships'?[{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}]:t==='membership_roles'?[{role_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}]:t==='role_permissions'?[{permission_code:permission}]:[])};}
function adminClient(){const state={integration:null,encrypted:null,status:null};return {state,from(table){return {insert:async(row)=>{state.integration=row;return {error:null};},upsert:async(row)=>{state.encrypted=row;return {error:null};},update(values){const q=new Q(state.integration?[state.integration]:[]);q.then=async(resolve,reject)=>{Object.assign(state.integration??{},values);state.status=values.status??state.status;return Promise.resolve({data:state.integration,error:null}).then(resolve,reject);};return q;},delete(){const q=new Q([]);q.then=(resolve,reject)=>Promise.resolve({data:[],error:null}).then(resolve,reject);return q;},select(){return new Q(state.integration?[{id:state.integration.id,tenant_id:T,channel:state.integration.channel,provider:state.integration.provider,external_account_ref:state.integration.external_account_ref,status:state.status??state.integration.status,config_version:1,created_at:'now'}]:[]);}};}};}

test('integration credentials are encrypted and integration metadata is returned without secrets',async()=>{
 const admin=adminClient();const credentials={accessToken:'secret-access',refreshToken:'secret-refresh',expiresAt:new Date(Date.now()+3600000).toISOString(),scope:'https://www.googleapis.com/auth/gmail.readonly',accountEmail:'ops@example.com'};
 const result=await handleIntegrationAdminApi({request:req(`/api/v1/tenants/${T}/integrations`,'POST',JSON.stringify({provider:'gmail',credentials})),env:{INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64')},userClientFactory:async()=>userClient('integrations.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(result.body.integration.provider,'gmail');assert.ok(admin.state.encrypted.ciphertext);assert.equal(JSON.stringify(result.body).includes('secret-access'),false);assert.equal(admin.state.status,'active');
});
test('integration creation rejects unsupported provider without creating a row',async()=>{
 const admin=adminClient();const result=await handleIntegrationAdminApi({request:req(`/api/v1/tenants/${T}/integrations`,'POST',JSON.stringify({provider:'unknown',credentials:{}})),userClientFactory:async()=>userClient('integrations.manage'),adminClientFactory:async()=>admin});assert.equal(result.statusCode,400);assert.equal(admin.state.integration,null);
});
test('integration listing requires integrations.manage permission',async()=>{
 const result=await handleIntegrationAdminApi({request:req(`/api/v1/tenants/${T}/integrations`),userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>adminClient()});assert.equal(result.statusCode,403);
});

test('integration listing attaches bounded tenant-scoped intake evidence without exposing credentials',async()=>{
 const integration={id:I,tenant_id:T,channel:'email',provider:'gmail',external_account_ref:'ops@example.com',status:'active',config_version:1,created_at:'2026-12-15T08:00:00Z'};
 const receipts=[
  {tenant_id:T,provider:'gmail',receipt_state:'retryable_failure',last_error_code:'MAILBOX_TEMPORARILY_UNAVAILABLE',received_at:'2026-12-15T09:00:00Z'},
  {tenant_id:T,provider:'gmail',receipt_state:'completed',last_error_code:null,received_at:'2026-12-15T08:00:00Z'},
  {tenant_id:'22222222-2222-4222-8222-222222222222',provider:'gmail',receipt_state:'dead_letter',last_error_code:'OTHER_TENANT',received_at:'2026-12-15T10:00:00Z'},
  {tenant_id:T,provider:'meta_whatsapp',receipt_state:'completed',last_error_code:null,received_at:'2026-12-15T07:00:00Z'}
 ];
 const queries=[];
 const admin={from(table){queries.push(table);return new Q(table==='integrations'?[integration]:receipts);}};
 const result=await listTenantIntegrations(userClient('integrations.manage'),admin,{tenantId:T,userId:U});
 assert.equal(result.length,1);assert.equal(result[0].intake_activity.sample_size,2);
 assert.equal(result[0].intake_activity.last_receipt_state,'retryable_failure');
 assert.equal(result[0].intake_activity.recent_failure_count,1);
 assert.equal(result[0].intake_activity.last_failure_code,'MAILBOX_TEMPORARILY_UNAVAILABLE');
 assert.deepEqual(queries,['integrations','intake_receipts']);
 assert.equal(JSON.stringify(result).includes('OTHER_TENANT'),false);
});
test('integration listing remains available when intake telemetry schema is unavailable',async()=>{
 const integration={id:I,channel:'email',provider:'gmail',status:'active'};
 const admin={from(table){const q=new Q(table==='integrations'?[integration]:[]);if(table==='intake_receipts')q.then=(resolve,reject)=>Promise.resolve({data:null,error:{code:'42P01'}}).then(resolve,reject);return q;}};
 const result=await listTenantIntegrations(userClient('integrations.manage'),admin,{tenantId:T,userId:U});
 assert.equal(result[0].intake_activity.available,false);
});
