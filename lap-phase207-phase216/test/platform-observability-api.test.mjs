import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformObservabilityApi } from '../src/http/platform-observability-api.mjs';
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const env={PLATFORM_ADMIN_USER_IDS:USER};
const request=(path,token='ok')=>({url:path,method:'GET',headers:token?{authorization:`Bearer ${token}`}:{},resume(){this.drained=true;}});
const userFactory=async()=>({auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}});
function adminFactory(data={}){const calls=[];return {calls,from(table){calls.push(table);return {select(){return this;},order(){return this;},eq(){return this;},lt(){return this;},limit:async()=>({data:data[table]??[],error:null}),maybeSingle:async()=>({data:null,error:null}),then(resolve){return Promise.resolve({count:data[table]?.length??0,error:null}).then(resolve);}};}};}
test('platform observability endpoints require authentication and platform allowlist',async()=>{
 const missing=await handlePlatformObservabilityApi({request:request('/api/v1/platform/audit',null),env,userClientFactory:userFactory});assert.equal(missing.statusCode,401);
 const denied=await handlePlatformObservabilityApi({request:request('/api/v1/platform/audit'),env:{PLATFORM_ADMIN_USER_IDS:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},userClientFactory:userFactory});assert.equal(denied.statusCode,403);
});
test('platform metrics returns exact live counts and labels its data source',async()=>{
 const admin=adminFactory({tenants:[{id:'1'},{id:'2'}],shipments:[{id:'3'}]});
 const result=await handlePlatformObservabilityApi({request:request('/api/v1/platform/metrics'),env,userClientFactory:userFactory,adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.counts.tenants,2);assert.equal(result.body.counts.shipments,1);assert.equal(result.body.source,'live_database_exact_counts');assert.match(result.body.note,/not billing/);
});
test('platform audit aggregates and chronologically sorts existing audit streams',async()=>{
 const admin=adminFactory({audit_events:[{id:'a',action:'tenant_updated',created_at:'2026-12-14T10:00:00Z'}],platform_prospect_events:[{id:'b',event_type:'created',created_at:'2026-12-14T11:00:00Z'}],platform_demo_workspace_events:[],platform_demo_document_events:[],platform_admin_audit:[{id:'c',action:'admin.granted',created_at:'2026-12-14T12:00:00Z'}]});
 const result=await handlePlatformObservabilityApi({request:request('/api/v1/platform/audit'),env,userClientFactory:userFactory,adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.deepEqual(result.body.events.map(x=>x.id),['c','b','a']);assert.equal(result.body.events[0].source,'platform_admin');assert.equal(result.body.limit,200);
});

test('platform diagnostics reveals only non-secret environment presence and feature states',async()=>{
 const result=await handlePlatformObservabilityApi({request:request('/api/v1/platform/diagnostics'),env:{...env,SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'secret-value',CLAMAV_HOST:'clamav.internal',REQUIRE_DOCUMENT_SECURITY_SCAN:'true',ENABLE_DEMO_PROCESSING:'false'},userClientFactory:userFactory,adminClientFactory:async()=>({})});
 assert.equal(result.statusCode,200);assert.equal(result.body.checks.supabase_url,true);assert.equal(result.body.checks.private_scanner_host,true);assert.equal(result.body.checks.demo_processing_enabled,false);assert.doesNotMatch(JSON.stringify(result.body),/secret-value/);
});

test('processing metrics require owner or administrator access',async()=>{
 const supportFactory=async()=>({from:()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{role:'support',status:'active'},error:null})})});
 const result=await handlePlatformObservabilityApi({request:request('/api/v1/platform/processing'),env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'},userClientFactory:userFactory,adminClientFactory:supportFactory});
 assert.equal(result.statusCode,403);
});
test('processing metrics report persisted queue counts and avoid claiming worker execution',async()=>{
 const calls=[];
 function q(table){return {select(_fields,options){this.options=options;return this;},eq(k,v){this.filter=[k,v];return this;},lt(){this.expired=true;return this;},order(){return this;},limit(){return this;},maybeSingle:async()=>({data:table==='jobs'?{created_at:'2026-12-15T08:00:00Z'}:null,error:null}),then(resolve){calls.push([table,this.filter?.[1]]);return Promise.resolve({count:table==='jobs'?(this.expired?4:({queued:2,leased:1,succeeded:8,retry_wait:3,dead_letter:1,cancelled:0}[this.filter?.[1]]??0)):4,error:null}).then(resolve);}};}
 const admin={from:table=>q(table)};
 const result=await handlePlatformObservabilityApi({request:request('/api/v1/platform/processing'),env,userClientFactory:userFactory,adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.jobs.counts.queued,2);assert.equal(result.body.jobs.expired_leases,4);assert.equal(result.body.intake_receipts.available,true);assert.equal(result.body.worker.status,'no_recent_heartbeat');assert.equal(result.body.worker.heartbeat_available,true);assert.match(result.body.note,/does not prove successful OCR/);
});
test('processing console source renders queue, receipt and recent-job metrics',async()=>{
 const {readFile}=await import('node:fs/promises');
 const html=await readFile(new URL('../public/admin.html',import.meta.url),'utf8');
 const js=await readFile(new URL('../public/admin.js',import.meta.url),'utf8');
 assert.match(html,/id="processing-worker-status"/);assert.match(html,/id="processing-job-counts"/);assert.match(html,/id="processing-receipt-counts"/);assert.match(html,/id="processing-recent-jobs"/);
 assert.match(js,/async function loadProcessingConsole/);assert.match(js,/heartbeat_age_seconds/);assert.match(js,/api\('\/api\/v1\/platform\/processing'\)/);
});

