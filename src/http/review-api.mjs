import { readRawBody } from './raw-body.mjs';
import { authenticateReviewRequest, getReviewQueue, getShipmentReview, getTenantPermissions, getTenantValidationProfiles, getTenantIntakeInbox, invokeReviewRpc, listUserTenants, requireTenantPermission, runShipmentValidation } from '../services/review-workspace.mjs';
import { isUUID } from '../core/validation.mjs';
import { listOperationalExceptions, createOperationalException, transitionOperationalException } from '../services/exception-workspace.mjs';
import { recordCalibrationEvaluation, listCalibrationEvaluations } from '../services/evidence-quality.mjs';

const MAX_JSON_BYTES = 16 * 1024;
const UUID = '[0-9a-f-]{36}';
const TENANTS = new RegExp(`^/api/v1/tenants/(${UUID})`);
const PERMISSIONS = new RegExp(`^/api/v1/tenants/(${UUID})/review/permissions$`);
const DETAIL = new RegExp(`^/api/v1/tenants/(${UUID})/shipments/(${UUID})/review$`);
const ACTIONS = new RegExp(`^/api/v1/tenants/(${UUID})/shipments/(${UUID})/review/(field-decisions|request-information|approve|reject|return-for-correction)$`);
const CONFLICT = new RegExp(`^/api/v1/tenants/(${UUID})/shipments/(${UUID})/review/conflicts/(${UUID})/resolve$`);
const OVERRIDE = new RegExp(`^/api/v1/tenants/(${UUID})/shipments/(${UUID})/review/validation-issues/(${UUID})/override$`);
const VALIDATE = new RegExp(`^/api/v1/tenants/(${UUID})/shipments/(${UUID})/review/validate$`);
const VALIDATION_PROFILE = new RegExp(`^/api/v1/tenants/(${UUID})/validation-profile$`);
const EXCEPTIONS = new RegExp(`^/api/v1/tenants/(${UUID})/exceptions$`);
const EXCEPTION_TRANSITION = new RegExp(`^/api/v1/tenants/(${UUID})/exceptions/(${UUID})/transition$`);
const EXTRACTION_CALIBRATION = new RegExp(`^/api/v1/tenants/(${UUID})/extraction-calibration$`);

function response(statusCode, body) { return { statusCode, body }; }
function drain(request) { request.resume?.(); }
function parseBearer(request) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '');
  return match?.[1] ?? null;
}
function validateObject(body) { return body && typeof body === 'object' && !Array.isArray(body) ? body : null; }
function requiredString(value, max=2000) { return typeof value==='string' && value.trim().length>0 && value.length<=max; }
function rpcErrorStatus(code) {
  if (code==='REQUEST_BODY_TOO_LARGE'||code==='REQUEST_CONTENT_LENGTH_MISMATCH') return 413;
  if (['AUTHENTICATION_FAILED','AUTHENTICATION_REQUIRED'].includes(code)) return 401;
  if (['TENANT_ACCESS_DENIED','PERMISSION_DENIED','REVIEW_PERMISSION_REQUIRED','CONFLICT_RESOLUTION_PERMISSION_REQUIRED','VALIDATION_OVERRIDE_PERMISSION_REQUIRED','SHIPMENT_APPROVAL_PERMISSION_REQUIRED','VALIDATION_RUN_PERMISSION_REQUIRED','VALIDATION_PROFILE_PERMISSION_REQUIRED'].includes(code)) return 403;
  if (['SHIPMENT_NOT_FOUND','CONFLICT_NOT_FOUND','OPEN_BLOCKER_NOT_FOUND'].includes(code)) return 404;
  if (['SHIPMENT_REVISION_CONFLICT','CONFLICT_ALREADY_CLOSED','SHIPMENT_NOT_READY_FOR_APPROVAL','UNRESOLVED_VALIDATION_BLOCKERS','UNRESOLVED_SHIPMENT_CONFLICTS','CURRENT_REVISION_NOT_VALIDATED','CURRENT_SHIPMENT_REVISION_MISSING','SHIPMENT_ALREADY_APPROVED','BLOCKER_NOT_FOR_CURRENT_REVISION','SHIPMENT_REVISION_CONFLICT','INVALID_SHIPMENT_REVIEW_DECISION','VALIDATION_PROFILE_NOT_PUBLISHED','VALIDATION_PROFILE_CHANGED','SHIPMENT_REVISION_HASH_CONFLICT'].includes(code)) return 409;
  if (['QUEUE_PAGE_OUT_OF_RANGE','INBOX_PAGE_OUT_OF_RANGE'].includes(code) || code.startsWith('INVALID_QUEUE_') || code.startsWith('INVALID_INBOX_')) return 400;
  if (code.startsWith('INVALID_') || code.startsWith('INVALID_VALIDATION_') || code==='SELECTED_VALUE_NOT_A_CONFLICT_CANDIDATE' || code==='SOURCE_DOCUMENT_NOT_LINKED_TO_SHIPMENT' || code.endsWith('_REQUIRED') || code==='SOURCE_PAGE_AND_EVIDENCE_MUST_BE_PAIRED') return 400;
  return 503;
}

