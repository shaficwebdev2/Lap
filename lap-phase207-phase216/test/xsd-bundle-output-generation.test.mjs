import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { generateXmlOutput } from '../src/services/output-generation.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const SHIPMENT='22222222-2222-4222-8222-222222222222';
const USER='33333333-3333-4333-8333-333333333333';
const APPROVAL='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const VALIDATION='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const PROFILE='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const sha=(value)=>createHash('sha256').update(value).digest('hex');

class Query {
 constructor(rows){this.rows=[...rows];}
 select(){return this;}
 eq(key,value){if(this.rows.every(row=>Object.hasOwn(row,key)))this.rows=this.rows.filter(row=>row[key]===value);return this;}
 in(key,values){if(this.rows.every(row=>Object.hasOwn(row,key)))this.rows=this.rows.filter(row=>values.includes(row[key]));return this;}
 order(key,{ascending=true}={}){this.rows.sort((a,b)=>String(a[key]??'').localeCompare(String(b[key]??''))*(ascending?1:-1));return this;}
 limit(count){this.rows=this.rows.slice(0,count);return this;}
 maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}
 then(resolve,reject){return Promise.resolve({data:this.rows,error:null}).then(resolve,reject);}
}
function userClient(){return {from(table){return new Query(table==='tenant_memberships'?[{id:'44444444-4444-4444-8444-444444444444'}]:table==='membership_roles'?[{role_id:'55555555-5555-4555-8555-555555555555'}]:table==='role_permissions'?[{permission_code:'outputs.generate'}]:[]);}};}
function makeFixture({tamperDependency=false}={}){
 const root=Buffer.from('<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:include schemaLocation="types/common.xsd"/><xs:element name="Manifest" type="ManifestType"/></xs:schema>');
 const dependency=Buffer.from('<?xml version="1.0"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:complexType name="ManifestType"><xs:sequence><xs:element name="Reference" type="xs:string"/></xs:sequence></xs:complexType></xs:schema>');
 const files=[{path:'schemas/main.xsd',content:root},{path:'schemas/types/common.xsd',content:dependency}];
 const fileMeta=files.map(file=>({path:file.path,sha256_hex:sha(file.content),size_bytes:file.content.length})).sort((a,b)=>a.path.localeCompare(b.path));
 const canonical=JSON.stringify({version:1,root_schema_path:'schemas/main.xsd',files:fileMeta});const bundleHash=sha(canonical);const rootHash=sha(root);
 const manifest={version:1,tenant_id:TENANT,root_schema_path:'schemas/main.xsd',root_schema_sha256_hex:rootHash,bundle_sha256_hex:bundleHash,files:fileMeta.map(file=>({...file,storage_object_key:file.path==='schemas/main.xsd'?`${TENANT}/schemas/${rootHash}.xsd`:`${TENANT}/schemas/bundles/${bundleHash}/${file.path}`}))};
 const manifestKey=`${TENANT}/schemas/bundles/${bundleHash}/manifest.json`;
 const profile={id:PROFILE,name:'Test',version:1,target_system:'asycuda_world',message_type:'awmds',profile_key:'default',xml_mapping:{root:{name:'Manifest',children:[{name:'Reference',field:'bill_of_lading_number',required:true}]}},xsd_storage_object_key:`${TENANT}/schemas/${rootHash}.xsd`,xsd_bundle_manifest_object_key:manifestKey,is_active:true,is_published:true};
 const objects=new Map([[profile.xsd_storage_object_key,root],[manifestKey,Buffer.from(JSON.stringify(manifest))],[manifest.files[1].storage_object_key,tamperDependency?Buffer.from('tampered'):dependency]]);
 const rows={
  shipments:[{id:SHIPMENT,tenant_id:TENANT,display_reference:'SHP-001',state:'approved',current_revision:1}],
  shipment_revisions:[{tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64),canonical_data:{bill_of_lading_number:'BL-001'}}],
  approvals:[{id:APPROVAL,tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64),validation_run_id:VALIDATION}],
  validation_runs:[{id:VALIDATION,tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64)}],
  validation_issues:[],conflicts:[],tenant_output_profiles:[profile],
 };
 const rpcCalls=[];const uploads=[];
 const admin={from(table){return new Query(rows[table]??[]);},storage:{from(bucket){if(bucket==='shipment-schemas')return {download:async key=>objects.has(key)?{data:new Blob([objects.get(key)]),error:null}:{data:null,error:new Error('not found')}};return {upload:async()=>({data:{path:'stored'},error:null}),remove:async()=>({data:[],error:null})};}},rpc:async(name,args)=>{rpcCalls.push({name,args});return {data:{output_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',output_type:'xml',sha256_hex:args.p_sha256_hex},error:null};}};
 return {admin,objects,rpcCalls,uploads,profile,manifest,bundleHash,files};
}

test('XML generation verifies every XSD bundle object and pins bundle digest in output provenance',async()=>{
 const fixture=makeFixture();let validationCall;
 const result=await generateXmlOutput(userClient(),fixture.admin,{tenantId:TENANT,shipmentId:SHIPMENT,userId:USER,messageType:'awmds',profileKey:'default',validateXmlAgainstXsdImpl:async args=>{validationCall=args;return {valid:true};}});
 assert.equal(result.schema_bundle_sha256_hex,fixture.bundleHash);
 assert.equal(validationCall.schemaFiles.length,2);
 assert.equal(validationCall.rootSchemaPath,'schemas/main.xsd');
 assert.equal(validationCall.schemaFiles.find(x=>x.path==='schemas/types/common.xsd').content.toString(),fixture.files[1].content.toString());
 assert.equal(fixture.rpcCalls.length,1);assert.equal(fixture.rpcCalls[0].name,'review_record_generated_output_v3');
 assert.equal(fixture.rpcCalls[0].args.p_schema_bundle_sha256_hex,fixture.bundleHash);
 assert.equal(fixture.rpcCalls[0].args.p_schema_sha256_hex,sha(fixture.files[0].content));
});

test('XML generation fails closed when a stored XSD dependency does not match its manifest hash',async()=>{
 const fixture=makeFixture({tamperDependency:true});let validationCalled=false;
 await assert.rejects(()=>generateXmlOutput(userClient(),fixture.admin,{tenantId:TENANT,shipmentId:SHIPMENT,userId:USER,messageType:'awmds',profileKey:'default',validateXmlAgainstXsdImpl:async()=>{validationCalled=true;return {valid:true};}}),/OUTPUT_XSD_BUNDLE_FILE_HASH_MISMATCH/);
 assert.equal(validationCalled,false);assert.equal(fixture.rpcCalls.length,0);
});
