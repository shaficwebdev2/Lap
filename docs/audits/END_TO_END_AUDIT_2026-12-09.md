# Logistics Automation SaaS — End-to-End Build Audit

**Audit date:** 2026-12-09  
**Code baseline:** logistics-automation-platform v0.1.0 (source archive through Phase 17, reconciled with live Supabase migrations through Phase 24)  
**Supabase project:** `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`, `eu-west-1`)  
**Purpose:** distinguish implemented components, local test evidence, live integration evidence, and remaining launch blockers.

## Executive conclusion

The codebase has a meaningful foundation: multi-tenant database controls, inbound intake adapters, durable worker/job handling, document classification and extraction, evidence-backed review, validation, reconciliation, tenant onboarding, and a configurable output-profile foundation.

It is **not yet an end-to-end production system**. The live database currently contains no tenants, integrations, inbound events, documents, shipments, extracted fields, approvals, output profiles, or outputs. Consequently, there has been no real authenticated customer journey through the live application. Existing tests are automated code-level tests and local document benchmarks; they are not a substitute for provider, Supabase, browser, concurrency, or real-customer end-to-end tests.

The most important unresolved dependency is the exact Uganda ASYCUDA message contract. The supplied XML/schema files are not a matching validated pair and are not Uganda-specific proof. Do not publish a production XML mapping from them.

## Verification performed

| Check | Result | What it proves |
|---|---:|---|
| `npm test` | 173 passed, 0 failed | Automated unit/component tests pass in this environment |
| `npm run check` | Passed | Listed JavaScript files pass Node syntax checks |
| B/L dataset | 3 documents passed | Basic extraction paths work on the three supplied B/L PDFs |
| Commercial invoices | 200 documents processed | Strong header-field performance on this synthetic dataset; line-item accuracy remains materially lower |
| Packing lists | 2 documents passed | Extracted row net/gross totals reconcile on the two supplied PDFs |
| Digital cargo manifest | 39 pages, 80 B/L entries | Fixed-layout parser produced the expected structured entry set for this sample |
| Scanned cargo manifest | 23 pages split into 2 OCR-sized chunks | PDF chunking works; OCR itself was not executed |
| Delivery order | Blank template only | Layout/classifier smoke test; no extraction-accuracy benchmark |
| Certificate of origin | 1 sample | Main fields and goods rows are detected; one row remains partially parsed and is held for review |
| Supplied ASYCUDA XML/XSD pair | Fails validation | Supplied files cannot be used as a validated production contract |

### Commercial-invoice benchmark detail

For 200 synthetic documents, invoice number, vendor, recipient, invoice date, due date, printed total, and currency each matched the dataset ground truth on 200/200 documents. Subtotal excluding included VAT matched 152/152 applicable cases; printed VAT matched 147/147 applicable cases.

Phase 33 improved the deterministic paragraph parser and corrected benchmark semantics for VAT-inclusive printed prices and line items whose quantity/unit price are not printed. On the 200-document synthetic European B2B invoice set, header fields (invoice number, vendor, recipient, invoice date, due date, printed total and currency) matched 200/200. Subtotal excluding included VAT matched 152/152 applicable cases; printed VAT matched 147/147 applicable cases.

All 200/200 documents had the exact line-item count; descriptions and printed amounts matched 889/889 rows. Quantity and unit price matched 764/764 rows where the source explicitly printed them; on 125 rows without explicit quantity/unit price, the extractor correctly retained `null` rather than inventing quantity 1 or a unit price. VAT treatment matched 453/453 evaluated rows; reverse-charge and implicit cases are intentionally not forced into included/excluded. Arithmetic checks passed 89, warned on 79, and were not evaluated on 32; the warnings correspond to labelled total/subtotal inconsistencies. These are digital-PDF text extraction results, not OCR results, real customer documents, Uganda customs data, or production accuracy guarantees. Human review remains mandatory.

### Cargo-manifest benchmark detail

The 39-page digital sample yielded 80 B/L entries and 127 container associations. No B/L number, package count, or gross-weight field was missing in the extracted set, and no duplicate B/L numbers were detected. Five entries lacked a consignee value, ten lacked a notify-party value, and three had no container list. The parser marks the output for human review. Completeness is not proof of accuracy, and this is one non-Uganda manifest sample.

