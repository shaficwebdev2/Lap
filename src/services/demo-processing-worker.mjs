import { createHash } from 'node:crypto';
import { assessLanguage, classifyDocument } from '../document-processing/classifier.mjs';
import { extractBillOfLadingFields } from '../document-processing/bill-of-lading-extractor.mjs';
import { extractCommercialInvoiceFields } from '../document-processing/commercial-invoice-extractor.mjs';
import { extractPackingListFields } from '../document-processing/packing-list-extractor.mjs';
import { extractCargoManifestFields } from '../document-processing/cargo-manifest-extractor.mjs';
import { extractDeliveryOrderFields } from '../document-processing/delivery-order-extractor.mjs';
import { extractCertificateOfOriginFields } from '../document-processing/certificate-of-origin-extractor.mjs';
import { extractDocumentText } from './document-processing-worker.mjs';
import { scanFileBuffer } from '../providers/file-scanner.mjs';

const REQUIRED_SCOPES=['receive','store','process','display','retain'];
function fail(code){const error=new Error(code);error.code=code;throw error;}
function safeErrorCode(error){const raw=String(error?.code??error?.message??'DEMO_PROCESSING_FAILED').split(':')[0];return /^[A-Z0-9_]{3,80}$/.test(raw)?raw:'DEMO_PROCESSING_FAILED';}
function extractFields(type,extracted){
 const pages=extracted.pages?.length?extracted.pages:[{pageNumber:1,text:extracted.text,confidence:null}];
 if(type==='bill_of_lading')return extractBillOfLadingFields({pages,layoutPages:extracted.layoutPages??[],ocrEngine:extracted.engine});
 if(type==='commercial_invoice')return extractCommercialInvoiceFields({pages,layoutPages:extracted.layoutPages??[],ocrEngine:extracted.engine});
 if(type==='packing_list')return extractPackingListFields({pages,layoutPages:extracted.layoutPages??[],ocrEngine:extracted.engine});
 if(type==='cargo_manifest')return extracted.engine==='poppler_pdftotext'&&extracted.layoutPages?.length?extractCargoManifestFields({pages:extracted.layoutPages,ocrEngine:extracted.engine}):null;
 if(type==='delivery_order')return extractDeliveryOrderFields({pages,ocrEngine:extracted.engine});
 if(type==='certificate_of_origin')return extractCertificateOfOriginFields({pages,ocrEngine:extracted.engine});
 return null;
}
async function queryOne(client,table,columns,filters){
 let q=client.from(table).select(columns);for(const [key,value] of Object.entries(filters))q=q.eq(key,value);const {data,error}=await q.maybeSingle();if(error)fail(`${table.toUpperCase()}_LOOKUP_FAILED`);return data;
}
export async function claimDemoProcessingJobs(adminClient,{workerId,limit=1,leaseSeconds=120}){
 const {data,error}=await adminClient.rpc('platform_claim_demo_processing_jobs',{p_worker_id:workerId,p_limit:limit,p_lease_seconds:leaseSeconds});if(error)fail('DEMO_PROCESSING_CLAIM_FAILED');return data??[];
}
export async function processDemoProcessingJob({adminClient,job,workerId,ocrProvider=null,heartbeatIntervalMs=30000,maxRuntimeSeconds=900}){
 if(!job?.id||job.status!=='leased'||job.lease_owner!==workerId||!job.demo_workspace_id||!job.demo_document_id)fail('DEMO_PROCESSING_LEASE_NOT_OWNED');
 let heartbeatBusy=false;let leaseLost=false;const processingStartedAt=Date.now();
 const heartbeat=setInterval(async()=>{if(heartbeatBusy||leaseLost)return;if(Date.now()-processingStartedAt>maxRuntimeSeconds*1000){leaseLost=true;return;}heartbeatBusy=true;try{const result=await adminClient.rpc('platform_heartbeat_demo_processing_job',{p_job_id:job.id,p_worker_id:workerId,p_lease_seconds:120});if(result.error||result.data!==true)leaseLost=true;}catch{leaseLost=true;}finally{heartbeatBusy=false;}},heartbeatIntervalMs);
 try{
  const workspace=await queryOne(adminClient,'platform_demo_workspaces','id,prospect_id,consent_id,status,expires_at,legal_hold,processing_profile_version',{id:job.demo_workspace_id});
  if(!workspace||workspace.status!=='ready'||workspace.legal_hold||new Date(workspace.expires_at).getTime()<=Date.now()||workspace.consent_id!==job.consent_id)fail('DEMO_WORKSPACE_NOT_ACTIVE');
  const consent=await queryOne(adminClient,'platform_prospect_consents','id,status,permitted_scopes,expires_at',{id:workspace.consent_id,prospect_id:workspace.prospect_id});
  if(!consent||consent.status!=='active'||(consent.expires_at&&new Date(consent.expires_at).getTime()<=Date.now())||!REQUIRED_SCOPES.every(x=>(consent.permitted_scopes??[]).includes(x)))fail('ACTIVE_PROSPECT_CONSENT_REQUIRED');
  const document=await queryOne(adminClient,'platform_demo_documents','id,demo_workspace_id,prospect_id,consent_id,storage_key,sha256_hex,byte_size,detected_media_type,upload_status,scan_status',{id:job.demo_document_id,demo_workspace_id:job.demo_workspace_id});
  if(!document||document.consent_id!==job.consent_id||document.upload_status!=='clean'||document.scan_status!=='clean')fail('DEMO_DOCUMENT_NOT_CLEAN');
  const run=await queryOne(adminClient,'platform_demo_processing_runs','id,source_sha256_hex,consent_id,processing_profile_version,status',{job_id:job.id});
  if(!run||run.consent_id!==job.consent_id||run.source_sha256_hex!==document.sha256_hex||run.processing_profile_version!==workspace.processing_profile_version)fail('DEMO_PROCESSING_SNAPSHOT_MISMATCH');
  const started=await adminClient.rpc('platform_start_demo_processing_job',{p_job_id:job.id,p_worker_id:workerId});if(started.error||started.data!==true)fail('DEMO_PROCESSING_START_CONFLICT');
  const downloaded=await adminClient.storage.from('prospect-demo-documents').download(document.storage_key);if(downloaded.error||!downloaded.data)fail('DEMO_ORIGINAL_DOWNLOAD_FAILED');
  const bytes=Buffer.from(await downloaded.data.arrayBuffer());if(bytes.length!==Number(document.byte_size))fail('DEMO_ORIGINAL_SIZE_MISMATCH');
  const sha256=createHash('sha256').update(bytes).digest('hex');if(sha256!==document.sha256_hex)fail('DEMO_ORIGINAL_HASH_MISMATCH');
  if(leaseLost)fail('DEMO_JOB_LEASE_LOST');
  const extracted=await extractDocumentText({bytes,mediaType:document.detected_media_type,tenantId:workspace.id,documentId:document.id,ocrProvider});
  if(leaseLost)fail('DEMO_JOB_LEASE_LOST');
  const rawTextSha256=extracted.text?createHash('sha256').update(extracted.text,'utf8').digest('hex'):null;
  const language=extracted.text?assessLanguage(extracted.text):{status:'unavailable'};
  let classification={type:'unknown',confidence:null,calibrated:false,reasons:[]};let errorCode=extracted.needsReviewCode??null;let fieldExtraction=null;
  if(!errorCode){if(language.status!=='probable_english')errorCode=language.status==='non_english_or_mixed'?'NON_ENGLISH_OR_MIXED_DOCUMENT':'DOCUMENT_LANGUAGE_UNCONFIRMED';else{classification=classifyDocument(extracted.text);if(classification.type==='unknown')errorCode='DOCUMENT_TYPE_UNCONFIRMED';else{fieldExtraction=extractFields(classification.type,extracted);if(!fieldExtraction)errorCode='FIELD_EXTRACTION_NOT_AVAILABLE_FOR_DOCUMENT_TYPE';else errorCode='HUMAN_REVIEW_REQUIRED';}}}
  if(extracted.text.length<40&&!errorCode)errorCode='INSUFFICIENT_TEXT_FOR_CLASSIFICATION';
  const payload={schema_version:fieldExtraction?.schemaVersion??'demo-v1',document_type:classification.type,page_count:Math.max(1,extracted.pages?.length??1),fields:fieldExtraction?.fields??[],evidence:fieldExtraction?.evidence??[],confidence_note:'OCR confidence is not proof of field correctness. Demo extraction is uncalibrated until measured against verified labels.'};
  const completed=await adminClient.rpc('platform_complete_demo_processing_job',{p_job_id:job.id,p_worker_id:workerId,p_document_type:classification.type,p_classification_confidence:classification.confidence,p_language_status:language.status,p_raw_text_sha256_hex:rawTextSha256,p_ocr_engine:extracted.engine,p_ocr_engine_version:extracted.engineVersion,p_extraction_payload:payload,p_run_status:'needs_review',p_error_code:errorCode});
  if(completed.error||completed.data!==true)fail('DEMO_PROCESSING_COMPLETION_FAILED');
  return {status:'needs_review',document_type:classification.type,field_count:fieldExtraction?.fields?.length??0,error_code:errorCode,ocr_engine:extracted.engine??null};
 }catch(error){
  const code=safeErrorCode(error);try{await adminClient.rpc('platform_fail_demo_processing_job',{p_job_id:job.id,p_worker_id:workerId,p_error_code:code,p_retry_delay_seconds:60});}catch{}
  return {status:'failed_or_retry_scheduled',error_code:code};
 }finally{clearInterval(heartbeat);}
}

