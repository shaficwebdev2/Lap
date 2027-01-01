import { authenticateReviewRequest, requireTenantPermission } from '../services/review-workspace.mjs';
import { searchCompanyAudit, exportCompanyAudit } from '../services/audit-workspace.mjs';
import {
  createTenantMember,
  createTenantWithOwner,
  deactivateTenantMember,
  listTenantMembers,
  reactivateTenantMember,
  resetTenantMemberPassword,
} from '../services/tenant-onboarding.mjs';
import { listTenantMemberAccountActions, reconcileTenantMemberAccountActions } from '../services/member-account-recovery.mjs';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const TENANT_MEMBERS = new RegExp(`^/api/v1/tenants/(${UUID})/members$`);
const TENANT_MEMBER_ACTIONS = new RegExp(`^/api/v1/tenants/(${UUID})/members/account-actions$`);
const TENANT_MEMBER_ACTIONS_RECONCILE = new RegExp(`^/api/v1/tenants/(${UUID})/members/account-actions/reconcile$`);
const TENANT_AUDIT = new RegExp(`^/api/v1/tenants/(${UUID})/audit$`);
const TENANT_AUDIT_EXPORT = new RegExp(`^/api/v1/tenants/(${UUID})/audit/export$`);
const TENANT_MEMBER_ACTION = new RegExp(`^/api/v1/tenants/(${UUID})/members/(${UUID})/(deactivate|reactivate|password-reset)$`);
const PLATFORM_TENANT_STATUS = new RegExp(`^/api/v1/platform/tenants/(${UUID})/status$`);
const PLATFORM_TENANT_READINESS = new RegExp(`^/api/v1/platform/tenants/(${UUID})/readiness$`);
const PLATFORM_TENANT_ACCEPTANCE = new RegExp(`^/api/v1/platform/tenants/(${UUID})/customer-acceptance$`);
const PLATFORM_TENANT_GO_LIVE = new RegExp(`^/api/v1/platform/tenants/(${UUID})/go-live$`);
const PLATFORM_TENANT_PROFILE = new RegExp(`^/api/v1/platform/tenants/(${UUID})/company-configuration$`);
const PLATFORM_TENANT_STEP = new RegExp(`^/api/v1/platform/tenants/(${UUID})/onboarding/([a-z_]+)$`);

function response(statusCode, body) { return { statusCode, body }; }
function drain(request) { request.resume?.(); }
function bearer(request) { return /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? null; }
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
async function requirePlatformAdmin(userId, env, adminFactory) {
  const configured = Boolean(String(env.PLATFORM_ADMIN_USER_IDS ?? '').trim() || (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY));
  const allowed = await isPlatformAdmin(userId, env, adminFactory);
  if (!configured) return response(503, { error: 'PLATFORM_ADMIN_NOT_CONFIGURED' });
  if (!allowed) return response(403, { error: 'PLATFORM_ADMIN_ACCESS_REQUIRED' });
  return null;
}

