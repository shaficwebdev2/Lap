# Build status and inputs required to complete the Uganda logistics platform

Last build checkpoint: 2026-12-12 (Phase 53 account-action recovery implemented; development Supabase migrations applied). This document distinguishes implemented code from provider setup and unverified production behavior.

## Implemented in this build

### Intake and processing foundations (Phases 1–3)
- Multi-tenant intake primitives for WhatsApp, Gmail Pub/Sub, Microsoft Graph notifications and manual upload.
- Tenant-scoped private original-document storage, content hashes, immutable document versions and durable job leases/recovery.
- Digital PDF text extraction, conservative classification, deterministic extractors, field evidence and review flags.
- Google Document AI adapter and safe PDF chunking. No paid OCR call has been made and provider accuracy is not calibrated.

### Document extractors (Phases 4–5)
- Bills of Lading, commercial invoices, packing lists, cargo manifests, delivery orders and Certificates of Origin.
- The supplied delivery-order file is a blank template; it is not a completed-document accuracy benchmark.
- No verified Uganda customs declaration example has been supplied, so a customs-declaration extractor is not complete.

### Shipment matching (Phase 6 and Phase 10)
- Exact-identifier reconciliation engine.
- Persistent pending proposals, tenant-scoped proposal/document links, conflict candidates and explicit human acceptance.
- Accepting a proposal creates a shipment and links its documents but leaves canonical shipment data empty for human review. It does not silently promote extracted values.
- Proposals are idempotent by content hash. Concurrent real-tenant acceptance still needs an integration test.

### Human review (Phase 7)
- Source-document preview, extracted fields/evidence, human decisions, conflict resolution, missing-information hold, supervisor override and approval gates.
- Corrections create immutable shipment revisions. Original extraction results and source documents are retained.
- Missing-information requests create durable outbox events. Phase 30 adds an optional tenant-configured email or WhatsApp route, leased retries/dead-letter handling and a worker dispatcher; nothing is sent until an authorized tenant manager enables a route.

### Validation (Phase 8)
- Immutable versioned tenant validation profiles, configurable rules, validation run history and issue evidence/details. Each save creates a new version; published versions remain available for historical runs.
- Rule types: required, safe bounded pattern, enum, numeric minimum/maximum, integer, ISO date, non-empty array, positive weight and positive package count.
- Validation runs are tied to the exact shipment revision hash and profile version.
- A profile must be published and contain at least one enabled required-field rule before it can be used.
- Blocking issues prevent approval. Warnings remain visible and do not independently block approval; the tenant's published profile determines which conditions are blockers.

### Output generation (Phase 9)
- RFC4180 CSV generator with formula-injection protection, default shipment summary columns and private output storage.
- Output recording is bound to the approved shipment revision, approval record, validation run and SHA-256 digest. Phase 26 additionally pins the exact output-profile ID/scope/version and the XSD SHA-256 digest for XML.
- Short-lived signed download links are permission-checked.
- Immutable versioned tenant output profiles support CSV column mapping, XML field mapping, namespace-qualified elements/attributes, repeated detail rows and XSD upload/validation. The XML endpoint deliberately remains locked until the correct Uganda mapping and schema/XSD are supplied. The Phase 27 XSD bundle uploader also supports local includes/imports, immutable tenant-scoped storage and bundle-digest provenance. The serializer alone is not proof of ASYCUDA compatibility.

### Tenant onboarding and staff (Phases 11 and 51–53)
- Platform administrators create a company and its first company administrator directly using email and an administrator-selected initial password.
- Company administrators add employees directly through **Add User**; no invitation email or invitation-acceptance route is used.
- Employees receive operational permissions by default but cannot manage other user accounts. Company administrators may appoint additional company administrators.
- Deactivation/reactivation, administrator-controlled password reset, action history and interrupted-operation recovery are audited. The system never stores passwords or reset tokens.
- `/review` contains platform onboarding, staff management, company audit, account-operation recovery, validation, reconciliation and output-profile workspaces.
- Platform tenant creation is protected by the server-only `PLATFORM_ADMIN_USER_IDS` allowlist.

