import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleOutputApi } from '../src/http/output-api.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const SHIPMENT='22222222-2222-4222-8222-222222222222';
const USER='33333333-3333-4333-8333-333333333333';
class Query{
 constructor(rows){this.rows=[...rows];}
 select(){return this;}
 range(start,end){this.rows=this.rows.slice(start,end+1);return this;}
 in(k,values){if(this.rows.every(x=>x&&Object.hasOwn(x,k)))this.rows=this.rows.filter(x=>values.includes(x[k]));return this;}
 eq(k,v){if(this.rows.every(x=>x&&Object.hasOwn(x,k)))this.rows=this.rows.filter(x=>x[k]===v);return this;}
 order(k,{ascending=true}={}){this.rows.sort((a,b)=>String(a?.[k]??'').localeCompare(String(b?.[k]??''))*(ascending?1:-1));return this;}
 limit(n){this.rows=this.rows.slice(0,n);return this;}
 maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}
 then(resolve,reject){return Promise.resolve({data:this.rows,error:null,count:this.rows.length}).then(resolve,reject);}
}
function req(path,method='GET',body=''){
 const r=Readable.from(body?[Buffer.from(body)]:[]);r.url=path;r.method=method;r.headers={authorization:'Bearer access','content-type':'application/json'};return r;
}
function userClient(permissions=['shipments.read','outputs.generate','outputs.download']){
 return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})},from:table=>new Query(table==='tenant_memberships'?[{id:'44444444-4444-4444-8444-444444444444'}]:table==='membership_roles'?[{role_id:'55555555-5555-4555-8555-555555555555'}]:table==='role_permissions'?permissions.map(permission_code=>({permission_code})):[])};
}
const APPROVAL='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const VALIDATION='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function adminClient(){
 const rows={
  shipments:[{id:SHIPMENT,tenant_id:TENANT,display_reference:'SHP-001',state:'approved',current_revision:1}],
  shipment_revisions:[{tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64),canonical_data:{bill_of_lading_number:'BL-001',consignee:'Buyer Ltd'}}],
  approvals:[{id:APPROVAL,tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64),validation_run_id:VALIDATION,created_at:'2026-12-09T00:00:00Z'}],
  validation_runs:[{id:VALIDATION,tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64)}],validation_issues:[],conflicts:[]};
 const uploaded=[];
 return {uploaded,from:table=>new Query(rows[table]??[]),storage:{from:()=>({upload:async(key,bytes,opts)=>{uploaded.push({key,bytes:Buffer.from(bytes),opts});return {data:{path:key},error:null};},remove:async()=>({data:[],error:null}),createSignedUrl:async(key,expires)=>({data:{signedUrl:`https://storage.example/${key}?expires=${expires}`},error:null})})},rpc:async(name,args)=>({data:{output_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',output_type:'csv',sha256_hex:args.p_sha256_hex},error:null})};
}

test('CSV generation requires an approved current revision and stores an immutable tenant-scoped object',async()=>{
 const admin=adminClient();let rpcCall;admin.rpc=async(name,args)=>{rpcCall={name,args};return {data:{output_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',output_type:'csv',sha256_hex:args.p_sha256_hex},error:null};};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv`,'POST'),userClientFactory:async()=>userClient(['shipments.read','outputs.generate']),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(admin.uploaded.length,1);assert.ok(admin.uploaded[0].key.startsWith(`${TENANT}/${SHIPMENT}/revision-1/csv-`));assert.match(admin.uploaded[0].bytes.toString(),/SHP-001/);assert.equal(result.body.output.download_ready,true);
 assert.equal(rpcCall.name,'review_record_generated_output_v2');assert.equal(rpcCall.args.p_output_profile_id,null);assert.equal(rpcCall.args.p_target_system,'generic');assert.equal(rpcCall.args.p_message_type,'custom');assert.equal(rpcCall.args.p_profile_key,'default');assert.equal(rpcCall.args.p_schema_sha256_hex,null);
});

test('XML export remains disabled until the platform configures an approved mapping and schema',async()=>{
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/xml`,'POST'),userClientFactory:async()=>userClient(['shipments.read','outputs.generate']),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'ASYCUDA_XML_PROFILE_AND_UGANDA_SCHEMA_REQUIRED');
});

test('output download returns a short-lived signed URL only after download permission',async()=>{
 const admin=adminClient();const user=userClient(['outputs.download']);const original=user.from.bind(user);
 user.from=table=>table==='outputs'?new Query([{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',tenant_id:TENANT,shipment_id:SHIPMENT,output_type:'csv',storage_bucket:'shipment-outputs',storage_object_key:`${TENANT}/${SHIPMENT}/revision-1/csv-${'f'.repeat(64)}.csv`,sha256_hex:'f'.repeat(64)}]):original(table);
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/outputs/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/download`),userClientFactory:async()=>user,adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.download.expires_in_seconds,120);
});

test('all customer-side output profile and schema configuration endpoints are closed',async()=>{
 const paths=[
  [`/api/v1/tenants/${TENANT}/output-profile`,'GET'],
  [`/api/v1/tenants/${TENANT}/output-profile`,'PUT'],
  [`/api/v1/tenants/${TENANT}/output-profile/xsd`,'POST'],
  [`/api/v1/tenants/${TENANT}/output-profile/xsd-bundle`,'POST'],
  [`/api/v1/tenants/${TENANT}/output-profile/preview`,'POST'],
  [`/api/v1/tenants/${TENANT}/output-profile/change-requests`,'GET'],
  [`/api/v1/tenants/${TENANT}/output-profile/change-requests`,'POST'],
  [`/api/v1/tenants/${TENANT}/output-profile/change-requests/99999999-9999-4999-8999-999999999999/decision`,'PATCH'],
 ];
 for(const [path,method] of paths){const result=await handleOutputApi({request:req(path,method),userClientFactory:async()=>userClient(['outputs.manage_profile','outputs.approve_profile_change']),adminClientFactory:async()=>{throw new Error('must not create service client');}});assert.equal(result.statusCode,403,`${method} ${path}`);assert.equal(result.body.error,'PLATFORM_ADMIN_ACCESS_REQUIRED');}
});

test('XML generation rejects unknown message types before selecting a profile',async()=>{
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/xml?message_type=unknown`,'POST'),userClientFactory:async()=>userClient(['shipments.read','outputs.generate']),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_ASYCUDA_MESSAGE_TYPE');
});

test('tenant output register is permission-gated, paginated and resolves shipment references within the same tenant',async()=>{
 const outputRows=[{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',tenant_id:TENANT,shipment_id:SHIPMENT,approval_id:APPROVAL,output_type:'csv',profile_or_template_version:2,generator_version:'v1',storage_bucket:'shipment-outputs',sha256_hex:'f'.repeat(64),created_at:'2026-12-14T10:00:00Z'}];
 const user=userClient(),original=user.from.bind(user);let outputQuery=false,shipmentQuery=false;
 user.from=table=>{if(table==='outputs'){outputQuery=true;return new Query(outputRows);}if(table==='shipments'){shipmentQuery=true;return new Query([{id:SHIPMENT,display_reference:'SHP-001',state:'output_generated'}]);}return original(table);};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/outputs?page=1&page_size=10`),userClientFactory:async()=>user,adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,200);assert.equal(outputQuery,true);assert.equal(shipmentQuery,true);assert.equal(result.body.outputs[0].shipment.display_reference,'SHP-001');assert.equal(result.body.page,1);assert.equal(result.body.has_next,false);
});

test('tenant output register rejects invalid pagination before querying output rows',async()=>{
 const user=userClient();let queried=false;const original=user.from.bind(user);user.from=table=>{if(table==='outputs')queried=true;return original(table);};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/outputs?page=0&page_size=500`),userClientFactory:async()=>user,adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_OUTPUT_LIST_PAGINATION');assert.equal(queried,false);
});

test('tenant output register denies a member without shipment-read permission before touching output data',async()=>{
 const user=userClient(['outputs.download']);let outputQueried=false;const original=user.from.bind(user);user.from=table=>{if(table==='outputs')outputQueried=true;return original(table);};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/outputs`),userClientFactory:async()=>user,adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PERMISSION_DENIED');assert.equal(outputQueried,false);
});

test('CSV export fails closed rather than trusting a truncated validation issue list',async()=>{
 const admin=adminClient(),original=admin.from.bind(admin);admin.from=table=>table==='validation_issues'?new Query(Array.from({length:2001},(_,i)=>({id:`issue-${i}`,severity:'info',resolved_at:null}))):original(table);
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv`,'POST'),userClientFactory:async()=>userClient(['shipments.read','outputs.generate']),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'VALIDATION_ISSUE_SET_EXCEEDS_SAFE_LIMIT');assert.equal(admin.uploaded.length,0);
});

test('CSV export fails closed rather than trusting a truncated conflict list',async()=>{
 const admin=adminClient(),original=admin.from.bind(admin);admin.from=table=>table==='conflicts'?new Query(Array.from({length:501},(_,i)=>({id:`conflict-${i}`,severity:'info',status:'open'}))):original(table);
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv`,'POST'),userClientFactory:async()=>userClient(['shipments.read','outputs.generate']),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'SHIPMENT_CONFLICT_SET_EXCEEDS_SAFE_LIMIT');assert.equal(admin.uploaded.length,0);
});