export async function reconcileDemoUploadReservations({adminClient,scanner,limit=10,olderThanMinutes=15}){
 if(!scanner)return {checked:0,recovered:0,failed:0};
 const cutoff=new Date(Date.now()-olderThanMinutes*60*1000).toISOString();const {data:rows,error}=await adminClient.from('platform_demo_documents').select('id,demo_workspace_id,consent_id,storage_key,byte_size,sha256_hex,detected_media_type,uploaded_by,upload_status,scan_status,created_at').eq('upload_status','scanning').eq('scan_status','pending').lt('created_at',cutoff).order('created_at',{ascending:true}).limit(limit);if(error)throw new Error('DEMO_UPLOAD_RECONCILIATION_LOOKUP_FAILED');let recovered=0,failed=0;
 for(const doc of rows??[]){try{const workspace=await queryOne(adminClient,'platform_demo_workspaces','id,consent_id,status,expires_at,legal_hold',{id:doc.demo_workspace_id});if(!workspace||workspace.status!=='ready'||workspace.legal_hold||new Date(workspace.expires_at).getTime()<=Date.now()||workspace.consent_id!==doc.consent_id)continue;const consent=await queryOne(adminClient,'platform_prospect_consents','id,status,permitted_scopes,expires_at',{id:doc.consent_id});if(!consent||consent.status!=='active'||(consent.expires_at&&new Date(consent.expires_at).getTime()<=Date.now())||!REQUIRED_SCOPES.every(x=>(consent.permitted_scopes??[]).includes(x)))continue;const downloaded=await adminClient.storage.from('prospect-demo-documents').download(doc.storage_key);if(downloaded.error||!downloaded.data)throw new Error('DEMO_UPLOAD_OBJECT_MISSING');const bytes=Buffer.from(await downloaded.data.arrayBuffer());if(bytes.length!==Number(doc.byte_size)||createHash('sha256').update(bytes).digest('hex')!==doc.sha256_hex)throw new Error('DEMO_UPLOAD_HASH_MISMATCH');const scan=await scanFileBuffer({buffer:bytes,scanner});const result=await adminClient.rpc('platform_finalize_demo_document_scan',{p_actor_user_id:doc.uploaded_by,p_demo_document_id:doc.id,p_scan_status:scan.status,p_scanner_name:scan.scannerName,p_scanner_version:scan.scannerVersion,p_threat_name:scan.threatName,p_error_code:scan.errorCode});if(result.error)throw new Error('DEMO_UPLOAD_SCAN_FINALIZATION_FAILED');recovered++;}catch(error){const code=String(error?.message??'DEMO_UPLOAD_RECONCILIATION_FAILED').split(':')[0];if(['DEMO_UPLOAD_OBJECT_MISSING','DEMO_UPLOAD_HASH_MISMATCH'].includes(code)){await adminClient.rpc('platform_fail_demo_document_upload',{p_actor_user_id:doc.uploaded_by,p_demo_document_id:doc.id,p_error_code:code});failed++;}}}
 return {checked:(rows??[]).length,recovered,failed};
}

