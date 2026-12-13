import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { readRawBody } from './raw-body.mjs';
import { suggestXmlMappingFromAnalysis } from '../core/company-output-profile.mjs';
import { savePlatformCompanyOutputProfileDraft, listPlatformCompanyOutputProfiles, previewPlatformCompanyOutputProfile, publishPlatformCompanyOutputProfile, uploadPlatformCompanyXsdBundle } from '../services/platform-output-profiles.mjs';
import { validateXmlAgainstXsd, validateXsdBundle } from '../output/xsd-validator.mjs';

const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ROOT=new RegExp(`^/api/v1/platform/tenants/(${UUID})/output-profiles$`);
const PREVIEW=new RegExp(`^/api/v1/platform/tenants/(${UUID})/output-profiles/(${UUID})/preview$`);
const PUBLISH=new RegExp(`^/api/v1/platform/tenants/(${UUID})/output-profiles/(${UUID})/publish$`);
const XSD_BUNDLE=new RegExp(`^/api/v1/platform/tenants/(${UUID})/output-profiles/xsd-bundle$`);
const SHIPMENTS=new RegExp(`^/api/v1/platform/tenants/(${UUID})/output-profiles/preview-shipments$`);
const SUGGEST_XML=new RegExp(`^/api/v1/platform/tenants/(${UUID})/output-profiles/suggest-xml-mapping$`);
function response(statusCode,body){return {statusCode,body};}
function drain(req){req.resume?.();}
function bearer(req){return /^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;}
function allowed(env,userId){return new Set(String(env.PLATFORM_ADMIN_USER_IDS??'').split(',').map(x=>x.trim()).filter(Boolean)).has(userId);}
function status(code){if(['OUTPUT_PREVIEW_REVISION_STALE','OUTPUT_PROFILE_PREVIEW_REQUIRED','FORMAT_SAMPLE_SCAN_NOT_CLEAN','FORMAT_SAMPLE_SCAN_STATE_REGRESSION'].includes(code))return 409;if(code==='FORMAT_SAMPLE_SCANNER_NOT_CONFIGURED'||code==='FORMAT_SAMPLE_SCAN_RECORD_FAILED')return 503;if(['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code))return 401;if(code==='PLATFORM_ADMIN_ACCESS_REQUIRED')return 403;if(code.endsWith('_NOT_FOUND'))return 404;if(code==='REQUEST_BODY_TOO_LARGE')return 413;if(code.includes('PERMISSION'))return 403;if(code.includes('REQUIRED')||code.startsWith('INVALID_')||code.startsWith('OUTPUT_PROFILE_')||code.startsWith('CSV_')||code.startsWith('XML_')||code.startsWith('XSD_')||code.startsWith('FORMAT_'))return 400;return 503;}
async function json(req,limit=1024*1024){const raw=await readRawBody(req,limit);try{return JSON.parse(raw.toString('utf8'));}catch{const e=new Error('INVALID_JSON_BODY');e.code=e.message;throw e;}}
function validUuid(value){return new RegExp(`^${UUID}$`,'i').test(value??'');}
export async function handlePlatformOutputProfilesApi({request,env=process.env,userClientFactory,adminClientFactory,xsdExecFileImpl}){
 const path=new URL(request.url??'/','http://localhost').pathname;const root=ROOT.exec(path),preview=PREVIEW.exec(path),publish=PUBLISH.exec(path),bundle=XSD_BUNDLE.exec(path),shipments=SHIPMENTS.exec(path),suggestXml=SUGGEST_XML.exec(path);
 if(!root&&!preview&&!publish&&!bundle&&!shipments&&!suggestXml){drain(request);return response(404,{error:'NOT_FOUND'});}
 const tenantId=(root??preview??publish??bundle??shipments??suggestXml)[1];const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const uf=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));const af=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;try{userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!allowed(env,user.id)){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});}
 try{
  const admin=await af(env);
  if(root&&request.method==='GET')return response(200,{profiles:await listPlatformCompanyOutputProfiles(admin,{tenantId})});
  if(suggestXml&&request.method==='POST'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const body=await json(request,32*1024);if(!validUuid(body.session_id)||!validUuid(body.sample_id))return response(400,{error:'INVALID_XML_SAMPLE_REFERENCE'});
   const {data:sample,error}=await admin.from('format_onboarding_samples').select('id,session_id,format,scan_status,analysis_status,analysis_result').eq('tenant_id',tenantId).eq('session_id',body.session_id).eq('id',body.sample_id).maybeSingle();
   if(error)throw new Error('XML_SAMPLE_LOOKUP_FAILED');if(!sample) return response(404,{error:'FORMAT_SAMPLE_NOT_FOUND'});if(sample.format!=='xml'||sample.scan_status!=='clean'||sample.analysis_status!=='analysis_ready')return response(400,{error:'XML_SAMPLE_NOT_READY'});
   return response(200,{mapping_suggestion:suggestXmlMappingFromAnalysis(sample.analysis_result)});
  }
  if(root&&request.method==='POST'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const body=await json(request);const result=await savePlatformCompanyOutputProfileDraft(admin,{tenantId,actorUserId:user.id,...body});return response(201,{draft:result});
  }
  if(preview&&request.method==='POST'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const body=await json(request,32*1024);if(!validUuid(body.shipment_id)||(body.profile_id!==undefined&&body.profile_id!==preview[2]))return response(400,{error:'INVALID_OUTPUT_PROFILE_PREVIEW'});
   const result=await previewPlatformCompanyOutputProfile(admin,{tenantId,actorUserId:user.id,profileId:preview[2],shipmentId:body.shipment_id,validateXmlAgainstXsdImpl:args=>validateXmlAgainstXsd({...args,...(xsdExecFileImpl?{execFileImpl:xsdExecFileImpl}:{})})});return response(200,result);
  }
  if(publish&&request.method==='POST'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const body=await json(request,32*1024);const result=await publishPlatformCompanyOutputProfile(admin,{tenantId,actorUserId:user.id,profileId:publish[2],reason:body.reason});return response(200,{published:result});
  }
  if(shipments&&request.method==='GET'){
   const {data,error}=await admin.from('shipments').select('id,display_reference,current_revision,status').eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(100);
   if(error)throw new Error('PLATFORM_PREVIEW_SHIPMENT_LIST_FAILED');return response(200,{shipments:data??[]});
  }
  if(bundle&&request.method==='POST'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const body=await json(request,28*1024*1024);if(typeof body.root_schema_path!=='string'||!Array.isArray(body.files)||body.files.length<1||body.files.length>50)return response(400,{error:'INVALID_XSD_BUNDLE'});
   const files=body.files.map(item=>{if(!item||typeof item.path!=='string'||typeof item.content_base64!=='string'||item.content_base64.length>7*1024*1024||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.content_base64))throw Object.assign(new Error('INVALID_XSD_BUNDLE_FILE'),{code:'INVALID_XSD_BUNDLE_FILE'});const content=Buffer.from(item.content_base64,'base64');if(content.toString('base64')!==item.content_base64)throw Object.assign(new Error('INVALID_XSD_BUNDLE_BASE64'),{code:'INVALID_XSD_BUNDLE_BASE64'});return {path:item.path,content};});
   if(!validUuid(body.session_id)||typeof body.reason!=='string'||body.reason.trim().length<10)return response(400,{error:'PLATFORM_CHANGE_REASON_REQUIRED'});
   const result=await uploadPlatformCompanyXsdBundle(admin,{tenantId,sessionId:body.session_id,actorUserId:user.id,files,rootSchemaPath:body.root_schema_path,reason:body.reason.trim(),validateXsdBundleImpl:args=>validateXsdBundle({...args,...(xsdExecFileImpl?{execFileImpl:xsdExecFileImpl}:{})})});return response(201,{xsd_bundle:result});
  }
  drain(request);return response(404,{error:'NOT_FOUND'});
 }catch(error){drain(request);const code=error.code??error.message??'PLATFORM_OUTPUT_PROFILE_OPERATION_FAILED';return response(status(code),{error:code});}
}
