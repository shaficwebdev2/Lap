function clean(value) { return String(value ?? '').replace(/\s+/g, ' ').trim().replace(/^[|:;\-–]+|[|:;\-–]+$/g, '').trim(); }

const LABELS = [
  ['delivery_order_number', /d\s*\/\s*o\s*(?:number|no\.?)/i, 'critical'],
  ['issue_date', /(?:issue\s+)?date/i, 'high'],
  ['bill_of_lading_number', /(?:bill\s+of\s+lading|b\s*\/\s*l)\s*(?:number|no\.?)/i, 'critical'],
  ['issued_by', /issued\s+by\s*\(?(?:carrier\s*\/\s*agent)?\)?/i, 'critical'],
  ['release_to_terminal', /\bto\s*(?:\(terminal\s*\/\s*cfs\s*\/\s*warehouse\)|:)/i, 'high'],
  ['vessel_voyage', /vessel\s*\/\s*voyage/i, 'high'],
  ['consignee', /consignee/i, 'critical'],
  ['release_to_party', /release\s+cargo\s+to\s*(?:\(trucker\s*\/\s*party\)|:)/i, 'critical'],
  ['marks_and_numbers', /marks\s*&\s*numbers/i, 'normal'],
  ['number_of_packages', /no\.?\s+of\s+packages/i, 'critical'],
  ['description_of_goods', /description\s+of\s+goods/i, 'high'],
  ['gross_weight', /gross\s+weight/i, 'critical'],
  ['port_of_discharge', /port\s+of\s+discharge/i, 'high'],
  ['place_of_delivery', /place\s+of\s+delivery/i, 'high'],
  ['free_time_or_valid_until', /free\s+time\s*\/\s*valid\s+until/i, 'high'],
  ['authorized_signature_date', /authorized\s+signature\s*&?\s*stamp\s+date/i, 'normal'],
];
const STOP_TEXT = /^(?:an instruction authorizing|please release the above cargo|all freight and terminal charges|this delivery order is valid|delivery order\s*[—-])/i;

function field(name, value, source, risk) {
  const present = value !== null && value !== undefined && value !== '';
  return {
    field_name: name, candidate_index: 1, value_json: present ? value : null,
    field_state: present ? 'present' : 'missing', ocr_confidence: source?.pageConfidence ?? null,
    extraction_confidence: null, confidence_status: 'uncalibrated', calibration_version: null,
    reason_codes: [present ? 'DELIVERY_ORDER_LABEL_MATCH_REQUIRES_HUMAN_CONFIRMATION' : 'FIELD_LABEL_VALUE_NOT_FOUND', ...(source?.pageConfidence == null ? [] : ['OCR_PAGE_CONFIDENCE_PROXY_NOT_FIELD_ACCURACY'])],
    validation_status: 'not_evaluated', conflict_status: 'none', risk_level: risk, review_required: true,
    _evidence: present ? [source] : [],
  };
}

function collectLabelValues(pages) {
  const found = new Map();
  for (const page of pages) {
    const lines = String(page.text ?? '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (STOP_TEXT.test(clean(line))) continue;
      const hits = [];
      for (const [name, regex] of LABELS) {
        if (name === 'issue_date' && /authorized\s+signature|valid\s+until/i.test(line)) continue;
        regex.lastIndex = 0;
        const match = regex.exec(line);
        if (match) hits.push({ name, start: match.index, end: match.index + match[0].length });
      }
      hits.sort((a, b) => a.start - b.start);
      for (let h = 0; h < hits.length; h++) {
        const hit = hits[h];
        const nextStart = hits[h + 1]?.start ?? line.length;
        let value = clean(line.slice(hit.end, nextStart));
        let sourceText = line;
        // A blank label may have its value on the immediately following line. Only
        // accept a short, non-instruction line that contains no other known label.
        if (!value && hits.length === 1 && lines[i + 1]) {
          const nextLine = clean(lines[i + 1]);
          const containsLabel = LABELS.some(([, re]) => re.test(nextLine));
          if (nextLine && !containsLabel && !STOP_TEXT.test(nextLine) && nextLine.length <= 240) {
            value = nextLine;
            sourceText = `${line}\n${lines[i + 1]}`;
          }
        }
        if (!value || STOP_TEXT.test(value) || /^\(?[A-Z][A-Z /&-]{2,}\)?$/.test(value)) continue;
        // Keep the first explicit value; repeated labels are not silently merged.
        if (!found.has(hit.name)) found.set(hit.name, { value, pageNumber: Number(page.pageNumber), sourceText: sourceText.slice(0, 4000), pageConfidence: page.confidence ?? null });
      }
    }
  }
  return found;
}

export function extractDeliveryOrderFields({ pages, ocrEngine = null }) {
  if (!Array.isArray(pages) || !pages.length) throw new Error('FIELD_EXTRACTION_PAGES_REQUIRED');
  const found = collectLabelValues(pages);
  const fields = LABELS.map(([name, , risk]) => {
    const source = found.get(name) ?? null;
    let value = source?.value ?? null;
    if (name === 'gross_weight' && value) value = value.replace(/\s+/g, ' ');
    if (name === 'vessel_voyage' && value) value = value.replace(/\s+/g, ' ');
    return field(name, value, source, risk);
  });
  const containers = [];
  for (const page of pages) {
    for (const match of String(page.text ?? '').matchAll(/\b[A-Z]{4}\s*\d{7}\b/g)) {
      const number = match[0].replace(/\s+/g, '').toUpperCase();
      if (!containers.some(x => x.container_number === number)) containers.push({ container_number: number, page_number: Number(page.pageNumber), source_text: match[0] });
    }
  }
  const containerField = field('container_numbers', containers.length ? containers : null, containers.length ? {
    pageNumber: containers[0].page_number, sourceText: containers.map(x => x.source_text).join('; '), pageConfidence: null,
  } : null, 'critical');
  if (containers.length) containerField.reason_codes = ['ISO_6346_SHAPE_MATCH_ONLY_CHECK_DIGIT_NOT_VERIFIED', 'HUMAN_CONFIRMATION_REQUIRED'];
  fields.push(containerField);
  const evidenceKind = ocrEngine === 'native_utf8' ? 'native_text' : (ocrEngine && ocrEngine !== 'poppler_pdftotext' ? 'ocr_text' : 'digital_pdf_text');
  const evidence = fields.flatMap(f => f._evidence.map(e => ({
    field_name: f.field_name, candidate_index: 1, page_number: e.pageNumber,
    source_text: e.sourceText, bounding_box: null, table_reference: null, evidence_kind: evidenceKind,
  })));
  const cleanFields = fields.map(({ _evidence, ...f }) => f);
  return {
    schemaVersion: 'delivery-order-v1.0.0', fields: cleanFields, evidence,
    diagnostics: { container_count: containers.length, duplicate_container_count: 0, extraction_scope: 'labelled_fields_only', template_benchmark_is_not_accuracy_evidence: true },
    requiresHumanReview: true,
  };
}
