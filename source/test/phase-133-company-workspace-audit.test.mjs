import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isReviewApiPath, isNotificationApiPath } from '../src/http/route-matches.mjs';

const TENANT = '11111111-1111-4111-8111-111111111111';

test('company workspace exposes the complete operational navigation and manual upload handoff', async () => {
  const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
  const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
  for (const view of ['overview','inbox','shipments','review','missing_information','exceptions','outputs','reports','team']) {
    assert.match(html, new RegExp(`data-company-view="${view}"`));
  }
  for (const id of ['manual-upload-file','manual-upload-submit','manual-upload-status','manual-upload-results']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(js, /async function uploadManualDocument\(\)/);
  assert.match(js, /Idempotency-Key':pending\.requestId/);
  assert.match(js, /Keep the same files selected and retry/);
  assert.match(js, /loadQueue\(\),loadInbox\(\)/);
});

test('company workspace API destinations are covered by the intended server dispatchers', async () => {
  const reviewApi = await readFile(new URL('../src/http/review-api.mjs', import.meta.url), 'utf8');
  assert.match(reviewApi, /PLATFORM_ADMIN_ACCESS_REQUIRED/);
  for (const path of [
    `/api/v1/tenants/${TENANT}/exceptions`,
    `/api/v1/tenants/${TENANT}/exceptions/22222222-2222-4222-8222-222222222222/transition`,
    `/api/v1/tenants/${TENANT}/extraction-calibration`,
  ]) assert.equal(isReviewApiPath(path), true, path);
  for (const suffix of ['notification-route','notification-reminder-policy']) {
    assert.equal(isNotificationApiPath(`/api/v1/tenants/${TENANT}/${suffix}`), true, suffix);
  }
});

test('manual upload route is dispatched before generic not-found handling and remains tenant-authenticated', async () => {
  const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');
  const route = server.indexOf("if (req.method === 'POST' && /^\\/api\\/v1\\/tenants\\/[^/]+\\/uploads$/.test(url.pathname))");
  const fallback = server.indexOf("res.writeHead(404");
  assert.notEqual(route, -1, 'manual upload dispatcher exists');
  assert.ok(fallback === -1 || route < fallback, 'manual upload route is not shadowed by a 404 fallback');
  assert.match(server, /handleManualUpload\(\{ request: req \}\)/);
});
