const RULES = [
  ['cargo_manifest', [/\boutward\s+foreign\s+cargo\s+manifest\b/i, /\b(name of ship|port of loading|port of discharge|b\/l\. no\.|container no\.)\b/i, /\b(page no\.|freight and charges|no\. & kind of package)\b/i]],
  ['bill_of_lading', [/\b(bill of lading|b\/l|bl no\.?|house bill of lading|master bill of lading)\b/i, /\b(shipper|consignee|notify party|port of loading|port of discharge)\b/i]],
  ['commercial_invoice', [/\b(commercial invoice|invoice no\.?|invoice number|credit note no\.?|proforma invoice)\b/i, /\b(seller|buyer|bill to|subtotal|vat|total amount|currency|unit price|payment terms)\b/i]],
  ['packing_list', [/\b(packing (?:list|slip|note)|package list)\b/i, /\b(gross weight|net weight|number of packages|carton)\b/i]],
  ['certificate_of_origin', [/\b(certificate of origin|country of origin)\b/i, /\b(chamber of commerce|exporter|origin criteria)\b/i]],
  ['delivery_order', [/\b(delivery order|release order)\b/i, /\b(release cargo|delivery instruction|shipping line)\b/i]],
  ['customs_declaration', [/\b(customs declaration|goods declaration|customs entry)\b/i, /\b(hs code|tariff heading|customs procedure)\b/i]],
];

export function classifyDocument(text) {
  const raw = String(text ?? '');
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (normalized.length < 40) return { type: 'unknown', confidence: null, calibrated: false, reasons: ['INSUFFICIENT_TEXT_FOR_CLASSIFICATION'] };
  // Delivery orders commonly repeat B/L, consignee and port labels. Give the
  // explicit document title + cargo-release instruction precedence over the
  // overlapping bill-of-lading keyword score.
  if (/\bdelivery\s+order\b/i.test(normalized) && /\brelease\s+cargo\s+to\b/i.test(normalized)) {
    return { type: 'delivery_order', confidence: null, calibrated: false, reasons: ['EXPLICIT_DELIVERY_ORDER_TITLE_AND_RELEASE_INSTRUCTION_REQUIRES_HUMAN_CONFIRMATION'] };
  }
  if (/\bcertificate\s+of\s+origin\b/i.test(normalized) && /\bcountry\s+of\s+origin\b/i.test(normalized) && /\bcertif(?:y|ies|ied)\b/i.test(normalized)) {
    return { type: 'certificate_of_origin', confidence: null, calibrated: false, reasons: ['EXPLICIT_CERTIFICATE_OF_ORIGIN_TITLE_AND_ORIGIN_ATTESTATION_REQUIRES_HUMAN_CONFIRMATION'] };
  }
  const scores = RULES.map(([type, patterns]) => ({ type, score: patterns.reduce((n, re) => n + (re.test(normalized) ? 1 : 0), 0) }))
    .sort((a, b) => b.score - a.score);
  if (!scores[0] || scores[0].score < 2 || scores[0].score === scores[1]?.score) {
    return { type: 'unknown', confidence: null, calibrated: false, reasons: ['DOCUMENT_TYPE_NOT_UNAMBIGUOUS'] };
  }
  // This is a deterministic rule score, NOT a calibrated probability of correctness.
  return { type: scores[0].type, confidence: null, calibrated: false, reasons: ['RULE_BASED_CLASSIFICATION_REQUIRES_HUMAN_CONFIRMATION'] };
}

export function assessLanguage(text) {
  const value = String(text ?? '').trim();
  if (!value) return { status: 'unknown', reason: 'NO_TEXT_AVAILABLE' };
  // Conservative script check only. Latin script does not prove that a document is English.
  if (/[\u0400-\u04FF\u0600-\u06FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/u.test(value)) {
    return { status: 'non_english_or_mixed', reason: 'NON_LATIN_SCRIPT_DETECTED' };
  }
  const tokens = (value.toLowerCase().match(/[a-z]{2,}/g) ?? []).length;
  if (tokens < 20) return { status: 'unknown', reason: 'INSUFFICIENT_LANGUAGE_EVIDENCE' };
  const englishMarkers = (value.toLowerCase().match(/\b(the|and|of|to|for|from|consignee|shipper|invoice|goods|weight|description)\b/g) ?? []).length;
  if (englishMarkers < 2) return { status: 'unknown', reason: 'ENGLISH_NOT_CONFIRMED' };
  return { status: 'probable_english', reason: 'BASIC_ENGLISH_HEURISTIC_ONLY' };
}
