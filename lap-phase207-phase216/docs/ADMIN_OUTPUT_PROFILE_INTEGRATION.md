# Admin dashboard integration: company-specific XML and CSV profiles

## Purpose and isolation model

Output formats are **configuration, not hard-coded company logic**. Each customer company is a tenant. Every profile is stored under that tenant and is versioned. A tenant cannot read or publish another tenant's profile through these endpoints; every request requires an authenticated user with `outputs.manage_profile` for the tenant.

A company may have several destinations/layouts. The profile scope is the unique combination:

- `tenant_id`: company/customer boundary (derived from the URL and authenticated membership; do not take it from an untrusted form field).
- `target_system`: destination or receiving system identifier, such as `generic`, `company_erp`, `accounting_system`, or `asycuda_world`.
- `message_type`: `custom` for CSV; `awmds`, `awbolds`, or `sad` for ASYCUDA XML.
- `profile_key`: a named layout within that destination, e.g. `finance`, `daily_manifest`, `warehouse_import`, or `default`.

Examples:

| Tenant | Format | target_system | message_type | profile_key |
|---|---|---|---|---|
| Company A | CSV | `company_erp` | `custom` | `finance` |
| Company A | CSV | `company_erp` | `custom` | `warehouse` |
| Company A | XML | `asycuda_world` | `awmds` | `uganda_manifest` |
| Company A | XML | `asycuda_world` | `awbolds` | `uganda_degroupage` |
| Company B | CSV | `accounting_system` | `custom` | `monthly_accounts` |
| Company B | XML | `asycuda_world` | `awmds` | `main_manifest` |

Company A and Company B are separate tenants and cannot share profile records or schema files. A company can have multiple CSV profiles and multiple XML message profiles. Only one published/active version exists for a given tenant + destination + message type + profile key.

## Dashboard workflow

1. Load the profile list and field catalog using the GET endpoint below.
2. Let an administrator create a **CSV profile** or an **XML profile**. Keep the two profile types separate; the API rejects mixing them.
3. For CSV, configure the ordered output columns: customer-facing header, canonical field path, and whether the field is mandatory. Show a preview against a sample approved shipment before publishing.
4. For XML, select the ASYCUDA message type, upload the complete XSD bundle (including local dependencies), then configure the XML tree mapping. Save as a draft first. Publish only after the generated XML validates against the uploaded schema and has been compared with the client's accepted sample.
5. Publish a new immutable version. The previously active version is deactivated for that exact scope; existing generated outputs keep their original profile/version/hash provenance.
6. When generating an output, send the same `target_system` and `profile_key` used by the profile. Never silently fall back to another company's/destination's layout. Only the legacy `generic/default` CSV export has a built-in fallback.

## API contract

All endpoints are under `/api/v1/tenants/{tenant_id}` and require `Authorization: Bearer <user access token>`. Do not put the Supabase service-role key in the browser. The server authenticates the user and checks the tenant permission.

### 1. List profiles and field catalog

`GET /api/v1/tenants/{tenant_id}/output-profile`

Requires `outputs.manage_profile`. Response includes:

- `profiles`: saved immutable profile versions and active/published flags.
- `default_csv_columns`: legacy generic CSV layout.
- `field_catalog`: grouped canonical field-path hints for the dashboard's field picker. These are hints, not a promise that every shipment has every field; missing data remains missing.
- `profile_scopes`: supported CSV and XML scope conventions.

### 2. Save a CSV profile (draft or publish)

`PUT /api/v1/tenants/{tenant_id}/output-profile`

Example request:

```json
{
  "profile_id": null,
  "name": "Company A finance CSV",
  "target_system": "company_erp",
  "message_type": "custom",
  "profile_key": "finance",
  "csv_columns": [
    { "header": "Client reference", "field_name": "display_reference", "required": true },
    { "header": "Bill number", "field_name": "bill_of_lading_number", "required": true },
    { "header": "Consignee name", "field_name": "consignee", "required": true },
    { "header": "Gross weight kg", "field_name": "gross_weight", "required": false }
  ],
  "xml_mapping": {},
  "xsd_storage_object_key": null,
  "xsd_bundle_manifest_object_key": null,
  "publish": false
}
```

Set `publish: true` only after the preview is accepted. To create a new version of an existing scope, pass the prior profile's `profile_id`; the database creates a new immutable version rather than editing the old version in place. To create another layout for the same company, use another `profile_key` or `target_system`.

CSV columns are ordered. `header` is the exact column title. `field_name` is a dotted path into the approved canonical shipment data. `required: true` makes generation fail safely if that field is absent. Optional fields export blank when absent. Arrays/objects are currently serialized into a single CSV cell; this is a one-row-per-shipment export, not a repeated line-item export. Formula-like cell values are escaped to mitigate spreadsheet formula injection.

### 3. Upload a complete XSD bundle for XML

