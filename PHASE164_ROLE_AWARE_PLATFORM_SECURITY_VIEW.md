# Lap — Phase 164: Role-Aware Platform Security View

Date: 18 December 2026  
Build base: Phase 163 Platform Security Status Truthfulness.

## Change
The analyst role can open Audit & security but does not have access to the owner/administrator processing endpoint. The security panel previously rendered worker heartbeat as unavailable for that role, which could be misread as a service failure.

## Delivered
- Render the diagnostics-backed security panel for analysts as well as full platform administrators.
- Request worker heartbeat data only for owner/administrator roles.
- Explain that worker heartbeat visibility is restricted for analyst accounts rather than presenting a permission denial as a health failure.
- Preserve existing server-side authorization and role-specific navigation.
- Add a regression test for the role-aware request path.

## Verification
Full suite and syntax-check results are recorded in the current build delivery report. No access policy was broadened.
