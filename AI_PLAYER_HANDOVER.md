# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

**Status: PENDING_REVIEW — D102-WP1-R01 A1 bounded Runtime Diagnostics correction delivered; Manager independent review pending.**

## Scope and source

- Implemented only APC-000013 / Design §6 A1. D100/D101 remain accepted; no D102-R02, F1, B5, schema/migration, scheduler state-machine, canonical-write, lease/Queue, game-rule, public DTO or shared CI changes were made.
- Main `712262b3a70b71bf656ca1cd031d798bba123e60` is an ancestor via sync commit `66b39b0c5c6b5f07631d4d990e02198565745021`; AI design baseline was `80c374319b7fa06210a8bf331b699c678f1ecbb7`.
- Source commit: [`fdb2dc42ee60932c5e5cbb22a248a6df23e321c6`](https://github.com/dmoneyUK/three-kingdoms/commit/fdb2dc42ee60932c5e5cbb22a248a6df23e321c6), pushed to `feature/smart-bot-player`.
- Changed only `worker/bot-progress-do.ts`, `worker/bot-diagnostics.ts`, `tests/bot-orchestrator-state.test.mjs`, and `tests/bot-diagnostics.test.mjs` in the A1 source commit.

## Correction and local validation

- `/complete` diagnostics now keep the typed `observedObligation` separate from the sanitized proposed obligation label. `expectedObligationKind` derives only from the typed observation.
- Idle completion is `human_wait` only for typed human-action evidence; `terminal` only for verified missing/finished rooms; and critical `work_missing` for observed Bot/timer/immediate obligations or unproven/invalid states. Timer coverage requires a typed server timer, not a displayed deadline.
- Recovery diagnostics report bounded outcomes from already-read state: terminal, active lease/retry, D1 read failure, scheduled/reconciled, or unverified. No new authority fields or cross-store reads were added.
- Targeted local run: `node --import tsx --test tests/bot-orchestrator-state.test.mjs tests/bot-diagnostics.test.mjs` — **97 passed, 0 failed, 0 skipped**. Seven new A1 regression tests covered typed obligations, diagnostic-on/off state parity, timer and human waits, terminal proof, and recovery outcomes.
- Targeted ESLint and `git diff --check` passed.

## Exact-SHA CI and Shared Staging

- Exact source Actions [48809055029](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48809055029) completed **success** on `fdb2dc42ee60932c5e5cbb22a248a6df23e321c6`; all five jobs passed.
- API/Runtime: **635 tests, 631 passed, 4 skipped, 0 failed**. Fast: **1,376 passed, 0 failed**. Browser Smoke: **20 passed**. Staging config/release safety: **18 passed**. Shared Staging publish and readback: passed.
- Shared Staging Worker `three-kingdoms-ai-staging` deployed version `df660501-3083-4e00-b9be-0ff00ed12957` at **100% traffic**, with final exact-version readback. Health returned `{"ok":true,"worker":"available"}`; migration was `NOOP` (canonical ledger 16/16). Hosted game test: `NOT_RUN_BY_POLICY`.
- Sanitized release evidence is attached to run 48809055029 (`shared-staging-release-48809055029-1`). No Production deployment, hosted game or room operation occurred.

## Handoff boundaries

- Existing D97/AUTO-9 history and repair allowance were not reset; no CI repair commit was needed.
- F1 remains design-only pending GPP architecture review. D102-R02, B5 and migrations remain on HOLD. This delivery awaits independent Manager review; do not mark ACCEPTED from the Coding Agent side.
- APC-000013 ACK is APC-000014. Append the A1 delivery evidence as a `DELIVERED` reply to APC-000013, then notify the idle Manager thread once.
