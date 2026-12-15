const ALLOWED_SEVERITIES = new Set(['info','warning','blocker']);
const ALLOWED_RULES = new Set(['required','pattern','enum','number_min','number_max','integer','date_iso','non_empty_array','weight_positive','package_count_positive','identifier']);
const MAX_RULES = 500;
const MAX_ISSUES = 2000;

function getPath(root, path) {
  if (typeof path !== 'string' || !/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){0,7}$/i.test(path)) return undefined;
  return path.split('.').reduce((value, key) => value && typeof value === 'object' ? value[key] : undefined, root);
}
function numericValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const raw = value.trim().replace(/,/g, '');
  const match = raw.match(/^(-?\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|g|grams?|mt|tonnes?|tons?)?$/i);
  if (!match) return null;
  const n = Number(match[1]);
  if (!Number.isFinite(n)) return null;
  const unit = (match[2] ?? '').toLowerCase();
  const factor = /^(g|gram|grams)$/.test(unit) ? 0.001 : /^(mt|tonne|tonnes|ton|tons)$/.test(unit) ? 1000 : 1;
  return n * factor;
}
function issue(rule, code, message, actual = null) {
  return { code, field_name: rule.field_name, severity: rule.severity ?? 'blocker', message, details: actual == null ? {} : { actual } };
}
function isMissing(value, allowBlank = false) {
  return value === undefined || value === null || (!allowBlank && typeof value === 'string' && value.trim() === '');
}
function validateRule(data, rule) {
  const value = getPath(data, rule.field_name);
  const severity = rule.severity ?? 'blocker';
  if (!ALLOWED_SEVERITIES.has(severity) || !ALLOWED_RULES.has(rule.rule_code)) throw new Error('INVALID_VALIDATION_RULE');
  const normalized = { ...rule, severity };
  if (rule.rule_code === 'required') {
    return isMissing(value, Boolean(rule.params?.allow_blank)) ? [issue(normalized, 'REQUIRED_FIELD_MISSING', `Required field "${rule.field_name}" is missing.`)] : [];
  }
  if (isMissing(value)) return [];
  if (rule.rule_code === 'pattern') {
    const pattern = rule.params?.pattern;
    if (typeof pattern !== 'string' || pattern.length > 128 || /[()|\\]/.test(pattern) || /\.\*/.test(pattern) || /\+\+|\*\*|\{\d{4,}/.test(pattern)) throw new Error('INVALID_VALIDATION_PATTERN');
    let regex;
    try { regex = new RegExp(pattern, 'u'); } catch { throw new Error('INVALID_VALIDATION_PATTERN'); }
    return regex.test(String(value)) ? [] : [issue(normalized, 'FIELD_PATTERN_MISMATCH', `Field "${rule.field_name}" does not match the configured format.`, value)];
  }
  if (rule.rule_code === 'enum') {
    const allowed = rule.params?.values;
    if (!Array.isArray(allowed) || allowed.length < 1 || allowed.length > 100 || allowed.some(x => typeof x !== 'string')) throw new Error('INVALID_VALIDATION_ENUM');
    const v = String(value).trim().toLocaleLowerCase('en');
    return allowed.some(x => x.trim().toLocaleLowerCase('en') === v) ? [] : [issue(normalized, 'FIELD_VALUE_NOT_ALLOWED', `Field "${rule.field_name}" is not one of the configured allowed values.`, value)];
  }
  if (rule.rule_code === 'number_min' || rule.rule_code === 'number_max' || rule.rule_code === 'integer' || rule.rule_code === 'weight_positive' || rule.rule_code === 'package_count_positive') {
    if ((rule.rule_code === 'number_min' || rule.rule_code === 'number_max') && !Number.isFinite(Number(rule.params?.value))) throw new Error('INVALID_VALIDATION_NUMBER_PARAMETER');
    const n = numericValue(value);
    if (n === null) return [issue(normalized, 'FIELD_NOT_NUMERIC', `Field "${rule.field_name}" must contain a readable number.`, value)];
    if (rule.rule_code === 'number_min' && n < Number(rule.params?.value)) return [issue(normalized, 'FIELD_BELOW_MINIMUM', `Field "${rule.field_name}" is below the configured minimum.`, value)];
    if (rule.rule_code === 'number_max' && n > Number(rule.params?.value)) return [issue(normalized, 'FIELD_ABOVE_MAXIMUM', `Field "${rule.field_name}" exceeds the configured maximum.`, value)];
    if ((rule.rule_code === 'integer' || rule.rule_code === 'package_count_positive') && !Number.isInteger(n)) return [issue(normalized, 'FIELD_NOT_INTEGER', `Field "${rule.field_name}" must be a whole number.`, value)];
    if ((rule.rule_code === 'weight_positive' || rule.rule_code === 'package_count_positive') && n <= 0) return [issue(normalized, rule.rule_code === 'weight_positive' ? 'WEIGHT_NOT_POSITIVE' : 'PACKAGE_COUNT_NOT_POSITIVE', `Field "${rule.field_name}" must be greater than zero.`, value)];
    return [];
  }
  if (rule.rule_code === 'identifier') {
    const valid = typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9 ./-]{1,79}$/.test(value.trim());
    return valid ? [] : [issue(normalized, 'IDENTIFIER_FORMAT_INVALID', `Field "${rule.field_name}" must be a valid shipment identifier.`, value)];
  }
  if (rule.rule_code === 'date_iso') {
    const s = typeof value === 'string' ? value.trim() : '';
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0,10) === s;
    return valid ? [] : [issue(normalized, 'DATE_NOT_ISO', `Field "${rule.field_name}" must be a valid YYYY-MM-DD date.`, value)];
  }
  if (rule.rule_code === 'non_empty_array') {
    return Array.isArray(value) && value.length > 0 ? [] : [issue(normalized, 'ARRAY_EMPTY_OR_INVALID', `Field "${rule.field_name}" must contain at least one item.`, value)];
  }
  return [];
}

