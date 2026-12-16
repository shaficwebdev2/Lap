import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBoundedBytes, ProviderDownloadError } from '../src/providers/bounded-fetch.mjs';
import { parseMetaWebhook } from '../src/providers/meta-whatsapp.mjs';
import { parseGmailAttachmentMetadata, parseGraphAttachmentMetadata } from '../src/providers/email-parsers.mjs';
import { ingestProviderEvent } from '../src/services/intake-orchestrator.mjs';
import { acceptManualUpload } from '../src/services/manual-upload.mjs';
import { createHash } from 'node:crypto';

const tenantId='123e4567-e89b-42d3-a456-426614174000';
const integrationId='123e4567-e89b-42d3-a456-426614174001';
const pdf=Buffer.from('%PDF-1.7\nsource document');
const hash=(b)=>createHash('sha256').update(b).digest('hex');

function response(bytes, headers = {}, status = 200) {
  return new Response(bytes, { status, headers });
}

test('bounded downloader rejects untrusted hosts, redirects, and oversized bodies', async()=>{
  await assert.rejects(fetchBoundedBytes('https://evil.example/file.pdf',{allowedHosts:['graph.facebook.com'],fetchImpl:async()=>response('x')}),e=>e.code==='PROVIDER_URL_NOT_ALLOWED');
  await assert.rejects(fetchBoundedBytes('https://graph.facebook.com/file',{allowedHosts:['graph.facebook.com'],fetchImpl:async()=>response('',{},302)}),e=>e.code==='PROVIDER_REDIRECT_REJECTED');
  await assert.rejects(fetchBoundedBytes('https://graph.facebook.com/file',{allowedHosts:['graph.facebook.com'],maxBytes:2,fetchImpl:async()=>response('123')}),e=>e.code==='PROVIDER_FILE_TOO_LARGE');
});

test('bounded downloader returns bytes and verified response metadata', async()=>{
  const result=await fetchBoundedBytes('https://graph.facebook.com/file',{allowedHosts:['graph.facebook.com'],fetchImpl:async()=>response(pdf,{'content-type':'application/pdf','content-length':String(pdf.length)})});
  assert.deepEqual(result.bytes,pdf); assert.equal(result.declaredMediaType,'application/pdf');
});

test('Meta webhook parser extracts document messages without trusting arbitrary payload fields',()=>{
  const parsed=parseMetaWebhook({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'123'},messages:[{id:'wamid.a',from:'256700000000',document:{id:'media123',filename:'manifest.pdf',mime_type:'application/pdf'}}]}}]}]});
  assert.equal(parsed.length,1); assert.equal(parsed[0].providerAttachmentId,'media123'); assert.equal(parsed[0].originalFilename,'manifest.pdf');
});

test('Gmail and Graph parsers select actual file attachments and omit inline content',()=>{
  const gmail=parseGmailAttachmentMetadata({id:'msg1',payload:{parts:[{filename:'invoice.pdf',mimeType:'application/pdf',body:{attachmentId:'att1',size:123}},{filename:'',body:{}},{parts:[{filename:'packing.pdf',body:{attachmentId:'att2'}}]}]}});
  assert.equal(gmail.length,2); assert.equal(gmail[0].providerAttachmentId,'att1');
  const graph=parseGraphAttachmentMetadata({id:'msg2',attachments:[{'@odata.type':'#microsoft.graph.fileAttachment',id:'a1',name:'bill.pdf',size:10,isInline:false},{'@odata.type':'#microsoft.graph.fileAttachment',id:'a2',name:'sig.png',isInline:true}]});
  assert.equal(graph.length,1); assert.equal(graph[0].originalFilename,'bill.pdf');
});

function fakeAdmin({ conflictOnce = false } = {}) {
  const state={uploads:[],stored:[],rpc:[]}; let conflicted=false;
  return { state, rpc:async(name,args)=>{
    state.rpc.push({name,args});
    if(name==='ensure_manual_upload_integration') return {data:integrationId,error:null};
    if(name==='register_inbound_intake_v2') return {data:[{inbound_event_id:'evt-1',attachment_ids:args.p_attachments.map((_,i)=>`123e4567-e89b-42d3-a456-42661417401${i+2}`),job_id:'job-1',duplicate:false}],error:null};
    if(name==='mark_inbound_attachment_stored'){state.stored.push(args);return {data:true,error:null};}
    if(name==='complete_manual_upload_intake') return {data:true,error:null};
    throw new Error(`Unexpected RPC ${name}`);
  }, storage:{from:bucket=>({upload:async(key,bytes,opts)=>{
    state.uploads.push({bucket,key,bytes,opts});
    if(conflictOnce&&!conflicted){conflicted=true;return {data:null,error:{statusCode:409,message:'already exists'}};}
    return {data:{path:key},error:null};
  },download:async(key)=>({data:new Blob([pdf]),error:null})})}};
}

