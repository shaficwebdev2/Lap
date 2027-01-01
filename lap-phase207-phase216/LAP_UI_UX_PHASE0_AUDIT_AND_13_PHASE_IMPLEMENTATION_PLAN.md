# Lap — UI/UX Redesign Programme
## Phase 0: Existing Codebase Audit and Implementation Plan

**Baseline:** `logistics-automation-phase139-release-reconciliation.zip`  
**Audit date:** 15 December 2026  
**Purpose:** preserve and improve the existing Lap product; do not replace working business logic with a visual prototype.

## 1. Audit outcome

The Phase 139 archive is a substantial application foundation, not a blank starter. It contains a company workspace, a separate private platform-owner workspace, PWA branding and shell, tenant-aware backend APIs, database migrations, security controls, document workflows, output generation and automated tests.

The UI/UX programme must be additive and contract-aware. Existing API routes, permission checks, tenant boundaries, audit records, review gates, data models and download-only XML policy are invariants unless a separately reviewed defect proves a change is necessary.

## 2. Existing product surface

### Company workspace
The existing company navigation exposes 11 areas:
1. Overview
2. Inbox
3. Shipments
4. Review
5. Missing information
6. Exceptions
7. Outputs
8. Reports
9. Team
10. Integrations
11. Settings

Manual multi-file upload, idempotent retry handling, shipment/document links, review and approval, validation blockers, output links, audit history and direct employee account creation are present in source. These must be retained and visually unified.

### Platform-owner workspace
The private `/admin` workspace exposes 11 areas:
1. Overview
2. Companies
3. Prospect CRM
4. Demo centre
5. Processing console
6. Integrations
7. Output profiles
8. Reports and usage
9. Admin access
10. Audit and security
11. Platform settings

It must remain a separately authorized control plane. The public/company-facing application must not advertise platform-owner administration or leak its navigation, data or controls.

### PWA and brand assets
The archive includes `public/index.html`, `home.css`, `home.js`, a web manifest, service worker, offline page, SVG mark/wordmark and 192px/512px icons. Authenticated workspaces and customer documents are explicitly excluded from service-worker caching. Preserve that privacy boundary.

## 3. Baseline verification performed

- `node scripts/check-source.mjs`: passed; 228 JavaScript files syntax-checked.
- `npm test`: 645 tests total; 644 passed; 0 failed; 1 skipped.
- The skipped Certificate of Origin benchmark requires an external reference PDF dataset that is not in the archive.
- Existing test coverage includes company workspace navigation, keyboard skip link, labelled landmarks, visible focus, reduced-motion support, tablet/narrow-phone layout contracts, static asset existence and duplicate HTML ID detection.
- No authenticated browser E2E, visual regression suite, live two-tenant acceptance, live scanner/provider integration test or production release certification is claimed by this audit.

## 4. Findings and risks to address during the programme

### Strengths to preserve
- Clear separation between company and platform-owner workspaces.
- Real operational views and backend API wiring already exist; do not substitute fabricated dashboard numbers.
- Tenant-scoped upload, review, approval and output controls are already represented in source.
- Existing PWA brand assets and privacy-conscious service-worker strategy.
- Strong automated test baseline and meaningful accessibility regression checks.
- Security-sensitive workflows fail closed for missing scanner configuration and excessive unresolved validation blockers.

### UI/UX improvement opportunities
- The company and platform interfaces use separate large JavaScript/CSS bundles (`review.js` ~181 KB and `admin.js` ~75 KB); refactoring must be incremental and preserve route/action contracts.
- The CSS files contain multiple responsive breakpoints and repeated media-query regions. Consolidate tokens and component rules carefully without changing layout behavior accidentally.
- Dashboard information hierarchy, chart usefulness, table density, filtering, action feedback, empty/loading/error states and mobile navigation require a systematic screen-by-screen design review.
- Existing automated accessibility tests are useful but do not prove WCAG 2.2 AA conformance; add manual keyboard, zoom, contrast, screen-reader and touch-target checks.
- No authenticated browser E2E or visual regression evidence is included. Add a repeatable browser test strategy before claiming visual or interaction completion.
- No package lockfile is present. Do not fabricate one; resolve dependency reproducibility separately when registry access is available.

### Non-negotiable product rules
- Never invent operational metrics, shipment counts, OCR confidence or performance trends. Bind dashboard values to real authorized data and show unavailable/empty states honestly.
- Keep original document evidence visible during review; extracted values must remain traceable to their source.
- Keep OCR confidence distinct from field correctness. Do not use a confidence score as a claim that data is correct.
- Missing required data or unresolved blockers must prevent output generation according to the existing server-side rules.
- V1 ASYCUDA XML remains generated for download only; do not add automatic customs submission.
- Company administrators create employee accounts directly; no invitation workflow and no employee user-management privileges.
- Keep platform-owner administration private and server-authorized.
- Do not cache authenticated pages, API responses or customer documents in the PWA service worker.
- No remote database migrations, production settings, paid services, provider credentials, Git pushes or deployments as part of a local UI phase without explicit approval and the appropriate safety gates.

## 5. Design direction

Build a calm, premium B2B logistics application: restrained navy/blue identity, neutral surfaces, clear typography, consistent spacing, compact but readable data density, deliberate status colors, crisp icons and strong focus states. Avoid generic gradients, excessive cards, decorative charts, oversized empty space and unnecessary animations.

