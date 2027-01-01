# Lap — Phase 168: Company Action Handler Deduplication

Date: 18 December 2026  
Build base: Phase 167 Prospect CRM Workflow Entrypoint.

## Audit finding
The platform companies table had two delegated click handlers for the Configure action. A single click could invoke `openCompany()` twice, causing duplicate rendering/scroll behavior and potentially overlapping asynchronous workspace loads.

## Delivered
- Removed the redundant second handler.
- Retained the original single handler for Configure, Suspend and Reactivate actions.
- Added a regression test asserting exactly one delegated company-table click handler.

## Safety
No company action API, authorization, audit reason, onboarding state or tenant configuration behavior changed.
