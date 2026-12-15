# Phase 138 — Backup, Restore and Queue-Recovery Runbook

**Purpose:** controlled recovery procedure for the Logistics Automation platform. This is a runbook template, not evidence that a backup or restore has already succeeded.

## 1. Safety rules

1. Never test restoration by overwriting the active production project.
2. Restore into a separate, access-restricted recovery/staging project first.
3. Database backups and Storage object backups are separate recovery assets. A database-only restore is incomplete because document and output rows reference object bytes.
4. Do not restore customer data into a personal/demo workspace or a project with weaker access controls.
5. Preserve tenant IDs, original document hashes, immutable version metadata, audit records, approval history and output provenance.
6. Do not enable workers against a partially restored database or Storage bucket. Keep workers stopped until schema, rows, buckets, objects and policies are verified.
7. Do not set RPO/RTO targets by assumption. Record achieved recovery point and elapsed recovery time during repeated drills, then have the owner approve service objectives.

## 2. Backup inventory — must be completed before a production migration

Record the following for each backup set:

| Asset | Required evidence | Owner / timestamp |
|---|---|---|
| PostgreSQL database | Provider backup identifier or encrypted logical export; project ref; creation time; schema/migration version | To be recorded |
| Storage: `shipment-documents` | Object inventory, object keys, byte sizes and SHA-256 verification manifest | To be recorded |
| Storage: `shipment-outputs` | Object inventory, object keys, byte sizes and SHA-256 verification manifest | To be recorded |
| Storage: `shipment-schemas` | XSD files, bundle manifests, hashes and object inventory | To be recorded |
| Storage: `format-samples` | Authorized sample objects, hashes and retention/consent metadata | To be recorded |
| Storage: `prospect-demo-documents` | Only if provisioned; demo consent, scope and expiry state | To be recorded |
| Secrets/configuration | Secret names and rotation/recovery owner only; never put secret values in the backup manifest | To be recorded |
| Deployment source | Exact source archive checksum, Git commit if available, Render service and environment names | To be recorded |

Encrypt backup exports at rest and restrict access to named operators. Store the database backup and object backup in separate protected locations. Record checksums for the backup files themselves.

## 3. Pre-migration checkpoint

Before applying any migration:

- Confirm the exact target Supabase project reference and environment.
- Export the current migration history and compare it to the repository's migration files.
- Resolve migration version mismatches and missing historical migrations before deployment.
- Confirm the latest database backup is restorable and the Storage export is complete.
- Record current row counts for tenants, memberships, integrations, inbound events, attachments, documents, document versions, shipments, revisions, approvals, outputs, jobs and audit records.
- Record object counts and total bytes for every private bucket.
- Confirm no migration will drop, rewrite or truncate customer data without an approved migration-specific plan.
- Capture a source archive checksum and the exact migration set to be applied.

If any of these checks cannot be completed, stop. Do not run `db push`, `db reset`, destructive SQL or a production deployment.

## 4. Isolated restore procedure

1. Provision an isolated recovery project with access controls equivalent to the source project.
2. Restore the PostgreSQL backup using the provider-supported restore path or the approved encrypted logical-export procedure.
3. Recreate/verify private Storage buckets and their size/MIME restrictions before restoring objects.
4. Restore object bytes while preserving exact object keys. Do not rename tenant-prefixed keys.
5. Recompute SHA-256 for every restored original document and compare it to `document_versions.sha256_hex` and the intake receipt hash.
6. Recompute output hashes and compare them to `outputs.sha256_hex`; verify XSD bundle manifests and every dependency hash.
7. Restore or reapply Storage policies and database RLS/grants from the reviewed migration history. Never make buckets public to simplify recovery.
8. Compare restored row counts and object counts/bytes against the pre-backup inventory. Explain every difference.
9. Inspect orphaned references in both directions: DB rows whose object is missing, and restored objects with no expected DB reference. Do not delete orphaned objects until investigated and approved.
10. Keep workers stopped while verifying jobs, leases, outbox, provider subscriptions and integration credential references.

## 5. Queue and worker recovery checks

After the database and object store pass integrity checks:

- Verify `queued`, `retry_wait`, `leased`, `succeeded`, `dead_letter` and `cancelled` job counts.
- Verify no active worker lease is incorrectly treated as expired.
- Verify expired leases are reclaimable and exhausted jobs remain dead-lettered.
- Verify each document-processing run agrees with its job state; recover only through the approved claim/recovery functions.
- Verify durable intake receipts and SHA-256 references before reprocessing an attachment.
- Verify notification outbox leases and delivery-attempt history; do not blindly resend customer notifications.
- Rotate/re-authorize provider credentials if the restore invalidated OAuth refresh tokens or webhook subscriptions.
- Start one worker instance in recovery mode, observe a small controlled batch, and verify idempotent completion before restoring normal concurrency.

## 6. Security and tenant-boundary acceptance

Using two separate test tenants in the isolated restore:

- Attempt cross-tenant database reads and writes for shipments, documents, versions, fields, evidence, conflicts, approvals, outputs, integrations and audit data.
- Attempt cross-tenant Storage list/download/upload/delete and signed-URL access for every private bucket.
- Verify service-role worker queries still include explicit tenant IDs and do not infer tenant scope from object names alone.
- Verify suspended tenants cannot receive new jobs or execute business workflows.
- Verify platform-admin control-plane data remains inaccessible to ordinary authenticated browser roles.
- Confirm audit history, approval actors and revision hashes survived restoration.

Any cross-tenant success is a stop-ship failure.

## 7. Recovery evidence record

For each drill, capture:

- Drill ID, date, operator and approving owner.
- Source project/environment and backup identifiers (no credentials).
- Backup age and achieved recovery point.
- Database restore start/end timestamps.
- Storage restore start/end timestamps and object/hash totals.
- Row-count/object-count differences and their disposition.
- RLS and cross-tenant negative-test results.
- Worker queue recovery results, duplicate suppression and notification behavior.
- Measured recovery time and any data loss window.
- Defects, corrective actions, owner and due date.
- Final decision: passed, blocked or failed.

## 8. Current status

**Not executed.** This repository-only build has no authorized database backup export, Storage object export, isolated recovery project or approved restore window. No RPO/RTO is claimed. A passing local test suite does not prove disaster recovery.
