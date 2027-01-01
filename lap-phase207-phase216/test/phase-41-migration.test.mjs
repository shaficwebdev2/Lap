import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migration=new URL('../supabase/migrations/20261212094947_phase_41_format_onboarding_foundation.sql',import.meta.url);
test('phase 41 migration creates tenant-bound sessions and samples with private service-only storage',async()=>{
 const sql=await readFile(migration,'utf8');
 for(const required of ['references public.tenants(id)','foreign key (tenant_id,session_id)','enable row level security','revoke all on public.format_onboarding_sessions from anon,authenticated','revoke all on public.format_onboarding_samples from anon,authenticated',"values('format-samples','format-samples',false,52428800",'unique (tenant_id,session_id,sha256_hex)'])assert.ok(sql.includes(required),`missing migration invariant: ${required}`);
 assert.ok(!/create policy .*format_onboarding/i.test(sql),'format sample tables must not expose direct browser policies');
});
