# Logistics Automation — Phase 49 Specification Gap Analysis and Completion Roadmap

**Baseline reviewed:** `logistics-automation-complete-phase49.zip`  
**Specification reviewed:** `Logistics_Automation_Complete_Build_Manual_v1(2).pdf`, version 1.0, dated 16 November 2026  
**Phase 49 evidence:** source tree, migrations, tests, README, build-status/required-inputs document, Phase 49 report, end-to-end audit and 11 December live-schema reconciliation report included in the archive.  
**Purpose:** identify what remains to satisfy the PDF specification. This is a source-and-evidence gap assessment, not a claim that the application is production-ready.

---

## 1. Executive conclusion

Phase 49 is a substantial working foundation, not a completed implementation of the 8 build phases or the 55-module register in the specification. It contains meaningful code for tenant-scoped intake, document processing, several deterministic extractors, reconciliation proposals, review/validation, output-profile foundations, CSV generation, guarded XML generation, email/WhatsApp integration primitives, notification outbox, tenant onboarding and format-sample analysis.

The archive's own status documents explicitly say that real provider journeys, real customer/OCR benchmarks, Uganda-specific ASYCUDA output, complete migration bootstrap, browser end-to-end testing, tenant-isolation testing, load/failure testing, restore drills and production deployment verification remain outstanding. Phase 49 itself added deeper sample analysis and safe structural inspection of DOCX/XLSX files; it did **not** create a malware scanner, release Office files from quarantine, implement a full OOXML processor, or prove Uganda XML compatibility.

**Overall verdict:** continue from Phase 49 as the baseline, but do not call it a finished product or pilot-ready. First reconcile the live database safely, then close the operational and evidence dependencies, then finish the workflow and platform modules, and finally prove the release gates.

### Important distinctions
- **Implemented in source** means code and/or automated tests exist in this ZIP. It does not mean the feature is deployed, connected to real provider accounts, correctly configured in the live database, or verified with real users.
- **Partial** means a limited version exists, but the specification requires more capability or proof.
- **External dependency** means code alone cannot finish the item; the founder, pilot client, provider console, customs authority or qualified adviser must supply something.
- **Not evidenced** means the archive does not contain proof that the required test, deployment, operational drill or acceptance exercise has happened.

---

## 2. What Phase 49 already contains

### 2.1 Foundation, identity and tenant controls — partially implemented
- Tenant, membership, role/permission and tenant-scoped data foundations.
- Supabase Auth integration, server-side user/admin clients, tenant-aware APIs and RLS/service-role boundaries.
- Platform-admin allowlist and tenant onboarding foundations. The agreed target is platform-admin-created initial company administrator accounts, followed by direct employee account creation by the company administrator (no invitation workflow).
- Tenant-specific configuration and versioned output/validation profile foundations.
- Audit records and tenant-scoped private storage conventions.

**Still needs proof/completion:** complete two-tenant API, database, storage, worker, report and export denial tests; review every privilege/RPC/view/function and support path; MFA and privileged-access operating controls; full environment separation; clean-install schema bootstrap.

### 2.2 Intake and document pipeline — partially implemented
- Manual upload (one file per request, 50 MiB stated limit), Meta WhatsApp webhook/media adapter, Gmail Pub/Sub and Microsoft Graph notification/sync primitives.
- Durable intake registration, attachment ordering, idempotency checks, immutable document versions, private storage and leased job processing/recovery.
- File signature/type/size/hash inspection; digital PDF text extraction; bounded PDF chunking; Google Document AI adapter.
- Classification and deterministic extractors for B/L, invoice, packing list, cargo manifest, delivery order and Certificate of Origin.
- Field evidence, OCR page-level quality signal and human-review flags.

**Still needs proof/completion:** real account/provider setup and live tests; complete event-loss/replay/outage proof; virus scanning and quarantine policy; real scanned-document OCR benchmark; actual Uganda customs declaration extractor; document intake support for Office formats (currently analysis-only/quarantined); stronger OCR table geometry for scanned cargo manifests; broader document coverage and benchmark data.

### 2.3 Shipment matching, validation and human review — partially implemented
- Exact-identifier reconciliation proposals with explicit human acceptance; conflicts remain visible.
- MBL/HBL extraction support and manifest-to-multiple-shipment linking foundations.
- Versioned validation profiles/runs, required-field and other rule types, issue history and blocker/override gates.
- Review workspace with source preview, evidence, corrections, conflict review, missing-information hold, override, approval and audit history.
- Corrections create immutable shipment revisions; approval/output provenance is tied to revision/profile/validation records.

**Still needs proof/completion:** complete canonical shipment model coverage and grouping across complex real customer bundles; false-merge/split measurement; real browser workflow tests; simultaneous reviewer/stale-edit/approval-race tests; proof that all edits invalidate stale approvals and outputs; complete operational exception ownership and customer-facing flows.

### 2.4 Output generation — partial and deliberately blocked for Uganda
- CSV generator with RFC4180 handling and formula-injection protection.
- XML serializer, namespace-aware mappings, tenant output profiles and XSD bundle storage/validation primitives.
- Output provenance records bind revision, approval, profile and schema digest; downloads are permission-checked and time-limited.
- XML route remains locked until correct mapping/schema evidence is supplied.

**Still needs completion:** real Uganda ASYCUDA XML contract and accepted sample; exact matching XSD/schema bundle, field dictionary, code lists and declaration type; Uganda mapping; client-specific CSV templates/column requirements; guided mapping/profile editor, sample preview, publish/rollback and change governance; golden accepted/rejected examples; independent validation in the correct target environment. Do not claim URA acceptance based only on local XSD validation.

### 2.5 Platform operations — partial
- Platform tenant creation, tenant lifecycle/configuration, format-sample onboarding and analysis foundations. Existing staff-invitation functionality is not the agreed target workflow and must be replaced or removed in favor of direct employee account creation by the company administrator.
- Notification route configuration and leased outbox dispatch for Gmail, Microsoft Graph and Meta WhatsApp templates.
- DOCX/XLSX bounded archive inspection; PDF/CSV/XML structural analysis; draft-only mapping suggestions.

**Still needs completion:** real delivery verification; malware scanner and controlled quarantine release; customer reports; complete processing/operations console; usage metering/quotas/subscription lifecycle; audited support access; retention/deletion/legal-hold workflows; global configuration governance; complete exception management and runbooks; production-ready onboarding acceptance journey.

### 2.6 Testing and delivery evidence — partial
- Large automated Node test suite and syntax-check script; dataset scripts for six document classes.
- Unit/component and migration-source tests are present.

**Still needs completion:** real browser end-to-end tests; real Supabase integration tests; real tenant isolation tests; provider contract/live tests; concurrency and failure injection; security and hostile-file testing; load/capacity tests; restore drill; deployment smoke tests; repeatable release acceptance evidence. The tests in the ZIP do not establish 99% accuracy or reliability.

---

## 3. Detailed remaining work mapped to the PDF's eight build phases

## Phase 0 — Evidence and external prerequisites

**Status: NOT COMPLETE. This is a hard dependency for several later phases.**

1. Obtain from the pilot clearing/logistics firm actual workflow steps and who performs each step.
2. Confirm the manifest/document types and the customer's shipment identity and grouping conventions, including how one manifest, one message or one PDF may relate to multiple shipments.
3. Obtain representative, permissioned shipment bundles (the archive asks for 10–20 bundles where possible) with verified ground-truth field values.
4. Obtain at least five completed delivery orders; the current delivery-order sample is a blank template and is not an accuracy benchmark.
5. Obtain at least five genuine Uganda customs declarations with field values checked by a clearing professional; none was supplied in the baseline evidence.
6. Include poor scans, rotated pages, stamps, handwriting, mixed pages and multi-page tables in the benchmark set.
7. Obtain a real accepted Uganda ASYCUDA XML output for the exact target system/version/regime, plus its matching XSD/schema, namespaces, code lists/reference tables, field dictionary and declaration/message type.
8. Confirm the target customs office, required units/currency/date conventions, mandatory fields, accepted/rejected examples, test environment and change process.
9. Obtain the client's actual spreadsheet template and exact CSV columns, order, labels, formats and totals.
10. Confirm pilot roles, approver permissions, blocker-versus-warning rules, missing-information owners, exception owners and notification recipients.
11. Complete provider-console decisions and approvals for Meta WhatsApp, Gmail/Pub/Sub, Microsoft Graph and Google Document AI; choose the actual OCR provider based on benchmark, privacy, residency, latency and cost.
12. Confirm hosting region, Render plans, Supabase plan/region, queue/broker topology, DB pool, storage, backups, monitoring and acceptable operating cost.
13. Obtain qualified Uganda privacy/legal review, client processing authorization, controller/processor roles, DPA/terms, retention/deletion and cross-border processing decisions.
14. Establish the pilot's baseline manual processing time, error/rework rate, volume and cost so ROI can be measured rather than assumed.

**Exit gate:** evidence register is complete, each dependency has an owner, and no Uganda XML compatibility or accuracy claim is made without the relevant evidence.

## Phase 1 — Foundation and database integrity

**Status: SOURCE FOUNDATION EXISTS; LIVE SCHEMA AND REPRODUCIBLE INSTALL ARE NOT COMPLETE.**

1. Reconcile all local migrations against the actual current Supabase migration history and schema before any write.
2. Resolve migration gaps and discrepancies: the Phase 49 report lists migrations for phases 35–37, 41–44 and 46–48 absent from the 11 Dec live history; numbering gaps 33–34 and 38–40 must be explained rather than assumed safe.
3. Apply only reviewed migrations in a controlled order after backup, checking function signatures/return types, grants, RLS, storage policies, buckets and table prerequisites.
4. Create and verify the private `format-samples` bucket and its policies only after Phase 41 dependencies have been reconciled and approved. The 11 Dec report says this bucket and Phase 41 tables were absent at that snapshot.
5. Restore the original first ten migration SQL bodies or create and review a complete schema bootstrap. The archive says those ten are empty historical placeholders and cannot bootstrap a fresh Supabase project.
6. Generate and commit a valid `package-lock.json`; the archive records npm registry DNS failure (`EAI_AGAIN`) and deployment currently uses `npm install --omit=dev`.
7. Establish separate local/dev/staging/prod configuration and credentials; ensure no secrets are committed or exposed to browser code.
8. Finish full authorization matrix tests for tenant members, company admins, platform admins and support; include worker and storage access.
9. Verify composite tenant-aware foreign keys/constraints and all exposed tables, RPCs, views and storage policies.
10. Confirm backup is available before migration and record commit/migration/deployment traceability.

**Critical safety rule:** never run `supabase db reset`, never blindly apply the entire local migration folder, and never assume an old schema snapshot is the current live state.

**Exit gate:** clean-install bootstrap works in an isolated project; upgrade path is reproducible; live schema matches reviewed migrations; tenant isolation and storage allow/deny tests pass.

## Phase 2 — Intake, integrations and durable processing

**Status: CORE CODE EXISTS; REAL PROVIDER AND FAILURE VERIFICATION REMAIN.**

1. Complete Google Cloud OAuth client, redirect URI, Gmail scopes, Pub/Sub topic, Gmail publish permission and signed OIDC push configuration.
2. Complete Microsoft Entra app, redirect URI, Graph permissions, public HTTPS notification endpoint and subscription lifecycle configuration.
3. Complete Meta Business/WABA/phone-number setup, webhook subscription, app secret, verify token, access-token lifecycle, media permissions and approved templates.
4. Run live OAuth consent, mailbox sync, notification receipt, media/attachment download, renewal and reauthorization journeys for each enabled provider.
5. Verify provider identity, webhook signature/clientState/OIDC, replay protection, dedupe and tenant resolution with real webhook traffic.
6. Verify Gmail history reconciliation/watch renewal and Graph subscription renewal/delta reconciliation across missed/delayed notifications and expired subscriptions.
7. Verify Meta attachment media retrieval, expiry, rate limits, retries and large/unsupported media behavior.
8. Verify notification sending through the configured exact integration account, correct scopes/consent/template parameters, provider acceptance, retry and delivery-status tracking. No real customer message had been sent in the baseline report.
9. Test that acknowledged inbound events cannot be lost during API crash, database outage, storage outage, provider retry, worker crash or duplicate delivery.
10. Prove bounded retries, dead-letter queue, controlled replay, leases/heartbeats, fairness/per-tenant backpressure and stuck-job recovery.
11. Add or validate a durable broker topology appropriate to the production workload. The manual recommends RabbitMQ with durable queues/publisher confirms/manual acknowledgements; the current code uses database-backed job leasing. Decide and document the actual architecture rather than assume a broker exists.
12. Confirm batch upload UX and per-file status; current manual upload endpoint is one file per request.
13. Add operational monitoring for provider cursors, expired credentials, webhook health, queue age and backlog.

**Exit gate:** real test accounts prove all enabled channels end-to-end; duplicate/outage/replay tests prove no acknowledged event is silently lost and retries are harmless.

## Phase 3 — File safety, classification, OCR, extraction and evidence

**Status: DETERMINISTIC DIGITAL-DOCUMENT PATH EXISTS; SCANNED/REAL-DATA QUALITY IS NOT PROVEN.**

1. Add a malware-scanning service and explicit quarantine/release process. Phase 49 Office archive inspection is structural safety, not antivirus.
2. Decide and implement safe support for Office files in the general pipeline; DOCX/XLSX samples are currently analyzed but remain quarantined and are not consumed as shipment documents. XLS binary files remain unsupported.
3. Benchmark OCR on real, permissioned Uganda customer documents, including low-quality scans, stamps, handwriting, rotated/mixed pages and tables.
4. Select OCR provider(s) using accuracy, field-level exact match, layout/table preservation, latency, privacy/residency and cost. Google Document AI adapter exists, but the archive says no paid OCR call was made and no provider accuracy is calibrated. PaddleOCR is only a future fallback.
5. Implement scanned-image/PDF extraction and layout geometry/table-cell preservation only after benchmark demonstrates safe performance. Cargo-manifest OCR-only extraction is currently held for human review pending geometry/table segmentation benchmark.
6. Add genuine customs declaration classification/extraction based on actual Uganda samples and verified field dictionary; this extractor is explicitly incomplete.
7. Expand completed delivery-order benchmark coverage; current file is a blank template.
8. Build representative held-out datasets split by customer/document to avoid leakage; record dataset composition, exclusions, confidence intervals and model/schema versions.
9. Calibrate confidence per field against labelled ground truth. Keep OCR page confidence distinct from field correctness. Current extraction confidence is NULL/uncalibrated and machine-extracted fields remain review-required.
10. Set field-criticality thresholds with the pilot. Critical identifiers may require exact match or mandatory human confirmation.
11. Measure classification precision/recall, identifier exact match, numeric/date accuracy, line-item precision/recall, missing-field detection, conflict recall, correction rate and false merge/split.
12. Ensure evidence records retain source document/version, page, coordinates/table cell, source text, extraction method, model/schema version, OCR quality and review/correction status.
13. Ensure unknown, unreadable, ambiguous, unsupported-language and conflicting values stay explicit and route to review; do not guess.

**Exit gate:** representative held-out benchmark and provenance report exists; bad/ambiguous inputs fail safely; no 99% claim until measured evidence supports it.

## Phase 4 — Shipment model, grouping, reconciliation and validation

**Status: INITIAL RECONCILIATION AND VALIDATION EXIST; FULL REAL-WORLD MODEL/MEASUREMENT IS NOT PROVEN.**

