import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { getCompanyConfiguration,saveCompanyConfiguration,updateCompanyOnboardingStep } from '../services/company-configuration.mjs';
import { readRawBody } from './raw-body.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ROOT=new RegExp(`^/api/v1/tenants/(${UUID})/company-configuration$`);
const STEP=new RegExp(`^/api/v1/tenants/(${UUID})/onboarding/([a-z_]+)$`);
function response(statusCode,body){return {statusCode,body};}
function drain(req){req.resume?.();}
function bearer(req){return /^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;}
function status(code){if(['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code))return 401;if(code.includes('PERMISSION')||code==='TENANT_ACCESS_DENIED')return 403;if(code.includes('NOT_FOUND'))return 404;if(code==='REQUEST_BODY_TOO_LARGE')return 413;if(code==='INVALID_JSON_BODY'||code.startsWith('INVALID_')||code==='ONBOARDING_EVIDENCE_REQUIRED')return 400;if(code.startsWith('ONBOARDING_'))return 409;return 503;}
async function jsonBody(request){const raw=await readRawBody(request,24*1024);try{return JSON.parse(raw.toString('utf8'));}catch{const error=new Error('INVALID_JSON_BODY');error.code=error.message;throw error;}}
export async function handleCompanyConfigurationApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const userFactory=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));const adminFactory=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;try{userClient=await userFactory(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 try{
  const root=ROOT.exec(path);if(root){const tenantId=root[1];if(request.method==='GET'){const admin=await adminFactory(env);return response(200,await getCompanyConfiguration(userClient,admin,{tenantId,actorUserId:user.id}));}if(request.method==='PUT'){if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const body=await jsonBody(request);const admin=await adminFactory(env);return response(200,{profile:await saveCompanyConfiguration(userClient,admin,{tenantId,actorUserId:user.id,profile:body.profile})});}}
  const step=STEP.exec(path);if(step&&request.method==='PATCH'){if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const body=await jsonBody(request);const admin=await adminFactory(env);return response(200,{step:await updateCompanyOnboardingStep(userClient,admin,{tenantId:step[1],actorUserId:user.id,stepCode:step[2],status:body.status,evidenceSummary:body.evidence_summary})});}
  drain(request);return response(404,{error:'NOT_FOUND'});
 }catch(error){drain(request);const code=error.code??error.message??'COMPANY_CONFIGURATION_FAILED';return response(status(code),{error:code});}
}
