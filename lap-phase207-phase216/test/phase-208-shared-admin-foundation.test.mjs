import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

function runBrowserModule(source, additions = {}) {
  const listeners = new Map();
  const window = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
    ...additions.window
  };
  const context = {window, document: additions.document ?? {}, location: additions.location ?? {hash: ''}, history: additions.history ?? {replaceState() {}}, decodeURIComponent, Set, Object, String, Map};
  vm.runInNewContext(source, context);
  return {window, listeners, context};
}

test('platform error catalogue converts known database codes into safe user messages', async () => {
  const {window} = runBrowserModule(await read('public/admin/errors.js'));
  assert.match(window.LapAdminErrors.describe('ACTIVE_PROSPECT_CONSENT_REQUIRED'), /consent/i);
  assert.match(window.LapAdminErrors.describe('DEMO_LEGAL_HOLD_BLOCKS_CONVERSION'), /legal hold/i);
  assert.match(window.LapAdminErrors.describe('SOME_UNKNOWN_INTERNAL_CODE'), /could not be completed/i);
  assert.equal(window.LapAdminErrors.has('PLATFORM_CHANGE_REASON_REQUIRED'), true);
});

test('shared admin UI writes status as text and restores busy controls', async () => {
  const {window} = runBrowserModule(await read('public/admin/ui.js'));
  const attrs = {};
  const status = {textContent: '', dataset: {}, setAttribute: (key, value) => { attrs[key] = value; }};
  window.LapAdminUI.setStatus(status, '<unsafe>', 'error');
  assert.equal(status.textContent, '<unsafe>');
  assert.equal(attrs.role, 'alert');
  assert.equal(status.dataset.status, 'error');
  const button = {textContent: 'Save', dataset: {}, disabled: false, setAttribute() {}, removeAttribute() {}};
  window.LapAdminUI.setBusy(button, true, 'Saving…');
  assert.equal(button.disabled, true);
  window.LapAdminUI.setBusy(button, false);
  assert.equal(button.textContent, 'Save');
  assert.equal(button.disabled, false);
});

test('admin router accepts only known routes and restores hash navigation', async () => {
  let hash = '#overview';
  let hashListener;
  const location = {};
  Object.defineProperty(location, 'hash', {get: () => hash, set: value => { hash = value; }});
  const history = {replaceState: (_a, _b, value) => { hash = value; }};
  const {window, listeners} = runBrowserModule(await read('public/admin/router.js'), {location, history});
  const visited = [];
  window.LapAdminRouter.attach(route => visited.push(route));
  window.LapAdminRouter.navigate('demos');
  assert.equal(location.hash, '#demos');
  hashListener = listeners.get('hashchange');
  hash = '#companies';
  hashListener();
  assert.deepEqual(visited, ['overview', 'companies']);
  window.LapAdminRouter.navigate('not-a-route');
  assert.equal(location.hash, '#overview');
});

test('admin shared modules load before the platform application and are served explicitly', async () => {
  const html = await read('public/admin.html');
  const server = await read('src/server.mjs');
  const admin = await read('public/admin.js');
  const errors = html.indexOf('/admin/errors.js');
  const ui = html.indexOf('/admin/ui.js');
  const router = html.indexOf('/admin/router.js');
  const app = html.indexOf('/admin.js');
  assert.ok(errors >= 0 && errors < ui && ui < router && router < app);
  for (const path of ['/admin/errors.js', '/admin/ui.js', '/admin/router.js']) assert.ok(server.includes(path));
  assert.match(admin, /LapAdminErrors\?\.describe/);
  assert.match(admin, /LapAdminRouter\?\.attach/);
});
