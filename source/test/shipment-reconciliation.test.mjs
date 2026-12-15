import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileShipmentDocuments } from '../src/document-processing/shipment-reconciliation.mjs';

const f=(field_name,value_json,field_state='present')=>({field_name,value_json,field_state});
const ev=(field_name,source_text='source text')=>({field_name,page_number:1,source_text,evidence_kind:'digital_pdf_text'});

test('exact shared B/L identifier groups documents and preserves evidence',()=>{
 const result=reconcileShipmentDocuments([
  {documentId:'bol-1',tenantId:'t1',documentType:'bill_of_lading',fields:[f('bill_of_lading_number','ABC12345'),f('consignee','Acme Ltd')],evidence:[ev('bill_of_lading_number','B/L No: ABC12345')]},
  {documentId:'do-1',tenantId:'t1',documentType:'delivery_order',fields:[f('bill_of_lading_number','ABC-12345'),f('consignee','Acme Ltd')],evidence:[ev('bill_of_lading_number','B/L No ABC-12345')]},
 ]);
 assert.equal(result.shipments.length,1);
 assert.equal(result.matches.length,1);
 assert.equal(result.matches[0].matchedIdentifiers[0].type,'bill_of_lading_number');
 assert.equal(result.matches[0].matchedIdentifiers[0].evidence.length,2);
 assert.equal(result.diagnostics.autoApproval,false);
});

test('manifest nested B/L entries link an individual B/L without mixing container identifiers',()=>{
 const result=reconcileShipmentDocuments([
  {documentId:'manifest',tenantId:'t1',documentType:'cargo_manifest',fields:[f('manifest_bill_entries',[{bill_of_lading_number:'BOM100326200',container_numbers:['PCIU8861556'],package_count:650,gross_weight_kg:17940,page_number:2,source_text:'BOM100326200 PCIU8861556'}])],evidence:[ev('manifest_bill_entries')]},
  {documentId:'bol',tenantId:'t1',documentType:'bill_of_lading',fields:[f('bill_of_lading_number','BOM100326200'),f('container_numbers',['PCIU8861556'])],evidence:[ev('bill_of_lading_number'),ev('container_numbers')]},
 ]);
 assert.equal(result.shipments.length,1);
 assert.equal(result.matches[0].matchedIdentifiers.length,2);
 assert.deepEqual(result.matches[0].matchedIdentifiers.map(x=>x.type).sort(),['bill_of_lading_number','container_number']);
});

test('cross-document differences are reported only inside an exact-identifier shipment group',()=>{
 const result=reconcileShipmentDocuments([
  {documentId:'bol',tenantId:'t1',fields:[f('bill_of_lading_number','X123'),f('gross_weight','17940 KGS')],evidence:[ev('gross_weight','Gross weight 17,940 KGS')]},
  {documentId:'packing',tenantId:'t1',fields:[f('bill_of_lading_number','X123'),f('total_gross_weight','18,000 KGS')],evidence:[ev('total_gross_weight','Total gross weight 18,000 KGS')]},
  {documentId:'unrelated',tenantId:'t1',fields:[f('bill_of_lading_number','Y987'),f('gross_weight','25000 KGS')],evidence:[ev('gross_weight')]},
 ]);
 assert.equal(result.shipments.length,1);
 assert.ok(result.conflicts.some(x=>x.field==='gross_weight'&&x.documentIds.includes('bol')&&x.documentIds.includes('packing')));
 assert.ok(!result.conflicts.some(x=>x.documentIds.includes('unrelated')));
});

test('different tenants can never be linked even when identifiers are identical',()=>{
 const result=reconcileShipmentDocuments([
  {documentId:'a',tenantId:'tenant-a',fields:[f('bill_of_lading_number','SAME123')]},
  {documentId:'b',tenantId:'tenant-b',fields:[f('bill_of_lading_number','SAME123')]},
 ]);
 assert.equal(result.matches.length,0);
 assert.equal(result.shipments.length,0);
});

test('shared parties and vessel are weak suggestions, never automatic shipment matches',()=>{
 const result=reconcileShipmentDocuments([
  {documentId:'invoice',tenantId:'t1',fields:[f('recipient','ACME LTD'),f('vendor','GLOBAL EXPORTS'),f('vessel_name','MV OCEAN')]},
  {documentId:'packing',tenantId:'t1',fields:[f('consignee','Acme Ltd'),f('shipper','Global Exports'),f('vessel_name','MV Ocean')]},
 ]);
 assert.equal(result.shipments.length,0);
 assert.equal(result.reviewSuggestions.length,1);
 assert.equal(result.reviewSuggestions[0].createsShipmentLink,false);
});

