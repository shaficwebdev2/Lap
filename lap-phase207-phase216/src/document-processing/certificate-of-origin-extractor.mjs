function clean(value) { return String(value ?? '').replace(/\s+/g, ' ').trim().replace(/^[|:;\-–]+|[|:;\-–]+$/g, '').trim(); }
function ev(page, source, confidence = null) { return { pageNumber: Number(page), sourceText: clean(source).slice(0, 4000), pageConfidence: confidence }; }
function makeField(name, value, sources, risk = 'high', reason = 'CERTIFICATE_LABEL_MATCH_REQUIRES_HUMAN_CONFIRMATION') {
  const present = value !== null && value !== undefined && value !== '';
  const list = sources == null ? [] : Array.isArray(sources) ? sources : [sources];
  const scores = list.map(x => x.pageConfidence).filter(x => Number.isFinite(x) && x >= 0 && x <= 1);
  const ocr = scores.length ? Number((scores.reduce((a,b)=>a+b,0)/scores.length).toFixed(4)) : null;
  return { field_name:name, candidate_index:1, value_json:present?value:null, field_state:present?'present':'missing', ocr_confidence:ocr, extraction_confidence:null, confidence_status:'uncalibrated', calibration_version:null, reason_codes:[present?reason:'FIELD_LABEL_VALUE_NOT_FOUND',...(ocr===null?[]:['OCR_PAGE_CONFIDENCE_PROXY_NOT_FIELD_ACCURACY'])], validation_status:'not_evaluated', conflict_status:'none', risk_level:risk, review_required:true, _evidence:present?list:[] };
}
function find(lines, re, group = 1) {
  for (const x of lines) { const m=x.text.match(re); if(m?.[group]) return { value:clean(m[group]), source:ev(x.page,x.text,x.confidence) }; }
  return null;
}
function findColumn(lines, labelRegex, columnIndex) {
  for (let i=0;i<lines.length;i++) {
    if (!labelRegex.test(lines[i].text)) continue;
    const next=lines[i+1];
    if (!next) return null;
    const parts=next.text.split(/\s{3,}/).map(clean).filter(Boolean);
    const value=parts[columnIndex];
    if (value && !/^\d+\./.test(value)) return {value,source:ev(next.page,next.text,next.confidence)};
  }
  return null;
}
function parseParties(lines) {
  const start = lines.findIndex(x => /1\.\s*Exporter\s*\(Name and Address\)/i.test(x.text) && /2\.\s*Consignee/i.test(x.text));
  if (start < 0) return { exporter:null, consignee:null };
  const left=[], right=[];
  for (let i=start+1;i<lines.length;i++) {
    const line=lines[i].text;
    if (/^\s*3\.\s*Country of Origin/i.test(line)) break;
    const split=line.split(/\s{3,}/).map(clean).filter(Boolean);
    if (split.length >= 2) { left.push(split[0]); right.push(split.slice(1).join(' ')); }
    else if (clean(line)) left.push(clean(line));
  }
  const take = arr => arr.filter(x=>!/^\d+\./.test(x)).join(', ').replace(/,\s*,/g, ',');
  return { exporter:take(left)||null, consignee:take(right)||null };
}
function parseGoods(pages) {
  const rows=[];
  for (const page of pages) {
    const lines=String(page.text??'').split(/\r?\n/);
    const h=lines.findIndex(x=>/^\s*Item\s+Marks\s*&\s*Numbers\s+Description/i.test(x));
    if(h<0) continue;
    let current=null;
    const flush=()=>{ if(!current)return; const raw=clean(current.raw); const hs=[...raw.matchAll(/\b\d{4}\.\d{2}(?:\.\d{2})?\b/g)].at(-1)?.[0]??null; const qty=[...raw.matchAll(/(?:^|\s)([\d,]+(?:\.\d+)?)\s*(PCS|KGS?|KG|SETS?|CTNS?|CARTONS?|UNITS?)\b/gi)].at(-1); const marks=raw.match(/\b[A-Z0-9][A-Z0-9/-]{3,}\b/); let desc=raw.replace(/^\d+\s*/,''); if(hs) desc=desc.replace(hs,''); if(qty) desc=desc.replace(qty[0],''); if(marks) desc=desc.replace(marks[0],''); rows.push({ item_number:current.number, marks_and_numbers:marks?.[0]??null, description:clean(desc)||null, quantity:qty?Number(qty[1].replace(/,/g,'')):null, quantity_unit:qty?.[2]?.toUpperCase()??null, hs_code:hs, page_number:Number(page.pageNumber), source_text:current.raw.slice(0,4000), parse_status:hs&&qty?'parsed_with_label_pattern':'partial_requires_review' }); current=null; };
    for(let i=h+1;i<lines.length;i++) {
      const t=lines[i];
      if(/^\s*8\.\s*Certifying Authority/i.test(t)) break;
      const m=t.match(/^\s*(\d{1,3})\s{2,}(.+)$/);
      if(m) { flush(); current={number:Number(m[1]),raw:t}; }
      else if(current && clean(t) && !/^\s*Authorized Signature/i.test(t)) current.raw+=`\n${t}`;
    }
    flush();
  }
  return rows;
}
export function extractCertificateOfOriginFields({ pages, ocrEngine = null }) {
  if(!Array.isArray(pages)||!pages.length) throw new Error('FIELD_EXTRACTION_PAGES_REQUIRED');
  const lines=pages.flatMap(p=>String(p.text??'').split(/\r?\n/).map(text=>({page:Number(p.pageNumber),text,confidence:p.confidence??null})).filter(x=>clean(x.text)&&Number.isSafeInteger(x.page)&&x.page>0));
  const parties=parseParties(lines);
  const partySource=lines.find(x=>/1\.\s*Exporter\s*\(Name and Address\)/i.test(x.text));
  const get=(name,re,risk='high')=>{const x=find(lines,re);return makeField(name,x?.value,x?.source,risk);};
  const party=(name,value,risk)=>makeField(name,value,partySource?ev(partySource.page,partySource.text,partySource.confidence):null,risk);
  const rows=parseGoods(pages);
  const rowSources=rows.map(r=>ev(r.page_number,r.source_text));
  const fields=[
    get('certificate_number',/^\s*Certificate\s+No\s*:\s*(.+?)(?=\s+Date\s+of\s+Issue\s*:|$)/i,'critical'),
    get('issue_date',/\bDate\s+of\s+Issue\s*:\s*(.+)$/i,'high'),
    party('exporter',parties.exporter,'critical'),
    party('consignee',parties.consignee,'critical'),
    makeField('country_of_origin',findColumn(lines,/3\.\s*Country\s+of\s+Origin/i,0)?.value,findColumn(lines,/3\.\s*Country\s+of\s+Origin/i,0)?.source,'critical'),
    makeField('country_of_destination',findColumn(lines,/3\.\s*Country\s+of\s+Origin/i,1)?.value,findColumn(lines,/3\.\s*Country\s+of\s+Origin/i,1)?.source,'high'),
    makeField('transport_details',findColumn(lines,/5\.\s*Transport\s+Details/i,0)?.value,findColumn(lines,/5\.\s*Transport\s+Details/i,0)?.source,'high'),
    get('remarks',/^\s*6\.\s*Remarks\s*:\s*(.+)$/i,'normal'),
    get('invoice_reference',/\bInvoice\s+No\s*:\s*(.+)$/i,'high'),
    get('vessel_voyage',/^\s*Vessel\s*:\s*(.+?)(?=\s+L\/?C\s+No\s*:|$)/i,'high'),
    get('letter_of_credit_reference',/\bL\/?C\s+No\s*:\s*(.+)$/i,'normal'),
    get('certifying_authority',/^\s*Issued\s+under\s+the\s+authority\s+of\s+(.+)$/i,'critical'),
    (()=>{const i=lines.findIndex(x=>/^\s*The\s+.+?hereby\s+certifies\s+that\s+.+$/i.test(x.text));const x=i>=0?lines[i]:null;const next=x&&lines[i+1]&&/^Republic of|^[A-Z][a-z]/.test(clean(lines[i+1].text))?lines[i+1]:null;return makeField('origin_certification_statement',x?clean(`${x.text} ${next?.text??''}`):null,x?ev(x.page,`${x.text} ${next?.text??''}`,x.confidence):null,'critical');})(),
    makeField('goods_items',rows.length?rows:null,rowSources,'critical','CERTIFICATE_GOODS_TABLE_PATTERN_MATCH_REQUIRES_HUMAN_CONFIRMATION'),
  ];
  const evidenceKind=ocrEngine==='native_utf8'?'native_text':(ocrEngine&&ocrEngine!=='poppler_pdftotext'?'ocr_text':'digital_pdf_text');
  const evidence=fields.flatMap(f=>f._evidence.map(e=>({field_name:f.field_name,candidate_index:1,page_number:e.pageNumber,source_text:e.sourceText,bounding_box:null,table_reference:null,evidence_kind:evidenceKind})));
  const cleanFields=fields.map(({_evidence,...f})=>f);
  return {schemaVersion:'certificate-of-origin-v1.0.0',fields:cleanFields,evidence,diagnostics:{goods_item_count:rows.length,goods_rows_with_partial_parse:rows.filter(r=>r.parse_status!=='parsed_with_label_pattern').length,origin_claim_is_not_independently_verified:true,issuer_authenticity_not_verified:true},requiresHumanReview:true};
}
