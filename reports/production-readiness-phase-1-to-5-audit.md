# Production readiness work: gates 1–5

## Verified baseline

- The Phase 41 source archive was unpacked and inspected.
- The API already contains platform-allowlisted tenant creation, tenant member invitation/listing/status management, tenant operational configuration, format sample registration, review, validation, integrations and output-profile workflows.
- The review interface contains tenant creation and operational controls. Added a platform-admin company directory that reads only company metadata, operational profile summary, onboarding step status and membership counts; it deliberately does not expose shipment records or original documents.
- Added an Account settings action for a signed-in user to change their own password. The flow fetches the authenticated user identity, re-authenticates the current password, verifies that the re-authenticated user ID matches the active account, and only then submits the new password. The UI requires at least 12 characters and matching confirmation. No password is exposed to the platform server.
- Added a static regression test for the account password-change UI.
- Added a platform-allowlisted `GET /api/v1/platform/tenants` control-plane endpoint and connected the platform dashboard to it. The endpoint checks the server-side `PLATFORM_ADMIN_USER_IDS` allowlist before creating the service-role client and returns only company setup metadata, not tenant shipment data. No broad tenant membership is granted.

## Verification and deferred testing

- Per the build instruction, automated and end-to-end tests are deferred until the requested build stages are complete. No test suite was run for this increment.
- Supabase project was read-only inspected and is ACTIVE_HEALTHY. Live migration history ends at Phase 32; local source contains Phase 35, 36, 37 and 41 migrations. None of those later migrations was applied in this work.
- The live Supabase issue/advisor check previously returned no warning-or-higher findings; this does not replace application-level penetration and tenant-isolation testing.

## Production blockers still open

1. Platform-admin management is implemented in source: company creation, profile configuration, onboarding progress, initial staff invitations, suspend/reactivate lifecycle controls and reasoned audit events. These controls remain un-deployed and their new migrations have not been applied to live Supabase.
2. Credential handoff uses Supabase email invitations and secure password setup, not platform-generated permanent passwords. This is intentionally safer. Company admins can change their own password in Account settings.
3. The local migration folder contains placeholder historical migrations and later Phase 35–46 additions. The exact live schema and migration history must be reconciled, prerequisite columns/functions confirmed, and a backup taken before applying any of these additions. Do not use `db reset` or blindly apply the local folder.
4. Email, WhatsApp, OCR provider credentials, storage permissions, Render Blueprint sync and worker deployment still need live end-to-end verification with real company accounts. The Render Blueprint is not deployed.
5. Production gates 2–5 are not certified: processing accuracy, outputs, tenant isolation, security and reliability require real tenant tests, actual client documents, approved output examples, load tests and failure-recovery tests.
6. A package lockfile is still missing, so the Docker dependency install is not fully reproducible. `npm install --package-lock-only` timed out in this environment; generate and verify `package-lock.json`, then switch the Docker build to `npm ci --omit=dev`.
7. Full-suite green status requires restoring the missing certificate-of-origin PDF fixture or running the suite in the environment where the test dataset is installed.

No production database migration, tenant creation, integration credential change or deployment was performed by this build. Testing remains deferred as requested.

## Incremental build update — Phase 42 platform tenant lifecycle

Implemented in this increment:
- Added a platform-admin-only tenant lifecycle endpoint for `active` and `suspended` states.
- The endpoint checks the authenticated user against the server-side `PLATFORM_ADMIN_USER_IDS` allowlist before constructing a service-role client.
- The request requires a reason (10–500 characters); the database operation is delegated to a service-role-only RPC.
- Added an atomic migration function that locks the tenant row, rejects invalid transitions and closed tenants, updates status, and writes a `platform_support` audit event in the same transaction.
- Added company-list controls for suspend/reactivate, with a required reason prompt.
- Added focused authorization, validation, and RPC-delegation regression coverage.

Verification in this increment: `npm run check` passed; focused tenant-admin API tests passed (11/11). These are implementation checks only, not the deferred full acceptance test campaign. Migration Phase 42 has been added to the repository but has NOT been applied to the live Supabase project. The live migration history still requires a reviewed reconciliation of Phases 35–37 and 41 before Phase 42 can be safely applied.

## Incremental build update — Phase 43 platform company configuration

Implemented:
- Platform admins can save a tenant's operational profile through a separate allowlisted control-plane endpoint, without tenant membership.
- Platform admins can move onboarding steps to in-progress, completed or blocked, with evidence for completed/blocked states and a required reason for every change.
- The database RPCs lock the tenant row, preserve the existing onboarding sequence and evidence gates, and write `platform_support` audit events atomically.
- RPC execution is revoked from `PUBLIC`, `anon` and `authenticated`, and granted only to `service_role`; the HTTP layer checks the authenticated actor against `PLATFORM_ADMIN_USER_IDS` before creating the privileged client.
- The platform company directory now exposes profile configuration and onboarding controls while continuing to show only company metadata and membership counts, not shipment documents.

Implementation checks: `npm run check` passed; focused tenant-admin API and Phase 43 migration tests passed (16/16). Full acceptance testing remains deferred. Phase 43 is source-only and has NOT been applied to live Supabase. The historical migration gaps and Phases 35–37/41–43 require schema reconciliation before application.

## Incremental build update — Phase 44 suspension enforcement

