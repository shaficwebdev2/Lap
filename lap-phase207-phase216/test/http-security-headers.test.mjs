import test from 'node:test';
import assert from 'node:assert/strict';
import { getStaticSecurityHeaders } from '../src/core/http-security-headers.mjs';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');

test('static application responses use a strict browser security header baseline', () => {
  const headers = getStaticSecurityHeaders();
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['referrer-policy'], 'no-referrer');
  assert.equal(headers['x-frame-options'], 'DENY');
  assert.equal(headers['x-permitted-cross-domain-policies'], 'none');
  assert.equal(headers['x-download-options'], 'noopen');
  assert.match(headers['permissions-policy'], /camera=\(\)/);
  assert.match(headers['permissions-policy'], /microphone=\(\)/);
  assert.match(headers['content-security-policy'], /default-src 'self'/);
  assert.match(headers['content-security-policy'], /object-src 'none'/);
  assert.match(headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(server, /\.\.\.getStaticSecurityHeaders\(\)/);
});

test('security header policy does not enable inline scripts or broad third-party origins', () => {
  const csp = getStaticSecurityHeaders()['content-security-policy'];
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.match(csp, /https:\/\/\*\.supabase\.co/);
});