function status(code) {
  if (['AUTHENTICATION_REQUIRED', 'AUTHENTICATION_FAILED'].includes(code)) return 401;
  if (code.includes('PERMISSION') || code === 'TENANT_ACCESS_DENIED' || code === 'TENANT_SUSPENDED' || code === 'PLATFORM_ADMIN_ACCESS_REQUIRED') return 403;
  if (code.includes('NOT_FOUND')) return 404;
  if (['TENANT_STATUS_UNCHANGED', 'CLOSED_TENANT_CANNOT_BE_REACTIVATED', 'ONBOARDING_PREVIOUS_STEP_INCOMPLETE',
    'ONBOARDING_COMPANY_PROFILE_REQUIRED', 'ONBOARDING_ACTIVE_COMPANY_ADMIN_REQUIRED', 'ONBOARDING_DOCUMENT_INTAKE_SOURCE_REQUIRED',
    'ONBOARDING_PUBLISHED_OUTPUT_PROFILE_REQUIRED', 'ONBOARDING_SAMPLE_OUTPUT_REQUIRED', 'LAST_ACTIVE_COMPANY_ADMIN_REQUIRED',
    'MEMBER_NOT_ACTIVE', 'MEMBER_NOT_DEACTIVATED', 'MEMBER_ACCOUNT_ACTION_ALREADY_FINISHED', 'USER_ALREADY_LINKED_TO_COMPANY',
    'AUTH_EMAIL_ALREADY_IN_USE', 'TENANT_SLUG_ALREADY_EXISTS', 'OWNER_ALREADY_LINKED_TO_COMPANY','AUDIT_EXPORT_LIMIT_EXCEEDED','TENANT_NOT_PENDING_ACTIVATION','TENANT_ACTIVATION_READINESS_INCOMPLETE',
    'TENANT_INTAKE_INTEGRATION_NOT_READY','TENANT_ACTIVATION_MUST_USE_READINESS_GATE','TENANT_GO_LIVE_READINESS_INCOMPLETE',
    'TENANT_ALREADY_LIVE','PASSWORD_CHANGE_NOT_REQUIRED'].includes(code)) return 409;
  if (code === 'PASSWORD_CHANGE_REQUIRED') return 403;
  if (code.startsWith('INVALID_') || code === 'PLATFORM_CHANGE_REASON_REQUIRED' || code === 'MEMBER_ACCOUNT_ACTION_REASON_REQUIRED' ||
    code === 'PLATFORM_ADMIN_NOT_CONFIGURED' || code === 'REQUEST_BODY_TOO_LARGE' || code === 'INVALID_JSON_BODY') {
    if (code === 'REQUEST_BODY_TOO_LARGE') return 413;
    if (code === 'PLATFORM_ADMIN_NOT_CONFIGURED') return 503;
    return 400;
  }
  return 503;
}
async function bodyJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16384) throw new Error('REQUEST_BODY_TOO_LARGE');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('INVALID_JSON_BODY'); }
}
function requireJson(request) {
  if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    drain(request);
    return response(415, { error: 'JSON_CONTENT_TYPE_REQUIRED' });
  }
  return null;
}