### ASYCUDA fixture validation

The supplied `Full-Cargo-SVG-Sample.xml` fails against the supplied `Awmds.xsd` with three validation errors, including unexpected `Goods_weight` and `Place_of_origin` elements at their supplied positions. The supplied `Degroupage-SVG-Sample.xml` fails against `Awbolds.xsd` because the required `Shipping_Agent_code` child is missing. The XML references SVG-specific schema filenames, while the dataset's supplied XSD files have generic names. The reference PDF is a draft Aruba manifest-structure document. These files are useful for learning message concepts, not for asserting Uganda's exact import rules.

## Module-by-module status

| Module / layer | Status | Evidence and remaining work |
|---|---|---|
| Multi-tenant database | Implemented foundation; live E2E untested | Tenant-scoped tables, role/permission model, RLS. No live tenants or cross-tenant adversarial test journey yet. |
| Authentication / membership | Partial | Supabase Auth and membership/role structures exist. First tenant owner invitation and actual sign-in journey still need live testing. |
| Platform administration | Database foundation added | Platform membership and guarded tenant-creation RPC exist. No active platform admin is provisioned; no tenant exists. |
| Manual upload | Implemented; storage round-trip unverified | Auth and tenant checks, bounded upload, create-only object storage, digest checks. Must verify browser-to-Supabase upload and download using a real test tenant. |
| WhatsApp intake | Adapter/webhook foundation | Signature verification and media retrieval path exist. Real Meta app, phone number, webhook subscription and delivery tests remain. |
| Gmail intake | OAuth/watch code implemented; live test pending | Pub/Sub authentication and history/checkpoint handling exist. OAuth consent and Gmail watch creation/renewal are wired; real mailbox credentials, topic configuration and delivery tests remain. |
| Microsoft Graph intake | OAuth/subscription code implemented; live test pending | Notification/client-state and message fetch paths exist. OAuth consent, subscription creation/renewal and exact subscription-ID lookup are wired; real mailbox and notification tests remain. |
| OAuth lifecycle | Implemented foundation; live test pending | Tenant-authorized start/callback with PKCE, one-time state, encrypted verifier/token storage, account identity verification, token refresh leases and provider subscriptions are wired. Provider-console setup, real consent journeys and token revocation remain. |
| Durable jobs / workers | Implemented foundation | Leases, retries, heartbeats and expired-lease recovery exist. Needs multi-process concurrency, crash/restart and sustained-load tests against a real database. |
| Document storage | Configured; live round-trip unverified | Private tenant-first object keys and metadata controls exist. Add malware scanning, retention/deletion workflow, and test signed downloads plus isolation. |
| PDF text extraction | Implemented for digital PDFs | Bounded Poppler extraction and page handling. Complex tables/scans need OCR or review. |
| OCR | Adapter implemented; provider not enabled | Google Document AI adapter and chunking exist. No credentials/cost approval; no real OCR benchmark or provider failure test. OCR confidence must not be treated as correctness. |
| Classification | Implemented baseline | Supported classes include B/L, invoice, packing list, cargo manifest, delivery order and certificate of origin. Needs more real-world variation and false-positive testing. |
| B/L extraction | Initial benchmark passed | Three supplied examples; expand real master/house variations and cross-document matching tests. |
| Invoice extraction | Deterministic digital-PDF benchmark improved | Phase 33 benchmark: 200/200 synthetic invoices exact item counts; 889/889 descriptions and printed amounts; 764/764 explicitly printed quantities and unit prices. This is not OCR or real customer data; human review remains mandatory. |
| Packing-list extraction | Initial benchmark passed | Two samples only. Expand unit variants, mixed packages, container splits and scanned documents. |
| Cargo-manifest extraction | Digital layout baseline | One 39-page digital sample. Scanned manifest OCR path deliberately holds for review pending table-geometry validation. |
| Delivery-order extraction | Not benchmarked | Supplied file is a blank template; 0 of 17 fields populated. Need completed real delivery orders. |
| Certificate-of-origin extraction | Initial smoke test | One document; first quantity is ambiguous and correctly held for review. More issuer/layout samples needed. |
| Shipment matching / reconciliation | Implemented foundation | Matching proposals and conflict structures exist. Needs realistic multi-document shipment fixtures and human acceptance/override E2E tests. |
| Human review UI | Implemented baseline | Source-document and extracted-field review surfaces exist. Needs browser accessibility, large-PDF, concurrent edits, permissions and real-user workflow tests. |
| Validation | Implemented foundation | Versioned tenant rules and atomic run recording. Needs full rule-authoring UX and realistic regression corpus. |
| Approval / overrides | Database and API foundation | Human approval and reasoned override/audit foundations exist. Needs live role-matrix tests, especially any-staff approval and supervisor-only blocker override. |
| CSV generation | Implemented foundation | Configurable columns and private output storage exist. Needs customer spreadsheet fixtures and browser download verification. |
| XML generation | Partial foundation | Generic mapping and single-XSD validation exist. Not yet a complete ASYCUDA profile system; see dedicated design document. |
| Notifications / outbox | Dispatcher implemented; live send test pending | Tenant route is pinned to an exact integration; leased outbox retries/dead-lettering and Gmail, Microsoft Graph and Meta WhatsApp send adapters exist. Nothing sends until a tenant manager enables a route. Real provider delivery and duplicate/failure behavior remain untested. |
| Admin dashboard | Partial | Tenant/member/integration/profile/validation controls exist, but some configuration is raw JSON and lacks guided validation, preview and change workflows. |
| Monitoring / operations | Partial / external | Worker and API health basics exist. Add structured metrics, alerting, trace/correlation IDs, operational dashboards, incident playbooks and tested restore procedures. |
| Security hardening | Partial | RLS and service-role restrictions exist. Malware scanning, distributed rate limiting, penetration tests, tenant-isolation tests, key rotation and retention/deletion need completion. |

