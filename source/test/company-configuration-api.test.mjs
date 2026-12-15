import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {handleCompanyConfigurationApi} from '../src/http/company-configuration-api.mjs';
const T='11111111-1111-4111-8111-111111111111',U='33333333-3333-4333-8333-333333333333';
class Query{constructor(rows){this.rows=[...rows];}select(){return this;}eq(k,v){this.rows=this.rows.filter(x=>x[k]===v);return this;}in(k,values){this.rows=this.rows.filter(x=>values.includes(x[k]));return this;}order(){return this;}limit(n){this.rows=this.rows.slice(0,n);return this;}maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}then(resolve,reject){return Promise.resolve({data:this.rows,error:null}).then(resolve,reject);}}
function req(path,method='GET',body){const r=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);r.url=path;r.method=method;r.headers={authorization:'Bearer access','content-type':'application/json'};return r;}
function userClient(permission='company.settings.manage'){return {auth:{getUser:async()=>({data:{user:{id:U}},error:null})},from:t=>new Query(t==='tenant_memberships'?[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',tenant_id:T,user_id:U,status:'active'}]:t==='membership_roles'?[{role_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',tenant_id:T,membership_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}]:t==='role_permissions'?[{permission_code:permission,role_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}]:[]) };}
function adminClient(){return {from:t=>new Query(t==='tenant_operational_profiles'?[{tenant_id:T,legal_name:'ABC Logistics',country_code:'UG',timezone:'Africa/Kampala',preferred_language:'en',base_currency:'UGX',weight_unit:'kg',volume_unit:'cbm',supported_document_types:['bill_of_lading'],supported_bill_types:['master','house']}]:t==='tenant_onboarding_steps'?[{tenant_id:T,step_code:'company_details',status:'in_progress'}]:[]),rpc:async(name,args)=>({data:{name,args},error:null})};}

test('company configuration read requires company.settings.manage and returns checklist state',async()=>{
 const result=await handleCompanyConfigurationApi({request:req(`/api/v1/tenants/${T}/company-configuration`),userClientFactory:async()=>userClient(),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,200);assert.equal(result.body.profile.legal_name,'ABC Logistics');assert.equal(result.body.steps[0].step_code,'company_details');assert.equal(result.body.onboarding_complete,false);
});

test('company configuration denies users without the settings permission',async()=>{
 const result=await handleCompanyConfigurationApi({request:req(`/api/v1/tenants/${T}/company-configuration`),userClientFactory:async()=>userClient('shipments.read'),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PERMISSION_DENIED');
});

test('company configuration saves normalized operational settings through guarded RPC',async()=>{
 let call;const admin=adminClient();admin.rpc=async(name,args)=>{call={name,args};return {data:{tenant_id:T,country_code:'UG'},error:null};};
 const profile={legal_name:' ABC Logistics ',country_code:'ug',timezone:'Africa/Kampala',preferred_language:'en',base_currency:'ugx',weight_unit:'kg',volume_unit:'cbm',supported_document_types:['bill_of_lading','commercial_invoice'],supported_bill_types:['master','house']};
 const result=await handleCompanyConfigurationApi({request:req(`/api/v1/tenants/${T}/company-configuration`,'PUT',{profile}),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_save_tenant_operational_profile');assert.equal(call.args.p_legal_name,'ABC Logistics');assert.equal(call.args.p_country_code,'UG');assert.equal(call.args.p_base_currency,'UGX');
});

test('company configuration rejects unsupported document types before database mutation',async()=>{
 let calls=0;const admin=adminClient();admin.rpc=async()=>{calls++;return {data:{},error:null};};
 const profile={legal_name:'ABC Logistics',country_code:'UG',timezone:'Africa/Kampala',preferred_language:'en',base_currency:'UGX',weight_unit:'kg',volume_unit:'cbm',supported_document_types:['unknown'],supported_bill_types:['master']};
 const result=await handleCompanyConfigurationApi({request:req(`/api/v1/tenants/${T}/company-configuration`,'PUT',{profile}),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_COMPANY_OPERATIONAL_PROFILE');assert.equal(calls,0);
});

test('onboarding completion requires evidence and delegates ordered-step enforcement to database RPC',async()=>{
 let call;const admin=adminClient();admin.rpc=async(name,args)=>{call={name,args};return {data:{step_code:'company_details',status:'completed'},error:null};};
 const result=await handleCompanyConfigurationApi({request:req(`/api/v1/tenants/${T}/onboarding/company_details`,'PATCH',{status:'completed',evidence_summary:'Company registration details checked'}),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_set_tenant_onboarding_step');assert.equal(call.args.p_step_code,'company_details');assert.equal(call.args.p_evidence_summary,'Company registration details checked');
});

test('onboarding completion without evidence is rejected',async()=>{
 const result=await handleCompanyConfigurationApi({request:req(`/api/v1/tenants/${T}/onboarding/company_details`,'PATCH',{status:'completed',evidence_summary:'short'}),userClientFactory:async()=>userClient(),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'ONBOARDING_EVIDENCE_REQUIRED');
});

test('onboarding blockers require and persist a concise reason',async()=>{
 let call;const admin=adminClient();admin.rpc=async(name,args)=>{call={name,args};return {data:{step_code:'document_intake',status:'blocked',evidence_summary:args.p_evidence_summary},error:null};};
 const result=await handleCompanyConfigurationApi({request:req(`/api/v1/tenants/${T}/onboarding/document_intake`,'PATCH',{status:'blocked',evidence_summary:'Mailbox connection is awaiting client authorization'}),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.args.p_status,'blocked');assert.equal(call.args.p_evidence_summary,'Mailbox connection is awaiting client authorization');
});
