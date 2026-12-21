# Lap — Phase 162: Inbox and Intake Workspace UX

Date: 18 December 2026  
Build base: Phase 161 Focused Company Workspaces.

## Change
The manual multi-document upload panel was only visible from shipment-focused views. The intake inbox is the natural starting point for incoming documents, so this created an unnecessary navigation detour for staff who need to add documents manually.

## Delivered
- Repositioned the existing secure manual-upload panel before the intake inbox in the company workspace document order.
- Made the upload panel available on Inbox as well as Shipments, Review and Missing information.
- Kept it hidden on Overview, Exceptions, Outputs, Reports & audit and Team to avoid cluttering unrelated workflows.
- Reused the existing upload API, idempotency, private storage, scanner-required gate and per-file status behavior; no duplicate upload implementation was introduced.
- Added regression tests for markup order and view visibility.

## Safety
No scanner bypass, processing activation, backend/API change, database change, authorization change or automatic customs submission was introduced.
