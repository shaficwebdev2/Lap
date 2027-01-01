import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {handleTenantAdminApi} from '../src/http/tenant-admin-api.mjs';

const T='11111111-1111-4111-8111-111111111111';
const U='33333333-3333-4333-8333-333333333333';
const M='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NEW='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
class Q {
  constructor(rows){this.rows=[...rows];}
  select(){return this;}
  eq(key,value){if(this.rows.every(row=>row&&Object.hasOwn(row,key)))this.rows=this.rows.filter(row=>row[key]===value);return this;}
  in(key,values){if(this.rows.every(row=>row&&Object.hasOwn(row,key)))this.rows=this.rows.filter(row=>values.includes(row[key]));return this;}
  gte(key,value){if(this.rows.every(x=>x&&Object.hasOwn(x,key)))this.rows=this.rows.filter(x=>String(x[key])>=value);return this;}
  lte(key,value){if(this.rows.every(x=>x&&Object.hasOwn(x,key)))this.rows=this.rows.filter(x=>String(x[key])<=value);return this;}
  lt(key,value){if(this.rows.every(x=>x&&Object.hasOwn(x,key)))this.rows=this.rows.filter(x=>String(x[key])<value);return this;}
  ilike(key,pattern){const needle=pattern.slice(1,-1).replaceAll('\\%','%').replaceAll('\\_','_').toLowerCase();this.rows=this.rows.filter(x=>String(x?.[key]??'').toLowerCase().includes(needle));return this;}
  range(from,to){this.rows=this.rows.slice(from,to+1);return this;}
  order(key,{ascending=true}={}){this.rows.sort((a,b)=>String(a?.[key]??'').localeCompare(String(b?.[key]??''))*(ascending?1:-1));return this;}
  limit(n){this.rows=this.rows.slice(0,n);return this;}
  maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}
  then(resolve,reject){return Promise.resolve({data:this.rows,error:null}).then(resolve,reject);}
}
function req(path,method='POST',body={}){const request=Readable.from([Buffer.from(JSON.stringify(body))]);request.url=path;request.method=method;request.headers={authorization:'Bearer access','content-type':'application/json'};return request;}
function userClient(permission){return {auth:{getUser:async()=>({data:{user:{id:U}},error:null})},from:table=>new Q(table==='tenant_memberships'?[{id:M,tenant_id:T,user_id:U,status:'active'}]:table==='membership_roles'?[{role_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}]:table==='role_permissions'?[{permission_code:permission}]:[])};}
function adminClient({rpc,createUser,updateUserById,from,getUserById,deleteUser}={}){
 const authUser={id:NEW,email:'staff@example.com',last_sign_in_at:null,banned_until:null};
 const rawUpdate=updateUserById;
 const update=async(id,attrs)=>{const result=rawUpdate?await rawUpdate(id,attrs):{data:{user:{...authUser}},error:null};if(!result.error&&Object.hasOwn(attrs,'ban_duration'))authUser.banned_until=attrs.ban_duration==='none'?null:new Date(Date.now()+365*24*60*60*1000).toISOString();return result;};
 return {rpc:rpc??(async()=>({data:{},error:null})),from:from??(table=>new Q(table==='tenant_memberships'?[]:[])),auth:{admin:{
  createUser:createUser??(async()=>({data:{user:{id:NEW,email:'new@example.com'}},error:null})),
  updateUserById:update,
  getUserById:getUserById??(async()=>({data:{user:{...authUser}},error:null})),
  deleteUser:deleteUser??(async()=>({error:null})),
 }}};
}

