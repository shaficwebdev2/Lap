import test from 'node:test';
import assert from 'node:assert/strict';
import {searchCompanyAudit,exportCompanyAudit} from '../src/services/audit-workspace.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const USER='33333333-3333-4333-8333-333333333333';
const ACTOR='44444444-4444-4444-8444-444444444444';
const events=[{id:'a',tenant_id:TENANT,actor_user_id:ACTOR,actor_kind:'user',action:'shipment.approved',object_type:'shipment',object_id:'55555555-5555-4555-8555-555555555555',reason:'Verified source documents.',before_hash:null,after_hash:'abc',request_id:'r1',correlation_id:'c1',metadata:{safe:'value',password:'must-not-leak'},created_at:'2026-12-12T10:00:00.000Z'}];
class Query {
 constructor(rows){this.rows=[...rows];this.count=rows.length;}
 select(_fields,options){if(options?.count==='exact')this.count=this.rows.length;return this;}
 eq(key,value){this.rows=this.rows.filter(row=>row[key]===value);this.count=this.rows.length;return this;}
 in(key,values){this.rows=this.rows.filter(row=>values.includes(row[key]));this.count=this.rows.length;return this;}
 gte(key,value){this.rows=this.rows.filter(row=>row[key]>=value);this.count=this.rows.length;return this;}
 lte(key,value){this.rows=this.rows.filter(row=>row[key]<=value);this.count=this.rows.length;return this;}
 ilike(key,pattern){const needle=pattern.slice(1,-1).replaceAll('\\%','%').replaceAll('\\_','_').toLowerCase();this.rows=this.rows.filter(row=>String(row[key]??'').toLowerCase().includes(needle));this.count=this.rows.length;return this;}
 limit(n){this.rows=this.rows.slice(0,n);return this;}
 order(key,{ascending=true}={}){this.rows.sort((a,b)=>String(a[key]??'').localeCompare(String(b[key]??''))*(ascending?1:-1));return this;}
 range(from,to){this.rows=this.rows.slice(from,to+1);return this;}
 maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}
 then(resolve,reject){return Promise.resolve({data:this.rows,count:this.count,error:null}).then(resolve,reject);}
}
function userClient(permission='audit.read') {return {from:table=>new Query(table==='tenant_memberships'?[{id:'membership',tenant_id:TENANT,user_id:USER,status:'active',tenants:{status:'active'}}]:table==='membership_roles'?[{tenant_id:TENANT,membership_id:'membership',role_id:'role'}]:table==='role_permissions'?[{role_id:'role',permission_code:permission}]:[])};}
function adminClient(rows=events){const calls=[];return {calls,from:table=>new Query(table==='audit_events'?rows:[]),auth:{admin:{getUserById:async id=>({data:{user:{email:id===ACTOR?'admin@example.com':null}},error:null})}},rpc:async(name,args)=>{calls.push({name,args});return {data:{event_id:'logged',action:`audit.${args.p_action}`},error:null};}};}

test('company audit search requires audit.read, filters by tenant, resolves actor and records the search',async()=>{
 const admin=adminClient();const result=await searchCompanyAudit(userClient(),admin,{tenantId:TENANT,actorUserId:USER,filters:{action:'approved'},page:1,pageSize:50});
 assert.equal(result.events.length,1);assert.equal(result.events[0].actor_email,'admin@example.com');assert.equal(result.events[0].metadata.password,'[REDACTED]');
 assert.equal(admin.calls[0].name,'review_record_audit_access');assert.equal(admin.calls[0].args.p_action,'search');assert.equal(admin.calls[0].args.p_actor_user_id,USER);
});
test('company audit search denies a non-administrator without querying audit records',async()=>{
 const admin=adminClient();await assert.rejects(()=>searchCompanyAudit(userClient('shipments.read'),admin,{tenantId:TENANT,actorUserId:USER}),/PERMISSION_DENIED/);assert.equal(admin.calls.length,0);
});
test('audit filters reject invalid date ranges and malformed actor IDs',async()=>{
 const admin=adminClient();await assert.rejects(()=>searchCompanyAudit(userClient(),admin,{tenantId:TENANT,actorUserId:USER,filters:{from:'2026-12-13',to:'2026-12-12'}}),/INVALID_AUDIT_DATE_RANGE/);
 await assert.rejects(()=>searchCompanyAudit(userClient(),admin,{tenantId:TENANT,actorUserId:USER,filters:{actor_user_id:'not-a-uuid'}}),/INVALID_AUDIT_ACTOR_ID/);
});
test('CSV export quotes fields, includes provenance and redacts secret metadata',async()=>{
 const admin=adminClient();const result=await exportCompanyAudit(userClient(),admin,{tenantId:TENANT,actorUserId:USER,format:'csv'});const csv=Buffer.from(result.content_base64,'base64').toString('utf8');
 assert.equal(result.mime_type,'text/csv; charset=utf-8');assert.match(csv,/shipment\.approved/);assert.match(csv,/admin@example\.com/);assert.match(csv,/\[REDACTED\]/);assert.equal(admin.calls[0].args.p_action,'export');assert.equal(admin.calls[0].args.p_export_format,'csv');
});
test('PDF export returns a PDF document and records the export action',async()=>{
 const admin=adminClient();const result=await exportCompanyAudit(userClient(),admin,{tenantId:TENANT,actorUserId:USER,format:'pdf',tenantName:'Kampala Clearing'});const pdf=Buffer.from(result.content_base64,'base64');
 assert.equal(result.mime_type,'application/pdf');assert.equal(pdf.subarray(0,8).toString('ascii'),'%PDF-1.4');assert.equal(pdf.subarray(-5).toString('ascii'),'%%EOF');assert.equal(admin.calls[0].args.p_export_format,'pdf');
});
test('audit export refuses to exceed the bounded 5,000-event export cap',async()=>{
 const admin=adminClient(Array.from({length:5001},(_,i)=>({...events[0],id:String(i)})));await assert.rejects(()=>exportCompanyAudit(userClient(),admin,{tenantId:TENANT,actorUserId:USER,format:'csv'}),/AUDIT_EXPORT_LIMIT_EXCEEDED/);assert.equal(admin.calls.length,0);
});

test('date-only audit filters include the entire selected end date',async()=>{
 const admin=adminClient();await searchCompanyAudit(userClient(),admin,{tenantId:TENANT,actorUserId:USER,filters:{from:'2026-12-12',to:'2026-12-12'}});
 assert.equal(admin.calls[0].args.p_filters.from,'2026-12-12T00:00:00.000Z');
 assert.equal(admin.calls[0].args.p_filters.to,'2026-12-12T23:59:59.999Z');
});
