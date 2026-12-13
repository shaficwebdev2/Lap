import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {previewOutputProfile} from '../src/services/output-profile-preview.mjs';
const T='11111111-1111-4111-8111-111111111111',U='33333333-3333-4333-8333-333333333333',S='22222222-2222-4222-8222-222222222222',P='ffffffff-ffff-4fff-8fff-ffffffffffff';
class Query{constructor(rows){this.rows=rows;}select(){return this;}eq(k,v){this.rows=this.rows.filter(x=>x[k]===v);return this;}order(k,{ascending=true}={}){this.rows.sort((a,b)=>(a[k]??0)-(b[k]??0));if(!ascending)this.rows.reverse();return this;}limit(n){this.rows=this.rows.slice(0,n);return this;}maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}then(resolve,reject){return Promise.resolve({data:this.rows,error:null}).then(resolve,reject);}}
function setup(profile,revision={revision_number:2,canonical_data:{bill_of_lading_number:'BL-100',consignee:'Buyer Ltd'}}){const rows={tenant_output_profiles:[profile],shipments:[{id:S,tenant_id:T,display_reference:'SHP-100',current_revision:2}],shipment_revisions:[{tenant_id:T,shipment_id:S,...revision}]};const calls=[];return {calls,from:table=>new Query(rows[table]??[]),rpc:async(name,args)=>{calls.push({name,args});return {data:{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',passed:args.p_passed},error:null};}};}

test('CSV profile preview records an exact draft hash without creating a shipment output',async()=>{
 const profile={id:P,tenant_id:T,version:3,target_system:'accounting',message_type:'custom',profile_key:'finance',csv_columns:[{header:'B/L Reference',field_name:'bill_of_lading_number',required:true},{header:'Consignee',field_name:'consignee',required:true}],xml_mapping:{},xsd_storage_object_key:null,xsd_bundle_manifest_object_key:null,is_active:false,is_published:false};
 const admin=setup(profile);const result=await previewOutputProfile(admin,{tenantId:T,actorUserId:U,profileId:P,shipmentId:S});
 assert.equal(result.output_type,'csv');assert.equal(result.preview,'B/L Reference,Consignee\r\nBL-100,Buyer Ltd\r\n');assert.equal(result.schema_validated,false);assert.equal(result.preview_run.passed,true);assert.equal(admin.calls[0].name,'review_record_output_profile_preview');assert.equal(admin.calls[0].args.p_passed,true);assert.match(result.output_sha256_hex,/^[a-f0-9]{64}$/);
});

test('failed CSV preview is recorded as failed and cannot be mistaken for a passed test',async()=>{
 const profile={id:P,tenant_id:T,version:3,target_system:'accounting',message_type:'custom',profile_key:'finance',csv_columns:[{header:'Required Consignee',field_name:'missing_field',required:true}],xml_mapping:{},is_active:false,is_published:false};
 const admin=setup(profile);
 await assert.rejects(()=>previewOutputProfile(admin,{tenantId:T,actorUserId:U,profileId:P,shipmentId:S}),/CSV_REQUIRED_FIELD_MISSING/);
 assert.equal(admin.calls.length,1);assert.equal(admin.calls[0].args.p_passed,false);assert.match(admin.calls[0].args.p_error_code,/CSV_REQUIRED_FIELD_MISSING/);
});

test('XML profile preview validates the exact XML against its stored XSD before recording success',async()=>{
 const xsd=Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="Manifest" type="xs:string"/></xs:schema>');const digest=createHash('sha256').update(xsd).digest('hex');
 const profile={id:P,tenant_id:T,version:3,target_system:'asycuda_world',message_type:'awmds',profile_key:'uganda-main',csv_columns:[],xml_mapping:{root:{name:'Manifest',children:[{name:'Bill',field:'bill_of_lading_number',required:true}]}},xsd_storage_object_key:`${T}/schemas/${digest}.xsd`,xsd_bundle_manifest_object_key:null,is_active:false,is_published:false};
 const admin=setup(profile);admin.storage={from:()=>({download:async()=>({data:new Blob([xsd]),error:null})})};let validation;
 const result=await previewOutputProfile(admin,{tenantId:T,actorUserId:U,profileId:P,shipmentId:S,validateXmlAgainstXsdImpl:async args=>{validation=args;return {valid:true};}});
 assert.equal(result.output_type,'xml');assert.equal(result.schema_validated,true);assert.match(result.preview,/<Manifest>/);assert.equal(validation.xsd.toString(),xsd.toString());assert.equal(admin.calls[0].args.p_schema_validated,true);
});

test('preview refuses to test a stale shipment revision',async()=>{
 const profile={id:P,tenant_id:T,version:3,target_system:'accounting',message_type:'custom',profile_key:'finance',csv_columns:[{header:'B/L',field_name:'bill_of_lading_number'}],xml_mapping:{},is_active:false,is_published:false};
 const admin=setup(profile,{revision_number:1,canonical_data:{bill_of_lading_number:'BL-100'}});
 await assert.rejects(()=>previewOutputProfile(admin,{tenantId:T,actorUserId:U,profileId:P,shipmentId:S}),/CURRENT_SHIPMENT_REVISION_MISSING/);assert.equal(admin.calls.length,0);
});