### Output profiles and XSD validation (Phase 14)
- Tenant-scoped versioned output profiles with configurable CSV columns and XML field mapping.
- Private XSD storage, 5 MiB upload cap, schema compilation through `xmllint --nonet`, namespace-qualified XML elements/attributes and schema validation before XML output storage.
- At the Phase 14 checkpoint, the XSD upload supported only a self-contained file. This limitation was addressed by Phase 27, which adds multi-file local include/import bundles and bundle provenance; see the Phase 27 section below.

### Manifest multi-shipment handling (Phase 15)
- Cargo manifest documents can be referenced by multiple shipments because one manifest contains multiple individual B/L entries.
- Non-manifest document acceptance uses transaction advisory locks to prevent the same B/L/invoice/packing list from being accepted into two shipments concurrently.

### Profile concurrency and database indexes (Phases 13, 16 and 17)
- Supporting indexes were added for previously unindexed foreign keys; Supabase performance advisor no longer reports unindexed foreign keys.
- Tenant-row locks serialize validation/output profile version increments; profile saves create new immutable versions instead of overwriting prior versions.

### OAuth token refresh (Phase 12)
- Google and Microsoft OAuth refresh-token exchange logic.
- Database lease prevents multiple worker processes from refreshing the same integration credential simultaneously.
- Rotated refresh tokens are re-encrypted and persisted. Revoked grants return a reauthorization-required error.
- Initial Gmail and Microsoft OAuth authorization/consent flows are now wired: tenant-authorized start endpoint, one-time state, encrypted PKCE verifier, callback state consumption, code exchange, account identity verification, encrypted token storage and integration activation. Gmail Pub/Sub watch and Microsoft Graph message-subscription creation/renewal are now wired into OAuth connection and the background maintenance worker. Meta still uses manual credential provisioning and requires business-account webhook configuration. Live provider setup and end-to-end notification delivery remain unverified.

## What is not complete yet

1. Real provider OAuth credentials, registered HTTPS redirect URIs, Gmail Pub/Sub topic/push OIDC configuration, Microsoft Graph public HTTPS notification URL and live consent/notification journeys still need provider-console setup and testing.
2. Meta WhatsApp integration onboarding, token configuration, webhook subscription setup and media download verification against a real business account.
3. Live provider send verification for Gmail/Microsoft Graph/Meta, including approved WhatsApp template validation, consent/scope verification, retry behavior and recipient confirmation. The code is implemented but no real customer message has been sent.
4. Uganda-specific ASYCUDA XML mapping, XSD validation, output profile management and client-specific field mapping.
5. Customs declaration extraction from a genuine Uganda declaration and a verified field dictionary.
6. OCR execution against real scanned customer documents, provider benchmarking, labelled accuracy calibration and cost approval.
7. Office format onboarding has bounded DOCX/XLSX archive inspection, but no antivirus scanner or quarantine-release process. Office files remain quarantined and are not enabled in the general shipment intake pipeline. XLS binary workbooks remain unsupported. Scanned PDFs/images still need benchmarked OCR for the sample-onboarding workflow.
8. Real browser end-to-end tests, real tenant isolation tests with two tenants, load/concurrency tests, backup/restore rehearsal and production deployment verification.
9. A reproducible clean-install migration bootstrap. The first eight foundation/authorization migration bodies were restored and the two initial shipment-storage migrations were reconstructed from the connected development project. The full chain has not passed a clean-install rehearsal, and migration-number gaps 33–34, 38–40 and 45 still require source-artifact reconciliation. Do not run `supabase db reset` or use this repository against a fresh database until every migration has been reviewed and the complete bootstrap has passed an isolated restore test.
10. `package-lock.json` could not be generated because the npm registry DNS lookup failed (`EAI_AGAIN`). The Dockerfile currently runs `npm install --omit=dev`; reproducible lockfile-based deployment remains outstanding.

## Inputs required from the founder/client

### A. Platform and deployment
- The platform operator's Supabase Auth user ID must be added to Render as `PLATFORM_ADMIN_USER_IDS` (comma-separated UUIDs). The review page displays the signed-in user's own ID and whether platform onboarding is enabled.
- Set `PUBLIC_APP_URL` to the final HTTPS app URL for OAuth callbacks and provider notifications; no employee invitation links are used.
- Confirm the Render web-service and worker service names/region and whether paid worker compute is acceptable. The API and background workers are separate processes; a worker must be running for queued processing to progress.
- Supply any missing original migration artifacts for gaps 33–34, 38–40 and 45 if available. Otherwise, a separately reviewed schema-bootstrap export and isolated clean-install rehearsal are required before any fresh-project installation.

