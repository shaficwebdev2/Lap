import test from 'node:test';
import assert from 'node:assert/strict';
import { processAttachmentIngestJob } from '../src/services/intake-worker.mjs';

const tenantId='123e4567-e89b-42d3-a456-426614174000';
const eventId='123e4567-e89b-42d3-a456-426614174001';
const integrationId='123e4567-e89b-42d3-a456-426614174002';
const attachmentId='123e4567-e89b-42d3-a456-426614174003';
const jobId='123e4567-e89b-42d3-a456-426614174004';

test('worker dead-letters scanner-missing intake without provider download or document materialization',async()=>{
 const calls=[];let jobPatch=null;
 const adminClient={
  from(table){
   if(table==='inbound_events')return {select(){return this;},eq(){return this;},single:async()=>({data:{id:eventId,tenant_id:tenantId,integration_id:integrationId,provider:'manual',provider_event_id:'manual:request-123',payload_metadata:{},channel:'manual'},error:null})};
   if(table==='inbound_attachments')return {select(){return this;},eq(){return this;},order:async()=>({data:[{id:attachmentId,provider_attachment_id:'manual-0',original_filename:'manifest.pdf',declared_media_type:'application/pdf',declared_size_bytes:10,status:'pending',storage_object_key:null,attachment_index:0}],error:null})};
   if(table==='integrations')return {select(){return this;},eq(){return this;},single:async()=>({data:{id:integrationId,provider:'manual',channel:'manual',status:'active',secret_ref:null},error:null})};
   if(table==='jobs')return {select(){return this;},update(patch){jobPatch=patch;return this;},eq(){return this;},gt(){return this;},maybeSingle:async()=>jobPatch?({data:{id:jobId},error:null}):({data:{attempts:1,max_attempts:8},error:null})};
   throw new Error(`Unexpected table ${table}`);
  },
  rpc:async(name,args)=>{calls.push({name,args});return {data:true,error:null};},
 };
 const job={id:jobId,tenant_id:tenantId,entity_id:eventId,status:'leased',lease_owner:'worker-1',attempts:1};
 await assert.rejects(()=>processAttachmentIngestJob({adminClient,job,workerId:'worker-1',resolveIntegrationCredentials:async()=>{throw new Error('must not resolve credentials');},requireSecurityScan:true,fileScanner:null}),/MALWARE_SCANNER_NOT_CONFIGURED/);
 assert.equal(jobPatch.status,'dead_letter');
 assert.equal(jobPatch.last_error_code,'MALWARE_SCANNER_NOT_CONFIGURED');
 assert.equal(calls.some(x=>x.name==='materialize_documents_for_inbound_event'),false);
});
