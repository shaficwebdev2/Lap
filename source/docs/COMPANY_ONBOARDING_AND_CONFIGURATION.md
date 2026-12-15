# Company onboarding and operational configuration

Phase 35 adds a tenant-scoped operational profile and an evidence-backed onboarding checklist. It does not create a separate codebase or database schema per company.

## Access model

- The platform administrator creates the tenant and its first company administrator directly through the platform onboarding endpoint, entering the email and an initial password.
- The company administrator creates employees directly through **Add User** and manually hands over the credentials. No invitation email or invitation-acceptance flow is used.
- Company configuration endpoints require an active tenant membership and `company.settings.manage`.
- The new permission is granted to the `company_admin` role only by this migration. The service role is used only server-side after the requester's permission is checked.
- Browser code never receives the Supabase service-role key.
- Operational-profile and onboarding tables have RLS enabled. Authenticated users receive read-only access for active tenant memberships; writes are performed through guarded server-side RPCs.

## Operational profile

`GET /api/v1/tenants/:tenantId/company-configuration` returns the company's operational profile, onboarding steps, step order and a completion summary.

`PUT /api/v1/tenants/:tenantId/company-configuration` accepts a `profile` object with:

- `legal_name`
- `country_code` (two uppercase ISO-style letters)
- `timezone`
- `preferred_language` (currently English only: `en`)
- `base_currency` (three uppercase currency letters)
- `weight_unit` (`kg`, `tonne`, `lb`)
- `volume_unit` (`cbm`, `m3`, `ft3`)
- `supported_document_types` (allowlisted V1 document types)
- `supported_bill_types` (`master`, `house`)

The API validates input before calling `review_save_tenant_operational_profile`. The database RPC checks tenant permission again, updates the row transactionally and records an audit event. New tenants receive default operational-profile and onboarding-step rows from a database trigger; existing tenants are backfilled by the migration.

## Onboarding checklist

Steps are ordered and stored per tenant:

1. `company_details`
2. `users_and_roles`
3. `document_intake`
4. `output_formats`
5. `sample_validation`
6. `customer_acceptance`

