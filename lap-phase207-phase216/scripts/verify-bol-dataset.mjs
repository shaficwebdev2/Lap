import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { extractPdfPages } from '../src/document-processing/pdf-text.mjs';
import { extractBillOfLadingFields } from '../src/document-processing/bill-of-lading-extractor.mjs';

const root = process.env.LOGISTICS_TEST_DATASET_DIR;
if (!root) throw new Error('LOGISTICS_TEST_DATASET_DIR_REQUIRED');

const cases = [
  {
    folder: '01_master_bills_of_lading', file: 'MBL_cargolint_bl_01_ocean.pdf',
    expected: {
      bill_of_lading_number: 'MAEU 2026 HKG 04517', shipper: 'Oceanic Trading Co., Ltd.',
      consignee: 'Atlantic Freight Solutions Inc.', notify_party: 'Atlantic Freight Solutions Inc.',
      vessel_name: 'MAERSK EDMONTON', voyage_number: '026E', port_of_loading: 'Hong Kong, HK',
      port_of_discharge: 'Newark, NJ, USA', place_of_delivery: 'Newark, NJ, USA',
      container_numbers: ['MSCU 7234567'], package_count: '30', package_type: 'Cartons',
      goods_description: 'Stainless Steel Fasteners\n(Bolts, Nuts, Washers)', gross_weight: '198.0 KG', measurement: '0.85 CBM',
      bill_of_lading_type: null,
    },
  },
  {
    folder: '02_house_bills_of_lading', file: 'HBL_cargolint_bl_02_house.pdf',
    expected: {
      bill_of_lading_number: 'GLP-HBL-2026-02189', bill_of_lading_type: 'house',
      shipper: 'Shenzhen Quick Electronics Co.', consignee: 'To Order of Shipper',
      notify_party: 'TechWorld Distribution Inc.', vessel_name: 'COSCO SHANGHAI', voyage_number: '0118W',
      port_of_loading: 'Shekou, Shenzhen, China', port_of_discharge: 'Los Angeles, CA, USA',
      container_numbers: ['CSLU 4418823'], package_count: '45', package_type: 'Cartons',
      goods_description: 'Consumer Electronics Accessories\n(USB Cables, Adapters, Chargers)',
      gross_weight: '312.5 KG', measurement: '2.10 CBM',
    },
  },
  {
    folder: '02_house_bills_of_lading', file: 'HBL_tradeguard_sample_bill_of_lading.pdf',
    expected: {
      bill_of_lading_number: 'MAEU-BL-2026-789012', shipper: 'Rajesh Kumar Exports Pvt Ltd, 12 Marine Drive, Mumbai 400001, India',
      consignee: 'To the Order of Barclays Bank PLC', notify_party: 'GlobalTech Industries Ltd, 45 Canary Wharf, London E14 5AH, UK',
      vessel_name: 'MV Maersk Sealand', port_of_loading: 'Nhava Sheva (JNPT), Mumbai, India',
      port_of_discharge: 'Port of Hamburg, Germany', container_numbers: ['MAEU-4578901'],
      package_count: '5,000', package_type: 'bags',
      goods_description: 'Premium Organic Basmati Rice\nGrade A, 10kg bags', gross_weight: '50,000 KG',
      bill_of_lading_type: null,
    },
  },
];

const summary = [];
for (const item of cases) {
  const filePath = path.join(root, item.folder, item.file);
  const bytes = fs.readFileSync(filePath);
  const [digital, layout] = await Promise.all([
    extractPdfPages(bytes), extractPdfPages(bytes, { layout: true }),
  ]);
  const result = extractBillOfLadingFields({ pages: digital.pages, layoutPages: layout.pages, ocrEngine: 'poppler_pdftotext' });
  const actual = Object.fromEntries(result.fields.map((field) => [field.field_name, field.value_json]));
  for (const [field, expected] of Object.entries(item.expected)) {
    assert.deepEqual(actual[field], expected, `${item.file}: ${field}`);
  }
  for (const field of result.fields.filter((candidate) => candidate.field_state === 'present')) {
    assert.ok(result.evidence.some((e) => e.field_name === field.field_name), `${item.file}: evidence missing for ${field.field_name}`);
  }
  assert.ok(result.fields.every((field) => field.review_required && field.confidence_status === 'uncalibrated' && field.extraction_confidence === null));
  summary.push({ file: item.file, pages: digital.pages.length, fieldsChecked: Object.keys(item.expected).length, presentFields: result.fields.filter((field) => field.field_state === 'present').length, evidenceRecords: result.evidence.length, outcome: 'PASS' });
}
console.log(JSON.stringify({ dataset: path.basename(path.resolve(root)), documents: summary.length, cases: summary }, null, 2));
