# Lap Phase 188 — Company Workspace Completion Programme and Context-Safety Foundation

Date: 22 December 2026  
Build base: Phase 187 Admin Onboarding Process source package.  
Scope: `/review` company workspace foundation; preserve `/admin` as the platform-only control plane.

## Product boundary

- `/review` owns company shipment operations, document intake and review, missing-information follow-up, exceptions, outputs, company reports/audit and employee management.
- `/admin` exclusively owns tenant onboarding/provisioning, provider credentials and OAuth, integration configuration, output-profile configuration, platform administration, governance and platform monitoring.
- Company sessions and tenant membership permissions remain independently enforced by server APIs. UI visibility is not authorization.

## Source inspection findings

The Phase 187 source already contains nine company navigation destinations and supporting workflows for manual uploads, intake inbox, shipment register, document review, field decisions/evidence, cross-document conflict resolution, validation, missing-information holds, exceptions, CSV/XML outputs, reports/audit, staff administration, reconciliation and company PWA navigation.

Existing test evidence is useful but has explicit limits: Phase 180/181/182 browser checks used mocked APIs; Phase 173 permission acceptance used mocked authentication; Phase 179 upload retry acceptance used mocked upload responses. None of those reports establishes real production storage durability, provider delivery, OCR correctness, worker recovery, database concurrency or end-to-end tenant isolation.

## Phase 188 implementation — asynchronous workspace context safety

### Risks addressed

1. A slow response from the previous selected company could overwrite the newly selected company's queue, inbox, overview or outputs.
2. A slow shipment-detail response could render a previously selected shipment after the user has opened another shipment or changed company.
3. A multi-file upload used the live selected-company variable for each file. Switching company during an upload could route later files to a different tenant.
4. The client retry map was keyed only by file fingerprint, so identical files uploaded for separate companies could incorrectly share accepted/retry state.
5. Permission responses from a previous tenant could arrive after a workspace switch and alter visible controls.

### Changes

- Introduced a monotonically increasing workspace context version and a shipment request version.
- Added current-context checks before stale asynchronous responses update workspace state.
- Pinned a manual-upload batch to the tenant selected when the batch starts.
- Interrupts further file uploads when the selected tenant/session context changes.
- Scopes client-side idempotency retry state by tenant plus content fingerprint.
- Prevents stale shipment detail and exception history from being appended to the current workspace.
- Clears the visible permission set immediately when switching tenant, then replaces it only with the current tenant's permission response.

### Safety constraints

- Backend authorization and tenant isolation remain authoritative.
- The browser context guard is defense-in-depth, not a replacement for API checks.
- A request already accepted by the server cannot be undone by a browser tenant switch; its result remains associated with the originally captured tenant and idempotency key.
- Do not clear a tenant's retry record merely because another tenant is selected.

## Full company workspace completion roadmap

### Workstream A — app shell, navigation and interaction quality

- Verify all nine destinations, permission visibility, direct navigation and browser back/refresh behavior.
- Standardize page headers, breadcrumbs, tenant context, filters, search, pagination and empty/error/loading states.
- Add accessible skeleton loading and non-blocking refresh feedback.
- Add page-entry transitions, drawer motion, focus/selection feedback, progress transitions, confirmation-dialog motion and toast enter/exit behavior.
- Honor `prefers-reduced-motion`; avoid animating large tables or document contents; do not delay operational actions.
- Test keyboard, screen-reader landmarks, touch target sizes, 320px viewport and desktop layouts.

### Workstream B — intake and document custody

- Verify manual, Gmail, Microsoft 365 and WhatsApp intake registration paths independently.
- Verify accepted receipt vs durable object storage vs malware scan vs queued processing are distinct states.
- Verify per-file checksums, idempotency, partial-batch retry, duplicate provider events, quarantine and dead-letter recovery.
- Add a reconciliation view from provider receipt to stored document to shipment linkage to processing result.
- Verify original files remain immutable and versioned; no silent deletion.

### Workstream C — shipment lifecycle and review

- Verify register filters/search/pagination and state transitions.
- Verify MBL/HBL associations, document grouping and shipment reconciliation proposals.
- Verify original document previews, signed URL authorization, version history and evidence anchors.
- Verify field confidence is not represented as correctness; expose OCR confidence, calibrated extraction confidence and source evidence distinctly.
- Verify human field decisions, reasons, optimistic revision conflicts, cross-document conflict resolution and validation runs.
- Verify missing-information holds, outbound notification outbox states and supervisor-only blocker override.
- Verify approval is bound to the exact current revision and cannot proceed with unresolved blockers or truncated review data.

### Workstream D — exceptions and recovery

- Verify exception creation, severity, ownership, assignment, transition matrix, reasons, audit trail and resolution.
- Add practical queue filters, age/SLA indicators, bulk-safe triage only where backend semantics support it, and clear escalation.
- Verify worker failure, retries, dead-letter recovery and replay do not duplicate shipments or outputs.

### Workstream E — outputs

- Verify output register, shipment-to-output traceability, download permission and signed URL expiry.
- Verify CSV encoding, headers, escaping, code mappings and profile version.
- Verify XML target message type, namespace, schema bundle, XSD validation, mapping version and customer acceptance evidence.
- Keep customs submission automation out of V1; output generation/download is not submission.

### Workstream F — reports, audit and team

- Verify report metrics against tenant-scoped source queries and document metric definitions/data freshness.
- Verify audit filters, actor attribution, reason, pagination and safe CSV/PDF exports.
- Verify employee creation, roles, password reset, deactivation/reactivation, active-session revocation and recovery after partial Auth/database failure.
- Verify each permission on the server using real company-admin, supervisor and employee accounts.

### Workstream G — security, privacy and operational readiness

- Run two-tenant negative tests across APIs, database queries, storage, signed URLs, jobs, notifications, outputs, reports and audit.
- Verify company users cannot access platform onboarding or provider credential controls.
- Verify request size/rate limits, CSRF/CORS/session handling, secret redaction, webhook replay protections and audit integrity.
- Verify retention, legal holds, backup/restore and offboarding rules.
- Test PWA cache boundaries so `/admin` and `/review` sessions/assets never bleed across workspaces.

## Animation system requirements

- Use short, purposeful transitions for navigation, drawers, dialogs, toasts, queue selection and progress states.
- Use skeletons only for content regions whose loading duration warrants them; preserve stable layout to prevent content shift.
- Use progress states for long-running uploads/processing only when progress is measured or clearly labelled as indeterminate.
- Use success/error motion only as reinforcement; text and status semantics remain available without animation.
- Respect reduced-motion preferences, keyboard focus, contrast and touch interaction.
- Avoid decorative looping motion, parallax, excessive bounce and animation on sensitive document data.

## Release gates

A feature is complete only after source review, automated tests, server-side permission tests, tenant-isolation tests, failure/retry tests, responsive/accessibility checks and authenticated end-to-end staging acceptance. Mocked browser tests are labelled as such and cannot be promoted to production certification.

No migration, provider activation, infrastructure purchase, deployment or production data mutation is implied by this phase.
