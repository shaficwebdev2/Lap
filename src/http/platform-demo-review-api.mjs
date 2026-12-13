import { authenticateReviewRequest } from '../services/review-workspace.mjs';
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const REVIEW=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/documents/(${UUID})/review$`);
const DECISIONS=new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/documents/(${UUID})/field-decisions$`);
const BUCKET='prospect-demo-documents';
function response(statusCode,body){return {statusCode,body};}
function drain(request){request.resume?.();}
function bearer(request){return /^Bearer\s+(.+)$/i.exec(request.headers.authorization??'')?.[1]??null;}
function allowed(userId,env){return new Set(String(env.PLATFORM_ADMIN_USER_IDS??'').split(',').map(x=>x.trim()).filter(Boolean)).has(userId);}
async function getScope(admin,demoId,docId){
 const {data:workspace,error}=await admin.from('platform_demo_workspaces').select('id,prospect_id,consent_id,status,expires_at,legal_hold').eq('id',demoId).maybeSingle();
 if(error)throw new Error('DEMO_WORKSPACE_LOOKUP_FAILED');if(!workspace)return {error:'DEMO_WORKSPACE_NOT_FOUND'};
 if(workspace.status!=='ready'||workspace.legal_hold||new Date(workspace.expires_at).getTime()<=Date.now())return {error:'DEMO_WORKSPACE_NOT_ACTIVE'};
 const {data:consent,error:ce}=await admin.from('platform_prospect_consents').select('id,status,permitted_scopes,expires_at').eq('id',workspace.consent_id).eq('prospect_id',workspace.prospect_id).maybeSingle();
 if(ce)throw new Error('DEMO_CONSENT_LOOKUP_FAILED');if(!consent||consent.status!=='active'||(consent.expires_at&&new Date(consent.expires_at).getTime()<=Date.now())||!['receive','store','process','display','retain'].every(x=>(consent.permitted_scopes??[]).includes(x)))return {error:'ACTIVE_PROSPECT_CONSENT_REQUIRED'};
 const {data:document,error:de}=await admin.from('platform_demo_documents').select('id,demo_workspace_id,prospect_id,storage_key,original_filename,detected_media_type,byte_size,sha256_hex,upload_status,scan_status').eq('id',docId).eq('demo_workspace_id',demoId).eq('consent_id',workspace.consent_id).maybeSingle();
 if(de)throw new Error('DEMO_DOCUMENT_LOOKUP_FAILED');if(!document)return {error:'DEMO_DOCUMENT_NOT_FOUND'};if(document.upload_status!=='clean'||document.scan_status!=='clean')return {error:'DEMO_DOCUMENT_NOT_CLEAN'};
 return {workspace,consent,document};
}
export async function handlePlatformDemoReviewApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;const review=REVIEW.exec(path),decision=DECISIONS.exec(path);if(!review&&!decision){drain(request);return response(404,{error:'NOT_FOUND'});}
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}if(!String(env.PLATFORM_ADMIN_USER_IDS??'').trim())return response(503,{error:'PLATFORM_ADMIN_NOT_CONFIGURED'});
 let user;try{const factory=userClientFactory??(async(value,config)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value,config));user=await authenticateReviewRequest(await factory(token,env),token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!allowed(user.id,env))return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});
 if(review&&request.method!=='GET'){drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});}if(decision&&request.method!=='POST'){drain(request);return response(405,{error:'METHOD_NOT_ALLOWED'});}
 try{
  const factory=adminClientFactory??(async config=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));const admin=await factory(env);const match=review??decision;const scope=await getScope(admin,match[1],match[2]);if(scope.error)return response(scope.error==='DEMO_WORKSPACE_NOT_FOUND'||scope.error==='DEMO_DOCUMENT_NOT_FOUND'?404:409,{error:scope.error});
  if(review){
   const {data:runs,error:re}=await admin.from('platform_demo_processing_runs').select('id,job_id,source_sha256_hex,processing_profile_version,status,document_type,classification_confidence,language_status,raw_text_sha256_hex,ocr_engine,ocr_engine_version,extraction_payload,error_code,review_revision,started_at,finished_at,created_at').eq('demo_workspace_id',scope.workspace.id).eq('demo_document_id',scope.document.id).eq('consent_id',scope.workspace.consent_id).order('created_at',{ascending:false}).limit(1);
   if(re)throw new Error('DEMO_REVIEW_RUN_LOOKUP_FAILED');const run=runs?.[0];if(!run)return response(404,{error:'DEMO_PROCESSING_RUN_NOT_FOUND'});if(run.status!=='needs_review')return response(409,{error:'DEMO_PROCESSING_RUN_NOT_REVIEWABLE'});
   const {data:decisions, error:de}=await admin.from('platform_demo_field_decisions').select('id,revision_number,field_name,decision_type,value_json,reason,source_page_number,evidence_excerpt,decided_by,created_at').eq('processing_run_id',run.id).order('revision_number',{ascending:true}).limit(500);
   if(de)throw new Error('DEMO_REVIEW_DECISIONS_LOOKUP_FAILED');
   const signed=await admin.storage.from(BUCKET).createSignedUrl(scope.document.storage_key,60,{download:false});if(signed.error||!signed.data?.signedUrl)throw new Error('DEMO_REVIEW_SIGNED_URL_FAILED');
   const audit=await admin.from('platform_demo_workspace_events').insert({demo_workspace_id:scope.workspace.id,prospect_id:scope.workspace.prospect_id,actor_user_id:user.id,event_type:'review_opened',object_id:run.id,metadata:{document_id:scope.document.id,review_revision:run.review_revision}});if(audit.error)throw new Error('DEMO_REVIEW_AUDIT_FAILED');
   return response(200,{document:{id:scope.document.id,original_filename:scope.document.original_filename,detected_media_type:scope.document.detected_media_type,sha256_hex:scope.document.sha256_hex},run,decisions:decisions??[],signed_url:signed.data.signedUrl,expires_in_seconds:60});
  }
  let body;try{let raw='';for await(const chunk of request){raw+=chunk.toString('utf8');if(raw.length>12000)throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'),{statusCode:413});}body=JSON.parse(raw||'{}');}catch(error){return response(error.statusCode??400,{error:error.statusCode===413?'REQUEST_BODY_TOO_LARGE':'INVALID_JSON_BODY'});}
  const {data,error}=await admin.rpc('platform_record_demo_field_decision',{p_actor_user_id:user.id,p_demo_workspace_id:scope.workspace.id,p_demo_document_id:scope.document.id,p_processing_run_id:body.processing_run_id,p_expected_revision:body.expected_revision,p_field_name:body.field_name,p_decision_type:body.decision_type,p_value_json:body.value_json??null,p_reason:body.reason,p_source_page_number:body.source_page_number??null,p_evidence_excerpt:body.evidence_excerpt??null});
  if(error){const code=String(error.message??'');if(['DEMO_REVIEW_REVISION_CONFLICT','DEMO_PROCESSING_RUN_NOT_REVIEWABLE','DEMO_FIELD_NOT_IN_EXTRACTION','DEMO_CORRECTED_VALUE_REQUIRED','DEMO_FIELD_DECISION_REASON_REQUIRED','INVALID_DEMO_FIELD_EVIDENCE','INVALID_DEMO_FIELD_DECISION','INVALID_DEMO_FIELD_NAME'].some(x=>code.includes(x)))return response(409,{error:code.match(/DEMO_REVIEW_REVISION_CONFLICT|DEMO_PROCESSING_RUN_NOT_REVIEWABLE|DEMO_FIELD_NOT_IN_EXTRACTION|DEMO_CORRECTED_VALUE_REQUIRED|DEMO_FIELD_DECISION_REASON_REQUIRED|INVALID_DEMO_FIELD_EVIDENCE|INVALID_DEMO_FIELD_DECISION|INVALID_DEMO_FIELD_NAME/)?.[0]});throw new Error('DEMO_FIELD_DECISION_FAILED');}
  return response(201,{decision:data});
 }catch{return response(503,{error:'DEMO_REVIEW_OPERATION_FAILED'});}
}
