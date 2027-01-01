# Platform Owner Admin Roadmap — Phases 104–115

| Phase | Module | Status | Notes |
|---|---|---|---|
| 103 | Dedicated admin app foundation | Complete | Separate `/admin` app; customer `/review` remains separate. |
| 104 | App shell, navigation and responsive pages | Complete in source | Multi-page app shell and mobile navigation. |
| 105 | Company workspace and onboarding | Complete in source | Company profile, ordered onboarding and tenant-scoped member view. |
| 106 | Prospect CRM and Demo Centre | Complete in source; processing gated | Consent, demo lifecycle, documents and release evidence. |
| 107 | XML/CSV output onboarding | Complete in source; customer samples required | Sample analysis, XSD bundle, mapping, preview and publish gates. |
| 108 | Integrations workspace | Partial | Tenant-scoped API operations require company `integrations.manage`; no platform-wide credential bypass. |
| 109 | Metrics, audit and diagnostics | Complete in source | Live counts, aggregated audit stream including platform admin events, secret-safe diagnostics. |
| 110 | Initial admin UI hardening | Complete in source | Automated source tests; no authenticated browser E2E. |
| 111 | Administrator registry and role enforcement | Complete in source and development DB | Bootstrap owner, registry admins, support/analyst roles, server-side checks and audit. |
| 112 | Typed settings and rollback | Complete in source and development DB | Non-secret allowlist, atomic version/audit RPC, rollback as new version. |
| 113 | Scoped support operations | Partial | Time-limited metadata-only support sessions; no document bytes or permission bypass. |
| 114 | Browser E2E and accessibility | Not complete | Authenticated Playwright/Cypress flows and mobile/keyboard verification remain. |
| 115 | Production rollout and operational readiness | Not complete | Deploy, Auth hardening, worker/scanner, providers, isolation, load and restore drills. |

## Release boundaries

- Do not expose service-role credentials, OAuth secrets, integration encryption keys, scanner endpoints or worker flags in browser settings.
- Do not use support sessions to bypass tenant membership. Current scope is metadata-only and every view is audited.
- Keep `REQUIRE_DOCUMENT_SECURITY_SCAN=true` and demo processing disabled until a private scanner and worker are configured and verified.
- No automated ASYCUDA submission is included in V1; XML/CSV generation remains review, preview and download only.
- No accuracy or reliability target is considered achieved without labelled customer benchmark evidence.
