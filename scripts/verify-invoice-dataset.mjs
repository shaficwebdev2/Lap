import fs from 'node:fs';
import path from 'node:path';
import { extractPdfPages } from '../src/document-processing/pdf-text.mjs';
import { extractCommercialInvoiceFields } from '../src/document-processing/commercial-invoice-extractor.mjs';
import { assessLanguage, classifyDocument } from '../src/document-processing/classifier.mjs';

const root = process.env.LOGISTICS_TEST_DATASET_DIR;
if (!root) throw new Error('LOGISTICS_TEST_DATASET_DIR_REQUIRED');
const benchmark = path.join(root, '03_commercial_invoices', 'invoice_benchmark');
const pdfDir = path.join(benchmark, 'pdf');
const truthDir = path.join(benchmark, 'ground_truth');
const pdfs = fs.readdirSync(pdfDir).filter((name) => name.endsWith('.pdf')).sort();
const comparisons = new Map();
const failures = [];
const lineItemFailures = [];
const arithmetic = { pass: 0, warning: 0, not_evaluated: 0 };
const arithmeticByConsistency = {};
const classification = { commercial_invoice: 0, other: 0 };
const lineItemMetrics = { documents_with_items: 0, exact_item_count_documents: 0, descriptions_checked: 0, descriptions_exact: 0, amounts_checked: 0, amounts_exact: 0, quantities_checked: 0, quantities_exact: 0, unit_prices_checked: 0, unit_prices_exact: 0, vat_treatment_checked: 0, vat_treatment_exact: 0, complete_documents: 0 };
const lineItemByGroup = {};
const language = { probable_english: 0, other: 0 };
let includedSubtotalCases = 0;
let printedVatAmountCases = 0;
let reverseChargeVatOmittedCases = 0;
function toCents(value){if(typeof value!=='string'||!/^\-?\d+\.\d{2}$/.test(value))return null;const negative=value.startsWith('-');const [whole,fraction]=value.replace(/^-/, '').split('.');const cents=BigInt(whole)*100n+BigInt(fraction);return negative?-cents:cents;}
function grossWithVat(netValue,rateValue){const cents=toCents(netValue);if(cents===null||typeof rateValue!=='string'||!/^\d+(?:\.\d+)?$/.test(rateValue))return netValue;const [whole,fraction='']=rateValue.split('.');const denominator=10n**BigInt(fraction.length);const rateNumerator=BigInt(whole)*denominator+BigInt(fraction||'0');const absolute=cents<0n?-cents:cents;const gross=(absolute*(denominator+rateNumerator)+denominator/2n)/denominator;const signed=cents<0n?-gross:gross;const abs=signed<0n?-signed:signed;return `${signed<0n?'-':''}${abs/100n}.${String(abs%100n).padStart(2,'0')}`;}
for (const file of pdfs) {
  const id = path.basename(file, '.pdf');
  const truth = JSON.parse(fs.readFileSync(path.join(truthDir, `${id}.json`), 'utf8'));
  const bytes = fs.readFileSync(path.join(pdfDir, file));
  const [pages, layoutPages] = await Promise.all([extractPdfPages(bytes), extractPdfPages(bytes, { layout: true })]);
  const documentClass = classifyDocument(pages.text);
  const languageStatus = assessLanguage(pages.text).status;
  if (documentClass.type === 'commercial_invoice') classification.commercial_invoice++; else classification.other++;
  if (languageStatus === 'probable_english') language.probable_english++; else language.other++;
  const result = extractCommercialInvoiceFields({ pages: pages.pages, layoutPages: layoutPages.pages, ocrEngine: 'poppler_pdftotext' });
  const actual = Object.fromEntries(result.fields.map((field) => [field.field_name, field.value_json]));
  const expected = {
    invoice_number: truth.invoice_id,
    vendor: truth.vendor,
    recipient: truth.recipient,
    invoice_date: truth.date,
    due_date: truth.due_date,
    total: truth.rendered_total,
    currency: truth.currency,
  };
  for (const [field, expectedValue] of Object.entries(expected)) {
    const ok = actual[field] === expectedValue;
    const item = comparisons.get(field) ?? { checked: 0, exact: 0 };
    item.checked++; if (ok) item.exact++;
    comparisons.set(field, item);
    if (!ok && failures.length < 80) failures.push({ file, field, expected: expectedValue, actual: actual[field] });
  }
  if (actual.subtotal_vat_treatment === 'included') {
    includedSubtotalCases++;
  } else {
    const item = comparisons.get('subtotal_excluding_included_vat') ?? { checked: 0, exact: 0 };
    item.checked++; if (actual.subtotal === truth.rendered_subtotal) item.exact++;
    comparisons.set('subtotal_excluding_included_vat', item);
    if (actual.subtotal !== truth.rendered_subtotal && failures.length < 80) failures.push({ file, field: 'subtotal', expected: truth.rendered_subtotal, actual: actual.subtotal });
  }
  if (actual.vat_amount !== null) {
    printedVatAmountCases++;
    const item = comparisons.get('vat_amount_when_printed') ?? { checked: 0, exact: 0 };
    item.checked++; if (actual.vat_amount === truth.vat_amount) item.exact++;
    comparisons.set('vat_amount_when_printed', item);
    if (actual.vat_amount !== truth.vat_amount && failures.length < 80) failures.push({ file, field: 'vat_amount', expected: truth.vat_amount, actual: actual.vat_amount });
  } else if (truth.variants.edge_case === 'reverse_charge') {
    reverseChargeVatOmittedCases++;
  }
  const lineItemEvidence = result.evidence.filter((item) => item.field_name === 'line_items');
  const actualItems = actual.line_items ?? [];
  const expectedItems = truth.line_items ?? [];
  const lineItemGroupKey = `${truth.variants.layout}|${truth.variants.vat_variant}`;
  lineItemByGroup[lineItemGroupKey] ??= { documents: 0, actual_item_count: 0, expected_item_count: 0, exact_item_count_documents: 0, descriptions_checked: 0, descriptions_exact: 0, quantities_checked: 0, quantities_exact: 0, unit_prices_checked: 0, unit_prices_exact: 0, amounts_checked: 0, amounts_exact: 0 };
  const group = lineItemByGroup[lineItemGroupKey];
  group.documents++; group.actual_item_count += actualItems.length; group.expected_item_count += expectedItems.length;
  if (actualItems.length) lineItemMetrics.documents_with_items++;
  if (actualItems.length === expectedItems.length) { lineItemMetrics.exact_item_count_documents++; group.exact_item_count_documents++; }
  let documentComplete = actualItems.length === expectedItems.length;
  for (let i = 0; i < Math.min(actualItems.length, expectedItems.length); i++) {
    const a = actualItems[i]; const e = expectedItems[i];
    const sourceText = lineItemEvidence[i]?.source_text ?? '';
    const noExplicitQuantity = /^for\s+.+,\s+we\s+invoice\b/i.test(sourceText);
    const expectedQuantityValue = noExplicitQuantity ? null : e.quantity;
    const expectedUnitPriceValue = noExplicitQuantity ? null : e.unit_price;
    const explicitIncluded = truth.variants.vat_variant === 'explicit_included';
    const expectedAmount = explicitIncluded ? grossWithVat(e.amount, e.vat_rate) : e.amount;
    const expectedUnitPrice = explicitIncluded ? grossWithVat(e.unit_price, e.vat_rate) : e.unit_price;
    lineItemMetrics.descriptions_checked++; group.descriptions_checked++; if (a.description === e.description) { lineItemMetrics.descriptions_exact++; group.descriptions_exact++; } else { documentComplete = false; if(lineItemFailures.length<100)lineItemFailures.push({file,position:i,field:'description',expected:e.description,actual:a.description,layout:truth.variants.layout,vat_variant:truth.variants.vat_variant}); }
    lineItemMetrics.amounts_checked++; group.amounts_checked++; if (a.amount === expectedAmount) { lineItemMetrics.amounts_exact++; group.amounts_exact++; } else { documentComplete = false; if(lineItemFailures.length<100)lineItemFailures.push({file,position:i,field:'amount',expected:expectedAmount,actual:a.amount,layout:truth.variants.layout,vat_variant:truth.variants.vat_variant}); }
    if (expectedQuantityValue === null || expectedQuantityValue === undefined) { if (a.quantity !== null && a.quantity !== undefined) { documentComplete = false; if(lineItemFailures.length<100)lineItemFailures.push({file,position:i,field:'quantity',expected:null,actual:a.quantity,layout:truth.variants.layout,vat_variant:truth.variants.vat_variant}); } }
    else { lineItemMetrics.quantities_checked++; group.quantities_checked++; if (a.quantity !== null && a.quantity !== undefined && String(a.quantity) === String(expectedQuantityValue)) { lineItemMetrics.quantities_exact++; group.quantities_exact++; } else { documentComplete = false; if(lineItemFailures.length<100)lineItemFailures.push({file,position:i,field:'quantity',expected:expectedQuantityValue,actual:a.quantity,layout:truth.variants.layout,vat_variant:truth.variants.vat_variant}); } }
    if (expectedUnitPriceValue === null || expectedUnitPriceValue === undefined) { if (a.unit_price !== null && a.unit_price !== undefined) { documentComplete = false; if(lineItemFailures.length<100)lineItemFailures.push({file,position:i,field:'unit_price',expected:null,actual:a.unit_price,layout:truth.variants.layout,vat_variant:truth.variants.vat_variant}); } }
    else { lineItemMetrics.unit_prices_checked++; group.unit_prices_checked++; if (a.unit_price !== null && a.unit_price !== undefined && a.unit_price === expectedUnitPrice) { lineItemMetrics.unit_prices_exact++; group.unit_prices_exact++; } else { documentComplete = false; if(lineItemFailures.length<100)lineItemFailures.push({file,position:i,field:'unit_price',expected:expectedUnitPrice,actual:a.unit_price,layout:truth.variants.layout,vat_variant:truth.variants.vat_variant}); } }
    const expectedTreatment = truth.variants.edge_case === 'reverse_charge' ? null : (truth.variants.vat_variant === 'explicit_included' ? 'included' : (truth.variants.vat_variant === 'explicit_excluded' ? 'excluded' : null));
    if (expectedTreatment) { lineItemMetrics.vat_treatment_checked++; if (a.vat_treatment === expectedTreatment) lineItemMetrics.vat_treatment_exact++; else { documentComplete = false; if(lineItemFailures.length<100)lineItemFailures.push({file,position:i,field:'vat_treatment',expected:expectedTreatment,actual:a.vat_treatment,layout:truth.variants.layout,vat_variant:truth.variants.vat_variant}); } }
  }
  if (documentComplete) lineItemMetrics.complete_documents++;
  arithmetic[result.arithmetic.status]++;
  const consistency = truth.variants.consistency;
  arithmeticByConsistency[consistency] ??= { pass: 0, warning: 0, not_evaluated: 0 };
  arithmeticByConsistency[consistency][result.arithmetic.status]++;
}
const metrics = Object.fromEntries([...comparisons].map(([field, value]) => [field, { ...value, accuracy_percent: Number((100 * value.exact / value.checked).toFixed(2)) }]));
console.log(JSON.stringify({ documents: pdfs.length, classification, language, metrics, lineItemMetrics, lineItemByGroup, includedSubtotalCases, printedVatAmountCases, reverseChargeVatOmittedCases, arithmetic, arithmeticByConsistency, benchmark_semantics: 'For explicit_included line-item variants, ground-truth unit_price/amount are net values while the PDF prints VAT-inclusive values; expected printed values are calculated from the labelled per-item VAT rate using integer-cent rounding. Source values are never rewritten. Reverse-charge documents do not receive an included/excluded line treatment because no VAT is charged in the document.', line_item_failures: lineItemFailures, first_failures: failures.slice(0, 80) }, null, 2));
