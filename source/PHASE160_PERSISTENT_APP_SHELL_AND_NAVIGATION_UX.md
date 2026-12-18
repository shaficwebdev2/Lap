# Lap — Phase 160: Persistent App Shell and Navigation UX

Date: 18 December 2026  
Build base: Phase 159 Responsive Company App Shell.

## Audit finding

The company tenant selector and Sign out button were children of `#toolbar-tools`. `setCompanyView()` hides that toolbar on Overview and Inbox. As a result, normal company users could lose access to tenant switching and sign-out while viewing those primary screens. The mobile drawers also lacked complete background-scroll and keyboard-focus management; the platform drawer had no explicit backdrop.

## Changes

### Company workspace (`/review`)
- Moved tenant/workspace selection and Sign out into a persistent authenticated top-bar control group.
- Kept operational queue actions in the contextual toolbar, which may be hidden on Overview and Inbox without hiding account controls.
- The account control group is shown after authentication and hidden on sign-out.
- Added a compact two-row mobile header layout with a responsive tenant selector and persistent sign-out action.
- Added background scroll lock while the mobile navigation drawer is open.
- Added keyboard focus trapping, Escape handling, backdrop dismissal and focus restoration for the company navigation drawer.

### Platform workspace (`/admin`)
- Added an explicit mobile drawer backdrop.
- Added background scroll lock, Escape handling, focus trapping, focus restoration and outside dismissal through the backdrop.
- Made the closed mobile sidebar inert and hidden from assistive technology; restored it on open and at desktop widths.
- Kept the existing mobile dock and role/permission-aware server authorization model.

## Protected invariants
- No API routes, database schema, RLS policies, tenant authorization, session storage, provider configuration, document-processing gates, approval rules or output behavior were changed.
- Company onboarding and provider credentials remain platform-admin-only.
- No external service was contacted or mutated; no deployment was performed.

## Verification
- Added regression tests for persistent company account controls and both responsive drawers.
- Full automated test suite and source syntax checks are recorded in the delivery report after execution.
- Browser screenshot and authenticated live-role acceptance remain separate release gates; they are not claimed by static tests.
