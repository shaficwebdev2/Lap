# Lap — Phase 172: Async Form Reset Safety

Date: 18 December 2026  
Build base: Phase 171 Prospect-to-Demo Page Transition Fix.

## Browser audit finding
A real Chromium submission test of platform company onboarding showed the API POST succeeded, but the UI then displayed `Cannot read properties of null (reading 'reset')`. The asynchronous submit handler accessed `event.currentTarget` after awaiting the network request. Browsers clear `currentTarget` once event dispatch has completed, so the post-request form reset failed and prevented the success flow from opening the newly created company workspace.

The same unsafe pattern existed in Prospect creation, platform administrator registration and support-session creation.

## Delivered
- Captured each form element synchronously at the beginning of its submit handler.
- Used the captured form reference for button lookup and post-request reset.
- Preserved request payloads, server-side validation, permission checks and success/error handling.
- Added regression tests for all four async forms.

## Verification
The company onboarding browser test is rerun against mocked API responses to verify the form resets and the new tenant's Onboarding workspace opens after a successful create response.

## Verification
- `npm test`: **732 tests; 731 passed; 0 failed; 1 skipped**.
- `npm run check`: **266 JavaScript files syntax-checked; 0 failed**.
- Chromium company onboarding test: tenant creation request succeeded once, form reset succeeded, initial password field cleared and new company Onboarding workspace opened.
- Chromium platform form test: Prospect creation, administrator registration and support-session creation each sent exactly one mocked POST and reset the form after success.
- These browser tests use mocked API responses; live backend authorization and database behavior remain unverified.
