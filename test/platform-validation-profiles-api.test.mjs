import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handlePlatformValidationProfilesApi } from '../src/http/platform-validation-profiles-api.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const USER='33333333-3333-4333-8333-333333333333';
class Query{
 constructor(rows=[]){this.rows=rows;}
 select(){return this;}
 eq(key,value){this.rows=this.rows.filter(x=>x[key]===value);return this;}
 order(){return this;}
 limit(n){this.rows=this.rows.slice(0,n);return this;}
 then(resolve,reject){return Promise.resolve({data:this.rows,error:null}).then(resolve,reject);}
}
function request(path,method='GET',body=null){const r=Readable.from(body===null?[]:[Buffer.from(JSON.stringify(body))]);r.url=path;r.method=method;r.headers={authorization:'Bearer token','content-type':'application/json'};return r;}
function userClient(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}};}
function adminClient(){const calls=[];return {calls,from:table=>new Query(table==='tenant_validation_profiles'?[{tenant_id:TENANT,id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'Client rules',version:2,rules:[],is_active:true,is_published:true,created_at:'2026-12-17T00:00:00Z'}]:[]),rpc:async(name,args)=>{calls.push({name,args});return {data:{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:args.p_name,version:3,rules:args.p_rules,is_active:args.p_publish,is_published:args.p_publish},error:null};}};}
const env={PLATFORM_ADMIN_USER_IDS:USER};

test('platform validation profile list reads the selected tenant only for a verified platform administrator',async()=>{
 const admin=adminClient();const result=await handlePlatformValidationProfilesApi({request:request(`/api/v1/platform/tenants/${TENANT}/validation-profiles`),env,userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.profiles[0].name,'Client rules');
});

test('platform validation profile save uses audited platform-only RPC with required change reason',async()=>{
 const admin=adminClient();const rules=[{field_name:'bill_of_lading_number',rule_code:'required',severity:'blocker',enabled:true,params:{}}];
 const result=await handlePlatformValidationProfilesApi({request:request(`/api/v1/platform/tenants/${TENANT}/validation-profiles`,'PUT',{profile_id:null,name:'Client rules',rules,publish:true,reason:'Approved against the customer workflow specification.'}),env,userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(admin.calls[0].name,'platform_admin_save_validation_profile');assert.equal(admin.calls[0].args.p_actor_user_id,USER);assert.equal(admin.calls[0].args.p_publish,true);assert.equal(admin.calls[0].args.p_reason,'Approved against the customer workflow specification.');
});

test('platform calibration records split-labelled evidence through an audited RPC',async()=>{
 const admin=adminClient();const rows=[{predicted:0.95,correct:true,heldOut:true},{predicted:0.4,correct:false,heldOut:true}];
 const result=await handlePlatformValidationProfilesApi({request:request(`/api/v1/platform/tenants/${TENANT}/extraction-calibration`,'POST',{document_type:'bill_of_lading',field_name:'consignee',calibration_version:'consignee-v1',rows,reason:'Record the independent held-out evaluation dataset.'}),env,userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(admin.calls[0].name,'platform_admin_record_calibration_evaluation');assert.equal(admin.calls[0].args.p_held_out,true);assert.equal(admin.calls[0].args.p_sample_size,2);assert.match(result.body.computedDatasetDigest,/^[a-f0-9]{64}$/);
});

test('non-platform users cannot list or modify validation profiles',async()=>{
 const result=await handlePlatformValidationProfilesApi({request:request(`/api/v1/platform/tenants/${TENANT}/validation-profiles`),env:{PLATFORM_ADMIN_USER_IDS:''},userClientFactory:async()=>userClient(),adminClientFactory:async()=>({from:()=>new Query([])})});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');
});
