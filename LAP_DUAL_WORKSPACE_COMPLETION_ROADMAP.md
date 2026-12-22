# LAP — Dual Workspace Production Completion Roadmap

Date: 22 December 2026  
Planning baseline: Phase 187 source; Phase 188 context-safety foundation.

## Product contract

Lap is one multi-tenant logistics platform with two intentionally separate applications:

- **Platform Admin (`/admin`)** — platform owner/admin control plane: prospect lifecycle, demos, tenant provisioning, onboarding, provider credentials/OAuth, integration configuration, output-profile configuration, platform operations, access governance, audit/security and platform policy.
- **Company Workspace (`/review`)** — customer operations: intake inbox, manual uploads, shipments, document verification, missing information, exceptions, generated outputs, company reports/audit and employee administration.

The two workspaces may share a design system, but they must not share authorization assumptions, session storage, service-worker cache namespaces, PWA scope, or navigation destinations. A company user must never receive platform administration privileges by virtue of being a tenant administrator.

## Non-negotiable engineering rules

1. Inspect the exact current source and migrations before every phase.
2. Preserve existing behavior unless a defect is demonstrated and covered by a regression test.
3. Do not silently replace the repository root, Docker build, Render configuration, Supabase migrations or PWA assets.
4. Server-side authorization and tenant isolation are authoritative; hiding a button is not a security control.
5. Never claim a provider, scanner, worker, storage path, backup or output format is healthy without a real verification signal.
6. Keep secrets out of logs, browser storage, audit payloads and ordinary configuration records.
7. Use additive, reversible database changes; never reset production data or migration history.
8. No production deployment until source tests, migration review, staging acceptance and rollback plan pass.
9. Every operationally significant action needs actor, tenant, reason where applicable, timestamp, outcome and trace/correlation context.
10. Keep customs V1 to validated output generation/download; do not add automatic ASYCUDA submission.

## Phase sequence

### Phase 188 — Company workspace context-safety foundation (started)

- Guard asynchronous responses against stale company/workspace context.
- Bind upload batches to the original tenant and scope retry keys by tenant plus file digest.
- Guard shipment detail and exception-history rendering against stale selections.
- Keep the full roadmap and evidence/limitations in phase reports.

### Phase 189 — Full source and contract audit

- Inventory every `/admin` and `/review` page, action, API route, permission, database table, storage bucket, queue and provider dependency.
- Produce a traceability matrix: UI control → frontend handler → API route → service → database/storage/provider → audit event → automated test.
- Label each capability: implemented, partial, missing, broken, mock-only, or blocked by external credentials/infrastructure.
- Identify duplicate handlers, dead controls, inconsistent error contracts, unbounded queries, missing pagination and undocumented assumptions.
- Verify migration ledger and repository-root build contract without mutating remote systems.

### Phase 190 — Shared design system and motion foundation

- Establish shared tokens for typography, spacing, surfaces, borders, shadows, semantic colors and responsive breakpoints while retaining distinct Admin and Company identity.
- Standardize page headers, breadcrumbs, tenant context, tables, filter bars, pagination, empty states, errors, skeletons and confirmation patterns.
- Implement purposeful transitions: route/page entry, sidebar/drawer, active navigation, cards/queue selection, dialogs, toasts, upload/processing progress and success/error feedback.
- Respect `prefers-reduced-motion`; preserve keyboard focus and screen-reader status; avoid decorative looping motion and large content movement.
- Test 320px, 360px, 768px, 1024px and desktop layouts; verify no horizontal page overflow.

### Phase 191 — Identity, authorization and tenant boundary certification

- Map every platform and company permission to server routes and data operations.
- Verify role grants, revocation, session expiration, refresh, logout and recovery.
- Test two real tenants across API, database, storage, signed URLs, queue jobs, notification outbox, exports, reports and audit.
- Verify support access is time-limited, tenant-bound, read-only by default and audited.
- Verify `/admin` and `/review` PWA caches, manifests, scopes and authentication contexts cannot bleed into each other.

### Phase 192 — Platform Admin lifecycle completion

- Complete prospect qualification, follow-up, consent and duplicate detection.
- Connect CRM → demo → production tenant conversion without losing history or creating duplicates.
- Complete tenant lifecycle, provisioning recovery, initial administrator handover, suspension/reactivation and offboarding.
- Turn onboarding checkpoints into owned tasks with deadlines, evidence, dependency rules, automated verification and auditable go-live approval.
- Make demo creation, sample processing, review, reporting, expiry, legal hold and cleanup a complete isolated lifecycle.

### Phase 193 — Integrations and provider operations

- Build guided Gmail, Microsoft Graph and WhatsApp connection flows with least-privilege scopes and clear authorization explanations.
- Separate saved/configured, authenticated, test-passed, receiving, healthy, degraded, expired and revoked states.
- Verify webhook authenticity, replay resistance, duplicate event handling, subscription renewal, reconciliation and dead-letter recovery.
- Add credential rotation/revocation, provider diagnostics and safe disconnect behavior.
- Keep configuration and credentials exclusively in `/admin`; show company users only safe connection/operational status if required.

