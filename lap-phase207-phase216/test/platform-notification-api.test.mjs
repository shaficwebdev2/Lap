import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handlePlatformNotificationApi } from '../src/http/platform-notification-api.mjs';
const TENANT='11111111-1111-4111-8111-111111111111';
const PLATFORM_USER='33333333-3333-4333-8333-333333333333';
const CUSTOMER_USER='44444444-4444-4444-8444-444444444444';
function request(path,method='GET',body=''){
 const req=Readable.from(body?[Buffer.from(body)]:[]);req.url=path;req.method=method;req.headers={authorization:'Bearer test-token','content-type':'application/json'};return req;
}
function userClient(userId){return {auth:{getUser:async()=>({data:{user:{id:userId}},error:null})},from(){throw new Error('Platform provisioning must not require customer tenant membership.');}};}
function adminClient(){
 const rows={tenant_notification_routes:{tenant_id:TENANT,integration_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',channel:'email',provider:'gmail',recipient:'ops@example.com',enabled:true},notification_reminder_policies:{enabled:true,interval_hours:48,max_reminders:2,updated_at:'2026-12-16T06:00:00Z'}};
 const queries=[];
 return {queries,from(table){queries.push(table);let filters=[];return {select(){return this;},eq(key,value){filters.push([key,value]);return this;},maybeSingle:async()=>({data:filters.some(([key,value])=>key==='tenant_id'&&value===TENANT)?rows[table]??null:null,error:null})};}};
}
test('platform notification endpoints deny customer users even when they know a tenant UUID',async()=>{
 for(const suffix of ['notification-route','notification-reminder-policy']){
  const result=await handlePlatformNotificationApi({request:request(`/api/v1/platform/tenants/${TENANT}/${suffix}`),env:{PLATFORM_ADMIN_USER_IDS:PLATFORM_USER},userClientFactory:async()=>userClient(CUSTOMER_USER),adminClientFactory:async()=>adminClient()});
  assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');
 }
});
test('platform admin can read tenant-scoped notification route and reminder policy without tenant membership',async()=>{
 const admin=adminClient();
 const result=await handlePlatformNotificationApi({request:request(`/api/v1/platform/tenants/${TENANT}/notification-route`),env:{PLATFORM_ADMIN_USER_IDS:PLATFORM_USER},userClientFactory:async()=>userClient(PLATFORM_USER),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.route.recipient,'ops@example.com');assert.deepEqual(admin.queries,['tenant_notification_routes']);
 const policy=await handlePlatformNotificationApi({request:request(`/api/v1/platform/tenants/${TENANT}/notification-reminder-policy`),env:{PLATFORM_ADMIN_USER_IDS:PLATFORM_USER},userClientFactory:async()=>userClient(PLATFORM_USER),adminClientFactory:async()=>admin});
 assert.equal(policy.statusCode,200);assert.equal(policy.body.policy.interval_hours,48);assert.equal(policy.body.policy.max_reminders,2);assert.deepEqual(admin.queries,['tenant_notification_routes','notification_reminder_policies']);
});
test('platform notification API rejects non-JSON writes and unsupported methods',async()=>{
 const base={env:{PLATFORM_ADMIN_USER_IDS:PLATFORM_USER},userClientFactory:async()=>userClient(PLATFORM_USER),adminClientFactory:async()=>adminClient()};
 const badType=request(`/api/v1/platform/tenants/${TENANT}/notification-reminder-policy`,'PUT','{}');badType.headers['content-type']='text/plain';
 const bad=await handlePlatformNotificationApi({...base,request:badType});assert.equal(bad.statusCode,415);
 const method=await handlePlatformNotificationApi({...base,request:request(`/api/v1/platform/tenants/${TENANT}/notification-route`,'DELETE')});assert.equal(method.statusCode,405);
});

test('platform admin can persist tenant-scoped reminder policy through the dedicated endpoint',async()=>{
 let call;const admin={rpc:async(name,args)=>{call={name,args};return {data:{tenant_id:TENANT,enabled:true,interval_hours:36,max_reminders:4},error:null};}};
 const result=await handlePlatformNotificationApi({request:request(`/api/v1/platform/tenants/${TENANT}/notification-reminder-policy`,'PUT',JSON.stringify({policy:{enabled:true,interval_hours:36,max_reminders:4}})),env:{PLATFORM_ADMIN_USER_IDS:PLATFORM_USER},userClientFactory:async()=>userClient(PLATFORM_USER),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_save_notification_reminder_policy');assert.equal(call.args.p_tenant_id,TENANT);assert.equal(call.args.p_actor_user_id,PLATFORM_USER);assert.equal(call.args.p_interval_hours,36);
});

test('platform admin can persist a disabled tenant notification route without exposing tenant membership',async()=>{
 const integrationId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';let call;
 const admin={from(table){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:table==='integrations'?{id:integrationId,provider:'gmail',channel:'email',status:'active',secret_ref:null}:null,error:null})};},rpc:async(name,args)=>{call={name,args};return {data:{tenant_id:TENANT,integration_id:integrationId,channel:'email',provider:'gmail',recipient:'ops@example.com',enabled:false},error:null};}};
 const result=await handlePlatformNotificationApi({request:request(`/api/v1/platform/tenants/${TENANT}/notification-route`,'PUT',JSON.stringify({route:{integration_id:integrationId,channel:'email',provider:'gmail',recipient:'ops@example.com',enabled:false}})),env:{PLATFORM_ADMIN_USER_IDS:PLATFORM_USER},userClientFactory:async()=>userClient(PLATFORM_USER),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_save_notification_route');assert.equal(call.args.p_tenant_id,TENANT);assert.equal(call.args.p_actor_user_id,PLATFORM_USER);assert.equal(call.args.p_enabled,false);
});