test('intake orchestrator validates, hashes, uploads, and commits each attachment',async()=>{
  const admin=fakeAdmin();
  const result=await ingestProviderEvent({adminClient:admin,tenantId,integrationId,provider:'meta_whatsapp',channel:'whatsapp',providerEventId:'wamid.1',rawPayload:Buffer.from('event'),attachments:[{providerAttachmentId:'m1',originalFilename:'a.pdf',declaredMediaType:'application/pdf',declaredSizeBytes:pdf.length},{providerAttachmentId:'m2',originalFilename:'b.pdf',declaredMediaType:'application/pdf',declaredSizeBytes:pdf.length}],downloadAttachment:async()=>({bytes:pdf,declaredMediaType:'application/pdf'})});
  assert.equal(result.status,'stored'); assert.equal(result.attachments.length,2); assert.equal(admin.state.uploads.length,2); assert.equal(admin.state.stored.length,2);
  assert.ok(admin.state.uploads.every(x=>x.opts.upsert===false)); assert.equal(admin.state.stored[0].p_sha256_hex,hash(pdf));
});

test('intake retry reconciles an existing identical object without overwriting',async()=>{
  const admin=fakeAdmin({conflictOnce:true});
  const result=await ingestProviderEvent({adminClient:admin,tenantId,integrationId,provider:'meta_whatsapp',channel:'whatsapp',providerEventId:'wamid.2',rawPayload:Buffer.from('event2'),attachments:[{providerAttachmentId:'m1',originalFilename:'a.pdf',declaredMediaType:'application/pdf',declaredSizeBytes:pdf.length}],downloadAttachment:async()=>({bytes:pdf,declaredMediaType:'application/pdf'})});
  assert.equal(result.status,'stored'); assert.equal(admin.state.stored.length,1);
});

test('intake rejects declared-size mismatch and never commits storage metadata',async()=>{
  const admin=fakeAdmin();
  await assert.rejects(ingestProviderEvent({adminClient:admin,tenantId,integrationId,provider:'meta_whatsapp',channel:'whatsapp',providerEventId:'wamid.3',rawPayload:Buffer.from('event3'),attachments:[{providerAttachmentId:'m1',originalFilename:'a.pdf',declaredMediaType:'application/pdf',declaredSizeBytes:pdf.length+1}],downloadAttachment:async()=>({bytes:pdf,declaredMediaType:'application/pdf'})}),/INTAKE_ATTACHMENT_PROCESSING_FAILED/);
  assert.equal(admin.state.stored.length,0);
});

test('manual upload requires authenticated active tenant membership and provisions its integration',async()=>{
  const userClient={auth:{getUser:async()=>({data:{user:{id:'user-1'}},error:null})},from:table=>({select:()=>{const q={eq(){return q;},maybeSingle:async()=>({data:{tenant_id:tenantId},error:null})};return q;}})};
  const admin=fakeAdmin();
  const result=await acceptManualUpload({userClient,adminClient:admin,accessToken:'valid-token',tenantId,requestId:'client-req-123',files:[{originalFilename:'upload.pdf',bytes:pdf,declaredMediaType:'application/pdf'}]});
  assert.equal(result.status,'stored'); assert.ok(admin.state.rpc.some(x=>x.name==='ensure_manual_upload_integration')); assert.equal(result.intakeQueued,true); assert.equal(admin.state.rpc.some(x=>x.name==='complete_manual_upload_intake'),false);
});

import { createHmac } from 'node:crypto';
import { handleMetaWebhook } from '../src/http/meta-webhook.mjs';
import { readRawBody } from '../src/http/raw-body.mjs';
import { processAttachmentIngestJob, processIntegrationSyncJob } from '../src/services/intake-worker.mjs';

test('Meta webhook verifies GET challenge and rejects invalid POST signatures',async()=>{
  const env={META_WEBHOOK_VERIFY_TOKEN:'verify-secret',META_APP_SECRET:'app-secret'};
  const get=await handleMetaWebhook({method:'GET',requestUrl:'/?hub.mode=subscribe&hub.verify_token=verify-secret&hub.challenge=123',env});
  assert.equal(get.statusCode,200); assert.equal(get.body,'123');
  const post=await handleMetaWebhook({method:'POST',rawBody:Buffer.from('{}'),headers:{'x-hub-signature-256':'sha256='+'0'.repeat(64)},adminClient:{},env});
  assert.equal(post.statusCode,401);
});

