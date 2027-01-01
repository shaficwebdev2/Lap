function clean(value) { return String(value ?? '').replace(/\s+/g, ' ').trim(); }
function evidence(pageNumber, sourceText, pageConfidence = null) {
  return { pageNumber, sourceText: clean(sourceText).slice(0, 4000), pageConfidence };
}
function field(name, value, sources, risk = 'high', reason = 'DETERMINISTIC_LABEL_OR_TABLE_MATCH') {
  const present = value !== null && value !== undefined && value !== '';
  const items = sources == null ? [] : (Array.isArray(sources) ? sources : [sources]);
  const scores = items.map(x => x.pageConfidence).filter(x => Number.isFinite(x) && x >= 0 && x <= 1);
  const ocrConfidence = scores.length ? Number((scores.reduce((a,b)=>a+b,0)/scores.length).toFixed(4)) : null;
  return {
    field_name:name, candidate_index:1, value_json:present?value:null,
    field_state:present?'present':'missing', ocr_confidence:ocrConfidence,
    extraction_confidence:null, confidence_status:'uncalibrated', calibration_version:null,
    reason_codes:[present?reason:'FIELD_LABEL_NOT_FOUND', ...(ocrConfidence===null?[]:['OCR_PAGE_CONFIDENCE_PROXY_NOT_FIELD_ACCURACY'])],
    validation_status:'not_evaluated', conflict_status:'none', risk_level:risk, review_required:true,
    _evidence:present?items:[],
  };
}
function parseNumber(raw) {
  const s=clean(raw).replace(/,/g,'');
  if(!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const n=Number(s); return Number.isFinite(n)&&n>=0&&n<=1e12?n:null;
}
function findLabel(lines, regex, transform=x=>clean(x)) {
  for(let i=0;i<lines.length;i++) { const item=lines[i]; const m=item.text.match(regex); if(m?.[1]) return {value:transform(m[1]),source:evidence(item.pageNumber,item.text,item.pageConfidence)}; if(m && lines[i+1] && lines[i+1].pageNumber===item.pageNumber && !/^(?:shipper|consignee|notify party|packing list no|packing note no|date|invoice ref|reference invoice|p\.?o\.? number|country of origin|total packages|total net weight|total gross weight|total volume|shipping marks|container)\s*:/i.test(lines[i+1].text)) return {value:transform(lines[i+1].text),source:evidence(item.pageNumber,`${item.text}\n${lines[i+1].text}`,item.pageConfidence)}; }
  return null;
}
function parseRows(pages) {
  const rows=[];
  for(const page of pages) {
    const lines=String(page.text??'').split(/\r?\n/);
    const header=lines.findIndex(line=>/carton\s+no\.?|package\s+no\.?/i.test(line)&&/description|contents/i.test(line)&&/qty|pieces/i.test(line)&&/net\s+(?:weight|wt)/i.test(line)&&/gross\s+(?:weight|wt)/i.test(line));
    if(header<0) continue;
    for(let i=header+1;i<lines.length;i++) {
      const raw=lines[i]; const t=raw.trim();
      if(!t) continue;
      if(/^(?:total\s+packages|total\s+net\s+weight|total\s+gross\s+weight|total\s+volume|shipping\s+marks|container\s*:)/i.test(t)) break;
      const start=t.match(/^((?:\d+\s*[-–]\s*\d+)|(?:[A-Z]{2,5}-\d{3,}(?:\s+to\s+[A-Z]{2,5}-\d{3,})?))\s+(.+)$/i);
      if(!start) continue;
      let joined=t;
      // Some PDFs wrap each package row: package/carton and description on one line,
      // numeric quantity/weights on the following line. Join only that adjacent line.
      const hasDimensionalRow=/(?<![A-Za-z0-9-])(\d[\d,]*)\s+(?:[A-Za-z][\s\S]*?\s+)?(\d+\.\d+)\s+(\d+\.\d+)\s+\d+\s*x/i.test(joined);
      if(!hasDimensionalRow && lines[i+1] && !/^\s*(?:\d+\s*[-–]\s*\d+|[A-Z]{2,5}-\d{3,})\b/i.test(lines[i+1])) joined+=` ${lines[i+1].trim()}`;
      const dimensionMatch=joined.match(/(?<![A-Za-z0-9-])(\d[\d,]*)\s+(?:[A-Za-z][\s\S]*?\s+)?(\d+\.\d+)\s+(\d+\.\d+)\s+\d+\s*x/i);
      const m=dimensionMatch ? {0:dimensionMatch[0],1:dimensionMatch[1],2:dimensionMatch[2],3:dimensionMatch[3],index:dimensionMatch.index} : [...joined.matchAll(/(\d[\d,]*)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)(?=\s|$)/g)].at(-1);
      if(!m) continue;
      const q=parseNumber(m[1]), n=parseNumber(m[2]), g=parseNumber(m[3]);
      const description=clean(joined.slice(start[1].length,m.index));
      if(q===null||n===null||g===null||!description) continue;
      rows.push({carton_reference:start[1],description,quantity:q,net_weight_kg:n,gross_weight_kg:g,page_number:Number(page.pageNumber),source_text:joined.slice(0,4000)});
    }
  }
  return rows;
}

