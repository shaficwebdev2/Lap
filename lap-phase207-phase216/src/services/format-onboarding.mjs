import { randomUUID } from 'node:crypto';
import { requireTenantPermission } from './review-workspace.mjs';
import { inspectFormatSample, FormatSampleRejectedError } from '../core/format-sample-inspection.mjs';
import { createFormatSampleStorageKey } from '../core/format-sample-storage-key.mjs';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function fail(code){const e=new Error(code);e.code=code;throw e;}
function db(error,code){if(error)fail(code);}
function safeName(value){return String(value??'').trim();}

function boundFormatAnalysisResult(result){
 if(Buffer.byteLength(JSON.stringify(result),'utf8')<=60000)return result;
 const bounded={...result,status:'manual_review_required',analysis_truncated:true,reason:'The structural report exceeded the safe database payload limit. Use a smaller representative sample or request manual format inspection.'};
 delete bounded.mapping_proposals;
 if(Array.isArray(bounded.headers))bounded.headers=bounded.headers.slice(0,80);
 if(Array.isArray(bounded.columns))bounded.columns=bounded.columns.slice(0,80);
 if(Array.isArray(bounded.elements))bounded.elements=bounded.elements.slice(0,100);
 if(Array.isArray(bounded.element_paths))bounded.element_paths=bounded.element_paths.slice(0,100);
 if(Array.isArray(bounded.element_sequence))bounded.element_sequence=bounded.element_sequence.slice(0,100);
 if(Array.isArray(bounded.namespace_declarations))bounded.namespace_declarations=bounded.namespace_declarations.slice(0,100);
 if(Array.isArray(bounded.child_order))bounded.child_order=bounded.child_order.slice(0,60).map(item=>({...item,child_names:(item.child_names??[]).slice(0,40)}));
 bounded.truncated=true;
 while(Buffer.byteLength(JSON.stringify(bounded),'utf8')>60000){
  if(Array.isArray(bounded.element_sequence)&&bounded.element_sequence.length){bounded.element_sequence=bounded.element_sequence.slice(0,Math.floor(bounded.element_sequence.length/2));continue;}
  if(Array.isArray(bounded.namespace_declarations)&&bounded.namespace_declarations.length){bounded.namespace_declarations=bounded.namespace_declarations.slice(0,Math.floor(bounded.namespace_declarations.length/2));continue;}
  if(Array.isArray(bounded.element_paths)&&bounded.element_paths.length){bounded.element_paths=bounded.element_paths.slice(0,Math.floor(bounded.element_paths.length/2));continue;}
  if(Array.isArray(bounded.child_order)&&bounded.child_order.length){bounded.child_order=bounded.child_order.slice(0,Math.floor(bounded.child_order.length/2));continue;}
  if(Array.isArray(bounded.columns)&&bounded.columns.length){bounded.columns=bounded.columns.slice(0,Math.floor(bounded.columns.length/2));continue;}
  if(Array.isArray(bounded.headers)&&bounded.headers.length){bounded.headers=bounded.headers.slice(0,Math.floor(bounded.headers.length/2));continue;}
  break;
 }
 return bounded;
}

export async function createFormatOnboardingSession(userClient,adminClient,{tenantId,actorUserId,label,changeReason=null}){
 await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'company.settings.manage'});
 const name=safeName(label);if(!name||name.length>160)fail('FORMAT_ONBOARDING_LABEL_INVALID');
 const reason=changeReason===null?null:safeName(changeReason);if(reason!==null&&(!reason||reason.length>500))fail('FORMAT_ONBOARDING_REASON_INVALID');
 const {data,error}=await adminClient.from('format_onboarding_sessions').insert({tenant_id:tenantId,label:name,change_reason:reason,status:'collecting_samples',created_by:actorUserId}).select('id,tenant_id,label,change_reason,status,created_by,created_at,updated_at').single();
 db(error,'FORMAT_ONBOARDING_SESSION_CREATE_FAILED');return data;
}

