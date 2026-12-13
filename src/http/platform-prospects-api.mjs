import { authenticateReviewRequest } from '../services/review-workspace.mjs';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const DETAIL = new RegExp(`^/api/v1/platform/prospects/(${UUID})$`);
const NOTES = new RegExp(`^/api/v1/platform/prospects/(${UUID})/notes$`);
const CONSENT = new RegExp(`^/api/v1/platform/prospects/(${UUID})/consent$`);
const DEMO_WORKSPACES = new RegExp(`^/api/v1/platform/prospects/(${UUID})/demo-workspaces$`);
const WITHDRAW_CONSENT = new RegExp(`^/api/v1/platform/prospect-consents/(${UUID})/withdraw$`);
const ACTIVATE_DEMO = new RegExp(`^/api/v1/platform/demo-workspaces/(${UUID})/activate$`);
const STATUSES = new Set(['lead','contacted','permission_requested','permission_granted','demo_preparing','processing','results_ready','presented','follow_up','converted','closed']);
const FIELDS = ['company_name','location','business_email','business_phone','contact_name','contact_role','lead_source','first_contact_at','assigned_to','follow_up_at','pipeline_status','closed_reason'];
function response(statusCode, body) { return { statusCode, body }; }
function drain(request) { request.resume?.(); }
function bearer(request) { return /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? null; }
function allowed(userId, env) { return new Set(String(env.PLATFORM_ADMIN_USER_IDS ?? '').split(',').map(x=>x.trim()).filter(Boolean)).has(userId); }
async function readBody(request) {
  let size=0; const chunks=[];
  for await (const chunk of request) { size+=chunk.length; if(size>16384) throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'),{statusCode:413}); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw Object.assign(new Error('INVALID_JSON_BODY'),{statusCode:400}); }
}
function errorStatus(code) {
  if(code==='PROSPECT_NOT_FOUND')return 404;
  if(code==='PLATFORM_ADMIN_ACCESS_REQUIRED')return 403;
  if(code==='PLATFORM_ADMIN_NOT_CONFIGURED')return 503;
  if(code==='INVALID_JSON_BODY'||code==='REQUEST_BODY_TOO_LARGE'||code.startsWith('INVALID_'))return code==='REQUEST_BODY_TOO_LARGE'?413:400;
  if(['PROSPECT_CONVERSION_REQUIRES_CONVERSION_WORKFLOW','INVALID_PROSPECT_STATUS_TRANSITION','ACTIVE_PROSPECT_CONSENT_ALREADY_EXISTS','ACTIVE_PROSPECT_CONSENT_REQUIRED','PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING','PROSPECT_CONSENT_NOT_ACTIVE','DEMO_WORKSPACE_NOT_PROVISIONING','DEMO_WORKSPACE_EXPIRED','DEMO_PRIVATE_STORAGE_NOT_READY'].includes(code))return 409;
  return 503;
}
function cursorEncode(row) { return Buffer.from(JSON.stringify({created_at:row.created_at,id:row.id})).toString('base64url'); }
function cursorDecode(value) {
  if(!value)return null;
  if(typeof value!=='string'||value.length>512)throw Object.assign(new Error('INVALID_PROSPECT_CURSOR'),{statusCode:400});
  try { const v=JSON.parse(Buffer.from(value,'base64url').toString('utf8')); if(!v||typeof v.created_at!=='string'||!/^\d{4}-\d\d-\d\dT/.test(v.created_at)||!new RegExp(`^${UUID}$`,'i').test(v.id))throw new Error(); return v; }
  catch { throw Object.assign(new Error('INVALID_PROSPECT_CURSOR'),{statusCode:400}); }
}
export async function handlePlatformProspectsApi({request,env=process.env,userClientFactory,adminClientFactory}) {
  const path=new URL(request.url??'/', 'http://localhost').pathname;
  const token=bearer(request); if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
  const userFactory=userClientFactory??(async(value,config)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value,config));
  const adminFactory=adminClientFactory??(async config=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));
  let user; try { const uc=await userFactory(token,env); user=await authenticateReviewRequest(uc,token); } catch { drain(request); return response(401,{error:'AUTHENTICATION_FAILED'}); }
  if(!String(env.PLATFORM_ADMIN_USER_IDS??'').trim())return response(503,{error:'PLATFORM_ADMIN_NOT_CONFIGURED'});
  if(!allowed(user.id,env))return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});
  try {
    const admin=await adminFactory(env);
    if(request.method==='GET'&&path==='/api/v1/platform/prospects') {
      const url=new URL(request.url,'http://localhost'); const query=(url.searchParams.get('q')??'').trim(); const status=url.searchParams.get('status')||null;
      const limitRaw=url.searchParams.get('limit')??'25'; const limit=Number(limitRaw); if(!Number.isInteger(limit)||limit<1||limit>100)return response(400,{error:'INVALID_PROSPECT_PAGE_SIZE'});
      if(query.length>100)return response(400,{error:'INVALID_PROSPECT_QUERY'}); if(status&&!STATUSES.has(status))return response(400,{error:'INVALID_PROSPECT_STATUS'});
      const cursor=cursorDecode(url.searchParams.get('cursor'));
      const {data,error}=await admin.rpc('platform_list_prospects',{p_query:query||null,p_status:status,p_limit:limit,p_before_created_at:cursor?.created_at??null,p_before_id:cursor?.id??null});
      if(error)throw Object.assign(new Error('PROSPECT_LIST_FAILED'),{cause:error});
      const items=data?.items??[]; return response(200,{items,has_more:Boolean(data?.has_more),next_cursor:data?.has_more&&items.length?cursorEncode(items.at(-1)):null});
    }
    if(request.method==='POST'&&path==='/api/v1/platform/prospects') {
      if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
      const body=await readBody(request); const args={p_actor_user_id:user.id};
      for(const key of ['company_name','location','business_email','business_phone','contact_name','contact_role','lead_source','first_contact_at','assigned_to','follow_up_at'])args[`p_${key}`]=body[key]??null;
      const {data,error}=await admin.rpc('platform_create_prospect',args); if(error)throw Object.assign(new Error(error.message||'PROSPECT_CREATE_FAILED'),{cause:error}); return response(201,{prospect:data});
    }
    const detail=DETAIL.exec(path);
    if(request.method==='GET'&&detail) {
      const id=detail[1]; const [p,n,e,c,w]=await Promise.all([
        admin.from('platform_prospects').select('*').eq('id',id).maybeSingle(),
        admin.from('platform_prospect_notes').select('id,body,created_by,created_at').eq('prospect_id',id).order('created_at',{ascending:false}).limit(100),
        admin.from('platform_prospect_events').select('id,actor_user_id,event_type,previous_status,new_status,metadata,created_at').eq('prospect_id',id).order('created_at',{ascending:false}).limit(100),
        admin.from('platform_prospect_consents').select('id,status,grantor_name,grantor_role,consent_method,consent_text_version,purpose_description,permitted_scopes,granted_at,expires_at,withdrawn_at,recorded_by').eq('prospect_id',id).order('created_at',{ascending:false}).limit(20),
        admin.from('platform_demo_workspaces').select('id,status,storage_prefix,processing_profile_version,expires_at,legal_hold,created_at,updated_at').eq('prospect_id',id).order('created_at',{ascending:false}).limit(20),
      ]);
      if(p.error||n.error||e.error||c.error||w.error)throw new Error('PROSPECT_DETAIL_FAILED'); if(!p.data)return response(404,{error:'PROSPECT_NOT_FOUND'});
      return response(200,{prospect:p.data,notes:n.data??[],events:e.data??[],consents:c.data??[],demo_workspaces:w.data??[]});
    }
    if(request.method==='PATCH'&&detail) {
      if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
      const body=await readBody(request); const args={p_actor_user_id:user.id,p_prospect_id:detail[1]};
      for(const key of FIELDS)if(Object.hasOwn(body,key))args[`p_${key}`]=body[key];
      if(Object.hasOwn(body,'follow_up_at')&&body.follow_up_at===null)args.p_clear_follow_up=true;
      const {data,error}=await admin.rpc('platform_update_prospect',args); if(error)throw Object.assign(new Error(error.message||'PROSPECT_UPDATE_FAILED'),{cause:error}); return response(200,{prospect:data});
    }
    const consent=CONSENT.exec(path);
    if(request.method==='POST'&&consent) {
      if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
      const body=await readBody(request); const {data,error}=await admin.rpc('platform_record_prospect_consent',{
        p_actor_user_id:user.id,p_prospect_id:consent[1],p_grantor_name:body.grantor_name,p_grantor_role:body.grantor_role,
        p_consent_method:body.consent_method,p_consent_text_version:body.consent_text_version,p_consent_text_snapshot:body.consent_text_snapshot,
        p_purpose_description:body.purpose_description,p_permitted_scopes:body.permitted_scopes,p_evidence_reference:body.evidence_reference??null,
        p_granted_at:body.granted_at??new Date().toISOString(),p_expires_at:body.expires_at??null,
      });
      if(error)throw Object.assign(new Error(error.message||'PROSPECT_CONSENT_RECORD_FAILED'),{cause:error}); return response(201,{consent:data});
    }
    const demo=DEMO_WORKSPACES.exec(path);
    if(request.method==='POST'&&demo) {
      if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
      const body=await readBody(request); const {data,error}=await admin.rpc('platform_create_demo_workspace',{p_actor_user_id:user.id,p_prospect_id:demo[1],p_expires_at:body.expires_at,p_processing_profile_version:body.processing_profile_version??'demo-v1'});
      if(error)throw Object.assign(new Error(error.message||'DEMO_WORKSPACE_CREATE_FAILED'),{cause:error}); return response(201,{demo_workspace:data});
    }
    const activate=ACTIVATE_DEMO.exec(path);
    if(request.method==='POST'&&activate) {
      drain(request);
      const {data,error}=await admin.rpc('platform_activate_demo_workspace',{p_actor_user_id:user.id,p_demo_workspace_id:activate[1]});
      if(error)throw Object.assign(new Error(error.message||'DEMO_WORKSPACE_ACTIVATION_FAILED'),{cause:error});return response(200,{demo_workspace:data});
    }
    const withdrawal=WITHDRAW_CONSENT.exec(path);
    if(request.method==='POST'&&withdrawal) {
      if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
      const body=await readBody(request); const {data,error}=await admin.rpc('platform_withdraw_prospect_consent',{p_actor_user_id:user.id,p_consent_id:withdrawal[1],p_reason:body.reason});
      if(error)throw Object.assign(new Error(error.message||'PROSPECT_CONSENT_WITHDRAWAL_FAILED'),{cause:error}); return response(200,{consent:data});
    }
    const note=NOTES.exec(path);
    if(request.method==='POST'&&note) {
      if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
      const body=await readBody(request); const {data,error}=await admin.rpc('platform_add_prospect_note',{p_actor_user_id:user.id,p_prospect_id:note[1],p_body:body.body});
      if(error)throw Object.assign(new Error(error.message||'PROSPECT_NOTE_FAILED'),{cause:error}); return response(201,{note:data});
    }
    return response(404,{error:'NOT_FOUND'});
  } catch(error) {
    const code=String(error?.message??'PROSPECT_OPERATION_FAILED');
    const known=['INVALID_PROSPECT_COMPANY_NAME','INVALID_PROSPECT_EMAIL','INVALID_PROSPECT_ASSIGNEE','INVALID_PROSPECT_STATUS','INVALID_PROSPECT_NOTE','INVALID_PROSPECT_PAGE_SIZE','INVALID_PROSPECT_QUERY','INVALID_PROSPECT_CURSOR','PROSPECT_NOT_FOUND','PROSPECT_CONVERSION_REQUIRES_CONVERSION_WORKFLOW','INVALID_PROSPECT_STATUS_TRANSITION','PROSPECT_CLOSURE_REASON_REQUIRED','PROSPECT_CONSENT_GRANTOR_REQUIRED','INVALID_PROSPECT_CONSENT_METHOD','PROSPECT_CONSENT_TEXT_REQUIRED','PROSPECT_CONSENT_PURPOSE_REQUIRED','INVALID_PROSPECT_CONSENT_SCOPES','PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING','INVALID_PROSPECT_CONSENT_DATES','PROSPECT_CONSENT_ALREADY_EXPIRED','INVALID_DEMO_EXPIRY','INVALID_DEMO_PROCESSING_PROFILE','PROSPECT_CONSENT_WITHDRAWAL_REASON_REQUIRED','PROSPECT_CONSENT_NOT_ACTIVE','DEMO_WORKSPACE_NOT_PROVISIONING','DEMO_WORKSPACE_EXPIRED','DEMO_PRIVATE_STORAGE_NOT_READY'];
    const safe=known.find(x=>code.includes(x))??(error.statusCode===413?'REQUEST_BODY_TOO_LARGE':error.statusCode===400?'INVALID_JSON_BODY':'PROSPECT_OPERATION_FAILED');
    return response(error.statusCode??errorStatus(safe),{error:safe});
  }
}
