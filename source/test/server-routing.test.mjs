import test from 'node:test';
import assert from 'node:assert/strict';
import { isReviewApiPath, isNotificationApiPath } from '../src/http/route-matches.mjs';
import { readFile } from 'node:fs/promises';

const T = '11111111-1111-4111-8111-111111111111';

test('server dispatches review, shipment, exception and calibration endpoints to review API', () => {
  for (const path of [
    '/api/v1/me/tenants',
    `/api/v1/tenants/${T}/review/permissions`,
    `/api/v1/tenants/${T}/review/queue`,
    `/api/v1/tenants/${T}/validation-profile`,
    `/api/v1/tenants/${T}/shipments/22222222-2222-4222-8222-222222222222/review`,
    `/api/v1/tenants/${T}/exceptions`,
    `/api/v1/tenants/${T}/exceptions/22222222-2222-4222-8222-222222222222/transition`,
    `/api/v1/tenants/${T}/extraction-calibration`,
  ]) assert.equal(isReviewApiPath(path), true, path);
});

test('server dispatches both notification settings endpoints to notification API', () => {
  assert.equal(isNotificationApiPath(`/api/v1/tenants/${T}/notification-route`), true);
  assert.equal(isNotificationApiPath(`/api/v1/tenants/${T}/notification-reminder-policy`), true);
  assert.equal(isNotificationApiPath(`/api/v1/platform/tenants/${T}/notification-route`), true);
  assert.equal(isNotificationApiPath(`/api/v1/platform/tenants/${T}/notification-reminder-policy`), true);
});

test('route dispatch rejects malformed tenant identifiers and unrelated paths', () => {
  assert.equal(isReviewApiPath('/api/v1/tenants/not-a-uuid/exceptions'), false);
  assert.equal(isNotificationApiPath('/api/v1/tenants/not-a-uuid/notification-reminder-policy'), false);
  assert.equal(isNotificationApiPath('/api/v1/platform/tenants/not-a-uuid/notification-route'), false);
  assert.equal(isReviewApiPath('/api/v1/platform/tenants'), false);
  assert.equal(isNotificationApiPath(`/api/v1/tenants/${T}/notification-secret`), false);
});

test('main server delegates matching paths to the tested route predicates', async () => {
  const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /import \{ isReviewApiPath, isNotificationApiPath \} from '\.\/http\/route-matches\.mjs'/);
  assert.match(server, /if \(isReviewApiPath\(url\.pathname\)\)/);
  assert.match(server, /if \(isNotificationApiPath\(url\.pathname\)\)/);
});

test('main server dispatches the read-only platform processing console endpoint', async () => {
  const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /url\.pathname === '\/api\/v1\/platform\/processing'/);
  assert.match(server, /handlePlatformObservabilityApi/);
});

test('main server routes platform notification configuration through its dedicated admin API', async () => {
  const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /handlePlatformNotificationApi/);
  assert.ok(server.includes(String.raw`platform\/tenants\/`));
  assert.ok(server.includes('notification-(?:route|reminder-policy)'));
});


test('server dispatches platform validation profile and calibration endpoints to the admin-only API', async () => {
  const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /handlePlatformValidationProfilesApi/);
  assert.ok(server.includes('validation-profiles|extraction-calibration'));
});