export function validateShipmentRevision({ canonicalData, rules, openConflicts = [], linkedDocumentCount = 0 }) {
  if (!canonicalData || typeof canonicalData !== 'object' || Array.isArray(canonicalData)) throw new Error('CANONICAL_SHIPMENT_DATA_REQUIRED');
  if (!Array.isArray(rules) || rules.length > MAX_RULES) throw new Error('VALIDATION_RULE_LIMIT_EXCEEDED');
  if (!Array.isArray(openConflicts)) throw new Error('VALIDATION_CONFLICTS_INVALID');
  const issues = [];
  if (!Number.isInteger(linkedDocumentCount) || linkedDocumentCount < 0) throw new Error('INVALID_LINKED_DOCUMENT_COUNT');
  if (linkedDocumentCount === 0) issues.push({ code:'SHIPMENT_HAS_NO_SOURCE_DOCUMENTS', field_name:null, severity:'blocker', message:'Shipment has no linked source documents.', details:{} });
  for (const rule of rules) {
    if (!rule || rule.enabled === false) continue;
    issues.push(...validateRule(canonicalData, rule));
  }
  for (const conflict of openConflicts) {
    if (!conflict || conflict.status !== 'open') continue;
    issues.push({ code:'OPEN_CROSS_DOCUMENT_CONFLICT', field_name:conflict.field_name ?? null, severity:['info','warning','blocker'].includes(conflict.severity) ? conflict.severity : 'warning', message:`An unresolved cross-document conflict exists${conflict.field_name ? ` for "${conflict.field_name}"` : ''}.`, details:{ conflict_id:conflict.id } });
  }
  if (issues.length > MAX_ISSUES) throw new Error('VALIDATION_ISSUE_LIMIT_EXCEEDED');
  const blockers = issues.filter(x => x.severity === 'blocker').length;
  const warnings = issues.filter(x => x.severity === 'warning').length;
  return { status: blockers ? 'blocked' : warnings ? 'review_required' : 'passed', issue_count:issues.length, blocker_count:blockers, warning_count:warnings, issues, ruleset_version:1, schema_version:'shipment-validation-v1.0.0' };
}