export async function listFormatOnboardingSessions(userClient,adminClient,{tenantId,actorUserId}){
 await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'company.settings.manage'});
 const {data,error}=await adminClient.from('format_onboarding_sessions').select('id,tenant_id,label,change_reason,status,created_by,created_at,updated_at').eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(100);
 db(error,'FORMAT_ONBOARDING_SESSION_LIST_FAILED');return data??[];
}

export async function addFormatSample(userClient,adminClient,{tenantId,sessionId,actorUserId,bytes,filename,declaredMediaType}){
 await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'company.settings.manage'});
 if(!UUID.test(sessionId??''))fail('FORMAT_ONBOARDING_SESSION_ID_INVALID');
 let inspected;try{inspected=inspectFormatSample({bytes,originalFilename:filename,declaredMediaType});}catch(error){if(error instanceof FormatSampleRejectedError)fail(error.code);throw error;}
 const {data:session,error:sessionError}=await adminClient.from('format_onboarding_sessions').select('id,status').eq('tenant_id',tenantId).eq('id',sessionId).maybeSingle();
 db(sessionError,'FORMAT_ONBOARDING_SESSION_LOAD_FAILED');if(!session)fail('FORMAT_ONBOARDING_SESSION_NOT_FOUND');if(!['collecting_samples','analysis_failed'].includes(session.status))fail('FORMAT_ONBOARDING_SESSION_NOT_ACCEPTING_SAMPLES');
 const {data:duplicate,error:duplicateError}=await adminClient.from('format_onboarding_samples').select('id,session_id,original_filename,format,sha256_hex').eq('tenant_id',tenantId).eq('session_id',sessionId).eq('sha256_hex',inspected.sha256Hex).maybeSingle();
 db(duplicateError,'FORMAT_SAMPLE_DEDUP_LOOKUP_FAILED');if(duplicate)return {sample:duplicate,duplicate:true};
 const sampleId=randomUUID();const objectKey=createFormatSampleStorageKey({tenantId,sampleId,sha256Hex:inspected.sha256Hex,extension:inspected.extension});
 const {error:uploadError}=await adminClient.storage.from('format-samples').upload(objectKey,bytes,{contentType:inspected.detectedMediaType,upsert:false,cacheControl:'0'});
 if(uploadError)fail('FORMAT_SAMPLE_STORAGE_UPLOAD_FAILED');
 const row={id:sampleId,tenant_id:tenantId,session_id:sessionId,original_filename:inspected.originalFilename,extension:inspected.extension,format:inspected.format,detected_media_type:inspected.detectedMediaType,declared_media_type:declaredMediaType??null,byte_size:inspected.byteSize,sha256_hex:inspected.sha256Hex,storage_bucket:'format-samples',storage_object_key:objectKey,processing_strategy:inspected.processingStrategy,content_safety:inspected.contentSafety,uploaded_by:actorUserId,scan_status:inspected.archiveInspectionRequired?'quarantined':'pending'};
 const {data,error}=await adminClient.from('format_onboarding_samples').insert(row).select('id,tenant_id,session_id,original_filename,format,byte_size,sha256_hex,processing_strategy,content_safety,scan_status,created_at').single();
 if(error){await adminClient.storage.from('format-samples').remove([objectKey]).catch(()=>{});fail('FORMAT_SAMPLE_REGISTER_FAILED');}
 if(data?.duplicate){await adminClient.storage.from('format-samples').remove([objectKey]).catch(()=>{});return {sample:data.sample,duplicate:true};}
 return {sample:data?.sample??data,duplicate:false};
}

export async function listFormatSamples(userClient,adminClient,{tenantId,sessionId,actorUserId}){
 await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'company.settings.manage'});
 const {data:session,error:sessionError}=await adminClient.from('format_onboarding_sessions').select('id').eq('tenant_id',tenantId).eq('id',sessionId).maybeSingle();db(sessionError,'FORMAT_ONBOARDING_SESSION_LOAD_FAILED');if(!session)fail('FORMAT_ONBOARDING_SESSION_NOT_FOUND');
 const {data,error}=await adminClient.from('format_onboarding_samples').select('id,original_filename,format,detected_media_type,byte_size,sha256_hex,processing_strategy,content_safety,scan_status,analysis_status,analysis_result,analyzed_at,analysis_version,created_at').eq('tenant_id',tenantId).eq('session_id',sessionId).order('created_at',{ascending:true}).limit(100);
 db(error,'FORMAT_SAMPLE_LIST_FAILED');return data??[];
}

