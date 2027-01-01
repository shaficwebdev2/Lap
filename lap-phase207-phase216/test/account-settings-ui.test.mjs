import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('employees cannot change their own passwords; company administrators use audited reset controls', async () => {
  const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
  const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="account-settings"|account-password-form|invite-password-form/);
  assert.doesNotMatch(js, /changeOwnPassword|current-account-password|setInvitedPassword|detectInviteLink/);
  assert.match(js, /password-reset/);
  assert.match(js, /data-reset-password/);
  assert.match(js, /staff-password/);
  assert.match(js, /Hand the credentials to the employee manually/);
});
