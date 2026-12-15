# Phase 51 — Direct company account lifecycle

**Date:** 12 December 2026  
**Baseline:** Phase 50 codebase, connected development Supabase project  
**Database migration applied:** `20261212095738_phase_51_direct_account_lifecycle`

## Scope completed

- Replaced invitation-based onboarding with direct Supabase Auth account creation.
- Platform administrator creates a company and its first active company administrator in one audited database transaction after the Auth account is created.
- Company administrator uses **Add User** to create an employee with email and an administrator-chosen initial password.
- Employee defaults to `operations_manager`, which grants the agreed operational permissions (shipment/document access, corrections, conflict resolution, approval, and XML/CSV generation/download) but does not grant user-management or company-configuration permissions.
- Company administrator can optionally appoint an additional company administrator.
- Existing Auth emails are rejected instead of silently linking a shared identity. Shared identities remain disabled until a separate tenant-switching/isolation decision is approved.
- Deactivation changes membership to `revoked`, deletes Auth refresh-session records, and bans the Auth user for 100 years through the Auth Admin API. The last active company administrator cannot be deactivated.
- Reactivation removes the Auth ban and restores the membership only after the Auth operation succeeds. Old sessions are not restored.
- Password reset is company-administrator-controlled. The account is temporarily banned before the password is replaced, then unbanned only after the password update succeeds. If the ban cannot be set, password reset stops; if the password update or unban fails, the account remains blocked. New passwords are sent only to Supabase Auth Admin API; the reset is not stored in application tables or audit metadata.
- Account lifecycle actions use a server-only action ledger and append-only audit events with actor, target, reason, outcome, and timestamps.
- Ordinary self-service password changes, invite acceptance, and invitation routes were removed from the application.
- Legacy invite/accept RPCs were dropped. Membership status no longer accepts `invited`.

## Supabase verification

- Phase 51 migration is recorded in live migration history.
- All four new RPCs exist and are executable by `service_role`; `authenticated` cannot execute them directly.
- `tenant_member_account_actions` has RLS enabled and no ordinary authenticated table access.
- `tenant_memberships_status_check` now permits only `active`, `suspended`, and `revoked`.
- Legacy `review_invite_tenant_member`, `review_accept_pending_tenant_memberships`, and `platform_create_tenant` RPCs no longer exist.
- No existing pending invitations were present before the migration; the membership table had zero rows at migration time.
- No Auth user, company, shipment, document, or membership was created as a live test. The connected development project remains without operational tenant data, so real Auth flows still require an authorized test account.

## Code and automated verification

- Direct account creation, additional-admin appointment, duplicate-email rejection, deactivation, reactivation, administrator password reset, failure outcomes, safe cleanup, and invitation-route removal are covered by tests.
- Full automated suite: **357 passed, 0 failed, 1 skipped** at the Phase 51 checkpoint. The skipped test still requires the external Certificate of Origin benchmark file.
- `npm run check`: passed.

## Important limitations and remaining controls

- A crash between the Auth Admin API call and the final account-action RPC can leave an action in `started`; the start event and account-action row are retained, but a dedicated stale-action reconciliation/operations view is still required.
- Auth bans, unbans, and password resets have unit/API mock coverage, not live Auth integration proof.
- A deactivation whose Auth ban call fails still revokes the company membership and refresh sessions; the API returns `MEMBER_ACCESS_REVOKED_BUT_AUTH_BAN_FAILED` so the Auth ban can be resolved by support. The employee cannot access the company while membership is revoked.
- The Supabase project still reports **Leaked Password Protection Disabled**. Enable it in Supabase Dashboard → Authentication → Security and Protection before pilot use.
- Do not treat this phase as production-ready. Tenant-isolation tests, browser E2E, provider live tests, malware scanning, OCR benchmark, load/failure testing, backup/restore drills, and clean-install bootstrap remain outstanding.
