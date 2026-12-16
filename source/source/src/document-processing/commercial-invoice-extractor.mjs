const MONTHS = new Map([
  ['january','01'],['february','02'],['march','03'],['april','04'],['may','05'],['june','06'],
  ['july','07'],['august','08'],['september','09'],['october','10'],['november','11'],['december','12'],
]);

function clean(value) { return String(value ?? '').replace(/\s+/g, ' ').trim(); }
function normalizeNumber(raw) {
  let value = String(raw ?? '').trim().replace(/\b(?:EUR|USD|GBP|CHF)\b/gi, '').replace(/[€£$]/g, '').replace(/\s/g, '').replace(/[’']/g, '');
  if (!value) return null;
  const negativeByParens = value.startsWith('(') && value.endsWith(')');
  value = value.replace(/[()]/g, '');
  const negative = value.startsWith('-') || negativeByParens;
  value = value.replace(/^[+-]/, '');
  const lastComma = value.lastIndexOf(',');
  const lastDot = value.lastIndexOf('.');
  let decimalSeparator = null;
  if (lastComma >= 0 && lastDot >= 0) decimalSeparator = lastComma > lastDot ? ',' : '.';
  else if (lastComma >= 0 && value.length - lastComma - 1 === 2) decimalSeparator = ',';
  else if (lastDot >= 0 && value.length - lastDot - 1 === 2) decimalSeparator = '.';
  let normalized;
  if (decimalSeparator) {
    const index = value.lastIndexOf(decimalSeparator);
    const whole = value.slice(0, index).replace(/[.,]/g, '');
    const fraction = value.slice(index + 1).replace(/[.,]/g, '');
    if (!/^\d+$/.test(whole || '0') || !/^\d{2}$/.test(fraction)) return null;
    normalized = `${whole || '0'}.${fraction}`;
  } else {
    const whole = value.replace(/[.,]/g, '');
    if (!/^\d+$/.test(whole)) return null;
    normalized = `${whole}.00`;
  }
  return negative ? `-${normalized}` : normalized;
}

function toCents(decimal) {
  if (typeof decimal !== 'string' || !/^-?\d+\.\d{2}$/.test(decimal)) return null;
  const negative = decimal.startsWith('-');
  const [whole, fraction] = decimal.replace(/^-/, '').split('.');
  const cents = BigInt(whole) * 100n + BigInt(fraction);
  return negative ? -cents : cents;
}

function formatCents(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  return `${negative ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

function dateToIso(raw) {
  const value = clean(raw).replace(/[,]/g, '');
  let match = value.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (match) {
    const month = MONTHS.get(match[2].toLowerCase());
    if (month) return `${match[3]}-${month}-${match[1].padStart(2, '0')}`;
  }
  match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? value : null;
}

function evidence(pageNumber, sourceText, boundingBox = null, pageConfidence = null) {
  return { pageNumber, sourceText: clean(sourceText).slice(0, 4000), boundingBox, pageConfidence };
}

function field(name, value, source, reason = 'DETERMINISTIC_LABEL_MATCH') {
  const present = value !== null && value !== undefined && value !== '';
  const sources = source == null ? [] : (Array.isArray(source) ? source : [source]);
  const pageScores = sources.map((item) => item.pageConfidence).filter((score) => Number.isFinite(score) && score >= 0 && score <= 1);
  const ocrConfidence = pageScores.length ? Number((pageScores.reduce((sum, score) => sum + score, 0) / pageScores.length).toFixed(4)) : null;
  const reasonCodes = [present ? reason : 'FIELD_LABEL_NOT_FOUND'];
  if (ocrConfidence !== null) reasonCodes.push('OCR_PAGE_CONFIDENCE_PROXY_NOT_FIELD_ACCURACY');
  return {
    field_name: name, candidate_index: 1, value_json: present ? value : null,
    field_state: present ? 'present' : 'missing', ocr_confidence: ocrConfidence,
    extraction_confidence: null, confidence_status: 'uncalibrated', calibration_version: null,
    reason_codes: reasonCodes, validation_status: 'not_evaluated',
    conflict_status: 'none', risk_level: ['invoice_number','vendor','currency','subtotal','vat_amount','total'].includes(name) ? 'critical' : 'high',
    review_required: true,
    _evidence: present ? sources : [],
  };
}

function firstMatch(lines, regex, valueIndex = 1) {
  for (const item of lines) {
    const match = item.line.match(regex);
    if (match?.[valueIndex]) return { value: clean(match[valueIndex]), source: evidence(item.pageNumber, item.line, item.boundingBox, item.pageConfidence) };
  }
  return null;
}

function moneyFromLine(line) {
  const cleaned = line.replace(/\b(?:EUR|USD|GBP|CHF)\b/gi, ' ');
  const tokens = [...cleaned.matchAll(/-?\(?\d[\d.,'’]*[.,]\d{2}\)?/g)];
  if (!tokens.length) return null;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const parsed = normalizeNumber(tokens[i][0]);
    if (parsed !== null) return parsed;
  }
  return null;
}

function moneyLabel(lines, patterns, { allowNegative = true } = {}) {
  for (const item of lines) {
    if (!patterns.some((pattern) => pattern.test(item.line))) continue;
    const value = moneyFromLine(item.line);
    if (value === null) continue;
    return { value: allowNegative ? value : value.replace(/^-/, ''), source: evidence(item.pageNumber, item.line, item.boundingBox, item.pageConfidence) };
  }
  return null;
}

export function normalizeInvoiceAmount(raw) { return normalizeNumber(raw); }

function parseQuantity(raw) {
  const value = clean(raw).replace(/,/g, '');
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 1_000_000_000 ? number : null;
}

function parseTableLineItems(layoutPages) {
  const items = [];
  for (const page of layoutPages ?? []) {
    if (!Number.isSafeInteger(Number(page.pageNumber)) || typeof page.text !== 'string') continue;
    const lines = page.text.split(/\r?\n/);
    let headerIndex = -1;
    let positions = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const description = line.search(/description/i);
      const quantity = line.search(/\bqty\b|\bquantity\b/i);
      const unitPrice = line.search(/unit\s+price/i);
      const amount = line.search(/\bamount\b/i);
      if (description >= 0 && quantity > description && unitPrice > quantity && amount > unitPrice) {
        headerIndex = i;
        positions = { quantity, unitPrice, amount };
        break;
      }
    }
    if (headerIndex < 0) continue;
    let current = null;
    let blankAfterRows = 0;
    for (let i = headerIndex + 1; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(?:the\s+)?subtotal\b|^\s*(?:plus|statutory)\s+.*\bvat\b|^\s*vat\s*\(/i.test(line)
        || /^\s*[-_]{5,}\s*TOTAL\b/i.test(line) || /^\s*payment\s+terms\b/i.test(line)) break;
      if (!line.trim()) {
        if (current) blankAfterRows++;
        if (blankAfterRows >= 1 && current) current = null;
        continue;
      }
      blankAfterRows = 0;
      const description = line.slice(0, positions.quantity).trim();
      const quantityText = line.slice(positions.quantity, positions.unitPrice).trim();
      const quantityMatch = quantityText.match(/-?\d+(?:[.,]\d+)?/);
      const quantity = quantityMatch ? parseQuantity(quantityMatch[0]) : null;
      const moneyTokens = [...line.matchAll(/-?\d[\d.,'’]*[.,]\d{2}/g)];
      const unitPrice = moneyTokens.length >= 2 ? normalizeNumber(moneyTokens[moneyTokens.length - 2][0]) : null;
      const amount = moneyTokens.length >= 2 ? normalizeNumber(moneyTokens[moneyTokens.length - 1][0]) : null;
      if (description && quantity !== null && unitPrice !== null && amount !== null) {
        current = { description, quantity, unit_price: unitPrice, amount, pageNumber: Number(page.pageNumber), sourceLines: [line.trim()], pageConfidence: page.confidence ?? null };
        items.push(current);
      } else if (current && description && quantity === null && unitPrice === null && amount === null
        && !/^(?:description|qty|quantity|unit price|amount)$/i.test(description)) {
        current.description = clean(`${current.description} ${description}`);
        current.sourceLines.push(line.trim());
      } else if (/^(?:thank you|bank:|payment terms:|subtotal:|total:)/i.test(line.trim())) {
        current = null;
      }
    }
  }
  return items;
}

function parseParagraphLineItems(pages) {
  const items = [];
  for (const page of pages ?? []) {
    if (typeof page.text !== 'string') continue;
    const lines = page.text.split(/\r?\n/).map(clean);
    for (let index = 0; index < lines.length; index++) {
      let text = lines[index];
      if (!text) continue;
      const sourceLines = [text];
      const nextLine = lines[index + 1] ?? '';
      const nextLineIsAmount = /^(?:EUR\s*)?-?\d[\d.,'’]*[.,]\d{2}\s*(?:EUR)?\.?$/i.test(nextLine);
      const currentLineNeedsAmount = /(?:=\s*(?:EUR)?|\bEUR|\bwe\s+invoice)\s*$/i.test(text);
      if (currentLineNeedsAmount && nextLineIsAmount) {
        text = `${text} ${nextLine}`;
        sourceLines.push(nextLine);
        index++;
      }
      let match = text.match(/^(?:for\s+)?(.+?)\s*:\s*(\d+(?:[.,]\d+)?)\s*[×x]\s*(?:EUR\s*)?(-?\d[\d.,'’]*[.,]\d{2})\s*(?:EUR)?\s*=\s*(?:EUR\s*)?(-?\d[\d.,'’]*[.,]\d{2})\s*(?:EUR)?\.?$/i);
      if (match) {
        const quantity = parseQuantity(match[2]);
        const unitPrice = normalizeNumber(match[3]);
        const amount = normalizeNumber(match[4]);
        if (quantity !== null && unitPrice !== null && amount !== null) items.push({ description: clean(match[1]).replace(/^for\s+/i, ''), quantity, unit_price: unitPrice, amount, pageNumber: page.pageNumber, sourceLines, pageConfidence: page.confidence ?? null });
        continue;
      }
      match = text.match(/^for\s+(.+),\s+we\s+invoice\s+(?:EUR\s*)?(-?\d[\d.,'’]*[.,]\d{2})\s*(?:EUR)?\.?$/i);
      if (match) {
        const amount = normalizeNumber(match[2]);
        if (amount !== null) items.push({ description: clean(match[1]), quantity: null, unit_price: null, amount, pageNumber: page.pageNumber, sourceLines, pageConfidence: page.confidence ?? null });
      }
    }
  }
  return items;
}

function lineItemValue(items, vatTreatment) {
  return items.map((item) => {
    const quantityCents = item.quantity === null ? null : item.quantity;
    const unitPriceCents = toCents(item.unit_price);
    const amountCents = toCents(item.amount);
    let arithmeticStatus = 'not_evaluated';
    if (quantityCents !== null && Number.isInteger(quantityCents) && unitPriceCents !== null && amountCents !== null) {
      arithmeticStatus = unitPriceCents * BigInt(quantityCents) === amountCents ? 'pass' : 'warning';
    }
    return { description: item.description, quantity: item.quantity, unit_price: item.unit_price, amount: item.amount, vat_treatment: vatTreatment ?? 'unspecified', arithmetic_status: arithmeticStatus };
  });
}

export function extractCommercialInvoiceFields({ pages, layoutPages = [], ocrEngine = null }) {
  if (!Array.isArray(pages) || pages.length === 0) throw new Error('FIELD_EXTRACTION_PAGES_REQUIRED');
  const lines = pages.flatMap((page) => {
    const blocks = Array.isArray(page.blocks) && page.blocks.length ? page.blocks : [{ text: page.text, boundingBox: null }];
    return blocks.flatMap((block) => String(block.text ?? '').split(/\r?\n/).map((line) => ({ pageNumber: page.pageNumber, line: line.trim(), boundingBox: block.boundingBox ?? null, pageConfidence: page.confidence ?? null }))).filter((item) => item.line);
  });
  const allText = lines.map((item) => item.line).join('\n');

  let invoiceNumber = null;
  let vendor = null;
  for (const item of lines) {
    const match = item.line.match(/^(.+?)\s+(?:Invoice|Credit\s+Note)\s+(?:No\.?|Number)\s*:\s*([A-Z0-9][A-Z0-9-]{2,})\s*$/i);
    if (match) {
      vendor = { value: clean(match[1]), source: evidence(item.pageNumber, item.line, item.boundingBox, item.pageConfidence) };
      invoiceNumber = { value: clean(match[2]), source: evidence(item.pageNumber, item.line, item.boundingBox, item.pageConfidence) };
      break;
    }
  }
  if (!invoiceNumber) invoiceNumber = firstMatch(lines, /(?:^|\s)(?:invoice|credit\s+note)\s+(?:no\.?|number|#)\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{2,})/i);
  if (!vendor && invoiceNumber) {
    const idx = lines.findIndex((item) => item.line === invoiceNumber.source.sourceText);
    const prior = idx > 0 ? lines[idx - 1] : null;
    if (prior && !/^invoice$/i.test(prior.line)) vendor = { value: prior.line, source: evidence(prior.pageNumber, prior.line) };
  }

  let recipient = null;
  const billToIndex = lines.findIndex((item) => /^bill\s+to\s*:?$/i.test(item.line));
  if (billToIndex >= 0) {
    for (let i = billToIndex + 1; i < lines.length; i++) {
      if (lines[i].line) { recipient = { value: lines[i].line, source: evidence(lines[i].pageNumber, lines[i].line) }; break; }
    }
  }

  const date = firstMatch(lines, /(?:^|\s)(?:invoice\s+)?date\s*:\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4}|\d{4}-\d{2}-\d{2})/i);
  const dueDate = firstMatch(lines, /(?:^|\s)(?:due|due\s+date|payment\s+due)\s*:\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4}|\d{4}-\d{2}-\d{2})/i);
  const subtotal = moneyLabel(lines, [/^(?:the\s+)?subtotal\b/i]);
  const total = moneyLabel(lines, [/^[\s\-—]*(?:the\s+)?total(?:\s+amount\s+due)?\b/i]);

  const vatEntries = [];
  const vatRates = [];
  for (const item of lines) {
    const line = item.line;
    if (!/\bvat\b/i.test(line) || /^(?:the\s+)?subtotal\b/i.test(line)) continue;
    const rateMatch = line.match(/\bvat\s*\((\d+(?:[.,]\d+)?)%\)|\b(\d+(?:[.,]\d+)?)%\s+vat\b/i);
    const rate = rateMatch ? `${(rateMatch[1] ?? rateMatch[2]).replace(',', '.')}%` : null;
    if (rate && !vatRates.includes(rate)) vatRates.push(rate);
    const isAmountLine = /^\s*(?:statutory\s+)?vat\b/i.test(line)
      || /\bvat\b.*\bamounting\s+to\b/i.test(line)
      || /\bvat\b.*\bof\b/i.test(line)
      || /\bvat\b\s*:\s*/i.test(line);
    const amount = moneyFromLine(line);
    if ((isAmountLine || /\bvat\b/i.test(line)) && amount !== null) vatEntries.push({ rate, amount, source: evidence(item.pageNumber, line, item.boundingBox, item.pageConfidence) });
  }
  const vatAmountValue = vatEntries.length > 1
    ? formatCents(vatEntries.reduce((sum, entry) => sum + (toCents(entry.amount) ?? 0n), 0n))
    : (vatEntries[0]?.amount ?? null);
  const vatAmountSource = vatEntries.length ? vatEntries.map((entry) => entry.source) : null;
  const vatRateValue = vatRates.length > 1 ? vatRates : (vatRates[0] ?? null);
  const vatRateSource = vatRates.length ? lines.filter((item) => /\bvat\b/i.test(item.line) && /\d+(?:[.,]\d+)?%/.test(item.line)).map((item) => evidence(item.pageNumber, item.line, item.boundingBox, item.pageConfidence)) : null;

  let discount = null;
  for (const item of lines) {
    if (!/\b(?:discount|rebate|adjustment)\b/i.test(item.line)) continue;
    const amount = moneyFromLine(item.line);
    if (amount !== null) {
      discount = { value: amount.replace(/^-/, ''), source: evidence(item.pageNumber, item.line, item.boundingBox, item.pageConfidence) };
      break;
    }
  }
  const paymentTerms = firstMatch(lines, /^payment\s+terms\s*:\s*(.+)$/i);
  const bankDetails = firstMatch(lines, /^(?:bank|bank\s+details)\s*:\s*(.+)$/i);
  const currencyMatch = allText.match(/\b(EUR|USD|GBP|CHF)\b|€/i);
  const currencyLine = lines.find((item) => /\b(?:EUR|USD|GBP|CHF)\b|€/i.test(item.line));
  const currency = currencyMatch ? { value: currencyMatch[1]?.toUpperCase() ?? 'EUR', source: evidence(currencyLine?.pageNumber ?? 1, currencyLine?.line ?? currencyMatch[0], currencyLine?.boundingBox ?? null, currencyLine?.pageConfidence ?? null) } : null;
  const includedVatPattern = /(?:^|\n).*\bsubtotal\b.*\b(?:incl(?:uding)?\.?|included)\s+vat|all\s+prices\s+include(?:\s+\d+(?:[.,]\d+)?%)?\s+vat/i;
  const excludedVatPattern = /\bnet\s+prices\b|\bplus\s+(?:statutory\s+)?(?:\d+(?:[.,]\d+)?%\s+)?vat\b|\bvat\s+on\s+the\s+subtotal\b|\bstatutory\s+vat\s+at\s+mixed\s+rates\s+is\s+applied\b/i;
  const includedVatLine = lines.find((item) => includedVatPattern.test(item.line));
  const excludedVatLine = lines.find((item) => excludedVatPattern.test(item.line));
  const subtotalVatTreatment = includedVatLine
    ? { value: 'included', source: evidence(includedVatLine.pageNumber, includedVatLine.line, includedVatLine.boundingBox, includedVatLine.pageConfidence) }
    : (excludedVatLine ? { value: 'excluded', source: evidence(excludedVatLine.pageNumber, excludedVatLine.line, excludedVatLine.boundingBox, excludedVatLine.pageConfidence) } : null);
  const documentKind = /\bcredit\s+note\b/i.test(allText) ? 'credit_note' : 'invoice';

  const tableLineItems = parseTableLineItems(layoutPages);
  const paragraphLineItems = tableLineItems.length ? [] : parseParagraphLineItems(pages);
  const lineItems = tableLineItems.length ? tableLineItems : paragraphLineItems;
  const lineItemSources = lineItems.map((item) => evidence(item.pageNumber, item.sourceLines.join('\n'), null, item.pageConfidence));

  const fields = [
    field('invoice_number', invoiceNumber?.value ?? null, invoiceNumber?.source),
    field('document_kind', documentKind, evidence(lines.find((item) => /\bcredit\s+note\b/i.test(item.line))?.pageNumber ?? 1, lines.find((item) => /\bcredit\s+note\b/i.test(item.line))?.line ?? 'INVOICE', lines.find((item) => /\bcredit\s+note\b/i.test(item.line))?.boundingBox ?? null, lines.find((item) => /\bcredit\s+note\b/i.test(item.line))?.pageConfidence ?? null)),
    field('vendor', vendor?.value ?? null, vendor?.source),
    field('recipient', recipient?.value ?? null, recipient?.source),
    field('invoice_date', date ? dateToIso(date.value) : null, date?.source),
    field('due_date', dueDate ? dateToIso(dueDate.value) : null, dueDate?.source),
    field('currency', currency?.value ?? null, currency?.source),
    field('subtotal', subtotal?.value ?? null, subtotal?.source),
    field('line_items', lineItems.length ? lineItemValue(lineItems, subtotalVatTreatment?.value ?? null) : null, lineItemSources, 'DETERMINISTIC_TABLE_OR_PARAGRAPH_LINE_ITEM_MATCH'),
    field('subtotal_vat_treatment', subtotalVatTreatment?.value ?? 'unspecified', subtotalVatTreatment?.source, subtotalVatTreatment ? 'EXPLICIT_VAT_INCLUSION_WORDING' : 'VAT_TREATMENT_NOT_CLEAR_FROM_SOURCE'),
    field('vat_rate', vatRateValue, vatRateSource?.[0] ?? null),
    field('vat_amount', vatAmountValue, vatAmountSource?.[0] ?? null),
    field('vat_breakdown', vatEntries.length > 1 ? vatEntries.map((entry) => ({ rate: entry.rate, amount: entry.amount })) : null, vatAmountSource?.[0] ?? null, 'MULTI_RATE_VAT_BREAKDOWN'),
    field('discount_amount', discount?.value ?? null, discount?.source, 'EXPLICIT_DISCOUNT_OR_ADJUSTMENT_AMOUNT'),
    field('total', total?.value ?? null, total?.source),
    field('payment_terms', paymentTerms?.value ?? null, paymentTerms?.source),
    field('bank_details', bankDetails?.value ?? null, bankDetails?.source),
  ];
  const lineItemsField = fields.find((item) => item.field_name === 'line_items');
  if (lineItemsField) {
    lineItemsField._evidence = lineItemSources;
    const hasMismatch = lineItemValue(lineItems, subtotalVatTreatment?.value ?? null).some((item) => item.arithmetic_status === 'warning');
    const incomplete = lineItems.some((item) => item.quantity === null || item.unit_price === null);
    if (hasMismatch) { lineItemsField.validation_status = 'warning'; lineItemsField.reason_codes.push('LINE_ITEM_AMOUNT_DOES_NOT_EQUAL_QUANTITY_TIMES_UNIT_PRICE'); }
    else if (incomplete) { lineItemsField.validation_status = 'not_evaluated'; lineItemsField.reason_codes.push('LINE_ITEM_QUANTITY_OR_UNIT_PRICE_NOT_EXPLICITLY_PRINTED'); }
    else if (!tableLineItems.length) { lineItemsField.validation_status = 'not_evaluated'; lineItemsField.reason_codes.push('PARAGRAPH_LAYOUT_LINE_ITEM_COMPLETENESS_REQUIRES_HUMAN_REVIEW'); }
    else { lineItemsField.validation_status = 'pass'; lineItemsField.reason_codes.push('LINE_ITEM_AMOUNT_ARITHMETIC_CHECK_PASSED_NOT_ACCURACY_SCORE'); }
  }
  const vatRateField = fields.find((item) => item.field_name === 'vat_rate');
  if (vatRateField) vatRateField._evidence = vatRateSource ?? [];
  const vatAmountField = fields.find((item) => item.field_name === 'vat_amount');
  if (vatAmountField) vatAmountField._evidence = vatAmountSource ?? [];
  const vatBreakdownField = fields.find((item) => item.field_name === 'vat_breakdown');
  if (vatBreakdownField) vatBreakdownField._evidence = vatAmountSource ?? [];

  const value = (name) => fields.find((item) => item.field_name === name)?.value_json ?? null;
  const hasDiscountMention = /\b(?:discount|rebate|adjustment)\b/i.test(allText);
  let arithmetic = { status: 'not_evaluated', reason: 'VAT_TREATMENT_OR_REQUIRED_TOTAL_COMPONENTS_NOT_AVAILABLE' };
  const subCents = toCents(value('subtotal'));
  const vatCents = toCents(value('vat_amount'));
  const totalCents = toCents(value('total'));
  const discountCents = discount ? toCents(discount.value) : 0n;
  if (subCents !== null && totalCents !== null && (!hasDiscountMention || discount) && subtotalVatTreatment?.value === 'included') {
    const expected = subCents - discountCents;
    arithmetic = expected === totalCents
      ? { status: 'pass', expected_total: formatCents(expected), reason: 'VAT_INCLUDED_SUBTOTAL_LESS_EXPLICIT_DISCOUNT_MATCHES_TOTAL' }
      : { status: 'warning', expected_total: formatCents(expected), observed_total: formatCents(totalCents), reason: 'INVOICE_TOTAL_ARITHMETIC_MISMATCH' };
  } else if (subCents !== null && vatCents !== null && totalCents !== null && (!hasDiscountMention || discount) && subtotalVatTreatment?.value === 'excluded') {
    const expected = subCents + vatCents - discountCents;
    arithmetic = expected === totalCents
      ? { status: 'pass', expected_total: formatCents(expected), reason: 'SUBTOTAL_PLUS_VAT_LESS_EXPLICIT_DISCOUNT_MATCHES_TOTAL' }
      : { status: 'warning', expected_total: formatCents(expected), observed_total: formatCents(totalCents), reason: 'INVOICE_TOTAL_ARITHMETIC_MISMATCH' };
  } else if (subCents !== null && vatCents !== null && totalCents !== null && (!hasDiscountMention || discount) && !subtotalVatTreatment) {
    const includedCandidate = subCents - discountCents;
    const excludedCandidate = subCents + vatCents - discountCents;
    const includedMatches = includedCandidate === totalCents;
    const excludedMatches = excludedCandidate === totalCents;
    arithmetic = includedMatches || excludedMatches
      ? { status: 'not_evaluated', reason: 'VAT_INCLUSION_AMBIGUOUS_ONE_PLAUSIBLE_FORMULA_MATCHES', candidate_formula_match: includedMatches ? 'included' : 'excluded' }
      : { status: 'warning', reason: 'TOTAL_MISMATCH_UNDER_ALL_SUPPORTED_VAT_TREATMENTS', candidate_totals: { included: formatCents(includedCandidate), excluded: formatCents(excludedCandidate) }, observed_total: formatCents(totalCents) };
  } else if (hasDiscountMention && !discount) {
    arithmetic = { status: 'not_evaluated', reason: 'DISCOUNT_OR_ADJUSTMENT_MENTIONED_BUT_AMOUNT_NOT_EXTRACTED' };
  }

  const evidenceKind = ocrEngine === 'native_utf8' ? 'native_text' : (ocrEngine && ocrEngine !== 'poppler_pdftotext' ? 'ocr_text' : 'digital_pdf_text');
  const evidenceRecords = fields.flatMap((item) => item._evidence.flatMap((source) => (Array.isArray(source) ? source : [source]).map((entry) => ({
    field_name: item.field_name, candidate_index: 1, page_number: entry.pageNumber,
    source_text: entry.sourceText, bounding_box: entry.boundingBox, table_reference: null, evidence_kind: evidenceKind,
  }))));
  const cleanFields = fields.map(({ _evidence, ...item }) => item);
  return { schemaVersion: 'invoice-v1.0.0', fields: cleanFields, evidence: evidenceRecords, arithmetic, requiresHumanReview: true };
}
