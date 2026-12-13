import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migrationUrl=new URL('../supabase/migrations/20261209065217_phase_32_notification_privacy_and_expiry.sql',import.meta.url);
test('Phase 32 removes notification recipients from audit metadata and expires stale outbox requests',async()=>{
 const sql=await readFile(migrationUrl,'utf8');
 assert.match(sql,/create or replace function public\.review_save_notification_route/i);
 const auditSql=sql.slice(sql.indexOf('insert into public.audit_events'),sql.indexOf('return jsonb_build_object'));
 assert.match(auditSql,/jsonb_build_object\('integration_id',v_route\.integration_id,'channel',v_route\.channel,'provider',v_route\.provider,'enabled',v_route\.enabled/i);
 assert.doesNotMatch(auditSql,/'recipient',v_route\.recipient/i);
 assert.match(sql,/last_error_code='NOTIFICATION_EXPIRED'/i);
 assert.match(sql,/created_at<now\(\)-interval '30 days'/i);
 assert.match(sql,/created_at>=now\(\)-interval '30 days'/i);
});
