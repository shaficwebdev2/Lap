/** Server-only platform admin resolution. Never trust user metadata for authorization. */
const bootstrapIds = env => new Set(String(env.PLATFORM_ADMIN_USER_IDS ?? '').split(',').map(x => x.trim()).filter(Boolean));
export async function resolvePlatformAdmin(userId, env = process.env, adminClientFactory) {
  if (bootstrapIds(env).has(userId)) return { allowed: true, role: 'owner', source: 'environment_bootstrap' };
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return { allowed: false, role: null, source: 'unconfigured' };
  try {
    const factory = adminClientFactory ?? (async config => (await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));
    const admin = await factory(env);
    const { data, error } = await admin.from('platform_admin_registry').select('role,status').eq('user_id', userId).maybeSingle();
    if (error || data?.status !== 'active' || !['administrator','support','analyst'].includes(data.role)) return { allowed: false, role: null, source: 'registry' };
    return { allowed: data.role === 'administrator', role: data.role, source: 'registry' };
  } catch {
    return { allowed: false, role: null, source: 'unavailable' };
  }
}
export async function isPlatformAdmin(userId, env = process.env, adminClientFactory) {
  return (await resolvePlatformAdmin(userId, env, adminClientFactory)).allowed;
}