test('Meta webhook registers media metadata and returns quickly without downloading files',async()=>{
  const rawBody=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'phone123'},messages:[{id:'wamid.987',from:'256700000000',document:{id:'media987',filename:'manifest.pdf',mime_type:'application/pdf'}}]}}]}]}));
  const signature='sha256='+createHmac('sha256','app-secret').update(rawBody).digest('hex');
  let rpcCall;
  const query={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:integrationId,tenant_id:tenantId},error:null})};
  const admin={from:()=>query,rpc:async(name,args)=>{rpcCall={name,args};return {data:[{inbound_event_id:'evt',attachment_ids:['123e4567-e89b-42d3-a456-426614174002'],job_id:'job',duplicate:false}],error:null};}};
  const result=await handleMetaWebhook({method:'POST',requestUrl:'/webhooks/meta/whatsapp',headers:{'x-hub-signature-256':signature},rawBody,adminClient:admin,env:{META_APP_SECRET:'app-secret'}});
  assert.equal(result.statusCode,200); assert.equal(rpcCall.name,'register_inbound_intake_v2'); assert.equal(rpcCall.args.p_attachments.length,1);
});

test('raw request reader enforces byte limit and declared content length',async()=>{
  const req={headers:{'content-length':'3'},async *[Symbol.asyncIterator](){yield Buffer.from('abc');}};
  assert.equal((await readRawBody(req,3)).toString(),'abc');
  const tooLarge={headers:{'content-length':'5'},async *[Symbol.asyncIterator](){yield Buffer.from('12345');}};
  await assert.rejects(readRawBody(tooLarge,4),/REQUEST_BODY_TOO_LARGE/);
});

test('worker completes a previously stored manual event without requiring provider credentials',async()=>{
  const job={id:'123e4567-e89b-42d3-a456-426614174099',tenant_id:tenantId,entity_id:'123e4567-e89b-42d3-a456-426614174098',status:'leased',lease_owner:'worker-1'};
  const calls=[];
  function queryFor(table) {
    const q={select(){return q;},eq(){return q;},order(){return q;},single:async()=> table==='inbound_events'?({data:{id:job.entity_id,tenant_id:tenantId,integration_id:integrationId,provider:'manual',provider_event_id:'manual:req-123',payload_metadata:{},channel:'manual'},error:null}):({data:{id:integrationId,provider:'manual',channel:'manual',status:'active',secret_ref:null},error:null}),then:undefined};
    if(table==='inbound_attachments') q.then=undefined;
    return q;
  }
  const admin={from:table=> table==='inbound_attachments'?{select(){return this;},eq(){return this;},order:async()=>({data:[{id:'123e4567-e89b-42d3-a456-426614174002',provider_attachment_id:'manual-0',original_filename:'a.pdf',declared_media_type:'application/pdf',declared_size_bytes:pdf.length,status:'stored',storage_object_key:`${tenantId}/123e4567-e89b-42d3-a456-426614174002/v1/${hash(pdf)}.pdf`,attachment_index:0}],error:null})}:queryFor(table),
    rpc:async(name)=>name==='materialize_documents_for_inbound_event'?({data:{count:1,document_ids:[],processing_run_ids:[],job_ids:[]},error:null}):({data:true,error:null}),
    }; 
  admin.from=(table)=>{
    if(table==='inbound_attachments') return {select(){return this;},eq(){return this;},order:async()=>({data:[{id:'123e4567-e89b-42d3-a456-426614174002',provider_attachment_id:'manual-0',original_filename:'a.pdf',declared_media_type:'application/pdf',declared_size_bytes:pdf.length,status:'stored',storage_object_key:'existing',attachment_index:0}],error:null})};
    if(table==='inbound_events') return {select(){return this;},eq(){return this;},single:async()=>({data:{id:job.entity_id,tenant_id:tenantId,integration_id:integrationId,provider:'manual',provider_event_id:'manual:req-123',payload_metadata:{},channel:'manual'},error:null})};
    if(table==='integrations') return {select(){return this;},eq(){return this;},single:async()=>({data:{id:integrationId,provider:'manual',channel:'manual',status:'active',secret_ref:null},error:null})};
    if(table==='jobs') return {update(v){calls.push(v);return this;},eq(){return this;},gt(){return this;},select(){return this;},maybeSingle:async()=>({data:{id:job.id},error:null})};
  };
  const result=await processAttachmentIngestJob({adminClient:admin,job,workerId:'worker-1',resolveIntegrationCredentials:async()=>{throw new Error('should_not_be_called');}});
  assert.equal(result.status,'succeeded'); assert.equal(result.documentCount,1); assert.equal(calls.at(-1).status,'succeeded');
});


