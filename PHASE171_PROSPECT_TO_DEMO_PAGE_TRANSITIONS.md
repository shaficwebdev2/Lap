# Lap — Phase 171: Prospect and Demo Workspace Page Transitions

Date: 18 December 2026  
Build base: Phase 170 Responsive and Account Workflow Acceptance.

## Browser audit finding
The prospect detail panel belongs to the Prospect CRM page and the demo workspace panel belongs to Demo Centre. The code could call `openDemo()` after creating a demo from a prospect, but did not switch the parent page from Prospect CRM to Demo Centre. The API operation could succeed while the demo workspace remained inside a hidden page. The reverse route from Demo Centre to a prospect without an active demo had the same parent-page visibility risk.

## Delivered
- `openDemo()` now activates Demo Centre before revealing/loading the demo workspace.
- `openProspect()` now activates Prospect CRM before revealing/loading a prospect detail workspace.
- Existing page navigation, state identifiers, API requests, consent gates and demo processing gates remain unchanged.
- Added regression tests for both cross-page transitions.
