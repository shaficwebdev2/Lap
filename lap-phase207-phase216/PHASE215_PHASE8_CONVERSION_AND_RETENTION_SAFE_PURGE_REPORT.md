# Phase 215 — Phase 8 Conversion and Retention-Safe Purge

## Conversion

- Replaced the demo conversion UI's typed owner UUID with an email field for an existing confirmed Auth owner account.
- Added a service-role-only `platform_convert_demo_prospect_by_email` wrapper that resolves the confirmed, non-deleted owner account and delegates to the transactional conversion function.
- Conversion creates a fresh pending tenant, applies Uganda defaults and a manual-upload intake preference, records the conversion and sets `converted_tenant_id` in the same transaction.
- The existing owner account is reused. Its temporary-password flag is cleared and audited because this conversion path does not issue a temporary password.
- Demo documents, extracted values, output profiles and provider credentials are never transferred.

## Retention-safe purge

- Added a dry-run manifest RPC that reports counts and blockers without exposing storage keys to the browser.
- Purge is blocked by legal hold, active unexpired consent, or a workspace that is not paused, closed or expired.
- Permanent deletion requires the exact company name and a reason of 10–500 characters.
- A short database purge lease is acquired before storage deletion. Legal-hold changes are rejected while that lease is active, closing the race between the dry-run and object removal. The API lists each object in the private bucket, removes existing original/page/XSD objects idempotently, and only then calls the final database transaction.
- The final database function re-locks the workspace, verifies the unexpired purge lease, rechecks consent/legal-hold/status, verifies the manifest digest and deletes children in explicit foreign-key-safe order.
- The purge removes original document metadata, page previews, processing jobs/runs and extracted payloads, human decisions, output profiles, output preview content, document events and detailed workspace events.
- It retains the workspace tombstone, consent history, conversion history, aggregate usage and one minimal purge-audit record. Legal holds are never bypassed.

## Consent after withdrawal

- Document lists become metadata-only and redact filenames and hashes after consent or workspace access becomes inactive.
- Review pages, signed document previews, processing and output downloads remain blocked.
- A purged workspace does not recreate detailed workspace events when its empty document list is viewed.

## Verification

- Purge API tests cover dry-run redaction, storage-before-database ordering, idempotent missing-object handling, legal-hold blocking and typed-company-name confirmation.
- Static database tests cover child-first deletion and retained audit/history.
- Conversion tests cover email-based owner resolution, default onboarding profile and clearing the temporary-password lock for the existing confirmed owner.
- The full synthetic PostgreSQL journey has been authored for CI but has not yet been executed locally; no live Supabase migration was applied.
