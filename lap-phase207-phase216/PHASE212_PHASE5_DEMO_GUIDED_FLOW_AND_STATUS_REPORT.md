# Phase 212 — Phase 5 Demo Guided Flow and Processing Status

## Changes

- Added a read-only processing-status API for each demo document. It returns only job/run states, bounded error codes and consent-active status; it does not return extracted payloads or storage keys.
- Added a guided Permission → Upload → Processing → Verify → Export → Results progress strip derived from actual consent, clean uploads, processing runs, human decisions and recorded previews.
- Added a readiness strip for scanner configuration, recent worker heartbeat, demo-processing enablement, OCR provider configuration and server storage-key presence. Labels and explanatory copy explicitly state that configuration and heartbeat are not proof of end-to-end health.
- Upload is disabled in the UI when the exact prospect consent is not active or the scanner is not configured. Processing actions are disabled when demo processing is not enabled or a recent worker heartbeat is absent. Server-side fail-closed checks remain authoritative.
- Added bounded exponential-backoff polling after queueing. The UI reports queued/running/reviewable/failed states and stops polling after a bounded interval; it does not spin indefinitely.
- Added retry controls for failed/cancelled jobs and status refresh controls for queued/running jobs.

## Verification

- Processing-status API tests verify bounded status fields, no extraction payload disclosure, no idempotency key requirement for GET, and withdrawn-consent reporting.
- UI contract tests cover guided stages, readiness strip and bounded polling.
- Full suite and syntax checks are pending final package verification.
- No browser or live worker acceptance test has been performed.

## Remaining

- Android-friendly PDF page rendering and image navigation are Phase 6.
- Results presentation mode and measured workflow comparison are Phase 7.
- Consent withdrawal / immediate job cancellation is in Phase 211; retention-safe purge remains Phase 8.
