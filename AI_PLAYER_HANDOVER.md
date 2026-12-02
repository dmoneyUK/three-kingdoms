# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D67 (2026-12-02)** under **AIP-AUTO-8**
Task: **AIP-CD-SMOKE-01 — BLOCKED at the D62 progression gate; awaiting Reviewer/Planner decision**

## D67 implementation

- Added an authenticated `enable_all_bot_test_mode` conversion from the existing Host lobby path. The Host token is required; the conversion atomically moves the controller to non-seated `seat=-1`, `controller_type='test'`, and `is_test_player=1` before any Bot seat is admitted. The request body cannot grant Test Mode by itself.
- Test Mode admits exactly four genuine `controller_type='bot'`, non-test seats and rejects a fifth. Normal Mode retains the three-Bot cap. The controller can configure, start and observe, but is not in `room.players` and receives no private hand/role projection.
- All Bot actions still use the existing Bot principal, canonical route validation, Game Engine and bounded post-write scheduler. No direct D1 fixture writes, manual scheduler endpoint, fake Bot decision or new public test endpoint was added. Existing host-controlled Test Player mode remains separate.
- Replaced the AI Hosted Playwright smoke in `deploy.yml` with `tests/api/four-bot-headless-integration.mjs --run`; Browser/UI coverage remains an independent CI job. `--full-match` is available as a separate acceptance mode and is not claimed here.
- AI Staging has `BOT_TEST_MODE_ENABLED=true` and no Cron trigger. Default/Production config does not enable Test Mode; Production deployment remains unchanged and must stay SKIPPED.

## Validation evidence

- Local build passed.
- Config/Workflow/Postwrite focused tests: **13 passed**.
- Full local API shard execution: **488 passed, 0 failed, 1 expected skipped**; the isolated D67 shard runs with the existing hourly-add opt-out so the default quota regression remains in its normal shard.
- Focused Test Mode API regression: controller authorization, non-seated projection, Normal three-Bot cap, four-Bot cap, canonical start, configuration and private projection all passed.
- Targeted ESLint and `git diff --check` passed.
- Real local headless run reached `status=playing`, all four heroes ready, and a genuine legal response window using the automatic post-write scheduler. It then stopped after the existing fixed allowance of 3 passes × 4 steps (12 Bot steps), with one completed turn epoch and remaining eligible Bot responses. This is the known D62 bounded progression blocker, not a test harness simulation. No step-cap increase, Cron, polling-driven wake or manual scheduler invocation was used.

## Delivery / next bounded task

- Source commit: `c51d67f55dd005471fffef6975d6730e2e70a17d` (pushed to `feature/smart-bot-player`). Exact Actions run [46858281746](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46858281746) checked out that SHA. Lint/Fast, API and independent Browser/UI jobs passed; the isolated Staging job failed only at the bounded headless smoke; Production `deploy` was **SKIPPED**.
- Staging deployment and health checks passed for `three-kingdoms-ai-staging`. The exact Worker evidence was `sourceSha=c51d67f55dd005471fffef6975d6730e2e70a17d`, deploy tag `aip-staging-46858281746-1-c51d67f55dd005471fffef6975d6730e2e70a17d`, and version ID `da3b16ce-d4b8-4e64-ac8f-bec98a6b1335` at `2026-12-02T10:15:43.896727Z`; `/api/health` returned `{"ok":true,"worker":"available"}`.
- Hosted headless smoke ran for the D64 180-second internal budget (210-second outer watchdog) and created/started four genuine Bot seats. It reached `status=playing`, all heroes ready, and two epochs, then remained in a legitimate `response`/`negation_window` after `Burning Bridges` (`BOT 1` Retaliation had just ended); no further handoff occurred. Failure evidence: `currentAction=response`, `actionPlayerId=null`, players `simayi/cao-cao/xiahou-dun/zhang-liao`, log tail `Negation window opens for Burning Bridges's effect on BOT 4.`
- Current blocker: D67 requires consecutive Bot handoffs, while the existing D62 scheduler continuation can strand a valid response window after its fixed bounded wake. Fixing that progression requires a separately authorized D62 product task; this handover does not raise the scheduler cap, add Cron, poll-drive gameplay, or use manual scheduler/D1 mutation.
- Reviewer/Planner must review the exact SHA, CI result and this D62 evidence. Do not mark ACCEPTED or start GET-02/PLAY/UX3 work from this handover.
