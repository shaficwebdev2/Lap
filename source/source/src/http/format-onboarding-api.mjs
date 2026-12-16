import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { createFormatOnboardingSession,listFormatOnboardingSessions,addFormatSample,listFormatSamples } from '../services/format-onboarding.mjs';
import { readRawBody } from './raw-body.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ROOT=new RegExp(`^/api/v1/tenants/(${UUID})/format-onboarding$`);
const SAMPLES=new RegExp(`^/api/v1/tenants/(${UUID})/format-onboarding/(${UUID})/samples$`);
function response(statusCode,body){return {statusCode,body};}function drain(req){req.resume?.();}
function bearer(req){return /^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;}
function mapStatus(code){if(['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code))return 401;if(code.includes('PERMISSION')||code==='TENANT_ACCESS_DENIED')return 403;if(code.endsWith('_NOT_FOUND'))return 404;if(code==='REQUEST_BODY_TOO_LARGE')return 413;if(code.startsWith('INVALID_')||code.startsWith('FORMAT_SAMPLE_')&&code!=='FORMAT_SAMPLE_STORAGE_UPLOAD_FAILED')return 400;if(code.startsWith('FORMAT_ONBOARDING_'))return 409;return 503;}
async function readJson(req){const raw=await readRawBody(req,24*1024);try{return JSON.parse(raw.toString('utf8'));}catch{const e=new Error('INVALID_JSON_BODY');e.code=e.message;throw e;}}
export async function handleFormatOnboardingApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;const root=ROOT.exec(path),samples=SAMPLES.exec(path);if(!root&&!samples){drain(request);return response(404,{error:'NOT_FOUND'});}
 const tenantId=(root??samples)[1];const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const uf=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));const af=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;try{userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 try{const admin=await af(env);
  if(root&&request.method==='GET')return response(200,{sessions:await listFormatOnboardingSessions(userClient,admin,{tenantId,actorUserId:user.id})});
  if(root&&request.method==='POST'){if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const body=await readJson(request);return response(201,{session:await createFormatOnboardingSession(userClient,admin,{tenantId,actorUserId:user.id,label:body.label,changeReason:body.change_reason??null})});}
  if(samples&&request.method==='GET')return response(200,{samples:await listFormatSamples(userClient,admin,{tenantId,sessionId:samples[2],actorUserId:user.id})});
  if(samples&&request.method==='POST'){const type=request.headers['content-type']?.split(';')[0]?.trim().toLowerCase();if(!['application/octet-stream','text/csv','application/xml','text/xml','application/pdf','image/png','image/jpeg','image/tiff','image/webp','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain'].includes(type)){drain(request);return response(415,{error:'FORMAT_SAMPLE_MEDIA_TYPE_UNSUPPORTED'});}const filename=request.headers['x-file-name'];if(!filename){drain(request);return response(400,{error:'FORMAT_SAMPLE_FILENAME_REQUIRED'});}const bytes=await readRawBody(request,50*1024*1024);return response(201,await addFormatSample(userClient,admin,{tenantId,sessionId:samples[2],actorUserId:user.id,bytes,filename,declaredMediaType:type}));}
  drain(request);return response(404,{error:'NOT_FOUND'});
 }catch(error){drain(request);const code=error.code??error.message??'FORMAT_ONBOARDING_FAILED';return response(mapStatus(code),{error:code});}
}
