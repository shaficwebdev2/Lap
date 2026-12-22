import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');

test('workspace has a keyboard skip link and labelled operational landmarks', () => {
  assert.match(html, /class="skip-link" href="#workspace"/);
  assert.match(html, /id="workspace" aria-label="Company operations workspace"/);
  assert.match(html, /role="toolbar" aria-label="Workspace tools"/);
  assert.match(html, /id="notice" class="notice" role="status" aria-live="polite"/);
});

test('workspace styles preserve visible keyboard focus and reduced-motion preferences', () => {
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /\.skip-link:focus/);
});

test('workspace layout defines tablet and narrow-phone layouts', () => {
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /@media\s*\(max-width:\s*420px\)/);
  assert.match(css, /\.toolbar\s*\{[^}]*grid-template-columns/s);
  assert.match(css, /\.queue-panel\s*\{[^}]*position:\s*static/s);
});

test('all static assets referenced by the workspace exist and JS remains syntax-checkable', () => {
  assert.match(html, /href="\/review\.css"/);
  assert.match(html, /src="\/review\.js" defer/);
  assert.ok(js.length > 50_000);
  assert.match(js, /addEventListener\('submit'/);
  assert.match(js, /if\(noticeTimer\)clearTimeout\(noticeTimer\)/);
  assert.match(js, /Session expired/);
});

test('static HTML does not contain duplicate element IDs', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual(duplicates, []);
});

test('company workspace ignores stale tenant responses after a workspace switch', () => {
  assert.match(js, /workspaceContextVersion/);
  assert.match(js, /isCurrentWorkspaceContext\(contextVersion,tenantId\)/);
  assert.match(js, /if\(!isCurrentWorkspaceContext\(contextVersion,tenantId\)\)return/);
  assert.match(js, /shipmentRequestVersion/);
  assert.match(js, /requestVersion!==shipmentRequestVersion/);
});

test('manual upload remains pinned to its original tenant and scopes retry keys by tenant', () => {
  assert.match(js, /const tenantId=selectedTenant,contextVersion=workspaceContextVersion/);
  assert.match(js, /fetch\(`\/api\/v1\/tenants\/\$\{tenantId\}\/uploads`/);
  assert.match(js, /const pendingKey=`\$\{tenantId\}:\$\{fingerprint\}`/);
  assert.match(js, /if\(interrupted\|\|!isCurrentWorkspaceContext\(contextVersion,tenantId\)\)return/);
});
