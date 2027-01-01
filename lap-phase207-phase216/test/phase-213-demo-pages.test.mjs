import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const migration=await readFile(new URL('../supabase/migrations/20261231160000_phase_213_private_demo_page_previews.sql',import.meta.url),'utf8');
const api=await readFile(new URL('../src/http/platform-demo-documents-api.mjs',import.meta.url),'utf8');
const docker=await readFile(new URL('../Dockerfile',import.meta.url),'utf8');
const server=await readFile(new URL('../src/server.mjs',import.meta.url),'utf8');
const ui=await readFile(new URL('../public/admin.js',import.meta.url),'utf8');

test('demo page preview metadata is private, consent-scoped, bounded and short-lived',()=>{
 assert.match(migration,/platform_demo_document_page_previews/);
 assert.match(migration,/page_number between 1 and 100/);
 assert.match(migration,/unique\(demo_document_id,consent_id,page_number\)/);
 assert.match(migration,/enable row level security/i);
 assert.match(migration,/revoke all .* from anon,authenticated/i);
 assert.match(api,/createSignedUrl\(storageKey,60/);
 assert.match(docker,/poppler-utils/);
 assert.match(api,/Date\.now\(\)\+15\*60\*1000/);
});

test('PDF page requests are explicitly routed and the reviewer uses page navigation rather than an iframe',()=>{
 assert.match(server,/preview\|pages/);
 assert.match(api,/pdfRenderer\(bytes,requested\)/);
 assert.match(ui,/loadDemoReviewPage/);
 assert.match(ui,/demo-page-prev/);
 assert.match(ui,/data-demo-page-jump/);
 assert.doesNotMatch(ui,/<iframe class="document-preview"/);
});


test('human field decisions are form-based and display readable values instead of raw JSON',()=>{
 assert.match(ui,/demo-field-correction-dialog/);
 assert.match(ui,/Not on document/);
 assert.match(ui,/formatDemoFieldValue/);
 assert.doesNotMatch(ui,/JSON\.stringify\(f\.value_json/);
 assert.doesNotMatch(ui,/Enter the corrected value for/);
});
