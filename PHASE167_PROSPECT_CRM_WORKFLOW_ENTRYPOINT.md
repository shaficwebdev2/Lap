# Lap — Phase 167: Prospect CRM Workflow Entrypoint

Date: 18 December 2026  
Build base: Phase 166 Company Desktop Layout Alignment.

## Audit finding
The Prospect CRM detail workflow already implemented pipeline updates, consent capture, notes, demo workspace creation and access to demo management. However, the prospects table did not render a Manage action or attach a row handler, so users could not open an existing prospect record from the CRM. This made the downstream consent/demo workflow inaccessible through the normal interface.

## Delivered
- Added a visible Manage action to each prospect row.
- Added delegated click handling to open the selected prospect's detail workspace.
- Kept the existing consent capture, pipeline update, notes and demo creation workflow unchanged.
- Added regression tests for the entrypoint and existing workflow controls.

## Safety
No prospect permissions, consent requirements, demo-processing gates, backend routes, database schema or conversion behavior changed. Demo processing remains gated by consent, scanner and worker requirements.
