import { createHash } from 'node:crypto';
import { scanFileBuffer } from '../providers/file-scanner.mjs';
import { requireTenantPermission } from './review-workspace.mjs';
function fail(code){const e=new Error(code);e.code=code;throw e;}
export async function recordDocumentSecurityScan(adminClient,{tenantId,documentId,documentVersionId,buffer,detectedMimeType,sha256,scanResult}){
 if(!/^[a-f0-9]{64}$/.test(sha256??''))fail('DOCUMENT_HASH_REQUIRED');if(!Buffer.isBuffer(buffer)||createHash('sha256').update(buffer).digest('hex')!==sha256)fail('DOCUMENT_BYTES_HASH_MISMATCH');
 if(!scanResult||!['clean','infected','error','unsupported'].includes(scanResult.status))fail('SCANNER_RESULT_INVALID');
 const {data,error}=await adminClient.from('document_security_scans').insert({tenant_id:tenantId,document_id:documentId,document_version_id:documentVersionId,scanner_name:String(scanResult.scannerName??'configured_scanner').slice(0,100),scanner_version:scanResult.scannerVersion??null,scan_status:scanResult.status,detected_mime_type:detectedMimeType,sha256_hex:sha256,threat_name:scanResult.threatName??null,error_code:scanResult.errorCode??null,scanned_at:new Date().toISOString()}).select('id,scan_status,sha256_hex,error_code').single();
 if(error||!data?.id)fail('DOCUMENT_SCAN_RECORD_FAILED');
 const event=await adminClient.from('document_security_scan_events').insert({tenant_id:tenantId,scan_id:data.id,event_type:scanResult.status==='clean'?'scan_recorded':'blocked',reason:scanResult.errorCode??scanResult.threatName??null,metadata:{scanner:scanResult.scannerName??'configured_scanner',scanner_version:scanResult.scannerVersion??null,status:scanResult.status}});
 if(event.error)fail('DOCUMENT_SCAN_EVENT_PERSIST_FAILED');
 let released=false;
 if(scanResult.status==='clean'){
  const result=await adminClient.rpc('release_clean_document_version_system',{p_tenant_id:tenantId,p_scan_id:data.id});
  if(result.error||result.data!==true)fail('DOCUMENT_AUTOMATED_RELEASE_FAILED');released=true;
 } else {
  const reasonCode=scanResult.status==='infected'?'MALWARE_DETECTED':scanResult.status==='unsupported'?'SCAN_UNSUPPORTED':'SCANNER_ERROR';
  const severity=scanResult.status==='infected'?'critical':'high';
  const description=scanResult.status==='infected'?'The original file was retained in quarantine after the malware scanner flagged it. Review the scan and request a clean replacement.':'The original file was retained in quarantine because its security scan did not complete successfully. Resolve the scanner issue and rescan before processing.';
  const exception=await adminClient.rpc('create_document_quarantine_exception',{p_tenant_id:tenantId,p_document_id:documentId,p_scan_id:data.id,p_reason_code:reasonCode,p_severity:severity,p_description:description});
  if(exception.error||!exception.data)fail('DOCUMENT_QUARANTINE_EXCEPTION_CREATE_FAILED');
 }
 return {...data,released,quarantined:!released};
}
export async function scanAndRecordDocumentVersion(adminClient,{tenantId,documentId,documentVersionId,buffer,detectedMimeType,sha256,scanner}){
 if(!Buffer.isBuffer(buffer)||createHash('sha256').update(buffer).digest('hex')!==sha256)fail('DOCUMENT_BYTES_HASH_MISMATCH');
 const result=await scanFileBuffer({buffer,scanner});
 return recordDocumentSecurityScan(adminClient,{tenantId,documentId,documentVersionId,buffer,detectedMimeType,sha256,scanResult:result});
}
export async function releaseCleanDocumentVersion(userClient,adminClient,{tenantId,userId,scanId,reason}){
 await requireTenantPermission(userClient,{tenantId,userId,permission:'shipments.review'});
 if(typeof reason!=='string'||reason.trim().length<3||reason.length>1000)fail('DOCUMENT_RELEASE_REASON_REQUIRED');
 const {data,error}=await adminClient.rpc('release_clean_document_version',{p_tenant_id:tenantId,p_scan_id:scanId,p_actor_user_id:userId,p_reason:reason.trim()});
 if(error||!data)fail(error?.message?.match(/^[A-Z0-9_]+/)?.[0]??'DOCUMENT_RELEASE_FAILED');return data;
}
