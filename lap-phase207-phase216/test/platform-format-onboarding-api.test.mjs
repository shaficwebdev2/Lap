import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformFormatOnboardingApi } from '../src/http/platform-format-onboarding-api.mjs';
const TENANT='11111111-1111-4111-8111-111111111111';
const USER='33333333-3333-4333-8333-333333333333';
function request(path,method='GET',body=null,headers={}){const raw=body===null?Buffer.alloc(0):Buffer.from(JSON.stringify(body));return {url:path,method,headers:{authorization:'Bearer token','content-type':'application/json',...headers},on(){},resume(){},async *[Symbol.asyncIterator](){if(raw.length)yield raw;}};}
function userClient(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}};}

test('platform format collection requires allowlisted platform identity before admin client creation',async()=>{
 let adminCreated=false;const r=await handlePlatformFormatOnboardingApi({request:request(`/api/v1/platform/tenants/${TENANT}/format-onboarding`),env:{PLATFORM_ADMIN_USER_IDS:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},userClientFactory:async()=>userClient(),adminClientFactory:async()=>{adminCreated=true;return {};}});
 assert.equal(r.statusCode,403);assert.equal(r.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');assert.equal(adminCreated,false);
});
test('platform format collection creates a reasoned session through service-role RPC',async()=>{
 let call;const admin={rpc:async(name,args)=>{call={name,args};return {data:{id:'55555555-5555-4555-8555-555555555555',status:'collecting_samples'},error:null};}};
 const r=await handlePlatformFormatOnboardingApi({request:request(`/api/v1/platform/tenants/${TENANT}/format-onboarding`,'POST',{label:'Customer ASYCUDA sample set',change_reason:'Client output format setup',reason:'Starting sample analysis for the customer.'}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(r.statusCode,201);assert.equal(call.name,'platform_create_format_onboarding_session');assert.equal(call.args.p_actor_user_id,USER);assert.equal(call.args.p_reason,'Starting sample analysis for the customer.');
});
test('platform format collection rejects missing audit reason before admin client creation',async()=>{
 let created=false;const r=await handlePlatformFormatOnboardingApi({request:request(`/api/v1/platform/tenants/${TENANT}/format-onboarding`,'POST',{label:'Customer sample set'}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>{created=true;return {};}});
 assert.equal(r.statusCode,400);assert.equal(r.body.error,'PLATFORM_CHANGE_REASON_REQUIRED');assert.equal(created,false);
});
test('platform sample download returns a short-lived URL only to allowlisted administrators',async()=>{
 let signedSeconds;const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'66666666-6666-4666-8666-666666666666',original_filename:'manifest.csv',storage_bucket:'format-samples',storage_object_key:`${TENANT}/format-onboarding/66666666-6666-4666-8666-666666666666/${'a'.repeat(64)}.csv`},error:null})};
 const admin={from:()=>q,storage:{from:bucket=>({createSignedUrl:async(key,seconds)=>{signedSeconds=seconds;return {data:{signedUrl:'https://signed.example/sample'},error:null};}})}};
 const path=`/api/v1/platform/tenants/${TENANT}/format-onboarding/55555555-5555-4555-8555-555555555555/samples/66666666-6666-4666-8666-666666666666/download`;
 const r=await handlePlatformFormatOnboardingApi({request:request(path),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(r.statusCode,200);assert.equal(r.body.url,'https://signed.example/sample');assert.equal(r.body.expires_in_seconds,60);assert.equal(signedSeconds,60);
});
test('platform sample structural analysis verifies stored bytes and saves an audited report',async()=>{
 const bytes=Buffer.from('Bill Number,Weight\nABC,12.5\n');const {createHash}=await import('node:crypto');let saved;
 const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'66666666-6666-4666-8666-666666666666',format:'csv',sha256_hex:createHash('sha256').update(bytes).digest('hex'),storage_bucket:'format-samples',storage_object_key:`${TENANT}/format-onboarding/66666666-6666-4666-8666-666666666666/${createHash('sha256').update(bytes).digest('hex')}.csv`,scan_status:'clean'},error:null})};
 const admin={from:()=>q,storage:{from:()=>({download:async()=>({data:new Blob([bytes]),error:null})})},rpc:async(name,args)=>{saved={name,args};return {data:{sample_id:args.p_sample_id,analysis_status:args.p_analysis_status},error:null};}};
 const path=`/api/v1/platform/tenants/${TENANT}/format-onboarding/55555555-5555-4555-8555-555555555555/samples/66666666-6666-4666-8666-666666666666/analyze`;
 const r=await handlePlatformFormatOnboardingApi({request:request(path,'POST',{reason:'Inspect customer CSV structure for safe profile mapping.'}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(r.statusCode,200);assert.equal(saved.name,'platform_save_format_sample_analysis');assert.equal(saved.args.p_analysis_status,'analysis_ready');assert.equal(r.body.analysis.analysis_scope,'structure_only_not_field_mapping');assert.deepEqual(r.body.analysis.headers,['Bill Number','Weight']);
});
test('platform sample analysis refuses stored-byte hash mismatches',async()=>{
 const bytes=Buffer.from('tampered');let rpcCalled=false;const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'66666666-6666-4666-8666-666666666666',format:'csv',sha256_hex:'a'.repeat(64),storage_bucket:'format-samples',storage_object_key:`${TENANT}/format-onboarding/66666666-6666-4666-8666-666666666666/${'a'.repeat(64)}.csv`,scan_status:'pending'},error:null})};
 const admin={from:()=>q,storage:{from:()=>({download:async()=>({data:new Blob([bytes]),error:null})})},rpc:async()=>{rpcCalled=true;return {data:null,error:null};}};
 const path=`/api/v1/platform/tenants/${TENANT}/format-onboarding/55555555-5555-4555-8555-555555555555/samples/66666666-6666-4666-8666-666666666666/analyze`;
 const r=await handlePlatformFormatOnboardingApi({request:request(path,'POST',{reason:'Check sample integrity before structural parsing.'}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(r.statusCode,503);assert.equal(r.body.error,'FORMAT_SAMPLE_INTEGRITY_CHECK_FAILED');assert.equal(rpcCalled,false);
});

test('platform sample analysis fails closed when a pending sample has no configured malware scanner',async()=>{
 const bytes=Buffer.from('BL Number,Weight\nABC,1\n');const {createHash}=await import('node:crypto');let called=false;
 const hash=createHash('sha256').update(bytes).digest('hex');const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:'66666666-6666-4666-8666-666666666666',format:'csv',sha256_hex:hash,storage_bucket:'format-samples',storage_object_key:`${TENANT}/format-onboarding/66666666-6666-4666-8666-666666666666/${hash}.csv`,scan_status:'pending'},error:null})};
 const admin={from:()=>q,storage:{from:()=>({download:async()=>({data:new Blob([bytes]),error:null})})},rpc:async()=>{called=true;return {data:null,error:null};}};
 const path=`/api/v1/platform/tenants/${TENANT}/format-onboarding/55555555-5555-4555-8555-555555555555/samples/66666666-6666-4666-8666-666666666666/analyze`;
 const r=await handlePlatformFormatOnboardingApi({request:request(path,'POST',{reason:'Scan customer sample before structural analysis.'}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(r.statusCode,503);assert.equal(r.body.error,'FORMAT_SAMPLE_SCANNER_NOT_CONFIGURED');assert.equal(called,false);
});
