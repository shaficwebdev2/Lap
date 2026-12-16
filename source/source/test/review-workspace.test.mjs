import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { handleReviewApi } from '../src/http/review-api.mjs';
import { getReviewQueue, getShipmentReview } from '../src/services/review-workspace.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const SHIPMENT='22222222-2222-4222-8222-222222222222';
const USER='33333333-3333-4333-8333-333333333333';

class Query {
  constructor(rows){this.rows=[...rows];this.count=null;}
  select(_columns,_options){return this;} eq(key,value){if(this.rows.every(x=>x&&Object.hasOwn(x,key)))this.rows=this.rows.filter(x=>x[key]===value);return this;} in(key,values){if(this.rows.every(x=>x&&Object.hasOwn(x,key)))this.rows=this.rows.filter(x=>values.includes(x[key]));return this;} ilike(key,pattern){if(this.rows.every(x=>x&&Object.hasOwn(x,key))){const needle=pattern.replace(/^%|%$/g,'').replace(/\\([%_\\])/g,'$1').toLowerCase();this.rows=this.rows.filter(x=>String(x[key]??'').toLowerCase().includes(needle));}return this;} order(key,{ascending=true}={}){this.rows.sort((a,b)=>String(a?.[key]??'').localeCompare(String(b?.[key]??''))*(ascending?1:-1));return this;} limit(n){this.rows=this.rows.slice(0,n);return this;} range(start,end){this.count=this.rows.length;this.rows=this.rows.slice(start,end+1);return this;}
  maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}
  then(resolve,reject){return Promise.resolve({data:this.rows,count:this.count,error:null}).then(resolve,reject);}
}
function userClient({permission=true,auth=true}={}){
  const rows={
    tenant_memberships:[{id:'44444444-4444-4444-8444-444444444444',tenant_id:TENANT,user_id:USER,status:'active',tenants:{id:TENANT,name:'Test Clearing Co',slug:'test-clearing',status:'active'}}],
    membership_roles:[{role_id:'55555555-5555-4555-8555-555555555555'}],
    role_permissions:permission?[{permission_code:'shipments.read'}]:[],
    shipments:[{id:SHIPMENT,tenant_id:TENANT,display_reference:'TEST-001',state:'needs_review',current_revision:1,updated_at:'2026-12-08T10:00:00Z'}],
  };
  return {auth:{getUser:async()=>auth?({data:{user:{id:USER}},error:null}):({data:{user:null},error:{message:'invalid'}})},from:(table)=>new Query(rows[table]??[])};
}
function request(path,{method='GET',token='valid-token',body}={}){
  const bytes=body===undefined?Buffer.alloc(0):Buffer.from(JSON.stringify(body));
  const stream=Readable.from(bytes.length?[bytes]:[]);
  stream.url=path;stream.method=method;stream.headers={authorization:token?`Bearer ${token}`:'',...(bytes.length?{'content-type':'application/json','content-length':String(bytes.length)}:{})};
  return stream;
}

test('review API rejects requests without a bearer token',async()=>{
  const result=await handleReviewApi({request:request('/api/v1/me/tenants',{token:null})});
  assert.equal(result.statusCode,401);assert.equal(result.body.error,'AUTHENTICATION_REQUIRED');
});

test('review API returns only active tenant memberships for the authenticated user',async()=>{
  const result=await handleReviewApi({request:request('/api/v1/me/tenants'),userClientFactory:async()=>userClient()});
  assert.equal(result.statusCode,200);assert.equal(result.body.tenants[0].id,TENANT);assert.equal(result.body.tenants[0].name,'Test Clearing Co');
});


test('review permissions endpoint returns only the authenticated tenant member permissions',async()=>{
  const result=await handleReviewApi({request:request(`/api/v1/tenants/${TENANT}/review/permissions`),userClientFactory:async()=>userClient()});
  assert.equal(result.statusCode,200);assert.deepEqual(result.body.permissions,['shipments.read']);
});

