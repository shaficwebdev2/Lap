import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const [adminHtml, reviewHtml, server, control, observability, prospects, demoDocs, demoProcessing, demoReview, demoRelease, demoUpload, format, outputs] = await Promise.all([
  read('public/admin.html'), read('public/review.html'), read('src/server.mjs'), read('src/http/platform-control-api.mjs'),
  read('src/http/platform-observability-api.mjs'), read('src/http/platform-prospects-api.mjs'), read('src/http/platform-demo-documents-api.mjs'),
  read('src/http/platform-demo-processing-api.mjs'), read('src/http/platform-demo-review-api.mjs'), read('src/http/platform-demo-release-api.mjs'),
  read('src/http/platform-demo-upload-api.mjs'), read('src/http/platform-format-onboarding-api.mjs'), read('src/http/platform-output-profiles-api.mjs'),
]);

test('all eleven private platform-owner modules have distinct pages and navigation entries', () => {
  for (const page of ['overview','companies','prospects','demos','processing','integrations','outputs','reports','access','audit','settings']) {
    assert.match(adminHtml, new RegExp(`id="page-${page}"`), `${page} page`);
    assert.match(adminHtml, new RegExp(`data-page="${page}"`), `${page} navigation`);
  }
});

test('company and platform-owner applications have separate documents and asset routes', () => {
  assert.match(server, /'\/admin': \['public\/admin\.html'/);
  assert.match(server, /'\/review': \['public\/review\.html'/);
  assert.match(server, /'\/admin\.js': \['public\/admin\.js'/);
  assert.match(server, /'\/admin\.css': \['public\/admin\.css'/);
  assert.doesNotMatch(reviewHtml, /href=["']\/admin|location\.(?:href|assign)\(["']\/admin/);
});

test('platform control plane requires authenticated platform role resolution and role-specific privileges', () => {
  assert.match(control, /platform_admin_registry/);
  assert.match(control, /const bootstrap=BOOTSTRAP\(env\)\.has\(user\.id\)/);
  assert.match(control, /if\(!role\) return response\(403/);
  assert.match(control, /\['owner','administrator'\]\.includes\(role\)/);
  assert.match(control, /\['owner','administrator','support'\]\.includes\(role\)/);
});

test('platform data, demo, output and format APIs enforce the platform-admin boundary', () => {
  for (const [name, source] of Object.entries({prospects,demoDocs,demoProcessing,demoReview,demoRelease,demoUpload,format,outputs})) {
    assert.match(source, /isPlatformAdmin\(/, `${name} platform access guard`);
    assert.match(source, /PLATFORM_ADMIN_ACCESS_REQUIRED/, `${name} denial response`);
  }
});

test('platform observability applies role-specific access instead of trusting browser navigation', () => {
  assert.match(observability, /resolvePlatformAdmin\(/);
  assert.match(observability, /access\.role !== 'analyst'/);
  assert.match(observability, /path\.endsWith\('\/processing'\)/);
});
