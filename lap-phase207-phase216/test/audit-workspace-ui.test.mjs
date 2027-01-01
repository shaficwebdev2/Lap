import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const html=await readFile(new URL('../public/review.html',import.meta.url),'utf8');
const js=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
test('company audit workspace is exposed only when audit.read permission is present',()=>{
 assert.match(html,/id="manage-audit"[^>]*hidden/);
 assert.match(js,/manage-audit.*hidden=!tenantPermissions\.has\('audit\.read'\)/);
 assert.match(js,/api\(`\/api\/v1\/tenants\/\$\{tenantId\}\/audit\?/);
 assert.match(js,/const contextVersion=workspaceContextVersion,tenantId=selectedTenant;[\s\S]*?isCurrentWorkspaceContext\(contextVersion,tenantId\)/);
 assert.match(js,/data-audit-export="csv"/);
 assert.match(js,/data-audit-export="pdf"/);
 assert.match(js,/\/audit\/export/);
});