export async function createPlatformFormatOnboardingSession(adminClient,{tenantId,actorUserId,label,changeReason=null,reason}){
 const name=safeName(label);if(!name||name.length>160)fail('FORMAT_ONBOARDING_LABEL_INVALID');
 const change=changeReason===null?null:safeName(changeReason);if(change!==null&&(!change||change.length>500))fail('FORMAT_ONBOARDING_REASON_INVALID');
 if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>500)fail('PLATFORM_CHANGE_REASON_REQUIRED');
 const {data,error}=await adminClient.rpc('platform_create_format_onboarding_session',{p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_label:name,p_change_reason:change,p_reason:reason.trim()});db(error,'PLATFORM_FORMAT_ONBOARDING_SESSION_CREATE_FAILED');return data;
}

export async function listPlatformFormatOnboardingSessions(adminClient,{tenantId}){
 const {data,error}=await adminClient.from('format_onboarding_sessions').select('id,tenant_id,label,change_reason,status,created_by,created_at,updated_at').eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(100);db(error,'FORMAT_ONBOARDING_SESSION_LIST_FAILED');return data??[];
}

export async function addPlatformFormatSample(adminClient,{tenantId,sessionId,actorUserId,bytes,filename,declaredMediaType,reason}){
 if(!UUID.test(sessionId??''))fail('FORMAT_ONBOARDING_SESSION_ID_INVALID');
 if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>500)fail('PLATFORM_CHANGE_REASON_REQUIRED');
 let inspected;try{inspected=inspectFormatSample({bytes,originalFilename:filename,declaredMediaType});}catch(error){if(error instanceof FormatSampleRejectedError)fail(error.code);throw error;}
 const {data:session,error:sessionError}=await adminClient.from('format_onboarding_sessions').select('id,status').eq('tenant_id',tenantId).eq('id',sessionId).maybeSingle();db(sessionError,'FORMAT_ONBOARDING_SESSION_LOAD_FAILED');if(!session)fail('FORMAT_ONBOARDING_SESSION_NOT_FOUND');if(!['collecting_samples','analysis_failed'].includes(session.status))fail('FORMAT_ONBOARDING_SESSION_NOT_ACCEPTING_SAMPLES');
 const {data:duplicate,error:duplicateError}=await adminClient.from('format_onboarding_samples').select('id,session_id,original_filename,format,sha256_hex').eq('tenant_id',tenantId).eq('session_id',sessionId).eq('sha256_hex',inspected.sha256Hex).maybeSingle();db(duplicateError,'FORMAT_SAMPLE_DEDUP_LOOKUP_FAILED');if(duplicate)return {sample:duplicate,duplicate:true};
 const sampleId=randomUUID();const objectKey=createFormatSampleStorageKey({tenantId,sampleId,sha256Hex:inspected.sha256Hex,extension:inspected.extension});
 const {error:uploadError}=await adminClient.storage.from('format-samples').upload(objectKey,bytes,{contentType:inspected.detectedMediaType,upsert:false,cacheControl:'0'});if(uploadError)fail('FORMAT_SAMPLE_STORAGE_UPLOAD_FAILED');
 const {data,error}=await adminClient.rpc('platform_register_format_onboarding_sample',{p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_session_id:sessionId,p_sample_id:sampleId,p_original_filename:inspected.originalFilename,p_extension:inspected.extension,p_format:inspected.format,p_detected_media_type:inspected.detectedMediaType,p_declared_media_type:declaredMediaType??null,p_byte_size:inspected.byteSize,p_sha256_hex:inspected.sha256Hex,p_storage_object_key:objectKey,p_processing_strategy:inspected.processingStrategy,p_content_safety:inspected.contentSafety,p_scan_status:inspected.archiveInspectionRequired?'quarantined':'pending',p_reason:reason.trim()});
 if(error){await adminClient.storage.from('format-samples').remove([objectKey]).catch(()=>{});fail('FORMAT_SAMPLE_REGISTER_FAILED');}
 if(data?.duplicate){await adminClient.storage.from('format-samples').remove([objectKey]).catch(()=>{});return {sample:data.sample,duplicate:true};}
 return {sample:data?.sample??data,duplicate:false};
}

