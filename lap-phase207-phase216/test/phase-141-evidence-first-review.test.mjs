import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');

test('field review distinguishes calibrated confidence from OCR confidence', () => {
  assert.match(js, /confidenceLabels=\{high:'High confidence',medium:'Medium confidence',low:'Low confidence',uncalibrated:'Not calibrated'\}/);
  assert.match(js, /Calibrated extraction confidence:/);
  assert.match(js, /OCR confidence:/);
  assert.match(js, /Staff review required/);
});

test('technical extraction diagnostics are collapsed and limited to correction-authorized staff', () => {
  assert.match(js, /tenantPermissions\.has\('review\.correct'\)\?`<details class="field-technical">/);
  assert.match(js, /<summary>Technical extraction details<\/summary>/);
  assert.match(css, /\.field-technical summary/);
});

test('source evidence links navigate to the cited PDF page when the preview is a PDF', () => {
  assert.match(js, /preview\.src=`\$\{base\}#page=\$\{page\}`/);
  assert.match(js, /data-source-page="\$\{escapeHtml\(sourcePage\)\}"/);
});

test('review workspace retains a side-by-side desktop layout and stacked narrow-screen layout', () => {
  assert.match(css, /\.review-layout\{grid-template-columns:minmax\(0,\.95fr\) minmax\(340px,1\.05fr\)/);
  assert.match(css, /@media\(max-width:760px\)\{\.review-layout\{grid-template-columns:minmax\(0,1fr\)\}/);
});
