# Logistics Automation — Phases 78–99 build plan

**Baseline:** Phase 72–77 source archive in the Library, integrity checked before work began.  
**Ownership:** Prospect Demo Centre is operated by the platform administrator inside the existing platform admin dashboard.  
**Release boundary:** no paid Render worker, no production deployment, no live ASYCUDA submission, and no 99% accuracy/reliability claim until the final integrated acceptance gates pass.

## Build sequence and exit gates

| Phase | Scope | Exit gate |
|---|---|---|
| 78 | Prospect CRM data model, immutable IDs, pipeline statuses, notes and actor-attributed event history | Transactional writes, RLS/service-role boundary and migration contract tests |
| 79 | Platform-admin-only prospect API, search/filter and keyset pagination | Allowlist enforced server-side; forged/invalid cursor and unauthorized access denied |
| 80 | Prospect Centre in Platform Owner Admin Dashboard | Create/search/update prospects, record notes and view activity without creating tenants |
| 81 | Explicit, versioned prospect consent, authority assertion, purpose, exact accepted wording, scopes, expiry and withdrawal | Required scopes validated; withdrawal pauses active demo workspaces; no processing without active consent |
| 82 | Separate demo workspace provisioning and lifecycle | Demo has its own UUID/storage prefix and no production tenant identity; provisioning checks consent and bounded expiry |
| 83 | Private demo storage bucket, document metadata, content hashes and append-only events | Bucket private; no browser-role object policies; no ordinary delete path |
| 84 | Bounded upload API, signature/extension checks, checksum verification and private malware scan | Uploads remain quarantined unless a configured private scanner returns clean; scanner outage fails closed |
| 85 | Safe document listing, authorized signed preview/download and metadata-only activity | Server verifies platform role, demo scope, active consent and clean scan before issuing short-lived URLs |
| 86 | Demo-scoped durable processing-job records and idempotent orchestration | Jobs carry demo UUID, consent version and config snapshot; no tenant fallback or cross-scope lookup |
| 87 | Adapter to the real classifier/OCR/extraction pipeline | Reuses real components; all repository/storage/job calls enforce demo scope; processing only after clean scan and consent |
| 88 | Demo review workspace with original document and extracted fields side by side | Evidence, uncertainty and conflicts visible; demo review cannot mutate production shipment rows |
| 89 | Human corrections and review decisions for demo outputs | Revision-bound, reasoned, audited corrections; no silent acceptance of uncertain fields |
| 90 | Watermarked XML/CSV preview using prospect-specific profiles | Source implemented; preview-only, human-decision-gated, hash-bound and XSD-validated for XML. Live acceptance remains open |
| 91 | Demo result summaries and presentation report | Source implemented; metrics derived from actual records; correctness/accuracy remain null without verified labels |
| 92 | File, page, job, storage, preview and runtime quotas | Source implemented with atomic DB quota triggers, bounded policy and admin controls; live DB behavior unverified |
| 93 | Platform staff access controls, consent expiry, pause/close, legal hold and retention schedule | Source implemented with reasoned lifecycle actions and legal-hold protection; retention schedule does not delete originals |
| 94 | Explicit prospect-to-customer conversion handoff | Source implemented; creates fresh production tenant and copies no demo data. Separate transfer workflow is not implemented and is rejected |
| 95 | Demo-to-demo and demo-to-production isolation test matrix | Evidence ledger and gate implemented; live negative tests across DB/API/Storage/signed URLs/jobs/cache/search/reports/exports remain open |
| 96 | Upload/job crash recovery, idempotent retry, lease expiry and reconciliation | Source implemented for expired job leases and pending upload rescan/hash recovery; live crash drills remain open |
| 97 | Full prospect demo end-to-end acceptance | Acceptance evidence interface implemented; real consented/labelled documents and full E2E run still required |
| 98 | Security, privacy, operations, backup/restore and cost readiness | Evidence gates implemented; live security/privacy review, restore drill and measured cost validation remain open |
| 99 | Final Demo Centre release gate | Gate implemented and remains blocked until all evidence passes; worker activation and live customs submission always remain false |

## Dependency rules

- Phases 78–80 are independent CRM foundations and may be built first.
- Phases 81–84 establish consent, isolated workspace and safe storage. A demo workspace may exist in `provisioning`, but document processing is not enabled merely because it exists.
- Phase 85 must not issue a signed URL for an infected, unscanned, expired, withdrawn-consent or out-of-scope document.
- Phases 86–90 must reuse the real pipeline but maintain demo scope end-to-end. Never create a fake extraction path to make a demo appear successful.
- Phases 91–94 are presentation, controls, lifecycle and conversion capabilities; conversion always creates a new production tenant.
- Phases 95–99 are verification and release gates. A source-level test is not proof of live RLS, provider, scanner, storage, worker or production behaviour.

## External dependencies that code cannot invent

- Approved consent wording and privacy/retention terms reviewed for Uganda's applicable requirements.
- Actual prospect permission and proof/reference of how it was granted.
- Private ClamAV endpoint and `CLAMAV_HOST` configuration.
- Representative prospect documents and verified expected field values.
- Real company XML, XSD/schema/code lists and CSV templates before valid output previews can be claimed.
- Supabase migration review/application and isolated live RLS/Storage tests.
- Worker/provider credentials and cost approval before any worker activation.

## Current status

- Phases 78–89: source implemented; automated tests pass. Live migrations not applied. Demo worker is wired in source but explicitly disabled by default; live integration gates remain open.
- Phases 90–99: source controls implemented; full automated suite passes (529 total; 528 passed; 0 failed; 1 skipped). The new migration is local only and has not been applied or executed against PostgreSQL. Live scanner, Supabase RLS/Storage, labelled-data, end-to-end, recovery, isolation, backup/restore and cost gates remain open. No worker activation or production release is authorized.
