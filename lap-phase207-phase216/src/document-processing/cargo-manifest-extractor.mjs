const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const number = (value) => {
  if (value == null) return null;
  const normalized = String(value).replace(/,/g, '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1e12 ? parsed : null;
};
const evidence = (pageNumber, sourceText) => ({ pageNumber, sourceText: clean(sourceText).slice(0, 4000), pageConfidence: null });
const field = (name, value, source, risk = 'high') => ({
  field_name: name, candidate_index: 1, value_json: value ?? null,
  field_state: value == null || value === '' ? 'missing' : 'present',
  ocr_confidence: null, extraction_confidence: null, confidence_status: 'uncalibrated', calibration_version: null,
  reason_codes: [value == null || value === '' ? 'FIELD_LABEL_NOT_FOUND' : 'DETERMINISTIC_MANIFEST_LAYOUT_MATCH'],
  validation_status: 'not_evaluated', conflict_status: 'none', risk_level: risk, review_required: true,
  _evidence: Array.isArray(source) ? source : (source ? [source] : []),
});

function parseHeader(pages) {
  const all = pages.map(p => ({ pageNumber: Number(p.pageNumber), lines: String(p.text ?? '').split(/\r?\n/) }));
  const first = all.find(p => p.lines.some(x => /OUTWARD\s+FOREIGN\s+CARGO\s+MANIFEST/i.test(x))) ?? all[0];
  const lines = first?.lines ?? [];
  const shipLineIndex = lines.findIndex(x => /1\.\s*Name of ship/i.test(x));
  const shipLine = shipLineIndex >= 0 ? clean(lines.slice(shipLineIndex + 1, shipLineIndex + 4).map(x => x.trim()).find(x => /^[A-Z0-9][A-Z0-9 .-]{2,}$/i.test(x) && !/^(?:3\.|4\.|5\.|6\.)/.test(x)) ?? '').replace(/\s+\d+$/, '') : '';
  const voyage = shipLine.match(/\b([A-Z]{2,5}\d{4,}[A-Z]?)\b/)?.[1] ?? null;
  const shipName = shipLine.replace(/\s+[A-Z]{2,5}\d{4,}[A-Z]?\b/, '') || shipLine;
  let loading = null, discharge = null, destination = null, sailingDate = null;
  for (const line of lines) {
    const date = line.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (date && !sailingDate) sailingDate = date[1];
    const ports = [...line.matchAll(/\b([A-Z]{2}-[A-Z][A-Z0-9-]{1,})\b/g)].map(x => x[1]);
    if (ports.length >= 2 && !loading) { loading = ports[0]; discharge = ports[1]; destination = ports[2] ?? ports[1]; }
  }
  const pageSource = evidence(first?.pageNumber ?? 1, lines.slice(Math.max(0, shipLineIndex), Math.max(0, shipLineIndex) + 7).join('\n'));
  return { shipName: shipName || null, voyage, loading, discharge, destination, sailingDate, source: pageSource };
}

function findRecordStarts(lines) {
  const starts = [];
  for (let i = 0; i < lines.length; i++) {
    // The manifest B/L column is a fixed-width column. Require a shipper row and
    // the following marks column so incidental IDs in descriptions are ignored.
    const match = lines[i].match(/^(.{0,180}?)\s{2,}([A-Z]{2,5}\d{6,})\s{2,}\(MN\)/);
    if (match && /^\s*1\)/.test(lines[i])) starts.push({ index: i, billNumber: match[2], shipperInline: clean(match[1].replace(/^\s*1\)\s*/, '')) });
  }
  return starts;
}

function parseParty(blockLines, marker) {
  const values = [];
  let active = false;
  for (const line of blockLines) {
    const left = line.slice(0, 72).trimEnd();
    const start = left.match(new RegExp(`^\\s*${marker}\\)\\s*(.*)$`, 'i'));
    if (start) { active = true; if (clean(start[1])) values.push(clean(start[1])); continue; }
    if (/^\s*[123]\)\s*/.test(left)) { if (marker === '2' || marker === '3') active = false; }
    if (active && left.trim() && !/^\s*\(CN\)/i.test(left)) values.push(clean(left));
  }
  return values.length ? clean(values.join(' ')) : null;
}

