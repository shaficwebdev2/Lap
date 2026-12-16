import { randomUUID } from 'node:crypto';
import { requireTenantPermission } from './review-workspace.mjs';

const BAN_DURATION = '876000h';
const MAX_RECOVERY_BATCH = 20;
const STALE_AFTER_SECONDS = 120;

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function dbError(error, code) { if (error) fail(code); }
function authIsBanned(user, now = Date.now()) {
  const value = user?.banned_until;
  if (!value) return false;
  const expiry = Date.parse(value);
  return Number.isFinite(expiry) && expiry > now;
}
async function authUser(adminClient, userId) {
  const result = await adminClient.auth.admin.getUserById(userId);
  if (result.error || !result.data?.user) fail('AUTH_USER_STATE_LOOKUP_FAILED');
  return result.data.user;
}
async function recordStep(adminClient, action, nextStep) {
  const { error } = await adminClient.rpc('platform_record_member_account_action_step', {
    p_tenant_id: action.tenant_id,
    p_action_id: action.id,
    p_actor_user_id: action.actor_user_id,
    p_next_step: nextStep,
  });
  dbError(error, 'MEMBER_ACCOUNT_RECOVERY_STEP_RECORD_FAILED');
}
async function finishRecovery(adminClient, tenantId, actionId, leaseToken, outcome, errorCode = null) {
  const { data, error } = await adminClient.rpc('platform_finish_member_account_action_recovery', {
    p_tenant_id: tenantId,
    p_action_id: actionId,
    p_lease_token: leaseToken,
    p_outcome: outcome,
    p_error_code: errorCode,
  });
  dbError(error, 'MEMBER_ACCOUNT_RECOVERY_FINALIZATION_FAILED');
  return data;
}
async function ensureBanned(adminClient, userId) {
  // Ban is idempotent. Even when the preceding request timed out, verify the
  // actual Auth state rather than trusting its HTTP result.
  const changed = await adminClient.auth.admin.updateUserById(userId, { ban_duration: BAN_DURATION });
  const user = await authUser(adminClient, userId);
  if (!authIsBanned(user)) fail(changed.error ? 'AUTH_ACCOUNT_BAN_FAILED' : 'AUTH_ACCOUNT_BAN_NOT_CONFIRMED');
  return user;
}
async function ensureUnbanned(adminClient, userId) {
  const changed = await adminClient.auth.admin.updateUserById(userId, { ban_duration: 'none' });
  const user = await authUser(adminClient, userId);
  if (authIsBanned(user)) fail(changed.error ? 'AUTH_ACCOUNT_UNBAN_FAILED' : 'AUTH_ACCOUNT_UNBAN_NOT_CONFIRMED');
  return user;
}

export async function listTenantMemberAccountActions(userClient, adminClient, { tenantId, actorUserId }) {
  await requireTenantPermission(userClient, { tenantId, userId: actorUserId, permission: 'users.manage' });
  const { data, error } = await adminClient.from('tenant_member_account_actions')
    .select('id,tenant_id,membership_id,actor_user_id,target_user_id,action_type,status,auth_step,recovery_status,recovery_attempt_count,last_recovery_attempt_at,last_recovery_error_code,started_at,completed_at,reason')
    .eq('tenant_id', tenantId).order('started_at', { ascending: false }).limit(100);
  dbError(error, 'MEMBER_ACCOUNT_ACTION_LIST_FAILED');
  const rows = data ?? [];
  const ids = [...new Set(rows.flatMap(row => [row.actor_user_id, row.target_user_id]).filter(Boolean))];
  const emails = new Map();
  for (let offset = 0; offset < ids.length; offset += 10) {
    await Promise.all(ids.slice(offset, offset + 10).map(async id => {
      const result = await adminClient.auth.admin.getUserById(id);
      if (!result.error && result.data?.user?.email) emails.set(id, result.data.user.email);
    }));
  }
  return rows.map(row => ({
    ...row,
    actor_email: emails.get(row.actor_user_id) ?? null,
    target_email: emails.get(row.target_user_id) ?? null,
  }));
}

