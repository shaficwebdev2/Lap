# Phase 6 — Shipment matching and cross-document reconciliation

## Scope implemented

This phase adds `src/document-processing/shipment-reconciliation.mjs`, a deterministic pure reconciliation engine. It consumes tenant-scoped document records with their document type, extracted field candidates and evidence records, and returns proposed shipment groups, exact-identifier match edges, cross-document conflicts and weak contextual suggestions.

### Strong identifiers that can create a proposed group

- Bill of Lading number, including B/L values embedded in cargo-manifest entries.
- Container number, including container values embedded in cargo-manifest entries.
- Invoice number matched against explicit invoice-reference fields.
- Delivery-order number where a second document explicitly carries the same identifier.

Only exact normalized identifiers create a proposed shipment group. Punctuation and whitespace are ignored for identifiers; no fuzzy string similarity is used for automatic grouping. Each proposed group still requires human confirmation.

### Comparison rules

Within a proposed group only, the engine compares B/L number, container references, package counts, gross weights with recognized units, consignee, shipper/exporter, vessel, voyage, loading/discharge ports, delivery destination and country of origin. Different values are returned as unresolved conflicts with document IDs and source evidence. It does not select a winner or overwrite a source value.

Weak similarities such as matching parties and vessel are shown as review suggestions only; they never create a shipment group. Alternative extraction candidates (candidate index greater than one) and fields with non-present states are excluded from automatic matching. Tenant ID is mandatory and cross-tenant linking is rejected.

## Safety boundaries

- No fuzzy or party-only auto-matching.
- No cross-document conflict claims across unrelated/unmatched documents.
- No auto-resolution of conflicting values.
- No auto-approval or output generation.
- Every result remains subject to human confirmation.
- This engine is not yet wired to a database persistence workflow or client review UI. No Supabase schema or live data was changed in this phase.

## Verification

Nine dedicated tests cover exact B/L linking, manifest nested B/L/container linking, evidence preservation, conflict scoping, tenant isolation, weak suggestions, candidate filtering, duplicate document IDs and mandatory tenant identity. The full suite passes 114 tests and `npm run check` passes.

These are deterministic logic tests, not a real-world accuracy benchmark. The supplied dataset does not provide a verified set of multi-document shipment bundles with ground-truth links and known cross-document conflicts. A client-approved, redacted bundle is still required to benchmark real shipment matching and conflict detection.
