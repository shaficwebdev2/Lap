import { requireTenantPermission, invokeReviewRpc } from './review-workspace.mjs';

const DOCUMENT_TYPES = new Set(['bill_of_lading','commercial_invoice','packing_list','cargo_manifest','delivery_order','certificate_of_origin']);
const BILL_TYPES = new Set(['master','house']);
const STEPS = ['company_details','users_and_roles','document_intake','output_formats','sample_validation','customer_acceptance'];
function fail(code){const error=new Error(code);error.code=code;throw error;}
function throwDb(error,code){if(error)fail(code);}

export async function getCompanyConfiguration(userClient,adminClient,{tenantId,actorUserId}){
  await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'company.settings.manage'});
  const [profileResult,stepsResult]=await Promise.all([
    adminClient.from('tenant_operational_profiles').select('tenant_id,legal_name,country_code,timezone,preferred_language,base_currency,weight_unit,volume_unit,supported_document_types,supported_bill_types,updated_at').eq('tenant_id',tenantId).maybeSingle(),
    adminClient.from('tenant_onboarding_steps').select('step_code,status,evidence_summary,completed_at,updated_at').eq('tenant_id',tenantId).order('created_at',{ascending:true}).limit(20),
  ]);
  throwDb(profileResult.error,'COMPANY_PROFILE_LOAD_FAILED');throwDb(stepsResult.error,'COMPANY_ONBOARDING_LOAD_FAILED');
  const steps=stepsResult.data??[];
  return {profile:profileResult.data??null,steps,step_order:STEPS,onboarding_complete:steps.length===STEPS.length&&steps.every(x=>x.status==='completed')};
}

export async function saveCompanyConfiguration(userClient,adminClient,{tenantId,actorUserId,profile}){
  await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'company.settings.manage'});
  if(!profile||typeof profile!=='object'||Array.isArray(profile))fail('INVALID_COMPANY_OPERATIONAL_PROFILE');
  const legalName=String(profile.legal_name??'').trim();
  const countryCode=String(profile.country_code??'').trim().toUpperCase();
  const timezone=String(profile.timezone??'').trim();
  const language=profile.preferred_language??'en';
  const currency=String(profile.base_currency??'').trim().toUpperCase();
  const weightUnit=profile.weight_unit,volumeUnit=profile.volume_unit;
  const documents=profile.supported_document_types,bills=profile.supported_bill_types;
  if(!legalName||legalName.length>200||!/^[A-Z]{2}$/.test(countryCode)||!timezone||timezone.length>80||language!=='en'||!/^[A-Z]{3}$/.test(currency)||!['kg','tonne','lb'].includes(weightUnit)||!['cbm','m3','ft3'].includes(volumeUnit)||!Array.isArray(documents)||documents.length<1||documents.length>6||new Set(documents).size!==documents.length||documents.some(x=>!DOCUMENT_TYPES.has(x))||!Array.isArray(bills)||bills.length<1||bills.length>2||new Set(bills).size!==bills.length||bills.some(x=>!BILL_TYPES.has(x)))fail('INVALID_COMPANY_OPERATIONAL_PROFILE');
  return invokeReviewRpc(adminClient,'review_save_tenant_operational_profile',{p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_legal_name:legalName,p_country_code:countryCode,p_timezone:timezone,p_preferred_language:language,p_base_currency:currency,p_weight_unit:weightUnit,p_volume_unit:volumeUnit,p_supported_document_types:documents,p_supported_bill_types:bills});
}

export async function updateCompanyOnboardingStep(userClient,adminClient,{tenantId,actorUserId,stepCode,status,evidenceSummary}){
  await requireTenantPermission(userClient,{tenantId,userId:actorUserId,permission:'company.settings.manage'});
  if(!STEPS.includes(stepCode)||!['pending','in_progress','completed','blocked'].includes(status))fail('INVALID_ONBOARDING_STEP');
  const evidence=String(evidenceSummary??'').trim();if(['completed','blocked'].includes(status)&&(evidence.length<10||evidence.length>500))fail('ONBOARDING_EVIDENCE_REQUIRED');
  if(status!=='completed'&&evidence.length>500)fail('INVALID_ONBOARDING_EVIDENCE');
  return invokeReviewRpc(adminClient,'review_set_tenant_onboarding_step',{p_tenant_id:tenantId,p_actor_user_id:actorUserId,p_step_code:stepCode,p_status:status,p_evidence_summary:['completed','blocked'].includes(status)?evidence:null});
}
