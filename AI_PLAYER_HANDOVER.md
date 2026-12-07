# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Source: `782ecfde206948e477103ac38f45d439d3ceb165` (pushed) | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D98 / delivery: D97.

**Status: IN_PROGRESS.** The D98 shared-continuation repair, diagnostics, exact-SHA CI and Staging validation are delivered. The Owner's exact Lu Xun Harvest stall remains **OPEN / not conclusively reproduced**. Production was not deployed or modified.

## Latest evidence

- The Owner trace showed the canonical Harvest choice assigned to Bot seat 1 with no state transition for 83.843 seconds. The uploaded server export had zero records because its old capture scope covered Burning Bridges/Steal target-card only; it cannot establish the original server failure.
- A prior Staging diagnostic capture showed a failed Bot dispatch after canonical state had moved to a human response, alongside DO `complete/invalid_completion`. This establishes a concrete shared-work mismatch, but does not prove it was the cause of the Owner's exact trace.
- Source fix: after a retryable dispatch failure, Worker rereads the canonical actor and action revision. If that obligation has moved, it CAS-stales the exact leased work and reconciles the fresh obligation instead of retrying a possibly committed choice. If the same obligation remains, the existing bounded retry path is retained.
- The existing authenticated server-diagnostics download now preserves allowlisted canonical action, commit-proof presence and `malformed_result` reason, so a later capture can distinguish a committed choice with lost acknowledgement from a decision that never committed. No card/player/room identifiers or private data are added.
- Local validation: diagnostics tests **17/17**; real Worker/D1/DO/Queue mixed 1-human + 3-Bot Harvest integration **1/1**, including human timer races and injected loss of a real successful Bot Harvest acknowledgement. The test confirms the canonical choice commits once, old work becomes stale once, no replay occurs, and the mixed game continues. Targeted ESLint and `git diff --check` passed.
- Exact-SHA [Actions #47759263212](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47759263212) passed Lint/Fast, API, Browser startup smoke and isolated Staging deployment; Production was skipped. Hosted version `57b06579-c167-4eeb-a600-255dae17b133` passed the normal 1-human + 3-Bot smoke in 108.562s (7 Bot actions, 18 revisions, 3 human actions, hero selection and handoff passed). The room closed by authenticated normal idle expiry after 313.350s and read back `finished/finished` (four HTTP 200 responses). This was functional validation, not a performance measurement.

## Current task / next action

Keep D98 open until the Owner's exact Harvest stall is explained or a targeted retest confirms it no longer occurs. Use the expanded in-game server-diagnostics download on the next available occurrence to inspect the canonical choice, work/lease, DO and Queue transition; do not infer the cause from the prior zero-record export. Do not start B5, modify UX3 or touch Production.
