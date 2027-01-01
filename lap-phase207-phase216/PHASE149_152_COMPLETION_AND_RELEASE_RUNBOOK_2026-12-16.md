# Lap Phases 149–152 — completion and release runbook

Date: 2026-12-16. Base: Phase 148 source.

## Phase 149 — company workspace completion

The existing company workspace already includes shipment register/detail, intake inbox, evidence-first review, exceptions, outputs, reports/audit, team management, account recovery, integration management, and settings. This delivery preserves those journeys and strengthens operational visibility rather than replacing them. Staff account creation, deactivation/reactivation, password reset, and interrupted-account-operation recovery remain permission-gated and audited. Integration telemetry is explicitly receipt-derived and is not represented as a live provider test.

Acceptance still requiring a real authenticated company tenant: create employee, sign in as employee, verify employee cannot manage users, deactivate/reactivate, reset password, upload document, review evidence, approve, and download gated output. Repeat with a second tenant and verify no cross-tenant data or storage access.

## Phase 150 — worker/scanner/provider activation

Added worker heartbeat persistence. Worker writes a minimal liveness record every 30 seconds and on start/stop. Heartbeat data contains worker identity, lifecycle status, timestamps, and boolean capability flags only. Platform processing console displays heartbeat freshness and configured scanner/OCR capability flags. A recent heartbeat proves process-to-database connectivity only.

The worker remains fail-closed for document scanning when `REQUIRE_DOCUMENT_SECURITY_SCAN` is enabled and ClamAV is not reachable. Do not enable demo processing until scanner clean/infected tests, private networking, provider credentials, and full intake-to-output verification pass. Gmail, Microsoft Graph, Meta WhatsApp and OCR require customer consent, provider credentials and external callback/webhook setup; these cannot be truthfully activated by source-code changes alone.

## Phase 151 — authenticated browser and isolation acceptance

Required release tests: owner/administrator/analyst/support role matrix; two-tenant API, database RLS, object-storage, signed URL, output and worker isolation; phone/tablet/desktop authenticated browser journeys; keyboard and screen-reader checks; destructive action confirmation; retry and duplicate webhook behavior. Automated unit/contract tests do not replace a live authenticated browser session.

## Phase 152 — release/recovery certification

Before production: apply migrations in order; verify Supabase Auth leaked-password protection; run Supabase security/performance/health issues; provision DB and object-storage backups; execute restore drill; run concurrency/load and worker crash/retry tests; supply labelled Ugandan document benchmark and customer-approved ASYCUDA XSD/code lists/CSV template; generate reproducible npm lockfile; reconcile exact GitHub commit, Render deploy commit and Supabase migration head; record evidence for every gate.

## Safe release policy

No secrets are committed. No production credentials are guessed. No automatic ASYCUDA submission is enabled. No worker, scanner, OAuth provider, demo processing, or external notification route is represented as live without direct verification. The final release remains blocked until all externally dependent acceptance evidence is attached.
