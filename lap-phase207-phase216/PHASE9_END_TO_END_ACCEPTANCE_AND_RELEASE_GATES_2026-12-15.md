# Phase 9 — End-to-End Acceptance and Release Gates

Date: 15 December 2026
Baseline: Revised dual-workspace Phase 8 source archive.

## Product acceptance target

Lap is not complete until both the company workspace and the private platform-owner workspace feel like coherent, professional applications: clearly organized, responsive across phone/tablet/desktop, accessible to keyboard users, and functionally connected to the backend from start to finish. Visual polish is not a substitute for working workflows; passing unit tests is not proof of live production behavior.

## Work performed

- Re-ran the complete Node test suite from the Phase 8 source archive.
- Re-ran the JavaScript source checker.
- Ran the release preflight without exposing environment variable values.
- Reviewed Phase 122 frontend/backend contract verification and Phase 137–139 operational/security/reliability release audits.
- Reconciled the acceptance target across both workspaces and documented outstanding external and browser-based gates.

## Local verification results

- `npm test`: 666 total; 665 passed; 0 failed; 1 skipped.
- `npm run check`: 233 JavaScript files syntax-checked; 0 failures.
- `npm run release:preflight`: BLOCKED, as expected for this isolated source archive.

## Release preflight blockers observed

- Required Supabase URL and keys, integration encryption key, and platform-admin identity configuration are not present in this environment.
- `CLAMAV_HOST` is not configured; malware scanning remains fail-closed and must not be bypassed.
- Gmail, Microsoft Graph and WhatsApp provider configuration is absent.
- `package-lock.json` is absent, so reproducible dependency installation is not yet established.
- Preflight explicitly did not test live connectivity or apply migrations.

## Required end-to-end journeys

### Company workspace

1. Company administrator signs in and manages the company profile.
2. Administrator creates an employee directly with email and initial password; employee signs in and changes password safely.
3. Authorized staff receive documents through each enabled intake channel or manual upload.
4. Documents are scanned, classified, extracted and associated with the correct shipment.
5. Staff review source evidence beside extracted fields; missing/ambiguous fields hold the shipment.
6. Authorized staff approve; supervisor override requires a reason and audit event.
7. XML/CSV output is generated, validated, downloaded and linked to the shipment history.
8. Audit, exception, notification, retry and recovery paths remain tenant-scoped.

### Private platform-owner workspace

1. Platform owner signs in through the separate protected admin application.
2. Reviews genuine platform-wide operational status and processing queues.
3. Onboards/configures a company and its permitted capabilities.
4. Manages prospect/demo operations, output profiles, platform integrations, usage and reports.
5. Reviews audit/security events and administers platform-owner access.
6. Verifies that a company user cannot access platform-owner routes, APIs, records or controls.

## Outstanding acceptance gates

- Authenticated browser E2E against populated test tenants, including responsive viewport checks and real interaction testing.
- Adversarial two-tenant API, database, object-storage and output-download isolation tests.
- Live worker deployment and private ClamAV clean/infected-file acceptance; scanner remains mandatory.
- Authorized Gmail, Graph and WhatsApp OAuth/webhook/media journeys; OCR provider benchmark with labelled Ugandan documents.
- Supabase Auth leaked-password protection enabled and verified before production onboarding.
- Staging concurrency/load/failure-injection and database plus Storage restore drill.
- Reproducible lockfile and container build verification.
- Customer-provided ASYCUDA XML/XSD/code lists and CSV template validation. V1 remains download-only; no automated ASYCUDA submission.

## Scope and safety

No GitHub push, Render deployment, Supabase mutation, credential change, provider connection, paid resource creation, customer-data change or production action was performed. No authenticated browser E2E could be claimed from this environment. No production-readiness, zero-risk, extraction-accuracy or URA/ASYCUDA acceptance claim is made.

## Status

**Phase 9 source-level acceptance review complete. Live and authenticated E2E acceptance remains open.** Proceed to Phase 10 responsive/accessibility implementation and Phase 11 interaction polish, then return to Phase 12 full acceptance after external test prerequisites are available.