export async function listPlatformFormatSamples(adminClient,{tenantId,sessionId}){
 if(!UUID.test(sessionId??''))fail('FORMAT_ONBOARDING_SESSION_ID_INVALID');
 const {data:session,error:sessionError}=await adminClient.from('format_onboarding_sessions').select('id').eq('tenant_id',tenantId).eq('id',sessionId).maybeSingle();db(sessionError,'FORMAT_ONBOARDING_SESSION_LOAD_FAILED');if(!session)fail('FORMAT_ONBOARDING_SESSION_NOT_FOUND');
 const {data,error}=await adminClient.from('format_onboarding_samples').select('id,original_filename,format,detected_media_type,byte_size,sha256_hex,processing_strategy,content_safety,scan_status,analysis_status,analysis_result,analyzed_at,analysis_version,created_at').eq('tenant_id',tenantId).eq('session_id',sessionId).order('created_at',{ascending:true}).limit(100);db(error,'FORMAT_SAMPLE_LIST_FAILED');return data??[];
}

export async function createPlatformFormatSampleDownloadUrl(adminClient,{tenantId,sessionId,sampleId}){
 if(!UUID.test(sessionId??'')||!UUID.test(sampleId??''))fail('FORMAT_ONBOARDING_SAMPLE_ID_INVALID');
 const {data,error}=await adminClient.from('format_onboarding_samples').select('id,original_filename,storage_bucket,storage_object_key').eq('tenant_id',tenantId).eq('session_id',sessionId).eq('id',sampleId).maybeSingle();db(error,'FORMAT_SAMPLE_LOOKUP_FAILED');if(!data)fail('FORMAT_SAMPLE_NOT_FOUND');
 if(data.storage_bucket!=='format-samples'||!data.storage_object_key.startsWith(`${tenantId}/format-onboarding/`))fail('FORMAT_SAMPLE_STORAGE_KEY_INVALID');
 const {data:signed,error:signedError}=await adminClient.storage.from('format-samples').createSignedUrl(data.storage_object_key,60);db(signedError,'FORMAT_SAMPLE_SIGNED_URL_FAILED');if(!signed?.signedUrl)fail('FORMAT_SAMPLE_SIGNED_URL_FAILED');
 return {url:signed.signedUrl,expires_in_seconds:60,filename:data.original_filename};
}

