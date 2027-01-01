# Phase 30 — notification outbox dispatcher

## Implemented
- Tenant-private notification route table with email or WhatsApp channel configuration.
- `service_role`-only route save and outbox claim/complete/fail RPCs.
- `FOR UPDATE SKIP LOCKED` leasing, retry scheduling, dead-letter behavior and provider message ID tracking.
- Gmail MIME, Microsoft Graph sendMail and Meta WhatsApp approved-template adapters.
- Review UI route settings and background worker dispatch.
- Email route enablement checks the connected integration's actual send scope.

## Verification
- Unit tests cover provider payloads, send-scope gating, successful delivery, failed delivery/retry and route management.
- Live Supabase migration `20261209064623` applied.
- Route table RLS enabled; anon/authenticated SELECT grants absent.
- Route/outbox RPCs execute only for `service_role`.
- Supabase security/performance/health checks clean after the phase.

## Operational limits
- No tenant integration, recipient or route was configured in development; no external message was sent.
- Delivery is at-least-once. A timeout after provider acceptance can cause a duplicate on retry.
- WhatsApp requires an approved Meta template with exactly two body parameters in this order: shipment reference, requested information.
