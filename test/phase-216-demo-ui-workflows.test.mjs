import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const ui=await readFile(new URL('../public/admin.js',import.meta.url),'utf8');
const html=await readFile(new URL('../public/admin.html',import.meta.url),'utf8');

test('demo output mapping uses real CSV/XML forms instead of pasted JSON prompts',()=>{
 assert.match(html,/demo-output-profile-dialog/);
 assert.match(ui,/data-demo-output-row/);
 assert.match(ui,/data-demo-output-move/);
 assert.match(ui,/demo-output-xsd-file/);
 assert.doesNotMatch(ui,/Paste the prospect-approved XML mapping JSON/);
 assert.doesNotMatch(ui,/Name the prospect-approved .* output format/);
});

test('demo creation and lifecycle use date/time controls rather than typed ISO timestamps',()=>{
 assert.match(html,/demo-workspace-expiry/);
 assert.match(html,/type="datetime-local"/);
 assert.match(ui,/openDemoWorkspaceCreation/);
 assert.match(ui,/demo-lifecycle-date/);
 assert.doesNotMatch(ui,/Demo workspace expiry date\/time \(ISO 8601\)/);
});

test('consent withdrawal, typed-name purge and conversion are visible audited workflows',()=>{
 assert.match(html,/demo-purge-confirm-name/);
 assert.match(html,/demo-convert-owner-email/);
 assert.match(ui,/Withdraw prospect consent/);
 assert.match(ui,/platform\/demo-workspaces\/\$\{demoId\}\/purge-preview/);
 assert.match(ui,/owner_email/);
 assert.match(html,/Create pending company/);
 assert.match(ui,/demo-withdraw-consent/);
});
