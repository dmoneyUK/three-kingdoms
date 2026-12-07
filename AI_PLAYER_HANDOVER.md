# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Latest source SHA: `ccf3e9a6f798db9a44389c544d1aedf50eb01d64` | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D98 / delivery: D97.

**Status: IN_PROGRESS.** Existing diagnostics/export and the real mixed-game Harvest regression are implemented. The Owner-reported Harvest-specific stall remains **OPEN / NOT REPRODUCED**; a separate generic shared Bot progression stall was observed in hosted Staging and is not yet root-caused.

## Latest evidence

- Exact source `2bd9673033c3dc2b46e2a50b54547e033aa0a7f2`, Actions [#47735384098](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47735384098): Lint/Fast, API and Browser passed; isolated Staging safety/build/target/migration/deploy/health passed; Production skipped. Worker version `d883fefe-fc08-475d-998b-8b6db16780cd` ran the normal human + three Bot smoke. It remained in `response` at revision 11 after 4 Bot actions and 3 human actions, then hit the 180s limit. There was no further revision after the fourth Bot action. This is hosted evidence of a shared Bot progression stall, but the run did not retain the server snapshot needed to identify the exact work/DO/lease state or prove Bumper Harvest was the effect.
- Cleanup succeeded: the authenticated idle-expiry readback reported `finished/finished`, one expiry attempt, four HTTP 200 responses, 311,289ms elapsed. Production stayed skipped.
- Previous `0abb1ea` Hosted failure was separately diagnosed as a smoke-driver defect (selecting an already-taken Harvest card); `2bd9673` corrected it. The later response-phase stall is a different failure and is not presented as fixed.
- `ccf3e9a6f798db9a44389c544d1aedf50eb01d64` adds one bounded, authenticated read-only server diagnostics download after Hosted Smoke failure, privacy validation, a sanitized Staging artifact, and a 150s child deadline to leave time for snapshot capture. It changes no game runtime, scheduler, schema, Worker resource or endpoint. Legacy target-card public candidate counts remain accepted.
- Focused checks on `ccf3e9a`: Staging lifecycle/evidence tests **18/18 pass**; targeted ESLint and `git diff --check` pass; local real Worker/D1/DO/Queue concurrent Harvest race regression **1/1 pass** (2.74s). The default Worker build also passed in the Bot Runtime runner.

## Current task / next action

Inspect exact-SHA Actions run [#47738904451](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47738904451) for `ccf3e9a6f798db9a44389c544d1aedf50eb01d64`. If Hosted Smoke stalls, inspect the new sanitized server snapshot and close/read back its test room; use the canonical actor, exact work, DO/alarm, and lease evidence to add a cause-specific failing local regression before changing runtime code. Keep D98’s bounded Staging limits and Production exclusion. Do not claim the Owner’s Harvest stall fixed without a cause-specific reproduced regression; no B5.