1. Audit the canonical shipment model against the PDF's complete object list: parties/roles, containers, seals, cargo/packages, invoice headers/lines, charges, shipment-document links, B/L parent-child links, revisions and external identifiers.
2. Verify Master and House B/L relationships on real bundles, including one Master to multiple House B/Ls and late-arriving documents.
3. Implement and test robust shipment grouping where one message contains multiple shipments, one shipment spans messages, one PDF contains multiple documents, and a manifest covers multiple B/Ls.
4. Add/verify safe normalization for identifiers while preserving original source strings and leading zeros.
5. Measure false merges and false splits on a labelled pilot set; require human resolution for ambiguity.
6. Verify reconciliation never silently promotes machine candidates into canonical shipment facts; the current proposal acceptance deliberately leaves canonical shipment data empty for human review.
7. Complete conflict lifecycle: candidate evidence, resolution actor/reason, immutable history and revalidation after resolution.
8. Confirm invoice arithmetic checks, package/weight totals and units report differences without silently rewriting source values.
9. Confirm required-field blockers and warning rules are tenant-profile-specific, versioned and evidence-backed.
10. Test state transitions, missing-info hold, supervisor-only blocker override with mandatory reason/audit, and re-opening after material edits.

**Exit gate:** labelled bundle tests demonstrate safe grouping/reconciliation; missing/conflicting fields block correctly; no silent conflict resolution or invented data.

## Phase 5 — Human operations, dashboard, approval and audit

**Status: REVIEW WORKSPACE EXISTS; FULL CUSTOMER UX AND CONCURRENCY ACCEPTANCE REMAIN.**

1. Build/complete the full customer dashboard areas in the manual: Overview, Inbox, Shipments, Review, Missing Information, Exceptions, Outputs, Reports, Team, Integrations and Settings.
2. Complete the double-sided review workspace for all supported document types: actual received file/page on left; extracted/canonical data, evidence, confidence and human decisions on right.
3. Ensure page/field navigation synchronizes between evidence and document preview, including multi-page and table evidence.
4. Add review session/concurrency protection and stale revision detection; test two reviewers editing simultaneously.
5. Prove approval is permission-based (`shipment.approve`), not hard-coded to a job title.
6. Prove blocker override requires `validation.override_blocker`, a reason and immutable audit record; original blocker remains visible.
7. Bind approval to exact shipment revision/hash, validation run and output profile/version; any material edit invalidates prior approval/output eligibility.
8. Ensure approvals cannot race with edits or profile changes; reject stale writes.
9. Complete missing-information request tracking, recipient ownership, due dates, incoming-response matching and delivery-state visibility.
10. Complete exception queues with severity, owner, safe customer-facing message, retry eligibility and resolution history.
11. Add accessible responsive customer UI, error/empty/loading states and real browser tests. The current archive is a small public review HTML/JS app, not the React/TypeScript frontend architecture described in the manual.
12. Add customer-facing audit/history visibility that exposes necessary operational information without exposing internal secrets or excessive diagnostic detail.

**Exit gate:** browser E2E tests prove source-to-review-to-correction-to-approval workflow; stale edits rejected; approval binds exact revision/profile/validation; audit complete.

## Phase 6 — XML/CSV output and delivery

**Status: CSV AND XML INFRASTRUCTURE EXISTS; UGANDA XML IS NOT COMPLETE AND REMAINS LOCKED.**

1. Obtain the authoritative Uganda ASYCUDA artifacts in Phase 0; do not reverse-engineer production XML from unrelated fixtures.
2. Identify exact declaration/message type, regime, version, namespaces, schema bundle, field dictionary, code lists and required reference values.
3. Map Uganda canonical fields to the exact XML structure, including conditional/repeating elements, code-list lookups, units, dates and numeric formats.
4. Build the guided mapping editor, schema introspection, sample preview, test fixture preview, validation feedback, publish and rollback workflow. The build status explicitly lists the guided mapping editor/schema introspection/fixture preview/publish-rollback UI as outstanding.
5. Build versioned client-specific CSV templates and validate against actual customer spreadsheet examples.
6. Create golden XML fixtures from accepted samples and rejected/negative fixtures; compare deterministic output and independent XSD/business validation.
7. Validate output against the complete local XSD include/import bundle with network disabled and preserve exact schema bundle digest.
8. Verify output can only be generated from the exact approved snapshot; store generator, mapping/profile, schema/template, validation and source lineage plus checksums.
9. Test formula-injection protection, encoding, delimiters, line endings, column count, required values, row counts and large exports.
10. Verify download permission, short-lived URL expiry, audit trail and repeat download behavior.
11. Keep automatic ASYCUDA submission out of V1. Distinguish generated file, downloaded file, submitted declaration and customs acceptance in UI, logs and marketing.

**Exit gate:** deterministic golden tests pass; XML passes exact target XSD and independent business checks against accepted Uganda samples; CSV matches client template; full lineage exists; no auto-submit.

## Phase 7 — Platform operations, onboarding and commercial controls

**Status: TENANT ONBOARDING/CONFIGURATION FOUNDATIONS EXIST; FULL OPERATIONS SUITE IS PARTIAL.**

1. Finish repeatable onboarding as a **platform-admin-operated service**. The intended operating model is that you (the platform owner/super-admin) control company onboarding; the customer supplies business information, authorizations, sample documents and staff details, but is not expected to configure technical integrations, schemas or processing rules alone.
2. Prove a new tenant can be configured without a code fork and without access to another tenant's data.

### 7A. Required founder-operated company onboarding workflow

This is a required product workflow, not an informal checklist kept only in the founder's head. Build it into the platform-admin console with a persistent onboarding record, stage/status, assigned owner, timestamps, outstanding items, evidence/attachments, notes and an immutable audit trail. A company must not be marked active merely because its tenant row exists.

**Stage 1 — Company intake and qualification (platform admin owns the stage)**
- Create an onboarding case with a unique case ID and status (lead, information requested, under review, approved to configure, paused, rejected, pilot, active, suspended, offboarding).
- Capture the company's legal/trading name, operating contacts, authorized decision-maker, business email/phone, operating locations and requested service scope. Collect only necessary information and store it with appropriate access controls.
- Record who requested the service, who is authorized to approve data processing, the intended pilot start, expected document volumes/types and operational hours.
- Record service/package, setup scope, commercial terms, trial/paid status and any signed agreement/DPA or other required authorization. Do not activate processing without required contractual/privacy approvals.
- Record the customer's actual workflow, shipment/document types, MBL/HBL conventions, grouping rules, required fields, blocker/warning rules, missing-information contacts, approvers, exception owners and escalation contacts.
- Mark missing information explicitly; assign a responsible person and due date. Do not silently proceed on assumptions.

**Stage 2 — Platform-admin tenant provisioning**
- From the platform-admin console, create the tenant/company record and the initial designated company-administrator account using the company-selected login email; generate a tenant-specific onboarding checklist.
- Assign tenant status as `setup` or equivalent so the company cannot use production workflows prematurely.
- Configure tenant identity, timezone/date and number conventions, allowed document types, retention policy, quotas/limits and feature entitlements.
- Do not require company roles or permission bundles by default. All employees receive full operational access; company-account administration remains restricted to the company administrator. Optional role-based restrictions are enabled only when requested by the company administrator. Never grant platform-admin privileges to customer users.
- Verify tenant isolation before importing any real customer documents. All records, storage objects, jobs, reports and outputs must be tenant-scoped.
- Record the provisioning actor, time, configuration version and any failed/rolled-back step. Provisioning actions must be idempotent so retries do not create duplicate tenants, memberships or integrations.

**Stage 3 — Secure administrator handover and direct employee account creation**
- Create the initial company administrator account directly; no email invitation or invitation acceptance flow is required. Use a secure temporary credential/first-login setup process and manually hand over the initial access details.
- The company administrator creates employees from the company dashboard using an Add User action, employee email and initial password, then manually hands the credentials to the employee.
- Do not require role selection. Employees receive full operational access by default; only employee account administration is reserved to the company administrator. Optional roles are enabled only at the company's request.
- Ensure credentials are never stored or logged in plaintext; use the authentication provider's secure password creation/hash and reset mechanisms. Never reveal an existing password.
- Test account creation, duplicate identity handling, tenant membership, deactivation/removal, session revocation, password reset/change, last-administrator protection and audit history.

**Stage 4 — Integration setup (platform admin guides; customer authorizes)**
- Create tenant-bound integration records for the selected channels only: WhatsApp Business/Meta, Gmail/Google Workspace or Microsoft 365/Graph. Do not require every channel if the customer will not use it.
- Guide the customer through provider ownership, OAuth consent, webhook verification, required scopes, phone/mailbox selection, notification templates/consent and token renewal. Keep credentials and tokens in approved secret storage/provider flows; never store them in onboarding notes or ordinary database fields.
- Verify inbound attachment retrieval, sender/tenant resolution, webhook authenticity, duplicate handling, renewal/reconciliation and provider outage recovery with test events.
- Verify outbound missing-information/notification delivery only where the customer has authorized the channel and required consent/templates are in place.
- Record each integration's owner, status, scopes, last successful test, expiry/renewal state and failure reason. A configured integration is not `verified` until a real test succeeds.

**Stage 5 — Customer-specific workflow and output configuration**
- Register the customer's document types and operational rules, including accepted B/L variants, manifest structure, shipment grouping conventions and exception routing.
- Configure required fields, validation rules, warnings/blockers, override permissions and missing-information request recipients using versioned tenant configuration.
- Obtain the actual customer CSV spreadsheet and configure a versioned CSV template with column order, labels, formats, encoding and required values; preview against real sample data.
- Configure XML only when the exact Uganda ASYCUDA target declaration/message type, accepted sample, matching XSD/schema, namespaces, field dictionary and code lists are available and independently checked. Until then, clearly mark XML as unavailable/blocked for that tenant; never invent a profile or imply customs acceptance.
- Require review and approval of configuration changes before activation. Preserve versions and ensure old outputs remain tied to the profile/template version used to create them.

**Stage 6 — Controlled sample processing and customer sign-off**
- Upload a permissioned sample bundle supplied by the customer; include multiple attachments, more than one shipment where applicable, MBL/HBL relationships, duplicates, poor scans and known conflicts.
- Run the complete path: intake → file safety → classification/OCR/extraction → evidence → grouping/reconciliation → validation → human review/correction → approval → permitted CSV/XML generation and download.
- Compare every critical extracted value against customer-confirmed ground truth. Record corrections, unresolved ambiguities, OCR limitations, field confidence/calibration status and known unsupported cases.
- Test missing-required-field holds, missing-information request, authorized approval, supervisor-only blocker override with reason/audit, stale-edit rejection, output permission and recovery after a controlled failure.
- Record customer acceptance or rejection per test case, outstanding defects, owner and due date. Do not convert unresolved critical defects into a verbal waiver.

**Stage 7 — Training, go-live authorization and handover**
- Train the company owner/admin and relevant staff on inbox handling, document review, corrections, conflicts, missing information, approvals, outputs, exceptions and support escalation.
- Provide a tenant-specific operating guide, support contact, escalation path, service hours, data/retention summary and known limitations.
- Obtain explicit customer pilot/go-live sign-off from an authorized representative and internal platform-admin release approval.
- Change tenant status from `setup`/`pilot` to `active` only when mandatory onboarding gates pass. Record who authorized activation, when, which configuration versions were active and which acceptance evidence was reviewed.
- Monitor the first live transactions with enhanced checks; define a rollback/pause procedure that stops new processing safely without deleting originals or losing queued events.

**Stage 8 — Ongoing account administration and offboarding**
- Platform admin can view tenant status, onboarding history, integration health, processing backlog, exceptions, usage, plan/entitlements, retention settings and audit events across tenants, subject to least privilege.
- Provide controlled actions to pause/resume processing, suspend/reactivate a tenant, change plan/limits, renew/reconnect integrations, assign support cases and initiate an approved configuration change. Every privileged action requires actor, reason, timestamp and audit trail.
- Support access is read-only by default, time-limited and reason-bound; elevated access must be explicitly authorized and audited. No silent impersonation.
- Offboarding must include customer authorization, export/data handover, integration token revocation, retention/legal-hold decision, deletion schedule and proof of deletion when due. Suspension must not silently delete data.

**Platform-admin console screens and records required**
- Onboarding pipeline/list with filters, stage, blocker count, assigned owner, next action and due date.
- Company profile and verification/authorization records.
- Tenant provisioning wizard and idempotent setup status.
- Initial company-administrator account provisioning; company-admin direct employee account creation, deactivation/removal and password administration; optional roles only when requested.
- Integration setup/health/test history with secret-safe status only.
- Workflow/document/validation configuration and version history.
- CSV/XML profile setup, preview, approval and activation status.
- Sample-processing acceptance checklist and sign-off record.
- Training/go-live checklist, activation approval and handover record.
- Tenant lifecycle, plan/usage, support, audit and offboarding controls.

**Onboarding acceptance gate:** demonstrate the entire workflow from a new company enquiry to a securely provisioned, configured, trained and explicitly approved active tenant, then repeat it for a second isolated tenant. Verify no cross-tenant data exposure, no duplicate provisioning on retry, no secrets in admin screens/logs, and a complete audit trail for every privileged action. A tenant cannot go active while mandatory legal/authorization, security, integration, sample-processing or customer-acceptance gates remain unresolved.
3. Complete platform super-admin dashboard for tenant lifecycle, global schemas/rules/profiles, jobs/queues, integration health, usage/cost, incidents and audit.
4. Complete global configuration governance with review/approval/version/activation/rollback and historical output immutability.
5. Complete processing/operations console for queue health, failed jobs, provider calls, replay, leases and exception triage.
6. Complete customer reports and platform operational reports.
7. Implement idempotent usage metering for documents/pages/OCR/storage/outputs/provider calls, quota enforcement and backpressure.
8. Implement subscription/trial/past-due/suspended/cancelled/export/deletion lifecycle; suspension must not silently destroy data.
9. Implement audited, time-bound, reason-bound support access; read-only by default, no silent impersonation.
10. Complete notification delivery monitoring, recipient consent/templates and retry/dead-letter UI.
11. Complete tenant retention configuration and deletion workflows, including object bytes, DB references, derivatives, outputs and backup expiry.
12. Validate onboarding acceptance cases: mixed channels, duplicate events, multiple attachments, MBL/HBL, grouping conflict, missing-info hold, correction, override reason/audit, approval, XML/CSV, download permissions and recovery.
13. Validate commercial assumptions with pilot time/error baseline, willingness-to-pay, service/support cost and gross margin; no fixed pricing or ROI claim is proven by the codebase.

**Exit gate:** repeatable tenant onboarding and audited platform operations work across at least two isolated test tenants; usage and lifecycle states are measured and controlled.

## Phase 8 — Security, reliability, observability, capacity and production release

**Status: NOT COMPLETE. Automated unit tests alone do not satisfy this phase.**

