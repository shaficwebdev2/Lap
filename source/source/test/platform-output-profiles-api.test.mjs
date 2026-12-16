import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformOutputProfilesApi } from '../src/http/platform-output-profiles-api.mjs';
import { savePlatformCompanyOutputProfileDraft } from '../src/services/platform-output-profiles.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const USER='33333333-3333-4333-8333-333333333333';
const SESSION='55555555-5555-4555-8555-555555555555';
const SAMPLE='66666666-6666-4666-8666-666666666666';
function req(path,method='GET',body=null,headers={}){const raw=body===null?Buffer.alloc(0):Buffer.from(JSON.stringify(body));return {url:path,method,headers:{authorization:'Bearer token','content-type':'application/json',...headers},resume(){},async *[Symbol.asyncIterator](){if(raw.length)yield raw;}};}
function userClient(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}};}

test('platform output profile endpoints deny non-allowlisted users before creating a service client',async()=>{
 let created=false;const result=await handlePlatformOutputProfilesApi({request:req(`/api/v1/platform/tenants/${TENANT}/output-profiles`),env:{PLATFORM_ADMIN_USER_IDS:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},userClientFactory:async()=>userClient(),adminClientFactory:async()=>{created=true;return {};}});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');assert.equal(created,false);
});

test('platform output profile list is available only after platform-admin allowlist validation',async()=>{
 const q={select(){return this;},eq(){return this;},order(){return this;},limit:async()=>({data:[{id:'profile-1',is_published:false}],error:null})};
 const admin={from:()=>q};const result=await handlePlatformOutputProfilesApi({request:req(`/api/v1/platform/tenants/${TENANT}/output-profiles`),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.profiles.length,1);
});

test('platform output profile save binds only clean analyzed sample hashes to the tenant onboarding session',async()=>{
 let rpcCall;const q={select(){return this;},eq(){return this;},in:async()=>({data:[{id:SAMPLE,session_id:SESSION,format:'csv',sha256_hex:'a'.repeat(64),scan_status:'clean',analysis_status:'analysis_ready',analysis_version:'1.1.0',analysis_result:{kind:'csv',headers:['BL Number'],duplicate_headers:[],inconsistent_row_count:0,delimiter:';',line_ending:'CRLF',encoding:'utf-8'}}],error:null})};
 const admin={from:()=>q,rpc:async(name,args)=>{rpcCall={name,args};return {data:{id:'draft-1',is_published:false},error:null};}};
 const result=await savePlatformCompanyOutputProfileDraft(admin,{tenantId:TENANT,actorUserId:USER,sessionId:SESSION,format:'csv',name:'Customer CSV',sampleIds:[SAMPLE],csvColumns:[{header:'BL Number',field_name:'bill_of_lading_number',required:false}],csvOptions:{delimiter:';',line_ending:'CRLF',encoding:'utf-8'},csvHeaderConfirmed:true,reason:'Configure this company customer CSV layout.'});
 assert.equal(result.id,'draft-1');assert.equal(rpcCall.name,'platform_save_company_output_profile_draft');assert.equal(rpcCall.args.p_tenant_id,TENANT);assert.equal(rpcCall.args.p_evidence[0].sha256_hex,'a'.repeat(64));assert.equal(rpcCall.args.p_csv_options.delimiter,';');
});

test('platform output profile save rejects sample analysis that has not passed malware scan',async()=>{
 const q={select(){return this;},eq(){return this;},in:async()=>({data:[{id:SAMPLE,session_id:SESSION,format:'csv',sha256_hex:'a'.repeat(64),scan_status:'pending',analysis_status:'analysis_ready'}],error:null})};
 const admin={from:()=>q,rpc:async()=>{throw new Error('RPC_MUST_NOT_RUN');}};
 await assert.rejects(()=>savePlatformCompanyOutputProfileDraft(admin,{tenantId:TENANT,actorUserId:USER,sessionId:SESSION,format:'csv',name:'Customer CSV',sampleIds:[SAMPLE],csvColumns:[{header:'BL Number',field_name:'bill_of_lading_number',required:false}],reason:'Configure this company customer CSV layout.'}),/OUTPUT_PROFILE_SAMPLE_NOT_VERIFIED/);
});

test('XSD bundle upload is content-addressed, private-storage-only and audited with actor/session/reason',async()=>{
 const {uploadPlatformCompanyXsdBundle}=await import('../src/services/platform-output-profiles.mjs');
 const stored=new Map();let auditCall;const admin={storage:{from:bucket=>({upload:async(key,bytes)=>{assert.equal(bucket,'shipment-schemas');stored.set(key,Buffer.from(bytes));return {error:null};}})},rpc:async(name,args)=>{auditCall={name,args};return {data:{audited:true},error:null};}};
 const result=await uploadPlatformCompanyXsdBundle(admin,{tenantId:TENANT,sessionId:SESSION,actorUserId:USER,files:[{path:'root.xsd',content:Buffer.from('<schema/>')}],rootSchemaPath:'root.xsd',reason:'Register the company XSD bundle for XML profile validation.',validateXsdBundleImpl:async({files})=>({valid:true,total_bytes:files.reduce((n,f)=>n+f.content.length,0),dependency_count:0})});
 assert.equal(result.validated,true);assert.equal(stored.has(result.root_storage_object_key),true);assert.equal(stored.has(result.manifest_storage_object_key),true);
 assert.equal(auditCall.name,'platform_record_xsd_bundle_upload');assert.equal(auditCall.args.p_actor_user_id,USER);assert.equal(auditCall.args.p_session_id,SESSION);assert.equal(auditCall.args.p_bundle_sha256_hex,result.bundle_sha256_hex);
});

test('XML mapping suggestion endpoint is platform-admin-only and uses the analyzed tenant sample',async()=>{
 const sampleId='77777777-7777-4777-8777-777777777777';const sessionId='88888888-8888-4888-8888-888888888888';
 const q={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:sampleId,session_id:sessionId,format:'xml',scan_status:'clean',analysis_status:'analysis_ready',analysis_result:{kind:'xml',root_element:'Manifest',truncated:false,namespace_declarations:[],child_order:[{parent_path:'Manifest',child_names:['BLNumber']}],mapping_proposals:{proposals:[{source_name:'Manifest/BLNumber',target_field:'bill_of_lading_number',review_status:'human_approval_required'}]}}},error:null})};
 const admin={from:()=>q};const result=await handlePlatformOutputProfilesApi({request:req(`/api/v1/platform/tenants/${TENANT}/output-profiles/suggest-xml-mapping`,'POST',{session_id:sessionId,sample_id:sampleId}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.mapping_suggestion.root.children[0].field,'bill_of_lading_number');
});
