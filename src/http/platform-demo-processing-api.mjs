import { authenticateReviewRequest } from '../services/review-workspace.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const PROCESS=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/documents/(${UUID})/process$`);
function response(statusCode,body){return {statusCode,body};}
function drain(request){request.resume?.();}
function bearer(request){return /^Bearer\s+(.+)$/i.exec(request.headers.authorization??'')?.[1]??null;}
function allowed(userId,env){return new Set(String(env.PLATFORM_ADMIN_USER_IDS??'').split(',').map(x=>x.trim()).filter(Boolean)).has(userId);}
export async function handlePlatformDemoProcessingApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const match=PROCESS.exec(new URL(request.url??'/','http://localhost').pathname);if(!match){drain(request);return response(404,{error:'NOT_FOUND'});}
 if(request.method!=='POST'){drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});}
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 if(!String(env.PLATFORM_ADMIN_USER_IDS??'').trim())return response(503,{error:'PLATFORM_ADMIN_NOT_CONFIGURED'});
 let user;try{const factory=userClientFactory??(async(value,config)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value,config));user=await authenticateReviewRequest(await factory(token,env),token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!allowed(user.id,env))return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});
 const idempotencyKey=request.headers['idempotency-key'];if(typeof idempotencyKey!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey)){drain(request);return response(400,{error:'INVALID_DEMO_PROCESSING_IDEMPOTENCY_KEY'});}
 if(Number(request.headers['content-length']??0)>0){if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}let raw='';try{for await(const chunk of request){raw+=chunk.toString('utf8');if(raw.length>1024)throw new Error('too_large');}const body=JSON.parse(raw||'{}');if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)return response(400,{error:'REQUEST_BODY_NOT_SUPPORTED'});}catch{return response(400,{error:'INVALID_JSON_BODY'});}}
 try{
  const factory=adminClientFactory??(async config=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));const admin=await factory(env);
  const {data,error}=await admin.rpc('platform_request_demo_processing',{p_actor_user_id:user.id,p_demo_workspace_id:match[1],p_demo_document_id:match[2],p_idempotency_key:idempotencyKey});
  if(error){const code=String(error.message??'');if(code.includes('DEMO_WORKSPACE_NOT_FOUND'))return response(404,{error:'DEMO_WORKSPACE_NOT_FOUND'});if(['DEMO_WORKSPACE_NOT_READY','ACTIVE_PROSPECT_CONSENT_REQUIRED','PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING','DEMO_DOCUMENT_NOT_CLEAN'].some(x=>code.includes(x)))return response(409,{error:code.match(/DEMO_WORKSPACE_NOT_READY|ACTIVE_PROSPECT_CONSENT_REQUIRED|PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING|DEMO_DOCUMENT_NOT_CLEAN/)?.[0]});if(code.includes('DEMO_DOCUMENT_NOT_FOUND'))return response(404,{error:'DEMO_DOCUMENT_NOT_FOUND'});throw new Error('DEMO_PROCESSING_REQUEST_FAILED');}
  return response(data?.replayed?200:202,{accepted:true,replayed:Boolean(data?.replayed),job:{id:data?.job?.id,status:data?.job?.status,attempts:data?.job?.attempts},run:{id:data?.run?.id,status:data?.run?.status},processing_started:false});
 }catch{return response(503,{error:'DEMO_PROCESSING_REQUEST_FAILED'});}
}
