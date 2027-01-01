# Output mapping language (version 1.1)

Output profiles are declarative data only. The XML generator never evaluates JavaScript, SQL, templates, network references, or user-supplied code.

## Root

`root.name` is the XML document element. `root.attributes` is optional and `root.children` is an ordered array. Child order is preserved exactly; do not assume the generator reorders elements to match an XSD.

## Nodes

A node supports:

- `name`: XML element QName. Prefixes must be declared by an `xmlns:prefix` attribute on the same element or an ancestor.
- `field`: a dotted path to one scalar value in the approved shipment revision.
- `text`: a literal string or number.
- `default`: a literal fallback used only when the configured field is absent, null, or empty.
- `required`: fail generation when a required field/attribute/repeated collection is missing.
- `repeat`: dotted path to an array; the node is rendered once per array item. Set `repeat_value: true` for a repeated array of scalar values (for example, container numbers); otherwise field paths are resolved relative to each array item object.
- `children`: ordered child nodes.
- `attributes`: literal values or `{ "field": "...", "required": true, "default": "...", "transform": "trim" }` definitions.
- `when`: one simple condition: `{ "field": "...", "equals": "..." }`, `{ "field": "...", "not_equals": "..." }`, `{ "field": "...", "one_of": ["...", "..."] }`, or `{ "field": "...", "exists": true }`.
- `transform`: one or more allow-listed transforms: `trim`, `uppercase`, `lowercase`, `collapse_whitespace`, `date_dd_mm_yyyy`, `date_mm_dd_yyyy`, `date_yyyymmdd`, `decimal_comma`, and `decimal_dot`. Date transforms accept only ISO `YYYY-MM-DD` input; decimal transforms accept only a numeric string. Invalid inputs fail generation rather than being guessed. A node or attribute may also declare a bounded `lookup` object mapping exact source values to scalar output codes; an unmapped value blocks generation.

Conditions and transforms are deterministic and bounded. They are not a substitute for field validation or human review. Do not use a transform to guess ambiguous dates, units, currencies, codes, or identifiers.

## Safety and validation

- Field paths cannot traverse JavaScript prototype properties.
- Only string, number, and boolean values are emitted as scalar values.
- XML 1.0 invalid code points are rejected; XML metacharacters are escaped.
- Namespace prefixes must be bound before the document is returned.
- Mapping depth, child count, attribute count, repeat count, and path depth are bounded.
- The complete generated XML must pass the tenant profile's pinned XSD before storage.
- XSD validation runs with network access disabled. The bundle validator accepts a bounded set of local `.xsd` files, resolves relative `xs:include`, `xs:import`, and `xs:redefine` schema locations, rejects remote references, DTD/entity declarations, path traversal, missing dependencies, duplicate paths, and oversized bundles. All files are written into an isolated temporary directory and passed to `xmllint --nonet`. The profile API supports both single-file XSDs and complete private multi-file XSD bundles. Published XML profiles pin the root schema and, when supplied, the complete bundle manifest digest; generation reloads and verifies the bundle before validating the generated XML.

## ASYCUDA safeguard

A profile being syntactically valid does not establish Uganda/URA compatibility. XML generation remains disabled unless an active, published `asycuda_world` profile and its matching schema are configured. Production mappings must be based on accepted client/URA XML and the matching complete schema bundle for the exact ASYCUDA installation and message type.


## Multi-file XSD bundles (Phase 27 integration)

The profile manager can upload either a single self-contained XSD or a complete multi-file XSD bundle. Bundle upload accepts a root schema path and up to 50 `.xsd` files (5 MiB each, 20 MiB total). Relative `xs:include` and `xs:import` references must resolve to another uploaded file. Remote URLs, absolute paths, traversal, DTD/entity declarations, duplicate paths and oversized inputs are rejected. Validation runs with `xmllint --nonet`.

Files are stored in the private `shipment-schemas` bucket under tenant-scoped content-addressed paths. A canonical manifest records every relative path, SHA-256 and byte count; the bundle digest is computed over the sorted manifest. The output profile stores the manifest object key. XML generation reloads the manifest, verifies tenant scope, file paths, sizes and hashes, recomputes the bundle digest, then validates XML against the complete schema tree. The generated output records both the root XSD SHA-256 and bundle SHA-256.

The single-XSD API remains available for legacy profiles. Do not mix a single-XSD upload and a bundle manifest in the same profile version.


## Company-specific CSV layout (Phases 72-77)

A platform administrator derives a CSV draft from the company's sample. The profile preserves the sample's header labels and order, while every column must be explicitly mapped to a canonical shipment field. Exact-label matches are suggestions only; ambiguous and unmatched columns require manual resolution. CSV options are pinned per profile: delimiter (comma, semicolon, tab or pipe), CRLF/LF line ending, UTF-8/UTF-8 BOM, header inclusion, quote-all, date format and decimal separator. A `repeat_field` may expand an array of line items/containers into one CSV row per item; columns use `item.<field>` for item values and normal paths for shipment-level values. Empty or non-array repeat sources block generation. Spreadsheet-formula neutralization remains enabled regardless of the chosen layout. Format hints are not treated as proof of semantic correctness.
