# Lap — Phase 175: XML Output Profile XSD Key Guard

Date: 18 December 2026  
Build base: Phase 174 Integration Configuration Acceptance.

## Audit finding
The XML profile creation flow populated `body.xsdStorageObjectKey` (the camelCase field expected by `savePlatformCompanyOutputProfileDraft`) but then checked `body.xsd_storage_object_key` (snake_case). That guard always treated a supplied XSD root key as missing and stopped the XML draft flow before the API request.

## Delivered
- Changed the guard to validate the same camelCase property that the form populates and the service contract accepts.
- Preserved the existing manifest key, XSD validation, tenant-scoped storage key, audit reason and draft-only publication gate.
- Added regression tests for the property/guard contract.
