# Phase 147 — `/admin` and `/review` Unfinished Feature Audit

Date: 16 December 2026  
Baseline: `lap-phase146-platform-admin-mobile-ux.zip` (full nested `source/source` tree).  
Scope: static source audit of both workspaces, frontend action wiring, API/service implementation, existing audit reports, release blockers, and full local regression suite. No production systems were changed.

## Executive result

Both workspaces contain substantial implemented functionality. Neither can be declared fully complete or production-accepted. The remaining work falls into four categories:

1. **Source-level feature gaps / deliberately limited scope** — functionality not present in the current UI or only provided as read-only visibility.
2. **External dependencies / safety gates** — source paths exist but cannot safely run until infrastructure, credentials, approved schemas or customer evidence exist.
3. **Live acceptance gaps** — source tests pass, but authenticated browser and real tenant/provider journeys have not been demonstrated.
4. **Security/release hardening** — required configuration and recovery evidence remain outstanding.

## `/admin` — platform-owner workspace

### Implemented in source

- Private platform sign-in and server-side platform-admin authorization.
- Overview dashboard with company, prospect, demo and active-company counts, recent companies and service-status area.
- Company onboarding: tenant plus initial company administrator; company profile, onboarding, membership overview and XML/CSV format configuration.
- Prospect CRM: pipeline stages, search/filter, notes, follow-up dates, consent capture/withdrawal and prospect-to-fresh-tenant conversion safeguards.
- Demo workspace lifecycle, consent-bound upload, document preview, quota controls, legal hold, retention scheduling, review and release-evidence recording.
- Processing observability: persisted queue-state counts, expired leases, oldest queued job, intake receipts and recent job records.
- Tenant-scoped integration configuration and encrypted credential storage paths.
- Versioned output-profile and format-sample onboarding, sample analysis and XSD bundle validation/publishing gates.
- Platform administrator registry, role separation, owner-only privilege changes, metadata-only support sessions, platform audit aggregation and allowlisted policy history/rollback.
- Responsive mobile navigation added in Phase 146; all 11 admin areas remain reachable.

### Unfinished, limited or gated

| Area | Finding | Classification |
|---|---|---|
| Demo Centre | Demo processing is explicitly disabled until a separate worker and private scanner are configured and verified. Upload/preview/lifecycle source exists, but a complete live demo processing-to-watermarked-output journey is not accepted. | External safety gate |
| Processing Console | UI explicitly describes itself as read-only persisted visibility. It does not operate worker processes or provide a verified operational remediation console. | Feature limitation |
| Worker/scanner operations | No deployed background worker or private ClamAV-compatible scanner was verified. Missing scanner configuration must fail closed; do not bypass it. | External safety gate |
| Integrations | Tenant-scoped credential/configuration source exists, but Gmail, Graph and Meta provider credentials, consent, webhook delivery, renewal and real mailbox/media tests are not configured/verified. A saved connection is not proof of a working provider connection. | External integration gate |
| Reports & Usage | Current metrics are database counts. Revenue, margin, billing/subscriptions, provider spend, SLA and commercial reporting are explicitly not calculated. | Feature gap / future scope |
| Platform settings | Only allowlisted non-secret policies are editable. Service keys, OAuth secrets, scanner endpoints, worker activation and production feature gates are intentionally server/deployment-managed, not editable here. | Deliberate boundary; operational work remains |
| Output profiles | Sample collection, analysis, XSD upload and profile workflow exist, but publication requires Uganda-accepted ASYCUDA schemas/code lists and customer-approved samples. | External acceptance gate |
| Admin access | Registry and support-session source exists; authenticated live role-matrix acceptance for owner, administrator, support and analyst remains outstanding. | Live acceptance gap |
| Dashboard health | The processing page's own copy warns that API health and persisted queue metrics do not establish that a worker is alive or processing jobs. | Observability limitation |

## `/review` — company workspace

### Implemented in source

- Company sign-in, tenant selection and permission-aware company workspace.
- Eleven company views: overview, inbox, shipments, review, missing information, exceptions, outputs, reports/audit, team, integrations and settings.
- Multi-file manual upload with per-file status, SHA-256 fingerprint/idempotency handling and durable queue hand-off.
- Intake inbox and shipment register/detail source paths.
- Document review with original evidence, extracted values, source-page/evidence references, field confirmation/correction/later-supplied decisions, conflict resolution and revision-aware audit history.
- Validation, blocker handling, supervisor override with reason, hold/request-information, return/reject and approval paths.
- Output generation/download source paths gated on exact approved revision, validation, conflicts, tenant profile and schema checks; V1 remains download-only.
- Exception, reconciliation proposal, notification route/reminder, output profile, team, company settings, audit and integration API dispatch/source paths.
- Direct company-admin employee creation is retained; employees do not gain account-management privileges by default.

### Unfinished, limited or gated

