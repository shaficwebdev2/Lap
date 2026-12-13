import { authenticateReviewRequest } from '../services/review-workspace.mjs';

const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const LIST=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/documents$`);
const PREVIEW=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/documents/(${UUID})/preview$`);
const BUCKET='prospect-demo-documents';
function response(statusCode,body){return {statusCode,body};}
function drain(request){request.resume?.();}
function bearer(request){return /^Bearer\s+(.+)$/i.exec(request.headers.authorization??'')?.[1]??null;}
function allowed(userId,env){return new Set(String(env.PLATFORM_ADMIN_USER_IDS??'').split(',').map(x=>x.trim()).filter(Boolean)).has(userId);}
function safeRow(row){return {id:row.id,original_filename:row.original_filename,detected_media_type:row.detected_media_type,byte_size:row.byte_size,sha256_hex:row.sha256_hex,upload_status:row.upload_status,scan_status:row.scan_status,scanner_name:row.scanner_name??null,scan_error_code:row.scan_error_code??null,scanned_at:row.scanned_at??null,created_at:row.created_at};}
async function activeScope(admin,demoId){
 const {data:workspace,error}=await admin.from('platform_demo_workspaces').select('id,prospect_id,consent_id,status,expires_at,legal_hold').eq('id',demoId).maybeSingle();
 if(error)throw new Error('DEMO_WORKSPACE_LOOKUP_FAILED');if(!workspace) return {error:'DEMO_WORKSPACE_NOT_FOUND'};
 if(!['provisioning','ready'].includes(workspace.status)||workspace.legal_hold||new Date(workspace.expires_at).getTime()<=Date.now())return {error:'DEMO_WORKSPACE_NOT_ACTIVE'};
 const {data:consent,error:consentError}=await admin.from('platform_prospect_consents').select('id,status,permitted_scopes,expires_at').eq('id',workspace.consent_id).eq('prospect_id',workspace.prospect_id).maybeSingle();
 if(consentError)throw new Error('DEMO_CONSENT_LOOKUP_FAILED');
 if(!consent||consent.status!=='active'||(consent.expires_at&&new Date(consent.expires_at).getTime()<=Date.now()))return {error:'ACTIVE_PROSPECT_CONSENT_REQUIRED'};
 if(!['receive','store','process','display','retain'].every(scope=>(consent.permitted_scopes??[]).includes(scope)))return {error:'PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING'};
 return {workspace,consent};
}
export async function handlePlatformDemoDocumentsApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;const list=LIST.exec(path),preview=PREVIEW.exec(path);
 if(!list&&!preview){drain(request);return response(404,{error:'NOT_FOUND'});}
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 if(!String(env.PLATFORM_ADMIN_USER_IDS??'').trim())return response(503,{error:'PLATFORM_ADMIN_NOT_CONFIGURED'});
 let user;try{const factory=userClientFactory??(async(value,config)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value,config));user=await authenticateReviewRequest(await factory(token,env),token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!allowed(user.id,env))return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});
 if(list&&request.method!=='GET'){drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});}
 if(preview&&request.method!=='POST'){drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});}if(preview)drain(request);
 try{
  const factory=adminClientFactory??(async config=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));const admin=await factory(env);
  const scope=await activeScope(admin,(list??preview)[1]);if(scope.error)return response(scope.error==='DEMO_WORKSPACE_NOT_FOUND'?404:409,{error:scope.error});
  if(list){
   const {data,error}=await admin.from('platform_demo_documents').select('id,original_filename,detected_media_type,byte_size,sha256_hex,upload_status,scan_status,scanner_name,scan_error_code,scanned_at,created_at').eq('demo_workspace_id',scope.workspace.id).eq('consent_id',scope.workspace.consent_id).order('created_at',{ascending:false}).limit(200);
   if(error)throw new Error('DEMO_DOCUMENT_LIST_FAILED');
   const audit=await admin.from('platform_demo_workspace_events').insert({demo_workspace_id:scope.workspace.id,prospect_id:scope.workspace.prospect_id,actor_user_id:user.id,event_type:'documents_listed',metadata:{document_count:(data??[]).length}});
   if(audit.error)throw new Error('DEMO_DOCUMENT_LIST_AUDIT_FAILED');return response(200,{documents:(data??[]).map(safeRow)});
  }
  const demoId=preview[1],documentId=preview[2];
  const {data:document,error}=await admin.from('platform_demo_documents').select('id,demo_workspace_id,prospect_id,storage_key,original_filename,detected_media_type,upload_status,scan_status').eq('id',documentId).eq('demo_workspace_id',demoId).eq('consent_id',scope.workspace.consent_id).maybeSingle();
  if(error)throw new Error('DEMO_DOCUMENT_LOOKUP_FAILED');if(!document)return response(404,{error:'DEMO_DOCUMENT_NOT_FOUND'});
  if(document.upload_status!=='clean'||document.scan_status!=='clean')return response(409,{error:'DEMO_DOCUMENT_NOT_CLEAN'});
  const signed=await admin.storage.from(BUCKET).createSignedUrl(document.storage_key,60,{download:false});
  if(signed.error||!signed.data?.signedUrl)throw new Error('DEMO_DOCUMENT_SIGNED_URL_FAILED');
  const audit=await admin.from('platform_demo_workspace_events').insert({demo_workspace_id:scope.workspace.id,prospect_id:scope.workspace.prospect_id,actor_user_id:user.id,event_type:'preview_url_issued',object_id:document.id,metadata:{expires_in_seconds:60,scan_status:document.scan_status}});
  if(audit.error)throw new Error('DEMO_DOCUMENT_PREVIEW_AUDIT_FAILED');
  return response(200,{document:{id:document.id,original_filename:document.original_filename,detected_media_type:document.detected_media_type},signed_url:signed.data.signedUrl,expires_in_seconds:60});
 }catch{return response(503,{error:'DEMO_DOCUMENT_OPERATION_FAILED'});}
}
