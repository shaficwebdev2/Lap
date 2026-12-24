import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
const ui = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');
const api = await readFile(new URL('../src/http/platform-prospects-api.mjs', import.meta.url), 'utf8');
const migration = await readFile(new URL('../supabase/migrations/20261214090828_phases_78_to_84_prospect_demo_foundation.sql', import.meta.url), 'utf8');

test('Demo Centre exposes explicit refresh and Prospect CRM entry points', () => {
  assert.match(html, /id="refresh-demo-centre"/);
  assert.match(html, /data-go="prospects"/);
  assert.match(ui, /async function refreshDemoCentre\(/);
});

test('Demo Centre loads its own unfiltered, paginated prospect inventory', () => {
  assert.match(ui, /async function loadDemoCentreProspects\(/);
  assert.match(ui, /new URLSearchParams\(\{limit:'100'\}\)/);
  assert.match(ui, /state\.demoProspects=all/);
  assert.match(ui, /data-demo-manage=/);
  assert.match(ui, /data-demo-open-prospect=/);
});

test('Provisioning demo workspaces have visible activation actions in both workspaces', () => {
  assert.match(ui, /data-demo-activate=/);
  assert.match(ui, /data-activate-demo=/);
  assert.match(ui, /demo-activate-workspace/);
  assert.match(ui, /async function activateDemoWorkspace\(/);
  assert.match(ui, /\/api\/v1\/platform\/demo-workspaces\/\$\{id\}\/activate/);
});

test('Activation remains server-authorized and database-guarded', () => {
  assert.match(api, /platform_activate_demo_workspace/);
  assert.match(migration, /v_workspace\.status<>'provisioning'/);
  assert.match(migration, /DEMO_PRIVATE_STORAGE_NOT_READY/);
  assert.match(migration, /ACTIVE_PROSPECT_CONSENT_REQUIRED/);
  assert.match(migration, /PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING/);
});
