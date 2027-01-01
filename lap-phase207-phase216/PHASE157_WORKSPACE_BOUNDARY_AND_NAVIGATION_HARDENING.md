# Lap — Phase 157 Workspace Boundary and Navigation Hardening

Date: 17 December 2026  
Build base: Phase 156 Workspace Visual Refinement

## Objective

Keep all tenant onboarding and configuration inside the platform administrator's `/admin` control plane. The company `/review` workspace must contain only operational workflows and company staff administration.

## Defects found and corrected

1. The company application contained a platform onboarding / prospect administration panel and platform-specific client code. This duplicated `/admin` and exposed control-plane content on the company route.
2. The company application contained company onboarding/configuration and output-profile mapping screens, despite the agreed control-plane boundary.
3. The company application contained validation-profile editing and extraction-confidence calibration controls.
4. Legacy tenant-scoped APIs still accepted requests for company configuration, format onboarding, output-profile configuration and validation-profile/calibration management.
5. Static prospect search controls lacked explicit accessible names, and static buttons outside forms relied on implicit submit behavior.

## Changes

- Removed the platform onboarding, prospect/demo administration and tenant setup panels from `/review`; those controls remain in `/admin`.
- Removed company onboarding/configuration, output-profile editor, validation-profile editor, integration setup and configuration shortcuts from `/review`.
- Removed the company Settings navigation item and the platform-specific admin panel from the company workspace.
- Retained operational shipment intake, shipment register, document review, missing-information requests, exceptions, output register/downloads, audit history, reconciliation and company staff management.
- Retired old customer-scoped company-configuration, format-onboarding and output-profile configuration APIs with explicit `403 PLATFORM_ADMIN_ACCESS_REQUIRED` responses. Output generation and download APIs remain available subject to their normal tenant permissions and approval gates.
- Retired customer-scoped validation-profile and calibration routes with explicit `403 PLATFORM_ADMIN_ACCESS_REQUIRED` responses.
- Kept tenant-scoped notification-route reads available for operational messaging status; notification route writes remain platform-admin-only.
- Added accessible names to prospect search/filter controls and explicit `type="button"` on static non-form actions.

## Verification

- Automated suite: 703 passed, 0 failed, 1 skipped (at Phase 157 verification point).
- JavaScript syntax: 253 files passed at the later Phase 158 verification point.
- HTML static checks: no duplicate IDs or unlabeled static form controls in `admin.html` or `review.html`.
- Role-specific live browser walkthroughs remain pending against configured staging credentials.

## Security notes

The legacy configuration endpoints authenticate before returning the platform-only denial. Platform-side APIs verify the server-side platform administrator identity; browser state or user metadata is not used as authorization. The new platform validation RPCs are executable only by `service_role` and write platform audit records.
