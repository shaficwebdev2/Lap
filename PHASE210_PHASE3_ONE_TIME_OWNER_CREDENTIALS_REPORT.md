# Phase 210 — Phase 3 One-Time Owner Credentials

**Scope:** Server-generated initial company-administrator password, one-time disclosure, and mandatory first password change.

## Changes

- The server now generates a cryptographically random temporary password; the browser no longer supplies an initial password.
- The create response returns the temporary password once at the top level and excludes it from the tenant object. The API does not log or persist the password.
- The owner membership is created with `must_change_password=true`. Company tenant listing and permission checks reject access while this flag is set. The same lock is enforced in the tenant-membership RLS helper so direct Data API access cannot bypass the application guard.
- Added an authenticated self-service password-change endpoint. It updates the Supabase Auth password, then clears the membership lock and writes an audit event through a service-role-only RPC.
- The company workspace shows a mandatory password-change dialog before tenant access. The platform-admin UI presents a one-time credential handover dialog with a copy action.

## Verification

- Targeted tenant-admin API tests pass, including temporary password generation, password-change success and refusal when no change is required.
- Source contract tests cover database lock, one-time RPC and frontend dialog integration.
- Full suite and JavaScript syntax checks are pending final package verification.
- The migration has not been executed against disposable PostgreSQL or any Supabase project.

## Additional Phase 210 work

- Added the four-step Company → Administrator → Intake → Review wizard with Uganda / UGX / Kampala defaults.
- New company creation saves the initial operational profile and preferred intake method; setup failures are returned as warnings rather than hiding the one-time credential.

## Remaining

- Idempotency key support for tenant creation remains outstanding.
- Browser testing of the forced-password-change journey remains outstanding.
