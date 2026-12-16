import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPackingListFields } from '../src/document-processing/packing-list-extractor.mjs';
const byName=r=>Object.fromEntries(r.fields.map(f=>[f.field_name,f]));
test('packing list extracts labelled totals and preserves positional rows',()=>{
 const text=`PACKING LIST\nShipper: Oceanic Trading Co., Ltd.\nPacking List No: PL-2026-00451\nDate: February 10, 2026\nConsignee: Atlantic Freight Solutions Inc.\nInvoice Ref: OTC-2026-00451\nP.O. Number: PO-8827743\nCarton No.          Description           Qty (PCS)   Net Weight (KG)      Gross Weight (KG)   Dimensions (CM)\n1-10                Stainless Steel Bolts M10x50\n                                           5,000      85.0                 92.5                40 x 30 x 25\n11-15               Hex Nuts M10 Grade 8.8\n                                         5,000        42.0                 46.0                35 x 25 x 20\nTotal Packages: 30 Cartons\nTotal Net Weight: 179.0 KG\nTotal Gross Weight: 198.0 KG\nTotal Volume: 0.85 CBM\nShipping Marks: OTC/AFS/NWK/PO-8827743\nContainer: MSCU 7234567 (20' GP)`;
 const result=extractPackingListFields({pages:[{pageNumber:1,text}],layoutPages:[{pageNumber:1,text}]}); const f=byName(result);
 assert.equal(f.packing_list_number.value_json,'PL-2026-00451'); assert.equal(f.shipper.value_json,'Oceanic Trading Co., Ltd.');
 assert.equal(f.total_packages.value_json,'30 Cartons'); assert.equal(f.container_number.value_json,'MSCU 7234567');
 assert.equal(f.line_items.value_json.length,2); assert.equal(f.line_items.value_json[0].quantity,5000);
 assert.equal(f.line_items.value_json[0].net_weight_kg,85); assert.equal(f.line_items.value_json[0].gross_weight_kg,92.5);
 assert.equal(f.extraction_confidence,undefined); assert.equal(f.line_items.confidence_status,'uncalibrated');
});
test('packing slip does not fabricate fields absent from source',()=>{
 const text=`PACKING SLIP\nFrom: Bavaria Precision GmbH\nPacking Note No: PN-2026-0093\nDate: January 30, 2026\nShip To: Midwest Auto Parts LLC\nReference Invoice: PI-2026-0093\nPackage No.          Contents              Pieces       Net Wt (KG)          Gross Wt (KG)\nPLT-001              Crankshaft Bearing Sets200         48.0                 55.0\nPLT-002              Piston Ring Kits      250          37.5                 43.0\nTotal Packages: 3 Pallets + 10 Cartons\nTotal Net Weight: 188.0 KG\nTotal Gross Weight: 219.0 KG\nTotal Volume: 1.92 CBM`;
 const f=byName(extractPackingListFields({pages:[{pageNumber:1,text}],layoutPages:[{pageNumber:1,text}]}));
 assert.equal(f.packing_list_number.value_json,'PN-2026-0093'); assert.equal(f.invoice_reference.value_json,'PI-2026-0093');
 assert.equal(f.container_number.field_state,'missing'); assert.equal(f.line_items.value_json.length,2);
});
test('packing list OCR confidence remains separate from calibrated correctness',()=>{
 const text='PACKING LIST\nPacking List No: PL-TEST-01\nTotal Packages: 4 Cartons';
 const f=byName(extractPackingListFields({pages:[{pageNumber:1,text,confidence:0.91}],ocrEngine:'google_document_ai'}));
 assert.equal(f.packing_list_number.ocr_confidence,0.91); assert.equal(f.packing_list_number.extraction_confidence,null); assert.equal(f.packing_list_number.confidence_status,'uncalibrated');
});
test('packing list row-total mismatch is a validation warning, never silently reconciled',()=>{
 const text=`PACKING LIST\nPacking List No: PL-TEST-02\nCarton No. Description Qty Net Weight Gross Weight\n1-2 Steel Parts 10 10.0 12.0 10 x 10 x 10\nTotal Packages: 2 Cartons\nTotal Net Weight: 11.0 KG\nTotal Gross Weight: 12.0 KG`;
 const f=byName(extractPackingListFields({pages:[{pageNumber:1,text}],layoutPages:[{pageNumber:1,text}]}));
 assert.equal(f.line_items.validation_status,'warning'); assert.equal(f.total_net_weight.validation_status,'warning');
 assert.ok(f.line_items.reason_codes.includes('ROW_WEIGHT_SUMS_DIFFER_FROM_PRINTED_TOTALS_REVIEW_REQUIRED'));
});