Dashboards should follow a decision hierarchy:
1. Page purpose, selected company/context and primary action.
2. Three to five high-value operational KPIs with period/context and links to their records.
3. One or two useful trends or workload diagnostics only when the data supports them.
4. Actionable queues, exceptions and recent activity.
5. Searchable/filterable tables with useful row actions and clear detail paths.

Responsive behavior must be designed intentionally for desktop, tablet and narrow phones. On small screens, prioritize task completion, convert wide tables into useful stacked/scrollable patterns, keep primary actions reachable and avoid horizontal page overflow.

Accessibility target: design and test toward WCAG 2.2 AA, including semantic landmarks, labels, keyboard operation, visible focus, contrast, non-color status cues, reduced motion, zoom/reflow and appropriately sized touch targets. Do not claim conformance until the full pages and responsive states have been tested.

## 6. Thirteen-phase implementation sequence

### Phase 0 — Existing Codebase Audit
Completed by this document. Establish baseline, map current screens/contracts, preserve invariants and identify risks before redesign.

### Phase 1 — Branding and Design System
Review and refine the Lap logo/mark/wordmark and app icons; establish design tokens for color, typography, spacing, radius, elevation, focus, status, charts and responsive breakpoints. Create reusable buttons, inputs, badges, cards, tables, tabs, dialogs, toasts, skeletons, empty states and navigation components. Show the final logo treatment before applying it broadly if approval is needed.

### Phase 2 — Application Shell and Navigation
Unify the company application shell: responsive sidebar/navigation, top bar, page headers, breadcrumbs/context, global feedback, account menu and mobile navigation. Keep platform-owner shell separate and inaccessible to company users.

### Phase 3 — Company Dashboard
Turn the company overview into a real operational command centre: accurate KPI cards, workload trend, shipment pipeline, documents awaiting review, missing-information queue, exceptions, recent activity and contextual quick actions. All values must come from authorized backend data.

### Phase 4 — Company Operations and Shipment Management
Polish inbox, manual intake, shipment register and shipment detail journeys; implement coherent search/filter/sort/pagination, statuses, document history, links between inbox/review/exceptions/outputs and robust responsive table behavior.

### Phase 5 — Document Review Workspace
Create a high-quality evidence-first review workspace: original document and extracted fields side by side on large screens, usable stacked layout on phones, field-level source evidence, confidence/correctness distinction, conflicts, validation blockers, missing fields, approval history and safe output actions.

### Phase 6 — Company Administration
Complete and polish team, direct employee creation, role/permission presentation, account lifecycle, settings, audit access and integration setup. Preserve direct account creation and secure password-reset rules.

### Phase 7 — Platform Owner Administration
Design the private control plane as a distinct professional application for companies, prospects, demos, processing, integrations, output profiles, usage, admin access, security/audit and settings. Enforce owner/admin/support/analyst boundaries in the UI and server; never expose it in the company navigation.

### Phase 8 — Intake and Integration Management
Polish manual uploads, email, WhatsApp and integration status/configuration journeys. Make connection state, consent, last receipt, errors, retry behavior and required setup clear without exposing secrets. Keep unscanned documents quarantined.

### Phase 9 — Backend and Workflow Integration
Audit every visible action against its real API/database workflow. Remove inert controls and misleading success states; implement loading, success, partial, empty, blocked and error feedback; preserve idempotency, authorization, audit and server-side validation.

### Phase 10 — Responsive Design and Accessibility
Complete desktop/tablet/mobile behavior and accessibility review across all company and platform-owner pages. Test keyboard-only use, focus order, zoom/reflow, contrast, screen readers, touch targets, reduced motion and narrow-screen task completion.

### Phase 11 — Interaction Quality and UX Polish
Run a complete interaction inventory; improve microcopy, confirmations, undo/recovery where safe, table ergonomics, bulk-action safeguards, contextual help, search/filter persistence, notification behavior and consistent feedback. Remove duplicate patterns and visual inconsistencies.

### Phase 12 — End-to-End Acceptance and Handoff
Run automated tests, browser E2E, visual regression, accessibility checks, responsive-device checks and role/tenant negative tests where authorized. Produce screenshots, test evidence, known limitations, release checklist and a clean handoff archive. Deploy only after explicit approval and release gates.

## 7. Definition of done for each phase

A phase is complete only when:
- The affected screens and existing implementation have been read first.
- Existing behavior and API contracts are preserved or intentionally migrated with tests.
- The changed screens work with real backend data; no fabricated dashboard figures are introduced.
- Loading, empty, error, success and blocked states are covered where relevant.
- Desktop, tablet and phone layouts are checked.
- Keyboard/focus and accessible naming are checked for changed controls.
- Automated checks and the full regression suite pass, or any failure is explicitly documented and resolved before proceeding.
- A phase report records files changed, behavior added, tests run, results, remaining external gates and the next phase.

## 8. Current phase status

**Phase 0: COMPLETE — source audit and programme plan recorded.**  
**Phase 1: NOT STARTED.**  
No product source files were modified during Phase 0. This phase is an audit/plan only; it does not claim a redesigned UI, browser acceptance, WCAG conformance or production readiness.
