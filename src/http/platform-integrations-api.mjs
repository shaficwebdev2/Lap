import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
import { createTenantIntegration, disableTenantIntegration, listTenantIntegrations } from '../services/integration-admin.mjs';
import { beginOAuthAuthorization } from '../services/oauth-flow.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ROOT=new RegExp(`^/api/v1/platform/tenants/(${UUID})/integrations$`);
const ITEM=new RegExp(`^/api/v1/platform/tenants/(${UUID})/integrations/(${UUID})$`);
const OAUTH=new RegExp(`^/api/v1/platform/tenants/(${UUID})/integrations/oauth/(gmail|microsoft_graph)/start$`);
const response=(statusCode,body)=>({statusCode,body}); const drain=req=>req.resume?.();
const bearer=req=>/^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;
async function body(req){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>32768)throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'),{code:'REQUEST_BODY_TOO_LARGE'});}try{return JSON.parse(raw);}catch{throw Object.assign(new Error('INVALID_JSON_BODY'),{code:'INVALID_JSON_BODY'});}}
export async function handlePlatformIntegrationsApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname,root=ROOT.exec(path),item=ITEM.exec(path),oauth=OAUTH.exec(path);if(!root&&!item&&!oauth){drain(request);return response(404,{error:'NOT_FOUND'});}
 const tenantId=(root??item??oauth)[1],token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const uf=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));const af=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;try{userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!(await isPlatformAdmin(user.id,env,adminClientFactory))){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});}
 try{const admin=await af(env);
  if(root&&request.method==='GET')return response(200,{integrations:await listTenantIntegrations(userClient,admin,{tenantId,userId:user.id,platformAdminAuthorized:true})});
  if(root&&request.method==='POST'){const data=await body(request);const integration=await createTenantIntegration(userClient,admin,{tenantId,userId:user.id,provider:data.provider,credentials:data.credentials,env,platformAdminAuthorized:true});return response(201,{integration});}
  if(item&&request.method==='DELETE'){drain(request);return response(200,{integration:await disableTenantIntegration(userClient,admin,{tenantId,userId:user.id,integrationId:item[2],platformAdminAuthorized:true})});}
  if(oauth&&request.method==='POST'){drain(request);return response(200,await beginOAuthAuthorization(userClient,admin,{tenantId,userId:user.id,provider:oauth[2],env,platformAdminAuthorized:true}),{ 'cache-control':'no-store'});}
  drain(request);return response(404,{error:'NOT_FOUND'});
 }catch(error){drain(request);const code=String(error.code??error.message??'PLATFORM_INTEGRATION_FAILED').split(':')[0];const status=['INVALID_INTEGRATION_CREDENTIALS','INVALID_JSON_BODY','INVALID_INTEGRATION_ACCOUNT_EMAIL','INVALID_META_ACCOUNT_REFERENCE','INVALID_MICROSOFT_TENANT_ID','UNSUPPORTED_INTEGRATION_PROVIDER'].includes(code)?400:code.includes('NOT_FOUND')?404:code.includes('ENCRYPTION')||code.includes('CONFIGURATION')||code.includes('FAILED')?503:409;return response(status,{error:code});}
}
