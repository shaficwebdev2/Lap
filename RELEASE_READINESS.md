# Lap release readiness — Phase 216

## Source-level gates

- JavaScript syntax check: passed in the Phase 207 working tree.
- Automated Node test suite: passed in the Phase 207 working tree.
- Fresh PostgreSQL migrations and synthetic database journey: added to CI; not executed in this local environment because no disposable PostgreSQL server is available.
- Source RPC inventory: included in the fresh-database CI runner.

## Deployment and environment gates

- `package-lock.json`: missing; reproducible install is not yet certified.
- Render web service: blueprint exists, but no deployment was triggered by this work.
- Render worker: intentionally not included in the free blueprint. Demo processing and real shipment processing require an approved always-running worker.
- Private malware scanner: required and fail-closed; no live scanner connectivity test was performed.
- Supabase: no migration was applied to the connected project.

## Production acceptance still required

1. Run the fresh PostgreSQL migration and synthetic journey in GitHub Actions and resolve every failure.
2. Create a disposable staging environment and apply migrations there before production.
3. Test two independent tenants with platform admin, company admin and employee accounts; verify cross-tenant reads and writes are denied.
4. Test private uploads, ClamAV quarantine, worker processing, consent withdrawal, retry and recovery.
5. Test Gmail, Microsoft Graph and WhatsApp with authorized accounts and webhook replay.
6. Run held-out Uganda document benchmarks with verified labels; do not infer accuracy from a single demo.
7. Obtain the official ASYCUDA declaration schema/XSD, code lists and each customer's approved CSV template before enabling those output profiles.
8. Rehearse backup restore and rollback; collect customer acceptance.

**Release decision: NOT APPROVED FOR PRODUCTION.** Source-level tests passing does not establish live security, worker, provider, browser or customer acceptance.
