import { randomBytes } from 'node:crypto';
import { requireTenantPermission } from './review-workspace.mjs';

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLATFORM_BAN_DURATION = '876000h';

function fail(code) { const error = new Error(code); error.code = code; throw error; }
const SAFE_DATABASE_CODES = new Set(['LAST_ACTIVE_COMPANY_ADMIN_REQUIRED','MEMBER_NOT_ACTIVE','MEMBER_NOT_DEACTIVATED','CANNOT_CHANGE_OWN_MEMBERSHIP_STATUS','USER_ALREADY_LINKED_TO_COMPANY','TENANT_SLUG_ALREADY_EXISTS','OWNER_ALREADY_LINKED_TO_COMPANY','AUTH_EMAIL_ALREADY_IN_USE']);
function throwDb(error, code) { if (error) { const safe = String(error.message ?? ''); fail(SAFE_DATABASE_CODES.has(safe) ? safe : code); } }
function normalizedEmail(value, code = 'INVALID_MEMBER_EMAIL') {
  const email = String(value ?? '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) fail(code);
  return email;
}
function validatePassword(value) {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD_LENGTH || value.length > MAX_PASSWORD_LENGTH || !value.trim()) {
    fail('INVALID_PASSWORD_POLICY');
  }
  return value;
}
function validateReason(value, code = 'MEMBER_ACCOUNT_ACTION_REASON_REQUIRED') {
  if (typeof value !== 'string' || value.trim().length < 10 || value.trim().length > 500) fail(code);
  return value.trim();
}
function slugify(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
}

async function createAuthAccount(adminClient, email, password) {
  const { data, error } = await adminClient.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) {
    const message = String(error.message ?? '').toLowerCase();
    if (error.status === 422 || message.includes('already') || message.includes('registered') || message.includes('duplicate')) {
      fail('AUTH_EMAIL_ALREADY_IN_USE');
    }
    fail('AUTH_USER_CREATE_FAILED');
  }
  if (!data?.user?.id) fail('AUTH_USER_CREATE_FAILED');
  return data.user;
}

async function cleanupUnlinkedAuthAccount(adminClient, userId) {
  // Never delete an account once a membership has been attached. This is a
  // compensation path only for a just-created, still-unlinked Auth identity.
  const { data, error } = await adminClient.from('tenant_memberships').select('id').eq('user_id', userId).limit(1);
  if (error || (data ?? []).length) return false;
  const result = await adminClient.auth.admin.deleteUser(userId);
  return !result.error;
}

async function beginAccountAction(adminClient, { tenantId, membershipId, actorUserId, actionType, reason }) {
  const { data, error } = await adminClient.rpc('review_begin_member_account_action', {
    p_tenant_id: tenantId,
    p_membership_id: membershipId,
    p_actor_user_id: actorUserId,
    p_action_type: actionType,
    p_reason: validateReason(reason),
  });
  throwDb(error, 'MEMBER_ACCOUNT_ACTION_START_FAILED');
  if (!data?.action_id || !data?.target_user_id) fail('MEMBER_ACCOUNT_ACTION_START_FAILED');
  return data;
}

async function finishAccountAction(adminClient, { tenantId, actionId, actorUserId, succeeded, failureCode = null }) {
  const { data, error } = await adminClient.rpc('review_finish_member_account_action', {
    p_tenant_id: tenantId,
    p_action_id: actionId,
    p_actor_user_id: actorUserId,
    p_succeeded: succeeded,
    p_failure_code: failureCode,
  });
  throwDb(error, 'MEMBER_ACCOUNT_ACTION_AUDIT_FINALIZATION_FAILED');
  return data;
}

