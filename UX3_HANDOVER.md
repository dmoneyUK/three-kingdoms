# UX3 Coding Agent Handover

## UX3-VISUAL-01 R2-A → R2-B — local implementation complete

**Status:** Both checkpoints and targeted regressions pass. Owner clarified the Shared Staging rule: no separate inter-agent reservation is needed; the shared deploy job serializes UX3/AI and waits behind an active deployment. Candidate is being submitted through the existing shared workflow; no CI/CD file is changed.

### R2-A — shared concealed-card back and result sizing

- `ConcealedCardBack` now supplies the existing canonical `/assets/ui/card-back-bg.webp` artwork and neutral result styling to target-pool backs, observer Draw backs, and anonymous Steal/Retaliation results. The result parent retains its accessible label and result identity; the anonymous child remains `aria-hidden` and carries no card ID.
- Target-pool geometry and interactions remain 44×66 with the existing 3px gap (Fanjian keeps its 2px gap). Draw now uses `layoutPublicResultCards` with the existing 90px maximum, 42px minimum, result aspect ratio and 6px gap, then `publicStationaryCardPlacement` with client dimensions converted once through the measured table scale. The route shrinks to the measured recipient seat during its first leg and retains the 800ms reveal and 380ms move.
- A stationary passive Draw reveal no longer cancels solely for H4, PAC or seat overlap; it remains pointer-inert below those foreground layers. Active priority stages, Details, reduced motion, geometry/scope invalidation and the existing painted MOVE obstacle checks still cancel safely.

### R2-B — shared miniature CardFace

- Replaced `public-thumbnail` density with `miniature` at the existing direct/grouped public journey callsites and LocalPlayerDock equipment/judgement faces. Full CardFace remains the default and retains its category text.
- Miniatures share one width-based face, rank/suit badge and name style; category text is omitted, names use natural wrapping/discretionary breaks without forced short-word splitting, and existing outer selection, identity, inspection and arrival owners remain in place.
- Updated the actual gameplay Browser assertions to compare a parked Attack with equipped equipment at phone size, and updated the width/long-name typography regression. Browser tests were syntax-checked only; they were not run locally.

### Verification

- Focused Node regressions: `node --import tsx --test --test-concurrency=1 tests/ux3-public-draw-journey.test.mjs tests/target-card-picker.test.mjs tests/ux3-public-journey-runtime.test.mjs tests/ux3-zone-transition-views.test.mjs` — **62 passed, 0 failed**.
- Targeted ESLint over all changed TS/TSX/MJS files — **passed**. The first lint pass found two test-only issues (unused local and `children` passed as a prop); both were corrected and the full targeted lint rerun passed.
- `node --check` for `tests/browser/card-face-typography.spec.mjs` and `tests/browser/public-outcome-h4-render-real-gameplay.spec.mjs` — **passed**.
- `git diff --check` — **passed**.
- Main freshness checked: `origin/main` `1226923a3f751387f32e48a586fda8fed4b5e038`; merge base with UX3 `d8c221b15cd800b8b4ab98a9fbd987f3204149d4`. The Main-only delta is three governance/coordination documents; no shared product-source delta was found. No Main or AI branch was modified.
- Unified CI configuration was not changed. Before submission, GitHub showed no queued or in-progress UX3/AI Staging jobs. The pinned shared workflow uses a common `queue: max` concurrency group; its publish job reads active-room count and the live Worker deployment/version baseline, checks the baseline again before publish, then verifies exact version, 100% traffic, health and final readback. Its Browser suite runs against the local Worker; the workflow does not run hosted gameplay or clean rooms. Local Cloudflare credentials were unavailable, so no separate local live-version read was made; the authenticated job owns those checks. `HOSTED_GAME_TEST=NOT_RUN_BY_POLICY`.

### Delivery boundary / handoff

D22.58 requires the existing shared safety checks; the Owner's explicit shared-queue instruction resolves the older separate reservation requirement. The baseline below is the last observation from the prior V1/V2 run, not a live read for R2; the shared publish job captures the current live baseline itself:

STAGING_PREDEP_EXPECTED version=f6c27728-e294-46cd-b7b1-87c4e5615ae9 tag=ux3-staging-47884344711-1-cbe7fbd4a153005a53f19f92410986740979fbd0

**Next:** One coherent task-numbered material submission is in progress through the shared exact-SHA CI/Shared Staging path. Do not edit CI, run hosted game smoke/cleanup, or resume W1. After exact CI/deployment evidence is recorded, stop for Manager source review and Owner iPhone visual acceptance; neither is self-accepted.

The detailed pre-R2 V1/V2 deployment and historical smoke evidence remains available in the prior handover at base commit `ce5ef3abf97c6780d90d945ff7454277acdca0e9`.
