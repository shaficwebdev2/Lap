const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function isUUID(value) { return typeof value === 'string' && UUID_RE.test(value); }
export function validateRequiredFields(values, rules) {
  const issues = [];
  for (const rule of rules) {
    if (!rule.required) continue;
    const value = values[rule.field];
    const missing = value === undefined || value === null || (!rule.allowBlank && typeof value === 'string' && value.trim() === '');
    if (missing) issues.push({ code: 'REQUIRED_FIELD_MISSING', field: rule.field, severity: 'blocker', message: `Required field "${rule.field}" is missing; shipment must remain on hold.` });
  }
  return issues;
}
export function assertCanGenerateOutput({ approved, hasUnresolvedBlockers, hasMissingRequiredFields }) {
  if (!approved) throw new Error('OUTPUT_NOT_APPROVED');
  if (hasUnresolvedBlockers) throw new Error('UNRESOLVED_VALIDATION_BLOCKERS');
  if (hasMissingRequiredFields) throw new Error('REQUIRED_FIELDS_MISSING');
}
