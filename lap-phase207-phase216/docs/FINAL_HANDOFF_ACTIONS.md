# Founder and first-client actions required before a live pilot

This list separates code work from facts, permissions and live infrastructure that cannot safely be invented or performed from the recovered source archive.

## 1. Restore and reconcile the database migration source

1. Do not run `supabase db reset`.
2. Do not apply the local migration folder wholesale. The first ten migration files are placeholders, and the last read-only reconciliation snapshot recorded the live database at Phase 32 while Phases 35–48 were source-only.
3. Preserve a verified database backup before any migration rollout.
4. Obtain the original foundation migration SQL or authorize a reviewed schema-only baseline export from the existing development project.
5. Reconcile missing phase numbers (33–34 and 38–40), inspect every function signature, table, policy, grant and bucket against the live project, then prepare a reviewed migration order.
6. Only after that review, explicitly authorize the migration rollout. The current build has not applied migrations or created the `format-samples` bucket.

## 2. Provide real shipment benchmark material

Ask the first pilot company for permissioned, representative examples:

- 10–20 complete shipment bundles where possible, including the documents that actually belong together.
- Master and House B/L examples, invoices, packing lists, cargo manifests, delivery orders and certificates of origin where used.
- At least five completed delivery orders (not blank templates).
- Genuine Uganda customs declarations and field-by-field ground truth checked by a qualified clearing professional.
- Poor scans, rotated pages, stamps, handwriting and multi-page tables.
- A spreadsheet of verified canonical field values for every benchmark bundle.

Keep originals and ground-truth data in the approved secure storage. Do not send passwords or provider tokens with the samples.

## 3. Obtain the official Uganda ASYCUDA contract

Before enabling Uganda XML generation, obtain from the responsible client/authority:

- A real accepted Uganda ASYCUDA XML output for the exact target regime/message type and software version.
- The complete matching XSD bundle, including local imports/includes.
- The field dictionary, mandatory/conditional rules, code lists, namespace/version details and unit/currency conventions.
- Access to the authorized test/validation environment and a documented acceptance result.

Do not substitute Antigua, Grenada, Belize or generic ASYCUDA examples. V1 generates/downloads only; it does not submit to ASYCUDA.

## 4. Configure provider accounts and authorize data access

Complete provider-console work with the account owners:

- Google Cloud OAuth client, redirect URI, Gmail Pub/Sub topic/push OIDC permissions and Google Document AI processor if OCR is approved.
- Microsoft Entra app registration, redirect URI, tenant consent and Graph mail/subscription permissions.
- Meta Business/WABA, phone-number ID, app secret, webhook configuration, approved templates and durable access token.
- Written permission to access the exact mailboxes and WhatsApp Business number. Sending permissions and notification recipients require separate approval.

Enter secrets only in the provider console or Render secret settings. Never paste service-role keys, refresh tokens, OAuth client secrets, WhatsApp tokens or customer passwords into chat or source files.

## 5. Approve malware scanning and OCR controls

- Choose an antivirus/malware scanning service and quarantine-release policy before accepting Office files as trusted inputs. The new Office parser is structural inspection only; it is not an antivirus scanner. DOCX/XLSX remain quarantined and are not enabled in the shipment pipeline.
- Choose an OCR provider only after reviewing data location, retention, contractual terms, page pricing and representative benchmark results.
- Supply labelled samples and ground truth before calibrating field correctness. OCR confidence must not be described as correctness.

## 6. Install, deploy and verify

1. When registry access is available, run `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` in the `code/` folder and commit the generated lockfile. The build environment could not reach `registry.npmjs.org` (`EAI_AGAIN`), so no incomplete lockfile is included.
2. Restore the approved database schema and migration history first.
3. Configure Render API and worker services with the server-only environment variables from `.env.example`; do not put service-role credentials in the browser.
4. Deploy API and worker together only after migrations and secrets are verified. The worker is required for queued intake, processing and notification delivery.
5. Run two-tenant isolation tests, live provider intake, storage round-trip, retry/recovery, output preview, browser tests, concurrency/load tests and a backup/restore rehearsal.
6. Start with a supervised shadow pilot. Do not claim 99% accuracy or production reliability until representative benchmark and live operational evidence pass the release gates.

## 7. Legal and operational approval

Before live customer data is processed, approve the controller/processor roles, data-processing agreement, retention/deletion rules, access roles, incident contacts, breach escalation, cross-border processing, backup policy and the applicable Uganda data-protection obligations with qualified counsel or the responsible authority.
