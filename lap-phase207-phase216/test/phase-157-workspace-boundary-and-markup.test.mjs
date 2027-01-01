import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const reviewJs = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const reviewHtml = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const adminHtml = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');

test('company workspace contains no platform onboarding or tenant configuration surfaces', () => {
  assert.doesNotMatch(reviewHtml, /platform-admin-panel|create-tenant-form|platform-prospect-centre|onboarding-dashboard/);
  assert.doesNotMatch(reviewHtml, /data-company-view=\"settings\"|manage-company|manage-output/);
  assert.doesNotMatch(reviewJs, /\/api\/v1\/platform\//);
  assert.doesNotMatch(reviewJs, /company-configuration|\/onboarding\/|output-profile\/xsd/);
});


test('platform and company workspaces expose accessible labels for search controls', () => {
  assert.match(adminHtml, /id="prospect-query"[^>]*aria-label="Search prospects by company, contact or email"/);
  assert.match(adminHtml, /id="prospect-filter"[^>]*aria-label="Filter prospects by pipeline stage"/);
});

function buttonsOutsideFormsHaveType(html) {
  let formDepth = 0;
  const token = /<form\b[^>]*>|<\/form\s*>|<button\b[^>]*>/gi;
  for (const match of html.matchAll(token)) {
    const tag = match[0];
    if (/^<form\b/i.test(tag)) formDepth++;
    else if (/^<\/form/i.test(tag)) formDepth = Math.max(0, formDepth - 1);
    else if (formDepth === 0 && !/\btype\s*=/.test(tag)) return false;
  }
  return true;
}

test('static navigation and action buttons cannot accidentally submit forms', () => {
  assert.equal(buttonsOutsideFormsHaveType(adminHtml), true);
  assert.equal(buttonsOutsideFormsHaveType(reviewHtml), true);
});
