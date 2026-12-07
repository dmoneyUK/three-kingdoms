# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Source SHA: `0abb1ea3633ef2951a0765a378c580cf78e1d490` | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D98 / delivery: D97.

**Status: IN_PROGRESS.** D98 diagnostics and real mixed-game regressions are pushed. Exact-SHA Actions run [#47732963371](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47732963371) is in progress. Production is excluded by the feature-branch workflow; Staging deployment, Hosted Smoke and automatic room-closure evidence are pending.

## Findings and implementation

- The supplied Harvest incident is still **OPEN / NOT REPRODUCED** as a runtime stall. A real local Worker/D1/DO/Queue mixed game completed all four Harvest choices and resumed the source Bot's turn. No Scheduler/runtime repair is claimed without a failing cause-specific regression.
- Reproduced a server-log defect: sequential Harvest choices share one `interactionId`, while the old event key omitted participant/actor identity. Distinct openings for seats 3, 0 and 1 collided, hiding later Bot lifecycle from the export. D98 event keys now include stable public actor/order and exclude refreshed deadlines so retries remain deduplicated.
- Extended the existing bounded DO ring/download to versioned Harvest and shared Bot lifecycle records, including canonical/Queue/lease/CAS/successor boundaries and a read-only current-state snapshot. Legacy target-card records remain readable. Authentication and cross-room denial are covered. No new route, schema, resource or client polling was added; private IDs, room credentials, roles, hands, card IDs and exception text remain excluded.

## Validation

- Focused diagnostics/DO tests: **50/50 pass**; targeted ESLint, `npm run build`, and `git diff --check`: pass.
- Real mixed-game Worker/D1/DO/Queue test: fast profile **1/1, 2.74 s**; normal Bot pacing **1/1, 43.20 s**. Human Zhang Liao seat 0 and Bots Lu Xun/Zhao Yun/Cao Cao; real Negation passes and choices; concurrent human pass/`advance_timers`/late timer race; Bot choices, canonical settlement, turn continuation, card conservation and privacy/export assertions.
- Shared progression fault regressions: **6/6, 5.60 s** covering the D98 game, duplicate Queue delivery, concurrent duplicate tickets, Queue send rejection/retry, expired lease recovery and canonical-commit-before-DO-completion recovery.
- Test-room cleanup and Staging readback will be recorded after this run; prior D95 Staging closure evidence remains unverified and is not represented as closed.

## Next action

Inspect every Job and the Hosted artifact for exact SHA `0abb1ea3633ef2951a0765a378c580cf78e1d490`. If CI or Staging fails, diagnose and repair within D98/D97, push a useful correction and revalidate its exact SHA. Keep the bounded Staging smoke within 20 minutes total / 14 minutes active with 6 minutes reserved for room closure. Update this handoff with actual CI, deployed Worker, mixed-game, and closure evidence. Preserve **OPEN / NOT REPRODUCED** for the original runtime stall unless a cause-specific regression proves otherwise; no Production deployment or B5.
