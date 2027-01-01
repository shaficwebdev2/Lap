# Platform Owner Admin Application

- Route: `/admin` after the updated source is deployed.
- Authentication: Supabase Auth email/password; the browser keeps session tokens in page memory only.
- Bootstrap owner: server-only `PLATFORM_ADMIN_USER_IDS` allowlist.
- Registry roles: `administrator` (platform operations), `support` (own time-limited metadata-only support sessions) and `analyst` (read-only metrics, audit and policy views).
- Admin registry changes are owner-only. The user must already exist in Supabase Auth; browser profile metadata is never an authorization source.
- Settings are limited to an explicit allowlist of non-secret policy values. Render secrets, OAuth credentials, scanner endpoints and worker flags remain server-managed. Changes require a reason, create immutable history and can be rolled back as a new version.
- Support sessions expire within 60 minutes, are bound to the opener and tenant, and expose only company/onboarding/integration metadata and aggregate counts. They do not expose documents, shipment field values or tenant write operations.
- Customer shipment review remains a separate application at `/review`.

See `PHASE104_110_PLATFORM_OWNER_ADMIN_BUILD_REPORT_2026-12-14.md`, `PHASE111_113_PLATFORM_ADMIN_CONTROL_PLANE_REPORT_2026-12-14.md`, and `PHASE104_110_PLATFORM_OWNER_ADMIN_ROADMAP.md`.
