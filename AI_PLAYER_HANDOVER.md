# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D95–D97 / AUTO-9.

**Status: IN_PROGRESS — D95 Burning Bridges `target_card` diagnostics and stability delivery.** Owner clarified the Dismantle choice was the final operation; earlier game history is not required. The incident root cause is still unknown and the iPhone stall is not claimed fixed.

## Current implementation

- Added an allowlisted `target_card_lifecycle` structured log for Bot Burning Bridges/Steal: opened → Bot Work scheduled/claimed → DO alarm and Queue send/claim → dispatch/decision → canonical settlement → Work consumed → next obligation, with bounded failure events. A D95 real Worker/D1/DO/Queue regression now verifies the 13 required lifecycle stages are emitted and share opaque game/operation references.
- Logs include effect family, public seats, zone counts, selected zone, work/lease/attempt/generation facts, canonical settlement proof, result and bounded error code. They exclude room code/UUID, player IDs/names, action revision, card identity, hand contents, role, tokens and request credentials. No room snapshot or replay is stored.
- Logging is off in Production and enabled only on AI Staging. Staging persists 100%-sampled custom logs with ordinary invocation logs disabled; private decision diagnostics remain off. Current Cloudflare Free documentation reports a shared account allowance of 0.5 GB/day and seven-day retention; ingestion stops at the daily limit: [Observability pricing](https://developers.cloudflare.com/observability/pricing/), [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/). Account usage has not been checked.

## Evidence and limits

- Screenshot build SHA `7e48b39643a1ce7a5adb735c6d7e05ce7e030517`; supplied trace ended at `playing / response / target_card`, with 17 successful projections over 19.523 seconds. The former read-only D1 lookup found no attributable historical event or current matching room; do not repeat that search or request a retained room.
- That same build's [Actions run #47671894927](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47671894927) passed Lint/Fast, API, Browser, Staging deploy, normal hosted smoke and authenticated room closure. The later iPhone stall on this version demonstrates those general smoke checks did not cover the reported final Dismantle operation. The older B4 room from run #47646903994 remains historically unverified; the newer closure does not change that record.
- Local candidate build passed. Focused diagnostic/config tests: **44/44 pass**. Targeted ESLint and `git diff --check` pass. Real local Worker/D1/DO/Queue regression: **1/1 pass, 13.44s**; runner confirmed all 13 required sanitized lifecycle stages, including the post-settlement successor. This path passing locally does not establish the Staging incident's cause or fix.
- The existing normal Staging smoke harness checks for a stable, human-owned untimed handoff and uses authenticated canonical closure. Source `9e8fb19db480b01bf7d41f8917416bcadf7528dd` was pushed; Actions #47686803707 built and linted successfully, Browser passed, while Fast failed one semantic binding test because two new failure paths referenced out-of-scope `options`. Those paths now use the function's existing `diagnostics` parameter; the exact failing semantic test passes locally (1/1), as do targeted ESLint and `git diff --check`. API was still running at the last status read. This narrow CI correction is being committed and will receive a fresh exact-SHA CI run before any Staging deployment.
- No Production deployment, persistent game data, or background monitor was started.

## Cumulative batch checkpoint

| Unit | Evidence | State |
| --- | --- | --- |
| B1 / S1 | D93 round 2, [CI #47630560068](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47630560068) | Engineering pass; promotion review pending |
| B2–B3 / H1 | [CI #47637032363](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47637032363), [CI #47642581637](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47642581637) | Scoped functional evidence pass; promotion review pending |
| B4 / H2a | [CI #47646903994](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47646903994); current smoke/closure [CI #47671894927](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47671894927) | Active stability checkpoint; old room remains unverified; D95 target-card incident open; B5 held |

## Next bounded action

Verify exact-SHA CI for the diagnostics correction, then complete the single authorized isolated Staging deployment/smoke and its own authenticated room closure. Record the deployed version and log-config evidence here. Preserve the open incident status, D94 historical closure status and AUTO-9 round history. Production, Main promotion and B5 remain out of scope.
