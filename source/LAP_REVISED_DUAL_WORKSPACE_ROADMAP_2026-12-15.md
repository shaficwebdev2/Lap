# Lap — Revised Dual-Workspace Build and Acceptance Plan

Date: 15 December 2026
Baseline: Phase 139 reconciled source plus the Phase 1–5 UI/UX work (latest delivered source archive: `lap-phase5-document-review.zip`).

## Product rule: two equal, separate workspaces

Lap is not complete unless BOTH applications are complete and independently accepted:

1. **Company workspace** — used by each logistics/clearing company administrator and employees. All data and actions remain tenant-scoped.
2. **Private platform-owner administration** — used only by authorized Lap platform-owner/admin/support/analyst roles according to their distinct privileges. Company users must not discover or enter this workspace, its routes, navigation, APIs, or privileged controls.

The two workspaces share platform services but not navigation or authorization assumptions. A company administrator is not automatically a Lap platform administrator.

## Completed source work (not production certification)

- Phase 0: source audit and implementation plan.
- Phase 1: initial design tokens/branding pass. Final logo redesign is deferred at the user's request; do not block functional work on the logo.
- Phase 2: application shell and navigation.
- Phase 3: company operational dashboard.
- Phase 4: company operations and shipment journeys; inbox-to-shipment navigation regression repaired.
- Phase 5: document review workspace; confidence labels distinguish OCR confidence from calibrated extraction confidence and preserve source evidence.
- Phase 6: company administration source audit and four additional regression tests; direct employee account creation/no invitations, role separation, permission gating and server-side tenant permission checks verified in source.
- Phase 7: private platform-owner administration source audit and five additional regression tests; all 11 modules and route/API role boundaries verified in source. Live/browser acceptance remains outstanding.
- Phase 8: cross-workspace intake/integration source audit and three additional regression tests; company connections remain tenant-scoped, platform secrets remain server-managed, and scanner-required processing is fail-closed. Real provider/worker/scanner acceptance remains outstanding.
- Existing platform-owner control plane: 11 areas already exist in source (overview, companies, prospect CRM, demo centre, processing console, integrations, output profiles, reports/usage, admin access, audit/security, platform settings), with prior audits/repairs through Phase 134 and control-plane verification through Phase 120. These must be audited and accepted, not rebuilt blindly.

Latest Phase 5 reported source verification: 230 JS files syntax-checked; 654 tests total, 653 passed, 0 failed, 1 skipped (external Certificate of Origin benchmark PDF unavailable). Re-run checks against the exact working tree before delivery.

## Revised execution phases

### Phase 6 — Company administration (current)
- Audit company team, role assignment, direct employee account creation, account status, deactivation/reactivation, password reset/recovery, company profile/settings, audit trail and onboarding checklist.
- Preserve the agreed account model: company admin creates employee accounts directly with email + initial password, shares credentials manually; no email invitations. Employees have operational access but cannot manage accounts. Company admin-only actions must be enforced server-side.
- Confirm supervisor blocker override requires a reason and audit event; avoid accidentally granting it to ordinary employees.
- Verify account recovery is durable, fail-safe and never stores/logs plaintext passwords.
- Ensure Team and Settings navigation are visible only with their corresponding permissions and every action has a real API-backed outcome.

### Phase 7 — Private platform-owner administration (current priority after Phase 6)
Audit and independently test all 11 areas, in this order:
1. Platform overview and truthful live status/metrics.
2. Company onboarding, tenant lifecycle, configuration and suspension controls.
3. Prospect CRM and consent records.
4. Isolated demo centre, legal hold, quotas, retention and release gates.
5. Processing console, queue/worker status, retries and dead-letter handling.
6. Platform integrations and provider health/credential boundaries.
7. XML/CSV output profiles, XSD bundle validation and version/approval controls.
8. Reports and usage; no fabricated counts or accuracy claims.
9. Admin access, owner bootstrap, role separation and privileged account lifecycle.
10. Audit/security, support-session limits and immutable evidence.
11. Platform settings, allowlists, approvals, history and rollback.

Test owner vs platform admin vs support vs analyst, plus company-user denial for every private route/API. Do not expose shipment documents or customer shipment content in platform-level company summaries.

