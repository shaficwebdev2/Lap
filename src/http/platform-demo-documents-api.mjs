import { createHash } from 'node:crypto';
import { renderDemoPdfPage } from '../services/demo-pdf-pages.mjs';
import { authenticateReviewRequest } from '../services/review-workspace.mjs';

const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const LIST=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/documents$`);
const PREVIEW=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/documents/(${UUID})/preview$`);
const PAGES=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/documents/(${UUID})/pages$`);
const BUCKET='prospect-demo-documents';
function response(statusCode,body){return {statusCode,body};}
function drain(request){request.resume?.();}
function bearer(request){return /^Bearer\s+(.+)$/i.exec(request.headers.authorization??'')?.[1]??null;}
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
function safeRow(row){return {id:row.id,original_filename:row.original_filename,detected_media_type:row.detected_media_type,byte_size:row.byte_size,sha256_hex:row.sha256_hex,upload_status:row.upload_status,scan_status:row.scan_status,scanner_name:row.scanner_name??null,scan_error_code:row.scan_error_code??null,scanned_at:row.scanned_at??null,created_at:row.created_at};}
async function activeScope(admin,demoId,{allowInactive=false}={}){
 const {data:workspace,error}=await admin.from('platform_demo_workspaces').select('id,prospect_id,consent_id,status,expires_at,legal_hold,storage_prefix,purged_at').eq('id',demoId).maybeSingle();
 if(error)throw new Error('DEMO_WORKSPACE_LOOKUP_FAILED');if(!workspace)return {error:'DEMO_WORKSPACE_NOT_FOUND'};
 const {data:consent,error:consentError}=await admin.from('platform_prospect_consents').select('id,status,permitted_scopes,expires_at').eq('id',workspace.consent_id).eq('prospect_id',workspace.prospect_id).maybeSingle();
 if(consentError)throw new Error('DEMO_CONSENT_LOOKUP_FAILED');
 const workspaceActive=['provisioning','ready'].includes(workspace.status)&&!workspace.legal_hold&&Date.parse(workspace.expires_at)>Date.now();
 const consentActive=Boolean(consent&&consent.status==='active'&&(!consent.expires_at||Date.parse(consent.expires_at)>Date.now())&&['receive','store','process','display','retain'].every(scope=>(consent.permitted_scopes??[]).includes(scope)));
 if(!allowInactive&&(!workspaceActive||!consentActive))return {error:!consentActive?'ACTIVE_PROSPECT_CONSENT_REQUIRED':'DEMO_WORKSPACE_NOT_ACTIVE'};
 return {workspace,consent,active:workspaceActive&&consentActive};
}
function safeInactiveRow(row){return {id:row.id,original_filename:'Hidden while consent is inactive',detected_media_type:row.detected_media_type,byte_size:row.byte_size,sha256_hex:null,upload_status:row.upload_status,scan_status:row.scan_status,scanner_name:null,scan_error_code:null,scanned_at:null,created_at:row.created_at};}
export async function handlePlatformDemoDocumentsApi({request,env=process.env,userClientFactory,adminClientFactory,pdfRenderer=renderDemoPdfPage}){
 const parsedUrl=new URL(request.url??'/','http://localhost');const path=parsedUrl.pathname;const list=LIST.exec(path),preview=PREVIEW.exec(path),pages=PAGES.exec(path);
 if(!list&&!preview&&!pages){drain(request);return response(404,{error:'NOT_FOUND'});}
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 if(!String(env.PLATFORM_ADMIN_USER_IDS??'').trim())return response(503,{error:'PLATFORM_ADMIN_NOT_CONFIGURED'});
 let user;try{const factory=userClientFactory??(async(value,config)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value,config));user=await authenticateReviewRequest(await factory(token,env),token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!(await isPlatformAdmin(user.id,env,adminClientFactory)))return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});
 if(list&&request.method!=='GET'){drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});}
 if(preview&&request.method!=='POST'){drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});}if(preview)drain(request);
 try{
  const factory=adminClientFactory??(async config=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));const admin=await factory(env);
  const scope=await activeScope(admin,(list??preview??pages)[1],{allowInactive:Boolean(list)});if(scope.error)return response(scope.error==='DEMO_WORKSPACE_NOT_FOUND'?404:409,{error:scope.error});
  if(list){
   const {data,error}=await admin.from('platform_demo_documents').select('id,original_filename,detected_media_type,byte_size,sha256_hex,upload_status,scan_status,scanner_name,scan_error_code,scanned_at,created_at').eq('demo_workspace_id',scope.workspace.id).eq('consent_id',scope.workspace.consent_id).order('created_at',{ascending:false}).limit(200);
   if(error)throw new Error('DEMO_DOCUMENT_LIST_FAILED');
   if(!scope.workspace.purged_at){const audit=await admin.from('platform_demo_workspace_events').insert({demo_workspace_id:scope.workspace.id,prospect_id:scope.workspace.prospect_id,actor_user_id:user.id,event_type:'documents_listed',metadata:{document_count:(data??[]).length,metadata_only:!scope.active}});if(audit.error)throw new Error('DEMO_DOCUMENT_LIST_AUDIT_FAILED');}
   return response(200,{documents:(data??[]).map(row=>scope.active?safeRow(row):safeInactiveRow(row)),consent_active:scope.active,purged:Boolean(scope.workspace.purged_at)});
  }
  const demoId=(preview??pages)[1],documentId=(preview??pages)[2];
  const {data:document,error}=await admin.from('platform_demo_documents').select('id,demo_workspace_id,prospect_id,storage_key,original_filename,detected_media_type,byte_size,sha256_hex,upload_status,scan_status').eq('id',documentId).eq('demo_workspace_id',demoId).eq('consent_id',scope.workspace.consent_id).maybeSingle();
  if(error)throw new Error('DEMO_DOCUMENT_LOOKUP_FAILED');if(!document)return response(404,{error:'DEMO_DOCUMENT_NOT_FOUND'});
  if(document.upload_status!=='clean'||document.scan_status!=='clean')return response(409,{error:'DEMO_DOCUMENT_NOT_CLEAN'});
  if(pages){
   const requested=Number(parsedUrl.searchParams.get('page')??'1');
   if(!Number.isInteger(requested)||requested<1||requested>100)return response(400,{error:'DEMO_PDF_PAGE_INVALID'});
   let signedUrl,renderMode='download',pageCount=1,pageHash=null;
   if(document.detected_media_type==='application/pdf'){
    const downloaded=await admin.storage.from(BUCKET).download(document.storage_key);
    if(downloaded.error||!downloaded.data)throw new Error('DEMO_ORIGINAL_DOWNLOAD_FAILED');
    const bytes=Buffer.from(await downloaded.data.arrayBuffer());
    if(bytes.length!==Number(document.byte_size)||createHash('sha256').update(bytes).digest('hex')!==document.sha256_hex)throw new Error('DEMO_ORIGINAL_HASH_MISMATCH');
    const rendered=await pdfRenderer(bytes,requested);pageCount=rendered.pageCount;pageHash=createHash('sha256').update(rendered.png).digest('hex');
    const storageKey=`${scope.workspace.storage_prefix}/page-previews/${document.id}/${document.sha256_hex}-page-${requested}-${pageHash}.png`;
    const uploaded=await admin.storage.from(BUCKET).upload(storageKey,rendered.png,{contentType:'image/png',upsert:true,cacheControl:'0'});
    if(uploaded.error)throw new Error('DEMO_PAGE_IMAGE_STORAGE_FAILED');
    const saved=await admin.from('platform_demo_document_page_previews').upsert({demo_workspace_id:demoId,demo_document_id:document.id,consent_id:scope.workspace.consent_id,page_number:requested,storage_key:storageKey,sha256_hex:pageHash,expires_at:new Date(Date.now()+15*60*1000).toISOString(),created_by:user.id},{onConflict:'demo_document_id,consent_id,page_number'});
    if(saved.error)throw new Error('DEMO_PAGE_IMAGE_RECORD_FAILED');
    const pageSigned=await admin.storage.from(BUCKET).createSignedUrl(storageKey,60,{download:false});
    if(pageSigned.error||!pageSigned.data?.signedUrl)throw new Error('DEMO_PAGE_IMAGE_SIGNED_URL_FAILED');
    signedUrl=pageSigned.data.signedUrl;renderMode='image';
   }else{
    if(pages&&requested!==1)return response(404,{error:'DEMO_DOCUMENT_PAGE_NOT_FOUND'});
  const signed=await admin.storage.from(BUCKET).createSignedUrl(document.storage_key,60,{download:false});
    if(signed.error||!signed.data?.signedUrl)throw new Error('DEMO_DOCUMENT_SIGNED_URL_FAILED');
    signedUrl=signed.data.signedUrl;renderMode=document.detected_media_type?.startsWith('image/')?'image':'download';
   }
   const audit=await admin.from('platform_demo_workspace_events').insert({demo_workspace_id:scope.workspace.id,prospect_id:scope.workspace.prospect_id,actor_user_id:user.id,event_type:'preview_url_issued',object_id:document.id,metadata:{expires_in_seconds:60,scan_status:document.scan_status,page_number:requested,page_count:pageCount,render_mode:renderMode,page_sha256_hex:pageHash}});
   if(audit.error)throw new Error('DEMO_DOCUMENT_PREVIEW_AUDIT_FAILED');
   return response(200,{document:{id:document.id,original_filename:document.original_filename,detected_media_type:document.detected_media_type},page_number:requested,page_count:pageCount,render_mode:renderMode,signed_url:signedUrl,expires_in_seconds:60,page_sha256_hex:pageHash});
  }
  const signed=await admin.storage.from(BUCKET).createSignedUrl(document.storage_key,60,{download:false});
  if(signed.error||!signed.data?.signedUrl)throw new Error('DEMO_DOCUMENT_SIGNED_URL_FAILED');
  const audit=await admin.from('platform_demo_workspace_events').insert({demo_workspace_id:scope.workspace.id,prospect_id:scope.workspace.prospect_id,actor_user_id:user.id,event_type:'preview_url_issued',object_id:document.id,metadata:{expires_in_seconds:60,scan_status:document.scan_status}});
  if(audit.error)throw new Error('DEMO_DOCUMENT_PREVIEW_AUDIT_FAILED');
  return response(200,{document:{id:document.id,original_filename:document.original_filename,detected_media_type:document.detected_media_type},signed_url:signed.data.signedUrl,expires_in_seconds:60});
 }catch(error){const code=String(error?.code??error?.message??'DEMO_DOCUMENT_OPERATION_FAILED');if(['DEMO_PDF_PAGE_INVALID','DEMO_PDF_INVALID'].includes(code))return response(400,{error:code});if(code==='DEMO_PDF_PAGE_NOT_FOUND'||code==='DEMO_DOCUMENT_PAGE_NOT_FOUND')return response(404,{error:code});if(code==='DEMO_PDF_PAGE_LIMIT_EXCEEDED'||code==='DEMO_PDF_PAGE_IMAGE_SIZE_INVALID')return response(413,{error:code});return response(503,{error:'DEMO_DOCUMENT_OPERATION_FAILED'});}
}