test('stored manual upload is scanned, released, receipted and only then completes its intake job',async()=>{
  const job={id:'123e4567-e89b-42d3-a456-426614174099',tenant_id:tenantId,entity_id:'123e4567-e89b-42d3-a456-426614174098',status:'leased',lease_owner:'worker-1'};
  const attachmentId='123e4567-e89b-42d3-a456-426614174002';
  const documentId='123e4567-e89b-42d3-a456-426614174003';
  const versionId='123e4567-e89b-42d3-a456-426614174004';
  const objectKey=`${tenantId}/${attachmentId}/v1/${hash(pdf)}.pdf`;
  const calls=[];
  const chain=(terminal)=>({select(){return this;},eq(){return this;},in(){return this;},gt(){return this;},order(){return this;},maybeSingle:async()=>terminal(),single:async()=>terminal(),then(resolve,reject){return Promise.resolve(terminal()).then(resolve,reject);}});
  const admin={
    from(table){
      if(table==='inbound_events')return chain(()=>({data:{id:job.entity_id,tenant_id:tenantId,integration_id:integrationId,provider:'manual',provider_event_id:'manual:req-123',payload_metadata:{},channel:'manual'},error:null}));
      if(table==='inbound_attachments')return {
        select(){return this;},eq(){return this;},order:async()=>({data:[{id:attachmentId,provider_attachment_id:'manual-0',original_filename:'a.pdf',declared_media_type:'application/pdf',declared_size_bytes:pdf.length,status:'stored',storage_object_key:objectKey,attachment_index:0}],error:null}),
        maybeSingle:async()=>({data:{storage_object_key:objectKey},error:null}),
        update(){return this;},
      };
      if(table==='integrations')return chain(()=>({data:{id:integrationId,provider:'manual',channel:'manual',status:'active',secret_ref:null},error:null}));
      if(table==='documents')return chain(()=>({data:{id:documentId,current_version:1},error:null}));
      if(table==='document_versions')return chain(()=>({data:{id:versionId,sha256_hex:hash(pdf),detected_media_type:'application/pdf'},error:null}));
      if(table==='document_security_scans')return {insert(row){calls.push({table,op:'insert',row});return {select(){return this;},single:async()=>({data:{id:'scan-1',scan_status:'clean',sha256_hex:hash(pdf)},error:null})};}};
      if(table==='document_security_scan_events')return {insert(row){calls.push({table,op:'insert',row});return Promise.resolve({error:null});}};
      if(table==='intake_receipts')return {
        upsert(row){calls.push({table,op:'upsert',row});return this;},
        select(){return this;},eq(){return this;},in(){return this;},
        maybeSingle:async()=>({data:{id:'receipt-1',idempotency_key:'a'.repeat(64),receipt_state:'registered',original_sha256:null},error:null}),
        update(row){calls.push({table,op:'update',row});return this;},
      };
      if(table==='jobs')return {update(row){calls.push({table,op:'update',row});return this;},eq(){return this;},gt(){return this;},select(){return this;},maybeSingle:async()=>({data:{id:job.id,attempts:1,max_attempts:8},error:null})};
      if(table==='job_attempt_history')return {insert(row){calls.push({table,op:'insert',row});return Promise.resolve({error:null});}};
      throw new Error(`Unexpected table ${table}`);
    },
    rpc:async(name,args)=>{calls.push({rpc:name,args});if(name==='materialize_documents_for_inbound_event')return {data:{count:1,document_ids:[documentId],processing_run_ids:[],job_ids:[]},error:null};if(name==='release_clean_document_version_system')return {data:true,error:null};return {data:true,error:null};},
    storage:{from:bucket=>({download:async key=>{assert.equal(bucket,'shipment-documents');assert.equal(key,objectKey);return {data:new Blob([pdf]),error:null};}})},
  };
  const result=await processAttachmentIngestJob({adminClient:admin,job,workerId:'worker-1',resolveIntegrationCredentials:async()=>{throw new Error('manual intake must not need provider credentials');},requireSecurityScan:true,trackIntakeReceipts:true,fileScanner:{name:'test-scanner',scan:async()=>({status:'clean'})}});
  assert.equal(result.status,'succeeded');
  assert.ok(calls.some(x=>x.table==='document_security_scans'&&x.op==='insert'));
  assert.ok(calls.some(x=>x.rpc==='release_clean_document_version_system'));
  assert.ok(calls.some(x=>x.table==='intake_receipts'&&x.op==='upsert'));
  assert.ok(calls.some(x=>x.table==='intake_receipts'&&x.op==='update'&&x.row.receipt_state==='verified'));
  assert.ok(calls.some(x=>x.table==='jobs'&&x.op==='update'&&x.row.status==='succeeded'));
});

import { handleManualUpload } from '../src/http/manual-upload.mjs';

test('manual upload HTTP boundary requires bearer auth and idempotency key',async()=>{
  const noAuth=await handleManualUpload({request:{url:`/api/v1/tenants/${tenantId}/uploads`,headers:{},async *[Symbol.asyncIterator](){}}});
  assert.equal(noAuth.statusCode,401);
  const noKey=await handleManualUpload({request:{url:`/api/v1/tenants/${tenantId}/uploads`,headers:{authorization:'Bearer token','x-file-name':'a.pdf'},async *[Symbol.asyncIterator](){yield pdf;}}});
  assert.equal(noKey.statusCode,400);
});