### B. First pilot company
- Company legal/trading name and preferred tenant slug.
- First company administrator email address and the initial password to enter directly in the platform onboarding form. Never send passwords through this chat.
- Staff emails and the role each person should receive.
- Confirm the client's required shipment fields and which omissions are blockers versus warnings. The starter validation rules in the UI are a template, not a statement of Ugandan law.
- Confirm the client-approved notification recipient email/WhatsApp number and, for WhatsApp, the approved template name, language and exact placeholder order.

### C. Real benchmark documents
Provide at least 10–20 complete, representative shipment bundles if possible. Each bundle should contain the actual documents that belong together (Master/House B/L, invoice, packing list, manifest, delivery order and Certificate of Origin where applicable) plus a verified ground-truth spreadsheet of the correct field values.

Also provide:
- At least 5 completed delivery orders (not blank templates).
- At least 5 genuine Uganda customs declarations, with the field values verified by a clearing professional.
- A sample of poor-quality scans, rotated pages, stamps, handwriting and multi-page tables.
- Redact personal data only where doing so does not remove fields needed to test extraction. Keep an unredacted copy securely with the client for ground-truth checking.

### D. ASYCUDA
- A real accepted Uganda ASYCUDA XML output from the target ASYCUDA version/regime.
- The matching XSD/schema and any code lists or reference tables required by that version.
- The exact declaration type/regime, customs office, currency/units conventions, mandatory field mapping and a sample that has been accepted by the target system.
- Confirm whether CSV is intended for the client's internal spreadsheet and the exact column order, labels, formats and required totals.

Do not generate or submit production ASYCUDA XML until this mapping is checked against the supplied schema and accepted sample. V1 remains download-only; it does not submit to ASYCUDA.

### E. Provider setup (secrets stay in provider consoles/Render, not chat)
- Google Cloud project, OAuth client ID/secret, a refresh token obtained through authorized consent, required Gmail scopes, Pub/Sub topic and service-account permissions; Google Document AI processor/project/location if OCR is approved.
- Microsoft Entra application/client ID/secret, tenant ID, authorized refresh token, redirect URI and Graph Mail.Read/Send permissions as required.
- Meta Business/WABA, phone-number ID, app secret, webhook verify token, system-user access token and approved WhatsApp templates.
- Confirm whether email notifications should use the connected Gmail or Microsoft mailbox and whether sending permission is authorized.

Never paste service-role keys, OAuth client secrets, refresh tokens, WhatsApp access tokens or customer passwords into chat. Put them only into the appropriate encrypted secret store or Render environment settings.

### F. Legal, security and operating approval
- Written client authorization to receive and process shipment documents from its email/WhatsApp sources.
- Data-processing agreement, retention/deletion instructions, access roles and breach/escalation contact.
- Confirm the applicable Uganda data-protection registration/obligations with qualified counsel or the relevant authority before handling live customer data.
- Approve OCR/provider costs, storage/backup retention and the production incident-response owner.

## Current quality boundary

The automated test suite verifies code paths and supplied samples. It does not establish 99% accuracy or 99% reliability in production. All machine-extracted fields remain review-required and uncalibrated. Real-world accuracy can only be measured after labelled customer bundles are supplied and the complete intake-to-approved-output workflow is exercised under realistic load.

## Historical audit checkpoint — 2026-12-09 (Phases 18–24)

This section records the state at the Phase 24 audit; Phases 25 and 26 are documented below and supersede the output-profile limitations noted here.

A deeper module and live-project audit is recorded in [END_TO_END_AUDIT_2026-12-09.md](audits/END_TO_END_AUDIT_2026-12-09.md), with the intended ASYCUDA configuration architecture in [ASYCUDA_XML_CONFIGURATION_DESIGN.md](audits/ASYCUDA_XML_CONFIGURATION_DESIGN.md).

