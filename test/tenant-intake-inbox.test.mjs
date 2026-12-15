import test from 'node:test';
import assert from 'node:assert/strict';
import { getTenantIntakeInbox } from '../src/services/review-workspace.mjs';
import { isReviewApiPath } from '../src/http/route-matches.mjs';

const TENANT='11111111-1111-4111-8111-111111111111';
const OTHER='22222222-2222-4222-8222-222222222222';
class Query {
  constructor(rows){this.rows=[...rows];this.count=null;}
  select(){return this;} eq(k,v){this.rows=this.rows.filter(x=>x[k]===v);return this;} in(k,values){this.rows=this.rows.filter(x=>values.includes(x[k]));return this;} limit(n){this.rows=this.rows.slice(0,n);return this;} order(k,{ascending=true}={}){this.rows.sort((a,b)=>String(a[k]).localeCompare(String(b[k]))*(ascending?1:-1));return this;} range(a,b){this.count=this.rows.length;this.rows=this.rows.slice(a,b+1);return this;} then(resolve,reject){return Promise.resolve({data:this.rows,count:this.count,error:null}).then(resolve,reject);}
}
const rows=[
 {id:'a',tenant_id:TENANT,provider:'manual_upload',provider_event_id:'evt-1',receipt_state:'stored',received_at:'2026-12-14T10:00:00Z'},
 {id:'b',tenant_id:TENANT,provider:'gmail',provider_event_id:'evt-2',receipt_state:'completed',received_at:'2026-12-14T11:00:00Z'},
 {id:'c',tenant_id:OTHER,provider:'gmail',provider_event_id:'evt-3',receipt_state:'completed',received_at:'2026-12-14T12:00:00Z'},
];
test('intake inbox is tenant-filtered, newest-first and paginated',async()=>{
 const result=await getTenantIntakeInbox({from:()=>new Query(rows)},{tenantId:TENANT,page:1,pageSize:1});
 assert.equal(result.total_count,2);assert.equal(result.receipts[0].id,'b');assert.equal(result.has_next,true);
});
test('intake inbox supports receipt-state filtering and rejects invalid filters',async()=>{
 const result=await getTenantIntakeInbox({from:()=>new Query(rows)},{tenantId:TENANT,state:'stored'});
 assert.equal(result.receipts.length,1);assert.equal(result.receipts[0].id,'a');
 await assert.rejects(()=>getTenantIntakeInbox({from:()=>new Query(rows)},{tenantId:TENANT,state:'approved'}),{code:'INVALID_INBOX_STATE'});
});
test('review router recognizes tenant inbox endpoint',()=>{
 assert.equal(isReviewApiPath(`/api/v1/tenants/${TENANT}/inbox`),true);
});

test('inbox links each receipt to all tenant-owned shipments without assuming one-to-one grouping',async()=>{
 const receipt={id:'linked',tenant_id:TENANT,document_id:'doc-1',provider:'manual_upload',provider_event_id:'evt-linked',receipt_state:'completed',received_at:'2026-12-14T12:00:00Z'};
 const links=[
  {tenant_id:TENANT,document_id:'doc-1',shipment_id:'shipment-a'},
  {tenant_id:TENANT,document_id:'doc-1',shipment_id:'shipment-b'},
  {tenant_id:OTHER,document_id:'doc-1',shipment_id:'shipment-secret'},
  {tenant_id:TENANT,document_id:'doc-other',shipment_id:'shipment-unrelated'},
 ];
 const result=await getTenantIntakeInbox({from:(table)=>new Query(table==='intake_receipts'?[receipt]:links)},{tenantId:TENANT});
 assert.deepEqual(result.receipts[0].shipment_ids,['shipment-a','shipment-b']);
});
