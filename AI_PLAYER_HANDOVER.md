# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

**Status: PENDING_REVIEW — APC-000010 D100-A late third-send receipt correction delivered.** D101-A and D101-B remain scoped PASS; D102 and B5 remain held.

## Current correction

- Design authority: [D101.3 disposition](https://github.com/dmoneyUK/three-kingdoms/blob/82d616300aa2a6f470c3245d6a313151c8ddb151/docs/AI_PLAYER_DESIGN.md#d1013-independent-disposition-on-5fa03ce7). Main `b73a7071b1a42a25a659e71193f25ff60973e51c` is an ancestor of this delivery.
- Source: [`8daf7567e37126f10567b0eb57159c528e464327`](https://github.com/dmoneyUK/three-kingdoms/commit/8daf7567e37126f10567b0eb57159c528e464327). Only `worker/bot-progress-do.ts` and its state regression file changed.
- A newly completed accepted or ambiguous receipt extends an already-armed final deadline monotonically to at least `completedAt + 60s`, for the same still-issued ticket, whether the receipt is the current third send or an older in-flight send. Its watchdog preserves the deadline and active mutation wake. Rejected sends, unresolved sends, alarm/reload, already claimed tickets and terminal tickets do not rearm or revive grace. The three-send cap remains unchanged.
- Existing D100/D101 evidence and AUTO-9 history were preserved; no D101-A/B implementation or status was changed.

## Validation and Shared Staging

- The new controlled-clock regression failed before the fix (`81,000` ms retained versus `140,999` ms required), then passed for both accepted and ambiguous late third-send receipts. It verifies the same ticket remains claimable after the prior deadline, the valid mutation wake is honored, no fourth send occurs, and the receipt outcome is retained.
- Full focused state file: **68/68 passed** (`node --test --import tsx tests/bot-orchestrator-state.test.mjs`); targeted ESLint and `git diff --check` passed. Existing tests also retain finite no-receipt timeout, three definite rejections, old-send late receipt, and no resurrection after terminal failure.
- Exact-SHA [GitHub Actions 48746745199](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48746745199), attempt 1, passed all five jobs: API/Bot **635 total / 631 passed / 4 skipped / 0 failed**; Fast **1,369/1,369**; Local Browser Smoke, Staging safety/config and Shared Staging publish/readback all passed.
- Shared Staging deployed the exact source/tag to isolated Worker version `483fb99f-3f40-40db-83b1-203426ec3d78` at **100%**; final readback matched, read-only Health passed, and migration was `NOOP` with the canonical 16/16 migration ledger. Production was not deployed or modified. No hosted game or room operation was performed (`NOT_RUN_BY_POLICY`).
- Prior D100 and D101-A/B implementation evidence remains at [the previous handover](https://github.com/dmoneyUK/three-kingdoms/blob/d93749a29df5467d8def73ac2dc150b2514319c2/AI_PLAYER_HANDOVER.md); its exact-SHA CI and Staging evidence are unchanged.

## Review gate

Manager independently reviews source SHA `8daf7567e37126f10567b0eb57159c528e464327` and exact Actions evidence. Remain `PENDING_REVIEW`; no Main promotion or D102/B5 work is started by this delivery.
