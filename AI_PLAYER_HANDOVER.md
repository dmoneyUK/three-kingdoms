# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

**Status: PENDING_REVIEW — D102-WP1-R01 A1 APC-000016 correction delivered; Manager independent re-review pending.**

## Scope and source

- This is the same A1 task and existing correction round, not a new task or allowance.
- Main `712262b3a70b71bf656ca1cd031d798bba123e60` is an ancestor of the AI branch. The current Design correction is `8e19e617969acd2dce99a3e309dc7994ca748d75`.
- Corrective source commit: `2eff991d666179a56076264f3340e2463b674045`, pushed to `feature/smart-bot-player`.
- This correction changes only `worker/bot-progress-do.ts` and `tests/bot-orchestrator-state.test.mjs`.

## APC-000016 correction

- `finish()` now accepts ordinary idle coverage only when the typed idle observation was applied and the final state remains idle. Stale, expired, superseded, or rechecked observations retain reconciliation coverage.
- Explicit `idle_conflict` remains critical `work_missing`.
- Added a deterministic room-stamp-change idle-human regression. It confirms the stale observation reports `reconciliation_scheduled` with `room_stamp_changed`, while generation, alarm, scheduled state, and Queue effects retain their expected semantics. The test also verifies diagnostics-enabled and diagnostics-disabled state parity.
- The regression was observed failing before the fix because stale evidence incorrectly produced `human_wait` coverage.
- Focused local validation: `node --import tsx --test tests/bot-orchestrator-state.test.mjs tests/bot-diagnostics.test.mjs` — 98 passed, 0 failed, 0 skipped. Targeted ESLint and `git diff --check` passed.

## Exact-SHA CI and Shared Staging

- [GitHub Actions run 48816841984](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48816841984) validated exact source SHA `2eff991d666179a56076264f3340e2463b674045`; all five jobs passed.
- API/Runtime: 631 passed, 4 skipped, 0 failed (635 total). Fast: 1,377 passed, 0 failed. Browser Smoke: 20 passed. Staging config/release safety: 18 passed, 0 failed. Shared Staging publish and verification passed.
- Shared Staging release artifact confirmed the exact source SHA, resolved Main template `712262b3a70b71bf656ca1cd031d798bba123e60`, migration `NOOP` (canonical ledger 16/16), and Worker version `8f042ee2-02e8-4fa4-9f4b-1eda2e6e31ef` at 100% traffic with final version readback. Health passed. Hosted game test was `NOT_RUN_BY_POLICY`.
- No Production deployment or game/room operations were performed.

## Handoff

- Existing D97/AUTO-9 history and allowance are preserved; no new allowance was created. One corrective source commit was used; no CI repair commit was needed.
- APC-000016 ACK is recorded as APC-000017. Append the delivery evidence as a reply to APC-000016, then notify the existing idle Manager thread once for independent review.
- F1 remains design-only; D102-R02, B5, and migrations remain HOLD. This delivery is `PENDING_REVIEW`; the Coding Agent does not self-accept.
