import { createClient } from '@supabase/supabase-js';

/** Server-only client. Never import this module into browser bundles. */
export function createSupabaseAdmin(env = process.env) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_SERVER_CREDENTIALS_MISSING');
  if (!/^https:\/\//.test(url)) throw new Error('SUPABASE_URL_MUST_USE_HTTPS');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-application-name': 'logistics-automation-worker' } },
  });
}
