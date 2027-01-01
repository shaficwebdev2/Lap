# Phase 26 — output provenance and XML mapping engine

## Database and audit trail

Generated outputs now retain the exact tenant output-profile ID, target system, message type, profile key, profile version, generator version and SHA-256 digest of the XSD used for XML validation. Existing output records are preserved and backfilled to generic/custom/default scope. A service-role-only atomic RPC verifies the tenant, profile scope/version, active publication state, schema object path, approval, current revision, validation run, blockers and stored output object before recording an output.

The old RPC remains as a compatibility wrapper for rolling deployments: CSV calls are upgraded to the new provenance-aware RPC; XML calls fail closed until the application uses the new API. The new and legacy RPCs are not executable by `anon` or `authenticated`.

## XML mapping runtime

The mapping language is declarative and does not execute user-supplied code. Phase 26 adds bounded conditions, repeated item conditions, explicit defaults, allow-listed text transforms, namespace binding validation, prototype-safe field access and XML 1.0 character validation. See `docs/OUTPUT_MAPPING_LANGUAGE.md` for the contract.

The XML service hashes the actual downloaded XSD bytes and compares that digest with the tenant-scoped content-addressed storage key before validation. The generated output record stores that schema digest.

## Verification

- Automated tests: 183 passed, 0 failed.
- Syntax check: passed.
- Live migration: `20261209055317 / phase_26_output_provenance`.
- Live schema: five provenance columns and scoped index present.
- RPC grants: no `anon`/`authenticated` execution; `service_role` execution only.
- Supabase security advisor: four existing intentional service-role-only RLS tables remain the only findings.

## Not certified by this phase

This does not establish Uganda ASYCUDA compatibility. The supplied sample XML/XSD files are not a verified Uganda contract, and the current uploader still accepts one self-contained XSD rather than a complete dependency bundle. XML generation remains blocked until a client/URA-accepted XML sample and matching complete schema package for the exact installation/message type are available. ASYCUDA submission remains manual/download-only in V1.
