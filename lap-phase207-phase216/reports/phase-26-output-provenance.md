# Phase 26 — Output provenance

## Objective

Make each generated file traceable to the exact tenant output profile, target system, message type, profile key, schema digest (XML), generator version, approved shipment revision, and file digest.

## Changes

- Adds immutable output provenance columns to `public.outputs` while preserving existing rows with generic/custom/default scope.
- Adds a reference to the exact output profile where a tenant-managed profile was used.
- Records the SHA-256 digest of the exact XSD bytes used to validate XML.
- Replaces the application write path with a permission-checked, tenant-scoped atomic RPC that checks profile scope/version/active publication and verifies that the XSD object path matches the supplied digest.
- Extends audit metadata and output list/download metadata with profile and schema provenance.
- Bumps the output generator version to `shipment-output-v1.1.0`.
- Extends the declarative XML mapping engine with safe conditions, explicit defaults, allow-listed string transforms, namespace binding checks, prototype-safe field paths, and XML 1.0 code-point validation.

## Safety properties

- Existing outputs are retained and backfilled with generic/custom/default scope values.
- XML output requires a tenant profile and a schema digest; the fallback profile is permitted only for default CSV output.
- The database verifies the profile belongs to the tenant and matches the exact scope and version at output-recording time.
- No ASYCUDA output is enabled by this phase without Uganda-specific accepted XML and matching schema evidence.
- No automatic ASYCUDA submission is introduced; output remains a generated downloadable file after human approval.
