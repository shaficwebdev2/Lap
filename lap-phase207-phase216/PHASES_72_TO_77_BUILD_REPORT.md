# Build report — Phases 72–77

## Result
Implemented the platform-admin-controlled company-specific XML and CSV output onboarding flow on top of the verified Phase 71 source archive.

## Included
- Platform-admin dashboard controls to collect, inspect, map, preview and publish per-company output formats.
- Fail-closed ClamAV scan requirement for sample analysis, with SHA-256 verification and scan audit records.
- CSV structural analysis: ordered headers, delimiter, line endings, UTF-8/BOM, duplicate/inconsistent row checks, and exact-label mapping suggestions.
- XML structural analysis: root, namespaces, namespace declaration locations, element paths, ordered child structure and exact-label mapping suggestions.
- CSV profile validation against the sample's exact header names/order, delimiter, line ending and encoding; explicit header-row confirmation and explicit required/optional decisions.
- XML mapping skeleton suggestions that preserve sample root/child order/namespaces; explicit required/optional decisions; deterministic mappings, repeat rules, code lookups and allow-listed date/decimal transforms.
- Private XSD bundle upload, offline validation, content-addressed storage, SHA-256 manifest and audit event.
- Draft preview against a current tenant shipment revision; XML XSD validation; output hash and preview audit.
- Immutable profile version publication, active-profile switch, current-revision preview gate and onboarding gate requiring both active CSV and ASYCUDA XML profiles.
- CSV format options and one-row-per-item expansion; XML scalar-array repetition.
- Updated roadmap and phase notes.

## Verification
- Original Phase 71 archive ZIP integrity: passed before work began.
- Automated tests: 464 total; 463 passed; 0 failed; 1 skipped.
- `npm run check`: passed (all configured JavaScript syntax checks).
- The test suite includes unit, API, migration-contract and profile-generation tests.

## Not performed / still required
- The Phase 72–77 Supabase migration is source-only; it has **not** been applied to any database. The Supabase CLI was not available in this build environment.
- No Render deployment or paid worker was started.
- No live Supabase integration test, real customer XML/XSD acceptance test or URA/ASYCUDA submission was performed. `xmllint` was not available in the build container; the XSD validator is exercised through automated test doubles here and must be verified in the deployment image where the XML validator is installed.
- `CLAMAV_HOST` was not configured in this build environment. Configure the private ClamAV endpoint before sample files can be scanned and analyzed. The workflow intentionally fails closed if it is absent or unavailable.
- Obtain each company's matching XML sample, headered CSV template and complete XSD bundle for the exact ASYCUDA version/message type. If the official XSD or required code lists are unavailable, keep the XML profile in draft; a single sample XML is not proof of schema acceptance.
- Process at least one representative shipment to a current canonical revision before preview and publication. Drafts cannot be published without a successful preview.
- Apply the migration to the development database only after reviewing the migration order and taking a backup. Do not apply it directly to production.

## Important safety behaviour
- Sample analysis suggestions are not auto-approved.
- Unmatched/conflicting fields require manual resolution.
- Missing required values, unresolved code mappings, invalid dates/numbers, stale revisions and XSD validation failures block preview/publication.
- Platform admin performs format onboarding; company users cannot configure profiles or complete the output-formats onboarding step.
- V1 still generates downloadable XML/CSV only; it does not submit to ASYCUDA.
