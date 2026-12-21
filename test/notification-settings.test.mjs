import test from 'node:test';
import assert from 'node:assert/strict';
import { getTenantNotificationRoute, saveTenantNotificationRoute } from '../src/services/notification-settings.mjs';
import { encryptIntegrationCredentials } from '../src/infra/integration-credentials.mjs';
const TENANT='11111111-1111-4111-8111-111111111111';const USER='33333333-3333-4333-8333-333333333333';
function userClient(permission='integrations.manage'){return {from(table){let rows=table==='tenant_memberships'?[{id:'m',tenant_id:TENANT,user_id:USER,status:'active'}]:table==='membership_roles'?[{role_id:'r',tenant_id:TENANT,membership_id:'m'}]:table==='role_permissions'?[{role_id:'r',permission_code:permission}]:[];const q={select(){return q;},eq(k,v){rows=rows.filter(x=>x[k]===v);return q;},in(k,values){rows=rows.filter(x=>values.includes(x[k]));return q;},limit(n){rows=rows.slice(0,n);return q;},maybeSingle:async()=>({data:rows[0]??null,error:null}),then(resolve,reject){return Promise.resolve({data:rows,error:null}).then(resolve,reject);}};return q;}};}

test('notification route is readable only by integration managers',async()=>{
 let selected=false;const admin={from(){selected=true;return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{tenant_id:TENANT,channel:'email',provider:'gmail',recipient:'ops@example.com',enabled:true},error:null})};}};
 const route=await getTenantNotificationRoute(userClient(),admin,{tenantId:TENANT,userId:USER});assert.equal(route.recipient,'ops@example.com');assert.equal(selected,true);
 await assert.rejects(()=>getTenantNotificationRoute(userClient('shipments.read'),admin,{tenantId:TENANT,userId:USER}),/PERMISSION_DENIED/);
});

test('notification route save calls the service-role RPC with explicit route fields',async()=>{
 let call;const integrationId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';const env={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64')};const encrypted=encryptIntegrationCredentials({tenantId:TENANT,integrationId,credentials:{accessToken:'meta-token',phoneNumberId:'1234567890'},env});
 const admin={from(table){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:integrationId,provider:'meta_whatsapp',channel:'whatsapp',status:'active',secret_ref:`supabase-encrypted:${integrationId}`},error:null}),single:async()=>({data:{tenant_id:TENANT,integration_id:integrationId,...encrypted},error:null})};},rpc:async(name,args)=>{call={name,args};return {data:{tenant_id:TENANT,integration_id:integrationId,channel:'whatsapp',provider:'meta_whatsapp',recipient:'256700123456',template_name:'missing_information_request',template_language:'en_US',enabled:true},error:null};}};
 const route=await saveTenantNotificationRoute(userClient(),admin,{tenantId:TENANT,userId:USER,env,route:{integration_id:integrationId,channel:'whatsapp',provider:'meta_whatsapp',recipient:'256700123456',template_name:'missing_information_request',template_language:'en_US',enabled:true}});
 assert.equal(call.name,'review_save_notification_route');assert.equal(call.args.p_tenant_id,TENANT);assert.equal(call.args.p_integration_id,integrationId);assert.equal(call.args.p_enabled,true);assert.equal(route.channel,'whatsapp');
});

test('email notification route refuses a read-only mailbox token without send permission',async()=>{
 const integrationId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';const env={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64')};
 const encrypted=encryptIntegrationCredentials({tenantId:TENANT,integrationId,credentials:{accessToken:'token',scope:'https://www.googleapis.com/auth/gmail.readonly'},env});let rpcCalled=false;
 const admin={from(table){const q={select(){return q;},eq(){return q;},maybeSingle:async()=>({data:{id:integrationId,provider:'gmail',channel:'email',status:'active',secret_ref:`supabase-encrypted:${integrationId}`},error:null}),single:async()=>({data:{tenant_id:TENANT,integration_id:integrationId,...encrypted},error:null})};return q;},rpc:async()=>{rpcCalled=true;return {data:{},error:null};}};
 await assert.rejects(()=>saveTenantNotificationRoute(userClient(),admin,{tenantId:TENANT,userId:USER,env,route:{integration_id:integrationId,channel:'email',provider:'gmail',recipient:'ops@example.com',enabled:true}}),/GMAIL_SEND_SCOPE_REQUIRED/);
 assert.equal(rpcCalled,false);
});

test('platform admin can disable a notification route after its provider integration is disabled',async()=>{
 const integrationId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';let rpcArgs;
 const admin={from(){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:integrationId,provider:'gmail',channel:'email',status:'disabled',secret_ref:null},error:null})};},rpc:async(name,args)=>{rpcArgs={name,args};return {data:{tenant_id:TENANT,integration_id:integrationId,channel:'email',provider:'gmail',recipient:'ops@example.com',enabled:false},error:null};}};
 const route=await saveTenantNotificationRoute(userClient(),admin,{tenantId:TENANT,userId:USER,platformAdminAuthorized:true,route:{integration_id:integrationId,channel:'email',provider:'gmail',recipient:'ops@example.com',enabled:false}});
 assert.equal(route.enabled,false);assert.equal(rpcArgs.name,'review_save_notification_route');assert.equal(rpcArgs.args.p_enabled,false);
});