export async function cleanupExpiredDemoPagePreviews({adminClient,limit=50}){
 const cutoff=new Date().toISOString();
 const {data:rows,error}=await adminClient.from('platform_demo_document_page_previews')
  .select('id,storage_key').lt('expires_at',cutoff).order('expires_at',{ascending:true}).limit(limit);
 if(error)throw new Error('DEMO_PAGE_PREVIEW_EXPIRY_LOOKUP_FAILED');
 let removed=0,failed=0;
 for(const row of rows??[]){
  const deletion=await adminClient.storage.from('prospect-demo-documents').remove([row.storage_key]);
  if(deletion.error){failed++;continue;}
  const deleted=await adminClient.from('platform_demo_document_page_previews').delete().eq('id',row.id);
  if(deleted.error){failed++;continue;}
  removed++;
 }
 return {checked:(rows??[]).length,removed,failed};
}

export async function runDemoProcessingBatch({adminClient,workerId,limit=1,leaseSeconds=120,ocrProvider=null,scanner=null,enabled=process.env.ENABLE_DEMO_PROCESSING==='true'}){
 if(!enabled)return {claimed:0,failed:0,recovered:0,uploadRecovery:{checked:0,recovered:0,failed:0},maintenance_warnings:[],results:[]};
 const maintenanceWarnings=[];
 let recovered=0,expired=0,cancelled=0,uploadRecovery={checked:0,recovered:0,failed:0},pagePreviewCleanup={checked:0,removed:0,failed:0};
 // Maintenance is best-effort. A broken cleanup RPC must never prevent the
 // durable claim operation from taking available jobs off the queue.
 try{
  const reclaimed=await adminClient.rpc('platform_reclaim_expired_demo_jobs',{p_limit:50,p_retry_delay_seconds:60});
  if(reclaimed.error)maintenanceWarnings.push('DEMO_JOB_RECLAMATION_FAILED');
  else recovered=Number(reclaimed.data?.recovered??0);
 }catch{maintenanceWarnings.push('DEMO_JOB_RECLAMATION_FAILED');}
 try{
  const expiry=await adminClient.rpc('platform_expire_demo_workspaces',{p_limit:100});
  if(expiry.error)maintenanceWarnings.push('DEMO_WORKSPACE_EXPIRY_FAILED');
  else expired=Number(expiry.data?.expired??0);
 }catch{maintenanceWarnings.push('DEMO_WORKSPACE_EXPIRY_FAILED');}
 try{
  const cleanup=await adminClient.rpc('platform_cancel_ineligible_demo_jobs',{p_limit:100});
  if(cleanup.error)maintenanceWarnings.push('DEMO_JOB_SCOPE_CLEANUP_FAILED');
  else cancelled=Number(cleanup.data?.cancelled??0);
 }catch{maintenanceWarnings.push('DEMO_JOB_SCOPE_CLEANUP_FAILED');}
 try{uploadRecovery=await reconcileDemoUploadReservations({adminClient,scanner,limit:10});}
 catch{maintenanceWarnings.push('DEMO_UPLOAD_RECONCILIATION_FAILED');}
 try{pagePreviewCleanup=await cleanupExpiredDemoPagePreviews({adminClient,limit:50});}
 catch{maintenanceWarnings.push('DEMO_PAGE_PREVIEW_EXPIRY_CLEANUP_FAILED');}
 let maxRuntimeSeconds=900;
 try{
  const policyQuery=adminClient.from('platform_demo_quota_policies').select('max_runtime_seconds').eq('id',true);
  if(typeof policyQuery.single==='function'){
   const {data:policy,error:policyError}=await policyQuery.single();
   if(policyError)maintenanceWarnings.push('DEMO_QUOTA_POLICY_LOOKUP_FAILED');
   else maxRuntimeSeconds=Number(policy?.max_runtime_seconds??900);
  }
 }catch{maintenanceWarnings.push('DEMO_QUOTA_POLICY_LOOKUP_FAILED');}
 const jobs=await claimDemoProcessingJobs(adminClient,{workerId:`demo-${workerId}`.slice(0,120),limit,leaseSeconds});
 const results=await Promise.all(jobs.map(async job=>{
  const result=await processDemoProcessingJob({adminClient,job,workerId:`demo-${workerId}`.slice(0,120),ocrProvider,maxRuntimeSeconds});
  return {ok:result.status==='needs_review',jobId:job.id,...result};
 }));
 return {claimed:jobs.length,failed:results.filter(x=>!x.ok).length,recovered,expired,cancelled,uploadRecovery,pagePreviewCleanup,maintenance_warnings:maintenanceWarnings,results};
}
