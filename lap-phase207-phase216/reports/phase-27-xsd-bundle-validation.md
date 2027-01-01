# Phase 27 — Multi-file XSD bundle validation and provenance

## Delivered in this build

- Multi-file bundle upload endpoint: `POST /api/v1/tenants/{tenant_uuid}/output-profile/xsd-bundle`.
- Strict JSON/base64 input validation and bounded file count, per-file size, aggregate size and request size.
- Relative local XSD include/import dependency checks; rejects external references, traversal, duplicate paths, DTD/entity declarations and invalid XSD paths.
- Private immutable storage for root schema, dependencies and canonical manifest. Root schema retains the Phase 26 content-addressed key convention.
- Profile metadata stores the manifest object key through `review_save_output_profile_v3`.
- XML generation reloads the manifest and all files, checks tenant scope, path, file size, SHA-256, aggregate size and canonical bundle digest, then validates against the complete bundle.
- Output provenance stores both root schema digest and bundle digest through `review_record_generated_output_v3`. Phase 26 XML RPC is updated to fail closed for multi-file profiles.
- Output profile UI supports folder selection and explicit root schema path.

## Limits and remaining verification

- 50 schema files maximum; 5 MiB per file; 20 MiB total bundle; 28 MiB JSON request cap.
- The production validator is `xmllint --nonet`; local automated tests mock the subprocess. Run the Docker integration test before production.
- The included migration is not yet applied to the live Supabase project.
- No live client/URA XSD bundle or accepted Uganda ASYCUDA XML has been supplied, so Uganda message compatibility remains unverified.
- Bundle objects are content-addressed and immutable. A failed partial upload may leave unreferenced objects; a later retention-safe garbage collector should remove only objects proven unreferenced.

## Verification

- `npm test`: 193 passed, 0 failed.
- `node --check` for the changed JavaScript modules and browser script: passed.
- ZIP integrity check is performed at packaging.
