# Phase 190 — Full Admin and Review Feature-Contract Audit

## Outcome
Completed a source-level inventory and mapped each user-facing workspace to its API/service/test evidence. The phase is an audit and regression baseline, not a claim that every workflow has passed live acceptance.

## Platform `/admin` contract

- Overview and service health; tenant onboarding pipeline; tenant provisioning and membership overview.
- Prospect CRM, consent/follow-up and isolated demo workspaces.
- Processing console and worker/service telemetry.
- Gmail, Microsoft 365 and WhatsApp integration setup; outbound notification routing.
- CSV/XML output profiles, XSD bundle intake, validation profiles and extraction calibration.
- Usage/reporting, privileged admin access, support sessions, audit/security and platform settings.

## Company `/review` contract

- Company overview, intake inbox, shipment register and shipment review.
- Original-document preview, field decisions, evidence/conflicts, validation, approval/rejection/return and missing-information holds.
- Exception queue and transitions; generated output register/downloads.
- Company reports/audit and employee account lifecycle.

## Boundary checks

The company workspace must not contain platform onboarding, provider credential or global configuration controls. Legacy company-configuration/onboarding routes remain denied to company users. Platform APIs are not called by `public/review.js`. API authorization remains authoritative.

## Verified evidence

- `test/phase-157-workspace-boundary-and-markup.test.mjs`
- `test/onboarding-review-dashboard.test.mjs`
- `test/review-workspace.test.mjs`
- `test/platform-only-notification-config.test.mjs`
- `test/http-security-headers.test.mjs`

## Remaining acceptance

Perform authenticated walkthroughs of every navigation item using a platform administrator and at least two separate company tenants. Exercise each visible action, denied action, loading/error state and empty state. Capture browser evidence and correlate every action with its API, permission, audit event and resulting database state.
