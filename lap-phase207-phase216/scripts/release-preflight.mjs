import { existsSync, readFileSync } from 'node:fs';

const requiredBase = [
  'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
  'INTEGRATION_SECRET_ENCRYPTION_KEY', 'PLATFORM_ADMIN_USER_IDS',
];
const worker = ['CLAMAV_HOST'];
const optionalProviderGroups = {
  Gmail: ['GMAIL_OAUTH_CLIENT_ID', 'GMAIL_OAUTH_CLIENT_SECRET', 'GMAIL_OAUTH_REDIRECT_URI', 'GMAIL_PUBSUB_TOPIC', 'GMAIL_PUBSUB_AUDIENCE', 'GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL'],
  Microsoft: ['MICROSOFT_OAUTH_CLIENT_ID', 'MICROSOFT_OAUTH_CLIENT_SECRET', 'MICROSOFT_OAUTH_REDIRECT_URI', 'MICROSOFT_GRAPH_NOTIFICATION_URL'],
  WhatsApp: ['META_APP_SECRET', 'META_WEBHOOK_VERIFY_TOKEN'],
};
const missing = names => names.filter(name => !String(process.env[name] ?? '').trim());
const baseMissing = missing(requiredBase);
const workerMissing = missing(worker);
const providers = Object.fromEntries(Object.entries(optionalProviderGroups).map(([name, vars]) => [name, { configured: missing(vars).length === 0, missing: missing(vars) }]));
const lockfilePresent = existsSync('package-lock.json');
const dockerfilePresent = existsSync('Dockerfile');
const blueprintPresent = existsSync('render.yaml');
const envExample = existsSync('.env.example');
const summary = {
  source_configuration: { ready: baseMissing.length === 0, missing: baseMissing },
  worker_security: { ready: workerMissing.length === 0, missing: workerMissing, required_default: process.env.REQUIRE_DOCUMENT_SECURITY_SCAN !== 'false' },
  provider_integrations: providers,
  reproducible_install: { ready: lockfilePresent, package_lock_present: lockfilePresent },
  deployment_files: { dockerfile: dockerfilePresent, render_blueprint: blueprintPresent, env_example: envExample },
  safety: { values_printed: false, live_connectivity_tested: false, database_migrations_applied: false },
};
console.log(JSON.stringify(summary, null, 2));
const blocked = baseMissing.length > 0 || workerMissing.length > 0 || !lockfilePresent || !dockerfilePresent || !blueprintPresent || !envExample;
if (blocked) {
  console.error('RELEASE PREFLIGHT: BLOCKED. Missing configuration or reproducible deployment prerequisites; no secret values were read out.');
  process.exitCode = 2;
} else {
  console.log('RELEASE PREFLIGHT: CONFIGURATION PRESENCE CHECK PASSED. This is not a live connectivity or production acceptance test.');
}