1. Complete threat model and security review for IDOR, cross-tenant access, SQL injection, XSS, CSRF where applicable, SSRF, path traversal, malicious archives, unsafe parsers, prompt injection, dependency compromise and secret leakage.
2. Run security tests across anonymous, member, company admin, platform admin and support identities for API, DB, Storage, worker, report, export, job and signed URL access.
3. Add distributed rate limits and abuse controls for upload, OAuth, webhook, mapping and expensive processing endpoints.
4. Complete malware scanning, hostile PDF/Office/archive tests and quarantine release controls.
5. Complete observability dashboards and alerts for inbound rate, duplicates, attachment failures, queue depth/oldest age, stage latency, retries/DLQ, worker heartbeat, CPU/memory, DB pool, storage, OCR cost, corrections, false merges/splits, review wait and output validation.
6. Implement structured logs/traces with tenant/request/correlation/job/stage identifiers while excluding secrets, tokens, signed URLs and unnecessary document text.
7. Write and rehearse runbooks for broker/DB/storage outage, OCR outage, WhatsApp/email outage, expired OAuth, stuck worker/lease, backlog, corrupt file, XML profile defect, suspected exposure and restore.
8. Complete backup policy for database and object storage; coordinate restoration of metadata and object bytes.
9. Run isolated restore drills; verify row counts, tenant isolation, checksums, job recovery, integrations and audit. Set RPO/RTO only after successful drills.
10. Run failure-injection tests: DB/broker/storage outage, provider rate limit, token expiry, OCR timeout, malformed provider/model response, worker kill, resource pressure and outbox crash.
11. Run concurrency tests: duplicate webhooks/workers, crash after commit before ack, simultaneous reviewers, approval racing edit, duplicate output and multi-tenant uploads.
12. Run load profile from the PDF: candidate 20 tenants, 1,000 documents in 10 minutes and 5,000 queued documents, including large multi-page scans. These are test targets, not current capacity claims.
13. Measure p95/p99 API latency, queue wait/completion, error rate, memory, DB saturation, storage, provider limits and per-tenant fairness.
14. Complete CI gates: lint/format, type checks, unit/integration/E2E, migration tests, RLS/storage tests, worker idempotency, XML golden/XSD, CSV edge cases, dependency/secret scans.
15. Complete lockfile-based reproducible build; test Docker image and `xmllint` behavior in an actual container (the archive says some local tests mock `xmllint`).
16. Verify Render API and worker independently, graceful shutdown, health checks, secrets, restart policy, actual plan limits, deployment and rollback.
17. Separate dev/staging/prod and perform staged release with smoke tests and monitored pilot cohort.
18. Sign the production readiness checklist only after all evidence is attached.

**Exit gate:** security, failure, load, recovery and release acceptance evidence is complete; no unsupported accuracy, throughput, uptime or customs-acceptance claim.

---

## 4. Additional source-code and architecture gaps identified

These items cut across the eight phases and should not be lost inside broad phase labels:

1. **Architecture divergence:** the PDF recommends React + TypeScript + Vite frontend and Python FastAPI modular-monolith backend with SQLAlchemy/Alembic. Phase 49 is a Node.js ES-module application with a small HTML/CSS/JS review interface and Supabase JS dependency. This is not automatically a defect, but it is a material architecture deviation. Decide formally whether to keep the existing Node/Supabase architecture or migrate; document an ADR and map every required contract before adding more code. Do not start a rewrite merely to match the diagram if the current implementation can satisfy the requirements safely.
2. **Durable broker choice:** the PDF recommends a managed durable broker (proposed RabbitMQ). The Phase 49 code describes DB-backed durable job leasing. Verify whether this meets the operational load/reliability target or whether a broker is required. Document the choice and prove redelivery/backpressure semantics.
3. **First ten migration placeholders:** source archive explicitly says they are empty and cannot bootstrap a fresh project. This is a release blocker for reproducible installation.
4. **Local/live schema drift:** Phase 35–37 and 41–48 migrations are source-only relative to the 11 Dec snapshot; Phase 47/48/49 depend on Phase 41 tables and `format-samples` bucket. Reconcile current live state before using these endpoints.
5. **Lockfile absence:** no package lock; reproducible dependency installation is not yet established.
6. **Frontend completeness:** current review app does not evidence all customer dashboard and platform-admin areas in the PDF; responsive/accessibility/browser tests are absent from the evidence.
7. **No real pilot tenant journey:** the 9 Dec audit says the live database had no tenants, integrations, inbound events, documents, shipments, approvals, output profiles or outputs at that checkpoint. Confirm current state afresh; do not treat the old snapshot as today's live state.
8. **No 99% evidence:** all machine-extracted fields are uncalibrated/review-required. Synthetic invoice benchmarks and small/synthetic datasets do not prove real Uganda shipment accuracy.
9. **No customs acceptance evidence:** local XSD validation is not customs acceptance; Uganda-specific XML stays locked pending accepted samples and exact schemas.
10. **No malware certification:** Office structural inspection is not antivirus scanning; files remain quarantined.
11. **No production capacity evidence:** the 20-tenant/1,000-in-10-min/5,000-queue profile is a proposed test profile only.
12. **No backup/restore evidence:** backup and object storage recovery must be tested together, not inferred from provider backups.

---

## 5. Ordered execution roadmap (recommended sequence)

The roadmap below preserves dependencies and avoids building later layers on an unverified database or untrusted inputs.

| Order | Work package | Main deliverables | Must finish before |
|---|---|---|---|
| 0 | Freeze and baseline Phase 49 | Immutable copy/hash of ZIP; branch/commit record; source inventory; issue register; no destructive edits | All further work |
| 1 | Live DB and migration reconciliation | Read-only current schema/history report; migration dependency graph; safe backup; reviewed rollout plan; bootstrap decision | Any schema migration or Phase 47–49 runtime use |
| 2 | Foundation completion | Restore/bootstrap migrations; lockfile; environment separation; tenant/RLS/storage tests; ADR on Node vs PDF architecture and DB queue vs broker | Live pilot data |
| 3 | Founder/client evidence pack | Real Uganda XML/XSD/code lists; client CSV; real document bundles; declaration samples; workflow/roles; provider/legal approvals | Uganda extraction/output and pilot acceptance |
| 4 | Security and file-safety gate | Malware scanner; quarantine/release; rate limits; hostile-file tests; secret/access review | Customer files in general processing |
| 5 | Provider integration activation | Gmail/PubSub live journey; Graph live journey; Meta live journey; notification send verification; recovery/reconciliation tests | Automated customer intake and messaging |
| 6 | OCR and extraction benchmark | OCR provider decision; real scanned-document benchmark; customs declaration extractor; field calibration; benchmark report | Confidence/accuracy claims and automated extraction scope |
| 7 | Shipment model and workflow closure | Canonical model audit; MBL/HBL/multi-shipment tests; conflict/grouping benchmark; state machine and validation acceptance | Full human review acceptance |
| 8 | Customer UI and human operations | Complete dashboard; double-sided review; missing-info/exceptions; concurrency-safe corrections/approval/audit; browser E2E | Pilot user acceptance |
| 9 | Output closure | Uganda XML mapping/profile UI; accepted golden fixtures; independent validation; client CSV templates; output lineage/download tests | XML/CSV pilot release |
| 10 | Platform operations | Super-admin; onboarding; reports; usage/quotas; support; retention/deletion; notifications/exception operations | Multi-tenant commercial rollout |
| 11 | Production hardening | Security suite; load/concurrency/failure tests; observability; runbooks; backup/restore; deployment/rollback drills | Production launch decision |
| 12 | Pilot acceptance and controlled launch | Signed pilot cases; measured accuracy/latency/cost; incident owner; rollback plan; explicit V1 download-only boundary | General availability |

### Practical build rule
At each work package: (a) inspect the existing implementation first; (b) identify the exact missing code/schema/UI/test; (c) implement only that gap; (d) run focused tests; (e) run regression suite; (f) inspect migrations and permissions; (g) update this roadmap with evidence and commit/hash. A phase is not complete merely because files were added or tests were mocked.

---

## 6. Founder/client actions required (not code tasks)

1. Supply a genuine accepted Uganda ASYCUDA XML output, exact matching XSD/schema bundle, code lists and field dictionary from the intended target version/regime.
2. Supply actual customer CSV spreadsheet template and expected column mapping.
3. Supply 10–20 representative real shipment bundles with verified field ground truth, plus completed delivery orders and genuine customs declarations.
4. Authorize a pilot tenant and provide the company's legal/trading name, the designated company administrator email and agreed initial-account handover process; staff are added later by that administrator directly from the company dashboard. Roles are optional and enabled only on request.
5. Complete Google, Microsoft and Meta provider-console setup and authorize required scopes/templates/notifications.
6. Approve OCR/provider spend, storage/backup/hosting cost and the production operating budget.
7. Obtain qualified Uganda data-protection/legal review and written client processing authorization.
8. Confirm the pilot's operational rules: mandatory fields, blockers vs warnings, missing-info owners, approvers, exception owners and escalation contacts.

**Never send passwords, service-role keys, OAuth secrets, refresh tokens or WhatsApp access tokens in chat.** Configure secrets only in the appropriate provider console/secret store/Render environment.

---

## 7. Acceptance checklist before declaring V1 complete

- [ ] Fresh project can be installed reproducibly from reviewed migrations/bootstrap.
- [ ] Existing project migration rollout is reconciled and verified; no blind reset/application.
- [ ] Two-tenant isolation passes for API, DB, storage, workers, outputs, reports and exports.
- [ ] Real WhatsApp, Gmail and/or Graph channels enabled for the pilot have passed live intake and recovery tests.
- [ ] No acknowledged event is lost; duplicates/retries/replays are harmless and observable.
- [ ] Originals are immutable; files are scanned/quarantined safely; derivatives and outputs are checksummed.
- [ ] Representative OCR/extraction benchmark exists; field-level confidence is calibrated or explicitly unavailable; no unsupported 99% claim.
- [ ] MBL/HBL, multi-shipment manifests, grouping, reconciliation and conflict cases pass real bundle tests.
- [ ] Missing required fields hold; blockers/overrides follow permissions; overrides require reason and audit.
- [ ] Double-sided review works in browser; concurrent/stale edits are rejected safely.
- [ ] Approval binds exact revision/profile/validation; material edits invalidate prior approval.
- [ ] Uganda XML is grounded in exact accepted samples and matching XSD/code lists; deterministic and independently validated.
- [ ] CSV matches the pilot's actual template and passes formula-injection/encoding/row/column tests.
- [ ] Outputs are bound to approved snapshots and have full lineage/checksum; V1 does not auto-submit to ASYCUDA.
- [ ] Exceptions, notifications, onboarding, support and audit are operational.
- [ ] Security, rate-limit, hostile-file, concurrency, failure-injection and load tests pass.
- [ ] Database and object storage restore drill succeeds; runbooks and incident contacts are assigned.
- [ ] Render API/worker deployment, health, secrets, graceful shutdown, rollback and monitoring are verified.
- [ ] Pilot acceptance is signed and accuracy, latency, cost and ROI are measured rather than assumed.

---

## 8. Evidence and limitations of this assessment

This analysis is based on the Phase 49 ZIP's source tree, migrations, tests, README, build-status/required-inputs document, Phase 49 report, end-to-end audit and 11 December live-schema reconciliation report, compared with the 15-page Build Manual v1.0. The ZIP itself contains 254 archive entries.

The live-schema reconciliation is dated **11 December 2026** and explicitly read-only. Its findings are a historical snapshot, not proof of the current database state. Before any migration or deployment, inspect the current project again.

The archive's Phase 49 report states its own verification as **320 passed, 0 failed, 1 skipped** and `npm run check` passed. The skipped test depends on an external Certificate of Origin benchmark file. Passing automated tests prove only the tested code paths in that environment; they do not prove live provider integration, real customer accuracy, production security, load capacity, restore capability or customs acceptance.

The PDF is an implementation specification, not evidence that the external dependencies have been supplied or that acceptance gates have passed. Where the archive does not prove completion, this roadmap marks the work as remaining or unverified rather than assuming success.

---

## 9. Source documents used

- `Logistics_Automation_Complete_Build_Manual_v1(2).pdf` — sections 1–33, especially the 55-module register, eight build phases, open dependencies and production-readiness checklist.
- `code/README.md` — implemented foundations and limitations.
- `code/docs/BUILD_STATUS_AND_REQUIRED_INPUTS.md` — explicit incomplete items, founder/client inputs and quality boundary.
- `code/docs/audits/END_TO_END_AUDIT_2026-12-09.md` — end-to-end evidence and highest-priority gaps.
- `code/reports/live-schema-reconciliation-2026-12-11.md` — live schema/migration snapshot and safe rollout requirements.
- `code/reports/phase-49-format-sample-analysis-and-safe-office-inspection.md` — Phase 49 deliverables, security boundaries and test results.


## 10. Agreed onboarding and employee-account model — discussion decision (12 December 2026)

This section records the founder's explicit operating decision. It supersedes invitation-based staff onboarding language elsewhere in this roadmap.

### 10.1 Platform administrator creates the company and its first administrator
- The platform administrator creates the tenant/company from the platform-admin dashboard.
- The platform administrator creates the initial designated company-administrator account using the login email selected by the company.
- The company administrator's initial password/access is handed over manually by the platform administrator.
- Prefer a one-time temporary credential or forced first-login password setup/change. If the founder enters a chosen initial password, it must never be stored or displayed in plaintext, logged, or recoverable by the platform administrator after creation. Store only a strong password hash using the authentication provider's supported secure flow.
- Record who provisioned the account, when, tenant association, and whether first-login setup/password change was completed. Do not place credentials in onboarding notes or audit events.

### 10.2 Company administrator creates employee accounts directly
- No email invitation workflow, invitation acceptance link, or invitation email is required.
- The company dashboard has an **Add User** action.
- The company administrator enters the employee's email address and an initial/desired password, then creates the account.
- The administrator manually hands the employee their login email and initial password.
- Employee accounts are automatically linked to the correct tenant. The create operation must prevent cross-tenant membership, duplicate active identity conflicts and accidental creation of a platform administrator.
- Employees receive full operational access to their company's workspace by default.
- Employees cannot add/remove users or manage other users' accounts/passwords.
- The company administrator can deactivate/reactivate or remove employee access and is the only company-level actor allowed to set/reset employee passwords. Employees do not receive employee-account password-management controls by default; any later self-service password-change option requires an explicit product decision.
- Passwords are never readable after creation. The system stores only secure hashes through the authentication provider; an administrator reset must set a new credential through a trusted server-side auth operation, never retrieve the old password, and must revoke existing sessions/refresh tokens where supported. The administrator may hand the new initial/reset credential to the employee manually, but the plaintext must exist only transiently during the operation and must never be persisted or logged.
- Removing/deactivating a user revokes active sessions/tokens as supported, while retaining historical shipment actions, approvals, corrections and audit records.
- The company administrator must not be able to remove or disable the last active company administrator without first establishing a replacement.

### 10.3 Default permissions and optional roles
- Do not require role selection during employee creation.
- Default employees have the same operational permissions as the company administrator for shipment/document work, review/correction/approval, and permitted XML/CSV generation/download, subject to the system's global safety gates and tenant boundaries.
- Only company-account administration is reserved to the company administrator by default: adding/removing/deactivating users and managing user account credentials.
- Role-based restrictions/custom roles are optional. They are introduced only when the company administrator requests them and the configuration is explicitly enabled. The platform must still enforce non-negotiable platform security boundaries, tenant isolation and the documented supervisor-only validation-blocker override rule unless that rule is deliberately revised through a separate approved decision.
- The platform administrator retains platform-level authority over tenant lifecycle, global configuration, security, plans/limits and audited support; this is not a company role that customers can grant to employees.

### 10.4 Required dashboard changes
**Company dashboard — Team Management**
- Add User form: employee email and initial password; create-account result and clear duplicate/error handling.
- Employee list: name/email, active/disabled status, account creation date and last login where available.
- Actions: deactivate/reactivate, remove access, set/reset employee password and optional role/permission configuration when explicitly enabled.
- Clear display of the company administrator account and protection against removing the last administrator.
- No invitation queue, invitation status, resend invitation or invitation acceptance workflow.

**Platform administrator dashboard**
- Create tenant and initial company administrator account.
- Secure initial credential handover status without storing/displaying the password.
- View tenant's company administrator and account status; support controlled recovery/replacement of the administrator.
- Platform-wide employee counts and account-security/audit events, without exposing plaintext credentials.
- Tenant suspension and platform-level access controls remain separate from company employee management.