test('review queue requires shipment read permission and returns deterministic paginated tenant-scoped results',async()=>{
  const result=await handleReviewApi({request:request(`/api/v1/tenants/${TENANT}/review/queue?page=1&page_size=25`),userClientFactory:async()=>userClient()});
  assert.equal(result.statusCode,200);assert.equal(result.body.shipments[0].id,SHIPMENT);
  assert.equal(result.body.total_count,1);assert.equal(result.body.total_pages,1);assert.equal(result.body.has_previous,false);assert.equal(result.body.has_next,false);
  const denied=await handleReviewApi({request:request(`/api/v1/tenants/${TENANT}/review/queue`),userClientFactory:async()=>userClient({permission:false})});
  assert.equal(denied.statusCode,403);assert.equal(denied.body.error,'PERMISSION_DENIED');
});

test('review queue rejects invalid page, page size and state filters before querying shipments',async()=>{
  for (const query of ['?page=0','?page=abc','?page_size=51','?state=unknown']) {
    const result=await handleReviewApi({request:request(`/api/v1/tenants/${TENANT}/review/queue${query}`),userClientFactory:async()=>userClient()});
    assert.equal(result.statusCode,400,query);
  }
});

test('shipment register includes approved and output-generated lifecycle states',async()=>{
  const rows=[
    {id:SHIPMENT,tenant_id:TENANT,display_reference:'BL-APPROVED',state:'approved',updated_at:'2026-12-08T12:00:00Z'},
    {id:'88888888-8888-4888-8888-888888888888',tenant_id:TENANT,display_reference:'BL-OUTPUT',state:'output_generated',updated_at:'2026-12-08T11:00:00Z'},
  ];
  const result=await getReviewQueue({from:()=>new Query(rows)},{tenantId:TENANT,page:1,pageSize:50});
  assert.equal(result.total_count,2);
  assert.deepEqual(result.shipments.map(x=>x.state).sort(),['approved','output_generated']);
  const approved=await getReviewQueue({from:()=>new Query(rows)},{tenantId:TENANT,page:1,pageSize:50,state:'approved'});
  assert.equal(approved.total_count,1);
  assert.equal(approved.shipments[0].display_reference,'BL-APPROVED');
});

test('review queue pages through records beyond the first 50 and applies literal reference search',async()=>{
  const rows=Array.from({length:73},(_,i)=>({id:`${String(i+1).padStart(8,'0')}-2222-4222-8222-222222222222`,tenant_id:TENANT,display_reference:i===72?'BL%_SPECIAL':`BL-${String(i+1).padStart(3,'0')}`,state:'needs_review',updated_at:new Date(Date.UTC(2026,0,1,0,i)).toISOString()}));
  const client={from:()=>new Query(rows)};
  const first=await getReviewQueue(client,{tenantId:TENANT,page:1,pageSize:50});
  const second=await getReviewQueue(client,{tenantId:TENANT,page:2,pageSize:50});
  assert.equal(first.shipments.length,50);assert.equal(first.total_count,73);assert.equal(first.total_pages,2);assert.equal(first.has_next,true);
  assert.equal(second.shipments.length,23);assert.equal(second.has_previous,true);assert.equal(second.has_next,false);
  const searched=await getReviewQueue(client,{tenantId:TENANT,page:1,pageSize:50,search:'%_SPECIAL'});
  assert.equal(searched.total_count,1);assert.equal(searched.shipments[0].display_reference,'BL%_SPECIAL');
});

test('review field decision uses authenticated actor and calls the atomic database RPC',async()=>{
  let called=null;
  const result=await handleReviewApi({
    request:request(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/review/field-decisions`,{method:'POST',body:{expected_revision:3,field_name:'consignee',value:'Verified consignee',decision_type:'manually_corrected',reason:'Checked against signed B/L'}}),
    userClientFactory:async()=>userClient(),adminClientFactory:async()=>({rpc:async(name,args)=>{called={name,args};return {data:{revision_number:4},error:null};}}),
  });
  assert.equal(result.statusCode,200);assert.equal(called.name,'review_record_field_decision');assert.equal(called.args.p_actor_user_id,USER);assert.equal(called.args.p_expected_revision,3);
});

test('review API rejects malformed field decisions before privileged RPC execution',async()=>{
  let called=false;
  const result=await handleReviewApi({
    request:request(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/review/field-decisions`,{method:'POST',body:{field_name:'',reason:'no revision'}}),
    userClientFactory:async()=>userClient(),adminClientFactory:async()=>({rpc:async()=>{called=true;return {data:true,error:null};}}),
  });
  assert.equal(result.statusCode,400);assert.equal(called,false);
});