| Area | Finding | Classification |
|---|---|---|
| WhatsApp intake | Meta app/webhook credentials, verified signatures against the real provider, Business Account/phone setup and authorized media test are still required. | External integration gate |
| Gmail intake | OAuth client/mailbox authorization, Pub/Sub topic/audience/service identity and verified push delivery are still required. | External integration gate |
| Microsoft 365 intake | Entra app/tenant consent, Graph webhook and subscription renewal/notification acceptance are still required. | External integration gate |
| Background processing | A separately deployed worker with approved configuration is still required. Source worker and queue paths do not prove a live worker is running. | External infrastructure gate |
| Malware scanning | Private ClamAV-compatible endpoint and clean/infected-file acceptance tests are outstanding. The scanner-required fail-closed behavior must remain enabled. | External safety gate |
| OCR | Google Document AI processor/region/credential and a labelled Ugandan document benchmark are outstanding. Source extraction support does not establish real-world field accuracy. | External provider/benchmark gate |
| XML/CSV outputs | XML requires Uganda-accepted ASYCUDA XSD/code lists and a customer-approved sample; CSV needs the pilot customer's actual template and mapping acceptance. No automatic customs submission exists in V1. | External acceptance gate / deliberate V1 boundary |
| Notifications | Request-information and reminder paths enqueue through an outbox; real email/WhatsApp route delivery and delivery/retry behavior need provider-backed acceptance. | External integration gate |
| Reconciliation | The UI/source includes reconciliation proposals and grouping, but the real-world correctness of grouping/merge decisions needs representative customer shipment data and human acceptance. | Benchmark/live acceptance gap |
| Reports | Current reporting/audit surfaces should not be mistaken for financial, billing, profitability or SLA analytics unless backed by verified data sources. | Scope/data gap |
| Employee account lifecycle | Direct account creation and permission boundaries exist in source; real employee sign-in, password reset/recovery and deactivation must be exercised with actual tenant accounts. | Live acceptance gap |

## Shared release blockers affecting both workspaces

1. Authenticated browser E2E at phone, tablet and desktop sizes has not been completed. Chromium visual attempts timed out; no successful visual acceptance is claimed.
2. Adversarial two-tenant tests for API reads/writes, Storage objects, signed URLs, output downloads and worker processing remain outstanding.
3. Live Supabase schema/policy and actual deployed version need current reconciliation before release. Phase 139 previously recorded matching local/remote migration version lists for the development project, but that historical check is not a current production attestation.
4. Supabase Auth leaked-password protection was recorded disabled in the Phase 139 development-project check; it must be enabled and verified before production onboarding.
5. Database plus object-storage backup/restore drill, load/concurrency test, worker crash/retry exercise and recovery-time evidence remain outstanding.
6. Uganda-specific labelled documents, extraction ground truth, accepted ASYCUDA XML/XSD/code lists and a pilot-client CSV template are required for accuracy/output acceptance.
7. `package-lock.json` was absent in the earlier release reconciliation; reproducible dependency installation/build must be restored and verified.
8. GitHub repository access and Render service/deployed-commit reconciliation were not completed in the prior release reconciliation. No push or deployment is part of this audit.

## Verification performed for this audit

- Inspected actual Phase 146 `public/admin.html`, `public/admin.js`, `public/admin.css`, `public/review.html`, `public/review.js`, `public/review.css`, relevant server dispatch and platform/review HTTP/service modules.
- Read existing Phase 133–139 audit reports and Phase 146 report to compare prior claims with current scope and known release gates.
- `node --test`: **691 tests; 690 passed, 0 failed, 1 skipped**. The skipped test requires the external Certificate of Origin benchmark PDF.
- `npm run check`: **239 JavaScript files syntax-checked; 0 failed**.
- No authenticated browser session, external provider, worker, scanner, live tenant workflow, GitHub push, Render deployment or Supabase mutation was performed.

## Recommended implementation order

1. **Phase 148 — Admin feature completion:** decide and implement the missing commercial reporting/billing scope if required; clearly define operational remediation capabilities for the processing console; complete integration connection health/test/renewal UX without exposing secrets; improve structured forms for complex admin workflows.
2. **Phase 149 — Company workflow completion:** finish provider connection health and delivery visibility; complete team recovery/deactivation journeys; verify every shipment/inbox/review/exception/output action with real seeded tenant data; improve reconciliation review and report definitions.
3. **Phase 150 — Integration and processing activation:** only after approved cost and credentials, deploy worker + private scanner, configure provider integrations/OCR, then run clean/infected and real end-to-end intake-to-output tests.
4. **Phase 151 — Authenticated browser and tenant-isolation acceptance:** role matrix, two-tenant negative tests, phone/tablet/desktop screenshots, keyboard/accessibility pass and destructive-action confirmation tests.
5. **Phase 152 — Release/recovery certification:** approved schemas and customer templates, accuracy benchmark, load/crash/retry, database+Storage restore, lockfile/build reproducibility, and source/Render/Supabase commit reconciliation.

## Final status

**Source implementation: substantial. Full feature completion: not yet established. Production release: blocked.** This audit intentionally distinguishes code paths and passing automated tests from external systems and real-user acceptance.