### 10.5 Acceptance tests for this decision
- Platform administrator can create a tenant and its initial company administrator without sending an invitation email.
- Company administrator can create an employee with email and initial password; the employee can sign in and is bound only to that tenant.
- Employee can use all default operational functions but cannot create/remove users or manage other accounts.
- Company administrator can deactivate/remove an employee and the employee loses access; historic records remain attributable to that employee.
- Duplicate email, duplicate membership, malformed input, weak password, failed account creation and retry cases fail safely without orphaned or cross-tenant accounts.
- No plaintext password appears in database tables, logs, audit events, exports, error messages or admin screens after submission.
- Company-administrator password reset replaces the employee credential, invalidates old credentials/sessions as supported, and never reveals an existing password; employees cannot manage other accounts or change account passwords by default.
- Last-company-administrator protection works.
- Optional roles can remain disabled without blocking onboarding; if enabled by request, permissions are tested explicitly.

---

## 11. Whole-system discussion register — decisions and evidence still needed

The following items are not all coding gaps. Some require founder decisions, pilot-customer decisions, external artifacts or technical verification. They should be discussed and closed before the relevant module is treated as complete. The register is intentionally explicit so that implementation does not silently invent business rules.

### A. Company onboarding and commercial relationship
1. What exact company information must be collected before creating a tenant: legal/trading name, registration details if applicable, physical/contact details, authorized representative, billing contact and operating locations? Do not assume a specific KYC/legal requirement without qualified Uganda advice.
2. What evidence of authorization is required before connecting a company's mailbox or WhatsApp account and processing its documents?
3. Does every company receive one primary administrator, and can the company later request a second company administrator? What is the controlled ownership-transfer/recovery process if the original administrator leaves?
4. What onboarding statuses and mandatory gates are required: prospect, assessment, awaiting customer information, setup, testing, pilot, active, paused, suspended and offboarding?
5. What service package, setup fee, recurring fee, included document volume, overage rule, support hours and service commitments are offered? Which actions should be blocked or merely warned when a limit is reached?
6. Is a branch/office concept required in V1, or is one tenant-wide workspace sufficient for the first pilot?

### B. Staff access and account lifecycle
1. Confirm whether the company administrator may create additional company administrators, or whether only the platform administrator can appoint/replace the primary administrator.
2. Confirm whether employee email must be unique platform-wide (recommended for a single login identity) and how an existing user who works for multiple companies is handled.
3. Confirm whether the company administrator can permanently delete a user record or only deactivate/revoke access while retaining an audit-preserving identity record. Recommended default: deactivate/revoke, preserve history, and apply deletion only through retention/privacy procedures.
4. Confirm password length/strength policy, whether the administrator-provided initial password is changed at first login (this conflicts with the current administrator-only password-change decision and must not be implemented until resolved), administrator reset/recovery when the company administrator is unavailable, MFA expectations and what happens when an employee loses access to their email.
5. Confirm whether user limits are plan-based and whether there is a hard block, warning or paid overage when the limit is reached.
6. Confirm whether optional custom roles should be configurable by the company administrator themselves or enabled/configured by the platform administrator after a request.

### C. Real shipment workflow and document handling
1. Map the actual customer journey from receiving a message/file to identifying a shipment, grouping documents, review, approval, output, delivery and closure.
2. Confirm every document type accepted in V1, which are mandatory/optional, and what happens to unknown or unsupported files and non-English documents.
3. Define shipment identity and grouping rules: one message with multiple shipments, one PDF with multiple documents, one manifest covering multiple B/Ls, one MBL with many HBLs, late-arriving documents and duplicate/revised documents.
4. Decide who owns missing-information requests, which communication channel is used, whether the system drafts or sends messages, who approves outbound messages, and how responses are attached to the correct shipment.
5. Define exception categories, assignment, priority, due dates, escalation, reassignment and closure rules.
6. Confirm whether shipments need customer/client references, job numbers, customs entry numbers, vessel/voyage, arrival dates, port, transporter or other operational metadata beyond the current canonical model.
7. Decide whether shipment status tracking beyond document preparation is in scope for V1, or whether the product ends at validated downloadable output.

### D. Approval, validation and accountability
1. Confirm the default full-operational-access rule for employees against the existing supervisor-only blocker-override rule. Recommended interpretation: employees can review and approve, but only a designated supervisor can override a validation blocker with a reason and audit record. This is a business-rule conflict that needs explicit confirmation.
2. Define which actions require a second-person review, if any, for high-risk fields or output generation.
3. Confirm whether approval is per shipment, per declaration/output, or both, and who may reopen a previously approved shipment.
4. Define what constitutes a material edit that invalidates approval and generated outputs.
5. Define how corrections made after output generation are handled, including versioning, superseded downloads and customer notification.
6. Confirm what audit information the company administrator can see versus what remains platform-internal.

### E. Integrations and communication
1. Decide which channels are required at launch versus optional: manual upload, WhatsApp Business, Gmail and Microsoft 365/Graph.
2. Decide whether a company can connect multiple mailboxes, WhatsApp numbers or branches, and who authorizes each connection.
3. Confirm whether the customer owns the provider account and tokens, how access is revoked on offboarding, and how consent/scopes are documented.
4. Decide which notifications are sent to staff: new documents, failed processing, missing information, approval needed, integration disconnected, output ready and service alerts.
5. Define whether the system sends customer-facing messages automatically or only prepares drafts for human sending.
6. Confirm retry/escalation behavior when provider APIs are down, subscriptions expire or messages fail.

### F. Data, privacy, security and retention
1. Confirm data-controller/processor roles, lawful basis/authorization, DPA/contract terms, cross-border processing, retention periods, deletion, backups and legal holds with qualified Uganda privacy/legal advice.
2. Decide which documents and fields each employee may access under the default full-access model; confirm whether all company employees may see all customers' shipment documents.
3. Define tenant offboarding exports, format, delivery authorization, retention window and deletion certificate/process.
4. Define support access approval, scope, duration, read-only default and customer visibility/audit.
5. Confirm MFA policy for company administrators and platform administrators, session duration, device/session revocation and suspicious-login response.
6. Define incident response contacts, notification obligations and evidence preservation process with qualified advice.

### G. Outputs and external acceptance
1. Identify the exact Uganda ASYCUDA version, declaration/message type, regime and target workflow for V1.
2. Obtain the accepted XML artifact, matching schema/XSD, namespaces, code lists, field dictionary, examples and test-environment process from the pilot/customs source.
3. Decide whether XML profiles are global, tenant-specific or a shared base with tenant overrides; define who approves profile changes.
4. Obtain each pilot customer's real CSV template, column order, data types, date/number conventions, formulas and multi-row rules.
5. Decide output naming, versioning, download expiry, re-download policy, superseded-output handling and who receives output-ready notifications.
6. Confirm that V1 remains download-only and never automatically submits to ASYCUDA unless a separately approved future scope changes that boundary.

### H. Reports, operations and service management
1. Decide which metrics company users need: shipment counts, processing time, backlog, exceptions, correction rate, staff workload and output history.
2. Decide which metrics only platform admin can see: cross-tenant volume, queue health, provider costs, OCR quality, model calibration, infrastructure health and margin.
3. Define company support request flow, severity levels, response expectations, escalation and support history.
4. Define usage units for billing: documents, pages, OCR calls, storage, outputs, users or combinations; ensure metering is idempotent.
5. Define quota behavior during a provider outage or billing issue so that accepted documents are not silently discarded.
6. Confirm operational targets for queue age, processing latency, availability, recovery time and recovery point; set numerical targets only after hosting and pilot evidence.

### I. Technical architecture and release evidence
1. Decide formally whether to retain the Phase 49 Node.js/Supabase architecture or migrate to the PDF's proposed FastAPI/React architecture; record an ADR and avoid an unplanned rewrite.
2. Decide whether DB-backed job leasing is sufficient or a separate durable broker is required; prove delivery, retry, backpressure and recovery semantics.
3. Reconcile the current live Supabase schema/migration history read-only before applying any migrations; the 11 Dec report is historical only.
4. Decide the supported file formats, size/page limits, batch limits and safe processing/quarantine behavior.
5. Confirm OCR provider based on representative benchmark results, data handling, latency and cost.
6. Define measurable acceptance thresholds for extraction accuracy by critical field/document type, false merge/split, classification, queue latency and system reliability. Do not use a blanket 99% target without field-level benchmark evidence.
7. Confirm backup/restore RPO/RTO and test database plus object-storage recovery together.
8. Confirm hosting region, provider limits, production budget, alert ownership, deployment/rollback authority and incident runbooks.

### 11.1 Discussion priority — resolve in this order
- **Priority 1 — blocks safe workflow design:** employee approval vs supervisor-only override; company-admin succession/second-admin policy; account identity/password recovery; exact shipment grouping and exception ownership; missing-information communication; data access/retention authorization.
- **Priority 2 — blocks pilot configuration:** actual company document workflow and V1 document types; channels and provider ownership; CSV template; ASYCUDA evidence and target declaration; output approval/versioning; reports and notifications.
- **Priority 3 — blocks commercial scale:** branches, service packages/pricing/quotas, support hours/SLA, usage billing, offboarding/export, company-level roles if requested.
- **Priority 4 — technical proof gates:** architecture decision, queue/broker decision, current schema reconciliation, OCR benchmark/provider, security and restore, load/capacity and release thresholds.

**Working rule:** these are discussion prompts, not assumed requirements. Record each decision with owner, date, rationale, affected modules, acceptance tests and whether it is V1, later release or out of scope. Keep external evidence dependencies separate from founder preferences and technical recommendations.

---

## 12. External technical research — implementation guidance for the modules

**Research date:** 12 December 2026. This section separates vendor/security documentation from product decisions. External guidance informs how modules should be engineered; it does not prove that Phase 49 already implements them or that a provider/customs authority has accepted the product.

### 12.1 Identity, employee accounts and tenant isolation

**Research basis:** Supabase's current guidance says authorization for multi-tenant data should be enforced in PostgreSQL with Row Level Security (RLS), not merely by adding tenant filters in application queries. It says to enable RLS on every exposed table, write separate policies for each operation, and separately secure Storage objects because Storage policies do not automatically inherit application-table policies. The `service_role`/secret key bypasses RLS and must remain server-side. OWASP recommends deny-by-default, explicit authorization checks and authorization tests; it also describes least privilege as a security principle.

Sources:
- https://supabase.com/docs/guides/getting-started/the-supabase-way-to-build
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/storage/security/access-control
- https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html

**Build guidance for this product:**
1. Treat a login identity and a company membership as separate concepts. A user may have one identity and one or more explicitly granted tenant memberships, but no tenant membership must be inferred from an email address alone.
2. Every tenant-owned row must carry a tenant key and be protected by database-enforced policies. Apply the same boundary to Storage object paths/policies, downloads, background jobs, reports, exports, search, realtime and support tools.
3. Company-admin-created employee accounts must be created through a trusted server-side function that verifies the caller is the tenant's company administrator, validates the tenant/user relationship, creates the identity and membership atomically or safely compensates on failure, and records an audit event. Never expose the Supabase service-role key to the browser.
4. Keep the user's chosen initial password only in request memory long enough to create the auth identity; do not persist it in application tables, logs, audit events, analytics or error reports. Use the authentication provider's password hashing and reset/change mechanisms. Avoid a feature that reveals existing passwords.
5. Enforce the agreed simple default: all employees have full operational access; only company administrators can create/deactivate employees and manage employee accounts. Keep platform-admin powers separate. Optional roles may later add restrictions, but must not be required to onboard a company.
6. The all-operational-access default is a deliberate business choice that differs from OWASP's least-privilege recommendation. Contain the risk by keeping account administration, tenant configuration, integration secrets, platform controls and privileged overrides separately authorized; document the accepted exposure and test it.
7. Test every API/table/storage operation with two tenants and multiple users, including guessed IDs, changed tenant IDs, direct object URLs, export/download endpoints, background jobs and admin/support paths. Include negative tests for unauthenticated, non-member, disabled and removed users.
8. Account deletion should normally mean immediate deactivation/revocation while retaining attributable historical records, subject to approved retention/deletion policy. Do not cascade-delete approvals or audit history.

### 12.2 Webhook and mailbox intake

**Research basis:** Meta's webhook documentation describes SHA-256 signature validation using `X-Hub-Signature-256`, expects prompt HTTPS acknowledgement, and explicitly warns that deliveries can be batched or retried; it recommends deduplication. Gmail push uses Cloud Pub/Sub, provides a mailbox `historyId`, requires renewing `watch` at least every seven days (daily renewal is recommended), and warns notifications may be delayed or dropped, so clients need history synchronization/reconciliation. Microsoft Graph requires validation of `clientState`, subscription renewal and lifecycle handling; subscriptions expire, notifications can be retried, and endpoints must respond promptly.

Sources:
- https://developers.facebook.com/docs/graph-api/webhooks/getting-started/
- https://developers.google.com/workspace/gmail/api/guides/push
- https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks
- https://learn.microsoft.com/en-us/graph/change-notifications-lifecycle-events

**Build guidance:**
1. Webhook endpoints should authenticate/validate the provider request, persist a minimal durable event/inbox record, then acknowledge quickly. Do not perform OCR or large file downloads synchronously inside the webhook request.
2. Store provider event IDs/message IDs, tenant-bound integration IDs, payload hashes, received time and processing state. Add unique constraints/idempotency keys so duplicate deliveries cannot create duplicate documents or shipments.
3. Treat notifications as signals to fetch authoritative mailbox/message state, not necessarily as the complete document payload. Persist Gmail history cursors and Graph subscription/resource cursors where relevant.
4. Build scheduled reconciliation: renew Gmail watches and Graph subscriptions before expiry; detect stale cursors/subscriptions; recover missed events by querying provider history/delta APIs where supported.
5. For Meta, validate the raw request body against the signature before trusting payload data. Handle arrays/batches as individual events and safely retry failed processing.
6. Separate intake receipt from processing. A durable inbox/outbox/job record must make it possible to resume after worker crashes, provider outages, duplicate notifications and partial file downloads.
7. Maintain a tenant-specific integration health record: authorized account, scopes, status, last successful event, cursor/expiry, renewal status, last error and reconnection action. Never show tokens/secrets in the UI.
8. Discuss provider-specific retention, customer consent, outbound message templates and costs before enabling automatic customer communications.

### 12.3 File security, OCR and extraction quality

**Research basis:** OWASP's file-upload guidance warns that extension and Content-Type checks alone are insufficient and recommends careful server-side validation of uploaded content. Microsoft Document Intelligence distinguishes OCR/read confidence from field-extraction confidence; it notes the two are not interchangeable and recommends human review for critical scenarios. Google Document AI supports confidence-aware extraction and evaluation against human-labelled ground truth; its evaluation tooling reports precision/recall/F1 and shows that raising a confidence threshold can improve precision while reducing recall.

Sources:
- https://community.owasp.org/vulnerabilities/Unrestricted_File_Upload
- https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/concept/accuracy-confidence?view=doc-intel-4.0
- https://docs.cloud.google.com/document-ai/docs/evaluate
- https://docs.cloud.google.com/document-ai/docs/custom-based-extraction

