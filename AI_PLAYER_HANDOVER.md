# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Source: `4c4f57cfe121ce828674f8f4ededaa6dacdc8ea8` (pushed) | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D98 / delivery: D97.

**Status: IN_PROGRESS.** The Owner-reported mixed-game Bumper Harvest stall remains **OPEN / NOT REPRODUCED**. No runtime scheduler change is justified by current evidence.

## Latest evidence

- D98 extends the existing authenticated server diagnostics download and exercises a genuine Normal-mode 1-human + 3-Bot Harvest interaction. The local Worker/D1/DO/Queue regression races the human's legal Negation pass with `advance_timers` and `start_response_timer`, injects one Queue-send failure specifically for the Bot at seat 1 (Lu Xun), verifies all four unique choices and settlement, card conservation, private-hand isolation, and diagnostic export.
- Exact local evidence on `4c4f57c`: fast profile **1/1, 4.77s**; normal Bot pacing **1/1, 39.20s**. The server log records seat 1's failed Harvest obligation; the same operation/generation is republished on attempt 2 after **2,029ms** and consumed once. The mixed Harvest test plus duplicate-claim, Queue retry, expired-lease, post-commit recovery, and CAS/takeover regressions: **7/7 pass**. Targeted ESLint and `git diff --check` pass.
- First delivery SHA `13cad1a99014a4214df24f3d6b21b5561fd41548` is in Actions [#47743223617](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47743223617): Lint/Fast and Browser passed; API is still running; Staging has not started. Exact-SHA Actions [#47743880183](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47743880183) for `4c4f57c` is queued behind it. Production's workflow condition remains limited to `main` and `ux-v2`.
- Prior exact-SHA CI [#47738904451](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47738904451) passed Lint/Fast, API (**602 tests; 598 pass, 4 skipped**), Browser, isolated Staging deploy and Hosted normal-game smoke; Production was skipped. Staging version: `f8babd9d-e618-4a7e-8283-dca9776e8726`. The 136.8s Hosted game completed selection and 26 revisions; authenticated idle closure passed after 312.7s. That smoke did not exercise Harvest and is not proof of the reported defect being fixed.
- Earlier Staging [#47735384098](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47735384098) stalled in a generic `response` phase at revision 11 after 4 Bot and 3 human actions; it lacked Harvest-specific server records. The new download records shared continuation state. No Production deployment or data change.

## Current task / next action

Verify Actions [#47743223617](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47743223617) and [#47743880183](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47743880183) through isolated Staging Hosted evidence and automatic room closure; Production must remain skipped. If Hosted Smoke stalls, inspect its sanitized failure artifact and current exact-work/DO/alarm/lease snapshot before changing runtime code. Keep the Owner incident open until its specific failure is reproduced and explained; do not start B5.