test('manual upload HTTP boundary authenticates, checks tenant, and accepts a PDF',async()=>{
  const admin=fakeAdmin();
  const userClient={auth:{getUser:async()=>({data:{user:{id:'user-1'}},error:null})},from:table=>({select(){const q={eq(){return q;},maybeSingle:async()=>table==='tenant_memberships'?({data:{tenant_id:tenantId},error:null}):({data:{id:integrationId},error:null})};return q;}})};
  const request={url:`/api/v1/tenants/${tenantId}/uploads`,headers:{authorization:'Bearer token','idempotency-key':'client-req-987','x-file-name':'manifest.pdf','content-type':'application/pdf','content-length':String(pdf.length)},async *[Symbol.asyncIterator](){yield pdf;}};
  const result=await handleManualUpload({request,adminClientFactory:()=>admin,userClientFactory:()=>userClient});
  assert.equal(result.statusCode,202); assert.equal(result.body.accepted,true); assert.equal(result.body.intakeQueued,true); assert.equal(admin.state.rpc.some(x=>x.name==='complete_manual_upload_intake'),false);
});

import { encryptIntegrationCredentials, decryptIntegrationCredentials } from '../src/infra/integration-credentials.mjs';

test('integration credentials are AES-GCM encrypted and bound to tenant and integration',()=>{
  const env={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')};
  const credentials={accessToken:'private-access-token',refreshToken:'private-refresh-token',expiresAt:'2030-01-01T00:00:00.000Z'};
  const encrypted=encryptIntegrationCredentials({tenantId,integrationId,credentials,env});
  assert.equal(encrypted.ciphertext.includes('private-access-token'),false);
  assert.deepEqual(decryptIntegrationCredentials({tenantId,integrationId,encrypted,env}),credentials);
  assert.throws(()=>decryptIntegrationCredentials({tenantId:'123e4567-e89b-42d3-a456-426614174099',integrationId,encrypted,env}),/DECRYPTION_FAILED/);
  const tampered={...encrypted,auth_tag:Buffer.alloc(16,1).toString('base64')};
  assert.throws(()=>decryptIntegrationCredentials({tenantId,integrationId,encrypted:tampered,env}),/DECRYPTION_FAILED/);
});

import { downloadGmailAttachment, downloadGraphAttachment } from '../src/providers/google-microsoft-email.mjs';

test('Gmail attachment download decodes base64url and enforces decoded byte length',async()=>{
  const payload={data:pdf.toString('base64url'),size:pdf.length};
  const result=await downloadGmailAttachment({messageId:'message-1',attachmentId:'attachment-1',accessToken:'token',fetchImpl:async()=>response(JSON.stringify(payload),{'content-type':'application/json'})});
  assert.deepEqual(result.bytes,pdf); assert.equal(result.declaredSizeBytes,pdf.length);
  await assert.rejects(downloadGmailAttachment({messageId:'message-1',attachmentId:'attachment-1',accessToken:'token',fetchImpl:async()=>response(JSON.stringify({...payload,size:pdf.length+1}),{'content-type':'application/json'})}),e=>e.code==='GMAIL_ATTACHMENT_SIZE_INVALID');
});

test('Graph attachment downloader uses the Graph host and rejects redirects',async()=>{
  await assert.rejects(downloadGraphAttachment({messageId:'m1',attachmentId:'a1',accessToken:'token',fetchImpl:async()=>response('',{},302)}),e=>e.code==='PROVIDER_REDIRECT_REJECTED');
});

import { fetchGmailMessage, fetchGraphMessage } from '../src/providers/google-microsoft-email.mjs';
import { registerGmailMessage, registerGraphMessage } from '../src/services/provider-registration.mjs';

test('Gmail and Graph message fetchers accept only their fixed provider hosts',async()=>{
  const gmail=await fetchGmailMessage({messageId:'m1',accessToken:'token',fetchImpl:async()=>response(JSON.stringify({id:'m1',payload:{}}),{'content-type':'application/json'})});
  assert.equal(gmail.id,'m1');
  const graph=await fetchGraphMessage({messageId:'m2',accessToken:'token',fetchImpl:async()=>response(JSON.stringify({id:'m2',attachments:[]}),{'content-type':'application/json'})});
  assert.equal(graph.id,'m2');
});

test('email message registration creates durable attachment events with message correlation metadata',async()=>{
  const calls=[];
  const admin={rpc:async(name,args)=>{calls.push({name,args});return {data:[{inbound_event_id:'evt',attachment_ids:args.p_attachments.map((_,i)=>`123e4567-e89b-42d3-a456-42661417401${i+2}`),job_id:'job',duplicate:false}],error:null};}};
  const gmail=await registerGmailMessage({adminClient:admin,tenantId,integrationId,message:{id:'gmail-msg-1',threadId:'thread-1',payload:{parts:[{filename:'invoice.pdf',mimeType:'application/pdf',body:{attachmentId:'gmail-att-1',size:50}}]}}});
  const graph=await registerGraphMessage({adminClient:admin,tenantId,integrationId,message:{id:'graph-msg-1',attachments:[{'@odata.type':'#microsoft.graph.fileAttachment',id:'graph-att-1',name:'manifest.pdf',contentType:'application/pdf',size:60,isInline:false}]}});
  assert.equal(gmail.attachment_ids.length,1); assert.equal(graph.attachment_ids.length,1);
  assert.equal(calls[0].args.p_payload_metadata.messageId,'gmail-msg-1');
  assert.equal(calls[1].args.p_payload_metadata.messageId,'graph-msg-1');
});

test('credential resolver refuses a secret reference owned by another tenant',async()=>{
  const env={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,8).toString('base64')};
  const encrypted=encryptIntegrationCredentials({tenantId,integrationId,credentials:{accessToken:'token'},env});
  const admin={from:()=>({select(){return this;},eq(){return this;},single:async()=>({data:{tenant_id:integrationId,integration_id:integrationId,...encrypted},error:null})})};
  const { resolveIntegrationCredentials }=await import('../src/infra/integration-credentials.mjs');
  await assert.rejects(resolveIntegrationCredentials(admin,`supabase-encrypted:${integrationId}`,'meta_whatsapp',tenantId,env),/OWNER_MISMATCH/);
});

