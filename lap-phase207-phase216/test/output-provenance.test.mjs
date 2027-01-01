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
const XSD=Buffer.from('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="Manifest" type="xs:string"/></xs:schema>');
const XSD_HASH=createHash('sha256').update(XSD).digest('hex');

class Query {
 constructor(rows){this.rows=[...rows];}
 select(){return this;}
 eq(key,value){if(this.rows.every(row=>row&&Object.hasOwn(row,key)))this.rows=this.rows.filter(row=>row[key]===value);return this;}
 in(key,values){if(this.rows.every(row=>row&&Object.hasOwn(row,key)))this.rows=this.rows.filter(row=>values.includes(row[key]));return this;}
 order(key,{ascending=true}={}){this.rows.sort((a,b)=>String(a?.[key]??'').localeCompare(String(b?.[key]??''))*(ascending?1:-1));return this;}
 limit(n){this.rows=this.rows.slice(0,n);return this;}
 maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}
 then(resolve,reject){return Promise.resolve({data:this.rows,error:null}).then(resolve,reject);}
}
function userClient(){return {from(table){return new Query(table==='tenant_memberships'?[{id:'44444444-4444-4444-8444-444444444444'}]:table==='membership_roles'?[{role_id:'55555555-5555-4555-8555-555555555555'}]:table==='role_permissions'?[{permission_code:'outputs.generate'}]:[]);}};}
function adminClient({schemaBytes=XSD}={}){
 const rows={
  shipments:[{id:SHIPMENT,tenant_id:TENANT,display_reference:'SHP-1',state:'approved',current_revision:1}],
  shipment_revisions:[{tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64),canonical_data:{bill_of_lading_number:'BL-1'}}],
  approvals:[{id:APPROVAL,tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64),validation_run_id:VALIDATION}],
  validation_runs:[{id:VALIDATION,tenant_id:TENANT,shipment_id:SHIPMENT,revision_number:1,revision_hash:'a'.repeat(64)}],
  validation_issues:[],conflicts:[],
  tenant_output_profiles:[{id:PROFILE,tenant_id:TENANT,name:'AWMDS',version:3,target_system:'asycuda_world',message_type:'awmds',profile_key:'uganda-main',csv_columns:[],xml_mapping:{root:{name:'Manifest',children:[{name:'Bill',field:'bill_of_lading_number',required:true}]}},xsd_storage_object_key:`${TENANT}/schemas/${XSD_HASH}.xsd`,is_active:true,is_published:true}],
 };
 const calls=[];
 return {calls,from(table){return new Query(rows[table]??[]);},storage:{from(bucket){return {download:async key=>({data:new Blob([schemaBytes]),error:null}),upload:async(...args)=>{calls.push({kind:'upload',args});return {data:{},error:null};},remove:async()=>({data:[],error:null})};}},rpc:async(name,args)=>{calls.push({kind:'rpc',name,args});return {data:{output_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'},error:null};}};
}

test('XML generation verifies the downloaded XSD digest against the immutable profile object key before validation or storage',async()=>{
 const admin=adminClient({schemaBytes:Buffer.from('not-the-profile-schema')});
 await assert.rejects(()=>generateXmlOutput(userClient(),admin,{tenantId:TENANT,shipmentId:SHIPMENT,userId:USER,messageType:'awmds',profileKey:'uganda-main'}),error=>error.code==='OUTPUT_XSD_HASH_MISMATCH');
 assert.equal(admin.calls.length,0);
});
