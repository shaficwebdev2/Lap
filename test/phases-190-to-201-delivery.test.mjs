import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const docs = [
  'PHASE190_FEATURE_CONTRACT_AUDIT.md',
  'PHASE191_UI_UX_AND_ACCESSIBILITY.md',
  'PHASE192_IDENTITY_TENANT_AND_PWA_BOUNDARIES.md',
  'PHASE193_INTAKE_AND_DOCUMENT_CUSTODY.md',
  'PHASE194_SHIPMENT_REVIEW_LIFECYCLE.md',
  'PHASE195_EXCEPTION_AND_RECOVERY.md',
  'PHASE196_OUTPUTS_AND_PROVENANCE.md',
  'PHASE197_TEAM_REPORTS_AND_AUDIT.md',
  'PHASE198_PLATFORM_ONBOARDING.md',
  'PHASE199_INTEGRATION_RELIABILITY.md',
  'PHASE200_SECURITY_AND_OPERATIONS.md',
  'PHASE201_RELEASE_ACCEPTANCE.md',
];

test('Phases 190–201 have individual scope and evidence reports', async () => {
  for (const name of docs) {
    await access(new URL(`../${name}`, import.meta.url));
    const content = await readFile(new URL(`../${name}`, import.meta.url), 'utf8');
    assert.match(content, /^# Phase (19[0-9]|20[01]) —/);
    assert.match(content, /Remaining acceptance|Remaining gates|Required external gates|Release decision/);
  }
  const index = await readFile(new URL('../PHASE190_201_BUILD_AND_ACCEPTANCE_INDEX.md', import.meta.url), 'utf8');
  for (const name of docs) assert.ok(index.includes(name), `${name} missing from index`);
});

test('release acceptance script reports external gates and never claims production certification', async () => {
  const script = await readFile(new URL('../scripts/release-acceptance.mjs', import.meta.url), 'utf8');
  assert.match(script, /Authenticated browser acceptance in two independent tenant accounts/);
  assert.match(script, /Held-out Uganda document benchmark/);
  assert.match(script, /Production acceptance remains blocked/);
  assert.match(script, /values printed|secret/i);
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['release:acceptance'], 'node scripts/release-acceptance.mjs');
});