export async function createTenantWithOwner(adminClient, { actorUserId, name, slug, email, reason, profile = null, intakeMethod = 'manual' }) {
  const ownerEmail = normalizedEmail(email, 'INVALID_OWNER_EMAIL');
  if (!['manual','email','whatsapp'].includes(intakeMethod)) fail('INVALID_TENANT_INTAKE_METHOD');
  const ownerPassword = randomBytes(24).toString('base64url');
  const tenantName = String(name ?? '').trim();
  if (!tenantName || tenantName.length > 200) fail('INVALID_TENANT_NAME');
  const tenantSlug = String(slug ?? slugify(tenantName)).trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(tenantSlug)) fail('INVALID_TENANT_SLUG');
  const auditReason = validateReason(reason, 'PLATFORM_CHANGE_REASON_REQUIRED');

  const owner = await createAuthAccount(adminClient, ownerEmail, ownerPassword);
  const { data, error } = await adminClient.rpc('platform_create_tenant_with_owner', {
    p_actor_user_id: actorUserId,
    p_owner_user_id: owner.id,
    p_name: tenantName,
    p_slug: tenantSlug,
    p_reason: auditReason,
  });
  if (error) {
    const cleaned = await cleanupUnlinkedAuthAccount(adminClient, owner.id);
    if (!cleaned) fail('OWNER_AUTH_ACCOUNT_CLEANUP_REQUIRED');
    fail(error.message === 'TENANT_SLUG_ALREADY_EXISTS' ? 'TENANT_SLUG_ALREADY_EXISTS' : 'TENANT_CREATION_FAILED');
  }
  const setupWarnings = [];
  if (profile && data?.tenant_id) {
    const { error: profileError } = await adminClient.rpc('platform_save_tenant_operational_profile', {
      p_tenant_id: data.tenant_id, p_actor_user_id: actorUserId,
      p_legal_name: profile.legal_name ?? tenantName, p_country_code: profile.country_code ?? 'UG',
      p_timezone: profile.timezone ?? 'Africa/Kampala', p_preferred_language: 'en',
      p_base_currency: profile.base_currency ?? 'UGX', p_weight_unit: profile.weight_unit ?? 'kg',
      p_volume_unit: profile.volume_unit ?? 'cbm',
      p_supported_document_types: ['bill_of_lading','commercial_invoice','packing_list','cargo_manifest','delivery_order','certificate_of_origin'],
      p_supported_bill_types: ['master','house'], p_reason: auditReason,
    });
    if (profileError) setupWarnings.push('COMPANY_PROFILE_SAVE_FAILED');
  }
  if (data?.tenant_id) {
    const { error: preferenceError } = await adminClient.rpc('platform_set_tenant_intake_preference', {
      p_tenant_id: data.tenant_id, p_actor_user_id: actorUserId, p_intake_method: intakeMethod,
    });
    if (preferenceError) setupWarnings.push('INTAKE_PREFERENCE_SAVE_FAILED');
  }
  return { ...data, owner_email: ownerEmail, owner_account_created: true, temporary_password: ownerPassword,
    initial_password_change_required: true, profile_saved: Boolean(profile) && !setupWarnings.includes('COMPANY_PROFILE_SAVE_FAILED'),
    preferred_intake_method: intakeMethod, setup_warnings: setupWarnings };
}

export async function createTenantMember(userClient, adminClient, { tenantId, actorUserId, email, password, makeCompanyAdmin = false, makeSupervisor = false }) {
  await requireTenantPermission(userClient, { tenantId, userId: actorUserId, permission: 'users.manage' });
  if (typeof makeCompanyAdmin !== 'boolean' || typeof makeSupervisor !== 'boolean' || (makeCompanyAdmin && makeSupervisor)) fail('INVALID_MEMBER_ROLE_SELECTION');
  const roleCode = makeCompanyAdmin ? 'company_admin' : makeSupervisor ? 'supervisor' : 'operations_manager';
  const memberEmail = normalizedEmail(email);
  const memberPassword = validatePassword(password);
  const member = await createAuthAccount(adminClient, memberEmail, memberPassword);
  const { data, error } = await adminClient.rpc('review_create_tenant_member_v2', {
    p_tenant_id: tenantId,
    p_actor_user_id: actorUserId,
    p_new_user_id: member.id,
    p_role_code: roleCode,
  });
  if (error) {
    const cleaned = await cleanupUnlinkedAuthAccount(adminClient, member.id);
    if (!cleaned) fail('MEMBER_AUTH_ACCOUNT_CLEANUP_REQUIRED');
    if (error.message === 'USER_ALREADY_LINKED_TO_COMPANY') fail('USER_ALREADY_LINKED_TO_COMPANY');
    fail('TENANT_MEMBER_CREATE_FAILED');
  }
  return { ...data, email: memberEmail };
}

