import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
const [review, admin, integrationApi, emailWebhook, metaWebhook, workerEntry, intakeWorker, scanner] = await Promise.all([
  read('public/review.js'), read('public/admin.html'), read('src/http/integration-admin-api.mjs'),
  read('src/http/email-webhooks.mjs'), read('src/http/meta-webhook.mjs'), read('src/worker.mjs'), read('src/services/intake-worker.mjs'), read('src/providers/clamav-scanner.mjs'),
]);

test('company workspace cannot configure provider integrations; legacy tenant routes are closed', () => {
  assert.doesNotMatch(review, /api\/v1\/tenants\/\$\{selectedTenant\}\/integrations/);
  assert.doesNotMatch(review, /Connect Gmail with OAuth|Save encrypted connection|WhatsApp Business Cloud API/);
  assert.match(integrationApi, /PLATFORM_ADMIN_ACCESS_REQUIRED/);
  assert.match(integrationApi, /USE_PLATFORM_INTEGRATION_ADMIN/);
});

test('platform integrations page does not expose provider secrets or create a platform-wide credential bypass', () => {
  assert.match(admin, /Provider credentials are never displayed here/);
  assert.match(admin, /Customer workspaces never manage provider credentials/);
  assert.match(admin, /Protected infrastructure settings stay server-managed/);
  assert.doesNotMatch(admin, /value="(?:sk-|eyJ)[^"]{12,}"/);
});

test('provider intake and worker pipeline preserve scanner-required processing gates', () => {
  assert.match(emailWebhook, /intake_receipts|registerGmailMessage|history/i);
  assert.match(metaWebhook, /signature|verify/i);
  assert.match(workerEntry, /REQUIRE_DOCUMENT_SECURITY_SCAN/);
  assert.match(scanner, /clamav|INSTREAM/i);
  assert.match(intakeWorker, /MALWARE_SCANNER_NOT_CONFIGURED/);
});