import { generateKeyPairSync, sign as signJwt } from 'node:crypto';
import { verifyGooglePubSubBearer } from '../src/providers/google-pubsub-auth.mjs';
import { handleGraphWebhook } from '../src/http/email-webhooks.mjs';

test('Google Pub/Sub OIDC verifier validates signed token claims and audience',async()=>{
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const jwk={...publicKey.export({format:'jwk'}),kid:'test-kid',use:'sig',alg:'RS256'};
  const b64=(value)=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const header=b64({alg:'RS256',kid:'test-kid',typ:'JWT'});
  const now=Math.floor(Date.now()/1000);
  const claims=b64({iss:'https://accounts.google.com',aud:'https://api.example/webhooks/google/gmail',email:'push@example.iam.gserviceaccount.com',email_verified:true,iat:now,exp:now+300});
  const input=`${header}.${claims}`;
  const token=`${input}.${signJwt('RSA-SHA256',Buffer.from(input),privateKey).toString('base64url')}`;
  const verified=await verifyGooglePubSubBearer({authorization:`Bearer ${token}`,audience:'https://api.example/webhooks/google/gmail',expectedEmail:'push@example.iam.gserviceaccount.com',fetchImpl:async()=>response(JSON.stringify({keys:[jwk]}),{'content-type':'application/json','cache-control':'public, max-age=300'})});
  assert.equal(verified.email,'push@example.iam.gserviceaccount.com');
  await assert.rejects(verifyGooglePubSubBearer({authorization:`Bearer ${token}`,audience:'https://wrong.example',expectedEmail:'push@example.iam.gserviceaccount.com',fetchImpl:async()=>response(JSON.stringify({keys:[jwk]}),{'content-type':'application/json'})}),/CLAIMS_INVALID/);
});

