import test from 'node:test';
import assert from 'node:assert/strict';
import { isPlatformAdmin, resolvePlatformAdmin } from '../src/services/platform-admin-access.mjs';
import { handlePlatformControlApi } from '../src/http/platform-control-api.mjs';

const OWNER='2ae51111-a96a-4bc1-889b-3082b16cc78c';
const ADMIN='33333333-3333-4333-8333-333333333333';
const SUPPORT='44444444-4444-4444-8444-444444444444';
const USER='55555555-5555-4555-8555-555555555555';
function req(path,method='GET',body=null){const raw=body===null?Buffer.alloc(0):Buffer.from(JSON.stringify(body));return {url:path,method,headers:{authorization:'Bearer token','content-type':'application/json'},resume(){},async *[Symbol.asyncIterator](){if(raw.length)yield raw;}};}
function userFactory(id=USER){return async()=>({auth:{getUser:async()=>({data:{user:{id}},error:null})}});}
function registryAdmin(role='administrator',status='active'){const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{role,status},error:null})};return {from:()=>q};}

test('bootstrap allowlist remains the owner authority without a database lookup',async()=>{
 let created=false;const r=await resolvePlatformAdmin(OWNER,{PLATFORM_ADMIN_USER_IDS:OWNER},async()=>{created=true;});
 assert.equal(r.allowed,true);assert.equal(r.role,'owner');assert.equal(created,false);
});
test('active registry administrators can use operational platform APIs',async()=>{
 assert.equal(await isPlatformAdmin(ADMIN,{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},async()=>registryAdmin()),true);
});
test('support and analyst roles do not inherit tenant or operational access',async()=>{
 const support = await resolvePlatformAdmin(SUPPORT,{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},async()=>registryAdmin('support'));
 assert.equal(support.allowed,false);assert.equal(support.role,'support');
 const analyst = await resolvePlatformAdmin(ADMIN,{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},async()=>registryAdmin('analyst'));
 assert.equal(analyst.allowed,false);assert.equal(analyst.role,'analyst');
 assert.equal(await isPlatformAdmin(ADMIN,{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},async()=>registryAdmin('administrator','suspended')),false);
});
test('control identity endpoint returns the verified database role',async()=>{
 const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{role:'administrator',status:'active',display_label:'Ops'},error:null})};
 const result=await handlePlatformControlApi({request:req('/api/v1/platform/control/me'),env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(ADMIN),adminClientFactory:async()=>({from:()=>q})});
 assert.equal(result.statusCode,200);assert.equal(result.body.role,'administrator');
});
test('setting mutation delegates one atomic RPC for value, history and audit',async()=>{
 let calls=[];const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{role:'administrator',status:'active'},error:null})};
 const admin={from:()=>q,rpc:async(name,args)=>{calls.push({name,args});return {data:{setting_key:args.p_setting_key,version:2},error:null};}};
 const result=await handlePlatformControlApi({request:req('/api/v1/platform/control/settings/default_currency','PUT',{value:'UGX',reason:'Keep platform defaults aligned to Uganda billing.'}),env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(ADMIN),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(calls.length,1);assert.equal(calls[0].name,'platform_admin_set_setting');assert.equal(calls[0].args.p_setting_value,'UGX');
});

test('only the bootstrap owner can grant a new platform administrator',async()=>{
 let call;const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:null,error:null})};
 const admin={from:()=>q,rpc:async(name,args)=>{call={name,args};return {data:{user_id:args.p_user_id,role:args.p_role,status:'active'},error:null};}};
 const result=await handlePlatformControlApi({request:req('/api/v1/platform/control/admins','POST',{user_id:USER,role:'administrator',display_label:'Operations',reason:'Grant access to support platform operations.'}),env:{PLATFORM_ADMIN_USER_IDS:OWNER,SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(OWNER),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(call.name,'platform_admin_registry_grant');assert.equal(call.args.p_user_id,USER);
});
test('support administrators may record metadata-only support sessions but receive no tenant bypass',async()=>{
 let call;const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{role:'support',status:'active'},error:null})};
 const admin={from:()=>q,rpc:async(name,args)=>{call={name,args};return {data:{id:'66666666-6666-4666-8666-666666666666',scope:'metadata_read_only'},error:null};}};
 const result=await handlePlatformControlApi({request:req('/api/v1/platform/control/support-sessions','POST',{tenant_id:'11111111-1111-4111-8111-111111111111',duration_minutes:15,purpose:'Investigate a customer onboarding configuration issue.'}),env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(SUPPORT),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(call.name,'platform_admin_support_session_open');assert.equal(result.body.session.scope,'metadata_read_only');assert.match(result.body.notice,/does not grant tenant data access/);
});

