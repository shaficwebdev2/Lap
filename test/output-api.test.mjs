import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleOutputApi } from '../src/http/output-api.mjs';
const TENANT='11111111-1111-4111-8111-111111111111';const SHIPMENT='22222222-2222-4222-8222-222222222222';const USER='33333333-3333-4333-8333-333333333333';
class Query{constructor(rows){this.rows=[...rows];}select(){return this;}range(start,end){this.rows=this.rows.slice(start,end+1);return this;}in(k,values){this.rows=this.rows.filter(x=>values.includes(x[k]));return this;}eq(k,v){if(this.rows.every(x=>x&&Object.hasOwn(x,k)))this.rows=this.rows.filter(x=>x[k]===v);return this;}in(k,values){if(this.rows.every(x=>x&&Object.hasOwn(x,k)))this.rows=this.rows.filter(x=>values.includes(x[k]));return this;}order(k,{ascending=true}={}){this.rows.sort((a,b)=>String(a?.[k]??'').localeCompare(String(b?.[k]??''))*(ascending?1:-1));return this;}limit(n){this.rows=this.rows.slice(0,n);return this;}maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}then(resolve,reject){return Promise.resolve({data:this.rows,error:null,count:this.rows.length}).then(resolve,reject);}}
function req(path,method='GET',body=''){const r=Readable.from(body?[Buffer.from(body)]:[]);r.url=path;r.method=method;r.headers={authorization:'Bearer access','content-type':'application/json'};return r;}
function userClient(){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})},from:(table)=>new Query(table==='tenant_memberships'?[{id:'44444444-4444-4444-8444-444444444444'}]:table==='membership_roles'?[{role_id:'55555555-5555-4555-8555-555555555555'}]:table==='role_permissions'?[{permission_code:'shipments.read'},{permission_code:'outputs.generate'},{permission_code:'outputs.download'},{permission_code:'outputs.manage_profile'},{permission_code:'outputs.approve_profile_change'}]:[])};}
const REV='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';const APPROVAL='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';const VALIDATION='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function adminClient(){const rows={
 shipments:[{id:SHIPMENT,tenant_id:TENANT,display_reference:'SHP-001',state:'approved',current_revision:1}],
 shipment_revisions:[{tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64),canonical_data:{bill_of_lading_number:'BL-001',consignee:'Buyer Ltd'}}],
 approvals:[{id:APPROVAL,tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64),validation_run_id:VALIDATION,created_at:'2026-12-09T00:00:00Z'}],
 validation_runs:[{id:VALIDATION,tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64)}],validation_issues:[],conflicts:[]};
 const uploaded=[];return {uploaded,from:(table)=>new Query(rows[table]??[]),storage:{from:()=>({upload:async(key,bytes,opts)=>{uploaded.push({key,bytes:Buffer.from(bytes),opts});return {data:{path:key},error:null};},remove:async()=>({data:[],error:null}),createSignedUrl:async(key,expires)=>({data:{signedUrl:`https://storage.example/${key}?expires=${expires}`},error:null})})},rpc:async(name,args)=>({data:{output_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',output_type:'csv',sha256_hex:args.p_sha256_hex},error:null})};}

test('CSV generation requires approved current revision and stores immutable tenant-scoped object',async()=>{
 const admin=adminClient();let rpcCall;admin.rpc=async(name,args)=>{rpcCall={name,args};return {data:{output_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',output_type:'csv',sha256_hex:args.p_sha256_hex},error:null};};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv`,'POST'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(admin.uploaded.length,1);assert.ok(admin.uploaded[0].key.startsWith(`${TENANT}/${SHIPMENT}/revision-1/csv-`));assert.match(admin.uploaded[0].bytes.toString(),/SHP-001/);assert.equal(result.body.output.download_ready,true);
 assert.equal(rpcCall.name,'review_record_generated_output_v2');assert.equal(rpcCall.args.p_output_profile_id,null);assert.equal(rpcCall.args.p_target_system,'generic');assert.equal(rpcCall.args.p_message_type,'custom');assert.equal(rpcCall.args.p_profile_key,'default');assert.equal(rpcCall.args.p_schema_sha256_hex,null);
});
test('XML export remains disabled until Uganda-specific mapping and schema are configured',async()=>{
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/xml`,'POST'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'ASYCUDA_XML_PROFILE_AND_UGANDA_SCHEMA_REQUIRED');
});
test('output download returns a short-lived signed URL only after download permission',async()=>{
 const admin=adminClient();const user=userClient();user.from=(table)=>new Query(table==='tenant_memberships'?[{id:'44444444-4444-4444-8444-444444444444'}]:table==='membership_roles'?[{role_id:'55555555-5555-4555-8555-555555555555'}]:table==='role_permissions'?[{permission_code:'outputs.download'}]:table==='outputs'?[{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',tenant_id:TENANT,shipment_id:SHIPMENT,output_type:'csv',storage_bucket:'shipment-outputs',storage_object_key:`${TENANT}/${SHIPMENT}/revision-1/csv-${'f'.repeat(64)}.csv`,sha256_hex:'f'.repeat(64)}]:[]);
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/outputs/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/download`),userClientFactory:async()=>user,adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.download.expires_in_seconds,120);
});


test('output profile editor saves immutable drafts but cannot bypass the approval workflow',async()=>{
 let call;const admin=adminClient();admin.rpc=async(name,args)=>{call={name,args};return {data:{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',version:2,is_published:false},error:null};};
 const payload={profile_id:null,name:'Uganda output',csv_columns:[{header:'B/L',field_name:'bill_of_lading_number'}],xml_mapping:{},xsd_storage_object_key:null,publish:false};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile`,'PUT',JSON.stringify(payload)),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_save_output_profile_v3');assert.equal(call.args.p_publish,false);assert.equal(call.args.p_xsd_bundle_manifest_object_key,null);assert.equal(call.args.p_target_system,'generic');assert.equal(call.args.p_message_type,'custom');assert.equal(call.args.p_profile_key,'default');
 const bypass=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile`,'PUT',JSON.stringify({...payload,publish:true})),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(bypass.statusCode,409);assert.equal(bypass.body.error,'OUTPUT_PROFILE_PUBLICATION_REQUIRES_APPROVAL');
});
test('XSD upload rejects a non-schema XML document before storage',async()=>{
 const xsdRequest=req(`/api/v1/tenants/${TENANT}/output-profile/xsd`,'POST','<Root/>');xsdRequest.headers['content-type']='application/xml';const result=await handleOutputApi({request:xsdRequest,userClientFactory:async()=>userClient(),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'XSD_SCHEMA_ROOT_NOT_FOUND');
});
test('output profile listing returns the tenant profiles',async()=>{
 const admin=adminClient();const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile`,'GET'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.deepEqual(result.body.profiles,[]);
});


test('output profile save forwards explicit ASYCUDA message scope to the versioned RPC',async()=>{
 let call;const admin=adminClient();admin.rpc=async(name,args)=>{call={name,args};return {data:{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',version:1,target_system:'asycuda_world',message_type:'awbolds',profile_key:'uganda-main',is_published:false},error:null};};
 const payload={profile_id:null,name:'House bills',target_system:'asycuda_world',message_type:'awbolds',profile_key:'uganda-main',csv_columns:[],xml_mapping:{},xsd_storage_object_key:null,publish:false};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile`,'PUT',JSON.stringify(payload)),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_save_output_profile_v3');assert.equal(call.args.p_target_system,'asycuda_world');assert.equal(call.args.p_message_type,'awbolds');assert.equal(call.args.p_profile_key,'uganda-main');
});

test('XML generation rejects unknown message types before selecting a profile',async()=>{
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/xml?message_type=unknown`,'POST'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_ASYCUDA_MESSAGE_TYPE');
});


test('XSD bundle upload validates local dependencies and stores immutable tenant-scoped files plus a digest manifest',async()=>{
 const root=Buffer.from('<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:include schemaLocation="types/common.xsd"/></xs:schema>');
 const dep=Buffer.from('<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:simpleType name="Code"><xs:restriction base="xs:string"/></xs:simpleType></xs:schema>');
 const stored=[];const admin=adminClient();admin.storage={from:()=>({upload:async(key,bytes,opts)=>{stored.push({key,bytes:Buffer.from(bytes),opts});return {data:{path:key},error:null};},download:async()=>({data:null,error:new Error('not found')})})};
 const payload={root_schema_path:'schemas/main.xsd',files:[{path:'schemas/main.xsd',content_base64:root.toString('base64')},{path:'schemas/types/common.xsd',content_base64:dep.toString('base64')}]};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile/xsd-bundle`,'POST',JSON.stringify(payload)),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin,xsdExecFileImpl:async()=>({stdout:'',stderr:''})});
 assert.equal(result.statusCode,201);assert.equal(result.body.xsd_bundle.file_count,2);assert.equal(result.body.xsd_bundle.dependency_count,1);assert.equal(stored.length,3);
 assert.ok(stored[0].key.startsWith(`${TENANT}/schemas/`));assert.ok(stored.some(x=>x.key.includes('/schemas/bundles/')&&x.key.endsWith('/schemas/types/common.xsd')));
 const manifestUpload=stored.find(x=>x.key.endsWith('/manifest.json'));assert.ok(manifestUpload);const manifest=JSON.parse(manifestUpload.bytes.toString('utf8'));assert.equal(manifest.tenant_id,TENANT);assert.equal(manifest.bundle_sha256_hex,result.body.xsd_bundle.bundle_sha256_hex);
});

test('XSD bundle upload rejects traversal before writing any storage object',async()=>{
 const stored=[];const admin=adminClient();admin.storage={from:()=>({upload:async(...args)=>{stored.push(args);return {error:null};}})};
 const payload={root_schema_path:'../main.xsd',files:[{path:'../main.xsd',content_base64:Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>').toString('base64')}]};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile/xsd-bundle`,'POST',JSON.stringify(payload)),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin,xsdExecFileImpl:async()=>({})});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'XSD_BUNDLE_PATH_TRAVERSAL');assert.equal(stored.length,0);
});


test('XSD bundle upload rejects non-canonical path aliases before writing any object',async()=>{
 const root=Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>');
 const stored=[];const admin=adminClient();admin.storage={from:()=>({upload:async(...args)=>{stored.push(args);return {data:{},error:null};}})};
 const payload={root_schema_path:'./schema.xsd',files:[{path:'./schema.xsd',content_base64:root.toString('base64')}]};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile/xsd-bundle`,'POST',JSON.stringify(payload)),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin,xsdExecFileImpl:async()=>({stdout:'',stderr:''})});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'XSD_BUNDLE_PATH_TRAVERSAL');assert.equal(stored.length,0);
});

test('CSV export selects the tenant-specific destination profile by target system and profile key',async()=>{
 const admin=adminClient();
 const profile={id:'99999999-9999-4999-8999-999999999999',name:'Client ERP CSV',version:3,target_system:'client_erp',message_type:'custom',profile_key:'finance',csv_columns:[{header:'Customer B/L Ref',field_name:'bill_of_lading_number',required:true},{header:'Buyer',field_name:'consignee'}],xml_mapping:{},xsd_storage_object_key:null,xsd_bundle_manifest_object_key:null,is_active:true,is_published:true};
 const originalFrom=admin.from.bind(admin);admin.from=(table)=>table==='tenant_output_profiles'?new Query([profile]):originalFrom(table);
 let rpcCall;admin.rpc=async(name,args)=>{rpcCall={name,args};return {data:{output_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',output_type:'csv',sha256_hex:args.p_sha256_hex},error:null};};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv?target_system=client_erp&profile_key=finance`,'POST'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.match(admin.uploaded[0].bytes.toString(),/^Customer B\/L Ref,Buyer\r\nBL-001,Buyer Ltd/);assert.equal(rpcCall.name,'review_record_generated_output_v2');assert.equal(rpcCall.args.p_output_profile_id,profile.id);assert.equal(rpcCall.args.p_target_system,'client_erp');assert.equal(rpcCall.args.p_profile_key,'finance');assert.equal(rpcCall.args.p_profile_version,3);
});

test('CSV export refuses a non-default company layout when its profile has not been published',async()=>{
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv?target_system=client_erp&profile_key=finance`,'POST'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,404);assert.equal(result.body.error,'CSV_OUTPUT_PROFILE_NOT_FOUND');
});

test('CSV export rejects malformed profile scope before writing output',async()=>{
 const admin=adminClient();
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv?target_system=Bad%20Name`,'POST'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_CSV_PROFILE_SCOPE');assert.equal(admin.uploaded.length,0);
});

test('output profile API rejects mixing CSV and XML mappings in one profile',async()=>{
 const admin=adminClient();
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile`,'PUT',JSON.stringify({name:'Mixed profile',target_system:'client_erp',message_type:'custom',profile_key:'default',csv_columns:[{header:'B/L',field_name:'bill_of_lading_number'}],xml_mapping:{root:{name:'Manifest',children:[]}},publish:false})),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_XML_OUTPUT_PROFILE');
});

test('output profile discovery exposes grouped canonical field paths and profile scope conventions',async()=>{
 const admin=adminClient();const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile`,'GET'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.ok(result.body.field_catalog.some(group=>group.fields.includes('bill_of_lading_number')));assert.equal(result.body.profile_scopes.csv.message_type,'custom');assert.deepEqual(result.body.profile_scopes.xml.message_types,['awmds','awbolds','sad']);
});

test('admin can save a distinct CSV layout for a named company destination',async()=>{
 let call;const admin=adminClient();admin.rpc=async(name,args)=>{call={name,args};return {data:{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',version:1,target_system:'accounting_system',message_type:'custom',profile_key:'monthly_accounts'},error:null};};
 const payload={profile_id:null,name:'Monthly accounts',target_system:'accounting_system',message_type:'custom',profile_key:'monthly_accounts',csv_columns:[{header:'Reference',field_name:'display_reference'},{header:'Invoice total',field_name:'total'}],xml_mapping:{},publish:false};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile`,'PUT',JSON.stringify(payload)),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.args.p_target_system,'accounting_system');assert.equal(call.args.p_message_type,'custom');assert.equal(call.args.p_profile_key,'monthly_accounts');assert.equal(call.args.p_csv_columns.length,2);
});


test('output profile change request submission binds an immutable draft and its active base version',async()=>{
 let call;const admin=adminClient();admin.rpc=async(name,args)=>{call={name,args};return {data:{id:'99999999-9999-4999-8999-999999999999',status:'submitted'},error:null};};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile/change-requests`,'POST',JSON.stringify({draft_profile_id:'ffffffff-ffff-4fff-8fff-ffffffffffff',base_profile_id:null,reason:'Initial company receiving-system configuration'})),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,201);assert.equal(call.name,'review_submit_output_profile_change_request');assert.equal(call.args.p_draft_profile_id,'ffffffff-ffff-4fff-8fff-ffffffffffff');assert.equal(call.args.p_base_profile_id,null);
});

test('output profile change decision requires approval permission and delegates atomic publication to database',async()=>{
 let call;const admin=adminClient();admin.rpc=async(name,args)=>{call={name,args};return {data:{id:'99999999-9999-4999-8999-999999999999',status:'published',published_version:4},error:null};};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile/change-requests/99999999-9999-4999-8999-999999999999/decision`,'PATCH',JSON.stringify({decision:'approve',review_reason:'Compared generated CSV against customer template'})),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(call.name,'review_decide_output_profile_change_request');assert.equal(call.args.p_decision,'approve');assert.equal(call.args.p_actor_user_id,USER);
});

test('output profile change requests reject short reasons before database mutation',async()=>{
 let calls=0;const admin=adminClient();admin.rpc=async()=>{calls++;return {data:{},error:null};};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile/change-requests`,'POST',JSON.stringify({draft_profile_id:'ffffffff-ffff-4fff-8fff-ffffffffffff',reason:'bad'})),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_OUTPUT_PROFILE_CHANGE_REQUEST');assert.equal(calls,0);
});

test('output profile change request history is visible only to a manager or authorized approver',async()=>{
 const admin=adminClient();const original=admin.from.bind(admin);admin.from=(table)=>table==='tenant_output_profile_change_requests'?new Query([{id:'99999999-9999-4999-8999-999999999999',tenant_id:TENANT,status:'submitted'}]):original(table);
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile/change-requests`),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.change_requests.length,1);
});

test('output profile preview generates a non-persisted CSV sample and records the exact draft test',async()=>{
 const admin=adminClient();const original=admin.from.bind(admin);admin.from=(table)=>table==='tenant_output_profiles'?new Query([{id:'ffffffff-ffff-4fff-8fff-ffffffffffff',tenant_id:TENANT,version:2,target_system:'client_erp',message_type:'custom',profile_key:'finance',csv_columns:[{header:'B/L',field_name:'bill_of_lading_number',required:true}],xml_mapping:{},is_active:false,is_published:false}]):original(table);
 let call;admin.rpc=async(name,args)=>{call={name,args};return {data:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',passed:true},error:null};};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/output-profile/preview`,'POST',JSON.stringify({profile_id:'ffffffff-ffff-4fff-8fff-ffffffffffff',shipment_id:SHIPMENT})),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.output_type,'csv');assert.match(result.body.preview,/BL-001/);assert.equal(call.name,'review_record_output_profile_preview');assert.equal(call.args.p_passed,true);assert.equal(call.args.p_output_type,'csv');
});


test('tenant output register is permission-gated, paginated and resolves shipment references within the same tenant',async()=>{
 const outputRows=[{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',tenant_id:TENANT,shipment_id:SHIPMENT,approval_id:APPROVAL,output_type:'csv',profile_or_template_version:2,generator_version:'v1',storage_bucket:'shipment-outputs',sha256_hex:'f'.repeat(64),created_at:'2026-12-14T10:00:00Z'}];
 const user=userClient(),original=user.from.bind(user);let outputQuery=false,shipmentQuery=false;
 user.from=(table)=>{if(table==='outputs'){outputQuery=true;return new Query(outputRows);}if(table==='shipments'){shipmentQuery=true;return new Query([{id:SHIPMENT,display_reference:'SHP-001',state:'output_generated'}]);}return original(table);};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/outputs?page=1&page_size=10`),userClientFactory:async()=>user,adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,200);assert.equal(outputQuery,true);assert.equal(shipmentQuery,true);assert.equal(result.body.outputs[0].shipment.display_reference,'SHP-001');assert.equal(result.body.page,1);assert.equal(result.body.has_next,false);
});

test('tenant output register rejects invalid pagination before querying output rows',async()=>{
 const user=userClient();let queried=false;const original=user.from.bind(user);user.from=(table)=>{if(table==='outputs')queried=true;return original(table);};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/outputs?page=0&page_size=500`),userClientFactory:async()=>user,adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'INVALID_OUTPUT_LIST_PAGINATION');assert.equal(queried,false);
});

test('tenant output register denies a member without shipment-read permission before touching output data',async()=>{
 const user=userClient();user.from=(table)=>new Query(table==='tenant_memberships'?[{id:'44444444-4444-4444-8444-444444444444'}]:table==='membership_roles'?[{role_id:'55555555-5555-4555-8555-555555555555'}]:table==='role_permissions'?[{permission_code:'outputs.download'}]:[]);
 let outputQueried=false;const original=user.from.bind(user);user.from=(table)=>{if(table==='outputs')outputQueried=true;return original(table);};
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/outputs`),userClientFactory:async()=>user,adminClientFactory:async()=>adminClient()});
 assert.equal(result.statusCode,403);assert.equal(result.body.error,'PERMISSION_DENIED');assert.equal(outputQueried,false);
});

test('CSV export fails closed rather than trusting a truncated validation issue list',async()=>{
 const admin=adminClient();const originalFrom=admin.from.bind(admin);
 admin.from=(table)=>table==='validation_issues'?new Query(Array.from({length:2001},(_,i)=>({id:`issue-${i}`,severity:'info',resolved_at:null}))):originalFrom(table);
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv`,'POST'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'VALIDATION_ISSUE_SET_EXCEEDS_SAFE_LIMIT');assert.equal(admin.uploaded.length,0);
});

test('CSV export fails closed rather than trusting a truncated conflict list',async()=>{
 const admin=adminClient();const originalFrom=admin.from.bind(admin);
 admin.from=(table)=>table==='conflicts'?new Query(Array.from({length:501},(_,i)=>({id:`conflict-${i}`,severity:'info',status:'open'}))):originalFrom(table);
 const result=await handleOutputApi({request:req(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/outputs/csv`,'POST'),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'SHIPMENT_CONFLICT_SET_EXCEEDS_SAFE_LIMIT');assert.equal(admin.uploaded.length,0);
});