Implemented:
- Tenant membership authorization now reads the related tenant lifecycle status and rejects suspended tenants before permission checks.
- Manual uploads reject suspended tenants before accepting/reading the upload body.
- Background claim RPCs now claim generic processing, provider attachment ingestion, mailbox synchronization, document processing and notification dispatch work only for active tenants.
- Suspension does not delete queued work. Suspended-tenant jobs are not dead-lettered merely because the tenant is suspended; after reactivation, normal lease recovery can resume them. Notification expiry remains active to prevent stale recipient data being retained indefinitely.
- Live schema inspection confirmed the existing `app_private.has_tenant_permission` and `app_private.is_active_tenant_member` helpers already include `tenants.status='active'`; no replacement of those core authorization helpers was needed.

Implementation checks: `npm run check` passed; focused platform-control, suspension-guard and migration tests passed (21/21). Phase 44 remains source-only and has NOT been applied to live Supabase.

## Incremental build update — Phase 45 Render deployment definition

Implemented:
- Added a Render Blueprint separating the public API/review application from the always-on intake/OCR/notification worker.
- The API uses a Free web plan for limited staging; the background worker uses a paid Starter plan because Render does not offer Free background workers.
- Shared non-secret defaults use an environment group. Secret placeholders remain attached to individual services; no secret values are committed.
- Automatic deploys are disabled in the Blueprint to keep deployment under deliberate review.
- Added deployment instructions covering callbacks, webhook URLs, platform-admin allowlist, encryption-key backup, and migration separation.

Validation: YAML parsed successfully and focused Blueprint structural/security checks passed. The current Render Blueprint documentation and JSON schema were inspected; the Render CLI was not installed, so Render-side CLI validation has not been performed. The Blueprint has not been pushed, synced, approved or deployed. A package lockfile is still missing; `npm install --package-lock-only` timed out, so the Docker build is not yet dependency-reproducible. Add and verify a lockfile before calling the deployment artifact production-ready.


## Incremental build update — Phase 46 initial staff invitations

Implemented:
- Platform admins can invite initial staff for a company directly from the managed-company panel, selecting a supported tenant role including company administrator.
- The server verifies the authenticated platform-admin allowlist before constructing a service-role client and requires an audit reason.
- Supabase Auth sends secure invitation/setup links; existing verified accounts are added as invited memberships, while unverified existing accounts are rejected. No platform-generated permanent password is created or exposed.
- A service-role-only RPC locks and checks the active tenant, assigns the role, and writes a `platform_support` audit event atomically.

Focused implementation checks: `npm run check` passed; tenant-admin, migration, suspension and Blueprint checks passed (27/27). Phase 46 has NOT been applied to live Supabase.

## Incremental build update — Phase 47 platform sample collection

Implemented:
- Platform admins can open customer-specific format sample collections and upload CSV/XLSX/XML/XSD/PDF/image/DOCX/text samples from the managed-company panel.
- The server enforces the platform-admin allowlist before constructing a service-role client. Every session/sample action requires a reason and is audited as `platform_support`.
- Uploaded sample bytes are inspected before storage; private storage is tenant-keyed. Sample metadata is registered through a service-role-only RPC that checks active tenant, session state, object existence, storage key shape and metadata.
- Concurrent duplicate uploads are serialized by locking the sample session and deduplicated by SHA-256; the extra uploaded object is removed when a duplicate is detected. Platform admins can inspect stored samples through 60-second signed download URLs after tenant/session/sample ownership checks.
- This is format-sample collection only. Automatic archive malware scanning, sample analysis, profile mapping, golden-file testing and client approval remain later steps.

Focused implementation checks: `npm run check` passed; Phase 47 API/migration and platform control tests passed after the path/extension validation was aligned with the existing storage-key helper. Phase 47 has NOT been applied to live Supabase.

## Phase 48 — deterministic format-sample structural analysis (2026-12-11)
- Added versioned, bounded structural analysis for CSV, XML, XSD, and plain-text client format samples.
- CSV analysis reports headers, row/column counts, duplicate headers, inconsistent row widths, and observed value types without persisting raw cell values or proposing field mappings.
- XML/XSD analysis rejects DTD/entity declarations, does not resolve entities, checks basic element nesting, and reports root/element/namespace structure only. This is not full XSD validation.
- Binary/office/archive/PDF/image samples remain manual-review-only until dedicated safe parsers, archive inspection, or OCR workflows are implemented. Quarantined samples cannot be analyzed.
- Analysis downloads the private object, verifies SHA-256 against the immutable registry, persists a bounded/versioned result, and writes an audit event through a service-role-only RPC.
- Platform API requires an authenticated allowlisted platform administrator; audit reason is mandatory. Platform admins still do not gain tenant membership or shipment-document access.
- Full acceptance testing remains deferred. The new migration is code-only and has NOT been applied to the live Supabase project.

## Phase 49 — Evidence-limited format mapping proposals (2026-12-11)
- Added deterministic exact-normalized-alias proposals for CSV headers and XML/XSD element local names.
- Proposals are drafts only, carry risk labels, require human approval, and never use sample cell values to infer mappings.
- Unmatched labels remain unmapped. Multiple source labels targeting the same canonical field are held as conflicts.
- Platform sample analysis persists these proposals inside the versioned analysis result; the platform UI explicitly communicates that nothing is approved or applied automatically.
- No live database migration, schema change, or deployment was performed for this phase.
