import { createClient } from '@supabase/supabase-js';

/** Per-request user-scoped client. RLS remains active; never use service role here. */
export function createSupabaseUserClient(accessToken, env = process.env) {
  if (!accessToken || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) throw new Error('SUPABASE_USER_CREDENTIALS_MISSING');
  if (!/^https:\/\//.test(env.SUPABASE_URL)) throw new Error('SUPABASE_URL_MUST_USE_HTTPS');
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${accessToken}`, 'x-application-name': 'logistics-automation-api' } },
  });
}