export async function listTenantMembers(userClient, adminClient, { tenantId, actorUserId }) {
  await requireTenantPermission(userClient, { tenantId, userId: actorUserId, permission: 'users.manage' });
  const { data: members, error: memberError } = await adminClient.from('tenant_memberships')
    .select('id,user_id,status,created_at').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(200);
  throwDb(memberError, 'TENANT_MEMBER_LIST_FAILED');
  const rows = members ?? [];
  if (!rows.length) return [];
  const ids = rows.map(row => row.id);
  const { data: links, error: linkError } = await adminClient.from('membership_roles')
    .select('membership_id,role_id').eq('tenant_id', tenantId).in('membership_id', ids).limit(1000);
  throwDb(linkError, 'TENANT_MEMBER_ROLES_FAILED');
  const roleIds = [...new Set((links ?? []).map(row => row.role_id))];
  let roles = [];
  if (roleIds.length) {
    const result = await adminClient.from('roles').select('id,code,name').in('id', roleIds);
    throwDb(result.error, 'TENANT_ROLE_NAMES_FAILED');
    roles = result.data ?? [];
  }
  const roleById = new Map(roles.map(role => [role.id, role]));
  const resultRows = [];
  // Bound Auth Admin concurrency to avoid rate-limit bursts for large companies.
  for (let offset = 0; offset < rows.length; offset += 20) {
    const batch = rows.slice(offset, offset + 20);
    const resolved = await Promise.all(batch.map(async membership => {
      const result = await adminClient.auth.admin.getUserById(membership.user_id);
      const authUser = result.error ? null : (result.data?.user ?? null);
      return {
        ...membership,
        email: authUser?.email ?? null,
        last_sign_in_at: authUser?.last_sign_in_at ?? null,
        roles: (links ?? []).filter(link => link.membership_id === membership.id)
          .map(link => roleById.get(link.role_id)?.code).filter(Boolean),
      };
    }));
    resultRows.push(...resolved);
  }
  return resultRows;
}

async function recordAccountActionStep(adminClient, { tenantId, actionId, actorUserId, nextStep }) {
  const { error } = await adminClient.rpc('platform_record_member_account_action_step', {
    p_tenant_id: tenantId, p_action_id: actionId, p_actor_user_id: actorUserId, p_next_step: nextStep,
  });
  throwDb(error, 'MEMBER_ACCOUNT_ACTION_STEP_RECORD_FAILED');
}

async function recordAccountActionError(adminClient, { tenantId, actionId, actorUserId, errorCode }) {
  const { error } = await adminClient.rpc('platform_record_member_account_action_error', {
    p_tenant_id: tenantId, p_action_id: actionId, p_actor_user_id: actorUserId, p_error_code: errorCode,
  });
  throwDb(error, 'MEMBER_ACCOUNT_ACTION_RECOVERY_RECORD_FAILED');
}

async function verifyAuthBan(adminClient, userId, shouldBeBanned) {
  const { data, error } = await adminClient.auth.admin.getUserById(userId);
  if (error || !data?.user) fail('AUTH_USER_STATE_LOOKUP_FAILED');
  const bannedUntil = data.user.banned_until ? Date.parse(data.user.banned_until) : NaN;
  const isBanned = Number.isFinite(bannedUntil) && bannedUntil > Date.now();
  if (isBanned !== shouldBeBanned) fail(shouldBeBanned ? 'AUTH_ACCOUNT_BAN_NOT_CONFIRMED' : 'AUTH_ACCOUNT_UNBAN_NOT_CONFIRMED');
}

export async function deactivateTenantMember(userClient, adminClient, { tenantId, membershipId, actorUserId, reason }) {
  await requireTenantPermission(userClient, { tenantId, userId: actorUserId, permission: 'users.manage' });
  const action = await beginAccountAction(adminClient, { tenantId, membershipId, actorUserId, actionType: 'deactivate', reason });
  try {
    const { error } = await adminClient.auth.admin.updateUserById(action.target_user_id, { ban_duration: PLATFORM_BAN_DURATION });
    if (error) fail('AUTH_ACCOUNT_BAN_FAILED');
    await verifyAuthBan(adminClient, action.target_user_id, true);
    await recordAccountActionStep(adminClient, { tenantId, actionId: action.action_id, actorUserId, nextStep: 'ban_confirmed' });
    const result = await finishAccountAction(adminClient, { tenantId, actionId: action.action_id, actorUserId, succeeded: true });
    return { ...result, sessions_revoked: action.sessions_revoked };
  } catch (error) {
    const code = /^[A-Z0-9_:-]{1,100}$/.test(error.code ?? '') ? error.code : 'MEMBER_DEACTIVATION_UNEXPECTED_FAILURE';
    await recordAccountActionError(adminClient, { tenantId, actionId: action.action_id, actorUserId, errorCode: code });
    if (code === 'AUTH_ACCOUNT_BAN_FAILED' || code === 'AUTH_ACCOUNT_BAN_NOT_CONFIRMED' || code === 'AUTH_USER_STATE_LOOKUP_FAILED') fail('MEMBER_ACCESS_REVOKED_BUT_AUTH_BAN_FAILED');
    throw error;
  }
}