test('Graph webhook answers subscription validation and queues only verified message notifications',async()=>{
  const validation=await handleGraphWebhook({method:'POST',requestUrl:'/?validationToken=challenge-123',rawBody:Buffer.alloc(0)});
  assert.equal(validation.statusCode,200); assert.equal(validation.body,'challenge-123');
  const env={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64')};
  const encrypted=encryptIntegrationCredentials({tenantId,integrationId,credentials:{accessToken:'graph-token',clientState:'secret-state'},env});
  const credentialRow={tenant_id:tenantId,integration_id:integrationId,...encrypted};
  let queued;let subscriptionLookup;
  const admin={from:table=>{
    const filters=[];const q={select(){return q;},eq(key,value){filters.push([key,value]);return q;},maybeSingle:async()=>{if(table==='integrations')subscriptionLookup=filters;return {data:{id:integrationId,tenant_id:tenantId,secret_ref:`supabase-encrypted:${integrationId}`},error:null};},single:async()=>({data:credentialRow,error:null})};
    return q;
  },rpc:async(name,args)=>{queued={name,args};return {data:[{request_id:'sync-1',job_id:'job-1',duplicate:false}],error:null};}};
  const payload={value:[{subscriptionId:'sub-1',clientState:'secret-state',changeType:'created',resourceData:{id:'graph-message-1'}}]};
  const result=await handleGraphWebhook({method:'POST',requestUrl:'/webhooks/microsoft/graph',rawBody:Buffer.from(JSON.stringify(payload)),adminClient:admin,env});
  assert.equal(result.statusCode,202); assert.equal(queued.name,'register_integration_sync_request');
  assert.deepEqual(subscriptionLookup.find(([key])=>key==='graph_subscription_id'),['graph_subscription_id','sub-1']);
  assert.equal(queued.args.p_payload.messageId,'graph-message-1');
});

test('manual upload authenticates before consuming a large request body',async()=>{
  let bodyRead=false;
  const userClient={auth:{getUser:async()=>({data:{user:null},error:{message:'invalid'}})}};
  const request={url:`/api/v1/tenants/${tenantId}/uploads`,headers:{authorization:'Bearer bad-token','idempotency-key':'client-req-001','x-file-name':'manifest.pdf'},async *[Symbol.asyncIterator](){bodyRead=true;yield pdf;}};
  const result=await handleManualUpload({request,userClientFactory:()=>userClient});
  assert.equal(result.statusCode,401); assert.equal(bodyRead,false);
});

import { handleGmailPubSubWebhook } from '../src/http/email-webhooks.mjs';

test('Gmail Pub/Sub webhook authenticates and queues a history sync without fetching mailbox data',async()=>{
  const rawBody=Buffer.from(JSON.stringify({message:{data:Buffer.from(JSON.stringify({emailAddress:'mail@example.com',historyId:'200'})).toString('base64')}}));
  let queued;
  const query={select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id:integrationId,tenant_id:tenantId},error:null})};
  const admin={from:()=>query,rpc:async(name,args)=>{queued={name,args};return {data:[{request_id:'sync-1',job_id:'job-1',duplicate:false}],error:null};}};
  const result=await handleGmailPubSubWebhook({headers:{authorization:'Bearer signed-token'},rawBody,adminClient:admin,env:{GMAIL_PUBSUB_AUDIENCE:'https://api.example/gmail',GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL:'push@example.com'},verifyPushToken:async()=>({email:'push@example.com'})});
  assert.equal(result.statusCode,204); assert.equal(queued.name,'register_integration_sync_request');
  assert.equal(queued.args.p_payload.historyId,'200');
});

test('email sync worker registers Gmail history messages before advancing the encrypted cursor',async()=>{
  const env={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,6).toString('base64')};
  const encrypted=encryptIntegrationCredentials({tenantId,integrationId,credentials:{accessToken:'gmail-token',historyId:'100'},env});
  let storedCredentials={tenant_id:tenantId,integration_id:integrationId,...encrypted};
  const job={id:'123e4567-e89b-42d3-a456-426614174099',tenant_id:tenantId,entity_id:'123e4567-e89b-42d3-a456-426614174098',entity_type:'integration_sync_request',stage:'integration_sync',status:'leased',lease_owner:'worker-1'};
  const request={id:job.entity_id,tenant_id:tenantId,integration_id:integrationId,provider:'gmail',payload:{historyId:'200'},status:'queued'};
  const calls=[]; let completedRequest=false;
  const admin={from:table=>{
    if(table==='integration_sync_requests') return {
      select(){return this;},eq(){return this;},single:async()=>({data:request,error:null}),
      update(){const q={eq(){return q;},select(){return q;},maybeSingle:async()=>{completedRequest=true;return {data:{id:request.id},error:null};}};return q;},
    };
    if(table==='integrations') return {
      select(){return this;},eq(){return this;},single:async()=>({data:{id:integrationId,tenant_id:tenantId,provider:'gmail',channel:'email',status:'active',secret_ref:`supabase-encrypted:${integrationId}`},error:null}),
      update(){const q={eq(){return q;},then(resolve){return Promise.resolve({error:null}).then(resolve);}};return q;},
    };
    if(table==='integration_credentials') return {
      select(){return this;},eq(){return this;},single:async()=>({data:storedCredentials,error:null}),
      upsert:async(values)=>{storedCredentials=values;return {error:null};},
    };
    if(table==='jobs') return {update(values){calls.push(values);return this;},eq(){return this;},gt(){return this;},select(){return this;},maybeSingle:async()=>({data:{id:job.id},error:null})};
  },rpc:async(name,args)=>{calls.push({name,args});return {data:[{inbound_event_id:'evt',attachment_ids:['123e4567-e89b-42d3-a456-426614174002'],job_id:'ingest-job',duplicate:false}],error:null};}};
  const fetchImpl=async(url)=>String(url).includes('/history?')
    ? response(JSON.stringify({history:[{messagesAdded:[{message:{id:'gmail-message-1'}}]}],historyId:'200'}),{'content-type':'application/json'})
    : response(JSON.stringify({id:'gmail-message-1',payload:{parts:[{filename:'invoice.pdf',mimeType:'application/pdf',body:{attachmentId:'att-1',size:20}}]}}),{'content-type':'application/json'});
  const result=await processIntegrationSyncJob({adminClient:admin,job,workerId:'worker-1',resolveIntegrationCredentials:async(ref,provider,owner)=>decryptIntegrationCredentials({tenantId:owner,integrationId,encrypted:storedCredentials,env}),fetchImpl,env});
  assert.equal(result.status,'succeeded'); assert.equal(completedRequest,true);
  const decrypted=decryptIntegrationCredentials({tenantId,integrationId,encrypted:storedCredentials,env});
  assert.equal(decrypted.historyId,'200');
  assert.ok(calls.some(x=>x.name==='register_inbound_intake_v2'));
});