- The live Supabase project records 62 migrations through Phase 24; the local migration directory now also contains 62 files. Phases 18–24 have been added to the source archive to reconcile the previously missing migration source.
- The live project currently has zero tenants, users/memberships, integrations, inbound events, documents, shipments, extracted fields, approvals, output profiles or generated outputs. There is no active platform administrator. Database deployment is verified, but no live customer workflow has yet been exercised end-to-end.
- The Supabase security advisor reports four RLS-enabled tables with no ordinary-user policies: `integration_credentials`, `integration_sync_requests`, `oauth_authorization_states` and `platform_memberships`. These are intentionally restricted to server/service-role access and still need negative permission tests. The performance advisor no longer reports unindexed foreign keys; unused-index notices are expected while the project has no workload.
- Automated tests currently pass 173/173 and syntax checks pass. These are not real-provider, browser, load, tenant-isolation or live-database E2E tests.
- Phase 33 improved wrapped paragraph line items and corrected VAT-inclusive benchmark semantics. The 200-document synthetic digital-PDF invoice benchmark now has exact item counts, descriptions and printed amounts on 200/200 documents; explicit quantities/unit prices match 764/764 rows. This is not OCR or production accuracy; human review remains mandatory.
- The supplied ASYCUDA XML/XSD fixtures do not validate against each other and the accompanying reference is a draft Aruba specification. They are not a Uganda production contract. A real accepted Uganda XML and its matching complete schema package are required before the production profile can be published.
- At the Phase 24 checkpoint, the admin dashboard still relied on raw JSON and one active profile per tenant. Phase 25 subsequently added separate versioned profile scopes by target system/message type/profile key; the guided mapping editor and schema bundle/import workflow remain outstanding.
- The XML API exists, but the review page does not yet expose a complete XML generation action. XML output must remain blocked until the exact Uganda-specific target profile and schema are configured and validated.

### Migration bootstrap warning

The first ten historical migration files are placeholders with their original SQL bodies missing. Their versions align with the already-deployed development project, but **this repository still cannot create a brand-new Supabase project from zero**. Do not run `supabase db reset` or use these migrations for a fresh project until the original SQL is recovered or a complete schema bootstrap is separately generated, reviewed and tested.

### Remaining founder/client inputs

The critical ASYCUDA inputs remain: exact Uganda ASYCUDA World version/installation and transaction type; an accepted AWMDS sample if full-manifest output is required; an accepted AWBOLDS sample if Master/House degroupage is required; the complete matching XSD/import/code-list bundle; and at least one accepted plus one rejected sample with its error response. Also needed later are completed delivery orders, genuine labelled shipment bundles, provider approvals/credentials and a first pilot firm.

## Phase 25 — message-type scoped output profiles (built and applied to development Supabase)

Implemented in the source archive:
- Added target-system, message-type and profile-key identity to tenant output profiles. Existing rows are migrated as `generic/custom/default` without deleting or rewriting their profile JSON.
- Added a separate active-profile uniqueness scope for `(tenant, target system, message type, profile key)`. Publishing an AWMDS profile will no longer deactivate an AWBOLDS profile or the tenant's generic CSV profile.
- Added `review_save_output_profile_v2`, a service-role-only, permission-checked RPC that creates immutable versions, serializes tenant version allocation, validates profile scope and audits the save/publish event.
- Updated the admin screen with target-system, message-type and profile-key selectors, and a list of versions for the selected scope. It still uses a JSON mapping editor; the guided mapping builder and multi-file XSD dependency bundle are later work.
- XML generation now selects an explicit ASYCUDA message profile (`awmds`, `awbolds` or `sad`) through `?message_type=...`; unknown types fail closed. Generic CSV profile lookup remains separate.

Verification:
- `npm test`: 175 passed, 0 failed after restoring the supplied benchmark dataset into the test runner's expected path.
- `npm run check`: passed; `node --check public/review.js`: passed.
- The Phase 25 SQL migration was applied to the development Supabase project `logistics-automation-dev`. Live schema verification confirmed the three new non-null columns and defaults, the message-scope active/version indexes, and RPC privileges (`anon=false`, `authenticated=false`, `service_role=true`). The migration history records version `20261209053920` / `phase_25_message_type_output_profiles`. The output-profile table currently contains zero profiles, so no customer data was changed.
- No Uganda ASYCUDA profile was created or published. Existing XML fixtures remain non-Uganda and cannot establish compatibility.