**Build guidance:**
1. Quarantine every new file before parsing. Validate size, extension allowlist, MIME as a hint, file signature/magic bytes, page count, archive expansion limits, encryption, malformed structures and hash. Scan with a maintained malware engine/provider before release to processing.
2. Store original bytes immutably in private tenant-scoped storage. Derivatives, OCR text, page images, extracted values and outputs must be separately versioned and linked to the original checksum.
3. Process documents in isolated, resource-limited workers with timeouts, memory/page limits and no unnecessary network access. Treat PDF/Office/archive parsers as hostile-input boundaries.
4. Preserve page numbers, bounding boxes/regions, table geometry, text spans and original-document references for every extracted field where the provider exposes them.
5. Store separate signals: OCR transcription confidence, field extraction confidence, document-type confidence, deterministic validation results, cross-document agreement/conflict and human-confirmation state. Do not present OCR confidence as a probability that the business fact is correct.
6. Create a ground-truth benchmark labelled by qualified human reviewers. Split training/tuning data from a held-out test set; report per-document-type and per-field precision, recall, F1, exact match, false acceptance and false rejection. Include poor scans, layouts, handwriting, stamps and unseen variants.
7. Set thresholds by field risk and measured benchmark results. Low confidence, conflicting sources, invalid values or missing evidence should route to review; do not let a high model score override a failed business validation.
8. Record model/provider/version, preprocessing version, schema version, source span, confidence components, correction and reviewer. Re-run evaluation after model or prompt/rule changes.
9. Do not automatically learn from a correction until it is reviewed, labelled and admitted to a controlled benchmark/training dataset.

### 12.4 Shipment model, reconciliation and human review

**Research-derived engineering recommendation:** use a canonical shipment/declaration model independent of the incoming document layout and independent of any one OCR provider. Treat documents as evidence attached to shipment entities, not as the shipment itself.

**Build guidance:**
1. Represent company, intake event, original document, document version, detected document, shipment, master B/L, house B/L, container, package/line item, party, validation run, review decision, approval and output as explicit linked entities with stable IDs.
2. Preserve one-to-many and many-to-one relationships. A single manifest may cover several shipments; one MBL may relate to multiple HBLs; one shipment may accumulate documents from different channels and at different times.
3. Make automatic matching produce explainable candidate links with evidence and scores. Require human confirmation for ambiguous matches. Measure false merges and false splits independently; a wrong merge can contaminate several shipments.
4. Keep original extracted values, corrected values, source evidence and revision history. Never overwrite the only copy of an extraction or source document.
5. Use optimistic concurrency/version checks for review edits. A stale browser session must not overwrite a newer correction or approval.
6. Treat validation as a versioned deterministic run over a specific shipment revision and tenant profile. Approval binds to that exact revision, validation run and output profile. Any material change invalidates approval eligibility.
7. Keep state transitions explicit and auditable: received, quarantined, classified, extracted, needs review, missing information, conflict, validated, approved, output generated, delivered/downloaded, closed or failed. Do not allow UI labels to imply customs submission/acceptance.
8. Keep approval, override and exception handling distinct. The user's preferred all-employee operational access must be reconciled with the earlier supervisor-only blocker-override rule before implementation.

### 12.5 XML/CSV output and customs compatibility

**Research limitation:** the web research in this pass did not locate a definitive public Uganda URA/ASYCUDA XML schema, accepted manifest sample, field dictionary or target declaration contract sufficient to authorize a production XML mapping. The existing roadmap's external evidence requirement therefore remains unchanged.

**Build guidance:**
1. Do not invent Uganda tags, namespaces, codes or required fields from generic ASYCUDA examples. Obtain artifacts for the exact target version/message type from URA, the pilot firm or the authorized implementation channel.
2. Keep the canonical shipment data model separate from XML and CSV serialization. Use versioned mapping profiles with explicit field transforms, code-list lookups, required/conditional/repeating element rules and deterministic serialization.
3. Validate XML locally against a pinned, complete schema bundle with external network resolution disabled; then run any available target-system/business validation using the official test process.
4. Maintain golden accepted/rejected fixtures and compare byte-stable or structurally normalized output as appropriate. Record schema/profile/generator versions and checksums.
5. CSV profiles must be customer-specific and versioned. Test delimiter, quoting, encoding, line endings, decimal/date conventions, formulas, row counts, multi-row structures and spreadsheet compatibility.
6. Generate only from an immutable approved data snapshot. Revisions after approval must require revalidation and reapproval.
7. Keep V1 download-only. Distinguish `generated`, `downloaded`, `submitted` and `accepted` as different states; do not claim the latter two without external evidence.

### 12.6 Dashboards and platform operations

**Build guidance (engineering recommendation, not a vendor mandate):**
1. Company dashboard should prioritize action queues: new documents, processing, review required, missing information, conflicts, approvals, outputs ready and failures. Make shipment search/filtering and clear ownership central.
2. The shipment review screen should provide source document and extracted values together, preserve page/field evidence, show actionable validation messages and prevent approval of stale revisions.
3. Company administrator area should include direct Add User (email + desired initial password), active/disabled user list, account deactivation/reactivation, administrator-managed password reset, and audit history. No invitation workflow. Employee password changes are not enabled by default; roles remain optional only on customer request.
4. Platform-admin dashboard should be cross-tenant but strongly privileged: onboarding pipeline, tenant lifecycle, integration health, queue/exception console, quality/benchmark metrics, usage/quotas, support access, audit, infrastructure health and controlled offboarding.
5. Any platform support access into a tenant should be time-bound, reason-bound, logged and read-only by default. Avoid a hidden impersonation capability.
6. Keep company-facing operational information separate from platform diagnostics, provider secrets, internal fraud/security signals and model-governance detail.
7. Dashboard counts must be derived from durable workflow states, not guessed client-side counters. Every action should lead to a record, an owner and an auditable outcome.

### 12.7 Reliability, testing and release engineering

**Build guidance:**
1. Use durable inbox/outbox/job state, idempotency keys, bounded retries with backoff, dead-letter handling, replay controls, leases/visibility timeouts and poison-message isolation.
2. Apply backpressure and per-tenant fairness so one large customer cannot starve other tenants. Limit concurrent OCR by provider quota and tenant policy.
3. Instrument each document end-to-end with correlation IDs linking webhook, intake, storage, OCR, extraction, review, validation, output and delivery. Avoid logging document contents, tokens or passwords.
4. Test provider duplicate/reordered/missing events; worker termination; database/storage/provider outage; expired OAuth; queue saturation; large/hostile files; stale edits; simultaneous approvals; tenant-crossing attempts; retry/replay and partial failure.
5. Measure service indicators: intake-to-durable-receipt time, queue age, processing latency, failure/retry rate, backlog by tenant, OCR cost/page, review correction rate and field-level benchmark accuracy.
6. Backups must cover both database metadata and object storage. Perform restore drills that verify references, checksums, tenant boundaries and usable original files—not merely that a database backup can be restored.
7. Define RPO/RTO, capacity limits, alert thresholds, on-call/incident owner, rollback steps and cost ceilings before pilot go-live.
8. A green unit-test suite is not a production gate. Require real provider tests, live-schema verification, browser E2E, tenant isolation, hostile-file tests, concurrency/failure tests, load tests and restore evidence.

---

## 13. Research-informed discussion items to resolve before implementation

These questions are added because external documentation and architecture research show that they materially affect safe implementation. They are not answered automatically by vendor documentation.

### Must resolve before account/access modules are finalized
1. Is the company administrator allowed to create additional administrators, or is there one primary administrator with a controlled succession process?
2. Can a single login email belong to more than one logistics company? If yes, how does the user switch tenant context and avoid cross-tenant leakage?
3. Does the company administrator set an employee's initial password and hand it over manually as requested, with forced first-login change, or should the employee set a new password immediately after receiving the temporary credential?
4. What happens when the administrator loses access to their email or leaves the company? Define recovery proof and who can authorize transfer.
5. Confirm that employees' full operational access includes viewing all company documents and shipments, editing all records, approving, generating outputs and downloading them. The blocker-override exception remains a separate decision.
6. Should user limits be enforced by subscription plan, and what happens when the limit is reached?

### Must resolve before intake and communications are finalized
7. Which channels are mandatory for first launch, and can one company connect multiple mailboxes/numbers?
8. Who owns and authorizes each connected provider account? What is the approved process for revocation and reconnect?
9. Should the platform send missing-information requests automatically, prepare drafts for an employee, or require manual sending?
10. How should the system behave when a webhook is received but attachment download fails, or a provider notification is missed beyond its retry window?

### Must resolve before shipment/review workflow is finalized
11. What exact event creates a shipment: first manifest, first B/L, manual creation, or a human-confirmed grouping proposal?
12. Can one incoming document contain several shipments, and can one shipment be assembled from several separate messages and files?
13. Who can merge/split shipments, and what evidence and audit confirmation are required?
14. Which fields are critical enough to require second-person verification, regardless of employee's full operational access?
15. Can any employee reopen an approved shipment, or should reopening require a reason and elevated approval?

### Must resolve before outputs are finalized
16. Which exact Uganda ASYCUDA declaration/message type and version are in the pilot scope?
17. Who supplies and verifies the accepted XML/XSD/code-list package, and how will schema changes be communicated?
18. Does every customer need a different CSV template? Who signs off a new or changed template?
19. What should happen to a previously downloaded output when the underlying shipment is corrected?

### Must resolve before platform operations and commercial modules are finalized
20. What usage unit is billed: documents, pages, shipments, OCR pages, storage, users or a combination?
21. What happens at a quota limit: block new intake, accept into a safe pending queue, warn, or charge overage? Do not silently drop incoming customer documents.
22. What support access may you use, how does the customer authorize it, and how is it visible in their audit trail?
23. What data export, retention period and deletion confirmation does an offboarding customer receive?
24. What numerical operational targets should be promised only after pilot measurements: processing time, availability, recovery time and accuracy by critical field?

**Implementation rule:** attach each resolved answer to the relevant module, a named decision owner, date, rationale and acceptance tests. If a question is unresolved, implement a safe configurable boundary or leave the feature disabled; do not silently choose a business rule.


## 14. Research-informed design notes and newly prioritized discussion decisions (12 December 2026)

This section consolidates the web research reviewed during the 12 December design discussion. It is implementation guidance, not proof that any feature exists in the Phase 49 source or live deployment.

### 14.1 Security and tenant isolation
- Follow Supabase guidance for Row Level Security on every exposed tenant-owned table and separate Storage object policies. Never rely on frontend filtering as the tenant boundary.
- Keep the Supabase service-role/secret key server-side. Employee creation, company-admin provisioning, password reset, tenant lifecycle and privileged support operations must run through trusted server-side functions that verify the caller and tenant context.
- Test positive and negative access across database queries, APIs, Storage objects, signed downloads, exports, background workers, reports and support tooling using at least two tenants.
- Keep the business rule of full operational access for employees as the default, while separately protecting platform administration, company user administration, secrets, configuration, and any explicitly restricted override actions.
- Account creation uses the administrator-entered email and desired initial password. The password may be used transiently for the authentication-provider account-creation call only. Never store, echo, log, audit, export or later reveal it. Store authentication-provider password hashes only.
- Because the founder's stated rule reserves employee password changes to the company administrator, do not add employee password-change UI by assumption. Resolve first-login password rotation and emergency recovery before implementation; do not silently weaken account security to satisfy manual handover.

### 14.2 Webhook and mailbox reliability
- Treat provider notifications as signals, not as proof that the original attachment has been durably ingested. Persist a durable event record, download and checksum the original file, and only then mark the document safely received.
- Authenticate provider callbacks; use provider-specific signature/client-state/OIDC validation, deduplication, replay protection and fast acknowledgement after durable receipt.
- Gmail watch notifications can be delayed or dropped and watches require renewal; implement scheduled renewal and history reconciliation.
- Microsoft Graph subscriptions expire and require lifecycle/renewal handling; implement delta/reconciliation recovery for missed events.
- Meta webhook deliveries may be retried or batched; validate signatures and make processing idempotent.
- Keep integration health visible to the company administrator and actionable provider diagnostics in the platform-admin console. Never expose provider tokens/secrets.

### 14.3 File safety and extraction quality
- Quarantine incoming files before parsing. Validate file signatures, allowed types, size, page count, archive expansion, encryption and malformed structures; use maintained malware scanning before release.
- Isolate parsers/OCR workers with bounded CPU, memory, time and network access. Preserve immutable originals and checksum-linked derivatives.
- Preserve page/region/table evidence and model/provider/schema versions for extracted values.
- Separate OCR transcription confidence, field extraction confidence, deterministic validation, cross-document agreement and human confirmation. Calibrate against a held-out, human-labelled Uganda document benchmark, reported per document type and critical field.
- Unknown, unreadable, ambiguous, conflicting or unsupported-language content must be routed for human handling rather than guessed.

### 14.4 Shipment model and review integrity
- Model shipments independently from incoming documents. Support one-to-many and many-to-many relationships, including one manifest covering multiple shipments, one shipment receiving documents over multiple channels, and one MBL linked to multiple HBLs.
- Automatic matching should create explainable candidate links; ambiguous matches require human confirmation. Measure false merges and false splits separately.
- Preserve original extracted values, corrections, evidence and immutable revisions. Use concurrency/version checks to prevent stale reviewers overwriting newer work.
- Bind validation and approval to a specific shipment revision and versioned tenant profile. Material edits invalidate approval eligibility and require revalidation/reapproval.

### 14.5 XML/CSV output controls
- Do not invent Uganda ASYCUDA tags, namespaces, codes, declaration types or required fields. Obtain the exact target-version contract, accepted example, schema/XSD, field dictionary and code lists from an authoritative source or authorized pilot workflow.
- Keep canonical shipment data independent of output formats. Use versioned mapping profiles and deterministic generation.
- Validate locally against a pinned schema bundle with external resolution disabled, then use the authorized target test/acceptance process where available. Local XSD validation alone is not proof of URA acceptance.
- Generate only from the approved immutable snapshot; retain schema/profile/generator versions and checksums. V1 remains download-only.
- CSV templates must be customer-specific where required and tested for encoding, delimiter, quoting, numeric/date conventions, formulas and row structures.

### 14.6 Reliability and release evidence
- Use durable inbox/outbox/job records, idempotency, bounded retries/backoff, dead-letter handling, replay controls, leases/heartbeats, backpressure and per-tenant fairness.
- Instrument the document journey with correlation IDs from webhook through storage, OCR, extraction, review, approval and output. Do not log document contents, passwords or tokens.
- Test duplicate/reordered/missed events, worker termination, provider/database/storage outages, expired OAuth, queue saturation, hostile files, concurrent edits/approvals and tenant-crossing attempts.
- Back up both database metadata and object storage; perform restore drills that verify original files, checksums, references and tenant boundaries. A successful database restore alone is insufficient.
- Treat unit-test success as one layer only. Production acceptance also needs real-provider tests, live-schema reconciliation, browser end-to-end tests, security/tenant isolation, load/failure tests, restore evidence and pilot sign-off.

### 14.7 Newly prioritized founder decisions — discuss before the affected modules are finalized
The following are open decisions, not assumptions. Existing answers elsewhere in this roadmap remain in force unless explicitly changed.

