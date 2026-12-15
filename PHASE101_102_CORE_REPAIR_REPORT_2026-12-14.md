# Phase 101–102 Core Workflow Repair Report

**Date:** 14 December 2026  
**Base:** Phase 100 source archive  
**Result:** Source-level repairs completed; live deployment remains blocked.

## Repairs completed

### 1. Shipment review now recognizes real processing statuses

- Replaced the impossible `completed` status filter with the actual terminal statuses `needs_review` and `succeeded`.
- The review service now uses fields only from the newest processing run when that run is in a usable terminal state.
- It deliberately does not fall back to older extracted values if the newest run failed, is queued, or is still running. This prevents stale extraction values being presented as current.
- Replaced the invalid `completed` test fixture with `needs_review` and strengthened assertions to check the real processing status and extracted field.
- Added a regression test proving an older successful run is not shown when a newer run failed.

### 2. Manual uploads now enter the secure worker pipeline

- Removed the synchronous `complete_manual_upload_intake` call from the HTTP upload path.
- The upload endpoint now returns `accepted` plus `intakeQueued`; it does not claim the intake receipt or security scan is complete.
- Added Phase 102 migration to the attachment-ingest claim RPC. Provider events remain eligible as before; manual events become eligible only after at least one attachment exists and every attachment is stored with a storage object key.
- The worker then scans the stored original, records the scan and clean release, creates/verifies the durable intake receipt, materializes the document, and completes the intake job.
- Added tests for the queued handoff and a worker-level manual event test proving clean scan, release, receipt verification and job completion.
- Updated the UI message to call the returned identifier an intake event reference, not a completed receipt.

### 3. Missing operational review permission and supervisor policy corrected

- Added `shipments.review` to the permission catalogue and assigned it to company administrators, operations managers, document officers, reviewers/approvers and supervisors. Read-only auditors do not receive it.
- Added the dedicated `supervisor` tenant role. It inherits ordinary operations-manager permissions and separately receives `validation.override_blocker`.
- Removed blocker-override permission from company administrators and ordinary operations managers. Only a designated supervisor can override a validation blocker; the existing database RPC still requires a reason and writes an audit record.
- Added a service-role-only `review_create_tenant_member_v2` RPC that accepts only `operations_manager`, `supervisor` or `company_admin` roles and audits the selected role.
- Updated the company-admin Add User form to allow explicit supervisor appointment. It prevents selecting supervisor and company administrator for the same account. Ordinary employees still receive full operational access by default and cannot manage accounts.
- Added migration-source and API tests for permission grants, supervisor-only override, direct account creation and invalid dual-role selection.

### 4. Documentation and verification updates

- Updated README build checkpoint, manual upload semantics, pagination and reconciliation status.
- Updated remote deployment runbook and migration README to include eight pending migrations (Phases 59–99 plus 101–102).
- Extended the read-only Supabase verification SQL to check the new RPCs and expected role/permission matrix.

## Verification

- `npm test`: **554 tests total; 553 passed; 0 failed; 1 skipped**.
- `npm run check`: passed.
- Independent `node --check` over every `.mjs`/`.js` file under `src/`, `test/` and `scripts/`: passed.
- No missing relative imports found.
- The single skipped test still requires the external Certificate of Origin benchmark PDF dataset.

These are local source, unit and mocked-service regression checks. They do not establish live PostgreSQL migration validity, real Storage behavior, live browser E2E, provider delivery, malware scanner health, worker uptime, cross-tenant isolation or restore reliability.

## Not done / release blockers

- Phase 101 and Phase 102 migrations have **not** been applied to Supabase.
- The six Phase 59–99 migrations also remain pending; there are now eight pending migrations after the last known Phase 58 remote history. Recheck remote migration history read-only before any rollout.
- No backup/export has been taken or verified for this repair.
- No background worker is deployed. The Render Blueprint still provisions only the Free API service.
- Private ClamAV is not configured. Keep `REQUIRE_DOCUMENT_SECURITY_SCAN=true`; do not activate processing until the scanner is healthy.
- No `package-lock.json`; no deterministic dependency install or Docker image build has been verified. Docker is unavailable in the current environment.
- Git history is not reconciled with remote `main`; no push, merge or deployment was performed.
- No real WhatsApp, Gmail or Graph integration journey, populated two-tenant isolation test, real OCR benchmark, Uganda ASYCUDA XML/XSD validation, customer CSV acceptance or database+Storage restore drill has been performed.
- The UI still contains approximately 70 `prompt()` calls, 10 `confirm()` calls and 2 `alert()` calls. Replacing these with guided, accessible dialogs remains UX work.

## Next repair sequence

1. Build a repeatable browser E2E harness for the critical journeys using disposable test tenants and test documents.
2. Reconcile and validate all eight pending migrations on an isolated database, then take and verify the required development-project backup before any remote migration.
3. Design and verify the $0/month worker/scanner operating arrangement. No paid service should be enabled without explicit approval.
4. Replace the remaining native browser prompts/alerts with guided forms and accessible dialogs, starting with high-risk admin and lifecycle actions.
5. Complete live provider, storage, OCR, approval, CSV/XML, tenant-isolation, concurrency, recovery and restore acceptance before deployment.
