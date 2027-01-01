import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const js=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
test('company list requests ignore out-of-order responses within the same tenant',()=>{
  for (const [name,guard] of [['queue','queueRequestVersion'],['inbox','inboxRequestVersion'],['overview','overviewRequestVersion'],['output','outputRequestVersion']]) {
    assert.ok(js.includes(`requestVersion=++${guard}`),`${name} request sequence is incremented`);
    assert.match(js,new RegExp(`requestVersion!==${guard}`),`${name} stale response is discarded`);
  }
});
test('exception, audit and staff workspaces verify tenant context after awaiting API data',()=>{
  assert.match(js,/async function showExceptionQueue\(\)[\s\S]*?isCurrentWorkspaceContext\(contextVersion,tenantId\)/);
  assert.match(js,/async function showAuditPanel\(\)[\s\S]*?isCurrentWorkspaceContext\(contextVersion,tenantId\)/);
  assert.match(js,/async function showStaffPanel\(\)[\s\S]*?isCurrentWorkspaceContext\(contextVersion,tenantId\)/);
});
