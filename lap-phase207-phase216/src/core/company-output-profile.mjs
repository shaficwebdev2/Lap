import { validateCsvColumns } from '../output/csv-generator.mjs';
import { validateXmlMapping } from '../output/xml-generator.mjs';

const DELIMITERS = new Set([',', ';', '\t', '|']);
const LINE_ENDINGS = new Set(['CRLF', 'LF']);
const ENCODINGS = new Set(['utf-8', 'utf-8-bom']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function fail(code) { const error = new Error(code); error.code = code; throw error; }

export function validateCsvOptions(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) fail('INVALID_CSV_OPTIONS');
  const normalized = {
    delimiter: options.delimiter ?? ',',
    line_ending: options.line_ending ?? 'CRLF',
    encoding: options.encoding ?? 'utf-8',
    include_header: options.include_header ?? true,
    quote_all: options.quote_all ?? false,
    date_format: options.date_format ?? 'iso',
    decimal_separator: options.decimal_separator ?? '.',
    text_qualifier: options.text_qualifier ?? '"',
    repeat_field: options.repeat_field ?? null,
  };
  if (!DELIMITERS.has(normalized.delimiter) || !LINE_ENDINGS.has(normalized.line_ending) || !ENCODINGS.has(normalized.encoding)
    || typeof normalized.include_header !== 'boolean' || typeof normalized.quote_all !== 'boolean'
    || !['iso', 'dd/mm/yyyy', 'mm/dd/yyyy', 'yyyyMMdd'].includes(normalized.date_format)
    || !['.', ','].includes(normalized.decimal_separator) || normalized.text_qualifier !== '"' || (normalized.repeat_field!==null&&(typeof normalized.repeat_field!=='string'||!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,7}$/i.test(normalized.repeat_field)))) fail('INVALID_CSV_OPTIONS');
  return normalized;
}

export function validateCompanyOutputProfile({ format, sessionId, sampleIds, csvColumns, csvOptions, xmlMapping, xsdStorageObjectKey, xsdBundleManifestObjectKey }) {
  if (!UUID.test(sessionId ?? '') || !Array.isArray(sampleIds) || sampleIds.length < 1 || sampleIds.length > 10 || sampleIds.some(id => !UUID.test(id)) || new Set(sampleIds).size !== sampleIds.length) fail('OUTPUT_PROFILE_SAMPLE_EVIDENCE_REQUIRED');
  if (format === 'csv') {
    validateCsvColumns(csvColumns);
    if (!Array.isArray(csvColumns) || csvColumns.length < 1) fail('CSV_OUTPUT_PROFILE_HAS_NO_COLUMNS');
    if(csvColumns.some(column=>typeof column.required!=='boolean'))fail('CSV_REQUIREDNESS_REVIEW_REQUIRED');
    return { format, csvColumns, csvOptions: validateCsvOptions(csvOptions), xmlMapping: {}, xsdStorageObjectKey: null, xsdBundleManifestObjectKey: null };
  }
  if (format === 'xml') {
    validateXmlMapping(xmlMapping);
    const checkRequiredness=nodes=>{for(const node of nodes??[]){if(typeof node.required!=='boolean')fail('XML_REQUIREDNESS_REVIEW_REQUIRED');checkRequiredness(node.children);}};checkRequiredness(xmlMapping.root.children);
    if (typeof xsdStorageObjectKey !== 'string' || !xsdStorageObjectKey.endsWith('.xsd')) fail('XML_MAPPING_OR_XSD_NOT_CONFIGURED');
    return { format, csvColumns: [], csvOptions: {}, xmlMapping, xsdStorageObjectKey, xsdBundleManifestObjectKey: xsdBundleManifestObjectKey ?? null };
  }
  fail('OUTPUT_PROFILE_FORMAT_UNSUPPORTED');
}

export function buildProfileEvidence({ sessionId, sampleIds, sampleRows, format }) {
  const selected = sampleIds.map(id => sampleRows.find(row => row.id === id));
  if (selected.some(row => !row || row.session_id !== sessionId || row.scan_status !== 'clean' || row.analysis_status !== 'analysis_ready')) fail('OUTPUT_PROFILE_SAMPLE_NOT_VERIFIED');
  const expected = format === 'csv' ? 'csv' : 'xml';
  if (!selected.some(row => row.format === expected)) fail('OUTPUT_PROFILE_MATCHING_SAMPLE_REQUIRED');
  return selected.map(row => ({ sample_id: row.id, format: row.format, sha256_hex: row.sha256_hex, analysis_version: row.analysis_version ?? null }));
}

