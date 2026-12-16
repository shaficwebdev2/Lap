import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
import { getTenantNotificationRoute, saveTenantNotificationRoute, getTenantNotificationReminderPolicy, saveTenantNotificationReminderPolicy } from '../services/notification-settings.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ROUTE=new RegExp(`^/api/v1/tenants/(${UUID})/notification-route$`);
const REMINDER_POLICY=new RegExp(`^/api/v1/tenants/(${UUID})/notification-reminder-policy$`);
function response(statusCode,body){return {statusCode,body};}
function drain(req){req.resume?.();}
function bearer(req){return /^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;}
function status(code){if(['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code))return 401;if(code.includes('PERMISSION')||code==='TENANT_ACCESS_DENIED')return 403;if(code==='INVALID_NOTIFICATION_ROUTE'||code.startsWith('INVALID_'))return 400;if(code==='ACTIVE_NOTIFICATION_PROVIDER_INTEGRATION_REQUIRED')return 409;if(code==='GMAIL_SEND_SCOPE_REQUIRED'||code==='GRAPH_SEND_SCOPE_REQUIRED'||code==='META_WHATSAPP_SEND_CREDENTIALS_INCOMPLETE')return 409;if(code==='REQUEST_BODY_TOO_LARGE')return 413;if(code==='INVALID_JSON_BODY')return 400;return 503;}
async function readJson(req){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>8192)throw new Error('REQUEST_BODY_TOO_LARGE');chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('INVALID_JSON_BODY');}}
export async function handleNotificationApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;const match=ROUTE.exec(path);const reminderMatch=REMINDER_POLICY.exec(path);if(!match&&!reminderMatch){drain(request);return response(404,{error:'NOT_FOUND'});}
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const uf=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));
 const af=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;try{userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 try{const admin=await af(env);const tenantId=(match??reminderMatch)[1];if(request.method==='GET'){drain(request);if(match){const route=await getTenantNotificationRoute(userClient,admin,{tenantId,userId:user.id});return response(200,{route:route?{enabled:route.enabled===true,channel:route.channel}:null});}return response(200,{policy:await getTenantNotificationReminderPolicy(userClient,admin,{tenantId,userId:user.id})});}
  if(request.method==='PUT'){if(!(await isPlatformAdmin(user.id,env,adminClientFactory))){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});}if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}const body=await readJson(request);return match?response(200,{route:await saveTenantNotificationRoute(userClient,admin,{tenantId,userId:user.id,route:body.route,env,platformAdminAuthorized:true})}):response(200,{policy:await saveTenantNotificationReminderPolicy(userClient,admin,{tenantId,userId:user.id,policy:body.policy,platformAdminAuthorized:true})});}
  drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});
 }catch(error){drain(request);const code=error.code??error.message??'NOTIFICATION_ROUTE_FAILED';return response(status(code),{error:String(code).split(':')[0]});}
}
