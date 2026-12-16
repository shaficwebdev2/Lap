import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/migrations/20261212095143_phase_47_platform_format_sample_onboarding.sql',import.meta.url),'utf8');
test('phase 47 restricts platform sample RPCs to service role and active tenants',()=>{
 assert.match(sql,/platform_create_format_onboarding_session/);
 assert.match(sql,/platform_register_format_onboarding_sample/);
 assert.match(sql,/status='active' for update/);
 assert.match(sql,/platform_support','platform\.format_onboarding_session_created/);
 assert.match(sql,/platform_support','platform\.format_onboarding_sample_uploaded/);
 assert.match(sql,/bucket_id='format-samples'/);
 assert.ok(sql.includes("'/format-onboarding/'||p_sample_id::text"));
 assert.ok(sql.includes("p_extension !~ '^\\.[a-z0-9]{1,12}$'"));
 assert.match(sql,/revoke all on function public\.platform_register_format_onboarding_sample[\s\S]*from public,anon,authenticated/i);
 assert.match(sql,/grant execute on function public\.platform_register_format_onboarding_sample[\s\S]*to service_role/i);
});

test('phase 47 storage object key validation matches the application key including the extension dot',()=>{
 assert.ok(sql.includes("||p_extension||'$')"));
 assert.ok(!sql.includes("replace(p_extension,'.','')"));
});
