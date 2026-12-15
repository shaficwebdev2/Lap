import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/migrations/20261212100842_phase_52_company_audit_search_and_export.sql',import.meta.url),'utf8');
const hardening=await readFile(new URL('../supabase/migrations/20261212101036_phase_52_audit_access_validation_hardening.sql',import.meta.url),'utf8');
test('Phase 52 adds tenant-scoped audit indexes and an administrator permission guard',()=>{
 assert.match(sql,/audit_events_tenant_created_id_idx/);assert.match(sql,/audit_events_tenant_actor_created_idx/);assert.match(sql,/has_tenant_permission\(p_actor_user_id,p_tenant_id,'audit\.read'\)/);
});
test('Phase 52 logs audit searches and exports without recording secret values',()=>{
 assert.match(sql,/audit\.searched/);assert.match(sql,/audit\.exported/);assert.match(sql,/p_filters/);assert.match(sql,/p_result_count/);assert.doesNotMatch(sql,/p_password|access_token|refresh_token/i);
});
test('Phase 52 audit access RPC is service-role-only and validates bounded inputs',()=>{
 assert.match(sql,/pg_column_size\(p_filters\)>4096/);assert.match(sql,/p_result_count>5000/);assert.match(sql,/revoke all on function public\.review_record_audit_access[\s\S]*from public,anon,authenticated/);assert.match(sql,/grant execute on function public\.review_record_audit_access[\s\S]*to service_role/);
});
test('Phase 52 hardening explicitly rejects NULL action and export format',()=>{
 assert.match(hardening,/p_action is null or p_action not in/);assert.match(hardening,/p_export_format is null or p_export_format not in/);
});
