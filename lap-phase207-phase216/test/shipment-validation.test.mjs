import test from 'node:test';
import assert from 'node:assert/strict';
import { validateShipmentRevision } from '../src/core/shipment-validation.mjs';

const base = { bill_of_lading_number:'ABC123', consignee:'Buyer Ltd', package_count:'120', gross_weight:'1.25 MT', dates:{sailing:'2026-01-02'}, containers:['MSCU1234567'] };
test('required fields block missing values and report only configured fields',()=>{
  const result=validateShipmentRevision({canonicalData:{},rules:[{field_name:'bill_of_lading_number',rule_code:'required',severity:'blocker'},{field_name:'consignee',rule_code:'required',severity:'warning'}],linkedDocumentCount:1});
  assert.equal(result.status,'blocked');assert.equal(result.blocker_count,1);assert.equal(result.warning_count,1);assert.deepEqual(result.issues.map(x=>x.field_name),['bill_of_lading_number','consignee']);
});
test('valid positive package count and unit-aware weight pass',()=>{
  const result=validateShipmentRevision({canonicalData:base,rules:[{field_name:'package_count',rule_code:'package_count_positive'},{field_name:'gross_weight',rule_code:'weight_positive'},{field_name:'dates.sailing',rule_code:'date_iso'}],linkedDocumentCount:2});
  assert.equal(result.status,'passed');assert.equal(result.issue_count,0);
});
test('rejects invalid date, negative weight and non-integer package count',()=>{
  const result=validateShipmentRevision({canonicalData:{date:'2026-02-31',weight:'-1 kg',packages:'1.5'},rules:[{field_name:'date',rule_code:'date_iso'},{field_name:'weight',rule_code:'weight_positive'},{field_name:'packages',rule_code:'integer'}],linkedDocumentCount:1});
  assert.equal(result.blocker_count,3);assert.deepEqual(result.issues.map(x=>x.code),['DATE_NOT_ISO','WEIGHT_NOT_POSITIVE','FIELD_NOT_INTEGER']);
});
test('open blocker conflicts block; warning conflicts require review',()=>{
  const result=validateShipmentRevision({canonicalData:base,rules:[],linkedDocumentCount:1,openConflicts:[{id:'c1',status:'open',severity:'blocker',field_name:'gross_weight'},{id:'c2',status:'open',severity:'warning',field_name:'consignee'}]});
  assert.equal(result.status,'blocked');assert.equal(result.blocker_count,1);assert.equal(result.warning_count,1);
});
test('no source documents always blocks approval readiness',()=>{
  const result=validateShipmentRevision({canonicalData:base,rules:[],linkedDocumentCount:0});
  assert.equal(result.status,'blocked');assert.equal(result.issues[0].code,'SHIPMENT_HAS_NO_SOURCE_DOCUMENTS');
});
test('rejects unsafe rule patterns and excessive rule counts',()=>{
  assert.throws(()=>validateShipmentRevision({canonicalData:{...base,x:'value'},rules:[{field_name:'x',rule_code:'pattern',params:{pattern:'['}}],linkedDocumentCount:1}),/INVALID_VALIDATION_PATTERN/);
  assert.throws(()=>validateShipmentRevision({canonicalData:base,rules:Array(501).fill({field_name:'x',rule_code:'required'}),linkedDocumentCount:1}),/VALIDATION_RULE_LIMIT_EXCEEDED/);
});

test('versioned validation profiles can enforce strict bill-of-lading identifiers',()=>{
 const valid=validateShipmentRevision({canonicalData:{master_bill_number:'MBL-12345',house_bill_number:'HBL-98765'},rules:[{field_name:'master_bill_number',rule_code:'identifier'},{field_name:'house_bill_number',rule_code:'identifier'}],linkedDocumentCount:2});
 assert.equal(valid.blocker_count,0);
 const invalid=validateShipmentRevision({canonicalData:{master_bill_number:'<script>'},rules:[{field_name:'master_bill_number',rule_code:'identifier'}],linkedDocumentCount:2});
 assert.equal(invalid.blocker_count,1);assert.equal(invalid.issues[0].code,'IDENTIFIER_FORMAT_INVALID');
});