export async function reactivateTenantMember(userClient, adminClient, { tenantId, membershipId, actorUserId, reason }) {
  await requireTenantPermission(userClient, { tenantId, userId: actorUserId, permission: 'users.manage' });
  const action = await beginAccountAction(adminClient, { tenantId, membershipId, actorUserId, actionType: 'reactivate', reason });
  try {
    const { error } = await adminClient.auth.admin.updateUserById(action.target_user_id, { ban_duration: 'none' });
    if (error) fail('AUTH_ACCOUNT_UNBAN_FAILED');
    await verifyAuthBan(adminClient, action.target_user_id, false);
    await recordAccountActionStep(adminClient, { tenantId, actionId: action.action_id, actorUserId, nextStep: 'unban_confirmed' });
    const result = await finishAccountAction(adminClient, { tenantId, actionId: action.action_id, actorUserId, succeeded: true });
    return { ...result, sessions_revoked: action.sessions_revoked };
  } catch (error) {
    const code = /^[A-Z0-9_:-]{1,100}$/.test(error.code ?? '') ? error.code : 'MEMBER_REACTIVATION_UNEXPECTED_FAILURE';
    await recordAccountActionError(adminClient, { tenantId, actionId: action.action_id, actorUserId, errorCode: code });
    if (code === 'AUTH_ACCOUNT_UNBAN_FAILED' || code === 'AUTH_ACCOUNT_UNBAN_NOT_CONFIRMED' || code === 'AUTH_USER_STATE_LOOKUP_FAILED') fail('MEMBER_REACTIVATION_AUTH_UNBAN_FAILED');
    throw error;
  }
}

export async function resetTenantMemberPassword(userClient, adminClient, { tenantId, membershipId, actorUserId, password, reason }) {
  await requireTenantPermission(userClient, { tenantId, userId: actorUserId, permission: 'users.manage' });
  const newPassword = validatePassword(password);
  const action = await beginAccountAction(adminClient, { tenantId, membershipId, actorUserId, actionType: 'password_reset', reason });
  try {
    const ban = await adminClient.auth.admin.updateUserById(action.target_user_id, { ban_duration: PLATFORM_BAN_DURATION });
    if (ban.error) fail('AUTH_ACCOUNT_BAN_FAILED');
    await verifyAuthBan(adminClient, action.target_user_id, true);
    await recordAccountActionStep(adminClient, { tenantId, actionId: action.action_id, actorUserId, nextStep: 'ban_confirmed' });

    const passwordUpdate = await adminClient.auth.admin.updateUserById(action.target_user_id, { password: newPassword });
    if (passwordUpdate.error) fail('AUTH_PASSWORD_RESET_FAILED');
    await recordAccountActionStep(adminClient, { tenantId, actionId: action.action_id, actorUserId, nextStep: 'password_updated' });

    const unban = await adminClient.auth.admin.updateUserById(action.target_user_id, { ban_duration: 'none' });
    if (unban.error) fail('AUTH_ACCOUNT_UNBAN_FAILED_AFTER_PASSWORD_RESET');
    await verifyAuthBan(adminClient, action.target_user_id, false);
    await recordAccountActionStep(adminClient, { tenantId, actionId: action.action_id, actorUserId, nextStep: 'unban_confirmed' });
    const result = await finishAccountAction(adminClient, { tenantId, actionId: action.action_id, actorUserId, succeeded: true });
    return { ...result, sessions_revoked: action.sessions_revoked };
  } catch (error) {
    const code = /^[A-Z0-9_:-]{1,100}$/.test(error.code ?? '') ? error.code : 'MEMBER_PASSWORD_RESET_UNEXPECTED_FAILURE';
    await recordAccountActionError(adminClient, { tenantId, actionId: action.action_id, actorUserId, errorCode: code });
    if (code === 'AUTH_ACCOUNT_BAN_FAILED' || code === 'AUTH_ACCOUNT_BAN_NOT_CONFIRMED' || code === 'AUTH_USER_STATE_LOOKUP_FAILED') fail('MEMBER_PASSWORD_RESET_COULD_NOT_SECURE_ACCOUNT');
    if (code === 'AUTH_PASSWORD_RESET_FAILED') fail('MEMBER_PASSWORD_RESET_FAILED_ACCOUNT_REMAINS_BLOCKED');
    if (code === 'AUTH_ACCOUNT_UNBAN_FAILED_AFTER_PASSWORD_RESET' || code === 'AUTH_ACCOUNT_UNBAN_NOT_CONFIRMED') fail('MEMBER_PASSWORD_RESET_COMPLETED_BUT_ACCOUNT_REMAINS_BLOCKED');
    throw error;
  }
}
