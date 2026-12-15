import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migrationUrl=new URL('../supabase/migrations/20261209064623_phase_30_notification_outbox_dispatch.sql',import.meta.url);
test('Phase 30 migration adds private notification routes and service-role-only leased outbox RPCs',async()=>{
 const sql=await readFile(migrationUrl,'utf8');
 assert.match(sql,/create table if not exists public\.tenant_notification_routes/i);
 assert.match(sql,/alter table public\.tenant_notification_routes enable row level security/i);
 assert.match(sql,/revoke all on public\.tenant_notification_routes from anon,authenticated/i);
 assert.match(sql,/create or replace function public\.review_save_notification_route/i);
 assert.match(sql,/create or replace function public\.claim_notification_outbox/i);
 assert.match(sql,/for update of o skip locked/i);
 assert.match(sql,/create or replace function public\.complete_notification_outbox/i);
 assert.match(sql,/create or replace function public\.fail_notification_outbox/i);
 assert.match(sql,/grant execute on function public\.claim_notification_outbox\([^;]+\) to service_role/i);
 assert.match(sql,/grant execute on function public\.complete_notification_outbox\([^;]+\) to service_role/i);
 assert.match(sql,/grant execute on function public\.fail_notification_outbox\([^;]+\) to service_role/i);
});
