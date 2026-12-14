# UX3 Coding Agent Handover

## UX3-CLIENT-ISSUE-01 / ROLE-REVEAL-01 correction — REVIEW_PASS_CI_STAGE_PASS_PENDING_OWNER_IPHONE

- **Current task:** fix the confirmed Bot-seat public-role placement defect only. Manager's first review of source `15e6c3d858943d7aee8f1b38f7637fa9193a8630` was `CHANGES_REQUESTED` (Standards 0; Spec P2: no role placement, so the Bot chip obscured it). Review/re-anchor record: local Manager commit `1850128867c7dde54f168d062fb3d11c1bf8cf22`, UX3 Design D22.91.
- **Second Manager review:** source `5fe1476c3a64200e4422300c5362303bc8ed18c4` passed independent source review with Standards 0 and Spec 0; the initial P2 finding is closed. Manager record: UX3 Design follow-up commit `90d9f66e0ad97cf32cff618ad5fdac10d4c81b76`.
- **Safe base:** at correction start, after preserving the pre-existing local Handover edit, this worktree fast-forwarded from `15e6c3d858943d7aee8f1b38f7637fa9193a8630` to Manager source `1850128867c7dde54f168d062fb3d11c1bf8cf22`. Read-only `git ls-remote` then verified Main `9034752c3d0127bec969ecfa1c84ce1a1483590c` and UX3 `15e6c3d858943d7aee8f1b38f7637fa9193a8630`; Main was an ancestor. No reset or stash. The later exact push and Stage result are recorded below.
- **Skill pilot:** `wtk-agent-tdd` v1.0.0, Main skill commit `4ea49ae92a667e300eb55afc1316227f41757a7a`, exact skill blob `fb3d90b1b2746f03fe1dec5f196f4888e782cfc1`. Applied only to this ROLE correction.

### Correction

The allowed public role already reached the opponent seat, but the full-seat overlay had no `.opponent-public-role` positioning rule. The static label overlapped the Bot status chip at the upper left. Added a passive, responsive center placement in `app/sequence-overrides.css`; the label remains noninteractive and within the existing hero/target card. Extended only `tests/browser/h2-dead-role-reveal.spec.mjs`: its defeated Lord Bot fixture asserts the role and Bot status/crown render, role bounds stay inside the hero card, no overlap with Bot status, Lord badge or long player name, no clipping, and the original target remains the hit target. Existing living/dying, finished desktop, viewer-switch and closed-role checks remain.

### TDD and local evidence

- **RED:** 1 valid cycle; the new defeated-Bot Browser regression failed specifically because `roleBotStatusOverlap` was `true` (expected `false`). Command elapsed `7.719s`.
- **GREEN:** 2 Browser runs, each `1/1` passed; Playwright reported `7.3s` per run and shell elapsed `7.817s` then `7.821s`. The final test includes explicit Lord-badge visibility and hero-card containment. Mobile and desktop screenshots were captured and visually inspected:
  - `tests/browser/test-results/browser/h2-dead-role-reveal-UX3-RO-07f3f--at-phone-and-desktop-sizes/role-reveal-mobile-390x844.png`
  - `tests/browser/test-results/browser/h2-dead-role-reveal-UX3-RO-07f3f--at-phone-and-desktop-sizes/role-reveal-desktop-1440x1000.png`
- **Setup failures, kept separate from RED:** (1) After the CSS edit, the first Browser start stopped before test execution because the local Worker harness found the Production build stale; `npm run build` passed in `6.178s`, then the Browser test ran. (2) A direct `node --test` invocation could not load `.tsx`; the repository's correct `node --import tsx --test` command passed the suite.
- Closed-role and existing render regression: `node --import tsx --test tests/room-safety-render.test.mjs` passed `32/32` in `1.063s`, including `UX3-ROLE-REVEAL-01 shows only allowed public roles for defeated or finished opponents`.
- Targeted ESLint for the changed Browser spec passed with 0 errors (`1.564s`); `npm run build` passed; final `git diff --check` passed. No worthwhile behavior-preserving refactor was identified.
- Pilot totals: 1 valid RED cycle; 2 GREEN Browser runs; 4 Browser command invocations including the one pre-test setup failure; 2 render-suite invocations including the wrong-runner setup failure. Executed assertion cases: Browser 3 total (1 failed RED, 2 passed); render 32 passed; 35 total case executions, 34 pass and 1 fail. No skips. Repair rounds after initial delivery: 1 Manager-requested correction. Token usage and total task elapsed time: unavailable.

### Earlier UX3-CLIENT-ISSUE-01 unit outcomes

1. Duel H4 target presentation: fixed in source `15e6c3d8`; focused regression verified full/compact/accessibility/player-segment output and fail-closed behavior when the roster target name is missing.
2. Two-player Borrowed Sword Dock target: fixed in `15e6c3d8`; server-projected `eligibleTargetIds` gates the local Dock choice and the existing Confirm action; four-player restrictions remain covered.
3. Dead-role data path: source authorization was correct; Manager's review confirmed the defect was visual placement and released this correction. No projection/API/GameRoom change was made.
4. Steal result retirement: no production patch. A focused lifecycle regression proved the visible H4/result read and retirement contract; no live timing/state evidence established an additional defect.

### Delivery boundary

- **Source and exact push head:** ROLE code source `5fe1476c3a64200e4422300c5362303bc8ed18c4`; Manager reports exact pushed candidate / PR #32 head `39c013124ce746810a1a35c1a708cd5bcb064ee9`.
- **Exact-SHA CI and Shared Staging:** run [49269940664](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49269940664) completed all five jobs successfully: config/release safety, lint/build/Fast, API/Bot, Browser Smoke, and Publish/verify. Artifact `shared-staging-release-49269940664-1` bound exact source `39c013124ce746810a1a35c1a708cd5bcb064ee9` to resolved Main template `9034752c3d0127bec969ecfa1c84ce1a1483590c`; canonical D1 was 17/17 with migration `NOOP`; Worker `bd0492d8-fb8d-4d74-a245-da5ebd0ab916`, tag `wtk-staging-49269940664-1-39c013124ce746810a1a35c1a708cd5bcb064ee9`, 100% traffic, final readback true and health PASS. Hosted game test was `NOT_RUN_BY_POLICY`.
- **Remaining gates:** PR #32 is OPEN/DRAFT against Main with exact head `39c01312`, mergeState `UNSTABLE`; no Main merge is recorded. Owner portrait-iPhone acceptance remains pending and separate from CI/Stage. No hosted gameplay or device test is claimed.
- **Next step:** STOP for Manager review of this Handover update. Do not change source, merge PR #32, start another unit or make another remote change.
