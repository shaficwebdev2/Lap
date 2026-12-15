import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCargoManifestFields } from '../src/document-processing/cargo-manifest-extractor.mjs';
import { classifyDocument } from '../src/document-processing/classifier.mjs';

const page1 = `OUTWARD FOREIGN CARGO MANIFEST
1.Name of ship                         2.Port where report is made                 Page No.
TSS GLORY VTG12110E                                                              1
3.Nationality of ship 4.Name of master 5a.Port of loading 5b.Port of discharge Final destination Sailing Date
KN SA-JEDDAH YE-ADEN YE-ADEN 2021-12-18
1)SHIPPER 2)CONSIGNEE 3)NOTIFY PARTY B/L. NO. Container No. (CN) No. & Kind of Package
1) ACME EXPORTS                    BOM100326200       (MN) MARK  650 BALE          1) 17,940.000 KGS
2) BUYER LTD
ADDRESS LINE
3) NOTIFY LTD
(CN) PCIU8861556
(CN) PCIU8861557`;

test('classifies outward foreign cargo manifest ahead of bill-of-lading rules', () => {
  assert.equal(classifyDocument(page1).type, 'cargo_manifest');
});

test('extracts manifest header, bill entry, parties, containers and weight', () => {
  const result = extractCargoManifestFields({ pages: [{ pageNumber: 1, text: page1 }] });
  const fields = Object.fromEntries(result.fields.map(x => [x.field_name, x.value_json]));
  assert.equal(fields.manifest_vessel_name, 'TSS GLORY');
  assert.equal(fields.manifest_voyage_number, 'VTG12110E');
  assert.equal(fields.manifest_port_of_loading, 'SA-JEDDAH');
  assert.equal(fields.manifest_port_of_discharge, 'YE-ADEN');
  assert.equal(fields.manifest_sailing_date, '2021-12-18');
  assert.equal(fields.manifest_bill_entries.length, 1);
  assert.equal(fields.manifest_bill_entries[0].bill_of_lading_number, 'BOM100326200');
  assert.equal(fields.manifest_bill_entries[0].consignee, 'BUYER LTD ADDRESS LINE');
  assert.deepEqual(fields.manifest_bill_entries[0].container_numbers, ['PCIU8861556', 'PCIU8861557']);
  assert.equal(fields.manifest_bill_entries[0].gross_weight_kg, 17940);
  assert.equal(result.requiresHumanReview, true);
  assert.equal(result.evidence.filter(x => x.field_name === 'manifest_bill_entries').length, 1);
  assert.equal(result.fields.every(x => x.confidence_status === 'uncalibrated' && x.extraction_confidence === null), true);
});

test('preserves missing container and weight as missing instead of guessing', () => {
  const text = page1.replace(/\(CN\) PCIU8861556\n\(CN\) PCIU8861557/, '');
  const result = extractCargoManifestFields({ pages: [{ pageNumber: 1, text }] });
  const entry = result.fields.find(x => x.field_name === 'manifest_bill_entries').value_json[0];
  assert.deepEqual(entry.container_numbers, []);
  assert.equal(entry.gross_weight_kg, 17940);
});

test('records duplicate bill numbers as a review warning across pages', () => {
  const duplicate = page1.replace('BOM100326200', 'BOM100326200');
  const result = extractCargoManifestFields({ pages: [{ pageNumber: 1, text: duplicate }, { pageNumber: 2, text: duplicate }] });
  const duplicates = result.fields.find(x => x.field_name === 'manifest_duplicate_bill_numbers');
  assert.deepEqual(duplicates.value_json, ['BOM100326200']);
  assert.equal(duplicates.validation_status, 'warning');
  assert.equal(result.totals.bill_entry_count, 2);
  assert.equal(result.evidence.filter(x => x.field_name === 'manifest_bill_entries').length, 2);
});