### Phase 194 — Intake custody and document lifecycle

- Verify manual upload, mailbox intake and WhatsApp intake independently.
- Track provider receipt → accepted receipt → private durable storage → malware scan → processing queue → processing result → shipment association.
- Add checksums, immutable document versions, quarantine, retention and legal hold behavior.
- Test partial upload, duplicate webhook, browser interruption, network timeout, scanner unavailable and worker outage.
- Reconcile every accepted intake item so no receipt is silently lost.

### Phase 195 — Company shipment operations and document review

- Complete queue search, filters, sorting, pagination and operational workload views.
- Verify shipment/document relationships, master/house B/L grouping and human-approved reconciliation.
- Complete side-by-side source preview and extracted-field review with page/evidence anchors.
- Separate OCR confidence, extraction confidence, calibration and correctness; never imply confidence equals truth.
- Complete human decisions, revision concurrency, conflict resolution, validation, missing-information holds, supervisor overrides and immutable approval decisions.
- Ensure approval is bound to the exact current revision and is blocked for unresolved mandatory issues or incomplete/truncated review data.

### Phase 196 — Exceptions and recovery operations

- Complete exception types, severity, assignment, ownership, due/age indicators, transitions, reason capture and audit history.
- Define escalation and resolution expectations by exception category.
- Verify retries, replay, dead-letter recovery and idempotency across jobs and notifications.
- Add safe bulk actions only where backend transactions and per-record outcomes are explicit.

### Phase 197 — Output profile and company output certification

- Complete platform-side mapping studio, code lists, XSD bundle lifecycle, namespaces, CSV settings, test bench, profile versioning and publication approval.
- Verify company-side output generation, immutable output register, download permission and traceability to shipment revision/profile version.
- Validate exact target message type and accepted customer specification before calling an ASYCUDA profile production-ready.
- Run regression fixtures for every published profile; require explicit approval for profile changes.

### Phase 198 — Reports, usage, notifications and customer health

- Define every metric, source query, period, freshness and tenant scope.
- Complete company reports and audit exports; complete platform-wide metrics and usage metering in Admin.
- Add a unified alert/notification centre with severity, assignment, acknowledgement, deduplication, escalation and resolution.
- Add usage quotas, warnings and fair per-tenant capacity controls.
- Do not claim billing/revenue capability until a real billing ledger and reconciliation exist.

### Phase 199 — Team and privileged access governance

- Complete company employee create, role assignment, reset, suspend/reactivate, revoke and recovery flows.
- Verify all role permissions at the API boundary, not only in navigation.
- Complete platform administrator role management, MFA policy, session revocation and support access governance.
- Test partial Auth/database failures and recovery without orphaned accounts or misleading success messages.

### Phase 200 — Settings, retention, backups and incident response

- Complete platform configuration grouping, validation, preview, versioning, audit and rollback.
- Complete retention schedules, legal holds, export and offboarding behavior.
- Verify backup freshness, restore procedure, disaster recovery and operational runbooks.
- Build incident investigation from alert → trace → audit → affected tenant/documents → containment → recovery → closure.

### Phase 201 — End-to-end release certification

- Run all automated tests and static checks.
- Run real authenticated browser journeys for platform owner, platform administrator, company administrator, supervisor and employee.
- Run two-tenant negative tests and session/PWA separation checks.
- Run real provider, scanner, storage, worker, OCR and output tests only when valid credentials and infrastructure are available.
- Verify observability, alert delivery, restore and rollback procedures.
- Produce a truthful release certificate separating passed, failed, skipped, externally blocked and untested items.
- Deploy only after explicit release approval; manually verify Render deployment identity and live behavior.

## Required animation and interaction standard

Every relevant workflow should include clear state transitions and feedback:

- Navigation drawer: short slide/fade, backdrop, focus trap, Escape and focus restoration.
- Page transitions: subtle fade/translate, no content flash or layout jump.
- Loading: stable skeletons or labelled indeterminate progress; never fabricated percentage progress.
- Uploads: per-file progress where measurable, accepted/unconfirmed/quarantined/failed states and retry explanation.
- Processing: queued/running/retry/failed/completed transitions tied to backend status.
- Forms: inline validation, pending/disabled state, success feedback and preserved input on recoverable failures.
- Dialogs: focus management, explicit destructive-action wording and reduced-motion support.
- Toasts: readable contrast, announced status, enough display time and no reliance on color alone.
- Data tables: restrained row/selection feedback; no distracting animation while reviewing source documents.

## Completion definition

A feature is not complete because a menu item exists, a page renders, a mocked browser test passes or an API returns HTTP 200. It is complete only when the full UI-to-data workflow is verified, server permissions and tenant boundaries are tested, failure and recovery behavior is demonstrated, audit evidence is present, accessibility/responsive requirements pass, and its operational dependencies are accurately represented.