### Phase 8 — Intake and integrations (both workspaces)
- Company-side manual upload, Gmail, Microsoft Graph and WhatsApp setup and status.
- Platform-side provider configuration/health and safe tenant provisioning.
- Verify authentication, webhook signatures, idempotency, retry, duplicate handling, tenant attribution, file limits, quarantine and malware scan fail-closed behavior.
- Do not enable paid workers/providers without explicit approval.

### Phase 9 — Backend/workflow integration (both workspaces)
- Exercise end-to-end intake → classification → extraction → field evidence → validation → human review → approval → XML/CSV generation → download → audit.
- Missing required fields hold shipment and request information.
- Authorized staff may approve; supervisor override requires reason + audit.
- Master and House B/L supported.
- V1 generates XML/CSV for download only; never automate ASYCUDA submission.
- Validate concurrent arrivals, idempotency, retry/recovery, tenant isolation and no data loss.

### Phase 10 — Responsive design and accessibility (both workspaces)
- Desktop/tablet/mobile review of every page and dialog.
- Keyboard-only, focus order, labels, contrast, zoom/reflow, reduced motion and screen-reader semantics.
- Authenticated pages and customer documents must not be cached by the service worker.

### Phase 11 — Interaction quality and UX polish (both workspaces)
- Inventory every interactive control and verify its real action, loading state, success/error state, disabled state, empty state and permission behavior.
- Replace remaining blocking/native dialogs with accessible in-app flows.
- Remove dead links, inert controls, misleading status labels and placeholder metrics.

### Phase 12 — End-to-end acceptance and handoff
- Authenticated browser E2E for both workspaces and all roles.
- Two-tenant adversarial data/API/Storage/output isolation tests.
- Worker + private malware scanner clean/infected acceptance, queue recovery, load/concurrency and backup/restore drills.
- Validate against customer-authorized Uganda documents, customer CSV templates and accepted ASYCUDA XML/XSD/code lists. Do not claim accuracy or compatibility without labelled evidence.
- Reconcile GitHub repository/history, Render service/branch/deployed commit and Supabase migration state before any deployment.
- Release only after explicit owner approval; otherwise hand off a tested source archive and clearly list external blockers.

## Mandatory acceptance gates for every phase

1. Inspect the current source and relevant API/schema/tests before editing.
2. Preserve existing behavior and tenant/security invariants; make focused changes, not broad rewrites.
3. Add regression tests for every repaired defect and important permission boundary.
4. Run `npm run check` and full `npm test`; report exact totals from the current run.
5. Inspect the final diff and archive contents; include a phase report and cumulative source archive.
6. Clearly separate source-level proof from live/browser/provider/deployment proof.
7. No remote mutation, push, deploy, paid resource, credential change or customer-data action without explicit user authorization.

## Current known external release blockers

- Certificate of Origin benchmark PDF is missing (one test remains skipped).
- No authenticated browser E2E/visual regression evidence for both workspaces yet.
- Worker and private ClamAV-compatible scanner require deployment/configuration and clean/infected-file tests.
- Gmail/Microsoft/WhatsApp provider journeys require authorized credentials and acceptance tests.
- Labelled Ugandan documents and verified ground truth are needed to benchmark/calibrate extraction.
- Uganda-accepted ASYCUDA XML/XSD/code lists and client CSV templates are required before compatibility claims.
- Backup/restore, load/concurrency and adversarial two-tenant isolation drills remain required.
- Package lock/Docker reproducibility, GitHub history/access and Render target/deployed commit need reconciliation before release.
- Supabase Auth leaked-password protection was observed disabled in the Phase 139 read-only audit and must be enabled by the owner before production onboarding.

## Current execution position

- Phase 0–5 source work is present in the latest delivered archive.
- The platform-owner control plane is already substantial and must be audited module-by-module in Phase 7; it is not being treated as absent.
- Phase 6 company-administration audit is complete. Phase 7 platform-owner audit is complete. Phase 8 source audit is complete; continue with live integration acceptance only when authorized provider/scanner/worker resources are available, otherwise proceed to Phase 9 source-level workflow acceptance.
- Final logo redesign is deferred; preserve the existing assets until the user resumes that work.
