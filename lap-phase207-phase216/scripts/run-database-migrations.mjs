import {readdir, readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required for the disposable PostgreSQL migration test.');

function psql(args, label) {
  try {
    return execFileSync('psql', [databaseUrl, '-X', '-v', 'ON_ERROR_STOP=1', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    const stderr = error.stderr?.toString?.() ?? '';
    const stdout = error.stdout?.toString?.() ?? '';
    process.stderr.write(`${stdout}${stderr}`);
    throw new Error(`${label} failed${error.status === null ? '' : ` (exit ${error.status})`}`);
  }
}

const bootstrap = String.raw`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  email text UNIQUE,
  email_confirmed_at timestamptz,
  deleted_at timestamptz,
  raw_app_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth.sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
CREATE TABLE storage.buckets (
  id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL DEFAULT false,
  file_size_limit bigint, allowed_mime_types text[]
);
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL REFERENCES storage.buckets(id),
  name text NOT NULL, owner uuid, owner_id text, metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(bucket_id, name)
);
CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name, '/') $$;
GRANT USAGE ON SCHEMA auth, storage TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth.users, auth.sessions, storage.buckets, storage.objects TO anon, authenticated, service_role;
`;

psql(['-q', '-c', bootstrap], 'Supabase-compatible test bootstrap');

const migrationDir = join(root, 'supabase/migrations');
const migrationFiles = (await readdir(migrationDir))
  .filter(name => name.endsWith('.sql'))
  .sort();
if (migrationFiles.length === 0) throw new Error('No SQL migrations found.');

for (let index = 0; index < migrationFiles.length; index += 1) {
  const file = migrationFiles[index];
  process.stdout.write(`[${index + 1}/${migrationFiles.length}] ${file}\n`);
  psql(['-q', '-f', join(migrationDir, file)], `Migration ${file}`);
}

psql(['-q', '-f', join(root, 'scripts/database-journeys.sql')], 'Synthetic prospect-to-processing-to-conversion-to-purge database journey');

async function sourceFiles(directory) {
  const entries = await readdir(directory, {withFileTypes: true});
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(path));
    else if (/\.(mjs|js)$/.test(entry.name)) files.push(path);
  }
  return files;
}

const rpcNames = new Set();
for (const file of await sourceFiles(join(root, 'src'))) {
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(/\.rpc\(\s*['"]([a-z][a-z0-9_]*)['"]/gi)) rpcNames.add(match[1]);
}
if (rpcNames.size === 0) throw new Error('No literal Supabase RPC calls were discovered; refusing an empty coverage check.');
const found = new Set(psql(['-At', '-c', "SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' ORDER BY p.proname;"], 'Database RPC inventory').trim().split(/\r?\n/).filter(Boolean));
const missing = [...rpcNames].filter(name => !found.has(name)).sort();
if (missing.length) throw new Error(`Source calls RPCs missing from public schema: ${missing.join(', ')}`);

const required = [
  'platform_create_tenant_with_owner',
  'platform_request_demo_processing',
  'platform_claim_demo_processing_jobs',
  'platform_complete_demo_processing_job',
  'platform_record_demo_output_preview',
  'platform_convert_demo_prospect',
  'platform_expire_demo_workspaces',
  'platform_get_tenant_readiness',
  'platform_list_tenant_readiness',
  'platform_activate_tenant',
  'platform_record_tenant_customer_acceptance',
  'platform_mark_tenant_live',
  'platform_complete_initial_password_change',
  'platform_set_tenant_intake_preference',
  'platform_withdraw_prospect_consent',
  'platform_heartbeat_demo_processing_job',
  'platform_start_demo_processing_job',
  'platform_get_demo_purge_manifest',
  'platform_begin_demo_purge',
  'platform_finalize_demo_purge',
  'platform_convert_demo_prospect_by_email',
  'platform_convert_demo_prospect',
];
const absentRequired = required.filter(name => !found.has(name));
if (absentRequired.length) throw new Error(`Required onboarding/demo journey functions missing: ${absentRequired.join(', ')}`);

process.stdout.write(`\nDatabase migration and synthetic journey test passed: ${migrationFiles.length} migrations applied; prospect → consent → demo upload → processing → human review → CSV preview → conversion → activation → consent withdrawal → retention-safe purge completed; ${rpcNames.size} source RPC names resolved; ${required.length} critical journey functions present.\n`);
process.stdout.write('Note: this is a disposable PostgreSQL integration journey with synthetic data. It does not replace real storage, malware-scanner, OCR, browser, worker-heartbeat, tenant-isolation or provider acceptance in staging.\n');