test('review workspace UI keeps access and refresh tokens in memory only',async()=>{
  const js=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
  assert.doesNotMatch(js,/localStorage|sessionStorage/);
  assert.match(js,/grant_type=refresh_token/);
  assert.match(js,/review\/approve/);
  assert.match(js,/queue-pagination/);
  assert.match(js,/queue-filter-apply/);
  assert.match(js,/review\/validate/);
  assert.match(js,/validation-profile/);
  assert.doesNotMatch(js,/accept-invites|invite-password-form|members\/invite/);
  assert.match(js,/members`/);
  assert.match(js,/Create user account/);
  const html=await readFile(new URL('../public/review.html',import.meta.url),'utf8');
  assert.match(html,/platform-admin-panel/);
  assert.match(html,/manage-staff/);
  assert.match(html,/manage-output/);
  assert.doesNotMatch(html,/manage-integrations/);
  assert.match(html,/<h2>Shipment register<\/h2>/);
  assert.match(html,/<option value="approved">Approved<\/option>/);
  assert.match(html,/<option value="output_generated">Output generated<\/option>/);
  assert.match(html,/All shipment statuses/);
  assert.match(js,/Created \$\{escapeHtml\(new Date\(s\.created_at\)/);
  assert.match(js,/review\/conflicts/);
  assert.match(js,/decision_type:'later_supplied'/);
  assert.match(js,/not_applicable/);
  assert.match(js,/tenantPermissions\.has/);
  assert.doesNotMatch(js,/SUPABASE_SERVICE_ROLE_KEY|service_role/);
});

test('review conflict resolution passes only the selected candidate and expected revision to the database guard',async()=>{
  let call;
  const result=await handleReviewApi({
    request:request(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/review/conflicts/66666666-6666-4666-8666-666666666666/resolve`,{method:'POST',body:{expected_revision:2,selected_value:'1,250 kg',reason:'Verified against signed packing list'}}),
    userClientFactory:async()=>userClient(),adminClientFactory:async()=>({rpc:async(name,args)=>{call={name,args};return {data:{revision_number:3},error:null};}}),
  });
  assert.equal(result.statusCode,200);assert.equal(call.name,'review_resolve_conflict');assert.equal(call.args.p_selected_value,'1,250 kg');assert.equal(call.args.p_actor_user_id,USER);
});

test('review blocker override requires a reason and calls the permission-checked RPC',async()=>{
  let call;
  const result=await handleReviewApi({
    request:request(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/review/validation-issues/77777777-7777-4777-8777-777777777777/override`,{method:'POST',body:{reason:'Supervisor verified the source original and accepted the documented exception'}}),
    userClientFactory:async()=>userClient(),adminClientFactory:async()=>({rpc:async(name,args)=>{call={name,args};return {data:true,error:null};}}),
  });
  assert.equal(result.statusCode,200);assert.equal(call.name,'review_override_validation_blocker');assert.equal(call.args.p_actor_user_id,USER);
});

test('approval endpoint delegates final readiness and blocker checks to the atomic database function',async()=>{
  let call;
  const result=await handleReviewApi({
    request:request(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/review/approve`,{method:'POST',body:{}}),
    userClientFactory:async()=>userClient(),adminClientFactory:async()=>({rpc:async(name,args)=>{call={name,args};return {data:{approval_id:'88888888-8888-4888-8888-888888888888'},error:null};}}),
  });
  assert.equal(result.statusCode,200);assert.equal(call.name,'review_approve_shipment');assert.equal(call.args.p_shipment_id,SHIPMENT);
});