1. **Company administrator succession:** may the company administrator create another company administrator, or must the platform administrator appoint/replace the primary administrator?
2. **Employee visibility:** does full operational access mean every employee can see every shipment and every original customer document belonging to that company, including sensitive commercial documents?
3. **Shipment creation:** should the first incoming document automatically create a provisional shipment, or should the system propose a grouping for human confirmation before creating the canonical shipment?
4. **Multi-document grouping:** how should one email/WhatsApp message containing several shipments, one PDF containing multiple documents, one manifest covering multiple B/Ls, late-arriving documents and revised copies be handled?
5. **Missing-information communication:** should the system only flag missing data, prepare a message for an employee to send, or send automatically under an approved tenant template and recipient rule?
6. **Post-output scope:** does V1 end when validated XML/CSV is generated/downloaded, or must it also track subsequent customs/shipment progress? Do not imply ASYCUDA submission or acceptance in V1.
7. **User limits:** are employee accounts unlimited, or limited by the company's service plan? What happens at the limit without losing or silently dropping incoming documents?
8. **Branch model:** does V1 need multiple offices/branches with shared or branch-scoped work queues, or one tenant-wide workspace?
9. **Shared identities:** can one email/login identity belong to multiple logistics companies? If yes, define tenant switching and membership isolation; never infer membership from matching email alone.
10. **Password lifecycle:** does the administrator-provided initial password remain valid until the company administrator resets it, or must first login force a password change? The latter conflicts with administrator-only password changes and needs an explicit decision. Define emergency recovery if the company administrator is unavailable.
11. **Employee removal:** should “delete” mean immediate deactivation/revocation with historical attribution retained (recommended), with permanent deletion handled only under an approved retention/privacy process?
12. **Approval and overrides:** confirm whether all employees can approve shipments and whether blocker override remains supervisor-only with a reason and immutable audit record. Do not infer that full operational access automatically grants override authority.
13. **Second-person checks:** should critical identifiers or high-risk outputs require a second reviewer even when every employee otherwise has full operational access?
14. **Customer-facing reports:** which operational metrics should employees and company administrators see, and which accuracy/security diagnostics remain platform-admin-only?
15. **Offboarding:** what export package, retention period, integration revocation, deletion schedule and deletion evidence must be provided when a company leaves?

**Discussion workflow:** resolve these decisions one at a time; record the chosen rule, owner, rationale and acceptance tests. If unresolved, keep the relevant behavior safely configurable or disabled. Do not code a guessed business rule into a permanent schema or permission model.

## 15. Confirmed company access, audit and operational reliability decisions (12 December 2026)

This section records the founder's explicit decisions from the 12 December discussion. These are approved product requirements for the roadmap; they are **not evidence that the corresponding code, database policies, dashboards or deployed controls have already been implemented**.

### 15.1 Confirmed company account and operational permissions
1. A company administrator may appoint additional company administrators. Their authority is limited to their own company; they do not receive platform-wide privileges or access to other tenants.
2. All employees may view all shipments and original documents belonging to their own company. Tenant isolation remains mandatory.
3. Employees may approve shipments and generate/download XML and CSV outputs without waiting for company-administrator approval, provided the applicable validation and workflow requirements are satisfied.
4. Any employee may work on and resolve operational validation issues, including correcting missing/invalid information and addressing document conflicts. Do not interpret this as permission to silently bypass validation or force an invalid shipment through output generation. The exact exceptional override policy remains unresolved and must be explicitly decided before implementation.
5. Shipments must not be permanently deleted through ordinary company workflows. Use reversible cancellation/archive states while preserving original documents, shipment history, approvals and audit lineage. Any exceptional retention/privacy deletion process must be separately governed and must not allow ordinary users to erase history or evade legal obligations.
6. Company administrators must be able to inspect their company's audit history and export it as CSV or PDF.

### 15.2 Mandatory audit requirements
Record every material action with actor identity, tenant, action, target record, timestamp, outcome and relevant correlation/request ID. For changes, retain before-and-after values or a secure structured change record, subject to sensitive-data minimization. At minimum, audit:
- Shipment creation, edits, status changes, cancellation and archiving.
- Document receipt, upload, classification, association, replacement/versioning, review and download.
- Field corrections, conflict resolution, validation results and reprocessing.
- Approvals, approval invalidation/reapproval, and any separately authorized exceptional override with reason.
- XML/CSV generation, validation, download and delivery events.
- User creation, administrator appointment, account deactivation/reactivation, password reset and permission changes. Never record plaintext passwords, password hashes, access tokens or secrets in the business audit log.
- Audit searches and exports, including actor, time, selected date range/filters, format and result status.

Audit records must be append-only from the application perspective, protected against ordinary user alteration/deletion, tenant-scoped, access-controlled and retained under a documented retention policy. Company administrators see only their own company's audit records. Platform-level support access must be separately authorized and itself audited. An audit export is a sensitive data export and must follow the same authorization and tenant checks as the audit screen.

### 15.3 Recommended reliability controls added as required roadmap work
The founder asked that the roadmap prioritize at least 99% accuracy and prevent missed shipments or lost documents. The following controls are therefore required design/build/test work. Targets must be demonstrated through measured pilot evidence; they must not be represented as already achieved.

**A. Durable intake and original-file preservation**
- Create a durable intake/event record for each email, WhatsApp event, attachment and manual upload, with a unique identifier, tenant, source, sender/provider reference and receipt time.
- Persist and verify the immutable original file before acknowledging successful receipt. Calculate and retain a SHA-256 checksum; preserve provenance and link derivatives to the original.
- Do not mark an item safely received if storage or integrity verification fails. Keep it visible in a retryable failure state and alert the responsible operators.
- Quarantine incoming files and validate file signatures, allowed types, size/page limits, archive expansion, encryption and malformed structures before parsing. Apply malware scanning and isolated, resource-bounded processing.

**B. No-silent-loss intake and queue processing**
- Use durable inbox/outbox/job records, idempotency keys, deduplication, bounded retries with backoff, dead-letter queues, controlled replay, worker leases/heartbeats and backpressure.
- Acknowledge provider events only after durable recording; treat notifications as signals, not proof that attachments were downloaded and stored.
- Reconcile provider history/delta feeds and subscription/watch health to recover missed or delayed notifications. Renew subscriptions and surface expired/revoked integrations.
- Keep every item visible until it reaches a terminal, explainable state. Worker crashes, provider outages, queue saturation or storage failures must not silently remove work.

**C. Shipment/document reconciliation and association safety**
- Maintain continuous intake reconciliation: every accepted provider event/upload must map to an intake record and, where applicable, a checksum-verified original file or a visible exception explaining why not.
- Maintain shipment reconciliation: every accepted shipment and linked document must have an accounted-for status, expected-document state, review/approval state and output state.
- Support one-to-many and many-to-many document/shipment relationships, including manifests covering multiple shipments and shipments assembled from documents arriving through different channels and at different times.
- Use explainable matching candidates. Ambiguous matches must be held for human confirmation; never silently attach a document based only on arrival time or a weak identifier.
- Measure false merges and false splits separately. Detect duplicate delivery without discarding genuinely new documents or revisions.

**D. Accuracy, evidence and human review**
- Preserve field-level provenance: source document, page, text region/bounding box where available, extraction/OCR engine and version, extraction profile version, timestamp and evidence snippet/reference.
- Store OCR transcription confidence separately from field extraction confidence, deterministic validation, cross-document agreement and human confirmation. Do not present OCR confidence as factual correctness.
- Build a representative, human-labelled Uganda benchmark and a held-out evaluation set. Report precision/recall and exact-match accuracy by document type and critical field; calibrate confidence thresholds against observed correctness.
- Highlight uncertain, unreadable, conflicting, unsupported-language and missing values for human handling. Never guess a critical field. Missing required information holds the shipment and triggers the agreed missing-information workflow.
- Preserve original extracted values, corrections, reviewer identity, evidence and immutable revisions. Use optimistic concurrency/version checks to prevent stale edits overwriting newer work.

**E. Safe approval and output generation**
- Bind validation and approval to a specific immutable shipment revision and versioned tenant configuration. Material changes invalidate prior approval and require revalidation/reapproval.
- Generate XML/CSV only from the approved snapshot. Retain the exact source revision, mapping/schema/profile/generator versions, output checksum and validation results.
- Reopen and independently verify generated output before release. Keep V1 ASYCUDA submission disabled; local schema validation alone is not proof of URA acceptance.
- Preserve output history. If source data changes after an output was generated/downloaded, mark the prior output as superseded/obsolete as appropriate, retain it for traceability and clearly identify the current valid output.

**F. Operational visibility and exception handling**
- Provide company-level queues and dashboard counts for received, processing, awaiting review, blocked, completed, failed/delayed, missing-document and output-pending items.
- Provide a durable exception queue with owner/assignee, reason, age, retry/reprocess action and resolution history. Alert on items exceeding configured processing-time thresholds.
- Provide a platform operations view for integration health, queue depth/age, worker failures, storage/database errors, OCR provider health and reconciliation discrepancies, without exposing one tenant's documents to another.
- Every shipment must have an explicit state; interruption or processing failure must not make it disappear or appear completed.

**G. Backup, recovery and security verification**
- Back up database metadata and original object storage; verify checksums and references during recovery. Database backup alone is insufficient.
- Perform scheduled restore drills that prove recovery of files, metadata, tenant ownership, audit history and object references. Record recovery time and recovery point achieved.
- Test tenant isolation across database, APIs, Storage, signed URLs, exports, background workers, reports and support tools.
- Run failure-injection tests for worker termination, provider/database/storage outage, expired OAuth, duplicate/reordered/missed events, queue saturation and concurrent edits/approvals.

### 15.4 Proposed acceptance gates (targets, not achieved claims)
The following are release-gate targets to validate and refine with the pilot. A failed gate blocks production release or requires an explicitly documented risk acceptance; it must not be hidden by aggregate averages.

| Area | Proposed acceptance target / evidence |
|---|---|
| Accepted intake accounting | 100% of accepted incoming items accounted for in reconciliation; every unresolved item visible as an exception |
| Original-file integrity | 100% checksum verification for stored originals and recovered originals |
| Tenant isolation | Zero unauthorized cross-tenant access in negative security tests |
| Duplicate/replayed events | Idempotent handling; no duplicate shipment creation from repeated delivery |
| Worker/provider/storage failure | Demonstrated recovery without silent loss or disappearance of durable work |
| Shipment/document matching | No silent ambiguous association; measured false-merge and false-split rates on labelled tests |
| Critical-field accuracy | At least 99% exact correctness on a representative held-out benchmark for each agreed critical field/document class before claiming the target |
| XML/CSV generation | 100% pass of applicable configured local validation and output-integrity checks; target-system acceptance separately verified where available |
| Backup/restore | Successful documented restoration of database, original files, checksums, audit history and tenant boundaries |
| Audit completeness | All defined material events attributable to actor and timestamp; before/after values captured for changes, with secrets excluded |

Do not claim “zero missed shipments” or “zero lost documents” based only on unit tests. Demonstrate end-to-end reconciliation over realistic pilot traffic, provider outage/recovery, duplicate/missed notification simulation and storage/restore drills. Report actual measured rates and the observation period.

### 15.5 Decision register status after this discussion
**Confirmed:** additional company administrators are permitted; all employees see all company shipments/documents; employees may approve and generate outputs subject to validation; all employees may resolve operational blockers; no ordinary permanent shipment deletion; comprehensive actor/action/time audit; company administrators can export audit logs as CSV/PDF and exports are themselves audited.

**Still open:** exact exceptional validation-override authority; employee password lifecycle/recovery (see confirmed Decision 9 below); shipment creation and multi-document grouping details; second-person checks for critical fields; usage limits; branches; shared identities; missing-information messaging; exact ASYCUDA profile and customer CSV templates; retention/offboarding policy. Continue discussing one decision at a time and record only the user's explicit answers as confirmed.

### 15.6 Confirmed employee deactivation and reactivation decisions (2026-12-12)
This section supersedes the earlier “Still open” entry in §15.5 for employee account removal/reactivation.

**Decision 7 — employee removal/deactivation (CONFIRMED):** When a company administrator removes an employee, the account is immediately deactivated and active sessions are revoked. The employee can no longer authenticate or access company data. The system preserves the employee's stable historical identity and all prior approvals, corrections, uploads, downloads and other attributable actions. Historical actions must never be reassigned to another user. Record the administrator who performed the deactivation, timestamp and reason. Deactivation is not deletion of historical business or audit records.

**Decision 8 — reactivation (CONFIRMED):** A company administrator may reactivate a previously deactivated employee account. Reactivation restores access according to the employee's applicable company membership and permission configuration, but does not rewrite or erase prior history. Record who reactivated the account, when, the target account and the outcome. Revoke/rotate sessions and credentials as appropriate so reactivation does not revive old compromised sessions. Apply the same tenant boundary and administrator authorization checks as other account-management operations.

**Implementation safeguards:**
- Deactivation and reactivation must be transactional and auditable; prevent partial states where access remains active after removal.
- Enforce authorization server-side, not only by hiding dashboard controls. Check account status on authentication, token/session validation, API requests, storage access and background-job authorization.
- Revoke refresh tokens/sessions and invalidate outstanding access where the platform supports it; use short-lived access tokens and enforce account-status checks for sensitive operations.
- Preserve referential integrity for historical records even if an employee is deactivated. Do not hard-delete the identity row referenced by audit events.
- Prevent removal/deactivation of the last active company administrator unless a safe administrator handover/recovery process has completed.
- Notify relevant company administrators of account deactivation/reactivation where configured, without exposing passwords or secrets.
- Test immediate access denial, session revocation, historical attribution, reactivation, concurrent requests and cross-tenant account-management attempts.

**Updated decision status:** Employee removal behavior and administrator-controlled reactivation are confirmed requirements. The remaining employee password lifecycle/recovery policy is still open and must be discussed separately; do not infer employee self-service password changes from these decisions.


### 15.7 Confirmed employee password recovery policy (Decision 9 — 2026-12-12)
**CONFIRMED:** If an employee forgets their password, only an authorized company administrator may initiate a password reset and provide replacement login credentials through the agreed manual handover process. Employees do not have self-service password changes under the currently agreed account policy. Do not reveal, retrieve, display, log or store existing passwords in plaintext.

**Security and audit requirements:**
- Store passwords only as appropriately salted, computationally expensive password hashes using a current, secure password-hashing algorithm and configuration.
- A reset must set a new password; it must never recover or disclose the old password.
- Show the newly entered password only at the point of account creation/reset, and do not persist it in application logs, audit payloads, analytics, error reports or plaintext database fields.
- Prefer a one-time, short-lived reset credential or administrator-selected initial password with secure handling; require the administrator to communicate credentials manually as agreed. Expire or invalidate reset credentials after use and prevent replay.
- Revoke existing sessions/refresh tokens after a reset, and ensure the new credential takes effect before further authentication.
- Audit who initiated and completed the reset, whose account was reset, when, and the outcome. Never include the password, password hash, reset token or other secret in the audit record.
- Apply tenant-scoped authorization, rate limits, abuse monitoring and protection against account enumeration.
- Keep account creation, deactivation, reactivation and password-reset actions attributable to the acting administrator.

**Decision status:** Employee password recovery by company administrator only is a confirmed product requirement. This records the policy; it does not claim that the workflow or security controls have already been implemented or tested.

## 16. Phase 50 implementation checkpoint — audit visibility and original-file retention (12 December 2026)

**Status: LOCAL SOURCE IMPLEMENTATION AND AUTOMATED SOURCE TESTS COMPLETE; LIVE DATABASE MIGRATION NOT APPLIED.**

### 16.1 Implemented in the Phase 50 increment
1. Added `audit.read` and assigned it only to the tenant-scoped `company_admin` role.
2. Replaced the broad audit-event read policy with a company-administrator-only policy.
3. Removed ordinary authenticated-user DELETE access to the `shipment-documents` Storage bucket. Original shipment documents must remain retained; ordinary workflows use reversible shipment cancellation/archive states rather than permanent deletion.
4. Added migration-source tests to verify the audit policy, storage retention guard and absence of destructive SQL against shipments, documents, document versions or audit history.
5. Restored the original first eight bootstrap migration SQL bodies from the earlier `Logistics-automation-v0.8.1.zip` artifact. Their version/name prefixes match the existing live migration history.
6. Reconstructed the two shipment-storage bootstrap migration bodies from the current development project's bucket configuration and `pg_policies` definitions. They are not treated as clean-install verified until tested on an isolated database.

