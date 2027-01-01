# Phase 36 — Output profile change requests and independent publication approval

## Implemented

- Added tenant-scoped output profile change requests, exact scope/base/draft references, business reason, decision reason and immutable request history.
- Added a partial unique index preventing concurrent submitted requests for the same tenant + target system + message type + profile key.
- Added `outputs.approve_profile_change` for company administrators.
- Added permission-gated submission, request listing and decision APIs.
- Blocked direct publication through the output profile save API.
- Added database-enforced independent review: a requester cannot approve their own request.
- Approval checks that the exact draft is immutable and that the active base profile has not changed.
- Approval clones the draft into a new version, deactivates only the matching scope, activates the clone and updates request status/audit history in one database transaction.
- Rejection preserves the active profile and records reviewer reason.
- Updated the dashboard to submit drafts, inspect requests, approve/reject and restore historical versions through the same approval path.

## Verification

- Added API tests for draft-only save, publication bypass rejection, request submission, approval delegation and invalid reasons.
- Added migration invariant tests for tenant scoping, self-approval prevention, base-version concurrency and atomic publication.
- Full suite and repository syntax checks are run before packaging.

## Limitations

- No scheduled effective dates; publication is immediate upon approval.
- `company_admin` is the only role granted approval in this migration. A second company administrator is required for independent review.
- Migration is included in source but not applied to the live Supabase project in this phase.
- Live concurrent publication and RLS behaviour still require verification against the development database before production use.
