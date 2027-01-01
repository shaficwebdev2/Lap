# Phase 7 — Private Platform-Owner Administration Audit

Date: 15 December 2026
Baseline: Lap Phase 5 cumulative source plus revised dual-workspace roadmap.

## Audit result

The private platform-owner application is already a substantial, separate application. It is served at `/admin` with its own HTML, JavaScript and CSS; the company application remains `/review`. This audit did not replace or merge the two applications.

All 11 platform-owner navigation entries and page containers exist in the current source:

1. Overview
2. Companies
3. Prospect CRM
4. Demo Centre
5. Processing console
6. Integrations
7. Output profiles
8. Reports & usage
9. Admin access
10. Audit & security
11. Platform settings

## Existing capabilities confirmed in source and earlier phase reports

- **Overview:** live platform company/prospect/demo counts, recent company records and service/diagnostic status; values must remain sourced from APIs, not fabricated.
- **Companies:** create tenant + first company administrator, list managed tenants, suspend/reactivate with a reason, and view tenant setup/membership metadata without exposing shipment documents.
- **Prospect CRM:** create/search/filter/paginate prospects, update pipeline status, notes and consent evidence.
- **Demo Centre:** isolated prospect demo workspaces, consent-gated documents, private upload/scanning controls, review decisions, quotas, legal hold, lifecycle/retention, release evidence and fresh-tenant conversion without copying demo documents.
- **Processing console:** queue/job counters and diagnostics; the UI explicitly warns that worker execution is not verified and no paid worker is provisioned from the page.
- **Integrations:** tenant-scoped connection/configuration workflows; no general platform credential bypass. Provider credentials remain encrypted/server-side.
- **Output profiles:** XML/CSV format onboarding, sample inspection, XSD bundle validation, preview/revision gates and publish controls. Actual customer/URA schema acceptance remains unverified until supplied samples and acceptance evidence exist.
- **Reports & usage:** sourced metrics, aggregated audit streams and environment diagnostics that expose configuration presence/boolean state, not secret values. Revenue/spend/accuracy claims are not invented.
- **Admin access:** bootstrap owner plus registry roles (`administrator`, `support`, `analyst`); owner-only grants/status changes; role-specific API access.
- **Audit & security:** aggregated audit events and metadata-only support session records/access audit.
- **Platform settings:** fixed allowlist of non-secret typed settings; reasoned atomic update/version/audit and rollback. Infrastructure secrets and worker/scanner safety flags remain server-managed.

## Security boundary checks

- Company `/review` and private platform `/admin` use separate documents and asset routes.
- Platform control APIs authenticate the Supabase user and resolve role from the bootstrap owner list or server-side registry; browser metadata is not authorization.
- Platform prospect/demo/output/format APIs independently enforce platform-admin authorization.
- Observability endpoints apply role-specific access; analyst is read-only and processing diagnostics are restricted to owner/administrator.
- Support sessions are time-limited and metadata-only; they do not grant tenant membership, customer document bytes, shipment field values or tenant write access.
- Company-side Team/Settings permission checks remain separate from platform-owner roles.

## Regression tests added

`test/phase-142-dual-workspace-platform-admin-contract.test.mjs` adds five checks for:
- all eleven admin pages and navigation entries;
- separate `/admin` and `/review` app routes/assets;
- authenticated platform control-plane role resolution and role-specific privilege boundaries;
- platform-admin guards on prospect, demo, output and format APIs;
- role-specific observability restrictions.

## Known gaps — not hidden or marked complete

1. No authenticated browser E2E/visual regression has been run for all 11 admin modules or all platform roles.
2. No live populated customer tenant acceptance has been performed for onboarding, suspend/reactivate, CRM, demos, support sessions or output profile publishing.
3. Processing console telemetry does not prove that a worker is deployed or running. Worker/scanner execution remains unverified; demo processing remains disabled by default and document scanning must fail closed.
4. Gmail, Microsoft Graph and WhatsApp require authorized provider setup and end-to-end delivery tests.
5. Support metadata view is not a substitute for tenant-scoped customer support or document access; do not silently expand it.
6. Supabase Auth leaked-password protection was observed disabled in the Phase 139 read-only audit and remains a pre-production hardening requirement.
7. Deployment, GitHub history/access, package lock/Docker reproducibility, load/concurrency, adversarial two-tenant isolation and backup/restore are release gates, not proven by source tests.

## Phase 7 status

**Source audit and regression contract checks complete.** The platform-owner application is present and its major control-plane features are implemented in source; it is not production accepted. No live database, Auth, Storage, Render, GitHub, provider credential or customer data was changed. No deployment occurred.

Next: Phase 8 intake and integration acceptance across both workspaces, with source-level repairs only where the audit identifies concrete defects.
