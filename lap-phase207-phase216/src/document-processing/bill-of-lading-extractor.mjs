const FIELD_RULES = [
  { name: 'bill_of_lading_number', labels: [/^(?:bill\s+of\s+lading\s*(?:no\.?|number|#)|b\s*\/\s*l\s*(?:no\.?|number|#)|bl\s*(?:no\.?|number|#))\s*[:#\-]?\s*(.*)$/i], risk: 'critical' },
  { name: 'master_bill_number', labels: [/^(?:master\s+(?:bill\s+of\s+lading|b\s*\/\s*l|b\s*l)\s*(?:no\.?|number|#))\s*[:#\-]?\s*(.*)$/i], risk: 'critical' },
  { name: 'house_bill_number', labels: [/^(?:house\s+(?:bill\s+of\s+lading|b\s*\/\s*l|b\s*l)\s*(?:no\.?|number|#))\s*[:#\-]?\s*(.*)$/i], risk: 'critical' },
  { name: 'parent_master_bill_number', labels: [/^(?:master\s+(?:bill\s+of\s+lading|b\s*\/\s*l|b\s*l)\s*(?:no\.?|number|#))\s*[:#\-]?\s*(.*)$/i], risk: 'critical' },
  { name: 'bill_of_lading_type', labels: [], risk: 'critical', special: 'type' },
  { name: 'shipper', labels: [/^(?:shipper|exporter)\s*[:\-]?\s*(.*)$/i], risk: 'critical' },
  { name: 'consignee', labels: [/^consignee\s*[:\-]?\s*(.*)$/i], risk: 'critical' },
  { name: 'notify_party', labels: [/^(?:notify\s+party|notify)\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'vessel_name', labels: [/^(?:vessel(?:\s+name)?|ocean\s+vessel|ship\s+name)\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'voyage_number', labels: [/^voyage(?:\s+(?:no\.?|number))?\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'port_of_loading', labels: [/^(?:port\s+of\s+loading|loading\s+port)\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'place_of_receipt', labels: [/^(?:place\s+of\s+receipt|received\s+at)\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'port_of_discharge', labels: [/^(?:port\s+of\s+discharge|discharge\s+port)\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'place_of_delivery', labels: [/^(?:place\s+of\s+delivery|final\s+destination)\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'container_numbers', labels: [/^(?:container\s*(?:no\.?|number|numbers)|container\s+list|cntr\s+no\.?)\s*[:\-]?\s*(.*)$/i], risk: 'critical', multi: true },
  { name: 'package_count', labels: [/^(?:number\s+of\s+packages|no\.?\s+of\s+packages|packages|total\s+packages|pieces)\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'package_type', labels: [/^(?:kind\s+of\s+packages|package\s+type|packages?\s+type)\s*[:\-]?\s*(.*)$/i], risk: 'normal' },
  { name: 'goods_description', labels: [/^(?:description\s+of\s+goods|description\s+of\s+packages|commodity|goods\s+description)\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'gross_weight', labels: [/^(?:gross\s+weight|total\s+gross\s+weight)(?:\s*\([^)]*\))?\s*[:\-]?\s*(.*)$/i], risk: 'critical' },
  { name: 'net_weight', labels: [/^(?:net\s+weight|total\s+net\s+weight)(?:\s*\([^)]*\))?\s*[:\-]?\s*(.*)$/i], risk: 'high' },
  { name: 'measurement', labels: [/^(?:measurement|volume|total\s+measurement)(?:\s*\([^)]*\))?\s*[:\-]?\s*(.*)$/i], risk: 'normal' },
];

const OTHER_LABELS = [
  /^(?:seal\s+no\.?|seal\s+number)\s*[:\-]?.*$/i,
  /^(?:booking\s+reference|booking\s+no\.?|date\s+of\s+issue|place\s+of\s+issue|date|flag|carrier|freight\s+(?:status|prepaid|collect)|number\s+of\s+originals|number\s+of\s+original\s+b\s*\/\s*ls)\s*[:\-]?.*$/i,
  /^(?:marks\s*(?:&|and)\s*numbers|no\.?\s+of\s+pkgs?|description|packages|gross\s+weight|net\s+weight|measurement)(?:\s*\([^)]*\))?\s*[:\-]?.*$/i,
  /^(?:container\s+no\.?|container\s+number|cntr\s+no\.?|seal\s+no\.?)\s*[:\-]?.*$/i,
];

function cleanValue(value) {
  return String(value ?? '').replace(/\s+/g, ' ').replace(/^[\s:;,#-]+|[\s;]+$/g, '').trim();
}

function normalizeComparable(value) {
  return cleanValue(value).toLocaleLowerCase('en').replace(/[.,;]+$/g, '');
}

function isPlausibleAdjacentValue(line) {
  const value = cleanValue(line);
  if (!value || value.length > 180 || value.split(/\s+/).length > 18 || /:/.test(value)) return false;
  if (/^(?:this document|this bill|the carrier|the shipper|the consignee|subject to|terms and conditions|all details|in witness whereof|declared value|received for shipment|shipped on board)\b/i.test(value)) return false;
  if (/[!?]$/.test(value) || /\.\s+[A-Z]/.test(value)) return false;
  return true;
}

function pageLines(pages) {
  const result = [];
  for (const page of pages ?? []) {
    const pageNumber = Number(page.pageNumber);
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || typeof page.text !== 'string') continue;
    const blocks = Array.isArray(page.blocks) && page.blocks.length
      ? page.blocks.map((block) => ({ text: block.text, boundingBox: block.boundingBox ?? null }))
      : [{ text: page.text, boundingBox: null }];
    const lines = blocks.flatMap((block) => String(block.text ?? '').split(/\r?\n/).map((text) => ({ text: text.trim(), boundingBox: block.boundingBox }))).filter((item) => item.text);
    for (let index = 0; index < lines.length; index++) result.push({ pageNumber, line: lines[index].text, nextLine: lines[index + 1]?.text ?? null, boundingBox: lines[index].boundingBox, nextBoundingBox: lines[index + 1]?.boundingBox ?? null, pageConfidence: Number.isFinite(page.confidence) && page.confidence >= 0 && page.confidence <= 1 ? page.confidence : null });
  }
  return result;
}

function unionBoundingBoxes(a, b) {
  if (!Array.isArray(a)) return Array.isArray(b) ? b : null;
  if (!Array.isArray(b)) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

function isAnyKnownLabel(line) {
  if (!line) return false;
  return FIELD_RULES.some((other) => other.labels?.some((pattern) => pattern.test(line))) || OTHER_LABELS.some((pattern) => pattern.test(line));
}

function extractRule(rule, lines) {
  const matches = [];
  if (rule.special === 'type') {
    const masterLine = lines.find((x) => /^\s*(?:original\s+)?master\s+(?:bill\s+of\s+lading|b\s*\/\s*l)\b(?!\s*(?:no\.?|number|#))/i.test(x.line));
    const houseLine = lines.find((x) => /^\s*(?:original\s+)?house\s+(?:bill\s+of\s+lading|b\s*\/\s*l)\b(?!\s*(?:no\.?|number|#))/i.test(x.line));
    if (masterLine) matches.push({ value: 'master', pageNumber: masterLine.pageNumber, pageConfidence: masterLine.pageConfidence, boundingBox: masterLine.boundingBox, sourceText: masterLine.line });
    if (houseLine) matches.push({ value: 'house', pageNumber: houseLine.pageNumber, pageConfidence: houseLine.pageConfidence, boundingBox: houseLine.boundingBox, sourceText: houseLine.line });
  } else {
    for (let i = 0; i < lines.length; i++) {
      const item = lines[i];
      const matched = rule.labels.map((pattern) => item.line.match(pattern)).find(Boolean);
      if (!matched) continue;
      let value = cleanValue(matched[1]);
      let sourceText = item.line;
      let boundingBox = item.boundingBox;
      if (!value && item.nextLine && !isAnyKnownLabel(item.nextLine) && isPlausibleAdjacentValue(item.nextLine)) {
        value = cleanValue(item.nextLine);
        sourceText = `${item.line}\n${item.nextLine}`;
        boundingBox = unionBoundingBoxes(item.boundingBox, item.nextBoundingBox);
      }
      if (value) matches.push({ value, pageNumber: item.pageNumber, pageConfidence: item.pageConfidence, boundingBox, sourceText });
      else matches.push({ value: null, pageNumber: item.pageNumber, pageConfidence: item.pageConfidence, boundingBox, sourceText: item.line });
    }
  }
  return resultFromMatches(rule, matches);
}

function resultFromMatches(rule, matches) {
  if (!matches.length) return { state: 'missing', candidates: [], evidence: [], conflict: 'none' };
  const valued = matches.filter((item) => item.value);
  if (!valued.length) return { state: 'unreadable', candidates: [], evidence: matches, conflict: 'none' };
  const unique = new Map();
  for (const item of valued) {
    const key = normalizeComparable(item.value);
    if (!unique.has(key)) unique.set(key, item);
  }
  if (rule.multi) {
    const values = [...unique.values()];
    const splitValues = values.flatMap((item) => item.value.split(/[;,\n]+/).map(cleanValue).filter(Boolean));
    const dedupedValues = [...new Map(splitValues.map((value) => [normalizeComparable(value), value])).values()];
    return { state: 'present', candidates: [{ value: dedupedValues, evidence: values }], evidence: values, conflict: 'none' };
  }
  if (unique.size > 1) return { state: 'ambiguous', candidates: [], evidence: valued, conflict: 'possible' };
  const only = [...unique.values()][0];
  return { state: 'present', candidates: [{ value: only.value, evidence: valued }], evidence: valued, conflict: 'none' };
}

function matchAt(line, regex) {
  const match = line.match(regex);
  return match ? { index: match.index, text: match[0] } : null;
}

function extractColumnarTable(layoutPages) {
  const results = {};
  const columnDefinitions = [
    { key: 'container_numbers', patterns: [/container\s+no\.?/i, /container\s+number/i] },
    { key: 'seal', patterns: [/seal\s+no\.?/i, /seal\s+number/i] },
    { key: 'package_count', patterns: [/no\.?\s+of\s+(?:packages|pkgs?)/i, /packages/i] },
    { key: 'goods_description', patterns: [/description(?:\s+of\s+goods)?/i] },
    { key: 'gross_weight', patterns: [/gross\s+weight/i] },
    { key: 'measurement', patterns: [/measurement/i] },
  ];
  for (const page of layoutPages ?? []) {
    if (!Number.isSafeInteger(Number(page.pageNumber)) || Number(page.pageNumber) < 1 || typeof page.text !== 'string') continue;
    const rawLines = page.text.split(/\r?\n/);
    let headerIndex = -1;
    let columns = null;
    let headerLine = '';
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      const found = [];
      for (const def of columnDefinitions) {
        const candidates = def.patterns.map((pattern) => matchAt(line, pattern)).filter(Boolean).sort((a, b) => a.index - b.index);
        if (candidates.length) found.push({ key: def.key, start: candidates[0].index });
      }
      const keys = new Set(found.map((x) => x.key));
      if (keys.has('goods_description') && keys.has('gross_weight') && (keys.has('package_count') || keys.has('container_numbers'))) {
        headerIndex = i; headerLine = line; columns = found.sort((a, b) => a.start - b.start); break;
      }
    }
    if (headerIndex < 0) continue;
    const dedupedColumns = columns.filter((column, index) => index === 0 || column.start > columns[index - 1].start);
    const cells = Object.fromEntries(dedupedColumns.map((column, index) => [column.key, []]));
    const ends = dedupedColumns.map((column, index) => dedupedColumns[index + 1]?.start ?? Number.MAX_SAFE_INTEGER);
    let emptyRows = 0;
    for (let i = headerIndex + 1; i < rawLines.length && i <= headerIndex + 14; i++) {
      const line = rawLines[i];
      if (/^\s*(?:freight\s+(?:prepaid|collect)|clean\s+on\s+board|signed\s+for|shipped\s+on\s+board|total\s+containers)\b/i.test(line)) break;
      const row = dedupedColumns.map((column, index) => {
        let text = line.slice(column.start, ends[index]).trim();
        if (column.key === 'goods_description') {
          text = line.slice(column.start).trim();
          text = text.replace(/\s+\d[\d,.]*\s*(?:kgs?|kilograms?)?(?:\s+\d[\d,.]*\s*(?:cbm|m3|m³))?\s*$/i, '').trim();
        }
        return { key: column.key, text };
      });
      const hasCell = row.some((cell) => cell.text);
      if (!hasCell) {
        if (cells.goods_description?.length || cells.package_count?.length || cells.container_numbers?.length) emptyRows++;
        if (emptyRows >= 2) break;
        continue;
      }
      emptyRows = 0;
      for (const cell of row) {
        if (!cell.text || cell.key === 'seal') continue;
        if (cell.key === 'goods_description' && /^(?:description|gross\s+weight|measurement|packages?)\b/i.test(cell.text)) continue;
        cells[cell.key]?.push({ value: cell.text, pageNumber: Number(page.pageNumber), pageConfidence: page.confidence ?? null, boundingBox: null, sourceText: `${headerLine.trim()}\n${cell.text}` });
      }
    }

    const containerMatches = (cells.container_numbers ?? []).flatMap((item) => {
      const matches = [...item.value.matchAll(/\b[A-Z]{4}[\s-]?\d{7}\b/gi)];
      return matches.map((m) => ({ ...item, value: m[0].replace(/\s+/g, ' ').toUpperCase() }));
    });
    if (containerMatches.length) results.container_numbers = resultFromMatches({ multi: true }, containerMatches);

    const packageMatches = (cells.package_count ?? []).flatMap((item) => {
      const match = item.value.match(/\b(\d[\d,]*)\s+(cartons?|cases?|bags?|packages?|pallets?|boxes?|crates?|pieces?|drums?|bundles?|rolls?)\b/i);
      return match ? [{ ...item, value: `${match[1]} ${match[2]}` }] : [];
    });
    if (packageMatches.length) {
      const counts = packageMatches.map((item) => ({ ...item, value: item.value.match(/\b\d[\d,]*\b/)[0] }));
      const types = packageMatches.map((item) => ({ ...item, value: item.value.replace(/^\d[\d,]*\s+/, '') }));
      results.package_count = resultFromMatches({ multi: false }, counts);
      results.package_type = resultFromMatches({ multi: false }, types);
    }

    const descriptions = (cells.goods_description ?? []).filter((item) =>
      !/^(?:marks|no\.?\s+of|gross\s+weight|measurement|packages?)\b/i.test(item.value)
      && !/^\d[\d,.]*$/.test(item.value)
      && !/^\d[\d,]*\s+(?:cartons?|cases?|bags?|packages?|pallets?|boxes?|crates?|pieces?|drums?|bundles?|rolls?)$/i.test(item.value)
    );
    if (descriptions.length) {
      const unique = [...new Map(descriptions.map((item) => [normalizeComparable(item.value), item])).values()];
      results.goods_description = { state: 'present', candidates: [{ value: unique.map((item) => item.value).join('\n'), evidence: unique }], evidence: unique, conflict: 'none' };
    }

    const weightMatches = (cells.gross_weight ?? []).flatMap((item) => {
      const match = item.value.match(/\b(\d[\d,.]*)\s*(kg|kgs|kilograms?)?\b/i);
      if (!match || !/\d/.test(match[1])) return [];
      const headerUnit = headerLine.match(/gross\s+weight\s*\((kg|kgs|kilograms?)\)/i)?.[1];
      const unit = match[2] ?? headerUnit;
      return unit ? [{ ...item, value: `${match[1]} ${unit.toUpperCase()}` }] : [];
    });
    if (weightMatches.length) results.gross_weight = resultFromMatches({ multi: false }, weightMatches);

    const volumeMatches = (cells.measurement ?? []).flatMap((item) => {
      const match = item.value.match(/\b(\d[\d,.]*)\s*(cbm|m3|m³)?\b/i);
      if (!match || !/\d/.test(match[1])) return [];
      const headerUnit = headerLine.match(/measurement\s*\((cbm|m3|m³)\)/i)?.[1];
      const unit = match[2] ?? headerUnit;
      return unit ? [{ ...item, value: `${match[1]} ${unit.toUpperCase()}` }] : [];
    });
    if (volumeMatches.length) results.measurement = resultFromMatches({ multi: false }, volumeMatches);
  }
  return results;
}

function extractContextualFields(lines, pages) {
  const results = {};
  const allText = (pages ?? []).map((page) => page.text).join('\n');
  const containerMatches = [];
  for (const item of lines) {
    if (!/\bcontainer\b/i.test(item.line)) continue;
    for (const match of item.line.matchAll(/\b[A-Z]{4}[\s-]?\d{7}\b/gi)) {
      containerMatches.push({ value: match[0].replace(/\s+/g, ' ').toUpperCase(), pageNumber: item.pageNumber, pageConfidence: item.pageConfidence, boundingBox: item.boundingBox, sourceText: item.line });
    }
  }
  if (containerMatches.length) results.container_numbers = resultFromMatches({ multi: true }, containerMatches);

  const packageMatches = [];
  for (const item of lines) {
    const match = item.line.match(/\b(\d[\d,]*)\s+(cartons?|cases?|bags?|packages?|pallets?|boxes?|crates?|pieces?|drums?|bundles?|rolls?)\b/i);
    if (match) packageMatches.push({ value: `${match[1]} ${match[2]}`, pageNumber: item.pageNumber, pageConfidence: item.pageConfidence, boundingBox: item.boundingBox, sourceText: item.line });
  }
  if (packageMatches.length) {
    results.package_count = resultFromMatches({ multi: false }, packageMatches.map((item) => ({ ...item, value: item.value.match(/^\d[\d,]*/)[0] })));
    results.package_type = resultFromMatches({ multi: false }, packageMatches.map((item) => ({ ...item, value: item.value.replace(/^\d[\d,]*\s+/, '') })));
  }

  const grossMatches = [];
  for (const item of lines) {
    const match = item.line.match(/(?:gross\s+weight|total\s+gross\s+weight)\s*[:\-]?\s*(\d[\d,.]*)\s*(kg|kgs|kilograms?)?/i);
    if (match && match[2]) grossMatches.push({ value: `${match[1]} ${match[2].toUpperCase()}`, pageNumber: item.pageNumber, pageConfidence: item.pageConfidence, boundingBox: item.boundingBox, sourceText: item.line });
  }
  if (grossMatches.length) results.gross_weight = resultFromMatches({ multi: false }, grossMatches);

  const measurementMatches = [];
  for (const item of lines) {
    const match = item.line.match(/(?:measurement|volume|total\s+measurement)\s*[:\-]?\s*(\d[\d,.]*)\s*(cbm|m3|m³)/i);
    if (match) measurementMatches.push({ value: `${match[1]} ${match[2].toUpperCase()}`, pageNumber: item.pageNumber, pageConfidence: item.pageConfidence, boundingBox: item.boundingBox, sourceText: item.line });
  }
  if (measurementMatches.length) results.measurement = resultFromMatches({ multi: false }, measurementMatches);

  const descriptionHeading = lines.findIndex((item) => /^description\s+of\s+goods\s*:?$/i.test(item.line));
  if (descriptionHeading >= 0) {
    const stop = lines.findIndex((item, index) => index > descriptionHeading && /^(?:container\s+no|seal\s+no|gross\s+weight|packages?)\b/i.test(item.line));
    const section = lines.slice(descriptionHeading + 1, stop > descriptionHeading ? stop : descriptionHeading + 7)
      .filter((item) => !isAnyKnownLabel(item.line) && !/^(?:freight|clean on board|signed for)/i.test(item.line));
    if (section.length) results.goods_description = { state: 'present', candidates: [{ value: section.map((item) => item.line).join('\n'), evidence: section.map((item) => ({ ...item, value: item.line, sourceText: item.line })) }], evidence: section, conflict: 'none' };
  }
  return results;
}

export function extractBillOfLadingFields({ pages, layoutPages = [], ocrEngine = null }) {
  if (!Array.isArray(pages) || pages.length === 0) throw new Error('FIELD_EXTRACTION_PAGES_REQUIRED');
  const lines = pageLines(pages);
  const contextual = extractContextualFields(lines, pages);
  const tabular = extractColumnarTable(layoutPages);
  const specialized = { ...contextual, ...tabular };
  const fields = [];
  const evidence = [];
  const evidenceKind = ocrEngine === 'native_utf8' ? 'native_text' : (ocrEngine && ocrEngine !== 'poppler_pdftotext' ? 'ocr_text' : 'digital_pdf_text');
  for (const rule of FIELD_RULES) {
    const result = specialized[rule.name] ?? extractRule(rule, lines);
    const pageScores = result.evidence.map((item) => item.pageConfidence).filter((score) => score !== null && score !== undefined && Number.isFinite(score));
    const ocrConfidence = pageScores.length ? Number((pageScores.reduce((a, b) => a + b, 0) / pageScores.length).toFixed(4)) : null;
    const reasons = [];
    if (result.state === 'present') reasons.push('DETERMINISTIC_LABEL_OR_TABLE_MATCH');
    if (result.state === 'missing') reasons.push('FIELD_LABEL_NOT_FOUND');
    if (result.state === 'unreadable') reasons.push('FIELD_LABEL_FOUND_VALUE_UNREADABLE');
    if (result.state === 'ambiguous') reasons.push('MULTIPLE_CONFLICTING_SOURCE_VALUES');
    if (ocrConfidence !== null) reasons.push('OCR_PAGE_CONFIDENCE_PROXY_NOT_FIELD_ACCURACY');
    if (ocrConfidence !== null && ocrConfidence < 0.85) reasons.push('LOW_OCR_PAGE_CONFIDENCE');
    const risk = ocrConfidence !== null && ocrConfidence < 0.70 && rule.risk !== 'normal' ? 'critical' : rule.risk;
    fields.push({
      field_name: rule.name, candidate_index: 1,
      value_json: result.state === 'present' ? result.candidates[0].value : null,
      field_state: result.state, ocr_confidence: ocrConfidence,
      extraction_confidence: null, confidence_status: 'uncalibrated', calibration_version: null,
      reason_codes: reasons, validation_status: 'not_evaluated', conflict_status: result.conflict,
      risk_level: risk, review_required: true,
    });
    for (const item of result.evidence) {
      const sourceText = item.sourceText ?? item.line ?? item.value;
      if (!sourceText?.trim()) continue;
      evidence.push({ field_name: rule.name, candidate_index: 1, page_number: item.pageNumber, source_text: sourceText.slice(0, 4000), bounding_box: item.boundingBox ?? null, table_reference: null, evidence_kind: evidenceKind });
    }
  }
  return { schemaVersion: 'bol-v1.0.0', fields, evidence, requiresHumanReview: true };
}
