# Lap — Phase 161: Focused Company Workspaces

Date: 18 December 2026  
Build base: Phase 160 Persistent App Shell and Navigation UX.

## Audit finding

The company application used a permanent two-column shipment queue/review layout for every operational destination. This caused the shipment register to remain beside pages that are better treated as dedicated workspaces, including exception management, output register, reports/audit and team management. The manual upload panel and queue toolbar also remained visible on those non-intake destinations.

## Changes
- Made the shipment queue a separately controlled region in the company workspace shell.
- Kept the shipment register and manual upload tools together on shipment-focused views: Shipments, Review and Missing information.
- Changed Exceptions, Outputs, Reports & audit and Team into focused full-width workspaces.
- Hid shipment-only queue controls and manual upload on those dedicated destinations.
- Preserved existing route names, API calls, permissions, action handlers and server-side authorization.
- Added regression tests for the view grouping and layout behavior.

## Protected invariants
No API, database, authentication, tenant isolation, role permission, document processing, approval, notification or output behavior changed. This is a presentation/navigation correction only.

## Verification
Full automated tests and source syntax checks are recorded in the phase delivery report. Authenticated browser walkthroughs and rendered visual acceptance remain outstanding.
