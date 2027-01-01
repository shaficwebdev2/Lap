# Configurable ASYCUDA XML — Design and Required Contract

## 1. Do not assume there is one universal ASYCUDA XML format

ASYCUDA World uses different message structures for different business processes. The supplied learning dataset includes:

- `Awmds` / AWMDS: full cargo manifest message.
- `Awbolds` / AWBOLDS: degroupage message for House B/Ls linked to a Master B/L.

A customs declaration (SAD) is a different business message and must not be conflated with manifest/degroupage output. Before implementation, the first customer must confirm which exact Uganda ASYCUDA transaction(s) the product is expected to prepare.

The current supplied XML and XSD fixtures are not a valid matching pair: the full-cargo fixture has three validation errors against the supplied AWMDS XSD, and the degroupage fixture has one error against the supplied AWBOLDS XSD. The accompanying reference document is a draft Aruba manifest specification. None of this establishes Uganda's production schema or validation rules.

## 2. Target architecture: configurable, versioned message profiles

A tenant may have multiple simultaneously published output profiles. A profile is keyed by:

- target customs system and country/installation (for example, Uganda ASYCUDA World — exact installation identifier to be confirmed);
- message type / transaction (AWMDS, AWBOLDS, SAD, or a later customer-specific type);
- profile identifier and immutable version;
- effective-from / effective-to dates and lifecycle state (draft, test, published, retired);
- schema bundle version and SHA-256 hash;
- mapping version and canonical data contract version.

Do not retain the current one-active-profile-per-tenant restriction for the final design. The active uniqueness rule should be scoped to tenant + target installation + message type + profile key, so a tenant can publish an AWMDS profile and an AWBOLDS profile independently.

## 3. Admin dashboard capabilities

The admin dashboard should provide a guided configuration workflow rather than asking an administrator to hand-edit raw JSON:

1. **Create profile:** choose target system, installation, message type, profile name, version and effective date.
2. **Upload schema package:** upload the entry XSD and all referenced XSD dependencies/code-list files. Validate file names, paths, size limits, hashes and dependency closure. Reject absolute paths, `..`, symlinks and external network imports. Compile the schema offline.
3. **Inspect schema:** show root element, namespaces, ordered child elements, attributes, sequence/choice structures, min/max occurrences, simple types, enumerations, restrictions and required fields.
4. **Map canonical fields:** select a field from the product's approved shipment data catalogue and map it to an XML path. Support element order, attributes, namespaces, repeatable groups, conditional nodes, static constants, safe formatters and controlled code-list translations.
5. **Configure validation:** required source data, allowed code values, dates, decimal precision, numeric ranges, cross-field constraints and tenant-specific business rules.
6. **Test:** generate XML from approved anonymised fixture shipments, compile/validate against the selected schema bundle, run business-rule tests and show exact errors with source field/evidence references.
7. **Compare versions:** show field mapping/schema changes, affected fields, validation changes and compatibility results.
8. **Publish:** require an authorised administrator, passing schema tests, passing fixture tests, a change reason and an audit event. Publishing creates an immutable version; it never overwrites a version already used for output.
9. **Rollback:** republish a previous immutable version as the current version without deleting historical versions.
10. **Retire:** stop new generation with a retired version while preserving historical output downloads and audit records.

## 4. Schema bundle handling

A production schema is a bundle, not necessarily one XSD file. The profile must store:

- entry-point XSD relative path;
- all included/imported XSD files with relative paths and SHA-256 hashes;
- any code lists or supporting reference files required by the customer contract;
- schema package label/version and source/receipt date;
- offline compilation result and validator version.

At generation time, materialise the exact pinned schema bundle in a private temporary directory and validate offline with network access disabled. Resolve only paths within the bundle root. Never fetch arbitrary schema imports from the internet.

## 5. Safe mapping language

The mapping must be declarative, not executable code. It should support:

- namespaced root/element/attribute names;
- deterministic ordered children;
- canonical field paths and repeating collections;
- required/optional nodes and controlled empty-value behavior;
- static constants and defaults (with explicit audit metadata);
- conditional inclusion using a small allowlisted condition grammar;
- allowlisted transforms: trim, case conversion, date/decimal formatting, safe numeric formatting, and code-list lookup;
- repeatable nested records and attribute mappings;
- explicit XML encoding/declaration and escaping.

Do not allow JavaScript, SQL, shell commands, arbitrary XPath execution or network lookups in profile definitions. Mapping execution must be deterministic and resource-bounded.

## 6. Output-generation pipeline

1. Load the exact approved shipment revision and its immutable canonical snapshot.
2. Resolve the requested message type and the currently published profile effective for the generation date.
3. Pin profile ID/version, mapping hash, schema bundle version/hash and canonical data version.
4. Check all required source fields and code-list translations. Missing or ambiguous fields block generation; do not silently invent defaults.
5. Generate XML deterministically with correct namespaces, order, cardinality, attributes, formatting and escaping.
6. Validate against the exact offline XSD bundle.
7. Run Uganda-specific/business rules and cross-field checks not represented in XSD.
8. If any check fails, do not store a downloadable output; return actionable errors to the reviewer/admin.
9. If all checks pass, store the output privately, compute SHA-256, and atomically record the output against the approved shipment revision and profile/schema versions.
10. Provide a signed download and audit event. V1 does not submit the file to ASYCUDA automatically.

## 7. Required customer inputs before exact Uganda mapping

The first pilot company should provide, with sensitive data anonymised where possible:

- the exact ASYCUDA World installation/version and customs office context;
- one actual XML export/sample for the intended full manifest (if AWMDS is required);
- one actual XML export/sample for a Master/House B/L degroupage transaction (if AWBOLDS is required);
- the complete matching XSD bundle, including every import/include and code list;
- one known accepted XML and one known rejected XML, with the ASYCUDA error response for the rejected file;
- the exact transaction/import channel and whether the customer expects manifest, degroupage, SAD declaration, or more than one;
- mandatory fields, element ordering, enumerated codes, date/decimal conventions and business rules documented by the customer/URA/ASYCUDA support;
- confirmation from the customer or authorised ASYCUDA administrator that the resulting test file is accepted by their intended workflow.

Do not use the Aruba/SVG fixtures as Uganda's production contract. Keep them only as generic learning/test fixtures, clearly labelled as non-Uganda.
