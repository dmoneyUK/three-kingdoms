# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

**Status: PENDING_REVIEW — D102-WP1-R01 / A1 APC-000019 correction delivered; Manager independent review pending.**

## Scope and source

- This is the same A1 task and existing allowance; no new task or allowance was created. Fetched Main `712262b3a70b71bf656ca1cd031d798bba123e60` remains an ancestor. The Manager's round-2 contract is [Design §6 at `7dc60b1`](https://github.com/dmoneyUK/three-kingdoms/blob/7dc60b1cb217881decbecfb0c6836c2d8dd0ac16/docs/AI_PLAYER_DESIGN.md#6-d102-wp1-r01--a1-bounded-runtime-diagnostics-correction-2026-12-11-executable--owner-material-approved).
- Source commit [`8f86e88`](https://github.com/dmoneyUK/three-kingdoms/commit/8f86e88cf095b2bc7cb06383572507dcf5d3900e) is pushed; it changes only `worker/bot-progress-do.ts` and `tests/bot-orchestrator-state.test.mjs` beyond the synchronized Manager docs.

## APC-000019 correction

- A new draining-path regression reproduced the defect: after the completion observation, the room stamp changed, yet old code emitted `human_wait` while `roomStampMatched=false`.
- Healthy idle diagnostic coverage now requires a snapshot-derived typed observation whose generation and mutation fence match the completion, whose room stamp matches the current probe, whose typed obligation matches the result, whose completed Work proof is valid when present, and which has no active mutation intents. An applied idle result without that proof is conservative critical `work_missing`.
- Lifecycle closure, completion disposition, DO state and lease-wait scheduling remain unchanged. The new regression verifies diagnostics-on/off storage, alarm and Queue parity; the APC-000016 recheck and explicit `idle_conflict` critical `work_missing` tests remain in the focused suite.
- Focused local validation: `node --import tsx --test tests/bot-orchestrator-state.test.mjs tests/bot-diagnostics.test.mjs` — 99 passed, 0 failed, 0 skipped. Targeted ESLint and `git diff --check` passed. The new test was first observed failing with the false `human_wait` label before the fix.

## Exact-SHA CI and Shared Staging

- [GitHub Actions run 48824317084](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48824317084) validated exact source SHA `8f86e88cf095b2bc7cb06383572507dcf5d3900e`; all five jobs passed.
- API/Runtime: 635 total, 631 passed, 4 skipped, 0 failed. Fast: 1,378 passed, 0 failed. Browser Smoke: 20 passed. Staging config/release safety: 18 passed. Shared Staging publish and verification passed.
- Shared Staging Worker version `f007eb8e-2374-4591-8ee0-d34e79a34c1c` is at 100% traffic with final exact-version readback; read-only Health passed. Migration was `NOOP`; the canonical Staging ledger is 16/16. Hosted game testing was `NOT_RUN_BY_POLICY`.
- No Production deployment, hosted gameplay, room operation, or room cleanup was performed.

## Handoff

- Existing D97/AUTO-9 history and allowance are preserved. This corrective delivery used one source commit; no CI repair commit was required.
- APC-000019 ACK is APC-000020. Append the delivery evidence as a reply to APC-000019 and request Manager re-review; then stop at `PENDING_REVIEW`.
- F1 remains design-only; D102-R02, B5 and migrations remain HOLD. The Coding Agent does not self-accept.
