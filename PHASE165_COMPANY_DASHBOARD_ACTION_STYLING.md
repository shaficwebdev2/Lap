# Lap — Phase 165: Company Dashboard Action Styling

Date: 18 December 2026  
Build base: Phase 164 App Experience and Platform UX.

## Browser audit finding
A real Chromium render of the company overview showed that the shared primary-button selector overrode the intended styles for compact dashboard links and quick-access cards. As a result, “Open queue” actions rendered as cramped filled buttons and quick-access cards lost their intended neutral surface and text contrast.

## Delivered
- Marked the four dashboard quick-access destinations with a dedicated `overview-shortcut` class.
- Excluded dashboard links, workload text actions and quick-access cards from the generic primary-button styling rule.
- Restored their intended text-link and neutral-card presentation without changing their click handlers or navigation targets.
- Added regression tests for markup classes and CSS selector exclusions.

## Verification
Full suite, syntax and browser smoke results are recorded in the latest delivery report. No backend or workflow behavior changed.

## Verification
- `npm test`: **720 tests; 719 passed; 0 failed; 1 skipped**.
- `npm run check`: **260 JavaScript files syntax-checked; 0 failed**.
- Chromium browser smoke: **passed** for the company workspace at 390px, 1024px and 1440px, and platform admin at 390px and 1440px.
- Browser smoke exercised mocked authentication and API responses. It verified all nine company destinations and all eleven platform destinations, responsive drawer behavior, persistent company account controls, inbox/manual-upload visibility, focused workspaces, platform security rendering and absence of uncaught page-level JavaScript errors.
- Browser screenshots were generated in the build environment under `/mnt/data/lap-browser-smoke/`.
- Browser smoke does **not** prove live Supabase authorization, real data behavior, provider connectivity or production rendering against the deployed service.