async function recoverClaimedAction(adminClient, action, leaseToken) {
  try {
    if (action.action_type === 'deactivate') {
      await ensureBanned(adminClient, action.target_user_id);
      if (action.auth_step !== 'ban_confirmed') await recordStep(adminClient, action, 'ban_confirmed');
      return await finishRecovery(adminClient, action.tenant_id, action.id, leaseToken, 'completed');
    }

    if (action.action_type === 'reactivate') {
      await ensureUnbanned(adminClient, action.target_user_id);
      if (action.auth_step !== 'unban_confirmed') await recordStep(adminClient, action, 'unban_confirmed');
      return await finishRecovery(adminClient, action.tenant_id, action.id, leaseToken, 'completed');
    }

    if (action.action_type === 'password_reset') {
      const user = await authUser(adminClient, action.target_user_id);
      if (action.auth_step === 'unban_confirmed' && !authIsBanned(user)) {
        return await finishRecovery(adminClient, action.tenant_id, action.id, leaseToken, 'completed');
      }
      if (action.auth_step === 'password_updated') {
        await ensureUnbanned(adminClient, action.target_user_id);
        await recordStep(adminClient, action, 'unban_confirmed');
        return await finishRecovery(adminClient, action.tenant_id, action.id, leaseToken, 'completed');
      }
      // Passwords are intentionally never persisted. If the process stopped before
      // the durable password_updated checkpoint, no reconciler can prove which
      // password is active. Keep the identity banned and require an admin to reset again.
      await ensureBanned(adminClient, action.target_user_id);
      if (action.auth_step === 'not_started') await recordStep(adminClient, action, 'ban_confirmed');
      return await finishRecovery(adminClient, action.tenant_id, action.id, leaseToken,
        'manual_review_required', 'PASSWORD_RESET_REQUIRES_ADMIN_REENTRY');
    }

    return await finishRecovery(adminClient, action.tenant_id, action.id, leaseToken,
      'manual_review_required', 'UNKNOWN_MEMBER_ACCOUNT_ACTION_TYPE');
  } catch (error) {
    const code = /^[A-Z0-9_:-]{1,100}$/.test(error.code ?? '') ? error.code : 'MEMBER_ACCOUNT_RECOVERY_UNEXPECTED_FAILURE';
    try {
      const attempts = Number(action.recovery_attempt_count ?? 0);
      if (attempts >= 5) {
        return await finishRecovery(adminClient, action.tenant_id, action.id, leaseToken, 'manual_review_required', code);
      }
      return await finishRecovery(adminClient, action.tenant_id, action.id, leaseToken, 'retry', code);
    } catch {
      // Lease expiry is the final recovery mechanism if the database is unavailable.
      return { recovery_status: 'leased', last_error_code: code };
    }
  }
}

export async function reconcileTenantMemberAccountActions(userClient, adminClient, { tenantId, actorUserId, limit = MAX_RECOVERY_BATCH }) {
  await requireTenantPermission(userClient, { tenantId, userId: actorUserId, permission: 'users.manage' });
  const boundedLimit = Number.isInteger(limit) ? Math.max(1, Math.min(MAX_RECOVERY_BATCH, limit)) : MAX_RECOVERY_BATCH;
  const { data, error } = await adminClient.from('tenant_member_account_actions')
    .select('id').eq('tenant_id', tenantId).eq('status', 'started').in('recovery_status', ['pending', 'leased'])
    .lt('started_at', new Date(Date.now() - STALE_AFTER_SECONDS * 1000).toISOString())
    .order('started_at', { ascending: true }).limit(boundedLimit);
  dbError(error, 'MEMBER_ACCOUNT_RECOVERY_QUEUE_READ_FAILED');
  const results = [];
  for (const row of data ?? []) {
    const leaseToken = randomUUID();
    const claim = await adminClient.rpc('platform_claim_member_account_action_recovery', {
      p_tenant_id: tenantId,
      p_action_id: row.id,
      p_lease_token: leaseToken,
      p_stale_after_seconds: STALE_AFTER_SECONDS,
    });
    dbError(claim.error, 'MEMBER_ACCOUNT_RECOVERY_CLAIM_FAILED');
    if (!claim.data) continue;
    results.push(await recoverClaimedAction(adminClient, claim.data, leaseToken));
  }
  const counts = results.reduce((acc, result) => {
    const key = result?.recovery_status ?? 'unknown';
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  return { examined: (data ?? []).length, claimed: results.length, outcomes: counts, results };
}


export async function runMemberAccountActionRecoveryBatch({ adminClient, workerId, limit = MAX_RECOVERY_BATCH }) {
  if (!adminClient || typeof workerId !== 'string' || workerId.trim().length < 3) fail('MEMBER_ACCOUNT_RECOVERY_WORKER_ARGUMENTS_INVALID');
  const boundedLimit = Number.isInteger(limit) ? Math.max(1, Math.min(100, limit)) : MAX_RECOVERY_BATCH;
  const { data: candidates, error } = await adminClient.rpc('platform_list_stale_member_account_actions', { p_limit: boundedLimit });
  dbError(error, 'MEMBER_ACCOUNT_RECOVERY_DISCOVERY_FAILED');
  const results = [];
  for (const candidate of candidates ?? []) {
    const leaseToken = randomUUID();
    const claim = await adminClient.rpc('platform_claim_member_account_action_recovery', {
      p_tenant_id: candidate.tenant_id,
      p_action_id: candidate.action_id,
      p_lease_token: leaseToken,
      p_stale_after_seconds: STALE_AFTER_SECONDS,
    });
    dbError(claim.error, 'MEMBER_ACCOUNT_RECOVERY_CLAIM_FAILED');
    if (!claim.data) continue;
    results.push(await recoverClaimedAction(adminClient, claim.data, leaseToken));
  }
  const outcomes = results.reduce((acc, result) => {
    const key = result?.recovery_status ?? 'unknown';
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  return { discovered: (candidates ?? []).length, claimed: results.length, outcomes };
}
