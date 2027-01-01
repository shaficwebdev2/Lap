import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuditCsv,createAuditPdf} from '../src/core/audit-export.mjs';

test('audit CSV quotes commas, quotes, newlines and includes a UTF-8 BOM',()=>{
 const csv=createAuditCsv([{created_at:'now',action:'shipment.approved',reason:'Checked, signed "copy"\nverified'}]);assert.ok(csv.startsWith('\uFEFF'));assert.match(csv,/"Checked, signed ""copy""\nverified"/);
});
test('audit PDF emits a multi-page PDF for large audit histories',()=>{
 const rows=Array.from({length:100},(_,i)=>({created_at:'2026-12-12',action:`action-${i}`,actor_email:'admin@example.com',object_type:'shipment',object_id:String(i),reason:'Reviewed'}));
 const pdf=createAuditPdf(rows);const text=pdf.toString('binary');assert.ok(text.startsWith('%PDF-1.4'));assert.match(text,/\/Count 6/);assert.ok(text.endsWith('%%EOF'));
});
test('audit PDF safely replaces unsupported Unicode in standard Helvetica output',()=>{
 const pdf=createAuditPdf([{action:'shipment.✓ approved',reason:'Revisé'}]);const text=pdf.toString('binary');assert.ok(text.includes('shipment.? approved'));assert.ok(text.includes('Revise'));
});

test('audit CSV neutralizes spreadsheet formulas in untrusted audit text',()=>{
 const csv=createAuditCsv([{reason:'=HYPERLINK(\"https://attacker.example\")'}]);assert.match(csv, /\"'=HYPERLINK/);
});