test('review API enforces a strict JSON request size limit',async()=>{
  const bytes=Buffer.from(JSON.stringify({reason:'x'.repeat(20_000)}));
  const stream=Readable.from([bytes]);stream.url=`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/review/request-information`;stream.method='POST';stream.headers={authorization:'Bearer valid-token','content-type':'application/json','content-length':String(bytes.length)};
  const result=await handleReviewApi({request:stream,userClientFactory:async()=>userClient()});
  assert.equal(result.statusCode,413);assert.equal(result.body.error,'REQUEST_BODY_TOO_LARGE');
});


test('shipment review assembles original document, signed preview, extracted field evidence and current-revision validation only',async()=>{
  const rows={
    shipments:[{id:SHIPMENT,tenant_id:TENANT,display_reference:'TEST-001',state:'needs_review',current_revision:1,created_at:'2026-12-08T00:00:00Z',updated_at:'2026-12-08T01:00:00Z'}],
    shipment_revisions:[{revision_number:1,revision_hash:'a'.repeat(64),canonical_data:{consignee:'ABC LTD'},created_at:'2026-12-08T00:00:00Z'}],
    shipment_documents:[{document_id:'99999999-9999-4999-8999-999999999999',relationship:'primary',linked_at:'2026-12-08T00:00:00Z'}],
    documents:[{id:'99999999-9999-4999-8999-999999999999',document_type:'bill_of_lading',current_version:1,created_at:'2026-12-08T00:00:00Z'}],
    document_versions:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',document_id:'99999999-9999-4999-8999-999999999999',version_number:1,storage_bucket:'shipment-documents',storage_object_key:`${TENANT}/99999999-9999-4999-8999-999999999999/v1/${'b'.repeat(64)}.pdf`,sha256_hex:'b'.repeat(64),byte_size:123,detected_media_type:'application/pdf',created_at:'2026-12-08T00:00:00Z'}],
    document_processing_runs:[{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',document_id:'99999999-9999-4999-8999-999999999999',document_version_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',run_number:1,status:'needs_review',classification:'bill_of_lading',classification_confidence:null,classification_calibrated:false,ocr_engine:null,ocr_engine_version:null,extraction_engine:'rules',extraction_engine_version:'1',schema_version:'bol-v1',created_at:'2026-12-08T00:00:00Z',completed_at:'2026-12-08T00:01:00Z',error_code:null}],
    extracted_fields:[{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',processing_run_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',field_name:'consignee',candidate_index:0,value_json:'ABC LTD',field_state:'present',ocr_confidence:null,extraction_confidence:null,confidence_status:'uncalibrated',calibration_version:null,reason_codes:[],validation_status:'unvalidated',conflict_status:'none',risk_level:'high',review_required:true,created_at:'2026-12-08T00:01:00Z'}],
    field_evidence:[{id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',extracted_field_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',page_number:1,source_text:'CONSIGNEE: ABC LTD',bounding_box:null,table_reference:null,evidence_kind:'text_snippet',created_at:'2026-12-08T00:01:00Z'}],
    conflicts:[],validation_runs:[{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',revision_number:1,ruleset_version:1,status:'pending',created_at:'2026-12-08T00:02:00Z'}],
    shipment_field_decisions:[],validation_issues:[],audit_events:[],
    tenant_memberships:[{id:'44444444-4444-4444-8444-444444444444'}],
    membership_roles:[{role_id:'55555555-5555-4555-8555-555555555555'}],
    role_permissions:[{permission_code:'documents.download'},{permission_code:'shipments.read'}],
  };
  const client={from:(table)=>new Query(rows[table]??[])};
  const admin={storage:{from:(bucket)=>({createSignedUrl:async(key,seconds)=>({data:{signedUrl:`https://storage.example/${bucket}/${key}?ttl=${seconds}`},error:null})})}};
  const result=await getShipmentReview(client,admin,{tenantId:TENANT,shipmentId:SHIPMENT,userId:USER});
  assert.equal(result.documents[0].version.signed_url,`https://storage.example/shipment-documents/${TENANT}/99999999-9999-4999-8999-999999999999/v1/${'b'.repeat(64)}.pdf?ttl=120`);
  assert.equal(result.documents[0].processing_run.status,'needs_review');
  assert.equal(result.extracted_fields.length,1);
  assert.equal(result.extracted_fields[0].field_name,'consignee');
  assert.equal(result.extracted_fields[0].evidence[0].page_number,1);
  assert.equal(result.shipment.current_revision_data.canonical_data.consignee,'ABC LTD');
  assert.equal(result.validation_runs[0].status,'pending');
});



test('review workspace does not fall back to stale fields when the newest processing run failed',async()=>{
  const docId='99999999-9999-4999-8999-999999999999';
  const versionId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const olderRun='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const newestRun='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const rows={
    shipments:[{id:SHIPMENT,tenant_id:TENANT,display_reference:'TEST-001',state:'needs_review',current_revision:1,created_at:'2026-12-08T00:00:00Z',updated_at:'2026-12-08T01:00:00Z'}],
    shipment_revisions:[{revision_number:1,revision_hash:'a'.repeat(64),canonical_data:{},created_at:'2026-12-08T00:00:00Z'}],
    shipment_documents:[{document_id:docId,relationship:'primary',linked_at:'2026-12-08T00:00:00Z'}],
    documents:[{id:docId,document_type:'bill_of_lading',current_version:1,created_at:'2026-12-08T00:00:00Z'}],
    document_versions:[{id:versionId,document_id:docId,version_number:1,storage_bucket:'shipment-documents',storage_object_key:`${TENANT}/${docId}/v1/${'b'.repeat(64)}.pdf`,sha256_hex:'b'.repeat(64),byte_size:123,detected_media_type:'application/pdf',created_at:'2026-12-08T00:00:00Z'}],
    document_processing_runs:[
      {id:newestRun,document_id:docId,document_version_id:versionId,run_number:2,status:'failed',classification:'bill_of_lading',created_at:'2026-12-08T00:02:00Z'},
      {id:olderRun,document_id:docId,document_version_id:versionId,run_number:1,status:'needs_review',classification:'bill_of_lading',created_at:'2026-12-08T00:01:00Z'},
    ],
    extracted_fields:[{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',processing_run_id:olderRun,field_name:'consignee',candidate_index:0,value_json:'STALE LTD',field_state:'present',review_required:true}],
    field_evidence:[],conflicts:[],validation_runs:[],shipment_field_decisions:[],validation_issues:[],audit_events:[],
    tenant_memberships:[{id:'44444444-4444-4444-8444-444444444444'}],membership_roles:[{role_id:'55555555-5555-4555-8555-555555555555'}],role_permissions:[{permission_code:'documents.download'},{permission_code:'shipments.read'}],
  };
  const client={from:table=>new Query(rows[table]??[])};
  const admin={storage:{from:bucket=>({createSignedUrl:async(key,seconds)=>({data:{signedUrl:`https://storage.example/${bucket}/${key}?ttl=${seconds}`},error:null})})}};
  const result=await getShipmentReview(client,admin,{tenantId:TENANT,shipmentId:SHIPMENT,userId:USER});
  assert.equal(result.documents[0].processing_run.status,'failed');
  assert.equal(result.extracted_fields.length,0);
});

test('review workspace refuses to sign a document object whose tenant/document/version/hash path does not match metadata',async()=>{
  const rows={
    shipments:[{id:SHIPMENT,tenant_id:TENANT,display_reference:'TEST-001',state:'needs_review',current_revision:1,created_at:'2026-12-08T00:00:00Z',updated_at:'2026-12-08T01:00:00Z'}],
    shipment_revisions:[{revision_number:1,revision_hash:'a'.repeat(64),canonical_data:{},created_at:'2026-12-08T00:00:00Z'}],
    shipment_documents:[{document_id:'99999999-9999-4999-8999-999999999999',relationship:'primary'}],
    documents:[{id:'99999999-9999-4999-8999-999999999999',document_type:'bill_of_lading',current_version:1}],
    document_versions:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',document_id:'99999999-9999-4999-8999-999999999999',version_number:1,storage_bucket:'shipment-documents',storage_object_key:'other-tenant/private.pdf',sha256_hex:'b'.repeat(64),byte_size:123,detected_media_type:'application/pdf'}],
    document_processing_runs:[],extracted_fields:[],field_evidence:[],conflicts:[],validation_runs:[],shipment_field_decisions:[],validation_issues:[],audit_events:[],
    tenant_memberships:[{id:'44444444-4444-4444-8444-444444444444'}],membership_roles:[{role_id:'55555555-5555-4555-8555-555555555555'}],role_permissions:[{permission_code:'documents.download'}],
  };
  const client={from:(table)=>new Query(rows[table]??[])};
  const admin={storage:{from:()=>({createSignedUrl:async()=>{throw new Error('MUST_NOT_SIGN');}})}};
  await assert.rejects(()=>getShipmentReview(client,admin,{tenantId:TENANT,shipmentId:SHIPMENT,userId:USER}),/STORAGE_OBJECT_TENANT_SCOPE_INVALID/);
});

test('validation endpoint checks permission, loads published profile and persists current revision result atomically',async()=>{
  const rows={
    tenant_memberships:[{id:'44444444-4444-4444-8444-444444444444'}],membership_roles:[{role_id:'55555555-5555-4555-8555-555555555555'}],role_permissions:[{permission_code:'validation.run'}],
  };
  const adminRows={
    shipments:[{id:SHIPMENT,tenant_id:TENANT,state:'needs_review',current_revision:2}],
    tenant_validation_profiles:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'V1 rules',version:3,rules:[{field_name:'bill_of_lading_number',rule_code:'required',severity:'blocker'}],is_active:true,is_published:true}],
    shipment_revisions:[{revision_number:2,revision_hash:'a'.repeat(64),canonical_data:{bill_of_lading_number:'BL123'}}],
    shipment_documents:[{document_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}],conflicts:[],
  };
  let rpcCall;
  const result=await handleReviewApi({
    request:request(`/api/v1/tenants/${TENANT}/shipments/${SHIPMENT}/review/validate`,{method:'POST',body:{}}),
    userClientFactory:async()=>{const client=userClient();client.from=(table)=>new Query(table==='role_permissions'?[{permission_code:'validation.run'}]:table==='tenant_memberships'?[{id:'44444444-4444-4444-8444-444444444444'}]:table==='membership_roles'?[{role_id:'55555555-5555-4555-8555-555555555555'}]:[]);return client;},
    adminClientFactory:async()=>({from:(table)=>new Query(adminRows[table]??[]),rpc:async(name,args)=>{rpcCall={name,args};return {data:{status:'passed',validation_run_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'},error:null};}}),
  });
  assert.equal(result.statusCode,200);assert.equal(rpcCall.name,'review_persist_validation_run');assert.equal(rpcCall.args.p_expected_revision,2);assert.equal(rpcCall.args.p_expected_revision_hash,'a'.repeat(64));assert.equal(rpcCall.args.p_issues.length,0);
});

test('validation profile endpoint requires tenant profile management permission',async()=>{
  const result=await handleReviewApi({request:request(`/api/v1/tenants/${TENANT}/validation-profile`),userClientFactory:async()=>userClient({permission:false})});
  assert.equal(result.statusCode,403);assert.equal(result.body.error,'PERMISSION_DENIED');
});

test('validation profile save is delegated to the privileged permission-checked RPC',async()=>{
  let call;
  const client=userClient();
  client.from=(table)=>new Query(table==='role_permissions'?[{permission_code:'validation.manage_profile'}]:table==='tenant_memberships'?[{id:'44444444-4444-4444-8444-444444444444'}]:table==='membership_roles'?[{role_id:'55555555-5555-4555-8555-555555555555'}]:[]);
  const result=await handleReviewApi({
    request:request(`/api/v1/tenants/${TENANT}/validation-profile`,{method:'PUT',body:{name:'Uganda customer rules',rules:[{field_name:'bill_of_lading_number',rule_code:'required',severity:'blocker'}],publish:true}}),
    userClientFactory:async()=>client,
    adminClientFactory:async()=>({rpc:async(name,args)=>{call={name,args};return {data:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',version:1,is_published:true},error:null};}}),
  });
  assert.equal(result.statusCode,200);assert.equal(call.name,'review_save_validation_profile');assert.equal(call.args.p_actor_user_id,USER);assert.equal(call.args.p_publish,true);
});
