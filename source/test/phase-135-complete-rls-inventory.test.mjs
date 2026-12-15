import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const dir = new URL('../supabase/migrations/', import.meta.url);
const names = (await readdir(dir)).filter(name => name.endsWith('.sql')).sort();
const files = await Promise.all(names.map(async name => [name, await readFile(new URL(name, dir), 'utf8')]));
const allSql = files.map(([, sql]) => sql).join('\n');

function createdPublicTables(sql) {
  return new Set([...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_][a-z0-9_]*)/gi)].map(match => match[1]));
}
function rlsEnabledTables(sql) {
  const tables = new Set([...sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?public\.([a-z_][a-z0-9_]*)\s+enable\s+row\s+level\s+security/gi)].map(match => match[1]));
  const loop = /foreach\s+t\s+in\s+array\s+array\s*\[([\s\S]*?)\]\s*loop\s*execute\s+format\(\s*'alter table public\.%I enable row level security'\s*,\s*t\s*\)/gi;
  for (const match of sql.matchAll(loop)) for (const table of match[1].matchAll(/'([a-z_][a-z0-9_]*)'/gi)) tables.add(table[1]);
  return tables;
}

test('Phase 135: every public table created by the migration history enables row-level security', () => {
  const created = createdPublicTables(allSql);
  const enabled = rlsEnabledTables(allSql);
  const missing = [...created].filter(table => !enabled.has(table));
  assert.deepEqual(missing, [], `Public tables without RLS: ${missing.join(', ')}`);
  assert.ok(created.size >= 80, 'Inventory should cover the full application schema, not only a hand-picked subset.');
});

test('Phase 135: tenant permission helper derives the actor from auth.uid and requires active tenant membership', () => {
  const helper = files.find(([name]) => name === '20261212111735_phase_54_current_user_tenant_permission_rls.sql')?.[1] ?? '';
  assert.match(helper, /where m\.user_id\s*=\s*\(select auth\.uid\(\)\)/i);
  assert.match(helper, /m\.status\s*=\s*'active'/i);
  assert.match(helper, /t\.status\s*=\s*'active'/i);
  assert.doesNotMatch(helper, /actor_user\s+uuid/i);
});

test('Phase 135: platform control-plane records are not directly granted to browser roles', () => {
  const platform = files.find(([name]) => name.includes('phase_111_platform_owner_control_plane'))?.[1] ?? '';
  assert.match(platform, /alter table public\.platform_admin_registry enable row level security/i);
  assert.match(platform, /revoke all on public\.platform_admin_registry,[\s\S]*?from anon,\s*authenticated/i);
  assert.match(platform, /grant select, insert, update, delete on public\.platform_admin_registry,[\s\S]*?to service_role/i);
});
