const MAX_COLUMNS = 250;
const MAX_ROWS = 10_000;
const MAX_FIELDS = 500;
const MAX_CELL_CHARS = 100_000;
function fail(code) { const error = new Error(code); error.code = code; throw error; }

function detectDelimiter(text) {
  const first = text.split(/\r?\n/u).find(line => line.trim()) ?? '';
  const candidates = [',', ';', '\t', '|'];
  let best = ',', bestCount = -1;
  for (const candidate of candidates) {
    let count = 0, quoted = false;
    for (let i = 0; i < first.length; i++) { const c = first[i]; if (c === '"' && first[i + 1] === '"' && quoted) i++; else if (c === '"') quoted = !quoted; else if (!quoted && c === candidate) count++; }
    if (count > bestCount) { best = candidate; bestCount = count; }
  }
  const tied = candidates.filter(candidate => { let count=0, quoted=false; for(let i=0;i<first.length;i++){const c=first[i];if(c==='\"'&&first[i+1]==='\"'&&quoted)i++;else if(c==='\"')quoted=!quoted;else if(!quoted&&c===candidate)count++;}return count===bestCount; });
  if (bestCount > 0 && tied.length > 1) return null;
  return best;
}
function parseCsv(text, delimiter) {
  const rows = []; let row = [], field = '', quoted = false, afterQuote = false;
  const pushField = () => { row.push(field); if (row.length > MAX_COLUMNS) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED'); field = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; afterQuote = true; }
      else field += c;
    } else if (afterQuote) {
      if (c === delimiter) { pushField(); afterQuote = false; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; pushField(); afterQuote = false; if (row.some(x => x.length)) rows.push(row); row = []; }
      else if (c === ' ' || c === '\t') { /* allow RFC-style whitespace after closing quote */ }
      else fail('FORMAT_SAMPLE_CSV_MALFORMED');
    } else if (c === '"') { if (field.length) fail('FORMAT_SAMPLE_CSV_MALFORMED'); quoted = true; }
    else if (c === delimiter) pushField();
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; pushField(); if (row.some(x => x.length)) rows.push(row); row = []; }
    else field += c;
    if (field.length > MAX_CELL_CHARS) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED');
    if (rows.length > MAX_ROWS + 1) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED');
  }
  if (quoted) fail('FORMAT_SAMPLE_CSV_MALFORMED');
  pushField(); if (row.some(x => x.length)) rows.push(row);
  if (rows.length > MAX_ROWS + 1) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED');
  return rows;
}
function valueType(value) {
  if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) return 'date';
  if (/^-?\d+(?:\.\d+)?$/u.test(value)) return 'number';
  if (/^(?:true|false|yes|no)$/iu.test(value)) return 'boolean';
  return 'text';
}
function analyseCsv(text) {
  const hasBom=text.startsWith('\uFEFF');if(hasBom)text=text.slice(1);
  const hasCRLF=text.includes('\r\n'),hasLoneLF=/(?<!\r)\n/u.test(text),hasLoneCR=/\r(?!\n)/u.test(text);if(hasLoneCR||(hasCRLF&&hasLoneLF))fail('FORMAT_SAMPLE_CSV_LINE_ENDING_AMBIGUOUS');
  const delimiter = detectDelimiter(text); if (delimiter === null) fail('FORMAT_SAMPLE_CSV_DELIMITER_AMBIGUOUS'); const rows = parseCsv(text, delimiter);
  if (!rows.length) return { kind: 'csv', delimiter: delimiter === '\t' ? 'tab' : delimiter, headers: [], row_count: 0, duplicate_headers: [], column_count: 0, columns: [] };
  const headers = rows[0].map(v => v);if(headers.some(v=>!v.trim()))fail('FORMAT_SAMPLE_CSV_HEADER_EMPTY');
  if (headers.length > MAX_COLUMNS) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED');
  const normalized = headers.map(x => x.normalize('NFKC').trim().toLocaleLowerCase('en'));
  const duplicate = [...new Set(normalized.filter((x, i) => normalized.indexOf(x) !== i))];
  const dataRows = rows.slice(1);
  const inconsistentRowCount = dataRows.filter(r => r.length !== headers.length).length;
  const columns = headers.map((name, i) => {
    const vals = dataRows.map(r => r[i] ?? '').filter(v => v !== '').slice(0, MAX_ROWS);
    return { index: i, name, non_empty_samples: Math.min(vals.length, 100), observed_types: [...new Set(vals.map(valueType))].sort() };
  });
  return { kind: 'csv', delimiter: delimiter === '\t' ? 'tab' : delimiter, line_ending: hasCRLF ? 'CRLF' : 'LF', encoding: hasBom ? 'utf-8-bom' : 'utf-8', header_assumption: 'first_row_treated_as_header_requires_human_confirmation', headers, row_count: dataRows.length, column_count: headers.length, duplicate_headers: duplicate, inconsistent_row_count: inconsistentRowCount, columns, format_hints_are_unapproved: true };
}
function analyseXml(text, kind) {
  if (text.length > 10 * 1024 * 1024) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED');
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) fail('FORMAT_SAMPLE_XML_DTD_FORBIDDEN');
  const tagPattern = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>/gu;
  const stack = [], counts = new Map(), pathCounts = new Map(), prefixes = new Set(), namespaceUris = new Set(), attributeNames = new Set(), namespaceDeclarations = [], childOrders = new Map(), elementSequence = [];
  let root = null, elementCount = 0, rootClosed = false, cursor = 0;
  for (const match of text.matchAll(tagPattern)) {
    const token = match[0], between = text.slice(cursor, match.index);
    if (!stack.length && between.trim()) fail('FORMAT_SAMPLE_XML_MALFORMED');
    cursor = match.index + token.length;
    if (token.startsWith('<!--') || token.startsWith('<?') || token.startsWith('<![CDATA[')) continue;
    if (/^<\s*!/u.test(token)) fail('FORMAT_SAMPLE_XML_MALFORMED');
    const closing = /^<\s*\/\s*([A-Za-z_][\w.:-]*)\s*>$/u.exec(token);
    if (closing) { if (stack.pop() !== closing[1]) fail('FORMAT_SAMPLE_XML_MALFORMED'); if (!stack.length) rootClosed = true; continue; }
    const opening = /^<\s*([A-Za-z_][\w.:-]*)(?:\s+[^<>]*?)?\s*(\/?)>$/u.exec(token);
    if (!opening) fail('FORMAT_SAMPLE_XML_MALFORMED');
    const name = opening[1];
    const attrText=token.slice(name.length+1,-(opening[2]?2:1));
    for(const attr of attrText.matchAll(/([A-Za-z_][\w.:-]*)\s*=\s*(['"])(.*?)\2/gu)){attributeNames.add(attr[1]);if(attr[1]==='xmlns'||attr[1].startsWith('xmlns:')){namespaceUris.add(attr[3]);namespaceDeclarations.push({element_path:[...stack,name].join('/'),name:attr[1],uri:attr[3]});}}
    if (rootClosed) fail('FORMAT_SAMPLE_XML_MALFORMED'); if (!root) root = name; else if (!stack.length) fail('FORMAT_SAMPLE_XML_MALFORMED');
    elementCount++; counts.set(name, (counts.get(name) ?? 0) + 1); const parentPath=stack.join('/');const path = [...stack, name].join('/'); pathCounts.set(path, (pathCounts.get(path) ?? 0) + 1);
    const ordered=childOrders.get(parentPath)??[];if(!ordered.includes(name))ordered.push(name);childOrders.set(parentPath,ordered);if(elementSequence.length<10000)elementSequence.push(path);
    if (name.includes(':')) prefixes.add(name.split(':')[0]);
    if (!opening[2]) stack.push(name); else if (!stack.length) rootClosed = true;
    if (elementCount > 100_000) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED');
  }
  if (!root || stack.length || !rootClosed || text.slice(cursor).trim()) fail('FORMAT_SAMPLE_XML_MALFORMED');
  return { kind, root_element: root, element_count: elementCount, unique_element_count: counts.size, elements: [...counts.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(0,MAX_FIELDS).map(([name,occurrences])=>({name,occurrences})), element_paths: [...pathCounts.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(0,MAX_FIELDS).map(([path,occurrences])=>({path,occurrences})), truncated: counts.size > MAX_FIELDS || pathCounts.size > MAX_FIELDS, namespace_prefixes: [...prefixes].sort(), namespace_uris: [...namespaceUris].sort(), attribute_names: [...attributeNames].sort(), namespace_declarations: namespaceDeclarations, child_order: [...childOrders.entries()].map(([parent_path,child_names])=>({parent_path,child_names})), element_sequence: elementSequence, element_sequence_truncated: elementCount>elementSequence.length };
}
export function analyseFormatSample({ bytes, format, scanStatus = 'clean' }) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) fail('FORMAT_SAMPLE_EMPTY');
  if (scanStatus === 'quarantined' || scanStatus === 'rejected') fail('FORMAT_SAMPLE_NOT_CLEARED_FOR_ANALYSIS');
  if (!['csv', 'xml', 'xsd', 'text'].includes(format)) return { status: 'manual_review_required', reason: 'This file type requires a dedicated safe parser or OCR/archive inspection before structural analysis.', format };
  const text = bytes.toString('utf8'); if (text.includes('\ufffd') || bytes.includes(0)) fail('FORMAT_SAMPLE_INVALID_TEXT_ENCODING');
  let structure;
  if (format === 'csv') structure = analyseCsv(text);
  else if (format === 'xml' || format === 'xsd') structure = analyseXml(text, format);
  else if (format === 'text') structure = { kind: 'text', line_count: text.split(/\r?\n/u).length, character_count: text.length, non_empty_line_count: text.split(/\r?\n/u).filter(x => x.trim()).length };
  else return { status: 'manual_review_required', reason: 'This file type requires a dedicated safe parser or OCR/archive inspection before structural analysis.', format };
  return { status: 'analysis_ready', format, parser_version: '1.1.0', analysis_scope: 'structure_only_not_field_mapping', scan_status_at_analysis: scanStatus, ...structure };
}