test('support metadata endpoint is session-bound, read-only, and audits each access',async()=>{
 const session={id:'66666666-6666-4666-8666-666666666666',tenant_id:'11111111-1111-4111-8111-111111111111',opened_by:SUPPORT,purpose:'Investigate a customer onboarding configuration issue.',scope:'metadata_read_only',status:'active',expires_at:new Date(Date.now()+60000).toISOString()};
 const tables={tenants:{data:{id:session.tenant_id,name:'Example Logistics',slug:'example',status:'active',created_at:'2026-12-14T00:00:00Z'}},tenant_operational_profiles:{data:{tenant_id:session.tenant_id,country_code:'UG',base_currency:'UGX'}},tenant_onboarding_steps:{data:[{step_code:'profile',status:'completed'}]},integrations:{data:[{provider:'gmail',channel:'email',status:'active'}]},shipments:{count:3},documents:{count:7},jobs:{count:2}};
 let audited=false;
 const admin={from(table){const q={select(){return this;},eq(){return this;},order(){return this;},limit(){return this;},maybeSingle:async()=>table==='platform_admin_registry'?{data:{role:'support',status:'active'}}:table==='platform_support_sessions'?{data:session}:tables[table]??{data:null},insert:async row=>{if(table==='platform_admin_audit'&&row.action==='support_session.metadata_viewed')audited=true;return {error:null};},then(resolve){return Promise.resolve(tables[table]??{count:0,error:null}).then(resolve);}};return q;}};
 const result=await handlePlatformControlApi({request:req(`/api/v1/platform/control/support-sessions/${session.id}/metadata`),env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(SUPPORT),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.scope,'metadata_read_only');assert.equal(result.body.counts.shipments,3);assert.equal(audited,true);assert.equal('documents_data' in result.body,false);assert.match(result.body.notice,/No customer document bytes/);
});

test('control API returns a client error for malformed JSON instead of masking it as an outage',async()=>{
 const raw={url:'/api/v1/platform/control/admins',method:'POST',headers:{authorization:'Bearer token','content-type':'application/json'},resume(){},async *[Symbol.asyncIterator](){yield Buffer.from('{not-json');}};
 const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:null,error:null})};
 const result=await handlePlatformControlApi({request:raw,env:{PLATFORM_ADMIN_USER_IDS:OWNER,SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(OWNER),adminClientFactory:async()=>({from:()=>q})});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_JSON_BODY');
});

test('control API rejects oversized request bodies with HTTP 413',async()=>{
 const payload=Buffer.alloc(16385,97);
 const raw={url:'/api/v1/platform/control/admins',method:'POST',headers:{authorization:'Bearer token','content-type':'application/json'},resume(){},async *[Symbol.asyncIterator](){yield payload;}};
 const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:null,error:null})};
 const result=await handlePlatformControlApi({request:raw,env:{PLATFORM_ADMIN_USER_IDS:OWNER,SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(OWNER),adminClientFactory:async()=>({from:()=>q})});
 assert.equal(result.statusCode,413);assert.equal(result.body.error,'REQUEST_BODY_TOO_LARGE');
});

test('unknown platform setting keys are rejected before any database mutation',async()=>{
 let rpcCalls=0;const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{role:'administrator',status:'active'},error:null})};
 const admin={from:()=>q,rpc:async()=>{rpcCalls++;return {data:{},error:null};}};
 const result=await handlePlatformControlApi({request:req('/api/v1/platform/control/settings/service_role_key','PUT',{value:'secret',reason:'Attempt to modify a protected key.'}),env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(ADMIN),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_PLATFORM_SETTING');assert.equal(rpcCalls,0);
});

test('administrator cannot grant or revoke privileged platform accounts',async()=>{
 let rpcCalls=0;const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{role:'administrator',status:'active'},error:null})};
 const admin={from:()=>q,rpc:async()=>{rpcCalls++;return {data:{},error:null};}};
 const grant=await handlePlatformControlApi({request:req('/api/v1/platform/control/admins','POST',{user_id:USER,role:'support',reason:'Grant support access for operational duties.'}),env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(ADMIN),adminClientFactory:async()=>admin});
 const revoke=await handlePlatformControlApi({request:req(`/api/v1/platform/control/admins/${USER}`,'PATCH',{status:'revoked',reason:'Revoke access after role change.'}),env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory(ADMIN),adminClientFactory:async()=>admin});
 assert.equal(grant.statusCode,403);assert.equal(revoke.statusCode,403);assert.equal(rpcCalls,0);
});
