import { inflateRawSync } from 'node:zlib';
import { analyseFormatSample } from './format-sample-analysis.mjs';

const LIMITS = Object.freeze({ entries: 600, entryBytes: 12 * 1024 * 1024, totalBytes: 40 * 1024 * 1024, ratio: 100 });
function fail(code) { const error = new Error(code); error.code = code; throw error; }
const CRC_TABLE = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); table[n] = c >>> 0; } return table; })();
function crc32(bytes) { let c = 0xffffffff; for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function safePath(name) { if (!name || name.length > 512 || name.startsWith('/') || name.includes('\\') || name.includes('\0') || /^[A-Za-z]:/.test(name) || name.split('/').some(p => p === '..' || p === '.')) fail('FORMAT_SAMPLE_ARCHIVE_PATH_UNSAFE'); return name; }
function readZip(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 22) fail('FORMAT_SAMPLE_ARCHIVE_INVALID');
  const min = Math.max(0, bytes.length - 65_557); let eocd = -1;
  for (let i = bytes.length - 22; i >= min; i--) if (bytes.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) fail('FORMAT_SAMPLE_ARCHIVE_INVALID');
  const disk = bytes.readUInt16LE(eocd + 4), centralDisk = bytes.readUInt16LE(eocd + 6), diskEntries = bytes.readUInt16LE(eocd + 8), totalEntries = bytes.readUInt16LE(eocd + 10), centralSize = bytes.readUInt32LE(eocd + 12), centralOffset = bytes.readUInt32LE(eocd + 16), commentLength = bytes.readUInt16LE(eocd + 20);
  if (disk || centralDisk || diskEntries !== totalEntries || totalEntries > LIMITS.entries || eocd + 22 + commentLength !== bytes.length || centralOffset + centralSize > eocd || totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) fail('FORMAT_SAMPLE_ARCHIVE_LIMIT_OR_FORMAT_INVALID');
  const files = new Map(); let cursor = centralOffset, total = 0;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 0x02014b50) fail('FORMAT_SAMPLE_ARCHIVE_INVALID');
    const madeBy = bytes.readUInt16LE(cursor + 4), flags = bytes.readUInt16LE(cursor + 8), method = bytes.readUInt16LE(cursor + 10), crc = bytes.readUInt32LE(cursor + 16), compressed = bytes.readUInt32LE(cursor + 20), uncompressed = bytes.readUInt32LE(cursor + 24), nameLen = bytes.readUInt16LE(cursor + 28), extraLen = bytes.readUInt16LE(cursor + 30), commentLen = bytes.readUInt16LE(cursor + 32), external = bytes.readUInt32LE(cursor + 38), localOffset = bytes.readUInt32LE(cursor + 42);
    const end = cursor + 46 + nameLen + extraLen + commentLen; if (end > bytes.length || nameLen === 0 || compressed === 0xffffffff || uncompressed === 0xffffffff || localOffset === 0xffffffff) fail('FORMAT_SAMPLE_ARCHIVE_INVALID');
    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen); const decodedName = nameBytes.toString('utf8'); if (decodedName.includes('\ufffd') || (nameBytes.some(x=>x>0x7f) && !(flags & 0x800))) fail('FORMAT_SAMPLE_ARCHIVE_FILENAME_ENCODING_INVALID'); const name = safePath(decodedName);
    if (files.has(name) || (flags & 1) || (flags & 0x40) || ![0, 8].includes(method)) fail('FORMAT_SAMPLE_ARCHIVE_ENTRY_UNSUPPORTED');
    const unix = (madeBy >>> 8) === 3, mode = external >>> 16; if (unix && (mode & 0xf000) === 0xa000) fail('FORMAT_SAMPLE_ARCHIVE_SYMLINK_FORBIDDEN');
    if (uncompressed > LIMITS.entryBytes || (compressed === 0 ? uncompressed > 0 : uncompressed / compressed > LIMITS.ratio)) fail('FORMAT_SAMPLE_ARCHIVE_EXPANSION_LIMIT');
    total += uncompressed; if (total > LIMITS.totalBytes) fail('FORMAT_SAMPLE_ARCHIVE_EXPANSION_LIMIT');
    if (localOffset + 30 > bytes.length || bytes.readUInt32LE(localOffset) !== 0x04034b50) fail('FORMAT_SAMPLE_ARCHIVE_INVALID');
    const localFlags = bytes.readUInt16LE(localOffset + 6), localMethod = bytes.readUInt16LE(localOffset + 8), localCrc = bytes.readUInt32LE(localOffset + 14), localCompressed = bytes.readUInt32LE(localOffset + 18), localUncompressed = bytes.readUInt32LE(localOffset + 22);
    if (localFlags !== flags || localMethod !== method || (!(flags & 8) && (localCrc !== crc || localCompressed !== compressed || localUncompressed !== uncompressed))) fail('FORMAT_SAMPLE_ARCHIVE_INVALID');
    const localNameLen = bytes.readUInt16LE(localOffset + 26), localExtraLen = bytes.readUInt16LE(localOffset + 28), dataStart = localOffset + 30 + localNameLen + localExtraLen, dataEnd = dataStart + compressed;
    if (dataEnd > centralOffset || dataEnd > bytes.length || bytes.toString('utf8', localOffset + 30, localOffset + 30 + localNameLen) !== name) fail('FORMAT_SAMPLE_ARCHIVE_INVALID');
    const packed = bytes.subarray(dataStart, dataEnd); let content;
    try { content = method === 0 ? Buffer.from(packed) : inflateRawSync(packed, { maxOutputLength: LIMITS.entryBytes }); } catch { fail('FORMAT_SAMPLE_ARCHIVE_DECOMPRESSION_FAILED'); }
    if (content.length !== uncompressed || crc32(content) !== crc) fail('FORMAT_SAMPLE_ARCHIVE_INTEGRITY_FAILED');
    files.set(name, content); cursor = end;
  }
  if (cursor !== centralOffset + centralSize) fail('FORMAT_SAMPLE_ARCHIVE_INVALID');
  return files;
}
function xmlText(xml) {
  if (typeof xml !== 'string' || xml.length > 12 * 1024 * 1024 || xml.includes('\ufffd') || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) fail('FORMAT_SAMPLE_OFFICE_XML_UNSAFE');
  try { analyseFormatSample({ bytes: Buffer.from(xml, 'utf8'), format: 'xml', scanStatus: 'clean' }); } catch { fail('FORMAT_SAMPLE_OFFICE_XML_MALFORMED'); }
  if (/<(?:[A-Za-z_][\w.-]*:)?(?:Relationship)\b[^>]*TargetMode\s*=\s*["']External["']/i.test(xml)) fail('FORMAT_SAMPLE_OFFICE_EXTERNAL_RELATIONSHIP');
  return xml;
}
function decodeXml(value) { return value.replace(/&(?:amp|lt|gt|quot|apos);/g, x => ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"})[x]); }
function textRuns(xml, tag) { const out = []; const re = new RegExp(`<(?:(?:[A-Za-z_][\\w.-]*):)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:(?:[A-Za-z_][\\w.-]*):)?${tag}\\s*>`, 'g'); for (const m of xml.matchAll(re)) out.push(decodeXml([...m[1].matchAll(/<(?:(?:[A-Za-z_][\w.-]*):)?t\b[^>]*>([\s\S]*?)<\/(?:(?:[A-Za-z_][\w.-]*):)?t\s*>/g)].map(x => x[1]).join(''))); return out; }
function officeParts(bytes, format) {
  const files = readZip(bytes); const names = [...files.keys()];
  if (!files.has('[Content_Types].xml') || !names.some(x => x.endsWith('.rels'))) fail('FORMAT_SAMPLE_OFFICE_PACKAGE_INVALID');
  const forbidden = names.filter(x => /(?:^|\/)(?:vbaProject\.bin|embeddings\/|externalLinks\/|oleObject|activeX\/|customUI\/|connections\.xml|queryTables\/|pivotCache\/|webExtensions\/)/i.test(x)); if (forbidden.length) fail('FORMAT_SAMPLE_OFFICE_ACTIVE_CONTENT_FORBIDDEN');
  for (const [name, data] of files) if (name.endsWith('.rels') || name.endsWith('.xml')) xmlText(data.toString('utf8'));
  if (format === 'docx') {
    const doc = files.get('word/document.xml'); if (!doc) fail('FORMAT_SAMPLE_DOCX_DOCUMENT_MISSING');
    const xml = xmlText(doc.toString('utf8')); const paragraphs = [...xml.matchAll(/<(?:[\w.-]+:)?p\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?p\s*>/g)].map(m => [...m[1].matchAll(/<(?:[\w.-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?t\s*>/g)].map(x => decodeXml(x[1])).join('')).filter(Boolean);
    return { format, paragraph_count: paragraphs.length, line_count: paragraphs.length, character_count: paragraphs.join('\n').length, non_empty_line_count: paragraphs.length, text_available: paragraphs.length > 0, parser_scope: 'document_body_text_only', embedded_media_count: names.filter(x => x.startsWith('word/media/')).length };
  }
  const workbook = files.get('xl/workbook.xml'); if (!workbook) fail('FORMAT_SAMPLE_XLSX_WORKBOOK_MISSING');
  const wb = xmlText(workbook.toString('utf8')); const rels = files.get('xl/_rels/workbook.xml.rels'); if (!rels) fail('FORMAT_SAMPLE_XLSX_RELATIONSHIPS_MISSING'); const relXml = xmlText(rels.toString('utf8'));
  const relMap = new Map([...relXml.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)].map(m => { const id = /\bId=["']([^"']+)["']/.exec(m[1])?.[1], target = /\bTarget=["']([^"']+)["']/.exec(m[1])?.[1]; return [id, target]; }).filter(x => x[0] && x[1]));
  const shared = files.get('xl/sharedStrings.xml'); const sharedStrings = []; if (shared) { const sharedXml = xmlText(shared.toString('utf8')); for (const m of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) { if (sharedStrings.length >= 200_000) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED'); sharedStrings.push([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => decodeXml(x[1])).join('')); } }
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?\s*>/g)) {
    if (sheets.length >= 100) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED');
    const name = /\bname=["']([^"']+)["']/.exec(m[1])?.[1] ?? 'Sheet'; const rid = /\br:id=["']([^"']+)["']/.exec(m[1])?.[1]; const target = relMap.get(rid); if (!target || target.startsWith('/') || target.includes('..') || target.includes('\\')) fail('FORMAT_SAMPLE_XLSX_RELATIONSHIP_UNSAFE');
    const path = target.startsWith('xl/') ? target : `xl/${target.replace(/^\.\//,'')}`;
    const sheet = files.get(path); if (!sheet) fail('FORMAT_SAMPLE_XLSX_SHEET_MISSING');
    const xml = xmlText(sheet.toString('utf8')); const rows = []; for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) { rows.push(rowMatch); if (rows.length > 10001) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED'); }
    const headerCells = [...(rows[0]?.[1] ?? '').matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)];
    const headers = new Map();
    for (const cell of headerCells) {
      const ref = /\br=["']([A-Z]+)\d+["']/.exec(cell[1])?.[1];
      const index = ref ? [...ref].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1 : -1;
      const type = /\bt=["']([^"']+)["']/.exec(cell[1])?.[1];
      const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cell[2])?.[1] ?? [...cell[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x=>x[1]).join('');
      if (index >= 0) headers.set(index, type === 's' ? sharedStrings[Number(raw)] ?? `column_${index+1}` : decodeXml(raw) || `column_${index+1}`);
    }
    const columns = new Map([...headers.entries()].map(([index,header])=>[index,{index,name:header,non_empty_samples:0,observed_types:new Set()}]));
    let nonEmptyRows = 0, formulaCount = 0;
    for (const [rowIndex,row] of rows.slice(0,10001).entries()) {
      const cells = [...row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)]; if (cells.length > 500) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED'); if (!cells.length) continue; nonEmptyRows++;
      for (const cell of cells) {
        const ref = /\br=["']([A-Z]+)\d+["']/.exec(cell[1])?.[1]; if (!ref) continue;
        const index = [...ref].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1; if(index>=250) fail('FORMAT_SAMPLE_ANALYSIS_LIMIT_EXCEEDED');
        const type = /\bt=["']([^"']+)["']/.exec(cell[1])?.[1]; const hasFormula = /<f\b/i.test(cell[2]); if (hasFormula) formulaCount++;
        if (rowIndex === 0 || hasFormula) continue;
        const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cell[2])?.[1] ?? [...cell[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x=>x[1]).join('');
        const value = type === 's' ? sharedStrings[Number(raw)] : decodeXml(raw); if (value === undefined || !String(value).trim()) continue;
        const column = columns.get(index) ?? {index,name:`column_${index+1}`,non_empty_samples:0,observed_types:new Set()};
        column.non_empty_samples++; column.observed_types.add(type === 'n' ? 'number' : 'text'); columns.set(index,column);
      }
    }
    const sorted = [...columns.values()].sort((a,b)=>a.index-b.index).map(c=>({...c,observed_types:[...c.observed_types].sort()}));
    sheets.push({name,row_count:Math.max(0,nonEmptyRows-1),column_count:sorted.length,formula_count:formulaCount,columns:sorted});
  }
  return {format:'xlsx',sheet_count:sheets.length,sheets,parser_scope:'cell_values_and_first_row_headers_only',shared_string_count:sharedStrings.length};
}
export function inspectOfficeArchive(bytes, format) { if (!['xlsx','docx'].includes(format)) fail('FORMAT_SAMPLE_OFFICE_FORMAT_UNSUPPORTED'); return officeParts(bytes, format); }
