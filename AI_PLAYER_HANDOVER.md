# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Latest source SHA: `2bd9673033c3dc2b46e2a50b54547e033aa0a7f2` | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D98 / delivery: D97.

**Status: IN_PROGRESS.** D98 diagnostics and mixed-game regressions were delivered in `0abb1ea3633ef2951a0765a378c580cf78e1d490`. Its exact-SHA CI [#47732963371](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47732963371) passed Lint/Fast, API and Browser; isolated Staging safety/build/target/migration/deployment/health passed, Production was skipped. Hosted Smoke failed at 129.7 seconds in a human Harvest choice after 7 Bot actions / 23 revisions. Authenticated idle-expiry cleanup then verified the test room closed (`finished/finished`, one expiry attempt, all four reads HTTP 200). The sanitized evidence identifies Worker version `12bb2506-1a71-412d-aa7f-70ac3380fe52`.

## Findings and implementation

- The supplied Owner Harvest incident remains **OPEN / runtime stall NOT REPRODUCED**. The real local Worker/D1/DO/Queue mixed game completed all four Harvest choices and resumed the source Bot turn. The failed Staging step submitted a prior player's already-taken Harvest card: `humanActionForSmoke` selected `pendingHarvest.choices[0]` instead of a still-selectable card in `availableIds`. Fixed in `2bd9673` and added a deterministic regression. This was a Hosted test-driver defect; it is not evidence that the Bot runtime stall was fixed.
- Reproduced the server diagnostics collision: sequential Harvest participants reuse one `interactionId`; the prior event key omitted actor/participant identity, collapsing seat 3/0/1 openings. Event keys now include stable public actor/order and exclude refreshed deadlines so retries remain deduplicated.
- Extended the existing bounded DO ring/download with versioned Harvest and shared Bot lifecycle records, including canonical/Queue/lease/CAS/successor boundaries and a read-only current-state snapshot. Legacy target-card records remain readable. Existing authenticated download and cross-room denial are covered. No new endpoint, schema, resource or client polling; sensitive IDs, credentials, roles, hands, card IDs and exception text remain excluded.

## Validation and current run

- Focused diagnostics/DO tests: **50/50 pass**; mixed Worker/D1/DO/Queue test: fast **1/1, 2.74 s**, normal pacing **1/1, 43.20 s**; queue/lease/CAS fault subset **6/6, 5.60 s**. Targeted Harvest smoke-driver/cleanup tests after the correction: **16/16 pass**; targeted ESLint and `git diff --check`: pass. Build passed before the smoke-driver-only correction.
- Exact-SHA Actions for repair commit `2bd9673033c3dc2b46e2a50b54547e033aa0a7f2`: [#47735384098](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47735384098) is queued. Recheck all public CI, one bounded isolated Staging deployment/Hosted Smoke and automatic room closure on this SHA. Production remains excluded.

## Next action

Continue D98 on the current run: inspect all exact-SHA jobs and sanitized Staging artifact. If a failure is in scope, diagnose, add a focused regression, repair, push and revalidate. Keep Staging verification within 20 minutes total / 14 minutes active with 6 minutes reserved for cleanup. Preserve **OPEN / NOT REPRODUCED** for the original Bot runtime stall absent a cause-specific failing regression. No Production deployment or B5.
