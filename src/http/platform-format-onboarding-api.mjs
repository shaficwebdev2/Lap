import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { createPlatformFormatOnboardingSession,listPlatformFormatOnboardingSessions,addPlatformFormatSample,listPlatformFormatSamples,createPlatformFormatSampleDownloadUrl,analysePlatformFormatSample } from '../services/format-onboarding.mjs';
import { readRawBody } from './raw-body.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ROOT=new RegExp(`^/api/v1/platform/tenants/(${UUID})/format-onboarding$`);
const SAMPLES=new RegExp(`^/api/v1/platform/tenants/(${UUID})/format-onboarding/(${UUID})/samples$`);
const SAMPLE_DOWNLOAD=new RegExp(`^/api/v1/platform/tenants/(${UUID})/format-onboarding/(${UUID})/samples/(${UUID})/download$`);
const SAMPLE_ANALYZE=new RegExp(`^/api/v1/platform/tenants/(${UUID})/format-onboarding/(${UUID})/samples/(${UUID})/analyze$`);
function response(statusCode,body){return {statusCode,body};}
function drain(req){req.resume?.();}
function bearer(req){return /^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;}
function mapStatus(code){if(code==='FORMAT_SAMPLE_SCANNER_NOT_CONFIGURED'||code==='FORMAT_SAMPLE_SCAN_RECORD_FAILED')return 503;if(code==='FORMAT_SAMPLE_SCAN_NOT_CLEAN')return 409;if(['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code))return 401;if(code==='PLATFORM_ADMIN_ACCESS_REQUIRED')return 403;if(code==='ACTIVE_TENANT_REQUIRED'||code==='FORMAT_ONBOARDING_SESSION_NOT_ACCEPTING_SAMPLES')return 409;if(code.endsWith('_NOT_FOUND'))return 404;if(code==='REQUEST_BODY_TOO_LARGE')return 413;if(['FORMAT_SAMPLE_STORAGE_UPLOAD_FAILED','FORMAT_SAMPLE_STORAGE_DOWNLOAD_FAILED','FORMAT_SAMPLE_INTEGRITY_CHECK_FAILED','FORMAT_SAMPLE_ANALYSIS_SAVE_FAILED','FORMAT_SAMPLE_LOOKUP_FAILED'].includes(code))return 503;if(code.startsWith('INVALID_')||code==='FORMAT_ONBOARDING_SAMPLE_ID_INVALID'||code==='PLATFORM_CHANGE_REASON_REQUIRED'||code.startsWith('FORMAT_SAMPLE_'))return 400;if(code.includes('PERMISSION'))return 403;return 503;}
async function readJson(req){const raw=await readRawBody(req,24*1024);try{return JSON.parse(raw.toString('utf8'));}catch{const e=new Error('INVALID_JSON_BODY');e.code=e.message;throw e;}}
function platformAllowed(env,userId){return new Set(String(env.PLATFORM_ADMIN_USER_IDS??'').split(',').map(x=>x.trim()).filter(Boolean)).has(userId);}
export async function handlePlatformFormatOnboardingApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;const root=ROOT.exec(path),samples=SAMPLES.exec(path),download=SAMPLE_DOWNLOAD.exec(path),analyze=SAMPLE_ANALYZE.exec(path);if(!root&&!samples&&!download&&!analyze){drain(request);return response(404,{error:'NOT_FOUND'});}
 const tenantId=(root??samples??download??analyze)[1];const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const uf=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));const af=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;try{userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!platformAllowed(env,user.id)){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});}
 try{
  if(root&&request.method==='GET'){const admin=await af(env);return response(200,{sessions:await listPlatformFormatOnboardingSessions(admin,{tenantId})});}
  if(root&&request.method==='POST'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const body=await readJson(request);if(typeof body.reason!=='string'||body.reason.trim().length<10||body.reason.trim().length>500)return response(400,{error:'PLATFORM_CHANGE_REASON_REQUIRED'});
   const admin=await af(env);return response(201,{session:await createPlatformFormatOnboardingSession(admin,{tenantId,actorUserId:user.id,label:body.label,changeReason:body.change_reason??null,reason:body.reason})});
  }
  if(samples&&request.method==='GET'){const admin=await af(env);return response(200,{samples:await listPlatformFormatSamples(admin,{tenantId,sessionId:samples[2]})});}
  if(download&&request.method==='GET'){const admin=await af(env);return response(200,await createPlatformFormatSampleDownloadUrl(admin,{tenantId,sessionId:download[2],sampleId:download[3]}));}
  if(analyze&&request.method==='POST'){if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const body=await readJson(request);const admin=await af(env);return response(200,await analysePlatformFormatSample(admin,{tenantId,sessionId:analyze[2],sampleId:analyze[3],actorUserId:user.id,reason:body.reason}));}
  if(samples&&request.method==='POST'){
   const type=request.headers['content-type']?.split(';')[0]?.trim().toLowerCase();if(!['application/octet-stream','text/csv','application/xml','text/xml','application/pdf','image/png','image/jpeg','image/tiff','image/webp','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain'].includes(type)){drain(request);return response(415,{error:'FORMAT_SAMPLE_MEDIA_TYPE_UNSUPPORTED'});}
   const filename=request.headers['x-file-name'];const reason=request.headers['x-audit-reason'];if(!filename){drain(request);return response(400,{error:'FORMAT_SAMPLE_FILENAME_REQUIRED'});}if(typeof reason!=='string'||reason.trim().length<10||reason.trim().length>500){drain(request);return response(400,{error:'PLATFORM_CHANGE_REASON_REQUIRED'});}
   const bytes=await readRawBody(request,50*1024*1024);const admin=await af(env);return response(201,await addPlatformFormatSample(admin,{tenantId,sessionId:samples[2],actorUserId:user.id,bytes,filename,declaredMediaType:type,reason}));
  }
  drain(request);return response(404,{error:'NOT_FOUND'});
 }catch(error){drain(request);const code=error.code??error.message??'PLATFORM_FORMAT_ONBOARDING_FAILED';return response(mapStatus(code),{error:code});}
}
