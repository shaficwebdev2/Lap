import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleNotificationApi } from '../src/http/notification-api.mjs';
const TENANT='11111111-1111-4111-8111-111111111111';
const USER='33333333-3333-4333-8333-333333333333';
function request(path,method='PUT',body='{}'){
 const req=Readable.from([Buffer.from(body)]);req.url=path;req.method=method;req.headers={authorization:'Bearer customer-token','content-type':'application/json'};return req;
}
function userClient(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})},from(table){let rows=table==='tenant_memberships'?[{id:'membership',tenant_id:TENANT,user_id:USER,status:'active'}]:table==='membership_roles'?[{role_id:'role',tenant_id:TENANT,membership_id:'membership'}]:table==='role_permissions'?[{role_id:'role',permission_code:'integrations.manage'}]:[];const q={select(){return q;},eq(k,v){rows=rows.filter(x=>x[k]===v);return q;},in(k,values){rows=rows.filter(x=>values.includes(x[k]));return q;},limit(n){rows=rows.slice(0,n);return q;},maybeSingle:async()=>({data:rows[0]??null,error:null}),then(resolve,reject){return Promise.resolve({data:rows,error:null}).then(resolve,reject);}};return q;}};}
test('customer cannot change notification route or reminder policy through tenant APIs',async()=>{
 let adminCreated=false;
 for(const suffix of ['notification-route','notification-reminder-policy']){
  const result=await handleNotificationApi({request:request(`/api/v1/tenants/${TENANT}/${suffix}`),env:{PLATFORM_ADMIN_USER_IDS:'ffffffff-ffff-4fff-8fff-ffffffffffff'},userClientFactory:async()=>userClient(),adminClientFactory:async()=>{adminCreated=true;return {};}});
  assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');
 }
 assert.equal(adminCreated,true); // registry lookup is server-side; no tenant mutation is reached.
});

test('customer notification-route read response contains operational status only, not recipient or provider identifiers',async()=>{
 const req=request(`/api/v1/tenants/${TENANT}/notification-route`,'GET');
 const result=await handleNotificationApi({request:req,userClientFactory:async()=>userClient(),adminClientFactory:async()=>({from(){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{tenant_id:TENANT,integration_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',channel:'email',provider:'gmail',recipient:'private@example.com',enabled:true},error:null})};}})});
 assert.equal(result.statusCode,200);assert.deepEqual(result.body,{route:{enabled:true,channel:'email'}});
});