### 16.2 Read-only live Supabase reconciliation (12 December 2026)
Project inspected: `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`), status `ACTIVE_HEALTHY` at inspection.

- The live migration history ends at `20261209065217_phase_32_notification_privacy_and_expiry`.
- The Phase 49 source includes migrations for phases 35–37, 41–44 and 46–48 that are not present in the live migration history.
- The live public schema does not yet contain `tenant_operational_profiles`, `tenant_onboarding_steps` or the Phase 41+ format-onboarding tables.
- The live storage configuration has `shipment-documents`, `shipment-outputs` and `shipment-schemas`; `format-samples` is absent.
- The live `shipment-documents` bucket currently has a DELETE policy for active tenant members. This conflicts with the confirmed no-permanent-deletion requirement; Phase 50 removes it when safely applied.
- The live `audit_events` table currently allows all active tenant members to read audit rows. This is broader than the confirmed company-administrator-only requirement; Phase 50 restricts it.
- Supabase security checks report leaked-password protection disabled. Enable it before provisioning real employee accounts. Five tables have RLS enabled without ordinary-user policies and are intended to be service-role-only, but their access paths must be reverified. Two foreign-key indexes are reported missing and should be reviewed for query/load impact.
- Numbering gaps 33–34, 38–40 and 45 have no corresponding migration files in the Phase 49 source. Do not invent migrations or infer missing schema from phase numbers; identify whether they were intentionally skipped or exist in another source artifact.

### 16.3 Verification and deployment boundary
- Phase 49 baseline: 320 passed, 0 failed, 1 skipped.
- Phase 50 increment: **325 passed, 0 failed, 1 skipped**; `npm run check` passes.
- The skipped Certificate of Origin benchmark still requires its external benchmark PDF.
- No Phase 50 migration was applied to Supabase and no live data was changed. The migration has source-level tests only; it still requires PostgreSQL execution on a clean isolated database and a reviewed upgrade path.
- `package-lock.json` could not be generated because the npm registry returned `EAI_AGAIN` and the dependency was not cached offline. Do not fabricate a lockfile.
- The Supabase CLI was unavailable in the local build environment. Migration application remains blocked pending a complete migration-history reconciliation and confirmed recovery/backup path.

### 16.4 Next build order
1. Finish Phase 1 migration reconciliation: identify all local/remote differences, validate the restored bootstrap, resolve missing phase-number gaps, review the exact dependency order for phases 35–48, and establish a backup/restore path.
2. Safely stage and verify the Phase 50 audit/storage retention migration only after Phase 1 gates are met.
3. Build company-admin audit search and CSV/PDF export, with export actions themselves audited.
4. Replace invitation-based staff onboarding with direct administrator-created accounts, secure initial passwords, administrator-only resets, deactivation/reactivation, last-active-admin protection and complete audit records. Do not implement this through non-atomic table writes; use a reviewed transactional database lifecycle RPC.
5. Continue real provider, file-safety, OCR benchmark, workflow, XML/CSV and production acceptance gates as already listed in the roadmap.

The Phase 50 source increment is named `logistics-automation-phase50-increment.zip`; its detailed report is `code/reports/phase-50-audit-and-storage-retention-guards.md`.

---

## 17. Superseding implementation update — Phases 35–51 applied to development Supabase (12 December 2026)

**This section supersedes the earlier “not applied / source-only” status statements in §§16.2–16.4.** The earlier statements remain as an accurate record of the initial inspection, but they are no longer the current state.

### 17.1 Live migration rollout completed

The connected `logistics-automation-dev` project was reconciled and the following migrations were applied sequentially and verified in the live migration history:

- `20261212094724` — Phase 35 tenant onboarding configuration.
- `20261212094841` — Phase 36 output-profile change approval.
- `20261212094932` — Phase 37 output-profile preview tests.
- `20261212094947` — Phase 41 format-onboarding foundation and private `format-samples` bucket.
- `20261212095008` — Phase 42 platform tenant lifecycle.
- `20261212095030` — Phase 43 platform company configuration.
- `20261212095102` — Phase 44 suspended-tenant background-work guard.
- `20261212095143` — Phase 47 platform format-sample registration.
- `20261212095152` — Phase 48 structural analysis persistence.
- `20261212095159` — Phase 50 audit visibility and original-file retention guard.
- `20261212095247` — Phase 50 RLS initplan optimization.
- `20261212095738` — Phase 51 direct account lifecycle.

Phase 46's invitation migration was deliberately **not applied**. It was archived outside the active migration folder because the confirmed product workflow is direct account creation, not email invitations. Phase 51 removed the earlier invite/accept RPCs and changed the membership status constraint so `invited` is no longer a valid state. The active migration filenames now match the live versions.

### 17.2 Phase 50 live security changes verified

1. `audit.read` is granted to the tenant-scoped `company_admin` role only; audit-event RLS requires that permission.
2. Ordinary authenticated DELETE access to original `shipment-documents` objects has been removed. Read/upload/update policies remain.
3. The three new audit/output-profile RLS policies now use scalar-subquery `auth.uid()` calls; the associated performance warnings were cleared.
4. `format-samples` exists as a private bucket with a 50 MiB per-object limit. Format sample tables remain service-role-only.
5. Suspended tenants are excluded from new background job claims; queued work is retained.

### 17.3 Phase 51 direct account lifecycle implemented

The application and database now implement the confirmed workflow:

- Platform administrator directly creates the company and first active company administrator using email and administrator-chosen initial password.
- Company administrator uses **Add User** to directly create an active employee account. No invitation email is sent.
- Employees receive `operations_manager` by default, which includes the agreed operational permissions but not user-management or company-configuration permissions.
- Company administrator may optionally appoint another company administrator.
- Existing Auth email addresses are rejected rather than silently linked to another tenant. Shared identities remain disabled until a separate tenant-switching design is explicitly approved.
- Deactivation revokes membership, deletes Auth session rows, applies a long-duration Auth ban and records actor/reason/outcome. The last active company administrator cannot be deactivated.
- Reactivation removes the Auth ban and restores membership only after the Auth operation succeeds; old sessions are not restored.
- Password reset is company-administrator-controlled. The account is temporarily banned before replacing its password and unbanned only after the password update succeeds; if any step fails, it remains blocked for safe recovery. New passwords are sent only to the Supabase Auth Admin API; plaintext passwords, password hashes and reset tokens are not stored in application tables or audit events.
- Self-service password changes, invite acceptance and invitation routes were removed.

The Phase 51 action ledger and audit events record account lifecycle starts and outcomes. A process crash between the Auth Admin API call and the final database RPC can leave an action in `started`; a dedicated stale-action reconciliation/operations view is still required.

### 17.4 Verification results and limits

- Phase 51 checkpoint: **331 passed, 0 failed, 1 skipped**; `npm run check` passes. Subsequent failure-path tests were added for Auth ban/unban/password-reset errors and safe cleanup after account-creation failures.
- The skipped Certificate of Origin benchmark still needs its external reference PDF.
- The database confirms the new account RPCs are service-role-only; `authenticated` cannot execute them. The account-action ledger and format sample tables have no authenticated read access.
- The `operations_manager` role has shipment/document read and download, correction, conflict resolution, shipment approval, reconciliation, validation run, and output generation/download permissions. It does not have `users.manage` or company configuration permissions.
- No live Auth users or tenant records were created as test data. Direct account creation, deactivation, reactivation and password reset still need controlled Auth integration testing with an authorized test account.
- The only remaining Supabase warning in the checked warning query is **Leaked Password Protection Disabled**. Enable it in Supabase Dashboard → Authentication → Security and Protection before pilot use.
- This is not production readiness evidence. Browser E2E, two-tenant database/API/Storage isolation, real provider tests, malware scanning, OCR accuracy benchmark, concurrency/failure injection, load tests, backup/restore drills and a complete clean-install bootstrap remain outstanding.

### 17.5 Updated next build order

1. **Phase 52 — Company audit workspace:** searchable company-admin audit history with actor, action, target, timestamp, before/after details where applicable, date filters, and CSV/PDF export. Audit searches and exports must themselves be audited.
2. **Phase 53 — Account-action recovery and operations visibility:** detect stale `started` account actions, provide safe reconciliation paths, and show failed Auth ban/unban/reset outcomes without guessing whether the external operation succeeded.
3. **Phase 54 — Two-tenant isolation verification:** database, API, Storage, signed URL, worker, report, audit and export negative tests.
4. Continue provider live journeys, malware scanning/quarantine, real OCR benchmarks, shipment grouping/reconciliation measurement, XML/CSV acceptance, load/failure testing, backup/restore and clean-install bootstrap.

Do not claim 99% accuracy, zero lost documents, or production readiness until the corresponding measured acceptance gates have passed.


## 18. Phase 52 implementation update — company audit workspace (12 December 2026)

**Status:** implemented in the codebase and applied to the development Supabase project. This supersedes the Phase 52 “next build order” entry in §17.5.

### 18.1 Database changes applied

- `20261212100842_phase_52_company_audit_search_and_export` adds tenant/time and tenant/actor/time indexes plus the service-role-only `review_record_audit_access` RPC.
- `20261212101036_phase_52_audit_access_validation_hardening` explicitly rejects NULL action/export format values and enforces the allowlists.
- Live verification confirms the RPC exists, `authenticated` cannot execute it, `service_role` can execute it, and both indexes exist.

### 18.2 Company administrator workspace

- Tenant-scoped audit history search by date range, actor user ID, action substring, and object type, with bounded pagination.
- Displays actor email when Auth resolves the identity; otherwise retains the stable actor ID.
- Shows actor type, target, reason, request/correlation IDs, before/after hashes and sanitized metadata.
- CSV and PDF export, capped at 5,000 records per request. CSV includes UTF-8 and spreadsheet formula-injection neutralization. PDF was checked with `pdfinfo` and renders multipage histories; non-Helvetica Unicode glyphs are normalized/replaced.
- Each search and export creates `audit.searched` / `audit.exported` records in the same tenant audit stream.
- The API checks `audit.read` before creating a service-role client, and the service logic repeats the check.

### 18.3 Verification

- Phase 52 targeted tests cover permission enforcement, filtering, date boundaries, actor lookup, metadata secret redaction, CSV quoting/formula safety, PDF generation, export limits, and access logging.
- The full automated suite now reports **357 passed, 0 failed, 1 skipped** at the final Phase 52 checkpoint; `npm run check` passes. The skipped test still requires the external Certificate of Origin benchmark PDF.
- Live Supabase checks confirm both migration versions, both indexes, and the service-role-only RPC. No real audit rows were generated in the empty development tenant dataset; the API integration tests use mocks.
- Supabase Auth still reports Leaked Password Protection Disabled. Enable this before pilot use.

### 18.4 Next build phase

**Phase 53 — Account-action recovery and operations visibility:** build a reconciler for stale `started` account actions, a safe operations view for Auth ban/unban/reset outcomes, idempotent recovery checks against actual Auth account state, and alerting for unresolved failures. The reconciler must never infer that an external Auth action succeeded merely because a database action row exists.

Continue afterward with Phase 54 two-tenant isolation verification across database, API, Storage, signed URLs, workers, reports, audit and exports.

## Phase 56 — Reconciliation processing-run freshness (12 December 2026)

**Status: implemented in source; focused and full automated checks pass. No live migration or deployment.**

The reconciliation service previously filtered runs with the nonexistent lifecycle status `completed`. The actual lifecycle records `succeeded` and `needs_review`. It also risked falling back to an older successful run when a newer attempt was failed or otherwise incomplete.

Phase 56 now selects the newest attempt for each eligible document first, regardless of outcome, and only then accepts `succeeded` or `needs_review`. It does not reuse older extraction results after a newer unsuccessful/in-progress attempt. Diagnostics expose `documentsWithoutEligibleLatestRun`.

Verification: 15 targeted reconciliation tests passed; `npm run check` passed; full suite **380 passed, 0 failed, 1 skipped**. The skipped Certificate of Origin benchmark still requires its external reference PDF. No live Supabase migration or Render worker deployment was performed.

**Still outstanding:** immutable source-version/run snapshots on reconciliation proposals and atomic freshness revalidation at acceptance; complete two-tenant isolation matrix; real provider/OCR evidence; browser E2E; security/load/failure testing; restore drills; pilot security configuration and release acceptance.


## 23. Phase 57 implementation update — immutable reconciliation source snapshots (12 December 2026)

**Status: source implementation complete; live migration and database-level verification pending.**

Phase 57 adds version-1 source snapshots to reconciliation proposals and blocks later mutation of the stored snapshot. Each snapshot captures the exact document version, document-version row, latest processing-run identity/status, extracted-field values and review/confidence/validation metadata, and supporting evidence. The snapshot is included in proposal identity so changed inputs cannot silently reuse an earlier proposal.

The new migration `20261212130000_phase_57_reconciliation_source_snapshots.sql` adds the snapshot column, updates proposal creation to require a well-formed snapshot, and updates atomic acceptance to compare the proposal against current document versions, latest runs, extraction fields and evidence before creating a shipment. It uses per-document transaction locks shared with document-version updates and new processing-run inserts. Missing, malformed, or changed source data fails closed with `RECONCILIATION_SOURCE_SNAPSHOT_STALE`. Old pending proposals without a version-1 snapshot must be regenerated; already accepted proposals are not modified.

Source verification: targeted reconciliation/Phase 57 tests **11 passed, 0 failed**; full suite **387 total, 386 passed, 0 failed, 1 skipped**; `npm run check` passed. The skipped Certificate of Origin benchmark still requires its external reference PDF.

**Not yet verified:** migration has not been applied to Supabase; PostgreSQL execution, live ACLs, concurrent document/run writes, and stale-snapshot rejection against real database records still require a controlled integration test. No Render deployment or paid worker activation occurred.

## 24. Phase 58 implementation update — reconciliation proposal lifecycle (12 December 2026)

**Status: source implementation complete; live migration and database-level concurrency verification pending.**

Phase 58 adds an append-only tenant-scoped lifecycle event ledger, backfills existing proposal history, and introduces reason-required rejection and reopening operations. Only pending proposals may be rejected; only rejected proposals may be reopened; accepted proposals cannot be reopened. Each transition is serialized by locking the proposal row, increments a lifecycle version, records the actor and reason, and writes an audit event. The proposal list now includes lifecycle history. HTTP endpoints validate JSON content type, request size and reason length. Acceptance remains idempotent, rechecks the Phase 57 source snapshot and takes stable-order document locks before the duplicate-link check.

Verification: 15 targeted Phase 57/58 and reconciliation API tests passed; full suite **391 total, 390 passed, 0 failed, 1 skipped**; `npm run check` passed. The skipped Certificate of Origin benchmark still requires its external reference PDF.

**Deployment status:** the connected development project records Phase 58 as applied remotely under version `20261212190251` (the local source filename uses `20261212131600`). PostgreSQL execution details, live RLS/ACLs, transaction rollback and concurrent reject/reopen/accept tests remain open; do not reapply the local migration blindly. No Render deployment or paid worker activation occurred.

### 23.1 Remaining build phases

