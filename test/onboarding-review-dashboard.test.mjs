import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const admin = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');
const review = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const reviewHtml = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const adminCss = await readFile(new URL('../public/admin.css', import.meta.url), 'utf8');
const reviewCss = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');

test('platform onboarding renders six ordered evidence-led stages with task navigation', () => {
  for (const step of ['company_details','users_and_roles','document_intake','output_formats','sample_validation','customer_acceptance']) {
    assert.ok(admin.includes(step), `missing onboarding stage ${step}`);
  }
  assert.match(admin, /data-step-open/);
  assert.match(admin, /data-step-edit/);
  assert.match(admin, /platform\/tenants\/\$\{state\.companyId\}\/onboarding/);
  assert.match(admin, /evidence_summary/);
  assert.match(admin, /onboarding-step-editor/);
});

test('company review app loads tenant-scoped onboarding state and updates only through guarded API', () => {
  assert.match(reviewHtml, /id="onboarding-dashboard"/);
  assert.match(review, /loadOnboardingDashboard/);
  assert.match(review, /company-settings\.manage|company\.settings\.manage/);
  assert.match(review, /\/api\/v1\/tenants\/\$\{selectedTenant\}\/company-configuration/);
  assert.match(review, /\/api\/v1\/tenants\/\$\{selectedTenant\}\/onboarding/);
  assert.match(review, /data-onboarding-open/);
  assert.match(review, /data-onboarding-progress/);
});

test('shipment review summary shows live counts and preserves original-document/extracted-field split', () => {
  assert.match(review, /review-summary-strip/);
  assert.match(review, /data\.documents\.length/);
  assert.match(review, /data\.extracted_fields/);
  assert.match(review, /renderDocuments\(data\.documents\)/);
  assert.match(review, /fieldGroups/);
  assert.match(review, /data-open-source/);
  assert.match(review, /document-\$\{escapeHtml\(d\.id\)\}/);
});

test('onboarding and review dashboards have responsive layouts', () => {
  assert.match(adminCss, /\.onboarding-guide-card/);
  assert.match(adminCss, /@media\(max-width:650px\)/);
  assert.match(reviewCss, /\.onboarding-home-step/);
  assert.match(reviewCss, /\.review-summary-strip/);
  assert.match(reviewCss, /@media\(max-width:760px\)/);
});
