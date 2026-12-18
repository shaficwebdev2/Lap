import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';const LIST=new RegExp(`^/api/v1/tenants/(${UUID})/integrations$`);const ITEM=new RegExp(`^/api/v1/tenants/(${UUID})/integrations/(${UUID})$`);
function response(statusCode,body){return {statusCode,body};}function drain(req){req.resume?.();}function bearer(req){return /^Bearer\s+(.+)$/i.exec(req.headers.authorization??'')?.[1]??null;}
function status(code){if(['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code))return 401;if(code.includes('PERMISSION')||code==='TENANT_ACCESS_DENIED')return 403;if(code==='INTEGRATION_NOT_FOUND')return 404;if(code.startsWith('INVALID_')||code.startsWith('INTEGRATION_CREDENTIAL_REQUIRED')||code==='UNSUPPORTED_INTEGRATION_PROVIDER'||code==='INVALID_JSON_BODY')return 400;if(code==='REQUEST_BODY_TOO_LARGE')return 413;if(code.includes('CREATE_FAILED')||code.includes('ACTIVATION_FAILED'))return 409;return 503;}
async function readJson(req){const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>32768)throw new Error('REQUEST_BODY_TOO_LARGE');chunks.push(c);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('INVALID_JSON_BODY');}}
export async function handleIntegrationAdminApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;
 if(!LIST.test(path)&&!ITEM.test(path)){drain(request);return response(404,{error:'NOT_FOUND'});}
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const uf=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));
 let user;try{const userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 // Legacy tenant-scoped integration routes are intentionally closed. All provider
 // configuration must pass through the dedicated, explicitly tenant-scoped platform API.
 if(!(await isPlatformAdmin(user.id,env))){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});}
 drain(request);return response(410,{error:'USE_PLATFORM_INTEGRATION_ADMIN'});
}
