import { createHash } from 'node:crypto';
import { authenticateReviewRequest, getTenantValidationProfiles } from '../services/review-workspace.mjs';
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
import { calibrationMetrics, buildConfidenceCalibrationBins } from '../core/extraction-quality.mjs';

const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const PROFILES=new RegExp(`^/api/v1/platform/tenants/(${UUID})/validation-profiles$`);
const CALIBRATION=new RegExp(`^/api/v1/platform/tenants/(${UUID})/extraction-calibration$`);
const response=(statusCode,body)=>({statusCode,body});
const drain=request=>request.resume?.();
const bearer=request=>/^Bearer\s+(.+)$/i.exec(request.headers.authorization??'')?.[1]??null;
const validUuid=value=>new RegExp(`^${UUID}$`,'i').test(value??'');
const canonicalJson=value=>Array.isArray(value)?value.map(canonicalJson):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonicalJson(value[k])])):value;
async function readJson(request,limit=1024*1024){const chunks=[];let size=0;for await(const chunk of request){size+=chunk.length;if(size>limit)throw Object.assign(new Error('REQUEST_BODY_TOO_LARGE'),{code:'REQUEST_BODY_TOO_LARGE'});chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Object.assign(new Error('INVALID_JSON_BODY'),{code:'INVALID_JSON_BODY'});}}
function status(code){if(['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code))return 401;if(code==='PLATFORM_ADMIN_ACCESS_REQUIRED')return 403;if(code==='TENANT_NOT_FOUND'||code==='VALIDATION_PROFILE_NOT_FOUND')return 404;if(code==='REQUEST_BODY_TOO_LARGE')return 413;if(code.startsWith('INVALID_')||code.endsWith('_REQUIRED'))return 400;return 503;}

export async function handlePlatformValidationProfilesApi({request,env=process.env,userClientFactory,adminClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;
 const profiles=PROFILES.exec(path),calibration=CALIBRATION.exec(path);
 if(!profiles&&!calibration){drain(request);return response(404,{error:'NOT_FOUND'});}
 const token=bearer(request);if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const uf=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));
 const af=adminClientFactory??(async(e)=>(await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
 let userClient,user;try{userClient=await uf(token,env);user=await authenticateReviewRequest(userClient,token);}catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 if(!(await isPlatformAdmin(user.id,env,adminClientFactory))){drain(request);return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED'});}
 try{
  const admin=await af(env),tenantId=(profiles??calibration)[1];
  if(profiles&&request.method==='GET')return response(200,{profiles:await getTenantValidationProfiles(admin,{tenantId})});
  if(profiles&&request.method==='PUT'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const body=await readJson(request);
   if(!body||typeof body.name!=='string'||!body.name.trim()||body.name.length>120||!Array.isArray(body.rules)||body.rules.length>500||typeof body.publish!=='boolean'||(body.profile_id!=null&&!validUuid(body.profile_id))||typeof body.reason!=='string'||body.reason.trim().length<10||body.reason.length>500)return response(400,{error:'INVALID_VALIDATION_PROFILE'});
   const {data,error}=await admin.rpc('platform_admin_save_validation_profile',{p_tenant_id:tenantId,p_actor_user_id:user.id,p_profile_id:body.profile_id??null,p_name:body.name.trim(),p_rules:body.rules,p_publish:body.publish,p_reason:body.reason.trim()});
   if(error)throw Object.assign(new Error(error.message??'PLATFORM_VALIDATION_PROFILE_SAVE_FAILED'),{code:error.message?.match(/^[A-Z0-9_]+/)?.[0]??'PLATFORM_VALIDATION_PROFILE_SAVE_FAILED'});
   return response(200,{profile:data});
  }
  if(calibration&&request.method==='GET'){
   const {data,error}=await admin.from('extraction_calibration_evaluations').select('id,document_type,field_name,calibration_version,sample_size,exact_matches,brier_score,held_out,dataset_digest,evaluated_at').eq('tenant_id',tenantId).order('evaluated_at',{ascending:false}).limit(50);
   if(error)throw new Error('CALIBRATION_EVALUATIONS_LOAD_FAILED');return response(200,{evaluations:data??[]});
  }
  if(calibration&&request.method==='POST'){
   if(request.headers['content-type']?.split(';')[0]?.trim().toLowerCase()!=='application/json'){drain(request);return response(415,{error:'JSON_CONTENT_TYPE_REQUIRED'});}
   const body=await readJson(request,2*1024*1024);
   if(!body||typeof body.document_type!=='string'||! /^[a-z][a-z0-9_]{1,79}$/.test(body.document_type)||typeof body.field_name!=='string'||! /^[a-z][a-z0-9_.]{0,127}$/.test(body.field_name)||typeof body.calibration_version!=='string'||! /^[A-Za-z0-9._-]{1,80}$/.test(body.calibration_version)||!Array.isArray(body.rows)||body.rows.length<1||body.rows.length>5000||typeof body.reason!=='string'||body.reason.trim().length<10||body.reason.length>500)return response(400,{error:'INVALID_CALIBRATION_EVALUATION'});
   if(body.rows.some(row=>!row||typeof row.correct!=='boolean'||typeof row.predicted!=='number'||!Number.isFinite(row.predicted)||row.predicted<0||row.predicted>1||typeof row.heldOut!=='boolean'))return response(400,{error:'INVALID_CALIBRATION_ROW'});
   if(!body.rows.every(row=>row.heldOut===body.rows[0].heldOut))return response(400,{error:'CALIBRATION_DATASET_SPLIT_MIXED'});
   const metrics=calibrationMetrics(body.rows),bins=buildConfidenceCalibrationBins(body.rows),digest=createHash('sha256').update(JSON.stringify(canonicalJson(body.rows))).digest('hex');
   if(body.dataset_digest!=null&&body.dataset_digest!==digest)return response(400,{error:'CALIBRATION_DATASET_DIGEST_MISMATCH'});
   const {data,error}=await admin.rpc('platform_admin_record_calibration_evaluation',{p_tenant_id:tenantId,p_actor_user_id:user.id,p_document_type:body.document_type,p_field_name:body.field_name,p_calibration_version:body.calibration_version,p_sample_size:metrics.sampleSize,p_exact_matches:Math.round(metrics.exactAccuracy*metrics.sampleSize),p_brier_score:metrics.brierScore,p_held_out:body.rows.every(row=>row.heldOut===true),p_calibration_bins:bins,p_dataset_digest:digest,p_reason:body.reason.trim()});
   if(error?.code==='23505')return response(409,{error:'CALIBRATION_DATASET_ALREADY_RECORDED'});
   if(error)throw Object.assign(new Error(error.message??'CALIBRATION_EVALUATION_PERSIST_FAILED'),{code:error.message?.match(/^[A-Z0-9_]+/)?.[0]??'CALIBRATION_EVALUATION_PERSIST_FAILED'});
   return response(201,{evaluation:data,metrics,calibrationBins:bins,computedDatasetDigest:digest});
  }
  drain(request);return response(404,{error:'NOT_FOUND'});
 }catch(error){drain(request);const code=error.code??error.message??'PLATFORM_VALIDATION_PROFILE_OPERATION_FAILED';return response(status(code),{error:code});}
}
