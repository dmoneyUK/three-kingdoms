# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D68 (2026-12-02)** under **AIP-AUTO-8**
Task: **AIP-BOT-PROGRESS-01 — BLOCKED at the existing D62 progression and Queue provisioning gates; awaiting Reviewer/Planner/Owner**

## Current bounded delivery

- Source baseline: `c51d67f55dd005471fffef6975d6730e2e70a17d`.
- Traced the known progression boundary: the post-write path remains bounded at three passes of four scheduler steps (12 total); the canonical Bot POST does not create another Worker post-write wake. Existing `bot_work` has the room/bot/revision unique key, availability, attempts and claim lease; there is no outbox or atomic D1-to-Queue transaction.
- Added `worker/bot-continuation-transport.ts`: a Queue-shaped, at-least-once local transport contract with safe room/actor/revision identity only, persisted sampled due time, whole-second pacing quantization, explicit acknowledgement, duplicate coalescing, and D1-row-before-publish retry semantics. Publish interruption leaves the durable pending row; retry reuses the stored decision and due time instead of resampling.
- Added injectable clock/randomness and optional continuation delivery to `worker/bot-driver.ts`. When injected, one delivery performs one canonical decision and prepares one delayed next handoff; no step-cap increase, Cron, browser polling, Worker sleep, or public scheduler endpoint was added. The normal runtime does not pass a transport until resource approval.
- Added `game/bot-response-actors.ts` and wired `botControllerSnapshot` to resolve Bot response candidates from authoritative negation seat order/shared-response priority, including multi-actor windows where the public actor projection is null. Added safe typed handoff-publish diagnostics without card, role, token or private projection data.

## Validation evidence

- Targeted Node tests: **19 passed, 0 failed** (`bot-continuation-transport`, post-write scheduler, Bot outcome and diagnostics).
- Targeted API Scheduler suite: **37 passed, 0 failed, 1 expected skipped** (38 total), including the existing long-room evidence of 203 public events and 150 seeded Bot-work rows and the genuine 1-human/3-Bot progression regressions.
- `npm run build` passed; targeted ESLint and `git diff --check` passed.
- These are local Worker/D1 tests. No Queue was provisioned, no Queue binding or migration was added, no paid resource was used, and no Staging/Production resource was changed by this source-only validation.
- Source commit `1b9d9ba1cf845d2cdb93c6784efbe42ba7f7e25d` was pushed to `feature/smart-bot-player`. Exact GitHub Actions Run [46871257886](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46871257886), attempt 1: Lint/Fast, API (488 total: 486 passed, 0 failed, 2 expected skipped), and Browser/UI passed; Production `deploy` was **SKIPPED**.
- Existing isolated AI Staging deployed and health-checked the exact SHA: Worker `three-kingdoms-ai-staging`, deploy tag `aip-staging-46871257886-1-1b9d9ba1cf845d2cdb93c6784efbe42ba7f7e25d`, version `adbf4641-a0b3-4d17-844e-513cad85b284`, created `2026-12-02T11:34:50.671065Z`; `/api/health` returned `{"ok":true,"worker":"available"}`. Safety checks, generated target, dry-run, and no-pending-migration checks passed.
- The real D64 Hosted four-Bot smoke failed at its 210-second outer watchdog with the known D62 progression evidence: only 2 epochs, `status=playing`, `phase=response`, `currentAction=response`, `pending.kind=response`, all four genuine Bot seats waiting, and log tail `BOT 4 begins the match.`, `BOT 4 draws 2 cards.`, `BOT 4 plays Barbarian Invasion.`. This is a product continuation blocker, not a CI/deploy failure; no repair was spent.

## Owner gate / remaining risk

- D68 requires Owner approval of the concrete Free-plan Queue resource/binding, quota and CPU evidence, batch/wait/retry settings, and any minimal durability change before provisioning. This delivery intentionally stops before that gate.
- The local D1-row-before-publish contract proves recoverable pending handoff and idempotent retry at the transport boundary; it does **not** claim an atomic D1/Queue transaction. Existing game commits do not yet persist a durable commit/outbox marker in the same D1 transaction, so cloud recovery across a Worker crash between game commit and Queue publish cannot be certified without the approved Queue/atomic-handoff design. Do not claim that guarantee or wire the optional transport into production before that decision.
- Next bounded step after both gates: provision only the approved isolated Free Queue/binding (or approved minimal schema/transport change), connect a real Queue consumer to the canonical executor, then run the D68 crash/duplicate/deadline and four-Bot headless evidence. Production remains prohibited. Reviewer/Planner/Owner must review this handover; the Agent does not mark `ACCEPTED`.
