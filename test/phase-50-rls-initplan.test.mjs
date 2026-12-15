import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const sql=await readFile(new URL('../supabase/migrations/20261212095247_phase_50_rls_initplan_optimization.sql',import.meta.url),'utf8');
test('Phase 50 RLS policies evaluate auth.uid through initplan-safe scalar subqueries',()=>{
 for(const policy of ['audit_events_company_admin_read','tenant_output_profile_change_requests_manager_read','tenant_output_profile_preview_manager_read']) assert.match(sql,new RegExp(`create policy ${policy}`,'i'));
 assert.ok((sql.match(/\(select auth\.uid\(\)\)/g)??[]).length>=4);
 assert.doesNotMatch(sql,/has_tenant_permission\(auth\.uid\(\)/i);
});