`POST /api/v1/tenants/{tenant_id}/output-profile/xsd-bundle`

Content-Type: `application/json`.

```json
{
  "root_schema_path": "schemas/manifest/main.xsd",
  "files": [
    { "path": "schemas/manifest/main.xsd", "content_base64": "<base64 file bytes>" },
    { "path": "schemas/common/types.xsd", "content_base64": "<base64 file bytes>" }
  ]
}
```

Upload the **entire** dependency tree using the original relative paths referenced by `xs:include`, `xs:import`, and `xs:redefine`. The service rejects remote imports, path traversal, duplicate paths, DTD/entity declarations, missing dependencies and oversized bundles. It validates using `xmllint --nonet`, stores the files privately, and returns `root_storage_object_key`, `manifest_storage_object_key`, root digest and bundle digest. Treat the returned object keys as opaque server-generated identifiers; do not construct them in the browser.

The single-file legacy endpoint is `POST /api/v1/tenants/{tenant_id}/output-profile/xsd` with `application/xml` or `text/xml`, but complete bundles are preferred whenever the schema references other XSD files.

### 4. Save an XML profile

First save a draft with the XML scope and no CSV columns. After uploading the schema bundle, use the returned object keys in the profile request. The `xml_mapping` language is documented in `OUTPUT_MAPPING_LANGUAGE.md`.

```json
{
  "profile_id": null,
  "name": "Company A Uganda cargo manifest",
  "target_system": "asycuda_world",
  "message_type": "awmds",
  "profile_key": "uganda_manifest",
  "csv_columns": [],
  "xml_mapping": {
    "root": {
      "name": "ReplaceWithClientAcceptedRootElement",
      "children": [
        { "name": "ReplaceWithAcceptedFieldElement", "field": "bill_of_lading_number", "required": true }
      ]
    }
  },
  "xsd_storage_object_key": "<root_storage_object_key returned by upload>",
  "xsd_bundle_manifest_object_key": "<manifest_storage_object_key returned by upload>",
  "publish": false
}
```

The XML above is an **illustrative mapping shape only**, not a valid Uganda ASYCUDA mapping. Replace element names, namespaces, attributes, order, codes and paths using the client's accepted XML and the exact matching XSD bundle. Publish only after the real output validates and is checked against the accepted sample. Supported message types are `awmds`, `awbolds`, and `sad`; the V1 workflow still downloads XML and does not submit it to ASYCUDA.

### 5. Generate the configured output

CSV:

`POST /api/v1/tenants/{tenant_id}/shipments/{shipment_id}/outputs/csv?target_system=company_erp&profile_key=finance`

XML:

`POST /api/v1/tenants/{tenant_id}/shipments/{shipment_id}/outputs/xml?message_type=awmds&profile_key=uganda_manifest`

The CSV `target_system` and `profile_key` must exactly match a published profile. If a non-default profile is missing, generation fails instead of silently using a generic layout. The legacy no-query CSV endpoint uses `generic/custom/default` and the built-in CSV columns only if no published generic/default profile exists.

### 6. Output history and downloads

`GET /api/v1/tenants/{tenant_id}/shipments/{shipment_id}/outputs` lists generated output records including profile ID/version, target, message type, profile key, schema digests and output digest.

`GET /api/v1/tenants/{tenant_id}/outputs/{output_id}/download` returns a short-lived signed URL after checking `outputs.download` permission. Keep signed URLs short-lived and do not persist them as permanent links.

## Canonical field mapping rules

- Use the `field_catalog` from the GET endpoint to populate the admin field selector. Permit advanced users to enter a validated dotted path only if the server-side path validator accepts it.
- Never infer, calculate or fabricate a missing customs value just to fill a destination template. Required missing fields stop output generation; the shipment must return to the review/missing-information workflow.
- Do not use default values for identifiers, weights, quantities, tariff codes, countries, dates or customs codes unless the value is an explicitly approved business rule and the client has signed off on it.
- Preserve source values and units unless a reviewed deterministic transformation is explicitly required by the destination format.
- CSV preview must display blanks for absent optional values and show a blocking error for absent required values.
- XML output is always schema-validated against the exact pinned schema bundle before it is stored.
- Profile changes create new versions. Never mutate a published profile in place or change the mapping used to explain an already generated output.

## Current limitations to display in the dashboard

- The field catalog is a convenience list, not a complete guarantee of canonical fields for every document type. The admin should preview using real approved shipment revisions.
- CSV currently creates one row per shipment. Nested arrays are serialized into one cell; a future separate line-item export mode would need its own explicit contract and tests.
- No generic ASYCUDA XML element names are assumed to be valid for Uganda. Accepted client/URA XML and the complete matching schema bundle are prerequisites.
- Profile administration is provided as a secured API contract; it can be embedded in the future platform admin dashboard without putting privileged credentials in the browser.
