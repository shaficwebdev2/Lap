import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
test('company workspace has dedicated operational navigation, overview and inbox surfaces',async()=>{
 const html=await readFile(new URL('../public/review.html',import.meta.url),'utf8');const js=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
 for(const view of ['overview','inbox','shipments','review','missing_information','exceptions','outputs','reports','team'])assert.match(html,new RegExp(`data-company-view="${view}"`));
 assert.match(html,/id="company-overview-content"/);assert.match(html,/id="company-inbox-content"/);assert.match(html,/id="workspace-grid"/);
 assert.match(js,/async function loadOverview/);assert.match(js,/async function loadInbox/);assert.match(js,/async function setCompanyView/);
 assert.match(js,/review\/queue\?page=1&page_size=1/);assert.match(js,/\/inbox\?\$\{params\}/);
});
test('company Outputs workspace is a generated-file register with permission-aware downloads only',async()=>{
 const js=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
 assert.match(js,/async function loadOutputRegister/);
 assert.match(js,/\/api\/v1\/tenants\/\$\{selectedTenant\}\/outputs\?page=\$\{outputPage\}&page_size=25/);
 assert.match(js,/data-output-download/);
 assert.match(js,/outputs\.download/);
 assert.doesNotMatch(js,/open-output-profiles|output-profile\/change-requests|output-profile\/xsd/);
 assert.match(js,/if\(view==='outputs'\)\{outputPage=1;return loadOutputRegister\(\);\}/);
});

test('company intake inbox exposes safe links to every shipment associated with a received document',async()=>{
 const js=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
 assert.match(js,/data-inbox-shipment/);
 assert.match(js,/openShipment\(button\.dataset\.inboxShipment\)/);
 assert.match(js,/shipment_ids\?\?\[\]/);
});

test('company workspace directs all intake-channel configuration to platform administration',async()=>{
 const js=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
 const html=await readFile(new URL('../public/review.html',import.meta.url),'utf8');
 assert.doesNotMatch(js,/api\/v1\/tenants\/\$\{selectedTenant\}\/integrations/);
 assert.doesNotMatch(html,/data-company-view=\"integrations\"/);
});

test('company audit workspace paginates through the complete filtered audit history',async()=>{
 const js=await readFile(new URL('../public/review.js',import.meta.url),'utf8');
 assert.match(js,/auditPage = 1/);
 assert.match(js,/params\.set\('page',String\(auditPage\)\)/);
 assert.match(js,/data\.has_more/);
 assert.match(js,/auditPage\+\+;showAuditPanel/);
 assert.match(js,/auditPage=1;showAuditPanel/);
 assert.match(js,/auditPage<100/);
 assert.match(js,/Display limit reached; narrow filters/);
});