export async function analysePlatformFormatSample(adminClient,{tenantId,sessionId,sampleId,actorUserId,reason}){
 if(!UUID.test(sessionId??'')||!UUID.test(sampleId??''))fail('FORMAT_ONBOARDING_SAMPLE_ID_INVALID');
 if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>500)fail('PLATFORM_CHANGE_REASON_REQUIRED');
 const {data:sample,error}=await adminClient.from('format_onboarding_samples').select('id,format,sha256_hex,storage_bucket,storage_object_key,scan_status,analysis_status').eq('tenant_id',tenantId).eq('session_id',sessionId).eq('id',sampleId).maybeSingle();db(error,'FORMAT_SAMPLE_LOOKUP_FAILED');if(!sample)fail('FORMAT_SAMPLE_NOT_FOUND');
 if(sample.storage_bucket!=='format-samples'||!sample.storage_object_key.startsWith(`${tenantId}/format-onboarding/`))fail('FORMAT_SAMPLE_STORAGE_KEY_INVALID');
 const {data:object,error:downloadError}=await adminClient.storage.from('format-samples').download(sample.storage_object_key);db(downloadError,'FORMAT_SAMPLE_STORAGE_DOWNLOAD_FAILED');if(!object)fail('FORMAT_SAMPLE_STORAGE_DOWNLOAD_FAILED');
 const bytes=Buffer.from(await object.arrayBuffer());if(bytes.length>50*1024*1024)fail('FORMAT_SAMPLE_TOO_LARGE');
 if(sample.scan_status==='rejected')fail('FORMAT_SAMPLE_MALWARE_DETECTED');
 const {createHash}=await import('node:crypto');if(createHash('sha256').update(bytes).digest('hex')!==sample.sha256_hex)fail('FORMAT_SAMPLE_INTEGRITY_CHECK_FAILED');
 if(sample.scan_status!=='clean'){
  const {createClamAvScanner}=await import('../providers/clamav-scanner.mjs');
  const scanner=createClamAvScanner();if(!scanner)fail('FORMAT_SAMPLE_SCANNER_NOT_CONFIGURED');
  const scan=await scanner.scan(bytes);const scanStatus=scan.status==='clean'?'clean':scan.status==='infected'?'rejected':'quarantined';
  const {error:scanSaveError}=await adminClient.rpc('platform_record_format_sample_scan',{p_tenant_id:tenantId,p_session_id:sessionId,p_sample_id:sampleId,p_actor_user_id:actorUserId,p_scan_status:scanStatus,p_threat_name:scan.threatName??null,p_error_code:scan.errorCode??null,p_reason:reason.trim()});
  db(scanSaveError,'FORMAT_SAMPLE_SCAN_RECORD_FAILED');sample.scan_status=scanStatus;
  if(scanStatus!=='clean')fail(scanStatus==='rejected'?'FORMAT_SAMPLE_MALWARE_DETECTED':'FORMAT_SAMPLE_SCAN_NOT_CLEAN');
 }
 const {analyseFormatSampleDeep}=await import('../core/format-sample-deep-analysis.mjs');
 const {buildFormatMappingProposals}=await import('../core/format-mapping-proposals.mjs');
 let result,status;try{result=await analyseFormatSampleDeep({bytes,format:sample.format,scanStatus:sample.scan_status});if(result.status==='analysis_ready')result.mapping_proposals=buildFormatMappingProposals(result);result=boundFormatAnalysisResult(result);status=result.status==='analysis_ready'?'analysis_ready':'manual_review_required';}catch(e){if(['FORMAT_SAMPLE_NOT_CLEARED_FOR_ANALYSIS','FORMAT_SAMPLE_XML_DTD_FORBIDDEN','FORMAT_SAMPLE_INVALID_TEXT_ENCODING','FORMAT_SAMPLE_CSV_MALFORMED','FORMAT_SAMPLE_XML_ROOT_MISSING','FORMAT_SAMPLE_ARCHIVE_PATH_UNSAFE','FORMAT_SAMPLE_ARCHIVE_LIMIT_OR_FORMAT_INVALID','FORMAT_SAMPLE_ARCHIVE_ENTRY_UNSUPPORTED','FORMAT_SAMPLE_ARCHIVE_EXPANSION_LIMIT','FORMAT_SAMPLE_ARCHIVE_INTEGRITY_FAILED','FORMAT_SAMPLE_ARCHIVE_DECOMPRESSION_FAILED','FORMAT_SAMPLE_OFFICE_XML_UNSAFE','FORMAT_SAMPLE_OFFICE_EXTERNAL_RELATIONSHIP','FORMAT_SAMPLE_OFFICE_ACTIVE_CONTENT_FORBIDDEN','FORMAT_SAMPLE_XLSX_RELATIONSHIP_UNSAFE','FORMAT_SAMPLE_XLSX_SHEET_MISSING','FORMAT_SAMPLE_DOCX_DOCUMENT_MISSING','FORMAT_SAMPLE_XLSX_WORKBOOK_MISSING','FORMAT_SAMPLE_XLSX_RELATIONSHIPS_MISSING'].includes(e.code)){status='analysis_failed';result={status,code:e.code};}else throw e;}
 const {data:saved,error:saveError}=await adminClient.rpc('platform_save_format_sample_analysis',{p_tenant_id:tenantId,p_session_id:sessionId,p_sample_id:sampleId,p_actor_user_id:actorUserId,p_analysis_status:status,p_analysis_result:result,p_analysis_version:result.parser_version??'1.0.0',p_reason:reason.trim()});db(saveError,'FORMAT_SAMPLE_ANALYSIS_SAVE_FAILED');return {sample:saved,analysis:result};
}