export function extractPackingListFields({pages,layoutPages=[],ocrEngine=null}) {
  if(!Array.isArray(pages)||!pages.length) throw new Error('FIELD_EXTRACTION_PAGES_REQUIRED');
  const lines=pages.flatMap(p=>String(p.text??'').split(/\r?\n/).map(t=>({pageNumber:Number(p.pageNumber),text:t.trim(),pageConfidence:p.confidence??null})).filter(x=>x.text&&Number.isSafeInteger(x.pageNumber)&&x.pageNumber>0));
  const packingNo=findLabel(lines,/^(?:packing\s+list\s+no\.?|packing\s+note\s+no\.?)\s*:\s*(.*)$/i);
  const date=findLabel(lines,/^date\s*:\s*(.+)$/i);
  const shipper=findLabel(lines,/^(?:shipper|from)\s*:\s*(.*)$/i);
  const consignee=findLabel(lines,/^(?:consignee|ship\s+to)\s*:\s*(.*)$/i);
  const invoiceRef=findLabel(lines,/^(?:invoice\s+ref(?:erence)?|reference\s+invoice)\s*:\s*(.*)$/i);
  const po=findLabel(lines,/^(?:p\.?o\.?\s*(?:number|no\.?))\s*:\s*(.*)$/i);
  const totalPackages=findLabel(lines,/^total\s+packages\s*:\s*(.*)$/i);
  const totalNet=findLabel(lines,/^total\s+net\s+weight\s*:\s*([\d,.]*\s*(?:kg|kgs|kilograms?)?)/i);
  const totalGross=findLabel(lines,/^total\s+gross\s+weight\s*:\s*([\d,.]*\s*(?:kg|kgs|kilograms?)?)/i);
  const volume=findLabel(lines,/^total\s+volume\s*:\s*([\d,.]*\s*(?:cbm|m3|m³)?)/i);
  const country=findLabel(lines,/^country\s+of\s+origin\s*:\s*(.+)$/i);
  const container=findLabel(lines,/^container\s*:\s*([A-Z]{4}\s*\d{7})/i);
  const marks=findLabel(lines,/^shipping\s+marks\s*:\s*(.+)$/i);
  const rows=parseRows(layoutPages.length?layoutPages:pages);
  const fields=[
    field('packing_list_number',packingNo?.value,packingNo?.source,'critical'),
    field('packing_list_date',date?.value,date?.source,'high'),
    field('shipper',shipper?.value,shipper?.source,'critical'),
    field('consignee',consignee?.value,consignee?.source,'critical'),
    field('invoice_reference',invoiceRef?.value,invoiceRef?.source,'high'),
    field('purchase_order_number',po?.value,po?.source,'normal'),
    field('total_packages',totalPackages?.value,totalPackages?.source,'critical'),
    field('total_net_weight',totalNet?.value,totalNet?.source,'high'),
    field('total_gross_weight',totalGross?.value,totalGross?.source,'critical'),
    field('total_volume',volume?.value,volume?.source,'high'),
    field('country_of_origin',country?.value,country?.source,'high'),
    field('container_number',container?.value?.replace(/\s+/g,' ').toUpperCase(),container?.source,'critical'),
    field('shipping_marks',marks?.value,marks?.source,'normal'),
    field('line_items',rows.length?rows:null,rows.map(r=>evidence(r.page_number,r.source_text)),'critical','DETERMINISTIC_POSITIONAL_TABLE_MATCH'),
  ];
  const evidenceKind=ocrEngine==='native_utf8'?'native_text':(ocrEngine&&ocrEngine!=='poppler_pdftotext'?'ocr_text':'digital_pdf_text');
  const evidenceRecords=fields.flatMap(f=>f._evidence.map(e=>({field_name:f.field_name,candidate_index:1,page_number:e.pageNumber,source_text:e.sourceText,bounding_box:null,table_reference:null,evidence_kind:evidenceKind})));
  const cleanFields=fields.map(({_evidence,...f})=>f);
  const totals={
    package_rows:rows.length,
    sum_row_net_weight_kg:rows.length?Number(rows.reduce((s,r)=>s+r.net_weight_kg,0).toFixed(3)):null,
    sum_row_gross_weight_kg:rows.length?Number(rows.reduce((s,r)=>s+r.gross_weight_kg,0).toFixed(3)):null,
    arithmetic_status:'not_evaluated',
  };
  const net=totalNet?.value.match(/[\d,.]+/), gross=totalGross?.value.match(/[\d,.]+/);
  const netN=net?parseNumber(net[0]):null, grossN=gross?parseNumber(gross[0]):null;
  if(rows.length&&netN!==null&&grossN!==null) {
    const netMatch=Math.abs(totals.sum_row_net_weight_kg-netN)<=0.01;
    const grossMatch=Math.abs(totals.sum_row_gross_weight_kg-grossN)<=0.01;
    totals.arithmetic_status=netMatch&&grossMatch?'pass':'warning';
    const lineItems=cleanFields.find(f=>f.field_name==='line_items');
    if(lineItems) { lineItems.validation_status=totals.arithmetic_status; lineItems.reason_codes.push(netMatch&&grossMatch?'ROW_WEIGHT_SUMS_MATCH_PRINTED_TOTALS_NOT_ACCURACY_SCORE':'ROW_WEIGHT_SUMS_DIFFER_FROM_PRINTED_TOTALS_REVIEW_REQUIRED'); }
    if(!netMatch) { const f=cleanFields.find(x=>x.field_name==='total_net_weight'); if(f) { f.validation_status='warning'; f.reason_codes.push('ROW_NET_WEIGHT_SUM_MISMATCH'); } }
    if(!grossMatch) { const f=cleanFields.find(x=>x.field_name==='total_gross_weight'); if(f) { f.validation_status='warning'; f.reason_codes.push('ROW_GROSS_WEIGHT_SUM_MISMATCH'); } }
  }
  return {schemaVersion:'packing-list-v1.0.0',fields:cleanFields,evidence:evidenceRecords,totals,requiresHumanReview:true};
}
