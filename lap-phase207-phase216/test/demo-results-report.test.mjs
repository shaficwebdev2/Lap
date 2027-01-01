import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePlatformDemoReleaseApi} from '../src/http/platform-demo-release-api.mjs';

const USER='11111111-1111-4111-8111-111111111111';
const DEMO='22222222-2222-4222-8222-222222222222';
const CONSENT='33333333-3333-4333-8333-333333333333';
function request(){return {url:`/api/v1/platform/demo-workspaces/${DEMO}/report`,method:'GET',headers:{authorization:'Bearer valid'},resume(){}};}
function query(data){const q={select(){return q;},eq(){return q;},order(){return q;},limit(){return q;},maybeSingle:async()=>({data,error:null}),then(resolve,reject){return Promise.resolve({data,error:null}).then(resolve,reject);}};return q;}

test('demo results report exposes honest human-review and elapsed-time metrics without internal identifiers',async()=>{
 const workspace={id:DEMO,prospect_id:'44444444-4444-4444-8444-444444444444',consent_id:CONSENT,status:'ready',expires_at:'2099-12-31T00:00:00Z',legal_hold:false,storage_prefix:`demos/${DEMO}`};
 const consent={id:CONSENT,status:'active',expires_at:null,permitted_scopes:['receive','store','process','display','retain']};
 const run={id:'55555555-5555-4555-8555-555555555555',status:'needs_review',document_type:'commercial_invoice',classification_confidence:.9,language_status:'english',ocr_engine:'test',ocr_engine_version:'1',started_at:'2026-12-31T10:00:00Z',finished_at:'2026-12-31T10:05:00Z',created_at:'2026-12-31T10:00:00Z',review_revision:2,extraction_payload:{fields:[{field_name:'invoice_number',value_json:'INV-1',field_state:'found'},{field_name:'total_amount',value_json:120,field_state:'found'},{field_name:'consignee',value_json:null,field_state:'missing'}]}};
 const data={
  platform_demo_workspaces:workspace,
  platform_prospect_consents:consent,
  platform_demo_documents:[{id:'doc',upload_status:'clean',scan_status:'clean',byte_size:1024,created_at:'2026-12-31T10:00:00Z'}],
  platform_demo_processing_runs:[run],
  platform_demo_output_previews:[{id:'preview-id',output_type:'csv',output_sha256_hex:'a'.repeat(64),created_at:'2026-12-31T10:10:00Z'}],
  platform_demo_usage:{upload_count:1,uploaded_bytes:1024,processed_pages:1,processing_jobs:1,output_previews:1},
  platform_demo_quota_policies:{max_documents:25,max_total_bytes:262144000,max_pages:100,max_jobs:25,max_previews:10,max_runtime_seconds:900,max_uploads_per_hour:10},
  platform_demo_field_decisions:[
   {field_name:'invoice_number',decision_type:'confirmed',value_json:'INV-1',revision_number:2,created_at:'2026-12-31T10:06:00Z',source_page_number:1},
   {field_name:'total_amount',decision_type:'corrected',value_json:125,revision_number:2,created_at:'2026-12-31T10:08:00Z',source_page_number:2}
  ]
 };
 let event;
 const admin={from(table){if(table==='platform_demo_workspace_events')return {insert:async row=>{event=row;return {data:row,error:null};}};return query(data[table]);}};
 const result=await handlePlatformDemoReleaseApi({request:request(),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>({auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}}),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);
 const report=result.body.report;
 assert.equal(report.documents.clean,1);assert.equal(report.fields.confirmed,1);assert.equal(report.fields.corrected,1);assert.equal(report.fields.missing,1);
 assert.equal(report.processing.average_processing_seconds,300);assert.equal(report.review.average_recording_window_seconds,120);
 assert.equal(report.fields.sample_comparison[1].reviewed_value,125);assert.equal(report.outputs.preview_items[0].output_type,'csv');
 assert.equal(report.fields.accuracy_claim,null);assert.ok(report.warnings.some(x=>x.includes('One sample is not an accuracy measurement')));
 assert.equal('workspace_id' in report,false);assert.equal(JSON.stringify(report).includes(run.id),false);assert.equal(event.event_type,'demo_report_generated');
});


test('inactive consent report withholds extracted values and preview items',async()=>{
 const workspace={id:DEMO,prospect_id:'44444444-4444-4444-8444-444444444444',consent_id:CONSENT,status:'closed',expires_at:'2099-12-31T00:00:00Z',legal_hold:false};
 const consent={id:CONSENT,status:'withdrawn',expires_at:null,permitted_scopes:['receive','store','process','display','retain']};
 const rows={platform_demo_workspaces:workspace,platform_prospect_consents:consent,
  platform_demo_documents:[{id:'doc',upload_status:'clean',scan_status:'clean'}],
  platform_demo_processing_runs:[{id:'run',status:'needs_review',extraction_payload:{fields:[{field_name:'secret',value_json:'PRIVATE'}]}}],
  platform_demo_output_previews:[{id:'preview'}]};
 const admin={from(table){return query(rows[table]);}};
 const result=await handlePlatformDemoReleaseApi({request:request(),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>({auth:{getUser:async()=>({data:{user:{id:USER}},error:null})}}),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.report.fields.sample_comparison.length,0);assert.equal(result.body.report.outputs.preview_items.length,0);assert.equal(JSON.stringify(result.body).includes('PRIVATE'),false);assert.match(result.body.report.fields.notice,/inactive/);
});