## Live Supabase state and migration reconciliation

The live database has migrations through Phase 24. The previously packaged source archive stopped at Phase 17. This audit adds local migration source files for Phases 18–24 so the repository/archive reflects the live database history. The local migration directory now contains 62 SQL files, matching the 62 migrations recorded in the live project. The Phase 24 migration adds the four missing foreign-key support indexes identified by the Supabase performance advisor.

The latest advisor review no longer reported unindexed foreign keys. It reported 57 unused indexes; because the project has no tenant data or query workload yet, these are expected at this stage and must be reviewed after realistic traffic rather than removed pre-emptively. Four RLS-enabled tables without ordinary user policies are intentionally service-role-only: integration credentials, integration sync requests, OAuth authorization states, and platform memberships. This intention still requires explicit negative permission tests in the integration test suite.

The live project currently has zero tenants, memberships, integrations, inbound events, documents, shipments, extracted fields, approvals, output profiles, and outputs. There is also no active platform administrator. This means the database foundation is deployed, but the complete customer workflow has not been exercised on live data.

## Highest-priority work before a pilot

1. Obtain the exact Uganda ASYCUDA message contract and schema package; do not guess the XML format.
2. Upgrade output profiles to multiple message types, immutable schema bundles, guided admin mapping, code lists, preview/test/publish/rollback, and per-output profile/schema version pinning.
3. Complete the XML generation UI and test it against the exact Uganda schemas and accepted/rejected examples.
4. Wire OAuth start/callback/refresh/revocation, Gmail watch renewal, Graph subscription create/renew, and webhook lifecycle monitoring.
5. Implement durable outbound notification dispatch and delivery tracking.
6. Complete document coverage using real completed delivery orders and other missing document types; improve invoice line-item extraction.
7. Add malware scanning, distributed rate limits, backup/restore tests, retention/deletion and observability.
8. Create a test tenant, invite users, configure integrations, upload real anonymised documents, and run a complete browser-to-database-to-worker-to-review-to-approval-to-output journey.
9. Run concurrent upload/worker soak tests, fault injection, cross-tenant access tests and restore drills before production launch.

## Explicit safety boundary

V1 generates XML/CSV for human review and download only. It does not automatically submit declarations or manifests to ASYCUDA. Every output must be tied to an approved shipment revision, a published profile version, the schema version/hash used, and an immutable audit record.
