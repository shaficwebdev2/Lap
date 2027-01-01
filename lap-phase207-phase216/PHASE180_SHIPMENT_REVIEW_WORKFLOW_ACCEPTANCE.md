# Lap — Phase 180: Shipment Review and Output Workflow Acceptance

Date: 18 December 2026  
Build base: Phase 179 Manual Upload Retry Acceptance.

## Browser acceptance with mocked shipment and API data
- Opened a shipment from the company register.
- Corrected an extracted field with a reason and verified optimistic revision handling (`expected_revision` and revision increment).
- Ran validation and confirmed ready-for-approval state.
- Approved the shipment using the explicit confirmation dialog.
- Generated CSV and initiated ASYCUDA XML generation with the selected message type and profile key.
- Confirmed generated outputs were rendered in the shipment workspace and that XML generation does not automatically submit to ASYCUDA.

## Scope and limitations
This verifies front-end orchestration and request payloads only. It does not certify real database revision concurrency, OCR extraction correctness, actual validation rules against customer documents, output file bytes, XSD schema validation or customs acceptance.