export async function handleTenantAdminApi({ request, env = process.env, userClientFactory, adminClientFactory }) {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  const token = bearer(request);
  if (!token) { drain(request); return response(401, { error: 'AUTHENTICATION_REQUIRED' }); }
  const userFactory = userClientFactory ?? (async (value, config) => (await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value, config));
  const adminFactory = adminClientFactory ?? (async config => (await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));
  let userClient;
  let user;
  try {
    userClient = await userFactory(token, env);
    user = await authenticateReviewRequest(userClient, token);
  } catch {
    drain(request);
    return response(401, { error: 'AUTHENTICATION_FAILED' });
  }

  try {
    if (request.method === 'POST' && path === '/api/v1/me/password-change') {
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      if (typeof body.new_password !== 'string' || body.new_password.length < 12 || body.new_password.length > 128 || !body.new_password.trim()) {
        return response(400, { error: 'INVALID_INITIAL_PASSWORD' });
      }
      const admin = await adminFactory(env);
      const { data: memberships, error: membershipError } = await admin.from('tenant_memberships')
        .select('id,must_change_password').eq('user_id', user.id).limit(20);
      if (membershipError) throw Object.assign(new Error('INITIAL_PASSWORD_CHANGE_LOOKUP_FAILED'), { code: 'INITIAL_PASSWORD_CHANGE_LOOKUP_FAILED' });
      if (!(memberships ?? []).some(row => row.must_change_password === true)) return response(409, { error: 'PASSWORD_CHANGE_NOT_REQUIRED' });
      const { error: authError } = await admin.auth.admin.updateUserById(user.id, { password: body.new_password });
      if (authError) throw Object.assign(new Error('INITIAL_PASSWORD_UPDATE_FAILED'), { code: 'INITIAL_PASSWORD_UPDATE_FAILED' });
      const { data, error } = await admin.rpc('platform_complete_initial_password_change', { p_user_id: user.id });
      if (error) throw Object.assign(new Error('INITIAL_PASSWORD_CHANGE_FINALIZATION_FAILED'), { code: 'INITIAL_PASSWORD_CHANGE_FINALIZATION_FAILED' });
      return response(200, { password_changed: true, memberships_updated: data?.memberships_updated ?? 0 });
    }

    if (request.method === 'GET' && path === '/api/v1/platform/me') {
      const allowed = await isPlatformAdmin(user.id, env, adminFactory);
      return response(200, { user_id: user.id, is_platform_admin: allowed, platform_admin_configured: Boolean(String(env.PLATFORM_ADMIN_USER_IDS ?? '').trim() || (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)) });
    }

    if (request.method === 'GET' && path === '/api/v1/platform/onboarding') {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const admin = await adminFactory(env);
      const { data, error } = await admin.rpc('platform_list_tenant_readiness');
      if (error) throw Object.assign(new Error('PLATFORM_ONBOARDING_READINESS_LIST_FAILED'), { code: 'PLATFORM_ONBOARDING_READINESS_LIST_FAILED' });
      return response(200, { tenants: data ?? [] });
    }

    const readinessMatch = PLATFORM_TENANT_READINESS.exec(path);
    if (request.method === 'GET' && readinessMatch) {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const admin = await adminFactory(env);
      const { data, error } = await admin.rpc('platform_get_tenant_readiness', { p_tenant_id: readinessMatch[1] });
      if (error) throw Object.assign(new Error(error.message === 'TENANT_NOT_FOUND' ? 'TENANT_NOT_FOUND' : 'PLATFORM_TENANT_READINESS_LOOKUP_FAILED'), { code: error.message === 'TENANT_NOT_FOUND' ? 'TENANT_NOT_FOUND' : 'PLATFORM_TENANT_READINESS_LOOKUP_FAILED' });
      return response(200, { readiness: data });
    }

    const acceptanceMatch = PLATFORM_TENANT_ACCEPTANCE.exec(path);
    if (request.method === 'POST' && acceptanceMatch) {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      const admin = await adminFactory(env);
      const { data, error } = await admin.rpc('platform_record_tenant_customer_acceptance', {
        p_tenant_id: acceptanceMatch[1], p_actor_user_id: user.id,
        p_customer_name: body.customer_name, p_customer_role: body.customer_role,
        p_acceptance_method: body.acceptance_method, p_evidence_reference: body.evidence_reference,
      });
      if (error) throw Object.assign(new Error(error.message === 'INVALID_CUSTOMER_ACCEPTANCE_EVIDENCE' ? error.message : 'PLATFORM_CUSTOMER_ACCEPTANCE_RECORD_FAILED'), { code: error.message === 'INVALID_CUSTOMER_ACCEPTANCE_EVIDENCE' ? error.message : 'PLATFORM_CUSTOMER_ACCEPTANCE_RECORD_FAILED' });
      return response(201, { acceptance: data });
    }

    const goLiveMatch = PLATFORM_TENANT_GO_LIVE.exec(path);
    if (request.method === 'POST' && goLiveMatch) {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      if (typeof body.reason !== 'string' || body.reason.trim().length < 10 || body.reason.trim().length > 500) return response(400, { error: 'PLATFORM_STATUS_REASON_REQUIRED' });
      const admin = await adminFactory(env);
      const { data, error } = await admin.rpc('platform_mark_tenant_live', {
        p_tenant_id: goLiveMatch[1], p_actor_user_id: user.id, p_reason: body.reason.trim(),
      });
      if (error) throw Object.assign(new Error(error.message === 'TENANT_GO_LIVE_READINESS_INCOMPLETE' ? error.message : 'PLATFORM_TENANT_GO_LIVE_FAILED'), { code: error.message === 'TENANT_GO_LIVE_READINESS_INCOMPLETE' ? error.message : 'PLATFORM_TENANT_GO_LIVE_FAILED' });
      return response(200, { tenant: data });
    }

    if (request.method === 'GET' && path === '/api/v1/platform/tenants') {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const admin = await adminFactory(env);
      const [tenantResult, profileResult, stepResult, membershipResult] = await Promise.all([
        admin.from('tenants').select('id,name,slug,status,preferred_intake_method,created_at,updated_at').order('created_at', { ascending: false }).limit(500),
        admin.from('tenant_operational_profiles').select('tenant_id,legal_name,country_code,base_currency,timezone,preferred_language,weight_unit,volume_unit,supported_document_types,supported_bill_types,updated_at').limit(500),
        admin.from('tenant_onboarding_steps').select('tenant_id,step_code,status,evidence_summary,updated_at').limit(3000),
        admin.from('tenant_memberships').select('tenant_id,status').limit(5000),
      ]);
      for (const [result, code] of [[tenantResult, 'PLATFORM_TENANT_LIST_FAILED'], [profileResult, 'PLATFORM_COMPANY_PROFILE_LIST_FAILED'],
        [stepResult, 'PLATFORM_ONBOARDING_LIST_FAILED'], [membershipResult, 'PLATFORM_MEMBERSHIP_SUMMARY_FAILED']]) {
        if (result.error) throw Object.assign(new Error(code), { code });
      }
      const profiles = new Map((profileResult.data ?? []).map(row => [row.tenant_id, row]));
      const steps = new Map();
      for (const row of stepResult.data ?? []) { const list = steps.get(row.tenant_id) ?? []; list.push(row); steps.set(row.tenant_id, list); }
      const counts = new Map();
      for (const row of membershipResult.data ?? []) {
        const count = counts.get(row.tenant_id) ?? { active: 0, suspended: 0, revoked: 0 };
        if (Object.hasOwn(count, row.status)) count[row.status]++;
        counts.set(row.tenant_id, count);
      }
      const tenants = (tenantResult.data ?? []).map(tenant => ({
        id: tenant.id, name: tenant.name, slug: tenant.slug, status: tenant.status,
        preferred_intake_method: tenant.preferred_intake_method ?? 'manual',
        created_at: tenant.created_at, updated_at: tenant.updated_at,
        profile: profiles.get(tenant.id) ?? null, onboarding: steps.get(tenant.id) ?? [],
        memberships: counts.get(tenant.id) ?? { active: 0, suspended: 0, revoked: 0 },
      }));
      return response(200, { tenants });
    }

    if (request.method === 'POST' && path === '/api/v1/platform/tenants') {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      const admin = await adminFactory(env);
      const created = await createTenantWithOwner(admin, {
        actorUserId: user.id, name: body.name, slug: body.slug,
        email: body.owner_email, reason: body.reason ?? 'Company created through platform onboarding wizard.',
        profile: body.profile ?? { legal_name: body.name, country_code: body.country_code ?? 'UG', base_currency: body.base_currency ?? 'UGX', timezone: body.timezone ?? 'Africa/Kampala' },
        intakeMethod: body.intake_method ?? 'manual',
      });
      // Keep the HTTP contract consistent with GET /platform/tenants, whose
      // company records identify tenants with `id`. The database RPC returns
      // `tenant_id`; expose both during the transition for older clients.
      const tenant = { ...created, id: created.tenant_id ?? created.id ?? null };
      const temporaryPassword = tenant.temporary_password;
      delete tenant.temporary_password;
      return response(201, { tenant, temporary_password: temporaryPassword, initial_password_change_required: true, setup_warnings: tenant.setup_warnings ?? [] });
    }

    const platformProfileMatch = PLATFORM_TENANT_PROFILE.exec(path);
    if (request.method === 'PUT' && platformProfileMatch) {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      const profile = body.profile ?? {};
      if (typeof body.reason !== 'string' || body.reason.trim().length < 10 || body.reason.trim().length > 500) return response(400, { error: 'PLATFORM_CHANGE_REASON_REQUIRED' });
      const admin = await adminFactory(env);
      const { data, error } = await admin.rpc('platform_save_tenant_operational_profile', {
        p_tenant_id: platformProfileMatch[1], p_actor_user_id: user.id,
        p_legal_name: profile.legal_name, p_country_code: profile.country_code, p_timezone: profile.timezone,
        p_preferred_language: profile.preferred_language ?? 'en', p_base_currency: profile.base_currency,
        p_weight_unit: profile.weight_unit ?? 'kg', p_volume_unit: profile.volume_unit ?? 'cbm',
        p_supported_document_types: profile.supported_document_types, p_supported_bill_types: profile.supported_bill_types,
        p_reason: body.reason.trim(),
      });
      if (error) throw Object.assign(new Error('PLATFORM_COMPANY_PROFILE_SAVE_FAILED'), { code: 'PLATFORM_COMPANY_PROFILE_SAVE_FAILED' });
      return response(200, { profile: data });
    }

    const platformStepMatch = PLATFORM_TENANT_STEP.exec(path);
    if (request.method === 'PATCH' && platformStepMatch) {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      if (typeof body.reason !== 'string' || body.reason.trim().length < 10 || body.reason.trim().length > 500) return response(400, { error: 'PLATFORM_CHANGE_REASON_REQUIRED' });
      const admin = await adminFactory(env);
      const { data, error } = await admin.rpc('platform_set_tenant_onboarding_step', {
        p_tenant_id: platformStepMatch[1], p_actor_user_id: user.id, p_step_code: platformStepMatch[2],
        p_status: body.status, p_evidence_summary: body.evidence_summary ?? null, p_reason: body.reason.trim(),
      });
      if (error) throw Object.assign(new Error('PLATFORM_ONBOARDING_UPDATE_FAILED'), { code: 'PLATFORM_ONBOARDING_UPDATE_FAILED' });
      return response(200, { step: data });
    }

    const platformStatusMatch = PLATFORM_TENANT_STATUS.exec(path);
    if (request.method === 'PATCH' && platformStatusMatch) {
      const denied = await requirePlatformAdmin(user.id, env, adminFactory);
      if (denied) return denied;
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      if (!['active', 'suspended'].includes(body.status)) return response(400, { error: 'INVALID_PLATFORM_TENANT_STATUS' });
      if (typeof body.reason !== 'string' || body.reason.trim().length < 10 || body.reason.trim().length > 500) return response(400, { error: 'PLATFORM_STATUS_REASON_REQUIRED' });
      const admin = await adminFactory(env);
      let rpcName = 'platform_set_tenant_status';
      let rpcArgs = { p_tenant_id: platformStatusMatch[1], p_actor_user_id: user.id, p_new_status: body.status, p_reason: body.reason.trim() };
      if (body.status === 'active') {
        const { data: tenant, error: tenantError } = await admin.from('tenants').select('status').eq('id', platformStatusMatch[1]).maybeSingle();
        if (tenantError) throw Object.assign(new Error('PLATFORM_TENANT_STATUS_LOOKUP_FAILED'), { code: 'PLATFORM_TENANT_STATUS_LOOKUP_FAILED' });
        if (!tenant) return response(404, { error: 'TENANT_NOT_FOUND' });
        if (tenant.status === 'pending') {
          if (!['manual', 'email', 'whatsapp'].includes(body.intake_method)) return response(400, { error: 'INVALID_TENANT_INTAKE_METHOD' });
          rpcName = 'platform_activate_tenant';
          rpcArgs = { p_tenant_id: platformStatusMatch[1], p_actor_user_id: user.id, p_intake_method: body.intake_method, p_reason: body.reason.trim() };
        }
      }
      const { data, error } = await admin.rpc(rpcName, rpcArgs);
      if (error) throw Object.assign(new Error('PLATFORM_TENANT_STATUS_FAILED'), { code: 'PLATFORM_TENANT_STATUS_FAILED' });
      return response(200, { tenant: data });
    }

    const auditExportMatch = TENANT_AUDIT_EXPORT.exec(path);
    if (auditExportMatch && request.method === 'POST') {
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      await requireTenantPermission(userClient, { tenantId: auditExportMatch[1], userId: user.id, permission: 'audit.read' });
      const admin = await adminFactory(env);
      const result = await exportCompanyAudit(userClient, admin, {
        tenantId: auditExportMatch[1], actorUserId: user.id, filters: body.filters ?? {},
        format: body.format ?? 'csv', tenantName: body.tenant_name ?? 'Company audit history',
      });
      return response(200, { export: result });
    }
    const auditMatch = TENANT_AUDIT.exec(path);
    if (auditMatch && request.method === 'GET') {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const page = Number(url.searchParams.get('page') ?? 1);
      const pageSize = Number(url.searchParams.get('page_size') ?? 50);
      const filters = Object.fromEntries(['from','to','actor_user_id','action','object_type'].map(key => [key, url.searchParams.get(key)]).filter(([,value]) => value !== null));
      await requireTenantPermission(userClient, { tenantId: auditMatch[1], userId: user.id, permission: 'audit.read' });
      const admin = await adminFactory(env);
      return response(200, await searchCompanyAudit(userClient, admin, { tenantId: auditMatch[1], actorUserId: user.id, filters, page, pageSize }));
    }

    const memberActionsMatch = TENANT_MEMBER_ACTIONS.exec(path);
    if (memberActionsMatch && request.method === 'GET') {
      await requireTenantPermission(userClient, { tenantId: memberActionsMatch[1], userId: user.id, permission: 'users.manage' });
      const admin = await adminFactory(env);
      const actions = await listTenantMemberAccountActions(userClient, admin, { tenantId: memberActionsMatch[1], actorUserId: user.id });
      return response(200, { actions });
    }
    const reconcileActionsMatch = TENANT_MEMBER_ACTIONS_RECONCILE.exec(path);
    if (reconcileActionsMatch && request.method === 'POST') {
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      await requireTenantPermission(userClient, { tenantId: reconcileActionsMatch[1], userId: user.id, permission: 'users.manage' });
      const admin = await adminFactory(env);
      const result = await reconcileTenantMemberAccountActions(userClient, admin, {
        tenantId: reconcileActionsMatch[1], actorUserId: user.id, limit: body.limit,
      });
      return response(200, { result });
    }

    const membersMatch = TENANT_MEMBERS.exec(path);
    if (membersMatch && request.method === 'GET') {
      const admin = await adminFactory(env);
      return response(200, { members: await listTenantMembers(userClient, admin, { tenantId: membersMatch[1], actorUserId: user.id }) });
    }
    if (membersMatch && request.method === 'POST') {
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      const admin = await adminFactory(env);
      const member = await createTenantMember(userClient, admin, {
        tenantId: membersMatch[1], actorUserId: user.id, email: body.email,
        password: body.password, makeCompanyAdmin: body.make_company_admin ?? false, makeSupervisor: body.make_supervisor ?? false,
      });
      return response(201, { member });
    }

    const accountActionMatch = TENANT_MEMBER_ACTION.exec(path);
    if (accountActionMatch && request.method === 'POST') {
      const contentTypeError = requireJson(request);
      if (contentTypeError) return contentTypeError;
      const body = await bodyJson(request);
      const admin = await adminFactory(env);
      const [tenantId, membershipId, action] = accountActionMatch.slice(1);
      if (action === 'deactivate') {
        const result = await deactivateTenantMember(userClient, admin, { tenantId, membershipId, actorUserId: user.id, reason: body.reason });
        return response(200, { result });
      }
      if (action === 'reactivate') {
        const result = await reactivateTenantMember(userClient, admin, { tenantId, membershipId, actorUserId: user.id, reason: body.reason });
        return response(200, { result });
      }
      const result = await resetTenantMemberPassword(userClient, admin, {
        tenantId, membershipId, actorUserId: user.id, password: body.password, reason: body.reason,
      });
      return response(200, { result });
    }

    drain(request);
    return response(404, { error: 'NOT_FOUND' });
  } catch (error) {
    drain(request);
    const code = error.code ?? error.message ?? 'TENANT_ADMIN_FAILED';
    return response(status(code), { error: code });
  }
}