function parseRecord(lines, start, end, pageNumber) {
  const block = lines.slice(start.index, end).filter(Boolean);
  const first = lines[start.index] ?? '';
  const firstMatch = first.match(/^(.{0,180}?)\s{2,}([A-Z]{2,5}\d{6,})\s{2,}\(MN\)\s*(.*)$/);
  const beforeGross = (firstMatch?.[3] ?? '').split(/\s+1\)\s*/)[0];
  const packageMatches = [...beforeGross.matchAll(/\b([\d,]+)\s+(BALE|BALES|CARTON|CARTONS|PACKAGE|PACKAGES|BOX|BOXES|PALLET|PALLETS|PIECE|PIECES|BAG|BAGS|DRUM|DRUMS|CASE|CASES|ROLL|ROLLS|CRATE|CRATES)\b/ig)];
  const packageMatch = packageMatches.at(-1);
  const packageCount = packageMatch ? number(packageMatch[1]) : null;
  const packageKind = packageMatch ? packageMatch[2].toLowerCase().replace(/s$/, '') : null;
  const grossMatch = first.match(/\b1\)\s*([\d,]+(?:\.\d+)?)\s*KGS?\b/i);
  const volumeMatch = first.match(/\b2\)\s*([\d,]+(?:\.\d+)?)\s*CBM\b/i);
  const containers = [];
  for (const line of block) {
    const m = line.match(/\(CN\)\s*([A-Z]{4}\s*\d{7})/i);
    if (m) containers.push(m[1].replace(/\s+/g, '').toUpperCase());
  }
  const uniqueContainers = [...new Set(containers)];
  const sourceText = block.join('\n');
  return {
    bill_of_lading_number: start.billNumber,
    shipper: start.shipperInline || parseParty(block, '1'),
    consignee: parseParty(block, '2'),
    notify_party: parseParty(block, '3'),
    package_count: packageCount,
    package_kind: packageKind,
    gross_weight_kg: grossMatch ? number(grossMatch[1]) : null,
    measurement_cbm: volumeMatch ? number(volumeMatch[1]) : null,
    container_numbers: uniqueContainers,
    container_count: uniqueContainers.length,
    page_number: pageNumber,
    source_text: sourceText.slice(0, 4000),
  };
}

export function extractCargoManifestFields({ pages, ocrEngine = null }) {
  if (!Array.isArray(pages) || !pages.length) throw new Error('FIELD_EXTRACTION_PAGES_REQUIRED');
  const header = parseHeader(pages);
  const entries = [];
  for (const page of pages) {
    const pageNumber = Number(page.pageNumber);
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) continue;
    const lines = String(page.text ?? '').split(/\r?\n/);
    const starts = findRecordStarts(lines);
    for (let i = 0; i < starts.length; i++) entries.push(parseRecord(lines, starts[i], starts[i + 1]?.index ?? lines.length, pageNumber));
  }
  const duplicateBills = entries.map(x => x.bill_of_lading_number).filter((x, i, a) => a.indexOf(x) !== i);
  const fields = [
    field('manifest_vessel_name', header.shipName, header.source, 'critical'),
    field('manifest_voyage_number', header.voyage, header.source, 'critical'),
    field('manifest_port_of_loading', header.loading, header.source, 'critical'),
    field('manifest_port_of_discharge', header.discharge, header.source, 'critical'),
    field('manifest_final_destination', header.destination, header.source, 'high'),
    field('manifest_sailing_date', header.sailingDate, header.source, 'high'),
    field('manifest_bill_entries', entries.length ? entries : null, entries.length ? entries.map(x => evidence(x.page_number, x.source_text)) : null, 'critical'),
    field('manifest_duplicate_bill_numbers', duplicateBills.length ? [...new Set(duplicateBills)] : null, duplicateBills.length ? evidence(entries.find(x => duplicateBills.includes(x.bill_of_lading_number)).page_number, 'Duplicate B/L number detected in manifest') : null, 'critical'),
  ];
  if (duplicateBills.length) {
    const f = fields.find(x => x.field_name === 'manifest_duplicate_bill_numbers');
    f.validation_status = 'warning'; f.reason_codes.push('DUPLICATE_BILL_OF_LADING_NUMBER_REQUIRES_REVIEW');
  }
  const evidenceKind = ocrEngine === 'native_utf8' ? 'native_text' : (ocrEngine && ocrEngine !== 'poppler_pdftotext' ? 'ocr_text' : 'digital_pdf_text');
  const evidenceRecords = fields.flatMap(f => f._evidence.map(e => ({ field_name: f.field_name, candidate_index: 1, page_number: e.pageNumber, source_text: e.sourceText, bounding_box: null, table_reference: null, evidence_kind: evidenceKind })));
  const cleanFields = fields.map(({ _evidence, ...f }) => f);
  const totals = {
    bill_entry_count: entries.length,
    total_containers: entries.reduce((sum, x) => sum + x.container_count, 0),
    entries_missing_bill_number: entries.filter(x => !x.bill_of_lading_number).length,
    entries_missing_package_count: entries.filter(x => x.package_count == null).length,
    entries_missing_gross_weight: entries.filter(x => x.gross_weight_kg == null).length,
    duplicate_bill_numbers: [...new Set(duplicateBills)],
    gross_weight_sum_kg: entries.some(x => x.gross_weight_kg != null) ? Number(entries.reduce((sum, x) => sum + (x.gross_weight_kg ?? 0), 0).toFixed(3)) : null,
    completeness_status: 'not_evaluated',
    gross_weight_aggregate_note: 'SUM_OF_EXTRACTED_ENTRY_WEIGHTS_ONLY_NO_SOURCE_MANIFEST_TOTAL_AVAILABLE',
  };
  if (entries.length && (totals.entries_missing_bill_number || totals.entries_missing_package_count || totals.entries_missing_gross_weight || duplicateBills.length)) totals.completeness_status = 'warning';
  else if (entries.length) totals.completeness_status = 'complete_not_accuracy_proof';
  return { schemaVersion: 'cargo-manifest-v1.0.0', fields: cleanFields, evidence: evidenceRecords, totals, requiresHumanReview: true };
}