test('documents without shared identifiers are not compared for cross-document conflicts',()=>{
 const result=reconcileShipmentDocuments([
  {documentId:'a',tenantId:'t1',fields:[f('consignee','Acme Ltd')]},
  {documentId:'b',tenantId:'t1',fields:[f('consignee','Other Ltd')]},
 ]);
 assert.equal(result.conflicts.length,0);
});

test('invalid duplicate document IDs are rejected',()=>{
 assert.throws(()=>reconcileShipmentDocuments([{documentId:'same',tenantId:'t1',fields:[]},{documentId:'same',tenantId:'t1',fields:[]}]),/DUPLICATE_DOCUMENT_ID/);
});


test('alternative extracted candidates are excluded from automatic identifier matching',()=>{
 const result=reconcileShipmentDocuments([
  {documentId:'a',tenantId:'t1',fields:[f('bill_of_lading_number','LIKELY123','present')]},
  {documentId:'b',tenantId:'t1',fields:[{...f('bill_of_lading_number','LIKELY123'),candidate_index:2}]},
 ]);
 assert.equal(result.matches.length,0);
 assert.equal(result.shipments.length,0);
});

test('tenant identity is mandatory for reconciliation',()=>{
 assert.throws(()=>reconcileShipmentDocuments([{documentId:'a',fields:[]}]),/TENANT_ID_REQUIRED/);
});

test('unit-aware gross weights and numeric package counts compare without false conflicts',()=>{
 const result=reconcileShipmentDocuments([
  {documentId:'manifest',tenantId:'t1',fields:[f('bill_of_lading_number','BL778899'),f('gross_weight_kg',17940),f('package_count',650),f('package_kind','bale')]},
  {documentId:'bol',tenantId:'t1',fields:[f('bill_of_lading_number','BL778899'),f('gross_weight','17,940 KGS'),f('package_count','650 bales'),f('package_type','bales')]},
 ]);
 assert.equal(result.shipments.length,1);
 assert.equal(result.conflicts.some(x=>x.field==='gross_weight'),false);
 assert.equal(result.conflicts.some(x=>x.field==='package_count'),false);
});

test('one multi-B/L manifest can support multiple shipment groups without bridging them',()=>{
 const docs=[
  {documentId:'manifest-multi',tenantId:'t1',documentType:'cargo_manifest',fields:[f('manifest_bill_entries',[{bill_of_lading_number:'BL-A',page_number:1,source_text:'BL-A'},{bill_of_lading_number:'BL-B',page_number:2,source_text:'BL-B'}])],evidence:[ev('manifest_bill_entries')]},
  {documentId:'bol-a',tenantId:'t1',documentType:'bill_of_lading',fields:[f('bill_of_lading_number','BL-A')],evidence:[ev('bill_of_lading_number')]},
  {documentId:'bol-b',tenantId:'t1',documentType:'bill_of_lading',fields:[f('bill_of_lading_number','BL-B')],evidence:[ev('bill_of_lading_number')]},
 ];
 const result=reconcileShipmentDocuments(docs);
 assert.equal(result.shipments.length,2);
 assert.ok(result.shipments.every(x=>x.documentIds.includes('manifest-multi')));
 assert.ok(result.shipments.some(x=>x.documentIds.includes('bol-a')));
 assert.ok(result.shipments.some(x=>x.documentIds.includes('bol-b')));
});

test('one Master B/L can be parent of multiple distinct House B/L shipments without merging them',()=>{
 const docs=[
  {documentId:'master-doc',tenantId:'t1',documentType:'bill_of_lading',fields:[f('bill_of_lading_type','master'),f('master_bill_number','MBL-1')],evidence:[ev('master_bill_number')]},
  {documentId:'house-doc-1',tenantId:'t1',documentType:'bill_of_lading',fields:[f('bill_of_lading_type','house'),f('house_bill_number','HBL-1'),f('parent_master_bill_number','MBL-1')],evidence:[ev('house_bill_number'),ev('parent_master_bill_number')]},
  {documentId:'house-doc-2',tenantId:'t1',documentType:'bill_of_lading',fields:[f('bill_of_lading_type','house'),f('house_bill_number','HBL-2'),f('parent_master_bill_number','MBL-1')],evidence:[ev('house_bill_number'),ev('parent_master_bill_number')]},
 ];
 const result=reconcileShipmentDocuments(docs);
 assert.equal(result.shipments.length,2);
 assert.ok(result.shipments.every(x=>x.documentIds.includes('master-doc')));
 assert.ok(result.shipments.some(x=>x.documentIds.includes('house-doc-1')));
 assert.ok(result.shipments.some(x=>x.documentIds.includes('house-doc-2')));
 assert.ok(result.shipments.every(x=>x.masterBillDocuments.includes('master-doc')));
});
