# Phase 8 — Intake and Integration Audit Across Both Workspaces

Date: 15 December 2026

## Scope

Reviewed company integration UI/API, platform integration controls, Gmail/Microsoft Graph/Meta WhatsApp webhook boundaries, durable intake worker, scanner adapter and existing provider/worker tests. Earlier Phase 136 and Phase 137 reports were treated as source evidence and rechecked against the current files.

## Company workspace

- Company integration controls call tenant-scoped `/api/v1/tenants/:tenantId/integrations` APIs.
- Integration listing/creation is permission-gated (`integrations.manage`) server-side.
- Credentials are encrypted at rest; API responses expose connection metadata, not tokens/secrets.
- Gmail and Microsoft OAuth are separate consent flows; the UI does not ask users to paste mailbox passwords.
- WhatsApp/provider credentials are accepted only through the protected company integration API.
- Notification routes/reminders are opt-in and require an active configured provider; the UI explains that provider delivery status is not guaranteed by a saved connection.

## Private platform-owner workspace

- The platform Integrations page intentionally does not provide a global bypass to company credentials. It reports that credentials are never displayed and that company integrations remain tenant-scoped.
- Infrastructure secrets, encryption keys, webhook secrets, scanner endpoints and worker controls remain server-managed rather than editable browser fields.
- Platform owner can observe/configure allowed platform controls, but tenant mailbox/WhatsApp credentials are not exposed across tenants.

## Intake and scanning controls confirmed

- Gmail/Graph/Meta provider handlers are mounted separately and webhook verification is retained (Meta signature validation).
- Provider-originated work is registered durably and processed asynchronously by leased worker jobs.
- Worker resolves credentials server-side and binds integration/event/attachment lookups to the same tenant.
- The default Render Blueprint does not provision a paid worker automatically.
- `REQUIRE_DOCUMENT_SECURITY_SCAN` defaults to enabled in the worker entry point. Missing scanner configuration produces `MALWARE_SCANNER_NOT_CONFIGURED`; it is not treated as a clean scan.
- ClamAV scanning uses a private adapter and bounded scanning protocol. The scan record is bound to the document version and digest before OCR is allowed.

## Regression tests added

`test/phase-143-intake-integration-dual-workspace.test.mjs` adds three checks for tenant-scoped company integration APIs, no platform-wide credential exposure, webhook/provider and scanner-required worker boundaries.

## External tests still required

- Real Gmail OAuth + mailbox push/history sync and attachment retrieval.
- Real Microsoft Graph consent/subscription/renewal and attachment retrieval.
- Real Meta WhatsApp signature, inbound message and media retrieval.
- Private ClamAV service reachability plus clean-file and EICAR-positive acceptance.
- Live deployed worker, queue concurrency, crash/retry and receipt recovery.
- Authenticated browser workflows for both workspaces and two-tenant negative isolation.

No provider credential, webhook, worker, scanner, paid resource, database, Storage object, Render service or GitHub repository was changed. No live test or deployment was performed.

## Status

**Phase 8 source audit and contract checks complete.** External provider/worker/scanner acceptance remains open. The product must remain fail-closed until those tests pass.
