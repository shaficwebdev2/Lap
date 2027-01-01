(() => {
  'use strict';
  const messages = new Map(Object.entries({
    SESSION_EXPIRED: 'Your session expired. Sign in again to continue.',
    PLATFORM_ADMIN_ACCESS_REQUIRED: 'This account does not have platform administrator access.',
    PLATFORM_CHANGE_REASON_REQUIRED: 'Enter a clear reason of at least 10 characters.',
    ACTIVE_PROSPECT_CONSENT_REQUIRED: 'Current prospect consent is required before this demo action.',
    DEMO_WORKSPACE_NOT_ACTIVE: 'This demo workspace is not active. Refresh its status before continuing.',
    DEMO_DOCUMENT_SOURCE_HASH_MISMATCH: 'The document changed after upload. Upload it again before continuing.',
    DEMO_PROCESSING_RUN_NOT_REVIEWABLE: 'This processing result is not ready for review.',
    VERIFIED_DEMO_OUTPUT_PROFILE_REQUIRED: 'Verify an output profile before creating a preview.',
    INVALID_DEMO_OUTPUT_PREVIEW: 'The preview did not meet the demo output safety requirements.',
    PROSPECT_ALREADY_CONVERTED: 'This prospect has already been converted to a company.',
    DEMO_WORKSPACE_NOT_CONVERTIBLE: 'This demo workspace is not in a state that can be converted.',
    DEMO_LEGAL_HOLD_BLOCKS_CONVERSION: 'A legal hold prevents conversion of this demo workspace.',
    SEPARATE_TRANSFER_WORKFLOW_NOT_IMPLEMENTED: 'Document and configuration transfer are not available in this conversion flow.',
    TENANT_SLUG_ALREADY_EXISTS: 'That company URL identifier is already in use. Choose another.',
    INVALID_TENANT_INTAKE_METHOD: 'Choose manual upload, email or WhatsApp as the primary intake method.',
    INVALID_CUSTOMER_ACCEPTANCE_EVIDENCE: 'Enter the customer representative, role, acceptance method and evidence reference.',
    TENANT_ACTIVATION_READINESS_INCOMPLETE: 'The company is not ready for activation. Complete its profile, administrator and intake checks.',
    TENANT_GO_LIVE_READINESS_INCOMPLETE: 'The company is not ready to go live. Publish a CSV profile, export an approved sample and record customer acceptance.',
    TENANT_ACTIVATION_MUST_USE_READINESS_GATE: 'Pending companies must be activated through the onboarding readiness process.',
    TENANT_INTAKE_INTEGRATION_NOT_READY: 'The selected email or WhatsApp integration is not active and verified yet.',
    TENANT_ALREADY_LIVE: 'This company has already been marked live.',
    OWNER_ALREADY_LINKED_TO_COMPANY: 'That account already belongs to a company. Use a different company administrator account.',
    CONFIRMED_OWNER_ACCOUNT_REQUIRED: 'The company administrator must have a confirmed account before activation.',
    INVALID_TENANT_DETAILS: 'Check the company name and URL identifier, then try again.',
    INVALID_DEMO_EXPIRY_LIMIT: 'The requested expiry batch size is invalid.',
    DEMO_PROCESSING_SCOPE_REVOKED: 'Consent or document safety status changed. Processing has been stopped.',
    DEMO_PROCESSING_RUN_STATE_CONFLICT: 'The processing result changed before it could be saved. Refresh and try again.'
  }));
  const describe = value => {
    const raw = String(value ?? '').trim();
    if (!raw) return 'Something went wrong. Please try again.';
    if (messages.has(raw)) return messages.get(raw);
    if (/^[A-Z][A-Z0-9_]{2,100}$/.test(raw)) return 'That action could not be completed. Refresh the page and try again. If it continues, contact the platform administrator.';
    return raw.slice(0, 500);
  };
  window.LapAdminErrors = Object.freeze({describe, has: code => messages.has(String(code))});
})();
