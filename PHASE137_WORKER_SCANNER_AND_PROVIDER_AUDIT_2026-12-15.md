# Phase 137 — Worker, Scanner and Provider Integration Audit

Date: 15 December 2026  
Baseline: Phase 136 operational-workflow source archive.  
Scope: background worker lifecycle, durable queue processing, ClamAV adapter, OCR provider configuration, Gmail, Microsoft Graph and WhatsApp integration boundaries.

## 1. What was inspected

- `src/worker.mjs` and all queue batch entry points.
- `src/services/intake-worker.mjs`, `document-processing-worker.mjs`, `notification-outbox-worker.mjs`, `demo-processing-worker.mjs`, reminder scheduling and account-recovery worker paths.
- `src/providers/clamav-scanner.mjs`, `file-scanner.mjs`, `bounded-fetch.mjs`, Meta and Google/Microsoft provider clients.
- `src/document-processing/google-document-ai.mjs` and OCR provider adapter.
- `.env.example`, `render.yaml`, `Dockerfile`, release preflight and provider-specific tests.

## 2. Existing implementation verified in source

- Worker queue claims use bounded batch sizes and lease ownership; long-running document work has heartbeat/lease-loss checks.
- The default worker requires a configured malware scanner. Demo processing is disabled unless explicitly enabled.
- ClamAV uses the private TCP service boundary and bounded INSTREAM scanning; scanner timeout, unavailable and malformed responses are treated as errors, not clean results.
- Original document SHA-256 is verified before scan records are persisted; clean release is tied to the matching document version/hash.
- Gmail and Graph downloads use allowlisted HTTPS hosts, bounded response sizes and redirect rejection through the shared bounded-fetch adapter.
- Meta webhook signatures are verified before intake registration; media download uses provider metadata and constrained host allowlists.
- Provider credentials are encrypted at rest and resolved server-side; provider payloads and secrets are not written to worker logs.
- Gmail history pagination persists cursor progress and yields long-running jobs rather than monopolizing a worker lease.
- Render Blueprint intentionally excludes the paid worker to avoid accidental recurring cost before explicit approval.

## 3. Additional fail-closed test added

Added `test/phase-137-worker-fail-closed.test.mjs`.

It exercises the real attachment-ingest worker service with scanner configuration missing and asserts that:

- The job is dead-lettered with `MALWARE_SCANNER_NOT_CONFIGURED` after the configured single attempt.
- Provider credentials are not resolved and no attachment download occurs.
- `materialize_documents_for_inbound_event` is never called.

This directly protects the default scanner-required production posture.

## 4. External worker/provider requirements — not fabricated

This source archive cannot provision or configure external services. The following remain open until explicitly supplied and tested:

- A private ClamAV-compatible service reachable only over the Render private network, plus a real EICAR-positive and clean-file acceptance test.
- A separately deployed worker service with approved instance/cost settings and the required Supabase, encryption, scanner and OCR configuration.
- Google Document AI processor ID, region and service-account credential, followed by a labelled Uganda document benchmark.
- Gmail OAuth client, authorized mailbox, Pub/Sub topic/audience/service identity and verified push delivery.
- Microsoft Entra application, tenant consent, Graph webhook URL and verified subscription renewal/notifications.
- Meta app secret, webhook verification token, WhatsApp Business Account/phone setup and authorized media test.

The worker is not added to the default Render Blueprint, and no paid service is provisioned. `REQUIRE_DOCUMENT_SECURITY_SCAN` must remain enabled; do not bypass it to make uploads appear to work.

## 5. Verification and limits

- Full test suite and source syntax check are recorded in the delivery manifest.
- No real provider credentials were read or added.
- No external scanner connection, OCR request, provider webhook, worker deployment or live queue execution was performed.
- This is source-level readiness and regression protection, not live provider certification.

## Status

**Phase 137 source worker/scanner/provider audit complete. Live worker deployment, scanner acceptance and real provider journeys remain external release gates.**
