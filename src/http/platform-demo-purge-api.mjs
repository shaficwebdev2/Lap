import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
function response(statusCode,body){return {statusCode,body};}
function drain(request){if(typeof request.resume==='function')request.resume();}
async function readJson(request,limit=16*1024){const chunks=[];let size=0;for await(const chunk of request){size+=chunk.length;if(size>limit)throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'),{code:'REQUEST_BODY_TOO_LARGE'});chunks.push(Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk));}try{return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{throw Object.assign(new Error('INVALID_JSON_BODY'),{code:'INVALID_JSON_BODY'});}}

const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const PREVIEW=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/purge-preview$`);
const PURGE=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/purge$`);
const BUCKET='prospect-demo-documents';

async function removeObjectsIdempotently(admin,keys){
  const storage=admin.storage.from(BUCKET);let removed=0,alreadyMissing=0;
  for(const key of [...new Set((keys??[]).filter(x=>typeof x==='string'&&x.length))]){
    const slash=key.lastIndexOf('/');const folder=slash<0?'':key.slice(0,slash);const name=slash<0?key:key.slice(slash+1);
    const {data:items,error:listError}=await storage.list(folder,{search:name,limit:100});
    if(listError)throw new Error('DEMO_PURGE_STORAGE_LIST_FAILED');
    if(!(items??[]).some(item=>item.name===name)){alreadyMissing++;continue;}
    const {error:removeError}=await storage.remove([key]);
    if(removeError){
      const {data:after,error:verifyError}=await storage.list(folder,{search:name,limit:100});
      if(verifyError||((after??[]).some(item=>item.name===name)))throw new Error('DEMO_PURGE_STORAGE_DELETE_FAILED');
      alreadyMissing++;continue;
    }
    removed++;
  }
  return {removed,already_missing:alreadyMissing};
}

export async function handlePlatformDemoPurgeApi({request,env=process.env,userClientFactory,adminClientFactory}){
  const path=new URL(request.url??'/','http://localhost').pathname;const preview=PREVIEW.exec(path),purge=PURGE.exec(path);
  if(!preview&&!purge){drain(request);return response(404,{error:'NOT_FOUND'});}
  if((preview&&request.method!=='GET')||(purge&&request.method!=='POST')){drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});}
  let user;
  try{const token=String(request.headers.authorization??'').replace(/^Bearer\s+/i,'');const factory=userClientFactory??(async(value,config)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value,config));user=await authenticateReviewRequest(await factory(token,env),token);}
  catch{return response(401,{error:'AUTHENTICATION_FAILED'});}
  const factory=adminClientFactory??(async config=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));
  let admin;
  try{admin=await factory(env);if(!await isPlatformAdmin(user.id,env,async()=>admin))return response(403,{error:'PLATFORM_ADMIN_REQUIRED'});}
  catch{return response(503,{error:'PLATFORM_ADMIN_AUTHORIZATION_UNAVAILABLE'});}
  const demoId=(preview??purge)[1];
  try{
    if(preview){
      const {data:manifest,error:manifestError}=await admin.rpc('platform_get_demo_purge_manifest',{p_demo_workspace_id:demoId});
      if(manifestError||!manifest)throw new Error('DEMO_PURGE_MANIFEST_FAILED');
      const {storage_keys,...safePreview}=manifest;
      return response(200,{preview:safePreview});
    }
    if(typeof request.headers['content-type']!=='string'||!request.headers['content-type'].toLowerCase().includes('application/json')){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
    let body;try{body=await readJson(request,16*1024);}catch(error){return response(error.code==='REQUEST_BODY_TOO_LARGE'?413:400,{error:error.code??'INVALID_JSON_BODY'});}
    if(typeof body.typed_company_name!=='string'||!body.typed_company_name.trim()||typeof body.reason!=='string'||body.reason.trim().length<10||body.reason.trim().length>500)
      return response(400,{error:'DEMO_PURGE_CONFIRMATION_REQUIRED'});
    const {data:manifest,error:manifestError}=await admin.rpc('platform_begin_demo_purge',{p_demo_workspace_id:demoId,p_typed_company_name:body.typed_company_name.trim()});
    if(manifestError||!manifest)throw Object.assign(new Error(manifestError?.message??'DEMO_PURGE_MANIFEST_FAILED'),{code:manifestError?.message??'DEMO_PURGE_MANIFEST_FAILED'});
    if(coerceBoolean(manifest.already_purged))return response(200,{purge:{already_purged:true}});
    if(!coerceBoolean(manifest.can_purge))return response(409,{error:'DEMO_PURGE_BLOCKED',blockers:manifest.blockers??[]});
    if(typeof manifest.purge_lease_token!=='string'||!manifest.purge_lease_token)throw new Error('DEMO_PURGE_LEASE_MISSING');
    const storage=await removeObjectsIdempotently(admin,manifest.storage_keys??[]);
    const {data,error}=await admin.rpc('platform_finalize_demo_purge',{p_actor_user_id:user.id,p_demo_workspace_id:demoId,
      p_typed_company_name:body.typed_company_name.trim(),p_reason:body.reason.trim(),p_manifest_digest:manifest.manifest_digest,
      p_purge_lease_token:manifest.purge_lease_token});
    if(error)throw Object.assign(new Error(error.message),{code:error.message});
    return response(200,{purge:{...data,storage_objects_removed:storage.removed,storage_objects_already_missing:storage.already_missing}});
  }catch(error){
    const code=String(error?.code??error?.message??'DEMO_PURGE_FAILED');
    if(['DEMO_WORKSPACE_NOT_FOUND','DEMO_PURGE_BLOCKED','DEMO_PURGE_COMPANY_NAME_MISMATCH','DEMO_PURGE_MANIFEST_CHANGED','DEMO_PURGE_REASON_REQUIRED','DEMO_PURGE_LEASE_EXPIRED','DEMO_PURGE_IN_PROGRESS'].some(x=>code.includes(x)))return response(409,{error:code});
    if(code==='DEMO_PURGE_CONFIRMATION_REQUIRED')return response(400,{error:code});
    return response(503,{error:code.includes('STORAGE')?code:'DEMO_PURGE_FAILED'});
  }
}

function coerceBoolean(value){return value===true||value==='true';}
