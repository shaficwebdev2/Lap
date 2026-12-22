# Phase 197 — Team, Reports and Audit

## Source outcome
Company staff management is based on direct account creation by the company administrator rather than employee invitations. Account actions are permission-gated and audited. Recovery logic blocks access before sensitive password operations and records failures without logging submitted passwords. Company audit search/export is permission-gated, tenant-filtered, bounded and records the export/search action; CSV export neutralizes spreadsheet formulas and PDF export is bounded.

## Verification

- `test/member-account-recovery.test.mjs`
- `test/audit-workspace.test.mjs`
- `test/audit-export.test.mjs`
- `test/audit-workspace-ui.test.mjs`

## Remaining acceptance

Test account creation, reset, failed reset, deactivation, reactivation, session revocation and recovery with real Auth identities. Verify the previous session is no longer accepted after deactivation, role changes take effect, exports omit secrets and audit records are visible only to permitted company users. Validate operational reports against known tenant fixtures.
