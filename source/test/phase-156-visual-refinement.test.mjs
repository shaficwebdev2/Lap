import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const companyCss = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');
const adminCss = await readFile(new URL('../public/admin.css', import.meta.url), 'utf8');

test('Phase 156 company visual refinement preserves responsive and accessible styling', () => {
  assert.match(companyCss, /Lap Phase 156 — company workspace visual-system refinement/);
  assert.match(companyCss, /@media\(max-width:760px\)/);
  assert.match(companyCss, /prefers-reduced-motion:reduce/);
  assert.match(companyCss, /focus-visible/);
});

test('Phase 156 platform visual refinement preserves responsive and accessible styling', () => {
  assert.match(adminCss, /Lap Phase 156 — platform control-plane visual-system refinement/);
  assert.match(adminCss, /@media\(max-width:780px\)/);
  assert.match(adminCss, /prefers-reduced-motion:reduce/);
  assert.match(adminCss, /focus-visible/);
});
