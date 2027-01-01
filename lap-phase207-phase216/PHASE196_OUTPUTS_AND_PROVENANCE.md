# Phase 196 — Output Generation and Provenance

## Source outcome
CSV generation is permission-gated and tied to an approved shipment revision. XML generation is blocked unless an active tenant output profile and schema are present. Stored XSD files and dependency bundles are checked against SHA-256 manifests, local validation runs with network access disabled, and output records bind revision, approval, profile/generator versions and schema digests. Output downloads are permission-gated, tenant-scoped and time-limited.

## Safety boundary

A syntactically valid XML document is not proof that Uganda Customs/ASYCUDA accepts it. No automatic customs submission is enabled in V1. Do not activate a Uganda XML profile from a generic sample or a guessed message type.

## Verification

- `test/output-generation.test.mjs`
- `test/output-provenance.test.mjs`
- `test/xsd-validator.test.mjs`
- `test/xsd-bundle-output-generation.test.mjs`
- `test/output-api.test.mjs`

## Remaining acceptance

Obtain the exact Uganda declaration/message type, an accepted reference declaration, matching XSD and imports, code lists, field dictionary and qualified mapping review. Obtain each pilot customer's CSV template and run golden accepted/rejected fixtures. Verify downloaded bytes against recorded hashes and prove old outputs remain traceable after profile changes.