test('large Gmail history backfills checkpoint progress and yield instead of holding one lease indefinitely',async()=>{
  const env={INTEGRATION_SECRET_ENCRYPTION_KEY:Buffer.alloc(32,5).toString('base64')};
  const encrypted=encryptIntegrationCredentials({tenantId,integrationId,credentials:{accessToken:'gmail-token',historyId:'100'},env});
  const storedCredentials={tenant_id:tenantId,integration_id:integrationId,...encrypted};
  const job={id:'123e4567-e89b-42d3-a456-426614174099',tenant_id:tenantId,entity_id:'123e4567-e89b-42d3-a456-426614174098',entity_type:'integration_sync_request',stage:'integration_sync',status:'leased',lease_owner:'worker-1'};
  const request={id:job.entity_id,tenant_id:tenantId,integration_id:integrationId,provider:'gmail',payload:{historyId:'500'},status:'queued'};
  let savedProgress; const jobUpdates=[]; let pageCalls=0; let yielded=false;
  const admin={from:table=>{
    if(table==='integration_sync_requests') return {select(){return this;},eq(){return this;},single:async()=>({data:request,error:null}),update(values){savedProgress=values.payload;const q={eq(){return q;},select(){return q;},maybeSingle:async()=>({data:{id:request.id},error:null})};return q;}};
    if(table==='integrations') return {select(){return this;},eq(){return this;},single:async()=>({data:{id:integrationId,tenant_id:tenantId,provider:'gmail',channel:'email',status:'active',secret_ref:`supabase-encrypted:${integrationId}`},error:null})};
    if(table==='integration_credentials') return {select(){return this;},eq(){return this;},single:async()=>({data:storedCredentials,error:null})};
    if(table==='jobs') return {update(values){jobUpdates.push(values);return this;},eq(){return this;},gt(){return this;},select(){return this;},maybeSingle:async()=>({data:{id:job.id},error:null})};
  },rpc:async(name)=>{if(name==='yield_processing_job'){yielded=true;return {data:'retry_wait',error:null};}throw new Error(`Unexpected RPC ${name}`);}};
  const fetchImpl=async()=>{pageCalls++;return response(JSON.stringify({history:[],historyId:'500',nextPageToken:`page-${pageCalls}`}),{'content-type':'application/json'});};
  const result=await processIntegrationSyncJob({adminClient:admin,job,workerId:'worker-1',resolveIntegrationCredentials:async()=>decryptIntegrationCredentials({tenantId,integrationId,encrypted:storedCredentials,env}),fetchImpl,env});
  assert.equal(result.status,'yielded'); assert.equal(pageCalls,5); assert.equal(savedProgress.historySyncInitialized,true); assert.equal(savedProgress.nextPageToken,'page-5');
  assert.equal(yielded,true);
});

test('manual upload admission control caps aggregate in-flight bytes before buffering',async()=>{
  const userClient={auth:{getUser:async()=>({data:{user:{id:'user-1'}},error:null})},from:()=>({select(){const q={eq(){return q;},maybeSingle:async()=>({data:{tenant_id:tenantId},error:null})};return q;}})};
  const admin=fakeAdmin(); let bodyStarted=false; let releaseBody;
  const gate=new Promise(resolve=>{releaseBody=resolve;});
  const firstRequest={url:`/api/v1/tenants/${tenantId}/uploads`,headers:{authorization:'Bearer token','idempotency-key':'client-req-large1','x-file-name':'large.pdf','content-type':'application/pdf','content-length':String(40*1024*1024)},async *[Symbol.asyncIterator](){bodyStarted=true;await gate;yield pdf;}};
  const firstPromise=handleManualUpload({request:firstRequest,userClientFactory:()=>userClient,adminClientFactory:()=>admin});
  while(!bodyStarted) await Promise.resolve();
  const secondRequest={url:`/api/v1/tenants/${tenantId}/uploads`,headers:{authorization:'Bearer token','idempotency-key':'client-req-large2','x-file-name':'large2.pdf','content-type':'application/pdf','content-length':String(40*1024*1024)},resume(){}};
  const second=await handleManualUpload({request:secondRequest,userClientFactory:()=>userClient,adminClientFactory:()=>admin});
  assert.equal(second.statusCode,429);
  releaseBody();
  const first=await firstPromise;
  assert.equal(first.statusCode,413);
});
