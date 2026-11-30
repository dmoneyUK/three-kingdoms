# UX3 Handover

## Current task: UX3-HOTFIX-01 — D22.14-R4

- **Status:** INCOMPLETE. Current source tip is `743392a454ae5065af10bf026836a45eb1ef2763` on isolated `ux3`. Owner has asked for Manager review of the current Browser evidence before further correction. R3 continuous-correction authority remains scoped to this hotfix. W1 remains paused at FE-18B2.
- **Latest exact-SHA CI:** [run 46329867528](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46329867528) on `743392a454ae5065af10bf026836a45eb1ef2763`: UX3 staging config guard PASS, Lint/Build/Fast PASS, API PASS; Browser Smoke FAIL (5 failed, 1 flaky, 6 passed); D17 deploy SKIPPED. No manual Cloudflare deployment or remote D1 migration occurred.
- **Earlier exact-SHA runs:** [46328686080](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46328686080) on `674117fe810770941a63cf42ddf2a31acb878187` passed staging, lint/build/fast and API, but Browser failed at the trace-off assertion; deploy skipped. [46326378518](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46326378518) on `3473d8ddeb4e133575b3dcbc0e658d0490101fe3` passed staging/API/config guard, Fast was 744/745, Browser was 6/12, deploy skipped.

## Implemented R4 corrections

- **R4-A, Attack/Dodge event freshness:** added same-scope read-only preview using the existing transition classifier and observed-event set; the page accepts the new snapshot in `useLayoutEffect`. A fresh journey retains center-reveal intent while its real author anchor is absent; it does not start its reveal clock or acknowledge parking until the real target and paint checks are ready. Added store and mounted-Journey regressions for stale snapshots, delayed anchors, interruption, refresh, hydration and no replay.
- **R4-B, shared H4 generation wakeup:** existing H4 placement now schedules its existing single RAF when the scoped table/display/primary generation fields change. Provider early-clear diagnostics now retain bounded reason/identity/geometry evidence while scope teardown still clears it. No solver or geometry policy changed.
- **R4-C, duplicate H4 and coordinates:** ordinary/effect-frame checks count all connected same-event H4 candidates before selecting a paint-enabled copy. Shared primary edges are compared in client coordinates; table-local rect remains for size checks. Browser fixtures cover duplicates, scaled/nonzero table origin, generation recovery, cleanup and private result visibility.
- **Browser fixture follow-up (`743392a4`):** the app calls `resumeAttackDodgeUxTraceSession()` on mount, so `trace:false` set before navigation did not persist. The test-only fixture now clears trace storage after mount and blocks trace-key persistence during gameplay; the existing no-trace-storage assertion remains.

## Latest Browser evidence requiring Manager review

Run `46329867528` reported these five failures; this evidence identifies observed results, not a proven common root cause:

1. **Shared-generation withholding:** H4 delivery remained `VISIBLE` after the test withheld the primary card's layout identity; `not.toHaveAttribute(..., "VISIBLE")` failed on both attempts.
2. **DrawTwo/PAC generation:** 15-second wait did not converge. Table and primary identities matched at `PARKED` version 3, while PAC still reported `REVEAL` version 1 and `shared-reveal` (`coherentGeneration: false`).
3. **Equipment reveal clock:** journey `revealStartedAt` remained null while H4 was `VISIBLE`; first-paint trace said `card-face-not-paint-enabled`. PAC had no shared identity and used `bottom-center`.
4. **Retaliation privacy fixture:** expected hidden target-result opacity `0`; observed `0.00216816` (retry `0.016617`). The test stopped at that paint assertion.
5. **Green Dragon Effect Frame:** follow-up journey was absent. Diagnostics showed game shell absent, no page error, one renderer-boundary error; observed reasons included `frame-not-paint-enabled` and `matching-h4-not-paint-enabled`.

The duplicate-H4 test was reported flaky; no root cause is inferred from that status alone. The Attack/Dodge test, including the real action flow and trace-off fixture, passed on run `46329867528`.

## Validation and boundaries

- Four focused R4 Node suites: **94/94 passed**; `npm run test:fast`: **745/745 passed** on the pre-`743392a4` source checkpoint. The `743392a4` test-only change passed `node --check`, targeted ESLint (0 errors; one existing Hook dependency warning in `public-card-announcement.tsx`) and `git diff --check`.
- Exact-SHA API and non-Browser CI results are listed above. No local Browser/device run was performed. No Manager acceptance, deployment, or Owner device acceptance is claimed.
- Worktree: `/Users/jingedai/.codex/worktrees/ux3-env-01a`. Commits: `3473d8d` (R4 Browser corrections), `674117f` (generation hold and directly affected boundary assertion), `743392a` (trace-off fixture). No UX2/AI Player/main changes, server/game-rule changes, CI/workflow/dependency changes, layout-solver edits, manual deployment or remote migration.

## Next bounded task

Manager: review the exact failures and evidence above, then identify any required technical correction within D22.14-R4. Continue this hotfix under the existing D22.14-R3 authorization after that review; do not resume W1. After all required technical gates pass, retain D17 automatic deployment and stop for Manager independent source review and Owner iPhone recheck.
