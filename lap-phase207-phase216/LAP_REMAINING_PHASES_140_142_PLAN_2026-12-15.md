# Lap — Remaining UI/UX and Acceptance Plan (Phases 140–142)

## Product acceptance standard

Lap is two separate applications delivered as one product family:

1. Company workspace: role-aware logistics operations, shipment intake/register/review/exceptions/outputs/reports/team/integrations/settings.
2. Private platform-owner control plane: platform overview, companies, prospect CRM, demo centre, processing, integrations, output profiles, reports/usage, admin access, audit/security and platform settings.

Both must be organized, polished, fully responsive, accessible, and functional end to end. The platform-owner control plane must remain undiscoverable to company users and protected by server-side authorization.

## Phase 140 — Responsive and accessibility refinement

Source refinement completed in this checkpoint. Real-browser visual verification remains outstanding.

## Phase 141 — Interaction quality and UX polish

- Inventory every visible control and map it to a real action, permission and API route.
- Replace any remaining disruptive native dialogs with guided, labelled, keyboard-accessible in-app dialogs; retain browser-native PWA installation prompt behavior.
- Ensure forms show field-level validation, preserve safe user input on recoverable errors, prevent duplicate submissions and announce success/failure.
- Ensure every data view has honest loading, empty, partial, stale and error states; never convert unknown values to zero.
- Verify disabled/loading states, cancellation, focus return, Escape handling, confirmation wording and audit-reason capture for sensitive actions.
- Verify role-filtered navigation and controls for company staff and platform-owner roles.

## Phase 142 — End-to-end acceptance and handoff

- Authenticated browser journeys for both applications with authorized disposable identities.
- Company journey: receive/upload -> durable intake receipt -> security scan/quarantine -> classify/extract -> side-by-side human review -> validate -> approve exact revision -> generate schema-validated XML/CSV -> download -> audit.
- Platform journey: platform sign-in -> create/configure company -> create initial administrator -> monitor processing -> manage prospects/consent/demo -> review usage/audit/security.
- Adversarial two-tenant tests for API, database, Storage, signed URLs, outputs, integrations and background jobs.
- Worker/scanner/provider health, retries, duplicate events, concurrency, crash recovery and database+Storage restore drills.
- Accuracy benchmark on labelled Ugandan documents and field-level calibration; no 99% claim until measured.
- Validate XML only against customer/URA-accepted XML/XSD/code lists and CSV against the actual pilot template. V1 stays human-approved download-only; never auto-submit to ASYCUDA.
- Reproducible dependency lockfile/container build, release preflight, staging verification, rollback plan and signed pilot acceptance.

## Non-negotiable release constraints

No fabricated customer data, credentials, schemas, OCR results or performance claims. Do not enable paid infrastructure without explicit approval. Do not deploy, push, apply migrations, change Auth settings, create live users, or mutate live customer data without explicit approval and required backup/security gates.
