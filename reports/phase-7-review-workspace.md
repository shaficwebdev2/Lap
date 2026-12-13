# Phase 7 — Human review workspace

Date: 2026-12-08

## Scope delivered

- Browser review UI at `/review` with active tenant selection, review queue, original PDF/image preview, extraction candidate review, evidence snippets/pages, OCR confidence separate from calibrated correctness, human decision history, conflicts, current-revision validation issues and related audit trail.
- Authenticated tenant-scoped API routes for queue, detail, field decisions, missing-information holds, conflict resolution, blocker override and approval.
- Browser session tokens are memory-only. The browser receives only `SUPABASE_URL` and the public anon/publishable key; service-role credentials remain server-side.
- Signed original-file URLs are issued only when the authenticated member has `documents.download`; URLs expire after 120 seconds.
- Field corrections, later-supplied values, not-applicable decisions and conflict resolutions use optimistic revision checks, immutable `shipment_revisions`, append-only `shipment_field_decisions`, and audit records. Extracted machine candidates and original documents are not overwritten.
- Conflict resolution must select an existing candidate value and explain the decision.
- Missing-information requests atomically set `needs_information`, create a durable outbox event and audit record. Outbox delivery to WhatsApp/email is not implemented; no external message is sent.
- Blocker overrides require `validation.override_blocker`, a current-revision blocker and a reason. Existing `operations_manager` and `company_admin` roles have this permission; there is no separate `supervisor` role in the current permission catalogue.
- Approval is atomic and requires `ready_for_approval`, a current revision snapshot, a validation run for that revision, no unresolved blocker issues, and no open blocker conflicts. Approval is idempotent for an already-approved revision. It does not submit to ASYCUDA.

## Database integration

Live schema was inspected before implementation. Existing tables reused: `shipments`, `shipment_documents`, `shipment_revisions`, `shipment_field_decisions`, `conflicts`, `validation_runs`, `validation_issues`, `approvals`, `outbox`, and `audit_events`. No duplicate review tables were created.

Applied two additive migrations to development project `luwkgniqmyqrktjubdwi`:

- `phase_7_review_workflow`: five `SECURITY DEFINER` RPCs with empty search paths, actor/tenant permission checks, and `EXECUTE` granted only to `service_role`.
- `phase_7_review_query_indexes`: supporting review/audit/validation indexes and a unique `(tenant_id, shipment_id, revision_number)` approval index. A pre-index duplicate check returned no duplicate approval revisions.
- `phase_7_reviewer_document_access`: grants the existing `documents.download` permission to the tenant `reviewer_approver` role so it can preview source files in the review UI.

Post-apply privilege verification confirmed all five RPCs are `SECURITY DEFINER`, use an empty `search_path`, deny execution to `anon` and `authenticated`, and allow `service_role` execution.

Supabase security advisor reported two pre-existing service-role-only tables with RLS enabled and no policies (`integration_credentials`, `integration_sync_requests`); no Phase 7 review table policy was added or weakened. Performance advisor still reports pre-existing unindexed foreign keys and unused indexes; the latter are expected to be unused while the development project has no representative workload. The Phase 7 query indexes were added explicitly.

## Verification

- `npm test`: 128 passed, 0 failed.
- `npm run check`: passed.
- Review API tests cover unauthenticated access, active tenant listing, permission listing/denial, field decision actor binding, malformed input, conflict resolution, blocker override, approval RPC routing, request body limit, memory-only browser session, review detail assembly with signed URL/evidence, and rejection of cross-tenant storage object paths.
- Existing extraction/reconciliation unit tests remain passing.

## Not yet proven / remaining

- No real tenant shipment exists in the dev project to exercise a real correction, conflict, blocker override or approval transaction end-to-end.
- Browser UI has not yet been deployed or exercised in a real browser against the live Auth project.
- Outbox dispatch for missing-information messages is not implemented.
- Validation rule engine, automatic reconciliation-to-database persistence, output profile configuration, ASYCUDA XML/CSV generation and download are later phases.
- Google Document AI has not been called live; no paid OCR operation was run.
- Package registry access timed out when attempting to create a package lock; direct dependency remains pinned in `package.json`.

## Dataset regression re-run

All six supplied-dataset commands passed again after the review-workspace changes:

- Bills of lading: 3 PDFs passed.
- Commercial invoices: 200 synthetic PDFs; the tested header fields (invoice number, vendor, recipient, dates, currency and printed total) matched the dataset ground truth in all 200 cases. Line-item extraction remains materially weaker: only 111/200 documents were fully complete; exact line amount and unit-price matching were 627/872 and 546/754 respectively. This is not production-grade line-item accuracy.
- Packing lists: 2 PDFs passed; row net/gross arithmetic reconciled.
- Digital cargo manifest: 39 pages, 80 B/L entries; 23-page scanned manifest only passed page-chunking smoke tests and OCR was not executed.
- Delivery order: the only supplied file is a blank template; classification/layout smoke test only, no filled-field accuracy evidence.
- Certificate of Origin: one sample passed conservative parsing; one ambiguous first-row quantity remained null and requires human review.

No live OCR provider was called, no test shipment/customer data was inserted, and no ASYCUDA submission was attempted.
