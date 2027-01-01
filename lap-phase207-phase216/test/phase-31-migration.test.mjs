import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const migrationUrl=new URL('../supabase/migrations/20261209064838_phase_31_notification_route_integration_binding.sql',import.meta.url);
test('Phase 31 pins a notification route and each outbox delivery to one tenant integration',async()=>{
 const sql=await readFile(migrationUrl,'utf8');
 assert.match(sql,/add column if not exists integration_id uuid/i);
 assert.match(sql,/alter column integration_id set not null/i);
 assert.match(sql,/foreign key\(integration_id\) references public\.integrations\(id\)/i);
 assert.match(sql,/p_integration_id uuid/i);
 assert.match(sql,/i\.id=p_integration_id and i\.tenant_id=p_tenant_id/i);
 assert.match(sql,/returns table\(event_id uuid,tenant_id uuid,integration_id uuid/i);
 assert.match(sql,/grant execute on function public\.review_save_notification_route\([^;]+\) to service_role/i);
});