`PATCH /api/v1/tenants/:tenantId/onboarding/:stepCode` accepts `in_progress` or `completed` (and the workflow's `pending` / `blocked` states). A completion requires a 10–500 character evidence summary. A blocked step also requires a 10–500 character blocker explanation; it remains incomplete until the blocker is resolved. The database prevents completing a step while an earlier step is incomplete.

Additional database guards:

- `company_details` requires a saved legal company name.
- `users_and_roles` requires an active company administrator membership.
- `document_intake` requires at least one uploaded company document or an active intake integration.
- `output_formats` cannot be completed until the tenant has at least one published output profile.
- `sample_validation` cannot be completed until the tenant has at least one generated output.
- `customer_acceptance` requires the preceding steps and a recorded evidence summary.

Evidence summaries are operator-entered attestations, not cryptographic customer signatures or independent third-party verification. The company must still confirm the generated files against its actual receiving system before production use.

## Output-format history and rollback

The existing output profile editor now accepts arbitrary stable target-system identifiers rather than only `generic` and `asycuda_world`. This supports separate profiles for systems such as a customer's ERP, accounting package or internal spreadsheet export.

The output profile list is paginated by descending tenant version. The dashboard loads up to 1,000 historical versions; the API accepts `before_version` for further pages. Versions remain immutable. Selecting an older version and choosing **Restore selected version as new active version** clones its configuration through the existing versioned save RPC, creating a new published version. It does not rewrite prior outputs; each output retains its original profile ID and version provenance.

This phase does not yet implement a separate change-request approval queue, scheduled effective dates, two-person publication approval or automated semantic diff of every nested mapping rule. Direct publication remains protected by the existing `outputs.manage_profile` permission and database RPC. Those are explicit next-phase requirements, not capabilities to assume are already present.

## Important operating limitations

- This is a V1 company-configuration foundation, not proof of successful live onboarding. Real onboarding still requires real company documents, receiving-system templates, role checks and company acceptance tests.
- A generated output row is a prerequisite for the sample-validation checklist step, but the operator's evidence summary must state what was actually compared and accepted. The database does not independently inspect a customer's external receiving system.
- The system remains English-only.
- Uganda ASYCUDA compatibility must not be claimed until the client supplies accepted Uganda XML examples and the complete matching XSD bundle and the mapping passes those fixtures.
- The Phase 35–37 migrations are applied to the connected development Supabase project and verified. Production rollout still requires the separate backup/reconciliation gates. Do not use `supabase db reset` on this project because the earliest historical migration bodies are incomplete in the repository.

## Independent format-change approval (Phase 36)

Profile publication now uses a separate request/decision workflow:

1. Save a profile as an immutable draft. The save endpoint rejects direct publication.
2. Submit that exact draft with a business reason and the active base-profile ID (or `null` for first publication).
3. A different company administrator reviews the request. The requester cannot approve their own request.
4. Approval verifies the draft still belongs to the tenant and exact profile scope, verifies the active base version has not changed, and atomically clones the draft into a new active/published version while recording the decision and audit event.
5. Rejection records the review reason and leaves the active profile untouched.

Only one submitted change request may exist for a given tenant + target system + message type + profile key. Stale requests cannot publish over a newer active version. Historical profiles and generated outputs are retained. Restoring a historical version creates a draft and submits it through the same independent approval path.

Endpoints:

- `GET /api/v1/tenants/:tenantId/output-profile/change-requests`
- `POST /api/v1/tenants/:tenantId/output-profile/change-requests`
- `PATCH /api/v1/tenants/:tenantId/output-profile/change-requests/:requestId/decision`

There are no scheduled effective dates yet. Approval takes effect immediately. The approval role is granted to `company_admin`; a company therefore needs a second authorized administrator to approve a change submitted by its first administrator. Company administrators can directly create another employee and appoint that employee as `company_admin` through **Add User**. This deliberate separation prevents self-approval.

## Pre-publication sample preview (Phase 37)

A draft must pass a preview before it can be submitted for approval. The dashboard lets the administrator select a representative current shipment revision and preview the exact selected profile draft.

- CSV previews use the draft's configured column mapping and required-field rules.
- XML previews generate the mapped XML and validate it against the stored XSD or complete XSD bundle with network access disabled.
- Previews do not create shipment outputs, change shipment status, or write preview content to storage.
- The database records only tenant/profile/shipment/revision IDs, output type, output SHA-256, schema-validation state, pass/fail, a bounded error code and actor/time.
- A successful preview is tied to the exact immutable profile ID and the shipment's current revision. Editing the mapping creates a new profile version and requires a new preview. The database also rechecks freshness at approval time and records the exact preview run used for publication.
- A preview expires for approval purposes after 14 days. If the shipment revision changes, the old preview no longer qualifies.
- Failed previews are recorded and cannot satisfy the approval prerequisite.

`POST /api/v1/tenants/:tenantId/output-profile/preview` accepts `profile_id` and `shipment_id`. The preview is a representative test, not proof that every possible document or every receiving-system edge case has been covered. Client acceptance and production monitoring remain required.

## Explicit V1 limits still requiring implementation or real-company validation

The workflow above is implemented as a foundation, but it is not a claim that every real-world customer format is already supported:

- The current CSV generator is one row per shipment, comma-delimited, UTF-8, CRLF. Nested arrays are serialized into one cell. It does not yet support line-item row expansion, multiple CSV files, locale-specific date/number formatting, alternate delimiters or custom encodings.
- XML output is currently the ASYCUDA World message family (`awmds`, `awbolds`, `sad`). A generic XML dialect for unrelated ERP/customs products is not yet implemented.
- The company operational profile stores supported document types, units, timezone and currency, but these settings are not yet enforced throughout every extraction, validation and transformation module.
- The version comparison currently reports changed nested mapping/value paths; there is not yet a full golden-file side-by-side comparison with client-approved expected outputs.
- Preview tests one selected shipment at a time. Batch regression testing across representative shipment/document combinations remains to be built.
- Approval is immediate; scheduled effective dates are not supported yet.
- The checklist's final customer-acceptance step records a company administrator's evidence summary. It is not a signed customer acceptance document or cryptographic signature.
- The Phase 35–37 database migrations are applied to the connected development Supabase project and verified.
- No live company has completed the full onboarding/format-change/rollback scenario yet. Automated tests are code-level tests, not a substitute for live integration, concurrency, security and customer acceptance testing.

These are explicit follow-on items for the next hardening phases. We should collect actual company templates and expected files before deciding the exact CSV formatting extensions or adding generic XML dialects.
