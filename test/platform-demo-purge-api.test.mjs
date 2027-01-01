import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {handlePlatformDemoPurgeApi} from '../src/http/platform-demo-purge-api.mjs';
const USER='11111111-1111-4111-8111-111111111111';const DEMO='22222222-2222-4222-8222-222222222222';
const manifest={demo_workspace_id:DEMO,company_name:'Kampala Clearing Ltd',can_purge:true,already_purged:false,blockers:[],storage_keys:['demos/a/original.pdf','demos/a/page.png'],manifest_digest:'a'.repeat(32),document_count:1,processing_job_count:1,processing_run_count:1,field_decision_count:2,output_profile_count:1,output_preview_count:1,page_preview_count:1,document_event_count:2,storage_object_count:2};
function req(path,method='GET',body=null){const request=Readable.from(body===null?[]:[JSON.stringify(body)]);request.url=path;request.method=method;request.headers={authorization:'Bearer token',...(body===null?{}:{'content-type':'application/json'})};request.resume=request.resume.bind(request);return request;}
function userClient(){return {auth:{getUser:async token=>({data:{user:{id:USER}},error:null})}};}

test('purge dry run returns counts and blockers but never exposes storage keys',async()=>{
 const admin={rpc:async name=>name==='platform_get_demo_purge_manifest'?{data:manifest,error:null}:{data:null,error:null}};
 const result=await handlePlatformDemoPurgeApi({request:req(`/api/v1/platform/demo-workspaces/${DEMO}/purge-preview`),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.preview.can_purge,true);assert.equal(result.body.preview.document_count,1);assert.equal('storage_keys' in result.body.preview,false);
});

test('purge removes private storage objects before finalizing child-first database deletion',async()=>{
 const calls=[];let existing=new Set(manifest.storage_keys);
 const admin={
  rpc:async(name,args)=>{calls.push({rpc:name,args});if(name==='platform_get_demo_purge_manifest'||name==='platform_begin_demo_purge')return {data:{...manifest,purge_lease_token:'lease-token'},error:null};return {data:{purged:true,document_count:1},error:null};},
  storage:{from:bucket=>({list:async(folder,options)=>({data:[...existing].filter(key=>key.startsWith(`${folder}/`)).map(key=>({name:key.slice(key.lastIndexOf('/')+1)})),error:null}),remove:async keys=>{calls.push({remove:keys,bucket});for(const key of keys)existing.delete(key);return {data:keys,error:null};}})}
 };
 const result=await handlePlatformDemoPurgeApi({request:req(`/api/v1/platform/demo-workspaces/${DEMO}/purge`,'POST',{typed_company_name:'Kampala Clearing Ltd',reason:'Customer requested complete demo data deletion.'}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,200);assert.equal(result.body.purge.purged,true);assert.equal(result.body.purge.storage_objects_removed,2);
 const begin=calls.findIndex(x=>x.rpc==='platform_begin_demo_purge');const finalize=calls.findIndex(x=>x.rpc==='platform_finalize_demo_purge');const lastRemove=calls.map((x,i)=>x.remove?i:-1).filter(i=>i>=0).at(-1);assert.ok(begin<lastRemove&&lastRemove<finalize);assert.equal(calls[finalize].args.p_purge_lease_token,'lease-token');assert.equal(existing.size,0);
});

test('purge is blocked by legal hold before any storage deletion',async()=>{
 const blocked={...manifest,can_purge:false,blockers:['LEGAL_HOLD_ACTIVE']};let removed=false;
 const admin={rpc:async name=>({data:blocked,error:null}),storage:{from:()=>({list:async()=>({data:[],error:null}),remove:async()=>{removed=true;return {data:[],error:null};}})}};
 const result=await handlePlatformDemoPurgeApi({request:req(`/api/v1/platform/demo-workspaces/${DEMO}/purge`,'POST',{typed_company_name:'Kampala Clearing Ltd',reason:'Customer requested complete demo data deletion.'}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.deepEqual(result.body.blockers,['LEGAL_HOLD_ACTIVE']);assert.equal(removed,false);
});

test('purge requires exact company name and a reason before deleting storage',async()=>{
 let removed=false;const admin={rpc:async(name,args)=>name==='platform_begin_demo_purge'?{data:null,error:{message:'DEMO_PURGE_COMPANY_NAME_MISMATCH'}}:{data:manifest,error:null},storage:{from:()=>({list:async()=>({data:[{name:'original.pdf'}],error:null}),remove:async()=>{removed=true;return {data:[],error:null};}})}};
 const result=await handlePlatformDemoPurgeApi({request:req(`/api/v1/platform/demo-workspaces/${DEMO}/purge`,'POST',{typed_company_name:'Wrong company',reason:'Customer requested complete demo data deletion.'}),env:{PLATFORM_ADMIN_USER_IDS:USER},userClientFactory:async()=>userClient(),adminClientFactory:async()=>admin});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'DEMO_PURGE_COMPANY_NAME_MISMATCH');assert.equal(removed,false);
});


test('server routes demo purge preview and permanent purge endpoints',async()=>{
 const {readFile}=await import('node:fs/promises');const server=await readFile(new URL('../src/server.mjs',import.meta.url),'utf8');
 assert.match(server,/purge\(\?:-preview\)\?/);
});