test('platform tenant creation is denied unless the authenticated user is allowlisted',async()=>{
 const result=await handleTenantAdminApi({request:req('/api/v1/platform/tenants','POST',{name:'Clearing Company',owner_email:'owner@example.com',reason:'Approved client onboarding.'}),env:{PLATFORM_ADMIN_USER_IDS:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');
});

test('platform creates the first company administrator directly with no invitation RPC',async()=>{
 const calls=[];let created;
 const admin=adminClient({createUser:async attrs=>{created=attrs;return {data:{user:{id:NEW,email:attrs.email}},error:null};},rpc:async(name,args)=>{calls.push({name,args});return {data:{tenant_id:T,name:'Clearing Company',slug:'clearing-company',status:'pending',owner_status:'active'},error:null};}});
 const result=await handleTenantAdminApi({request:req('/api/v1/platform/tenants','POST',{name:'Clearing Company',owner_email:'owner@example.com',reason:'Approved client onboarding.'}),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(created.email,'owner@example.com');assert.equal(typeof created.password,'string');assert.ok(created.password.length>=12);assert.notEqual(created.password,'LongSecurePassword!23');assert.equal(result.body.temporary_password,created.password);assert.equal(result.body.initial_password_change_required,true);assert.equal(created.email_confirm,true);
 assert.equal(result.body.tenant.id,T);assert.equal(result.body.tenant.tenant_id,T);assert.equal(result.body.tenant.status,'pending');
 assert.equal(calls[0].name,'platform_create_tenant_with_owner');assert.equal(calls[0].args.p_owner_user_id,NEW);assert.equal(calls[0].args.p_reason,'Approved client onboarding.');assert.equal(calls[1].name,'platform_save_tenant_operational_profile');assert.equal(calls[2].name,'platform_set_tenant_intake_preference');
 assert.equal(result.body.tenant.temporary_password,undefined);assert.equal(JSON.stringify(calls).includes(created.password),false);
});

test('initial company administrator password can be changed once and clears the server-side lock',async()=>{
 let authUpdate,rpcCall;
 const admin=adminClient({from:table=>new Q(table==='tenant_memberships'?[{id:M,must_change_password:true}]:[]),updateUserById:async(id,attrs)=>{authUpdate={id,attrs};return {data:{user:{id}},error:null};},rpc:async(name,args)=>{rpcCall={name,args};return {data:{memberships_updated:1},error:null};}});
 const result=await handleTenantAdminApi({request:req('/api/v1/me/password-change','POST',{new_password:'NewStrongPassword!2026'}),env:{PLATFORM_ADMIN_USER_IDS:''},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(authUpdate.id,U);assert.equal(authUpdate.attrs.password,'NewStrongPassword!2026');assert.equal(rpcCall.name,'platform_complete_initial_password_change');assert.equal(rpcCall.args.p_user_id,U);assert.equal(result.body.password_changed,true);
});

test('initial password change refuses to run when the membership is not locked',async()=>{
 const admin=adminClient({from:table=>new Q(table==='tenant_memberships'?[{id:M,must_change_password:false}]:[])});
 const result=await handleTenantAdminApi({request:req('/api/v1/me/password-change','POST',{new_password:'NewStrongPassword!2026'}),env:{PLATFORM_ADMIN_USER_IDS:''},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'PASSWORD_CHANGE_NOT_REQUIRED');
});

test('company administrator creates a direct active employee with operational access by default',async()=>{
 let createArgs,rpcCall;
 const admin=adminClient({createUser:async attrs=>{createArgs=attrs;return {data:{user:{id:NEW,email:attrs.email}},error:null};},rpc:async(name,args)=>{rpcCall={name,args};return {data:{membership_id:M,status:'active',role_code:'operations_manager'},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members`,'POST',{email:'staff@example.com',password:'LongSecurePassword!23'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(createArgs.email,'staff@example.com');assert.equal(createArgs.email_confirm,true);
 assert.equal(rpcCall.name,'review_create_tenant_member_v2');assert.equal(rpcCall.args.p_role_code,'operations_manager');
 assert.equal(result.body.member.status,'active');assert.equal(result.body.member.role_code,'operations_manager');
 assert.equal(JSON.stringify(rpcCall).includes('LongSecurePassword!23'),false);
});

test('company administrator may appoint an additional company administrator',async()=>{
 let call;const admin=adminClient({rpc:async(name,args)=>{call={name,args};return {data:{membership_id:M,status:'active',role_code:'company_admin'},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members`,'POST',{email:'second-admin@example.com',password:'LongSecurePassword!23',make_company_admin:true}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(call.name,'review_create_tenant_member_v2');assert.equal(call.args.p_role_code,'company_admin');assert.equal(result.body.member.role_code,'company_admin');
});


test('company administrator may appoint a supervisor without granting company administration',async()=>{
 let call;const admin=adminClient({rpc:async(name,args)=>{call={name,args};return {data:{membership_id:M,status:'active',role_code:'supervisor'},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members`,'POST',{email:'supervisor@example.com',password:'LongSecurePassword!23',make_supervisor:true}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(call.name,'review_create_tenant_member_v2');assert.equal(call.args.p_role_code,'supervisor');assert.equal(result.body.member.role_code,'supervisor');
});

test('company administrator cannot create one account as both supervisor and company administrator',async()=>{
 let authCreated=false;const admin=adminClient({createUser:async attrs=>{authCreated=true;return {data:{user:{id:NEW,email:attrs.email}},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members`,'POST',{email:'both@example.com',password:'LongSecurePassword!23',make_supervisor:true,make_company_admin:true}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_MEMBER_ROLE_SELECTION');assert.equal(authCreated,false);
});

test('existing email accounts are rejected instead of silently linking shared identities',async()=>{
 const admin=adminClient({createUser:async()=>({data:{user:null},error:{status:422,message:'User already registered'}})});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members`,'POST',{email:'existing@example.com',password:'LongSecurePassword!23'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'AUTH_EMAIL_ALREADY_IN_USE');
});

test('legacy invitation and invite-acceptance routes are no longer available',async()=>{
 const invite=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/invite`,'POST',{email:'staff@example.com'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>adminClient()});
 const accept=await handleTenantAdminApi({request:req('/api/v1/me/accept-invites','POST',{}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>adminClient()});
 assert.equal(invite.statusCode,404);assert.equal(accept.statusCode,404);
});

test('deactivation revokes sessions, bans the Auth user and completes the audit action',async()=>{
 const calls=[];const admin=adminClient({rpc:async(name,args)=>{calls.push({name,args});return {data:name==='review_begin_member_account_action'?{action_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',target_user_id:NEW,sessions_revoked:2}:{status:'completed'},error:null};},updateUserById:async(id,attrs)=>{calls.push({name:'updateUserById',id,attrs});return {error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/deactivate`,'POST',{reason:'Employee has left the company.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(calls[0].name,'review_begin_member_account_action');assert.equal(calls[1].attrs.ban_duration,'876000h');assert.equal(calls[2].name,'platform_record_member_account_action_step');assert.equal(calls[2].args.p_next_step,'ban_confirmed');assert.equal(calls[3].name,'review_finish_member_account_action');assert.equal(calls[3].args.p_succeeded,true);
});

test('reactivation unbans Auth account before restoring active membership',async()=>{
 const calls=[];const admin=adminClient({rpc:async(name,args)=>{calls.push({name,args});return {data:name==='review_begin_member_account_action'?{action_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',target_user_id:NEW,sessions_revoked:0}:{status:'completed',membership_status:'active'},error:null};},updateUserById:async(id,attrs)=>{calls.push({name:'updateUserById',attrs});return {error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/reactivate`,'POST',{reason:'Employee has returned to the company.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(calls[1].attrs.ban_duration,'none');assert.equal(calls[2].args.p_next_step,'unban_confirmed');assert.equal(calls[3].args.p_succeeded,true);
});

test('administrator password reset uses Auth Admin API and never sends password to SQL or response',async()=>{
 const calls=[];const admin=adminClient({rpc:async(name,args)=>{calls.push({name,args});return {data:name==='review_begin_member_account_action'?{action_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',target_user_id:NEW,sessions_revoked:1}:{status:'completed'},error:null};},updateUserById:async(id,attrs)=>{calls.push({name:'updateUserById',attrs});return {error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/password-reset`,'POST',{password:'ReplacementPassword!23',reason:'Employee forgot the current password.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(calls[1].attrs.ban_duration,'876000h');assert.equal(calls[2].name,'platform_record_member_account_action_step');assert.equal(calls[2].args.p_next_step,'ban_confirmed');assert.equal(calls[3].attrs.password,'ReplacementPassword!23');assert.equal(calls[4].args.p_next_step,'password_updated');assert.equal(calls[5].attrs.ban_duration,'none');assert.equal(calls[6].args.p_next_step,'unban_confirmed');assert.equal(calls[7].args.p_succeeded,true);
 assert.equal(JSON.stringify(calls.filter(x=>x.name!=='updateUserById')).includes('ReplacementPassword!23'),false);
 assert.equal(JSON.stringify(result.body).includes('ReplacementPassword!23'),false);
});

test('last active company administrator cannot be deactivated',async()=>{
 const admin=adminClient({rpc:async()=>({data:null,error:{message:'LAST_ACTIVE_COMPANY_ADMIN_REQUIRED'}})});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/deactivate`,'POST',{reason:'Employee is leaving the company.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'LAST_ACTIVE_COMPANY_ADMIN_REQUIRED');
});

test('tenant member list is permission-gated and returns role, email and last sign-in only',async()=>{
 const admin=adminClient({from:table=>new Q(table==='tenant_memberships'?[{id:M,tenant_id:T,user_id:NEW,status:'active',created_at:'2026-12-01'}]:table==='membership_roles'?[{membership_id:M,role_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}]:table==='roles'?[{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',code:'operations_manager'}]:[]),getUserById:async()=>({data:{user:{email:'staff@example.com',last_sign_in_at:'2026-12-11T10:00:00Z'}},error:null})});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members`,'GET'),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.members[0].email,'staff@example.com');assert.deepEqual(result.body.members[0].roles,['operations_manager']);assert.equal(result.body.members[0].last_sign_in_at,'2026-12-11T10:00:00Z');
});

test('pending company activation requires an explicit supported intake method',async()=>{
 let rpcCalled=false;
 const admin=adminClient({from:table=>new Q(table==='tenants'?[{id:T,status:'pending'}]:[]),rpc:async()=>{rpcCalled=true;return {data:{},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/platform/tenants/${T}/status`,'PATCH',{status:'active',reason:'Activation after company setup is ready.'}),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_TENANT_INTAKE_METHOD');assert.equal(rpcCalled,false);
});

test('pending company activation uses the atomic activation readiness RPC',async()=>{
 let call;const admin=adminClient({from:table=>new Q(table==='tenants'?[{id:T,status:'pending'}]:[]),rpc:async(name,args)=>{call={name,args};return {data:{tenant_id:T,status:'active'},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/platform/tenants/${T}/status`,'PATCH',{status:'active',intake_method:'manual',reason:'Activate after profile and administrator checks.'}),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_activate_tenant');assert.equal(call.args.p_intake_method,'manual');assert.equal(call.args.p_actor_user_id,U);
});

test('platform onboarding readiness list is platform-admin only and uses the database readiness function',async()=>{
 let call;const admin=adminClient({rpc:async(name,args)=>{call={name,args};return {data:[{tenant_id:T,stage:'pending'}],error:null};}});
 const result=await handleTenantAdminApi({request:req('/api/v1/platform/onboarding','GET'),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_list_tenant_readiness');assert.equal(result.body.tenants[0].stage,'pending');
});

test('platform tenant readiness lookup is scoped to the requested tenant id',async()=>{
 let call;const admin=adminClient({rpc:async(name,args)=>{call={name,args};return {data:{tenant_id:T,activation_ready:false},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/platform/tenants/${T}/readiness`,'GET'),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_get_tenant_readiness');assert.equal(call.args.p_tenant_id,T);
});

test('customer acceptance is recorded with evidence through the platform-only RPC',async()=>{
 let call;const admin=adminClient({rpc:async(name,args)=>{call={name,args};return {data:{id:M,tenant_id:T},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/platform/tenants/${T}/customer-acceptance`,'POST',{customer_name:'Jane Client',customer_role:'Operations Director',acceptance_method:'email',evidence_reference:'Email thread REF-2026-12-31'}),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(call.name,'platform_record_tenant_customer_acceptance');assert.equal(call.args.p_actor_user_id,U);assert.equal(call.args.p_evidence_reference,'Email thread REF-2026-12-31');
});

test('Go Live is a separate audited action and requires a reason',async()=>{
 let call;const admin=adminClient({rpc:async(name,args)=>{call={name,args};return {data:{tenant_id:T,go_live_at:'2026-12-31T00:00:00Z'},error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/platform/tenants/${T}/go-live`,'POST',{reason:'Customer accepted the tested CSV workflow.'}),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_mark_tenant_live');assert.equal(call.args.p_reason,'Customer accepted the tested CSV workflow.');
});

test('platform tenant lifecycle remains allowlisted and audited',async()=>{
 let call;const result=await handleTenantAdminApi({request:req(`/api/v1/platform/tenants/${T}/status`,'PATCH',{status:'suspended',reason:'Client account suspended after review.'}),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>adminClient({rpc:async(name,args)=>{call={name,args};return {data:{tenant_id:T,status:'suspended'},error:null};}})});
 assert.equal(result.statusCode,200);assert.equal(call.name,'platform_set_tenant_status');assert.equal(call.args.p_actor_user_id,U);
});

test('deactivation keeps company access revoked and records failure when Auth ban fails',async()=>{
 const calls=[];const admin=adminClient({rpc:async(name,args)=>{calls.push({name,args});return {data:name==='review_begin_member_account_action'?{action_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',target_user_id:NEW,sessions_revoked:1}:{status:'failed'},error:null};},updateUserById:async()=>({error:{message:'provider unavailable'}})});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/deactivate`,'POST',{reason:'Employee has left the company.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'MEMBER_ACCESS_REVOKED_BUT_AUTH_BAN_FAILED');assert.equal(calls[1].name,'platform_record_member_account_action_error');assert.equal(calls[1].args.p_error_code,'AUTH_ACCOUNT_BAN_FAILED');
});

test('reactivation leaves membership deactivated when Auth unban fails',async()=>{
 const calls=[];const admin=adminClient({rpc:async(name,args)=>{calls.push({name,args});return {data:name==='review_begin_member_account_action'?{action_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',target_user_id:NEW,sessions_revoked:0}:{status:'failed'},error:null};},updateUserById:async()=>({error:{message:'provider unavailable'}})});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/reactivate`,'POST',{reason:'Employee has returned to the company.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'MEMBER_REACTIVATION_AUTH_UNBAN_FAILED');assert.equal(calls[1].name,'platform_record_member_account_action_error');assert.equal(calls[1].args.p_error_code,'AUTH_ACCOUNT_UNBAN_FAILED');
});

test('password reset failure is audited without exposing the submitted password',async()=>{
 const calls=[];let attempt=0;const admin=adminClient({rpc:async(name,args)=>{calls.push({name,args});return {data:{action_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',target_user_id:NEW,sessions_revoked:1},error:null};},updateUserById:async(id,attrs)=>{attempt++;calls.push({name:'updateUserById',attrs});return {error:attempt===2?{message:'Auth unavailable'}:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/password-reset`,'POST',{password:'ReplacementPassword!23',reason:'Employee forgot the current password.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'MEMBER_PASSWORD_RESET_FAILED_ACCOUNT_REMAINS_BLOCKED');assert.equal(calls[1].attrs.ban_duration,'876000h');assert.equal(calls.at(-1).name,'platform_record_member_account_action_error');assert.equal(calls.at(-1).args.p_error_code,'AUTH_PASSWORD_RESET_FAILED');assert.equal(JSON.stringify(calls.filter(x=>x.name!=='updateUserById')).includes('ReplacementPassword!23'),false);
});

test('employee account creation cleans up only a new unlinked Auth identity when membership creation fails',async()=>{
 let deleted=0;const admin=adminClient({rpc:async()=>({data:null,error:{message:'database unavailable'}}),deleteUser:async()=>{deleted++;return {error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members`,'POST',{email:'new@example.com',password:'LongSecurePassword!23'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'TENANT_MEMBER_CREATE_FAILED');assert.equal(deleted,1);
});

test('employee account creation does not delete an Auth identity once a membership reference exists',async()=>{
 let deleted=0;const admin=adminClient({rpc:async()=>({data:null,error:{message:'database unavailable'}}),from:table=>new Q(table==='tenant_memberships'?[{id:M,user_id:NEW}]:[]),deleteUser:async()=>{deleted++;return {error:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members`,'POST',{email:'new@example.com',password:'LongSecurePassword!23'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'MEMBER_AUTH_ACCOUNT_CLEANUP_REQUIRED');assert.equal(deleted,0);
});

test('company audit search requires audit.read and records the search action',async()=>{
 let call;const audit=[{id:'99999999-9999-4999-8999-999999999999',tenant_id:T,actor_user_id:U,actor_kind:'user',action:'shipment.approved',object_type:'shipment',object_id:'88888888-8888-4888-8888-888888888888',reason:'Verified source documents.',metadata:{},created_at:'2026-12-12T10:00:00Z'}];
 const admin={from:t=>new Q(t==='audit_events'?audit:[]),auth:{admin:{getUserById:async()=>({data:{user:{email:'admin@example.com'}},error:null})}},rpc:async(name,args)=>{call={name,args};return {data:{event_id:'77777777-7777-4777-8777-777777777777'},error:null};}};
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/audit?action=approved`,'GET'),userClientFactory:async()=>userClient('audit.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.events[0].actor_email,'admin@example.com');assert.equal(call.name,'review_record_audit_access');assert.equal(call.args.p_action,'search');
});
test('company audit search denies employees without audit.read',async()=>{
 let created=false;const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/audit`,'GET'),userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>{created=true;return {};}});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PERMISSION_DENIED');assert.equal(created,false);
});
test('company audit export returns base64 PDF and records export event',async()=>{
 let call;const admin={from:t=>new Q(t==='audit_events'?[]:[]),auth:{admin:{getUserById:async()=>({data:{user:{email:'admin@example.com'}},error:null})}},rpc:async(name,args)=>{call={name,args};return {data:{event_id:'77777777-7777-4777-8777-777777777777'},error:null};}};
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/audit/export`,'POST',{format:'pdf',filters:{},tenant_name:'Clearing Company'}),userClientFactory:async()=>userClient('audit.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.export.mime_type,'application/pdf');assert.equal(Buffer.from(result.body.export.content_base64,'base64').subarray(0,8).toString(),' %PDF-1.4'.trim());assert.equal(call.name,'review_record_audit_access');assert.equal(call.args.p_action,'export');assert.equal(call.args.p_export_format,'pdf');
});

test('password reset cannot proceed when Auth account cannot first be blocked',async()=>{
 const calls=[];const admin=adminClient({rpc:async(name,args)=>{calls.push({name,args});return {data:{action_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',target_user_id:NEW,sessions_revoked:1},error:null};},updateUserById:async(id,attrs)=>{calls.push({name:'updateUserById',attrs});return {error:{message:'Auth unavailable'}};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/password-reset`,'POST',{password:'ReplacementPassword!23',reason:'Employee forgot the current password.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'MEMBER_PASSWORD_RESET_COULD_NOT_SECURE_ACCOUNT');assert.equal(calls.length,3);assert.equal(calls[2].name,'platform_record_member_account_action_error');assert.equal(calls[2].args.p_error_code,'AUTH_ACCOUNT_BAN_FAILED');
});
test('password reset keeps account blocked if Auth cannot remove the temporary ban',async()=>{
 const calls=[];let attempt=0;const admin=adminClient({rpc:async(name,args)=>{calls.push({name,args});return {data:{action_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',target_user_id:NEW,sessions_revoked:1},error:null};},updateUserById:async(id,attrs)=>{attempt++;calls.push({name:'updateUserById',attrs});return {error:attempt===3?{message:'Auth unavailable'}:null};}});
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/${M}/password-reset`,'POST',{password:'ReplacementPassword!23',reason:'Employee forgot the current password.'}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'MEMBER_PASSWORD_RESET_COMPLETED_BUT_ACCOUNT_REMAINS_BLOCKED');assert.equal(calls[3].attrs.password,'ReplacementPassword!23');assert.equal(calls[5].attrs.ban_duration,'none');assert.equal(calls.at(-1).name,'platform_record_member_account_action_error');assert.equal(calls.at(-1).args.p_error_code,'AUTH_ACCOUNT_UNBAN_FAILED_AFTER_PASSWORD_RESET');
});

test('account-action operations view is limited to company administrators',async()=>{
 const row={id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',tenant_id:T,membership_id:M,actor_user_id:U,target_user_id:NEW,action_type:'deactivate',status:'started',auth_step:'not_started',recovery_status:'pending',recovery_attempt_count:0,started_at:'2026-12-12T10:00:00Z',reason:'Employee departure confirmed.'};
 const admin=adminClient({from:table=>new Q(table==='tenant_member_account_actions'?[row]:[])});
 const allowed=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/account-actions`,'GET'),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(allowed.statusCode,200);assert.equal(allowed.body.actions.length,1);
 let created=false;const denied=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/account-actions`,'GET'),userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>{created=true;return admin;}});
 assert.equal(denied.statusCode,403);assert.equal(created,false);
});

test('account-action reconcile endpoint verifies Auth state and returns recovery outcomes',async()=>{
 const calls=[];let banned=false;
 const admin=adminClient({from:table=>new Q(table==='tenant_member_account_actions'?[{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'}]:[]),
  rpc:async(name,args)=>{calls.push({name,args});if(name==='platform_claim_member_account_action_recovery')return {data:{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',tenant_id:T,membership_id:M,actor_user_id:U,target_user_id:NEW,action_type:'deactivate',status:'started',auth_step:'not_started',lease_token:args.p_lease_token},error:null};if(name==='platform_finish_member_account_action_recovery')return {data:{recovery_status:'recovered'},error:null};return {data:{auth_step:args.p_next_step},error:null};},
  updateUserById:async(id,attrs)=>({data:{user:{id}},error:null}),
  getUserById:async()=>({data:{user:{id:NEW,email:'staff@example.com',banned_until:banned?new Date(Date.now()+86400000).toISOString():null}},error:null}),
 });
 const rawUpdate=admin.auth.admin.updateUserById;admin.auth.admin.updateUserById=async(id,attrs)=>{const result=await rawUpdate(id,attrs);if(!result.error&&attrs.ban_duration)banned=attrs.ban_duration!=='none';return result;};
 const result=await handleTenantAdminApi({request:req(`/api/v1/tenants/${T}/members/account-actions/reconcile`,'POST',{limit:5}),userClientFactory:async()=>userClient('users.manage'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.result.outcomes.recovered,1);assert.equal(banned,true);
 assert.deepEqual(calls.map(x=>x.name),['platform_claim_member_account_action_recovery','platform_record_member_account_action_step','platform_finish_member_account_action_recovery']);
});

test('platform company registry exposes the saved preferred intake method for the configuration workspace',async()=>{
 const rows={
  tenants:[{id:T,name:'Clearing Company',slug:'clearing-company',status:'pending',preferred_intake_method:'whatsapp',created_at:'2027-01-01T00:00:00Z',updated_at:'2027-01-01T00:00:00Z'}],
  tenant_operational_profiles:[{tenant_id:T,legal_name:'Clearing Company Ltd',country_code:'UG',base_currency:'UGX',timezone:'Africa/Kampala',preferred_language:'en',weight_unit:'kg',volume_unit:'cbm',supported_document_types:['bill_of_lading'],supported_bill_types:['master']}],
  tenant_onboarding_steps:[],tenant_memberships:[],
 };
 const admin=adminClient({from:table=>new Q(rows[table]??[])});
 const result=await handleTenantAdminApi({request:req('/api/v1/platform/tenants','GET'),env:{PLATFORM_ADMIN_USER_IDS:U},userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.tenants[0].preferred_intake_method,'whatsapp');assert.equal(result.body.tenants[0].profile.legal_name,'Clearing Company Ltd');
});