export async function handleReviewApi({ request, env=process.env, userClientFactory, adminClientFactory }) {
  const url = new URL(request.url,'http://localhost');
  const path = url.pathname;
  const token = parseBearer(request);
  if (!token) { drain(request); return response(401,{error:'AUTHENTICATION_REQUIRED'}); }
  const userFactory = userClientFactory ?? (async (accessToken,runtimeEnv)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(accessToken,runtimeEnv));
  const adminFactory = adminClientFactory ?? (async (runtimeEnv)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(runtimeEnv));
  let userClient, user;
  try {
    userClient = await userFactory(token,env);
    user = await authenticateReviewRequest(userClient,token);
  } catch { drain(request); return response(401,{error:'AUTHENTICATION_FAILED'}); }
  try {
    if (request.method==='GET' && path==='/api/v1/me/tenants') {
      return response(200,{tenants:await listUserTenants(userClient,user.id)});
    }
    const permissionsMatch=PERMISSIONS.exec(path);
    if (request.method==='GET' && permissionsMatch) {
      const tenantId=permissionsMatch[1];
      return response(200,{permissions:await getTenantPermissions(userClient,{tenantId,userId:user.id})});
    }
    const calibrationMatch=EXTRACTION_CALIBRATION.exec(path);
    if(calibrationMatch&&request.method==='GET'){
      const tenantId=calibrationMatch[1];const adminClient=await adminFactory(env);
      return response(200,{evaluations:await listCalibrationEvaluations(userClient,adminClient,{tenantId,userId:user.id,limit:50})});
    }
    if(calibrationMatch&&request.method==='POST'){
      if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
      const raw=await readRawBody(request,MAX_JSON_BYTES);let body;try{body=validateObject(JSON.parse(raw.toString('utf8')));}catch{body=null;}
      if(!body||!requiredString(body.document_type,80)||!requiredString(body.field_name,128)||!requiredString(body.calibration_version,80)||!Array.isArray(body.rows)||body.rows.length<1||body.rows.length>5000||(body.dataset_digest!=null&&!/^[a-f0-9]{64}$/.test(body.dataset_digest)))return response(400,{error:'INVALID_CALIBRATION_EVALUATION'});
      if(body.rows.some(r=>!r||typeof r.correct!=='boolean'||typeof r.predicted!=='number'||!Number.isFinite(r.predicted)||r.predicted<0||r.predicted>1||typeof r.heldOut!=='boolean'))return response(400,{error:'INVALID_CALIBRATION_ROW'});
      const adminClient=await adminFactory(env);const result=await recordCalibrationEvaluation(userClient,adminClient,{tenantId:calibrationMatch[1],userId:user.id,documentType:body.document_type,fieldName:body.field_name,calibrationVersion:body.calibration_version,datasetDigest:body.dataset_digest,rows:body.rows});
      return response(201,result);
    }
    const exceptionsMatch=EXCEPTIONS.exec(path);
    if (request.method==='GET' && exceptionsMatch) {
      const tenantId=exceptionsMatch[1];
      const status=url.searchParams.get('status')||null;
      const shipmentId=url.searchParams.get('shipment_id')||null;
      if(shipmentId&&!isUUID(shipmentId))return response(400,{error:'INVALID_SHIPMENT_ID'});
      const adminClient=await adminFactory(env);
      return response(200,{exceptions:await listOperationalExceptions(userClient,{tenantId,userId:user.id,status,shipmentId,limit:50})});
    }
    const exceptionTransitionMatch=EXCEPTION_TRANSITION.exec(path);
    if(request.method==='POST'&&(exceptionsMatch||exceptionTransitionMatch)){
      if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
      const raw=await readRawBody(request,MAX_JSON_BYTES);let body;
      try{body=validateObject(JSON.parse(raw.toString('utf8')));}catch{body=null;}
      if(!body)return response(400,{error:'INVALID_JSON_BODY'});
      const adminClient=await adminFactory(env);
      if(exceptionsMatch){
        const tenantId=exceptionsMatch[1];
        for(const key of ['shipment_id','intake_receipt_id','document_id','owner_user_id'])if(body[key]!=null&&!isUUID(body[key]))return response(400,{error:`INVALID_${key.toUpperCase()}`});
        if(!requiredString(body.exception_type,80)||!['info','warning','high','critical'].includes(body.severity)||!requiredString(body.reason_code,80)||!requiredString(body.description,4000))return response(400,{error:'INVALID_OPERATIONAL_EXCEPTION'});
        const result=await createOperationalException(userClient,adminClient,{tenantId,userId:user.id,exception:body});return response(201,{exception:result});
      }
      const [,tenantId,exceptionId]=exceptionTransitionMatch;
      if(!requiredString(body.to_status,32)||!requiredString(body.reason,1000)||(body.assignee_user_id!=null&&!isUUID(body.assignee_user_id)))return response(400,{error:'INVALID_EXCEPTION_TRANSITION'});
      const result=await transitionOperationalException(userClient,adminClient,{tenantId,userId:user.id,exceptionId,toStatus:body.to_status,reason:body.reason,assigneeUserId:body.assignee_user_id??null});return response(200,{exception:result});
    }
    const profileMatch=VALIDATION_PROFILE.exec(path);
    if (request.method==='GET' && profileMatch) {
      const tenantId=profileMatch[1];
      await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'validation.manage_profile'});
      const adminClient=await adminFactory(env);
      return response(200,{profiles:await getTenantValidationProfiles(adminClient,{tenantId})});
    }
    if (request.method==='PUT' && profileMatch) {
      if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json') { drain(request); return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'}); }
      const raw=await readRawBody(request,MAX_JSON_BYTES); let body;
      try { body=validateObject(JSON.parse(raw.toString('utf8'))); } catch { body=null; }
      if (!body) return response(400,{error:'INVALID_JSON_BODY'});
      const tenantId=profileMatch[1];
      await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'validation.manage_profile'});
      if (!requiredString(body.name,120)||!Array.isArray(body.rules)||body.rules.length>500||typeof body.publish!=='boolean'||(body.profile_id!=null&&!isUUID(body.profile_id))) return response(400,{error:'INVALID_VALIDATION_PROFILE'});
      const adminClient=await adminFactory(env);
      const result=await invokeReviewRpc(adminClient,'review_save_validation_profile',{p_tenant_id:tenantId,p_actor_user_id:user.id,p_profile_id:body.profile_id??null,p_name:body.name,p_rules:body.rules,p_publish:body.publish});
      return response(200,{profile:result});
    }
    const tenantMatch = TENANTS.exec(path);
    if (request.method==='GET' && tenantMatch && path===`${tenantMatch[0]}/inbox`) {
      const tenantId=tenantMatch[1];
      await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'shipments.read'});
      const rawPage=url.searchParams.get('page'), rawPageSize=url.searchParams.get('page_size');
      const page=rawPage===null?1:(/^[1-9]\d{0,5}$/.test(rawPage)?Number(rawPage):NaN);
      const pageSize=rawPageSize===null?50:(/^[1-9]\d?$/.test(rawPageSize)?Number(rawPageSize):NaN);
      const state=url.searchParams.get('state')||null;
      if(!Number.isSafeInteger(page)||!Number.isSafeInteger(pageSize)||pageSize>50)return response(400,{error:'INVALID_INBOX_QUERY'});
      const adminClient=await adminFactory(env);
      return response(200,await getTenantIntakeInbox(adminClient,{tenantId,page,pageSize,state}));
    }
    if (request.method==='GET' && tenantMatch && path===`${tenantMatch[0]}/review/queue`) {
      const tenantId=tenantMatch[1];
      await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'shipments.read'});
      const rawPage=url.searchParams.get('page');
      const rawPageSize=url.searchParams.get('page_size');
      const page=rawPage===null ? 1 : (/^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : NaN);
      const pageSize=rawPageSize===null ? 50 : (/^[1-9]\d?$/.test(rawPageSize) ? Number(rawPageSize) : NaN);
      const state=url.searchParams.get('state') || null;
      const search=url.searchParams.get('q') || '';
      if (!Number.isSafeInteger(page) || !Number.isSafeInteger(pageSize) || pageSize>50 || search.length>100) return response(400,{error:'INVALID_QUEUE_QUERY'});
      const result=await getReviewQueue(userClient,{tenantId,page,pageSize,state,search});
      return response(200,result);
    }
    const validateMatch=VALIDATE.exec(path);
    if (request.method==='POST' && validateMatch) {
      const [,tenantId,shipmentId]=validateMatch;
      const adminClient=await adminFactory(env);
      const result=await runShipmentValidation(userClient,adminClient,{tenantId,shipmentId,userId:user.id});
      return response(200,{result});
    }
    const detailMatch=DETAIL.exec(path);
    if (request.method==='GET' && detailMatch) {
      const [,tenantId,shipmentId]=detailMatch;
      await requireTenantPermission(userClient,{tenantId,userId:user.id,permission:'shipments.read'});
      const adminClient=await adminFactory(env);
      return response(200,await getShipmentReview(userClient,adminClient,{tenantId,shipmentId,userId:user.id}));
    }
    if (request.method==='POST' && (ACTIONS.test(path)||CONFLICT.test(path)||OVERRIDE.test(path))) {
      if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json') { drain(request); return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'}); }
      const raw=await readRawBody(request,MAX_JSON_BYTES);
      let body;
      try { body=validateObject(JSON.parse(raw.toString('utf8'))); } catch { body=null; }
      if (!body) return response(400,{error:'INVALID_JSON_BODY'});
      const adminClient=await adminFactory(env);
      const actionMatch=ACTIONS.exec(path);
      if (actionMatch) {
        const [,tenantId,shipmentId,action]=actionMatch;
        if (action==='field-decisions') {
          if (!Number.isInteger(body.expected_revision)||body.expected_revision<1||!requiredString(body.field_name,128)||!requiredString(body.reason)||!['manually_corrected','human_confirmed','later_supplied','not_applicable'].includes(body.decision_type)) return response(400,{error:'INVALID_FIELD_DECISION'});
          if (body.source_document_version_id!=null&&!isUUID(body.source_document_version_id)) return response(400,{error:'INVALID_SOURCE_DOCUMENT_VERSION'});
          if (body.source_page_number!=null&&(!Number.isInteger(body.source_page_number)||body.source_page_number<1)) return response(400,{error:'INVALID_SOURCE_PAGE'});
          if (body.evidence_excerpt!=null&&!requiredString(body.evidence_excerpt,2000)) return response(400,{error:'INVALID_EVIDENCE_EXCERPT'});
          const result=await invokeReviewRpc(adminClient,'review_record_field_decision',{
            p_tenant_id:tenantId,p_shipment_id:shipmentId,p_actor_user_id:user.id,p_expected_revision:body.expected_revision,
            p_field_name:body.field_name,p_value:body.value??null,p_decision_type:body.decision_type,p_reason:body.reason,
            p_source_document_version_id:body.source_document_version_id??null,p_source_page_number:body.source_page_number??null,p_evidence_excerpt:body.evidence_excerpt??null,
          });
          return response(200,{result});
        }
        if(action==='reject'||action==='return-for-correction'){
          if(!Number.isInteger(body.expected_revision)||body.expected_revision<1||!requiredString(body.reason,2000)||body.reason.trim().length<3)return response(400,{error:'INVALID_SHIPMENT_REVIEW_DECISION'});
          const result=await invokeReviewRpc(adminClient,'review_reject_or_return_shipment',{p_tenant_id:tenantId,p_shipment_id:shipmentId,p_actor_user_id:user.id,p_expected_revision:body.expected_revision,p_decision:action==='reject'?'rejected':'returned_for_correction',p_reason:body.reason.trim()});
          return response(200,{result});
        }
        if (action==='request-information') {
          if (!requiredString(body.reason)) return response(400,{error:'MISSING_INFORMATION_REASON_REQUIRED'});
          const result=await invokeReviewRpc(adminClient,'review_request_missing_information',{p_tenant_id:tenantId,p_shipment_id:shipmentId,p_actor_user_id:user.id,p_reason:body.reason});
          return response(200,{result});
        }
        if (action==='approve') {
          const result=await invokeReviewRpc(adminClient,'review_approve_shipment',{p_tenant_id:tenantId,p_shipment_id:shipmentId,p_actor_user_id:user.id});
          return response(200,{result});
        }
      }
      const conflictMatch=CONFLICT.exec(path);
      if (conflictMatch) {
        const [,tenantId,shipmentId,conflictId]=conflictMatch;
        if (!Number.isInteger(body.expected_revision)||body.expected_revision<1||!requiredString(body.reason)) return response(400,{error:'INVALID_CONFLICT_RESOLUTION'});
        const result=await invokeReviewRpc(adminClient,'review_resolve_conflict',{
          p_tenant_id:tenantId,p_conflict_id:conflictId,p_actor_user_id:user.id,p_expected_revision:body.expected_revision,
          p_selected_value:body.selected_value??null,p_reason:body.reason,
        });
        return response(200,{result});
      }
      const overrideMatch=OVERRIDE.exec(path);
      if (overrideMatch) {
        const [,tenantId,shipmentId,issueId]=overrideMatch;
        if (!requiredString(body.reason)) return response(400,{error:'OVERRIDE_REASON_REQUIRED'});
        const result=await invokeReviewRpc(adminClient,'review_override_validation_blocker',{p_tenant_id:tenantId,p_issue_id:issueId,p_actor_user_id:user.id,p_reason:body.reason});
        return response(200,{result});
      }
    }
    drain(request);
    return response(404,{error:'NOT_FOUND'});
  } catch(error) {
    drain(request);
    const code=error.code??error.message?.split(':')[0]??'REVIEW_WORKSPACE_UNAVAILABLE';
    return response(rpcErrorStatus(code),{error:code});
  }
}
