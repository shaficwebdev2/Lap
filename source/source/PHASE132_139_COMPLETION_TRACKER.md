# Phases 132–139 — completion tracker

Baseline: Phase 135 security-audit archive, built on the Phase 123–130 codebase.

| Phase | Scope | Status | Evidence / remaining gate |
|---|---|---|---|
| 132 | Public PWA access and admin visibility | Source implementation complete; local tests passed | Public PWA now exposes only company workspace. `/admin` remains unadvertised and relies on server-side authorization. Live access-control test remains. |
| 133 | Company platform feature audit and repairs | Source audit complete; live acceptance not certified | Manual upload, 11 company views, exceptions, extraction calibration and notification route dispatch audited; regression tests added. See `PHASE133_COMPANY_WORKSPACE_AUDIT_2026-12-15.md`. Authenticated browser journey remains outstanding. |
| 134 | Platform administration audit and repairs | Source audit and repair complete; live acceptance not certified | Audited all 11 platform areas and control-plane APIs; corrected malformed/oversized JSON response classification; added four security/input regression tests. See `PHASE134_PLATFORM_ADMIN_AUDIT_2026-12-15.md`. Authenticated browser acceptance remains outstanding. |
| 135 | Authentication, authorization and tenant isolation | Source audit complete; live isolation not certified | Enumerated all 83 public tables created by migrations; all 83 enable RLS directly or through explicit migration loops. Added dynamic schema-inventory regression tests. See `PHASE135_AUTHORIZATION_AND_TENANT_ISOLATION_AUDIT_2026-12-15.md`. Live adversarial two-tenant API, Storage, export and worker isolation test remains outstanding. |
| 136 | End-to-end operational workflows | Source audit and safety repair complete; live E2E not certified | Traced intake → scanner/quarantine → extraction → human review → approval → CSV/XML → download. Fixed silent truncation of validation issues/conflicts so oversized blocker sets fail closed. Added 11 regression tests. See `PHASE136_OPERATIONAL_WORKFLOW_AUDIT_2026-12-15.md`. Live authenticated tenant and real-document execution remain outstanding. |
| 137 | Worker, scanner and integrations | Source audit and fail-closed regression test complete; live integration not certified | Audited queue leases, ClamAV, OCR, Gmail, Graph and Meta paths. Added a worker test proving missing scanner configuration dead-letters intake before download/materialization. Worker deployment, private ClamAV, OCR processor and provider credentials/consent remain external gates. See `PHASE137_WORKER_SCANNER_AND_PROVIDER_AUDIT_2026-12-15.md`. |
| 138 | Reliability, security and recovery | Source audit/tests and recovery runbook complete; live restore not verified | Added six retry/lease/queue recovery tests and a database-plus-Storage restore runbook. No backup export, isolated restore project, load test or recovery drill was available; RPO/RTO remain unclaimed. See `PHASE138_RELIABILITY_AND_RECOVERY_AUDIT_2026-12-15.md` and `docs/PHASE138_BACKUP_RESTORE_AND_RECOVERY_RUNBOOK.md`. |
| 139 | Final release verification | Supabase migration/schema state reconciled; overall release blocked | Remote/local migration versions match exactly (97 each, latest Phase 111); all five Storage buckets are private and empty; 30 RLS/no-policy tables have no direct anon/authenticated table privileges; Auth leaked-password protection is disabled. GitHub connector cannot access the named private repository (404). Render has two workspaces and requires owner selection before service inspection. See `PHASE139_FINAL_RELEASE_RECONCILIATION_2026-12-15.md`. |

## Release-critical external inputs
- Private ClamAV-compatible scanner endpoint and deployed background worker.
- Real Meta WhatsApp, Gmail and Microsoft Graph provider setup and authorized test accounts.
- Uganda-accepted ASYCUDA XML examples, schema bundle and code lists; V1 remains download-only.
- Pilot client's real CSV template and labelled ground-truth documents.
- Authorized staging company accounts for two-tenant adversarial testing.
- Database and object-storage backup/restore access and an approved restore window.

A local source build cannot honestly mark these external gates complete. Do not fabricate provider credentials, accepted customs schemas, benchmark results or live deployment status.

## Follow-on UI/UX delivery after Phase 139

| Phase | Scope | Status | Evidence / remaining gate |
|---|---|---|---|
| 140 | Responsive and accessibility refinement across public entry, company workspace and private platform-owner workspace | Source refinement complete; source-tested | Mobile platform navigation now exposes and synchronizes ARIA state, supports Escape/outside click/focus return, and announces active page. Public entry gains reduced-motion/focus/narrow-phone rules; mobile interaction targets are enlarged. See `PHASE140_RESPONSIVE_AND_ACCESSIBILITY_REFINEMENT_2026-12-15.md`. Real-browser visual and authenticated acceptance remain open. |
| 141 | Interaction quality and UX polish | In progress | Guided action dialogs already exist in both workspaces; continue auditing every action, validation, loading/empty/error state, stale form and keyboard path. |
| 142 | End-to-end acceptance and handoff | Not started | Requires authorized test identities, representative labelled documents, accepted XML/XSD and CSV examples, scanner/worker/provider configuration, browser automation and live staging access. |
