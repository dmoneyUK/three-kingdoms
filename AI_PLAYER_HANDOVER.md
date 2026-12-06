# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Synced remote base: `c75f0e384a6add41d623db3db28dcf94399c9fd7` | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D95–D97 / Roadmap R7 / AUTO-9.

**Status: IN_PROGRESS — B4 stability correction.** The D95 mixed local regression passes, but the Owner's reported long-session stall remains OPEN / NOT REPRODUCED; no runtime correction is claimed. D96 removes the historical B4 room-closure record as a Git/CI/ordinary-Staging hold. That room remains FAILED / exact room UNVERIFIED. The B5 and affected runtime promotion/Owner acceptance gates remain held.

## Current D95 regression delivery

- Local material changes are limited to `tests/api/bot-runtime-integration.test.mjs` and this Handover. No runtime, schema, workflow, design, or roadmap code changed.
- Deterministic Normal-game fixture: authenticated human Diao Chan Rebel at seat 0; genuine Bot Cao Cao Lord, Lü Bu Loyalist, and Guo Jia Renegade. Bot identities/cards are set before the first action or Bot Work. The human legally declines Diao Chan's optional trigger and passes the canonical Dismantle Negation window with no eligible Negation card.
- Exact local run: `GAME_TEST_NAME_PATTERN='D95 mixed human and genuine Bots automatically settle Lü Bu Dismantle target_card without client polling' npm run test:bot:runtime -- --hero-normal-paced` — **1/1 PASS, 28.23 s**. Local Worker `three-kingdoms-test`, D1 `three-kingdoms-test-db`, DO and Queue are used. The test observes the exact `target_card` revision, one pending durable Bot Work row and durable DO successor; target has four hidden cards/no public cards. Human projection omits identities and does not authorize acting for Lü Bu. Queue is held only after this checkpoint, then resumed without manual `bot_step`/ticket execution. The normal sampled Bot deadline is asserted (1–4 seconds); automatic canonical selection discards one opaque hand card, conserves physical cards, clears pending, advances turns and returns to the human. No game API polling occurs after settlement.
- Existing Dismantle stale/replay regression `AIP-D90 ST01 genuine Queue ranks a public 1-HP target before prior pressure for converted Attack`: **1/1 PASS, 0.53 s**, including replay without a second canonical side effect.
- Targeted ESLint, Node syntax check, and `git diff --check`: **PASS**. Full CI/CD and hosted validation have not yet run for the current changes.
- At synchronized base `c75f0e384a6add41d623db3db28dcf94399c9fd7`, these local edits are not yet committed. Under D96, the upcoming material test-only push counts as B4 round 1 repair **1/4**; counters are not reset. Record resulting SHA and exact CI/CD after push.

## Required continuation in this same stability unit

- Complete D94 Step 2 cleanup repair in `tests/api/four-bot-headless-integration.mjs`, its existing close/runner scripts and focused tests only as needed: require a stable human-owned untimed handoff before smoke success; maintain runner-private mode-0600 context and sanitized immutable room correlation; attempt canonical bounded cleanup after smoke failure; never treat missing context for a known-created room as success. Keep the 180-second smoke and total 20-minute Staging limits; no new endpoint or runtime architecture.
- D95 incident root cause remains unknown. Continue bounded evidence-based diagnosis of its actual target-card sequence; do not infer a runtime fix from the passing local path. Do not repeat the exhausted historical-room lookup.
- Push useful increments to the AI branch per D96/D97. Run exact-SHA Lint/Fast/API/Browser and one ordinary isolated AI Staging smoke with health/gameplay/privacy checks and authenticated closure of that new room. Production stays skipped/untouched. If a current deploy/closure check fails, inspect exact logs and repair within AUTO-9 without waiting for routine Manager permission; preserve original 1/1 + repair history.
- After engineering gates pass, record source SHA, Actions jobs, actual Worker version, bounded smoke and closure evidence here. Manager review and Owner iPhone retest of Dismantle remain separate; do not mark accepted or start B5.
