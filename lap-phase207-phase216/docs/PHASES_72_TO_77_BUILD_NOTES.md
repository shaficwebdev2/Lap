# Logistics automation — Phases 72–77: platform-admin-managed company output formats

## Ownership and operating model

Company output-format onboarding is performed by the platform administrator. The logistics company supplies its sample ASYCUDA XML, CSV template, and the complete XSD/schema bundle and any required reference lists. The platform administrator creates the sample collection, uploads and inspects the files (including a CSV sample with a header row), reviews mapping proposals, configures both output profiles and the XSD bundle before publishing either format, previews them against an actual current shipment revision, and publishes them. Company users do not configure or publish output formats.

## Phase 72 — sample intake, malware scanning and structural analysis

- Reuses the tenant-scoped platform-admin sample collection and private `format-samples` bucket.
- Before structural analysis, pending samples are scanned with the configured private ClamAV endpoint. A missing scanner, timeout, error or infected result fails closed; the sample cannot become profile evidence.
- Sample SHA-256 is verified against stored bytes before scanning/analysis.
- CSV analysis records ordered headers, delimiter (comma, semicolon, tab, pipe), CRLF/LF, UTF-8/BOM, row consistency, duplicate headers and observed column types. These are hints only; the first row is explicitly treated as a header assumption requiring human confirmation.
- XML analysis records root, namespaced element paths, element sequence, parent-child order, namespace prefixes/URIs and observed attribute names. It does not claim semantic correctness or extract business values.
- Structural reports are separate from field mappings and do not approve or publish anything.

## Phase 73 — canonical mapping review

- Existing exact-normalized-label proposals are surfaced to the platform administrator. Ambiguous matches and duplicate targets remain conflicts; unknown labels remain unmapped.
- The default CSV profile key and default key for each ASYCUDA message type are `default`, so the existing production generation routes resolve the onboarding profiles without requiring company staff to supply a special key. CSV draft creation requires the configured output headers to match the sample header labels and order exactly, and every column's required/optional decision must be explicitly set. XML nodes likewise require an explicit required/optional decision. Duplicate headers and inconsistent sample rows block draft creation.
- CSV exact-label suggestions can prefill an editable column mapping; the administrator must review it and manually resolve unmatched fields.
- XML mapping is declarative. Before saving, its root, child element names/order and sample namespace URIs must match the analyzed XML structure. No executable code, arbitrary XPath, network lookups or automatic guessing is allowed.
- Every selected evidence sample must belong to the same tenant and onboarding session, have a verified hash, a clean malware scan and a completed structural analysis.

## Phase 74 — ASYCUDA XML profile and schema contract

- Platform admin uploads a complete bounded XSD bundle. The bundle validator resolves only local includes/imports, rejects remote references, DTDs, path traversal, missing dependencies and oversized inputs, and validates offline with network disabled.
- Root XSD and every dependency are stored privately using content-addressed tenant-scoped keys. A manifest pins relative paths, sizes and SHA-256 hashes.
- XML mapping supports deterministic element order, namespaces, attributes, required fields, repeating arrays, conditions, constants/defaults, exact code-list lookup and allow-listed date/decimal/string transforms.
- Missing fields, unmapped code values, invalid dates/decimals, unbound namespaces and schema failures block generation. No ASYCUDA submission is performed.

## Phase 75 — customer CSV profile

- CSV profiles pin the exact sample headers and order, canonical field paths, required flags and formatting options.
- Supported formatting: comma/semicolon/tab/pipe delimiter, CRLF/LF, UTF-8 or UTF-8 BOM, optional header row, quote-all, date format, decimal separator and optional one-row-per-item expansion for line items/containers.
- Formula neutralization remains enabled to prevent spreadsheet formula injection. Required missing values block generation.
- A shipment is emitted as the existing deterministic row layout; the profile does not silently invent values.

## Phase 76 — preview and validation

- A draft can be previewed only against a shipment and its current canonical revision in that same tenant.
- XML previews are validated against the exact pinned XSD bundle with network disabled. CSV previews use the pinned layout/options.
- Preview records bind the profile draft, shipment, current revision, output type, hash, schema-validation result, actor and time. Failed previews are recorded with bounded error codes.
- A stale revision cannot satisfy the publication gate. A successful preview expires for publication after 14 days or when the shipment revision changes.

## Phase 77 — publication, versioning and production use

- Platform-admin-only service-role RPCs create immutable drafts, record preview outcomes and publish a cloned immutable profile version.
- Publication requires a recent successful preview against the current shipment revision. It atomically deactivates the previous profile in the same tenant/target/message/profile scope and activates the new published version.
- The CSV and XML profiles can be configured and published separately within one onboarding session. The session is marked published only after it has both an active CSV profile and an active XML profile.
- XSD bundle upload is also audited with the onboarding session, actor, reason, bundle digest, file count and byte count.
- Audit events record sample scanning, draft creation, preview success/failure and publication, with actor, reason and evidence hashes.
- Existing output generation resolves only active published tenant profiles and pins the profile/schema versions into output provenance. The system still generates downloadable files only; it never submits to ASYCUDA.

## Release gates / external inputs

- The new migration is source-only and has not been applied to Supabase. Review it against the current live migration history, back up the development database, then apply it through the approved migration workflow.
- `CLAMAV_HOST` must point to the private scanner endpoint before platform sample analysis can mark any sample clean. Scanner absence is an intentional fail-closed condition.
- Each company must provide genuine output samples (the CSV sample must include a header row) and the complete XSD bundle for the exact ASYCUDA version/message type. A sample XML alone is not proof that URA/ASYCUDA will accept generated output.
- At least one representative processed shipment revision is required for a profile preview. If no shipment exists yet, the profile remains a draft and cannot be published.
- No real Uganda ASYCUDA acceptance, OCR benchmark, production deployment, 99% accuracy claim or live submission is certified by these phases.
