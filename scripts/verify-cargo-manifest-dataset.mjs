import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extractCargoManifestFields } from '../src/document-processing/cargo-manifest-extractor.mjs';
import { classifyDocument } from '../src/document-processing/classifier.mjs';
import { forEachPdfPageChunk } from '../src/document-processing/pdf-chunking.mjs';
const root = process.env.LOGISTICS_DATASET_DIR;
if (!root) throw new Error('LOGISTICS_DATASET_DIR_REQUIRED');
const rel = '05_cargo_manifests/SISPI_outward_foreign_cargo_manifest_39p.pdf';
const path = `${root}/${rel}`;
const pdfInfo = execFileSync('pdfinfo', [path], { encoding: 'utf8' });
const pageCount = Number(pdfInfo.match(/^Pages:\s+(\d+)/m)?.[1]);
const pages = [];
for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
  const text = execFileSync('pdftotext', ['-f', String(pageNumber), '-l', String(pageNumber), '-layout', '-enc', 'UTF-8', path, '-'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  pages.push({ pageNumber, text, confidence: null });
}
const combined = pages.map(p => p.text).join('\n');
const classification = classifyDocument(combined);
const extracted = extractCargoManifestFields({ pages, ocrEngine: 'poppler_pdftotext' });
const fields = Object.fromEntries(extracted.fields.map(f => [f.field_name, f.value_json]));
const entries = fields.manifest_bill_entries ?? [];
const report = {
  file: rel, pdfPages: pageCount, classification: classification.type,
  vessel: fields.manifest_vessel_name, voyage: fields.manifest_voyage_number,
  loading: fields.manifest_port_of_loading, discharge: fields.manifest_port_of_discharge,
  sailingDate: fields.manifest_sailing_date,
  billEntries: entries.length, totalContainers: extracted.totals.total_containers,
  missingBillNumbers: extracted.totals.entries_missing_bill_number,
  missingPackageCounts: extracted.totals.entries_missing_package_count,
  missingGrossWeights: extracted.totals.entries_missing_gross_weight,
  duplicateBillNumbers: extracted.totals.duplicate_bill_numbers,
  firstEntry: entries[0] ? { bill: entries[0].bill_of_lading_number, shipper: entries[0].shipper, consignee: entries[0].consignee, packageCount: entries[0].package_count, packageKind: entries[0].package_kind, grossWeight: entries[0].gross_weight_kg, containers: entries[0].container_numbers } : null,
  lastEntry: entries.at(-1) ? { bill: entries.at(-1).bill_of_lading_number, shipper: entries.at(-1).shipper, packageCount: entries.at(-1).package_count, grossWeight: entries.at(-1).gross_weight_kg } : null,
  completenessStatus: extracted.totals.completeness_status,
};
const scannedPath = `${root}/05_cargo_manifests/cargo_manifest_port_of_aden_scanned.pdf`;
const scannedInfo = execFileSync('pdfinfo', [scannedPath], { encoding: 'utf8' });
const scannedPages = Number(scannedInfo.match(/^Pages:\s+(\d+)/m)?.[1]);
const chunkRanges = [];
await forEachPdfPageChunk(readFileSync(scannedPath), { pageCount: scannedPages, onChunk: async ({ startPage, endPage, bytes }) => chunkRanges.push({ startPage, endPage, bytes: bytes.length }) });
report.scannedManifest = { pdfPages: scannedPages, onlineOcrChunkRanges: chunkRanges, ocrExecuted: false, note: 'Chunking smoke test only; live OCR requires configured provider credentials.' };
console.log(JSON.stringify(report, null, 2));
if (classification.type !== 'cargo_manifest') throw new Error('CARGO_MANIFEST_CLASSIFICATION_FAILED');
if (entries.length < 50) throw new Error(`CARGO_MANIFEST_ENTRY_COUNT_TOO_LOW:${entries.length}`);
if (entries.some(x => !x.bill_of_lading_number || !/^\w{2,5}\d{6,}$/.test(x.bill_of_lading_number))) throw new Error('CARGO_MANIFEST_BILL_NUMBER_PARSE_FAILED');
if (fields.manifest_vessel_name !== 'TSS GLORY') throw new Error('CARGO_MANIFEST_VESSEL_MISMATCH');
if (fields.manifest_port_of_loading !== 'SA-JEDDAH' || fields.manifest_port_of_discharge !== 'YE-ADEN') throw new Error('CARGO_MANIFEST_PORT_MISMATCH');
if (!entries[0].container_numbers.includes('PCIU8861556')) throw new Error('CARGO_MANIFEST_FIRST_CONTAINER_MISMATCH');