Phase 26 completes output provenance and strengthens the mapping runtime. See `docs/audits/PHASE26_OUTPUT_PROVENANCE.md`.


## Phase 26 — output provenance and safer XML mapping (built and applied to development Supabase)

Implemented:
- `outputs` now records the exact output profile ID, target system, message type, profile key and schema SHA-256 digest, while preserving earlier output records with generic/custom/default metadata.
- The new service-role-only atomic RPC verifies tenant/profile scope, immutable profile version, active publication state, schema object path and approval/revision/validation guards before recording an output. The legacy RPC is a compatibility wrapper for CSV only; old XML calls fail closed during rolling deployment.
- XML generation verifies the downloaded XSD bytes against the digest embedded in the profile's immutable storage key before invoking offline XSD validation.
- Output listing and download metadata now expose the profile/schema provenance; generator version is `shipment-output-v1.1.0`.
- XML mappings support bounded conditional nodes, repeated item-level conditions, explicit defaults, allow-listed transforms (`trim`, `uppercase`, `lowercase`, `collapse_whitespace`), namespace binding checks, prototype-safe field paths and XML 1.0 character validation. No executable mapping code is permitted.

Verification:
- `npm test`: 183 passed, 0 failed.
- `npm run check`: passed.
- Live migration history records `20261209055317 / phase_26_output_provenance`.
- Live schema verification confirmed the new output provenance columns and index. RPC privileges verified: `anon=false`, `authenticated=false`, `service_role=true` for both the new RPC and compatibility wrapper.
- Security advisor still reports four intentionally service-role-only RLS tables with no ordinary-user policies; no new advisory was introduced by this phase.
- No output rows existed in the development database at the time of migration, so no existing customer output records were rewritten.

Still outstanding:
- Guided mapping editor, schema introspection, test fixture preview and publish/rollback UI.
- Browser and live tenant end-to-end tests, including storage round-trip and profile concurrency.
- Accepted Uganda ASYCUDA XML/XSD evidence; until supplied, no production mapping can be certified and XML output stays locked.


## Phase 27 — XSD bundle validation and provenance integration

- Added a tenant-authorized multi-file XSD bundle upload API with strict base64 decoding, request/file-count/size limits, local dependency validation and immutable content-addressed storage.
- Added canonical bundle manifests with per-file SHA-256 and size metadata. XML generation verifies every object against the manifest and revalidates against the complete local schema tree with network access disabled.
- Added profile manifest-key persistence and output bundle-digest persistence through service-role-only versioned RPCs (`review_save_output_profile_v3`, `review_record_generated_output_v3`). Phase 26 XML RPCs fail closed for bundle profiles so older application instances cannot silently omit bundle provenance.
- Added the output-profile UI flow for selecting a schema directory, declaring its root schema path, uploading the complete bundle and saving the manifest reference.
- Migration `20261209062938_phase_27_xsd_bundle_provenance.sql` is applied and verified in the live development Supabase project. Both new columns exist; all three output RPCs are service-role-only (authenticated and anon execution denied); Supabase security, performance and health checks returned no issues.
- Automated Node test suite: 193 passing, 0 failing at this checkpoint. `xmllint` subprocess behavior is mocked in the local tests; the production Docker image installs `libxml2-utils`, so a Docker integration test is still required.
- No Uganda ASYCUDA compatibility claim is made. Real accepted Uganda XML samples and the complete matching XSD bundle are still required.


## Phase 28 — OAuth authorization flow foundation

- Added tenant-permission-gated Gmail and Microsoft Graph OAuth start endpoints with PKCE S256, random state, ten-minute expiry and a per-tenant/user/provider start rate limit.
- PKCE verifier is AES-256-GCM encrypted with state-row-specific associated data; only a SHA-256 state hash is stored for callback matching.
- Added one-time callback state consumption, fixed provider token endpoints, bounded response sizes/timeouts, account identity verification, refresh-token requirement, encrypted credential persistence and permission-checked integration activation.
- Added review-workspace connect buttons and safe callback result notices.
- No live provider OAuth has been executed: developer-console client IDs/secrets, exact registered redirect URIs and user consent are external setup requirements. Phase 29 subsequently completed the Gmail watch and Microsoft Graph push subscription provisioning/renewal code.


## Phase 29 — Mailbox push subscription provisioning and renewal

