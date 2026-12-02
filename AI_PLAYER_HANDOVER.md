# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D66 (2026-12-02)** under **AIP-AUTO-8**
Task: **AIP-CD-SMOKE-01 — BLOCKED (four-Bot admission/start interface unavailable)**

## D66 result

- The existing authorized lobby path cannot create the required four-Bot room. `POST create` always creates a human `controller_type=human` Host; `add_bot` requires that authenticated human Host, and `app/api/rooms/route.ts` caps genuine Bot seats at `MAX_BOT_SEATS_PER_ROOM = 3`. `start` likewise requires the Host session. There is no existing Bot-only admission or start capability.
- The existing `__test/seed-playing-game` path writes fixture rows directly to D1, and `__test/run-bot-scheduler` manually wakes the scheduler. Both are explicitly forbidden by D66. `tests/api/normal-bot-match-driver.mjs` is therefore not reusable: it is one human plus three Bots and manually calls the scheduler.
- This is a concrete admission/architecture constraint, not a Hosted runtime result. No Playwright removal, Staging deployment, Cron invocation, direct D1 mutation, simulated decision, fake winner, or public test endpoint was added. The previous Hosted/UI failure remains historical evidence only.

## Smallest safe harness proposal

Owner/Planner must define an internal, non-public test invocation that allocates four genuine `controller_type=bot` seats through the canonical room admission/start path, enables the existing post-write scheduler automatically, and exposes no HTTP route or direct SQL fixture API. The invocation must be disabled in deployed/public configuration; if Hosted verification must invoke it, the controlled invocation mechanism and its access boundary need an explicit design decision. Until that contract exists, a four-Bot Hosted Smoke or full-match acceptance test cannot be truthfully implemented.

## Evidence and next bounded action

- Latest runtime source remains `f10bca6f7e0996e75ec4140e025fe91effd5eed7`; the latest D66 design-only tip is `edae7e1b719552ad828b20ec26f4917ccc23ce25`. No new runtime code or CI/CD run was created in this blocked attempt.
- Previous exact CI `46780497519` attempt 2 deployed Staging and kept Production **SKIPPED**, but its legacy UI Hosted Smoke timed out; that result is not evidence for the new D66 contract.
- Await the precise internal-harness/admission decision. Do not remove the existing Hosted step until a safe headless replacement exists; do not change public Bot limits, use Cron, use direct D1 writes, or start GET-02/PLAY.
