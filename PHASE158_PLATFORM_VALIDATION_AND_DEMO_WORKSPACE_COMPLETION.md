# Lap — Phase 158 Platform Validation and Demo Workspace Completion

Date: 17 December 2026  
Build base: Phase 157 Workspace Boundary and Navigation Hardening

## Platform company workspace

Added a dedicated `Validation & calibration` tab to the platform administrator's company detail workspace. Platform administrators can now:

- Inspect versioned tenant validation profiles.
- Create a new profile version or update an existing version.
- Publish a validated profile for shipment checks.
- Record a mandatory audit reason for profile changes.
- Review historical calibration/evaluation records.
- Record calibration and independent held-out evaluation datasets with exact correctness labels, confidence values, computed SHA-256 digest, metrics and calibration bins.

The company `/review` application no longer exposes validation profile or calibration configuration. Legacy tenant routes return `403 PLATFORM_ADMIN_ACCESS_REQUIRED`.

## Platform demo workspace

Expanded the `/admin` demo workspace with:

- Document upload, clean-scan preview and processing queue actions.
- Human extraction review with source-document preview, evidence, OCR confidence, extraction confidence, field risk and review revision.
- Explicit confirm/correct field decisions with required reasons and immutable revision binding.
- Prospect-approved CSV and XML output preview profile creation; XML requires a local XSD bundle.
- Demo usage quota management.
- Release gate inspection and release-evidence recording.
- Pause, resume, close, legal hold and retention review actions.
- Results report retrieval.
- Prospect conversion into a fresh production tenant, with explicit confirmation and no automatic demo document transfer.

Demo output remains watermarked, isolated from production and never submitted to ASYCUDA. Demo processing remains fail-closed when worker or scanner configuration is unavailable.

## Verification

- Automated suite: 703 passed, 0 failed, 1 skipped.
- JavaScript syntax: 253 files passed.
- HTML static checks: no duplicate IDs or unlabeled static form controls in either workspace shell.
- Server routing includes the platform validation-profile and extraction-calibration API.
- Platform validation RPCs are service-role-only and record platform audit events.

## Deployment and production caveats

The migration `20261217120000_phase_158_platform_validation_profile_control.sql` has been added but has not been applied to Supabase in this review environment. Platform validation UI/API calls will require this migration before use.

Release preflight remains blocked because this environment has no Supabase URL/keys, integration encryption key, platform bootstrap admin ID, ClamAV host, provider OAuth/webhook credentials, or package lockfile. No live database migration, provider connection, authenticated browser test or Render deployment was performed.

## Additional pre-demo verification notes

- The six document benchmark scripts (BOL, invoice, packing list, cargo manifest, delivery order and certificate of origin) were invoked, but each requires `LOGISTICS_TEST_DATASET_DIR` / `LOGISTICS_DATASET_DIR`, which was not supplied. These are unexecuted benchmark checks, not passing accuracy evidence.
- A local Chromium smoke attempt did not complete in this runtime. Static HTML checks and JavaScript syntax checks passed, but no visual browser screenshot or authenticated role walkthrough is claimed.
- An offline and online attempt to create `package-lock.json` could not reach the npm registry. No partial lockfile was added.
- Release preflight was executed and returned `BLOCKED`; it enumerates missing environment configuration, ClamAV, provider credentials and the lockfile. No secret values were printed or changed.
