import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { readRawBody } from './raw-body.mjs';
import { inspectDocument, MAX_DOCUMENT_BYTES } from '../core/file-inspection.mjs';
import { createClamAvScanner } from '../providers/clamav-scanner.mjs';
import { scanFileBuffer } from '../providers/file-scanner.mjs';

const WORKSPACE = /^\/api\/v1\/platform\/demo-workspaces\/([0-9a-f-]{36})\/documents$/;
const BUCKET = 'prospect-demo-documents';
const MAX_UPLOAD_BYTES = MAX_DOCUMENT_BYTES;
const MAX_CONCURRENT_UPLOADS = 2;
const MAX_IN_FLIGHT_UPLOAD_BYTES = 60 * 1024 * 1024;
let activeUploads=0,reservedBytes=0;
function response(statusCode,body){return {statusCode,body};}
function drain(request){request.resume?.();}
function bearer(request){return /^Bearer\s+(.+)$/i.exec(request.headers.authorization??'')?.[1]??null;}
function platformAllowed(userId,env){return new Set(String(env.PLATFORM_ADMIN_USER_IDS??'').split(',').map(x=>x.trim()).filter(Boolean)).has(userId);}
function reserve(bytes){if(activeUploads>=MAX_CONCURRENT_UPLOADS||reservedBytes+bytes>MAX_IN_FLIGHT_UPLOAD_BYTES)return false;activeUploads++;reservedBytes+=bytes;return true;}
function release(bytes){activeUploads=Math.max(0,activeUploads-1);reservedBytes=Math.max(0,reservedBytes-bytes);}
function safeDocument(row){return {id:row.id,demo_workspace_id:row.demo_workspace_id,original_filename:row.original_filename,detected_media_type:row.detected_media_type,byte_size:row.byte_size,sha256_hex:row.sha256_hex,upload_status:row.upload_status,scan_status:row.scan_status,scanner_name:row.scanner_name??null,scan_error_code:row.scan_error_code??null,scanned_at:row.scanned_at??null,created_at:row.created_at};}
export async function handlePlatformDemoUploadApi({request,env=process.env,userClientFactory,adminClientFactory,scannerFactory}){
 const match=WORKSPACE.exec(new URL(request.url??'/', 'http://localhost').pathname);
 if(!match){drain(request);return response(404,{error:'NOT_FOUND'});}
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 if(!String(env.PLATFORM_ADMIN_USER_IDS??'').trim()){drain(request);return response(503,{error:'PLATFORM_ADMIN_NOT_CONFIGURED'});}
 let user;let userClient;let admin;
 try{
  const uf=userClientFactory??(async(value,config)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value,config));
  userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);
 }catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!platformAllowed(user.id,env)){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});}
 const contentLength=request.headers['content-length'];
 if(!contentLength||!/^\d+$/.test(contentLength)||Number(contentLength)<1){drain(request);return response(411,{error:'CONTENT_LENGTH_REQUIRED'});}
 const declaredBytes=Number(contentLength);if(!Number.isSafeInteger(declaredBytes)||declaredBytes>MAX_UPLOAD_BYTES){drain(request);return response(413,{error:'PAYLOAD_TOO_LARGE'});}
 if(!reserve(declaredBytes)){drain(request);return response(429,{error:'UPLOAD_CAPACITY_BUSY'});}
 let held=true;
 try{
  const filenameHeader=request.headers['x-file-name'];let filename;
  try{filename=decodeURIComponent(filenameHeader??'');}catch{drain(request);return response(400,{error:'INVALID_FILENAME'});}
  const idempotencyKey=request.headers['idempotency-key'];
  if(typeof idempotencyKey!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey))return response(400,{error:'INVALID_DEMO_UPLOAD_IDEMPOTENCY_KEY'});
  const declaredMediaType=request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()??null;
  const scanner=(scannerFactory??createClamAvScanner)({env});
  if(!scanner){drain(request);return response(503,{error:'PRIVATE_MALWARE_SCANNER_NOT_CONFIGURED'});}
  const bytes=await readRawBody(request,MAX_UPLOAD_BYTES);
  if(bytes.length!==declaredBytes)return response(400,{error:'REQUEST_CONTENT_LENGTH_MISMATCH'});
  const inspected=inspectDocument({bytes,originalFilename:filename,declaredMediaType,maxBytes:MAX_UPLOAD_BYTES});
  const extension=extname(filename).slice(1).toLowerCase();
  const adminFactory=adminClientFactory??(async config=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));
  admin=await adminFactory(env);
  const reserved=await admin.rpc('platform_reserve_demo_document',{p_actor_user_id:user.id,p_demo_workspace_id:match[1],p_idempotency_key:idempotencyKey,p_original_filename:filename,p_file_extension:extension,p_detected_media_type:inspected.detectedMediaType,p_byte_size:bytes.length,p_sha256_hex:inspected.sha256Hex});
  if(reserved.error)throw Object.assign(new Error(reserved.error.message||'DEMO_DOCUMENT_RESERVATION_FAILED'),{cause:reserved.error});
  const document=reserved.data?.document;
  if(!document?.id)throw new Error('DEMO_DOCUMENT_RESERVATION_FAILED');
  if(reserved.data.replayed)return response(200,{accepted:true,replayed:true,document:safeDocument(document)});
  const uploaded=await admin.storage.from(BUCKET).upload(document.storage_key,bytes,{contentType:inspected.detectedMediaType,upsert:false,cacheControl:'0'});
  if(uploaded.error){await admin.rpc('platform_fail_demo_document_upload',{p_actor_user_id:user.id,p_demo_document_id:document.id,p_error_code:'PRIVATE_STORAGE_UPLOAD_FAILED'});return response(503,{error:'DEMO_DOCUMENT_STORAGE_FAILED'});}
  const scan=await scanFileBuffer({buffer:bytes,scanner});
  const finalized=await admin.rpc('platform_finalize_demo_document_scan',{p_actor_user_id:user.id,p_demo_document_id:document.id,p_scan_status:scan.status,p_scanner_name:scan.scannerName,p_scanner_version:scan.scannerVersion,p_threat_name:scan.threatName,p_error_code:scan.errorCode});
  if(finalized.error||!finalized.data)throw new Error('DEMO_DOCUMENT_SCAN_FINALIZATION_FAILED');
  return response(202,{accepted:true,replayed:false,quarantined:scan.status!=='clean',processing_started:false,document:safeDocument(finalized.data)});
 }catch(error){
  const code=String(error?.code??error?.message??'DEMO_UPLOAD_FAILED');
  const invalid=['EMPTY_FILE','FILE_TOO_LARGE','INVALID_FILENAME','UNSAFE_FILENAME','UNKNOWN_FILE_CONTENT','EXTENSION_CONTENT_MISMATCH','DECLARED_TYPE_MISMATCH','INVALID_TEXT_ENCODING','BINARY_TEXT_FILE','INVALID_XML_CONTENT','INVALID_DEMO_UPLOAD_IDEMPOTENCY_KEY','INVALID_DEMO_UPLOAD_FILENAME','INVALID_DEMO_UPLOAD_EXTENSION','INVALID_DEMO_UPLOAD_MEDIA_TYPE','INVALID_DEMO_UPLOAD_METADATA'];
  if(invalid.includes(code))return response(400,{error:code});
  if(code==='REQUEST_BODY_TOO_LARGE'||code==='REQUEST_CONTENT_LENGTH_MISMATCH')return response(413,{error:'PAYLOAD_TOO_LARGE'});
  if(code.includes('DEMO_WORKSPACE_NOT_FOUND'))return response(404,{error:'DEMO_WORKSPACE_NOT_FOUND'});
  if(code.includes('ACTIVE_PROSPECT_CONSENT_REQUIRED')||code.includes('DEMO_WORKSPACE_NOT_ACTIVE')||code.includes('PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING'))return response(409,{error:code.split(':')[0]});
  if(code.includes('DEMO_DOCUMENT_DUPLICATE')||code.includes('IDEMPOTENCY_CONFLICT'))return response(409,{error:code.split(':')[0]});
  return response(503,{error:'DEMO_UPLOAD_TEMPORARILY_UNAVAILABLE'});
 }finally{if(held)release(declaredBytes);}
}
