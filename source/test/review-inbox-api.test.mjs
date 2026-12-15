import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { handleReviewApi } from '../src/http/review-api.mjs';
const TENANT='11111111-1111-4111-8111-111111111111', USER='33333333-3333-4333-8333-333333333333';
class Query{constructor(rows){this.rows=rows;this.count=null;}select(){return this;}eq(k,v){if(this.rows.every(x=>Object.hasOwn(x,k)))this.rows=this.rows.filter(x=>x[k]===v);return this;}in(k,values){if(this.rows.every(x=>Object.hasOwn(x,k)))this.rows=this.rows.filter(x=>values.includes(x[k]));return this;}order(){return this;}limit(n){this.rows=this.rows.slice(0,n);return this;}range(a,b){this.count=this.rows.length;this.rows=this.rows.slice(a,b+1);return this;}maybeSingle(){return Promise.resolve({data:this.rows[0]??null,error:null});}then(resolve,reject){return Promise.resolve({data:this.rows,count:this.count,error:null}).then(resolve,reject);}}
function req(path){const r=Readable.from([]);r.url=path;r.method='GET';r.headers={authorization:'Bearer valid'};return r;}
function userClient(allowed=true){return {auth:{getUser:async()=>({data:{user:{id:USER}},error:null})},from(table){const rows={tenant_memberships:[{id:'44444444-4444-4444-8444-444444444444',tenant_id:TENANT,user_id:USER,status:'active',tenants:{status:'active'}}],membership_roles:[{tenant_id:TENANT,membership_id:'44444444-4444-4444-8444-444444444444',role_id:'55555555-5555-4555-8555-555555555555'}],role_permissions:allowed?[{permission_code:'shipments.read'}]:[]};return new Query(rows[table]??[]);}};}
test('inbox API permits operational shipment readers without audit.read and scopes query to tenant',async()=>{
 let queried=false;const admin={from(table){assert.equal(table,'intake_receipts');queried=true;return new Query([{id:'receipt',tenant_id:TENANT,provider:'manual_upload',provider_event_id:'event',receipt_state:'stored',received_at:'2026-12-14T10:00:00Z'}]);}};
 const result=await handleReviewApi({request:req(`/api/v1/tenants/${TENANT}/inbox?page=1&page_size=20`),userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(queried,true);assert.equal(result.body.receipts[0].id,'receipt');
});
test('inbox API denies users without shipments.read before privileged query',async()=>{
 let queried=false;const result=await handleReviewApi({request:req(`/api/v1/tenants/${TENANT}/inbox`),userClientFactory:async()=>userClient(false),adminClientFactory:async()=>({from(){queried=true;return new Query([]);}})});
 assert.equal(result.statusCode,403);assert.equal(queried,false);
});
