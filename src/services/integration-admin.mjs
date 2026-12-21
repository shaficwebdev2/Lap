import { randomUUID } from 'node:crypto';
import { requireTenantPermission } from './review-workspace.mjs';
import { saveIntegrationCredentials } from '../infra/integration-credentials.mjs';
const PROVIDERS={gmail:{channel:'email',required:['accessToken','refreshToken','expiresAt','scope','accountEmail']},microsoft_graph:{channel:'email',required:['accessToken','refreshToken','expiresAt','scope','tenantId','accountEmail']},meta_whatsapp:{channel:'whatsapp',required:['accessToken','phoneNumberId','wabaId']}};
function fail(code){const e=new Error(code);e.code=code;throw e;}
function validateCredentials(provider,credentials){const config=PROVIDERS[provider];if(!config)fail('UNSUPPORTED_INTEGRATION_PROVIDER');if(!credentials||typeof credentials!=='object'||Array.isArray(credentials))fail('INVALID_INTEGRATION_CREDENTIALS');for(const key of config.required){if(typeof credentials[key]!=='string'||!credentials[key].trim())fail(`INTEGRATION_CREDENTIAL_REQUIRED:${key}`);if(credentials[key].length>8192)fail('INTEGRATION_CREDENTIAL_TOO_LARGE');}if(provider!=='meta_whatsapp'&&!Number.isFinite(Date.parse(credentials.expiresAt)))fail('INVALID_INTEGRATION_TOKEN_EXPIRY');if(provider==='microsoft_graph'&&!/^[A-Za-z0-9.-]{1,128}$/.test(credentials.tenantId))fail('INVALID_MICROSOFT_TENANT_ID');if(provider==='meta_whatsapp'&&(!/^\d{5,30}$/.test(credentials.phoneNumberId)||!/^\d{5,30}$/.test(credentials.wabaId)))fail('INVALID_META_ACCOUNT_REFERENCE');if(provider!=='meta_whatsapp'&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(credentials.accountEmail))fail('INVALID_INTEGRATION_ACCOUNT_EMAIL');return config;}
export async function listTenantIntegrations(userClient,adminClient,{tenantId,userId,platformAdminAuthorized=false}){
 if(!platformAdminAuthorized) await requireTenantPermission(userClient,{tenantId,userId,permission:'integrations.manage'});
 const {data,error}=await adminClient.from('integrations').select('id,channel,provider,external_account_ref,status,config_version,created_at').eq('tenant_id',tenantId).order('created_at',{ascending:false}).limit(100);
 if(error)fail('INTEGRATION_LIST_FAILED');
 const integrations=data??[];
 // Show bounded, tenant-scoped intake evidence without pretending to perform a live
 // provider health check. This telemetry is supplemental: if the receipts table is
 // not deployed yet, integration management remains usable and reports unavailable.
 const {data:receipts,error:receiptError}=await adminClient.from('intake_receipts')
  .select('provider,receipt_state,last_error_code,received_at').eq('tenant_id',tenantId)
  .order('received_at',{ascending:false}).limit(500);
 const activityAvailable=!receiptError;
 const rows=receipts??[];
 return integrations.map(integration=>{
  const recent=activityAvailable?rows.filter(row=>row.provider===integration.provider):[];
  const failures=recent.filter(row=>['retryable_failure','dead_letter','quarantined'].includes(row.receipt_state));
  const lastFailure=failures.find(row=>row.last_error_code)??null;
  return {...integration,intake_activity:{available:activityAvailable,sample_size:recent.length,
   last_receipt_at:recent[0]?.received_at??null,last_receipt_state:recent[0]?.receipt_state??null,
   recent_failure_count:failures.length,last_failure_code:lastFailure?.last_error_code??null}};
 });
}
export async function createTenantIntegration(userClient,adminClient,{tenantId,userId,provider,credentials,env=process.env,platformAdminAuthorized=false}){
 if(!platformAdminAuthorized) await requireTenantPermission(userClient,{tenantId,userId,permission:'integrations.manage'});const config=validateCredentials(provider,credentials);const id=randomUUID();const external=provider==='meta_whatsapp'?credentials.phoneNumberId:credentials.accountEmail;
 const {error:insertError}=await adminClient.from('integrations').insert({id,tenant_id:tenantId,channel:config.channel,provider,external_account_ref:external,status:'pending',secret_ref:`supabase-encrypted:${id}`,config_version:1});if(insertError)fail('INTEGRATION_CREATE_FAILED');
 try{await saveIntegrationCredentials(adminClient,{tenantId,integrationId:id,credentials,env});const {error:updateError}=await adminClient.from('integrations').update({status:'active'}).eq('tenant_id',tenantId).eq('id',id);if(updateError)fail('INTEGRATION_ACTIVATION_FAILED');return {id,tenant_id:tenantId,channel:config.channel,provider,external_account_ref:external,status:'active',created_at:new Date().toISOString()};}
 catch(error){await adminClient.from('integration_credentials').delete().eq('tenant_id',tenantId).eq('integration_id',id).catch(()=>{});await adminClient.from('integrations').update({status:'error',secret_ref:null}).eq('tenant_id',tenantId).eq('id',id).catch(()=>{});throw error;}
}
export async function disableTenantIntegration(userClient,adminClient,{tenantId,userId,integrationId,platformAdminAuthorized=false}){if(!platformAdminAuthorized) await requireTenantPermission(userClient,{tenantId,userId,permission:'integrations.manage'});const {data,error}=await adminClient.from('integrations').select('id,provider,status').eq('tenant_id',tenantId).eq('id',integrationId).maybeSingle();if(error||!data)fail('INTEGRATION_NOT_FOUND');const {error:routeError}=await adminClient.from('tenant_notification_routes').update({enabled:false,updated_at:new Date().toISOString()}).eq('tenant_id',tenantId).eq('integration_id',integrationId).eq('enabled',true);if(routeError)fail('NOTIFICATION_ROUTE_DISABLE_FAILED');const {error:credentialError}=await adminClient.from('integration_credentials').delete().eq('tenant_id',tenantId).eq('integration_id',integrationId);if(credentialError)fail('INTEGRATION_CREDENTIAL_DISABLE_FAILED');const {error:updateError}=await adminClient.from('integrations').update({status:'disabled',secret_ref:null}).eq('tenant_id',tenantId).eq('id',integrationId);if(updateError)fail('INTEGRATION_DISABLE_FAILED');return {id:integrationId,status:'disabled'};}
