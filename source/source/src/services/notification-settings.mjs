import { requireTenantPermission } from './review-workspace.mjs';
import { resolveIntegrationCredentials } from '../infra/integration-credentials.mjs';

function fail(code) { const error = new Error(code); error.code = code; throw error; }
export async function getTenantNotificationRoute(userClient, adminClient, { tenantId, userId, platformAdminAuthorized = false }) {
  if (!platformAdminAuthorized) await requireTenantPermission(userClient, { tenantId, userId, permission: 'integrations.manage' });
  const { data, error } = await adminClient.from('tenant_notification_routes')
    .select('tenant_id,integration_id,channel,provider,recipient,template_name,template_language,enabled,updated_at')
    .eq('tenant_id', tenantId).maybeSingle();
  if (error) fail('NOTIFICATION_ROUTE_READ_FAILED');
  return data ?? null;
}
export async function saveTenantNotificationRoute(userClient, adminClient, { tenantId, userId, route, env = process.env, platformAdminAuthorized = false }) {
  if (!platformAdminAuthorized) await requireTenantPermission(userClient, { tenantId, userId, permission: 'integrations.manage' });
  if (!route || typeof route !== 'object' || Array.isArray(route)) fail('INVALID_NOTIFICATION_ROUTE');
  if (typeof route.integration_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(route.integration_id)) fail('INVALID_NOTIFICATION_ROUTE');
  const { data: integration, error: integrationError } = await adminClient.from('integrations').select('id,provider,channel,status,secret_ref')
    .eq('tenant_id',tenantId).eq('id',route.integration_id).maybeSingle();
  if (integrationError || !integration?.id || integration.provider !== route.provider || integration.channel !== route.channel || (route.enabled === true && integration.status !== 'active')) fail('ACTIVE_NOTIFICATION_PROVIDER_INTEGRATION_REQUIRED');
  if (route.enabled === true && route.channel === 'email' && ['gmail','microsoft_graph'].includes(route.provider)) {
    if (!integration.secret_ref) fail('ACTIVE_NOTIFICATION_PROVIDER_INTEGRATION_REQUIRED');
    const credentials = await resolveIntegrationCredentials(adminClient,integration.secret_ref,route.provider,tenantId,env);
    const scopes = String(credentials.scope ?? '').split(/\s+/);
    const allowed = route.provider === 'gmail'
      ? scopes.some(x=>x==='https://www.googleapis.com/auth/gmail.send'||x==='https://mail.google.com/')
      : scopes.some(x=>x==='Mail.Send'||x==='https://graph.microsoft.com/Mail.Send');
    if (!allowed) fail(route.provider==='gmail'?'GMAIL_SEND_SCOPE_REQUIRED':'GRAPH_SEND_SCOPE_REQUIRED');
  }
  if (route.enabled === true && route.channel === 'whatsapp' && route.provider === 'meta_whatsapp') {
    if (!integration.secret_ref) fail('ACTIVE_NOTIFICATION_PROVIDER_INTEGRATION_REQUIRED');
    const credentials = await resolveIntegrationCredentials(adminClient,integration.secret_ref,route.provider,tenantId,env);
    if (typeof credentials.accessToken !== 'string' || !credentials.accessToken || !/^\d{5,30}$/.test(String(credentials.phoneNumberId ?? ''))) fail('META_WHATSAPP_SEND_CREDENTIALS_INCOMPLETE');
  }
  const { data, error } = await adminClient.rpc('review_save_notification_route', {
    p_tenant_id: tenantId, p_actor_user_id: userId, p_integration_id: route.integration_id, p_channel: route.channel,
    p_provider: route.provider, p_recipient: route.recipient,
    p_template_name: route.template_name ?? null, p_template_language: route.template_language ?? null,
    p_enabled: route.enabled === true,
  });
  if (error || !data) fail(error?.message?.match(/^[A-Z0-9_]+/)?.[0] ?? 'NOTIFICATION_ROUTE_SAVE_FAILED');
  return data;
}

export async function getTenantNotificationReminderPolicy(userClient,adminClient,{tenantId,userId,platformAdminAuthorized=false}){
 if(!platformAdminAuthorized) await requireTenantPermission(userClient,{tenantId,userId,permission:'integrations.manage'});
 const {data,error}=await adminClient.from('notification_reminder_policies').select('enabled,interval_hours,max_reminders,updated_at').eq('tenant_id',tenantId).eq('event_type','shipment.missing_information_requested').maybeSingle();
 if(error)fail('NOTIFICATION_REMINDER_POLICY_READ_FAILED');return data??{enabled:false,interval_hours:24,max_reminders:3,updated_at:null};
}
export async function saveTenantNotificationReminderPolicy(userClient,adminClient,{tenantId,userId,policy,platformAdminAuthorized=false}){
 if(!platformAdminAuthorized) await requireTenantPermission(userClient,{tenantId,userId,permission:'integrations.manage'});
 if(!policy||typeof policy.enabled!=='boolean'||!Number.isInteger(policy.interval_hours)||policy.interval_hours<1||policy.interval_hours>720||!Number.isInteger(policy.max_reminders)||policy.max_reminders<0||policy.max_reminders>20)fail('INVALID_NOTIFICATION_REMINDER_POLICY');
 const {data,error}=await adminClient.rpc('review_save_notification_reminder_policy',{p_tenant_id:tenantId,p_actor_user_id:userId,p_enabled:policy.enabled,p_interval_hours:policy.interval_hours,p_max_reminders:policy.max_reminders});
 if(error||!data)fail(error?.message?.match(/^[A-Z0-9_]+/)?.[0]??'NOTIFICATION_REMINDER_POLICY_SAVE_FAILED');return data;
}
