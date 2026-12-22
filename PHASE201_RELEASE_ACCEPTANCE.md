# Phase 201 — Final Release Acceptance

## Source gate

Added `npm run release:acceptance`, which runs the source syntax check and complete Node test suite, then prints the outstanding external acceptance gates. It exits non-zero if either source check fails. It deliberately does not attempt production changes or claim to validate remote services.

## Required external gates

1. Authenticated browser walkthroughs on desktop and Android for `/admin` and `/review`.
2. Two independent tenant identities; positive same-tenant and negative cross-tenant tests across API, RLS, storage, jobs, signed URLs, exports, staff and reports.
3. Live malware scanner and immutable private-storage lifecycle, including quarantine and restore.
4. Live Gmail, Microsoft Graph and Meta WhatsApp delivery, replay, renewal and revocation tests.
5. Worker crash/lease-expiry/retry/dead-letter/replay and graceful-shutdown exercises.
6. Held-out document benchmark with independently verified labels; report field-level accuracy and calibration without overstating certainty.
7. Accepted Uganda ASYCUDA declaration type, matching schema bundle, code lists, accepted sample and qualified mapping review; actual client CSV templates.
8. Database/object-storage backup restoration and production rollback rehearsal.

## Release decision

Source acceptance is necessary but not sufficient. Until all applicable external gates are evidenced, classify the build as **source-verified / production acceptance pending**. Do not market the system as 99% accurate, customs-certified or production-ready on the basis of this test run.
