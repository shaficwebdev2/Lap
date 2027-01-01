# Phase 191 — Shared UI/UX and Motion Accessibility

## Source outcome
Retained the existing Lap visual system and the Phase 186/189 design work rather than replacing working screens with a generic redesign. The current source contains responsive navigation, card/table layouts, focus-visible states, modal feedback, notice transitions, content-entry motion and reduced-motion overrides in both workspaces.

## Quality rules enforced by this phase

- Motion is short, purposeful and never required to understand state.
- `prefers-reduced-motion: reduce` disables non-essential transitions/animations.
- Keyboard focus remains visible; labels and landmarks remain available.
- Mobile navigation remains usable at narrow widths; touch targets remain practical.
- Loading, success, warning and error feedback must not rely on colour alone.
- Do not animate large layout regions in a way that causes scroll jumps or blocks task completion.

## Verification

- `test/review-motion-accessibility.test.mjs`
- `test/phase-157-workspace-boundary-and-markup.test.mjs`
- `test/pwa-shell.test.mjs`

## Remaining acceptance

Run visual/browser checks on a narrow Android viewport, tablet and desktop; verify keyboard-only navigation, screen-reader names, reduced-motion emulation, long tables, dialogs and slow-network skeletons. Automated CSS/source checks cannot replace that review.
