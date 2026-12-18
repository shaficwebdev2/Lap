# Lap — Phase 169: Platform Handler Deduplication

Date: 18 December 2026  
Build base: Phase 168 Company Action Handler Deduplication.

## Audit findings
A second pass over direct DOM event bindings found two more duplicate listeners in the platform workspace:
- Prospect table had both a row-level click handler and a new Manage-button handler. Clicking Manage could open the same prospect twice.
- Output-profile company selector had two identical `change` handlers, potentially loading the same profile list twice.

## Delivered
- Consolidated prospect row and Manage-button behavior into one delegated handler. The explicit Manage button is handled first; clicking the row itself remains supported.
- Removed the duplicate output-company selector listener.
- Added regression tests requiring one handler per element/event pair.

## Safety
No API behavior, access policy, output profile state or prospect workflow logic changed.