- [x] **Phase 58 — source implemented; migration recorded remotely; live DB/concurrency gate open:** proposal lifecycle, reasoned rejection/reopening, immutable lifecycle history, conflict-safe and idempotent acceptance operations. See `reports/phase-58-reconciliation-lifecycle.md`.
- [x] **Phase 59 — source implemented; pending remote foundation migration:** multi-entry manifest and Master B/L parent documents can support multiple separate shipment groups; distinct House B/Ls are not merged merely because they share an MBL; accepted proposals preserve parent-document relationships; approval materializes MBL/HBL records with source-document provenance and audit events.
- [x] **Phase 60 — source implemented; live gate open:** immutable field-level provenance is persisted after extracted fields/evidence, with source page/text/bounds, document version, processing run, extraction engine/profile version, evidence IDs and digest.
- [x] **Phase 61 — source implemented; benchmark gate open:** field routing scores remain explicitly non-probabilistic; calibration and held-out evaluation datasets are separated; per-confidence-bin calibration is applied only when the matching calibration bin has at least 30 labelled examples; raw OCR and field confidence remain distinct.
- [x] **Phase 62 — source integrated; provider/benchmark gate open:** existing classification, digital extraction, OCR provider and human-review pipeline retained; Master/House/parent MBL fields are extracted separately and type detection avoids mistaking a parent MBL number label for a Master B/L document title.
- [x] **Phase 63 — source implemented; private scanner configuration gate open:** ClamAV INSTREAM adapter, private-host validation, timeout/size limits, fail-closed processing, immutable scan evidence, exact source-hash verification, clean-file release and tenant-scoped quarantine exceptions.
- [x] **Phase 64 — source implemented; live gate open:** intake receipts are idempotent per tenant/provider/event/attachment and tied to the materialized immutable document version and SHA-256; quarantine remains a distinct receipt state.
- [x] **Phase 65 — source implemented; deployment gate open:** intake and document-processing job attempt history, capped exponential retry backoff, dead-lettering for permanent scanner misconfiguration, and existing lease/heartbeat recovery. Do not activate the paid worker yet.
- [x] **Phase 66 — source integrated:** searchable/status-filtered/paginated review queue retained; a separate tenant-scoped operational exception queue is available.
- [x] **Phase 67 — source integrated:** original source document and extracted fields remain side by side, with evidence tied to the source page/text.
- [x] **Phase 68 — source implemented; live gate open:** revision-bound approval, reason-required rejection and return-for-correction, immutable decision history and audit records; no decision can rewrite an approved revision.
- [x] **Phase 69 — source integrated:** existing versioned tenant validation profiles retained; strict identifier validation added for B/L, MBL, HBL and related identifiers.
- [x] **Phase 70 — source implemented; live gate open:** tenant-scoped exception create/list/transition APIs and review UI; reason-required transitions, assignment, row locking, audit history and no permanent-delete route.
- [x] **Phase 71 — source implemented; live gate open:** opt-in tenant reminder policy, bounded scheduler, route-aware reminders only after original provider acceptance, no recursive reminder scheduling, and per-attempt notification delivery records.

The `[x]` marks above mean the source-code work for each phase is implemented in the current codebase. They do **not** mean the live Supabase migration, private scanner endpoint, real-provider delivery, or production end-to-end release gates have passed.

Completion rule remains unchanged: a phase is not complete until implementation exists, relevant regression checks pass, required external evidence/configuration is available, and live/deployment checks are separately verified.


## 25. Phases 59–71 implementation update — 12 December 2026

**Source status: Phases 59–71 implemented in the current source tree. Release status: not yet production verified.**

The current implementation adds the phase migration `supabase/migrations/20261212140000_phases_59_to_71_foundations.sql`, service/API/UI integrations, scanner adapter, worker wiring, and regression coverage. See `docs/PHASES_59_TO_71_BUILD_NOTES.md` for phase-by-phase behavior and release gates.

**Verification:** `npm run check` passed. Full automated suite: **435 tests total, 434 passed, 0 failed, 1 skipped**. The skipped test still requires its external Certificate of Origin reference PDF. The source test suite includes MBL/HBL multi-parent grouping, field provenance and calibration, scanner protocol and quarantine, durable intake, exception workflows, review decisions, and reminder scheduling.

**Important live gates:**
1. The new Phase 59–71 migration has not been applied to Supabase. Review it against the live migration history, verify all referenced constraints/functions, take a backup, and apply only in a controlled maintenance window.
2. The worker is fail-closed by default. A private ClamAV endpoint must be provisioned and `CLAMAV_HOST` configured before intake/document processing can proceed in production. The public internet must not be used as the scanner endpoint.
3. The current confidence calibration has not been fitted to the user's labelled logistics dataset. The application requires separate calibration and held-out datasets; bins need at least 30 examples before they can calibrate a field. No 99% accuracy claim is made.
4. The worker has not been deployed or activated. Do not incur Render worker cost until the complete build and controlled integrated tests are approved.
5. No live Supabase ACL, concurrent worker, provider delivery, malware scan, tenant isolation, MBL/HBL approval, or end-to-end output test has been represented as passed.

The next work after source completion is controlled migration review and integration testing; only after those gates pass may the roadmap move to deployment/release approval.

---

## Phase 72–77 update — platform-admin-managed company XML and CSV output onboarding (12 December 2026)

**Ownership decision:** all output-format onboarding is performed by the platform administrator. The company supplies its ASYCUDA XML sample, CSV template with a header row and complete XSD/schema bundle; platform admin uploads all samples, performs safe analysis, reviews mapping, tests both formats and publishes both before sample collection is locked. Company users do not configure output profiles.

### Phase 72 — secure sample intake and structural analysis
- Reuse platform-admin sample collections and private storage. Verify stored bytes by SHA-256 and require a successful private ClamAV scan before structural analysis. Missing scanner/error/infected files fail closed.
- CSV analysis identifies ordered headers, delimiter, line ending, UTF-8/BOM, duplicate headers, inconsistent rows and observed data types. Format hints remain unapproved.
- XML analysis identifies root, namespaces, attributes, element paths, element sequence and child order. Structural analysis does not claim semantic correctness.

### Phase 73 — mapping review
- Exact-label mapping proposals remain suggestions. Conflicts and unknown labels require manual resolution.
- CSV mappings must preserve the sample header names and order exactly; duplicates/inconsistent sample rows block profile creation. Every CSV column and XML node must have an explicit required/optional decision; the platform will not silently default a field to optional. The platform admin explicitly confirms that the first row is the header, and the selected delimiter, line-ending and encoding must match the analyzed sample. Default profile keys are `default`, so existing generation routes resolve onboarding profiles without a special client parameter.
- XML mappings must preserve the sample root, child order and namespace URIs. Declarative mappings only; no executable expressions or arbitrary external lookups.

### Phase 74 — ASYCUDA XML profiles
- Complete bounded local XSD bundles are uploaded and validated offline with network disabled. Tenant-scoped content-addressed objects and a hash manifest are pinned to the profile.
- Deterministic XML mappings support namespaces, ordered/repeating nodes, attributes, conditions, required fields, defaults/constants, exact code-list maps and allow-listed transforms. Any unresolved required value or invalid schema blocks output.

### Phase 75 — customer CSV profiles
- Each company has its own versioned CSV columns and formatting options: delimiter, line ending, UTF-8/BOM, header inclusion, quoting, date format and decimal separator.
- Required missing fields block generation; spreadsheet formula neutralization remains enabled.

### Phase 76 — preview and validation
- Draft previews run against an actual current shipment revision in the same tenant. XML must pass the pinned XSD bundle; CSV uses the exact sample header layout and configured options.
- Preview runs are audited and revision-bound. Stale revisions and failed previews cannot authorize publication.

### Phase 77 — publish and pin versions
- Platform-admin-only RPCs create drafts, record previews and atomically publish immutable versions after a successful current-revision preview.
- CSV and XML profiles can be published separately within the same onboarding session; the session becomes published only after both active profiles exist.
- Production generation resolves only active published profiles and retains output/profile/schema provenance. V1 still does not submit to ASYCUDA.

**Uncompleted release gates:** the Phase 72–77 migration is source-only and not applied to Supabase; private ClamAV must be configured; real company XML/CSV/XSD samples and representative processed shipment data are still required; no real URA acceptance or 99% accuracy claim is made.

---

## Phase 78–89 update — Prospect Demo Centre source build (12 December 2026)

**Source status:** Phases 78–89 implemented in the current working source tree. **Release status:** not production verified. See `docs/PHASES_78_TO_89_BUILD_NOTES.md` and `docs/PHASES_78_TO_99_BUILD_PLAN.md`.

Implemented:
- Prospect CRM in the platform admin dashboard, with platform-admin-only API, searchable/paginated prospect list, pipeline status, follow-ups, notes and actor-attributed event history.
- Explicit consent records with grantor/authority, exact accepted wording snapshot/version, purpose, scopes, method, evidence reference, expiry and withdrawal. Withdrawal pauses associated active demo workspaces.
- Separate demo workspaces with no production tenant identity and bounded expiry; activation verifies private storage and consent.
- Private demo document storage metadata, content hashes, server-generated quarantine keys, bounded uploads, file inspection and fail-closed private malware scanning.
- Consent-gated document listing and 60-second signed previews with access audit events.
- Durable demo processing jobs/runs, idempotency, bounded leases/retries, and a demo processor that reuses the existing classifier/OCR/extractors while persisting only demo-scoped extraction results.
- Side-by-side demo document/extraction review and append-only, reasoned, revision-bound human field decisions.

**Verification:** `npm run check` passed. Full automated suite: **516 passed, 0 failed, 1 skipped**. The skipped test still requires the external Certificate of Origin benchmark PDF.

**Important boundaries:** migrations are local only and have not been applied to Supabase; no live PostgreSQL migration validation has been represented as passed. The private ClamAV endpoint is not configured. Demo processing worker source is wired into the existing worker but disabled by default (`ENABLE_DEMO_PROCESSING=false`); it is not deployed. No paid Render worker has been deployed. No real prospect benchmark or 99% accuracy claim exists. No live ASYCUDA submission is possible.

**Next:** Phase 90–99 remain: output-preview side-effect guard, demo results, quotas/cost controls, consent expiry/retention, fresh production-tenant conversion, demo/tenant isolation testing, crash recovery, end-to-end acceptance, security/operations and final release gate.


---

## Phase 90–99 update — Prospect Demo Centre release controls (12 December 2026)

**Source status:** Phases 90–99 controls implemented in source. Full automated suite: 529 tests, 528 passed, 0 failed, 1 skipped. **Release status:** not production verified; all live acceptance and integration gates remain open. See `docs/PHASES_90_TO_99_BUILD_NOTES.md` and `PHASES_90_TO_99_BUILD_REPORT.md`.

Implemented: watermarked, hash-bound CSV/XML preview with prospect-specific profiles; local XSD hash and offline validation; human decision required for every extracted field; observed demo reports with no unsupported accuracy claim; atomic upload/page/job/preview quotas and hourly rate limit; reasoned lifecycle, legal hold and retention review scheduling without deletion; explicit conversion to a fresh production tenant with no demo data copy; release evidence ledger and gate; expired lease reclamation and interrupted upload hash/rescan recovery. Every demo document/job/run/preview is pinned to the consent record active at creation; a later consent cannot revive old work.

**Hard boundaries:** no live ASYCUDA submission, production writes, live notifications, demo-to-production document transfer, worker activation or paid Render worker. `ENABLE_DEMO_PROCESSING=false`. XML output requires the prospect's actual approved mapping and XSD; CSV requires the prospect's approved template. No generic Uganda ASYCUDA contract is invented.

**Still blocked:** Supabase migration review/application and live SQL validation; private ClamAV configuration; real prospect consented documents and labelled ground truth; actual CSV/XML/XSD samples; DB/API/Storage/signed-URL/cross-demo isolation tests; worker crash/load drills; E2E acceptance; security/privacy review; backup/restore and cost drills. No 99% accuracy/reliability claim is made.


---

## Phase 103 — Dedicated Platform Owner Admin Application (14 December 2026)

**Source status:** first standalone admin application foundation implemented in the Phase 102 codebase. **Deployment status:** not yet deployed or live-browser verified.

Implemented in this phase:
- Added a separate `/admin` application entry point, with dedicated `admin.html`, `admin.css` and `admin.js` assets. The customer `/review` workflow remains separate and unchanged.
- Added a responsive desktop/mobile application shell with persistent sidebar navigation and independent pages for Overview, Companies, Prospect CRM, Demo Centre, Processing Console, Integrations, Output Profiles, Reports & Usage, Admin Access, Audit & Security, and Platform Settings.
- Added Supabase password sign-in, refresh-token handling, sign-out, no local/session storage of auth tokens, and a server-side `/api/v1/platform/me` allowlist check before the admin application is revealed.
- Connected company listing, tenant creation with first administrator, and reasoned suspend/reactivate actions to existing platform APIs. Passwords are submitted directly to the existing Auth-backed endpoint and are not persisted in browser storage.
- Connected prospect creation, remote search/status filters, and cursor pagination to the existing platform prospect API.
- Added operational readiness notices that explicitly identify worker, malware scanner, global audit and platform settings APIs that are not yet available. No inactive feature is represented as working.
- Added a dedicated reason dialog for tenant suspension/reactivation; added responsive layouts, keyboard focus, skip navigation and reduced-motion support.
- Added regression tests for admin routing, authentication/allowlist gating, navigation modules, platform API usage and honest capability states.

**Verification:** `npm run check` passed; all five new `test/platform-admin-app.test.mjs` tests passed; admin HTML has no duplicate IDs; JS syntax check passed. Full `npm test` on this archive reported 503 passed, 15 failed, 1 skipped. The 15 failures are in legacy migration/runbook tests that reference SQL migration files absent from this Phase 102 archive (the migrations were deployed remotely in the development project and source SQL files are kept in the separate rebuilt-SQL Library folder); these failures are not attributed to the new admin UI. A live HTTP smoke test could not start in the extracted environment because `@supabase/supabase-js` is not installed in its `node_modules`; deployment verification remains outstanding.

**Not complete:** this is the application foundation, not the finished admin product. Prospect consent recording, demo provisioning/upload/review controls, visual company configuration and onboarding wizard, provider integration management, output-profile editor, global audit viewer, multi-admin roles/permissions, platform-wide settings persistence, usage analytics, worker queue diagnostics, and end-to-end browser testing remain to be built or connected. Settings that would affect secrets, security, retention, worker activation or production flags remain read-only until audited backend APIs and validation/rollback controls exist.

**Next build sequence:**
- **Phase 104 — Company control centre:** full company detail workspace, guided onboarding steps/evidence, operational profile editor, company admins/members and company lifecycle.
- **Phase 105 — Sales & Demo Centre:** full prospect detail/history/consent forms, demo workspace creation, upload, scanning status, document preview/review, processing gates, measured results and lifecycle controls.
- **Phase 106 — Integrations & output profiles:** tenant-scoped integration status and safe connection workflows; format sample collections; XML/CSV mapping editor; XSD bundle validation and publish lifecycle.
- **Phase 107 — Platform settings:** typed settings registry, safe editable non-secret settings, secret-presence/status views, feature flags with approval/audit, retention/legal-hold policy and provider configuration.
- **Phase 108 — Admin access & global audit:** platform admin registry/roles, least-privilege permissions, MFA/session controls where supported, platform-wide audit search/export and support-access governance.
- **Phase 109 — Operations & analytics:** queue/worker/scanner diagnostics, retry and dead-letter views, usage/cost metrics with authoritative data sources, service health and alerting.
- **Phase 110 — Acceptance & release:** browser E2E for all admin journeys, authorization/adversarial tests, mobile/responsive checks, tenant-isolation checks, deployment and rollback verification.

**Security boundary:** the new admin frontend is a navigation/presentation layer; every privileged API action must continue to enforce server-side platform authorization. Never place service-role keys, provider secrets, or authorization allowlists in browser code.