- OAuth callback now creates Gmail mailbox watches and Microsoft Graph Inbox message subscriptions before activating an email integration. Gmail history cursor and watch expiry are stored inside encrypted integration credentials; Graph subscription ID/expiry are stored in the integration row and the webhook clientState remains encrypted.
- Background worker checks active mail integrations every 15 minutes in rotating 100-account pages. Gmail watches are renewed at least 24 hours before expiry; Microsoft Graph subscriptions are renewed 12 hours before expiry. Both operations use the existing per-integration credential lease to avoid concurrent refresh/renewal races.
- Gmail renewal preserves the prior history cursor so an updated watch response cannot skip messages that have not yet been synchronized. A manually provisioned Gmail integration with no cursor initializes it from its first watch response.
- Microsoft Graph webhook lookup now matches `graph_subscription_id`, not the mailbox email address.
- Requires `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUBSUB_AUDIENCE`, `GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL` and `MICROSOFT_GRAPH_NOTIFICATION_URL` in the worker/API environment. The Google Pub/Sub topic must grant Gmail publish permission; the Graph notification URL must be publicly reachable over HTTPS and answer validation requests.
- Provider API calls are bounded by fixed HTTPS hosts, timeouts and response-size limits. No live provider subscription was created in this development session.


## Phase 30 — tenant-configured notification outbox dispatcher

- Added a tenant-private notification route with a single enabled channel per tenant: Gmail, Microsoft Graph or WhatsApp Business. The route is only activated after an active provider integration exists.
- Added a `service_role`-only leased outbox claim/complete/fail workflow using `FOR UPDATE SKIP LOCKED`, lease tokens, bounded retries, exponential retry scheduling and dead-letter handling. Events remain queued when no enabled route exists.
- Added provider send adapters for Gmail MIME messages, Microsoft Graph `sendMail` and Meta WhatsApp approved templates. Provider calls use fixed HTTPS hosts, bounded responses and timeouts.
- Added notification route settings to the review integration panel. A tenant manager must explicitly enable a route; WhatsApp requires the approved template name/language and exactly two body parameters in the configured order.
- Gmail OAuth now requests `gmail.send` in addition to `gmail.readonly`; Microsoft OAuth requests `Mail.Send` in addition to `Mail.Read`. The route UI checks that the connected email token actually contains send scope before enabling email delivery.
- Delivery is at-least-once: a provider can accept a message while the network response is lost, so a retry may create a duplicate. The UI and documentation disclose this; no exactly-once guarantee is made.
- Migration `20261209064623_phase_30_notification_outbox_dispatch.sql` is applied to the live development Supabase project. The route table has RLS enabled and no anon/authenticated SELECT grants. All outbox/route RPCs are executable by `service_role` only.

## Phase 31 — exact notification integration binding

- Each tenant notification route now pins one exact integration account, not just a provider name. This prevents ambiguous account selection when a tenant connects multiple Gmail or Microsoft mailboxes.
- The outbox claim RPC returns the pinned integration ID; the worker verifies tenant, provider, channel and active status before resolving credentials.
- Disconnecting the selected integration disables its notification route.
- Migration `20261209064838_phase_31_notification_route_integration_binding.sql` is applied and verified. The new integration ID is non-null and foreign-key constrained; notification RPCs remain service-role-only.
- Supabase security, performance and health checks returned no issues after Phase 31.
- Automated Node test suite: 216 passed, 0 failed; `npm run check` passed. No live notification route or external message was created/sent because the development database has no tenant integrations or customer recipients.


## Phase 32 — notification privacy and stale-event expiry

- Removed recipient email/phone values from notification-route audit metadata. The recipient remains in the restricted route table and is returned only to tenant integration managers through the authenticated route API.
- Notification outbox claims now dead-letter missing-information events older than 30 days with `NOTIFICATION_EXPIRED`; stale customer requests are not unexpectedly sent when a route is configured later.
- Migration `20261209065217_phase_32_notification_privacy_and_expiry.sql` is applied to development Supabase. The notification route/outbox RPCs remain service-role-only; Supabase security, performance and health checks remain clean.


## Phase 33 — invoice paragraph extraction and source-aware benchmark

