import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {constants} from 'node:fs';

test('Phase 46 invitation migration is archived and superseded by direct account creation',async()=>{
 const archived=await readFile(new URL('../supabase/archived_migrations/20261211050000_phase_46_platform_initial_staff_invites_superseded.sql',import.meta.url),'utf8');
 await assert.rejects(access(new URL('../supabase/migrations/20261211050000_phase_46_platform_initial_staff_invites.sql',import.meta.url),constants.F_OK));
 assert.match(archived,/platform_invite_tenant_member/);
 const phase51=await readFile(new URL('../supabase/migrations/20261212095738_phase_51_direct_account_lifecycle.sql',import.meta.url),'utf8');
 assert.match(phase51,/drop function if exists public\.review_invite_tenant_member/i);
 assert.match(phase51,/review_create_tenant_member/);
 assert.match(phase51,/platform_create_tenant_with_owner/);
});
