# UX3 Coding Agent Handover

## UX3-VISUAL-01 R2-A → R2-B — implementation corrected; exact-SHA retry pending

**Status:** R2-A/R2-B implementation and local regressions pass after correcting the first Browser Smoke failure. Exact-SHA run `47928972192` for `48cf8e12aa4edd4b2ca2b38fa9b5871c93a21111` failed only in Local Playwright Browser Smoke; Publish and verify Shared Staging was skipped, so this attempt made no Staging write. The follow-up correction is being committed through the existing shared workflow; no CI/CD file is changed.

### R2-A — shared concealed-card back and result sizing

- `ConcealedCardBack` now supplies the existing canonical `/assets/ui/card-back-bg.webp` artwork and neutral result styling to target-pool backs, observer Draw backs, and anonymous Steal/Retaliation results. The result parent retains its accessible label and result identity; the anonymous child remains `aria-hidden` and carries no card ID.
- Target-pool geometry and interactions remain 44×66 with the existing 3px gap (Fanjian keeps its 2px gap). Draw now uses `layoutPublicResultCards` with the existing 90px maximum, 42px minimum, result aspect ratio and 6px gap, then `publicStationaryCardPlacement` with client dimensions converted once through the measured table scale. The route shrinks to the measured recipient seat during its first leg and retains the 800ms reveal and 380ms move.
- A stationary passive Draw reveal no longer cancels solely for H4, PAC or seat overlap; it remains pointer-inert below those foreground layers. Active priority stages, Details, reduced motion, geometry/scope invalidation and the existing painted MOVE obstacle checks still cancel safely.

### R2-B — shared miniature CardFace

- Replaced `public-thumbnail` density with `miniature` at the existing direct/grouped public journey callsites and LocalPlayerDock equipment/judgement faces. Full CardFace remains the default and retains its category text.
- Miniatures share one width-based face, rank/suit badge and name style; category text is omitted, names use natural wrapping/discretionary breaks without forced short-word splitting, and existing outer selection, identity, inspection and arrival owners remain in place.
- Updated the actual gameplay Browser assertions to compare a parked Attack with equipped equipment at phone size, and updated the width/long-name typography regression. The seven affected real-gameplay cases were run locally after the correction and passed.

### First exact-SHA failure and evidence-driven correction

- [Run 47928972192](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47928972192): API/Bot, lint/build/Fast, and Staging config/release-safety jobs passed. Browser Smoke failed in seven cases; publish was skipped. The two anonymous Draw cases still expected the retired gold border, 4px radius, striped CSS and 44×66/3px geometry. Assertions now match D22.57: neutral gray border, 6px radius, canonical `card-back-bg.webp`, and the shared result layout's CSS-local width (42–90px), 156:108 ratio and 6px gap.
- Five miniature assertions failed. Four geometry failures exposed a real CSS omission: the base `.played-card > i` retained a 2px rank/suit border and the glyph retained a 1px top margin. The single miniature CSS owner now clears those inherited dimensions and sets a shared compact line height. A phone Browser measurement changed badge height from 15.75px to 11.03px on the 50.16px CardFace; Attack and Dodge remain readable. The remaining assertion sampled a 380ms name-size transition at 8.8px; the regression now waits for the final miniature size without changing the UI animation.
- The equipment comparison now normalizes actual mounted CardFaces to equal CSS content width before comparing shared padding and width-responsive typography; this avoids treating role-owned outer borders as inner typography differences. The real outer borders remain in place.

### Verification

- `npm run build` after the miniature CSS correction — **passed**.
- Focused local real-gameplay Browser regression: seven cases for Draw, DrawTwo, Duel, Attack/Dodge, Harvest and Equipment arrival — **7 passed**. These use the local Worker, not hosted Staging.
- Focused Node regressions: `node --import tsx --test --test-concurrency=1 tests/ux3-public-draw-journey.test.mjs tests/target-card-picker.test.mjs tests/ux3-public-journey-runtime.test.mjs tests/ux3-zone-transition-views.test.mjs` — **62 passed, 0 failed**.
- Targeted ESLint for the changed Browser spec, `node --check`, and `git diff --check` — **passed**.
- Main freshness checked: `origin/main` `1226923a3f751387f32e48a586fda8fed4b5e038`; merge base with UX3 `d8c221b15cd800b8b4ab98a9fbd987f3204149d4`. The Main-only delta is three governance/coordination documents; no shared product-source delta was found. No Main or AI branch was modified.
- Unified CI configuration was not changed. Before submission, GitHub showed no queued or in-progress UX3/AI Staging jobs. The pinned shared workflow uses a common `queue: max` concurrency group; its publish job reads active-room count and the live Worker deployment/version baseline, checks the baseline again before publish, then verifies exact version, 100% traffic, health and final readback. Its Browser suite runs against the local Worker; the workflow does not run hosted gameplay or clean rooms. Local Cloudflare credentials were unavailable, so no separate local live-version read was made; the authenticated job owns those checks. `HOSTED_GAME_TEST=NOT_RUN_BY_POLICY`.

### Delivery boundary / handoff

D22.58 requires the existing shared safety checks; the Owner's explicit shared-queue instruction resolves the older separate reservation requirement. The baseline below is the last observation from the prior V1/V2 run, not a live read for R2; the shared publish job captures the current live baseline itself:

STAGING_PREDEP_EXPECTED version=f6c27728-e294-46cd-b7b1-87c4e5615ae9 tag=ux3-staging-47884344711-1-cbe7fbd4a153005a53f19f92410986740979fbd0

**Next:** Submit the corrected task-numbered material commit and observe its exact-SHA CI. Only if all validation jobs pass may the existing shared publish job perform its live Staging checks and deployment. Do not edit CI, run hosted game smoke/cleanup, or resume W1. Record exact deployment evidence afterward, then stop for Manager source review and Owner iPhone visual acceptance; neither is self-accepted.

The detailed pre-R2 V1/V2 deployment and historical smoke evidence remains available in the prior handover at base commit `ce5ef3abf97c6780d90d945ff7454277acdca0e9`.
