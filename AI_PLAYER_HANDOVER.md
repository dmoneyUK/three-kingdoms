# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Source: `54ecd2c61ad91a7c8d7a28309c1e38cf44a0d923` (local, push/CI pending) | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D98 / delivery: D97.

**Status: IN_PROGRESS.** The Owner-reported mixed-game Bumper Harvest stall remains **OPEN / NOT REPRODUCED**. No runtime scheduler change is justified by current evidence.

## Latest evidence

- D98 extends the existing authenticated server diagnostics download and exercises a genuine Normal-mode 1-human + 3-Bot Harvest interaction. A local Worker/D1/DO/Queue regression races the human's legal Negation pass with `advance_timers` and `start_response_timer`, injects one Harvest-only Queue send failure, verifies all four unique choices and settlement, card conservation, private-hand isolation, and the existing diagnostic export.
- Exact local fault evidence on `54ecd2c`: fast profile **1/1, 2.80s**; normal Bot pacing **1/1, 38.12s**. The log records the failed Harvest obligation, the same operation/generation is republished on attempt 2 after **2,023ms**, and its work is consumed once. The injected failure occurred at Bot seat 2; it does not reproduce the reported Lu Xun stall at seat 1. Existing duplicate-claim, Queue retry, expired-lease, post-commit recovery, and two CAS/takeover regressions: **7/7 pass**. Targeted ESLint and `git diff --check` pass.
- Prior exact-SHA CI [#47738904451](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47738904451) passed Lint/Fast, API (**602 tests; 598 pass, 4 skipped**), Browser, isolated Staging deploy and Hosted normal-game smoke; Production was skipped. Staging version: `f8babd9d-e618-4a7e-8283-dca9776e8726`. The 136.8s Hosted game completed selection and 26 revisions; authenticated idle closure passed after 312.7s. That smoke did not exercise Harvest and is not proof of the reported defect being fixed.
- Earlier Staging [#47735384098](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47735384098) stalled in a generic `response` phase at revision 11 after 4 Bot and 3 human actions; it lacked Harvest-specific server records. The newer server export now records shared continuation state. No Production deployment or data change.

## Current task / next action

Push `54ecd2c61ad91a7c8d7a28309c1e38cf44a0d923` to `feature/smart-bot-player` and verify its exact-SHA CI/CD, Staging Hosted evidence and automatic room closure; Production must remain skipped. If Hosted Smoke stalls, inspect the sanitized failure artifact and current exact-work/DO/alarm/lease snapshot before adding a cause-specific regression. Keep the Owner incident open until its specific failure is reproduced and explained; do not start B5.
