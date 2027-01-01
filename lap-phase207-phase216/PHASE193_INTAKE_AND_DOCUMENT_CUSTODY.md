# Phase 193 — Intake and Original-Document Custody

## Source outcome
The intake pipeline already records provider events with tenant-scoped idempotency and correlation IDs, queues bounded processing jobs, and defers job completion until stored originals, scan checks, intake receipts and document materialization are complete. Manual uploads authenticate and check active tenant membership before reading a large request body; the route caps per-file size and in-flight concurrency. Document scan records verify the supplied bytes against SHA-256 before recording the scan. A clean scan is released through a dedicated database RPC; infected, unsupported or scanner-error outcomes create quarantine exceptions and remain blocked.

## Safety invariants

- Preserve original bytes and content hashes; corrections create later revisions, not rewritten originals.
- Never process a file unless its persisted scan state is clean and the version is released.
- Scanner errors and unsupported files fail closed.
- Keep storage private and tenant-prefixed; never expose raw object keys as public URLs.
- Provider retries must be idempotent and must not create duplicate shipments/documents.

## Verification

- `test/document-security.test.mjs`
- `test/provider-intake.test.mjs`
- `test/tenant-intake-inbox.test.mjs`
- `test/phases-59-to-71-core.test.mjs`
- `test/phase-102-manual-upload-handoff.test.mjs`

## Remaining acceptance

Connect the configured scanner and private storage in a non-production environment. Test clean, infected, timeout, unsupported, storage outage, duplicate provider event, webhook replay, interrupted upload, large-file boundary and recovery after worker restart. Confirm immutable object retention and successful restore from backup.
