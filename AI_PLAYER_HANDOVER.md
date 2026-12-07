# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Verified source SHA: `e5111914807f1925309d13dcddd505e7f34919f5` | Main baseline: `b16ca4ee42240bc81797b70601fd2c7f90a0512b` | Main sync merge: `e5111914807f1925309d13dcddd505e7f34919f5` | D99.5 source fix: `85852c6e1b650386aaaa61a25bd8c3a8ea007f0e`.

**Status: PENDING_REVIEW.** Manager's CHANGES_REQUESTED items D99.5 R1–R3 are implemented in the D99.5 source fix. The latest Main is merged, and the merged source passed exact-SHA CI/CD. Do not self-accept or start B5. Owner device/product acceptance remains separate.

## D99.4 WP1–WP5 evidence

| Package | Result |
| --- | --- |
| WP1 — deterministic failure and completion evidence | Delivered. D99-L13 injects a real post-commit successor-read failure after canonical Work is consumed; Queue/DO recovery records `prior_work_terminal` and advances to a fresh legal Bot action. Diagnostics remain sanitized. |
| WP2 — fenced snapshot-derived results | Delivered and retained. R1 requires exact room/decision/actor/revision evidence for terminal prior Work; stale action identity is retired and recovery is successor-only. Positive and negative correlation cases pass. |
| WP3 — canonical classifier and protected Work insertion | Delivered. R2 makes rejected/missing protected Work a typed retry with bounded 1s/5s backoff and terminal failure at the existing cap. D99-L14 verifies one transient recovery and three real protected-insert failures via local Worker/D1/DO/Queue, without phantom Work, budget reservation, game mutation or a final hot alarm. |
| WP4 — mutation-intent lifetime | Existing D99 implementation retained. Turn-boundary renewal, late-writer fencing and mutation-race coverage pass in the full API/runtime suite, including D99-L09 and R24/T16/T17. |
| WP5 — regressions and delivery | Exact-SHA Actions [#47944024305](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47944024305) passed all jobs. API: 612 tests, 608 pass, 4 skipped, 0 fail; Bot Runtime: 122 tests, 120 pass, 2 skipped, 0 fail; D99-L13/L14 pass; normal-paced D95 regressions: 2/2. Lint, build, fast tests, local Browser Smoke and Staging safety checks passed. |

## Staging and boundaries

- Shared Staging release for run #47944024305: source `e5111914`; Worker version `c46ef2ed-188b-433d-8e2f-3e19525a0c3f`, tag `wtk-staging-47944024305-1-e5111914807f1925309d13dcddd505e7f34919f5`, 100% traffic and final readback confirmed. Health passed. Migration was `NOOP` (`canonical-ledger-current`); active-room preflight found 0 rooms.
- `HOSTED_GAME_TEST=NOT_RUN_BY_POLICY`. No hosted game or room cleanup was run. Production was untouched. No workflow, schema, infrastructure, game-rule or outbox changes were made.
- Residual D99.3 risk remains: process death after a late canonical D1 commit and before the recovery callback is not made absolutely live without a separately authorized atomic continuation/outbox design. The uploaded incident's exact interleaving remains unconfirmed.
- No unrelated legacy hosted-helper edits are included. The separate primary WTK worktree was left untouched.

## Current checkpoint

Independent Manager review of D99.5 source, regression tests and exact-SHA CI/Staging evidence. Keep B5 held until review clears this checkpoint; Owner iPhone/product acceptance is still required separately. No Production work.
