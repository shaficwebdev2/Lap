import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
import { getTenantNotificationRoute, saveTenantNotificationRoute, getTenantNotificationReminderPolicy, saveTenantNotificationReminderPolicy } from '../services/notification-settings.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ROUTE=new RegExp(`^/api/v1/platform/tenants/(${UUID})/notification-route$`);
const POLICY=new RegExp(`^/api/v1/platform/tenants/(${UUID})/notification-reminder-policy$`);
const response=(statusCode,body)=>({statusCode,body});
const drain=req=>req.resume?.();
const bearer=req=>/^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;
async function readJson(req){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8192)throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'),{code:'REQUEST_BODY_TOO_LARGE'});}try{return JSON.parse(raw);}catch{throw Object.assign(new Error('INVALID_JSON_BODY'),{code:'INVALID_JSON_BODY'});}}
export async function handlePlatformNotificationApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname,route=ROUTE.exec(path),policy=POLICY.exec(path);if(!route&&!policy){drain(request);return response(404,{error:'NOT_FOUND'});}
 const tenantId=(route??policy)[1],token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const uf=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));
 const af=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;try{userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!(await isPlatformAdmin(user.id,env,adminClientFactory))){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});}
 try{
  const admin=await af(env);
  if(request.method==='GET'){
   drain(request);
   return route?response(200,{route:await getTenantNotificationRoute(userClient,admin,{tenantId,userId:user.id,platformAdminAuthorized:true})}):response(200,{policy:await getTenantNotificationReminderPolicy(userClient,admin,{tenantId,userId:user.id,platformAdminAuthorized:true})});
  }
  if(request.method==='PUT'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const data=await readJson(request);
   return route?response(200,{route:await saveTenantNotificationRoute(userClient,admin,{tenantId,userId:user.id,route:data.route,env,platformAdminAuthorized:true})}):response(200,{policy:await saveTenantNotificationReminderPolicy(userClient,admin,{tenantId,userId:user.id,policy:data.policy,platformAdminAuthorized:true})});
  }
  drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});
 }catch(error){drain(request);const code=String(error.code??error.message??'PLATFORM_NOTIFICATION_FAILED').split(':')[0];const status=['INVALID_NOTIFICATION_ROUTE','INVALID_NOTIFICATION_REMINDER_POLICY','INVALID_JSON_BODY','JSON_CONTENT_TYPE_REQUIRED'].includes(code)?400:code==='REQUEST_BODY_TOO_LARGE'?413:code==='ACTIVE_NOTIFICATION_PROVIDER_INTEGRATION_REQUIRED'||code.endsWith('_SCOPE_REQUIRED')||code==='META_WHATSAPP_SEND_CREDENTIALS_INCOMPLETE'?409:code.includes('FAILED')||code.includes('CONFIGURATION')?503:409;return response(status,{error:code});}
}
