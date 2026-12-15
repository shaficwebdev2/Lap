# Phase 25 implementation note — 2026-12-09

## Objective
Allow a tenant to configure independent output profiles for different target systems and message types without one published profile disabling another.

## Changes
- `tenant_output_profiles` gains `target_system`, `message_type`, and `profile_key` with conservative format checks. Existing records receive `generic/custom/default`.
- The active-profile uniqueness key is now tenant + target system + message type + profile key. Version uniqueness is scoped the same way; the RPC still allocates monotonically increasing tenant versions under a tenant-row lock to preserve compatibility with historical numbering.
- `review_save_output_profile_v2` validates scope, checks `outputs.manage_profile`, creates a new immutable version, switches only the matching profile scope on publish, and writes an audit event. It is executable only by `service_role`.
- The profile editor can choose Generic / client CSV or ASYCUDA World and the AWMDS, AWBOLDS or SAD message type. It lists historical versions within the selected profile scope.
- XML generation requires an explicit supported message type and loads only the published ASYCUDA World profile for that message type and profile key. The XML generation API remains gated by the existing shipment approval/current-revision validation checks.

## Deliberate limits
- This is not a claim that any supplied mapping is Uganda-compatible.
- The UI still edits declarative mapping JSON; guided field selection, namespace introspection, conditional/repeating nested mapping wizard, code-list transforms and sample preview are not implemented yet.
- XSD upload still accepts one self-contained schema file. Imports/includes are not supported as a bundle yet. The existing validator uses `xmllint --nonet`; do not relax network restrictions to make a remote schema import work.
- Generated output records currently store profile version, not a complete immutable profile ID + schema-bundle digest reference. That must be added before production publishing so historical outputs can be traced to the exact contract.
- No production XML submission is implemented; V1 remains approved-shipment XML/CSV generation and download only.

## Verification
- `npm test`: 175/175 passed with the supplied benchmark dataset restored in the expected local test path.
- `npm run check`: passed.
- `node --check public/review.js`: passed.
- SQL migration was applied to the development Supabase project. Live verification confirmed the three new non-null columns and defaults, the active/version scope indexes, migration history version `20261209053920`, and function privileges (`anon=false`, `authenticated=false`, `service_role=true`). The table still has zero profiles, so a real authenticated save/publish test is pending.

## Next
Phase 26 should implement a schema bundle manifest and tenant-scoped immutable schema objects, safe local include/import resolution (rejecting traversal, symlinks and network references), mapping transforms from a fixed allowlist, profile/schema hash pinning on generated outputs, and a test/preview/publish/rollback workflow. Do not enable a Uganda production profile until a real accepted Uganda sample and complete matching schema bundle are supplied.
