import test from 'node:test';
import assert from 'node:assert/strict';
import {getTenantOutputProfiles} from '../src/services/output-generation.mjs';
const T='11111111-1111-4111-8111-111111111111';
class Query{constructor(rows){this.rows=[...rows];}select(){return this;}eq(k,v){this.rows=this.rows.filter(x=>x[k]===v);return this;}lt(k,v){this.rows=this.rows.filter(x=>x[k]<v);return this;}order(k,{ascending=true}={}){this.rows.sort((a,b)=>(a[k]-b[k])*(ascending?1:-1));return this;}limit(n){this.rows=this.rows.slice(0,n);return Promise.resolve({data:this.rows,error:null});}}
function admin(rows){return {from:()=>new Query(rows)};}

test('output profile history returns a stable descending cursor when another page exists',async()=>{
 const rows=Array.from({length:4},(_,i)=>({id:String(i+1),tenant_id:T,version:i+1}));
 const page=await getTenantOutputProfiles(admin(rows),{tenantId:T,limit:2});
 assert.deepEqual(page.profiles.map(x=>x.version),[4,3]);assert.equal(page.next_before_version,3);
});

test('output profile history cursor excludes already returned versions',async()=>{
 const rows=Array.from({length:4},(_,i)=>({id:String(i+1),tenant_id:T,version:i+1}));
 const page=await getTenantOutputProfiles(admin(rows),{tenantId:T,limit:2,beforeVersion:3});
 assert.deepEqual(page.profiles.map(x=>x.version),[2,1]);assert.equal(page.next_before_version,null);
});