export function validateCsvColumnsAgainstSample(columns, analysis, { headerConfirmed = false } = {}) {
  if (headerConfirmed !== true) fail('CSV_SAMPLE_HEADER_CONFIRMATION_REQUIRED');
  if (!analysis || analysis.kind !== 'csv' || !Array.isArray(analysis.headers) || !analysis.headers.length) fail('CSV_SAMPLE_HEADERS_NOT_ANALYZED');
  if ((analysis.duplicate_headers ?? []).length || (analysis.inconsistent_row_count ?? 0) > 0) fail('CSV_SAMPLE_STRUCTURE_INCONSISTENT');
  const actual = columns.map(column => String(column.header ?? ''));
  if (actual.length !== analysis.headers.length || actual.some((header, index) => header !== analysis.headers[index])) fail('CSV_PROFILE_HEADERS_DO_NOT_MATCH_SAMPLE');
  return true;
}

export function validateCsvOptionsAgainstSample(options, analysis) {
  if (!analysis || analysis.kind !== 'csv') fail('CSV_SAMPLE_HEADERS_NOT_ANALYZED');
  const delimiter=analysis.delimiter==='tab'?'\t':analysis.delimiter;
  if(options.delimiter!==delimiter||options.line_ending!==analysis.line_ending||options.encoding!==analysis.encoding||options.include_header!==true)fail('CSV_OPTIONS_DO_NOT_MATCH_SAMPLE');
  return true;
}

export function validateXmlMappingAgainstSample(mapping, analysis) {
  if (!analysis || analysis.kind !== 'xml' || analysis.truncated) fail('XML_SAMPLE_STRUCTURE_UNAVAILABLE_OR_TRUNCATED');
  validateXmlMapping(mapping);
  if (mapping.root.name !== analysis.root_element) fail('XML_PROFILE_ROOT_DOES_NOT_MATCH_SAMPLE');
  const orders = analysis.child_order ?? [];
  function findNode(pathParts) {
    if (!pathParts.length || pathParts[0] !== mapping.root.name) return null;
    let children = mapping.root.children; let node = null;
    for (const part of pathParts.slice(1)) { node = children.find(item => item.name === part); if (!node) return null; children = node.children ?? []; }
    return { node, children };
  }
  for (const order of orders) {
    if (!order.parent_path) continue;
    const found = findNode(order.parent_path.split('/'));
    if (!found) fail('XML_PROFILE_SAMPLE_PATH_MISSING');
    const actual = found.children.map(item => item.name);
    if (actual.length !== order.child_names.length || actual.some((name,index)=>name!==order.child_names[index])) fail('XML_PROFILE_CHILD_ORDER_DOES_NOT_MATCH_SAMPLE');
  }
  const namespaceValues = new Set();
  function collectAttributes(attributes) { for (const [name,value] of Object.entries(attributes??{})) if ((name==='xmlns'||name.startsWith('xmlns:')) && (typeof value==='string'||typeof value==='number')) namespaceValues.add(String(value)); }
  collectAttributes(mapping.root.attributes);
  function walk(nodes){for(const node of nodes??[]){collectAttributes(node.attributes);walk(node.children);}}
  walk(mapping.root.children);
  for (const uri of analysis.namespace_uris ?? []) if (!namespaceValues.has(uri)) fail('XML_PROFILE_NAMESPACE_DOES_NOT_MATCH_SAMPLE');
  return true;
}



export function suggestXmlMappingFromAnalysis(analysis) {
  if (!analysis || analysis.kind !== 'xml' || analysis.truncated || !analysis.root_element) fail('XML_SAMPLE_STRUCTURE_UNAVAILABLE_OR_TRUNCATED');
  const childOrder = new Map((analysis.child_order ?? []).map(item => [item.parent_path, item.child_names ?? []]));
  const proposals = new Map((analysis.mapping_proposals?.proposals ?? []).map(item => [item.source_name, item]));
  const declarations = new Map();
  for (const item of analysis.namespace_declarations ?? []) {
    const values = declarations.get(item.element_path) ?? {};
    values[item.name] = item.uri;
    declarations.set(item.element_path, values);
  }
  function makeChildren(parentPath, names, depth = 0) {
    if (depth > 16) fail('XML_MAPPING_DEPTH_EXCEEDED');
    return names.map(name => {
      const path = `${parentPath}/${name}`;
      const nested = childOrder.get(path) ?? [];
      const node = { name };
      const attrs = declarations.get(path);
      if (attrs && Object.keys(attrs).length) node.attributes = attrs;
      if (nested.length) node.children = makeChildren(path, nested, depth + 1);
      else {
        const proposal = proposals.get(path);
        if (proposal?.review_status === 'human_approval_required' && proposal.target_field === 'container_numbers') {
          node.repeat = 'container_numbers';
          node.repeat_value = true;
        } else if (proposal?.review_status === 'human_approval_required' && proposal.target_field) node.field = proposal.target_field;
        else node.default = '';
      }
      return node;
    });
  }
  const rootName = analysis.root_element;
  const rootAttrs = declarations.get(rootName) ?? {};
  return { root: { name: rootName, ...(Object.keys(rootAttrs).length ? { attributes: rootAttrs } : {}), children: makeChildren(rootName, childOrder.get(rootName) ?? []) } };
}
