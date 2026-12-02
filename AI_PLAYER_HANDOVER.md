# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`  
Design reviewed: **AIP-D71 (2026-12-02)** under **AIP-AUTO-8**  
Task: **AIP-BOT-PROGRESS-01 — PENDING_REVIEW; full-match is optional ad hoc under D71 and not an acceptance gate**

## Final source delivery

- Baseline: `1b9d9ba1cf845d2cdb93c6784efbe42ba7f7e25d`.
- Initial runtime submission: `a57cd64e7b3ac4edf94c4494e6aefaed445bbee2`.
- Material repairs used: `eeeeb641a2574c517948648c89ecaa53532a88f1`, `82fabfb51c53e8094d44df98f8f1140d043d02ae`, `57a51e721c1448b5d8841a698da219e1e7f72f27`, and final `cf88dab0b908957f0e4e26e8ea1f7df50d9d6c7e`.
- Final source is pushed to `origin/feature/smart-bot-player`; worktree is clean. The implementation contains the isolated Queue producer/consumer, room-scoped Durable Object alarm recovery, D1 `bot_work` durable handoff rows, pacing and duplicate/revision fences, and canonical actor revalidation. No Cron, browser polling, Worker sleep, step-limit increase, Production resource or direct D1 mutation was added.

## Validation and exact CI/CD evidence

- Focused local tests: targeted continuation/progression/staging Node tests **23 passed, 0 failed**; isolated Bot Scheduler API suite **37 passed, 0 failed, 1 expected skip**; independent Yue Jin retry **6 passed, 0 failed**. `npm run build`, targeted ESLint and `git diff --check` passed. The full local API suite is not claimed because its first proxy run had a known Wrangler socket-disconnect transient; the affected six-test retry passed independently.
- GitHub Actions run [46916121153](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46916121153), exact head SHA `cf88dab0b908957f0e4e26e8ea1f7df50d9d6c7e`: Lint/Fast job `143603985099` **success**, API job `143603887458` **success**, Browser job `143603888189` **success**, Staging job `143603886960` **failure**, Production job `143603889068` **SKIPPED**.
- Staging safety checks, isolated D1 migration checks, generated-target verification, dry-run, deployment and health passed. Exact deployment: tag `aip-staging-46916121153-2-cf88dab0b908957f0e4e26e8ea1f7df50d9d6c7e`, Worker version `32e7dd38-72dc-4686-9633-240991637c86`, created `2026-12-02T16:01:41.732Z`.
- Hosted four-Bot smoke passed on that deployment: `status=playing`, `phase=draw`, `heroComplete=true`, `turnEpochs=4`, `committedRevisions=25`, `winner=null`, `privateIsolation=true`, `publicIntegrity=true`.

## Optional full-match evidence (not an acceptance gate under D70/D71)

- The canonical full four-Bot match failed at `2026-12-02T16:17:24Z` after observing only **3** consecutive turn epochs. The final state was `phase=play`, `currentAction=turn`, `pending=null`, Bot 1 `thinking`, and Bots 2–4 `waiting_for_human`; no winner was produced.
- Read-only Staging D1 evidence identifies room `MCN6U` (created `2026-12-02T16:04:23.617Z`): `game_audit` records the Negation window for **Something Out of Nothing** resolving and the committed two-card draw before the room stopped advancing. The latest `bot_work` row for the subsequent revision was still `status=pending`, `attempts=1`, `error_code=dispatch_error`, `available_at=2026-12-02T16:06:28.020Z`; `bot_room_scheduler` had `actions_reserved=14` and no lease. This proves the D1 commit/Queue handoff recovery path did not produce a later Bot wake in this hosted run. The four-Bot smoke passing does not certify full-match recovery.
- D70/D71 cancel the mandatory full-match requirement and prohibit an Agent-initiated rerun without a separate Owner-directed ad hoc authorization. No further full-match run was started. The initial submission and all four material repairs are complete; local `wrangler dev/tail` and test processes were stopped; no Cron or diagnostic process remains. Production was not touched.

Status: **PENDING_REVIEW**. Mandatory D71 gates (focused deterministic tests, exact-SHA CI, isolated Staging deployment and D64 bounded four-Bot smoke) passed; the optional full-match attempt is recorded factually above and is not claimed as a winner. The Agent does not mark `ACCEPTED`.
