import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformDemoUploadApi } from '../src/http/platform-demo-upload-api.mjs';

const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DEMO='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DOC='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const env={PLATFORM_ADMIN_USER_IDS:USER};
function request({token='ok',filename='manifest.pdf',bytes=Buffer.from('%PDF-1.7\nvalid test bytes'),idempotency='request-1234',contentType='application/pdf'}={}){
 return {url:`/api/v1/platform/demo-workspaces/${DEMO}/documents`,method:'POST',headers:{authorization:`Bearer ${token}`,'content-length':String(bytes.length),'x-file-name':encodeURIComponent(filename),'idempotency-key':idempotency,'content-type':contentType},resume(){this.drained=true;},async *[Symbol.asyncIterator](){yield bytes;}};
}
function userFactory(){return {auth:{getUser:async token=>token==='ok'?{data:{user:{id:USER}},error:null}:{data:null,error:new Error('invalid')}}};}
function adminFactory({reserveError=null,finalizeError=null,uploadError=null,replayed=false}={}){
 const calls=[];return {calls,rpc:async(name,args)=>{calls.push({name,args});if(name==='platform_reserve_demo_document')return reserveError?{data:null,error:{message:reserveError}}:{data:{replayed,document:{id:DOC,demo_workspace_id:DEMO,original_filename:'manifest.pdf',detected_media_type:'application/pdf',byte_size:25,sha256_hex:'a'.repeat(64),storage_key:`demos/${DEMO}/quarantine/${DOC}/x.pdf`,upload_status:'scanning',scan_status:'pending',created_at:'2026-12-12T12:00:00Z'}},error:null};if(name==='platform_finalize_demo_document_scan')return finalizeError?{data:null,error:{message:finalizeError}}:{data:{id:DOC,demo_workspace_id:DEMO,original_filename:'manifest.pdf',detected_media_type:'application/pdf',byte_size:25,sha256_hex:'a'.repeat(64),upload_status:args.p_scan_status==='clean'?'clean':'quarantined',scan_status:args.p_scan_status,created_at:'2026-12-12T12:00:00Z'},error:null};return {data:true,error:null};},storage:{from:bucket=>({upload:async(path,bytes,opts)=>{calls.push({name:'storage.upload',bucket,path,opts,size:bytes.length});return uploadError?{data:null,error:{message:'storage failed'}}:{data:{path},error:null};}})}};
}

test('demo upload requires an authenticated allowlisted platform administrator',async()=>{
 const req=request({token:'no'});const result=await handlePlatformDemoUploadApi({request:req,env,userClientFactory:async()=>userFactory()});assert.equal(result.statusCode,401);
 const denied=await handlePlatformDemoUploadApi({request:request(),env:{PLATFORM_ADMIN_USER_IDS:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'},userClientFactory:async()=>userFactory()});assert.equal(denied.statusCode,403);
});

test('demo upload fails closed before storage when private malware scanner is not configured',async()=>{
 const result=await handlePlatformDemoUploadApi({request:request(),env,userClientFactory:async()=>userFactory(),scannerFactory:()=>null,adminClientFactory:async()=>{throw new Error('must not initialize storage client');}});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'PRIVATE_MALWARE_SCANNER_NOT_CONFIGURED');
});

test('clean demo upload is hash-checked, stored privately and remains unprocessed',async()=>{
 const admin=adminFactory();let scanned=0;const result=await handlePlatformDemoUploadApi({request:request(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin,scannerFactory:()=>({name:'test-private-scanner',scan:async()=>{scanned++;return {status:'clean',scannerVersion:'test-1'};}})});
 assert.equal(result.statusCode,202);assert.equal(result.body.quarantined,false);assert.equal(result.body.processing_started,false);assert.equal(result.body.document.upload_status,'clean');assert.equal(scanned,1);
 assert.equal(admin.calls[0].name,'platform_reserve_demo_document');assert.equal(admin.calls[1].name,'storage.upload');assert.equal(admin.calls[1].bucket,'prospect-demo-documents');assert.match(admin.calls[1].path,new RegExp(`^demos/${DEMO}/quarantine/${DOC}/`));assert.equal(admin.calls[2].name,'platform_finalize_demo_document_scan');
 assert.equal(JSON.stringify(result.body).includes('storage_key'),false);
});

test('infected and scanner-error demo files remain quarantined and never start processing',async()=>{
 for(const scanStatus of ['infected','error']){
  const admin=adminFactory();const result=await handlePlatformDemoUploadApi({request:request(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin,scannerFactory:()=>({name:'test-private-scanner',scan:async()=>({status:scanStatus,threatName:scanStatus==='infected'?'Test.Malware':null,errorCode:scanStatus==='error'?'SCANNER_UNAVAILABLE':null})})});
  assert.equal(result.statusCode,202);assert.equal(result.body.quarantined,true);assert.equal(result.body.processing_started,false);assert.equal(result.body.document.upload_status,'quarantined');
 }
});

test('demo upload rejects mismatched or unsafe file metadata before reserving storage',async()=>{
 const admin=adminFactory();const result=await handlePlatformDemoUploadApi({request:request({filename:'../../manifest.pdf'}),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin,scannerFactory:()=>({scan:async()=>({status:'clean'})})});
 assert.equal(result.statusCode,400);assert.equal(result.body.error,'UNSAFE_FILENAME');assert.equal(admin.calls.length,0);
});

test('demo upload storage failures are recorded and do not proceed to scanning',async()=>{
 const admin=adminFactory({uploadError:true});let scanned=0;const result=await handlePlatformDemoUploadApi({request:request(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin,scannerFactory:()=>({scan:async()=>{scanned++;return {status:'clean'};}})});
 assert.equal(result.statusCode,503);assert.equal(result.body.error,'DEMO_DOCUMENT_STORAGE_FAILED');assert.equal(scanned,0);assert.equal(admin.calls.at(-1).name,'platform_fail_demo_document_upload');
});

test('same idempotency key returns the existing document without uploading or rescanning',async()=>{
 const admin=adminFactory({replayed:true});let scanned=0;const result=await handlePlatformDemoUploadApi({request:request(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin,scannerFactory:()=>({scan:async()=>{scanned++;return {status:'clean'};}})});
 assert.equal(result.statusCode,200);assert.equal(result.body.replayed,true);assert.equal(scanned,0);assert.equal(admin.calls.length,1);assert.equal(admin.calls[0].name,'platform_reserve_demo_document');
});

test('a duplicate document hash is rejected rather than silently linked twice',async()=>{
 const admin=adminFactory({reserveError:'DEMO_DOCUMENT_DUPLICATE'});const result=await handlePlatformDemoUploadApi({request:request(),env,userClientFactory:async()=>userFactory(),adminClientFactory:async()=>admin,scannerFactory:()=>({scan:async()=>({status:'clean'})})});
 assert.equal(result.statusCode,409);assert.equal(result.body.error,'DEMO_DOCUMENT_DUPLICATE');
});