- Fixed paragraph invoice rows where the amount wraps onto the next line after `EUR`, `= EUR`, or `we invoice`; this previously dropped a row and shifted subsequent item matches.
- Made VAT treatment explicit for the phrase `Statutory VAT at mixed rates is applied`, while keeping reverse-charge and implicit cases `unspecified` rather than forcing a false included/excluded value.
- Corrected the benchmark comparison: VAT-inclusive printed unit prices/amounts are compared to VAT-grossed expectations from labelled net values; quantity/unit price are not scored as failures when the document does not print them and the extractor correctly returns `null`.
- Updated 200 synthetic digital-PDF invoice results: item counts 200/200; descriptions 889/889; printed amounts 889/889; explicit quantities 764/764; explicit unit prices 764/764; evaluated VAT treatment 453/453; complete documents 200/200. Arithmetic: 89 pass, 79 warnings, 32 not evaluated.
- This benchmark uses Poppler text extraction on synthetic European B2B invoices. It does not validate OCR, real customer documents, Uganda customs forms, or production accuracy. Human review and uncalibrated confidence remain mandatory.
- Verification after Phase 33: `npm test` 221 passed / 0 failed; `npm run check` passed; all six supplied dataset verification commands passed (B/L, invoices, packing list, manifest, delivery order and certificate of origin).


## Phase 53 — Account-action recovery and operations visibility (12 December 2026)

**Status: source implementation, automated tests and development Supabase migrations complete. Production deployment and real Auth lifecycle integration tests remain outstanding.**

- Added durable Auth progress checkpoints for deactivation (`ban_confirmed`), reactivation (`unban_confirmed`) and password reset (`ban_confirmed` → `password_updated` → `unban_confirmed`).
- Normal account workflows verify the actual Supabase Auth `banned_until` state after ban/unban operations. A successful HTTP response alone is not treated as proof of the required account state.
- Auth-operation errors remain recoverable `started` actions with bounded error codes; the workflow does not mark an external operation complete merely because a start record exists.
- Added service-role-only, lease-guarded database functions to claim, advance, retry, complete and escalate stale account operations. Expired worker leases are reclaimed after process crashes; an abandoned `leased` state cannot become stuck permanently. Recovery outcomes create system audit events with the original initiating administrator retained in metadata.
- Added company-admin account-operation history and a manual “Check and recover pending operations” control to the staff panel. Both routes require `users.manage` before creating a service-role client.
- Added a background-worker batch that scans stale operations every 60 seconds. It logs bounded outcome counts only; it does not log employee passwords, tokens, or Auth payloads.
- Passwords remain intentionally unrecoverable from application storage. If a reset is interrupted before the `password_updated` checkpoint, the account stays banned and the operation is escalated for the company administrator to enter a new password. After five unsuccessful automated recovery attempts, the operation moves to manual review.
- Legacy account actions without durable progress markers are classified as `legacy_unknown`; recovery verifies or re-applies ban/unban for deactivation/reactivation, but does not infer whether a legacy password reset succeeded.

### Supabase migrations applied and verified
- `20261212103641_phase_53_member_account_action_recovery`
- `20261212103739_phase_53_member_account_recovery_worker`
- `20261212103959_phase_53_expired_recovery_lease_reclaim`

Live checks confirm the recovery columns, two lifecycle triggers, recovery index, all five service-only RPCs and their grants. `authenticated` cannot execute any recovery RPC; `service_role` can. The stale-action discovery query currently returns zero rows because no account-action test records exist in the development project. No real Auth user or tenant was created for testing.

### Verification
- Full test suite: **369 passed, 0 failed, 1 skipped**. The skipped Certificate of Origin benchmark still requires the external benchmark PDF.
- `npm run check`: passed.
- Supabase security/performance/health checks: the only reported warning remains **Leaked Password Protection Disabled**. Enable it in Supabase Dashboard → Authentication → Security and Protection before creating pilot accounts.
- The npm registry timed out during dependency installation; no dependency was added and no lockfile was fabricated.

### Remaining boundary
- The worker code is included but has not been deployed to Render; automatic recovery will run only after the updated worker is deployed.
- Real Auth create/ban/unban/password-reset flows still require a controlled test account. The current dev project contains no account-action rows.
- Phase 54 remains two-tenant isolation verification across database, API, Storage, signed URLs, workers, reports, audit history and exports.
