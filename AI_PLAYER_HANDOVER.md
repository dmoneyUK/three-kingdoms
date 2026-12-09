# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

Synced baseline: `origin/main` `55c249f8c2891216681b2caf83add23a9da0d024` and `origin/feature/smart-bot-player` `ce26c1a4daec47d5546fdfd1c54ec8287479665a`; both are ancestors of local base `b0091564d17330f289c83cadf762744db0763835`. Design/Workflow/Roadmap reviewed: D101 / AUTO-9 / R20.

**Status: IN_PROGRESS — D101-A implementation and D101-B deterministic regression.** D100 remains separately `PENDING_REVIEW` at source `39e990b8633487697d6e12fb3a4cc43fef45798a`; no B5 work has started.

## D101-A

- `worker/bot-driver.ts` now reconciles only genuine room-local Bot Work that is obsolete at a canonical human/timer boundary. Cleanup is fenced by exact room identity/stamp, player controller, Work status/attempt/lease fields and the scheduler lease; it rereads canonical state and lease before returning idle. Active room/Work leases defer to expiry; eligible simultaneous Bot Work is preserved; unresolved same-revision rows fail closed.
- Durable Object completion now accepts a valid `room_lease`/`work_lease` deferral against a human action as a legitimate transient obligation, avoiding `idle_conflict` rechecks. Transition diagnostics distinguish deferred leases from stable idle and carry bounded counts plus opaque obligation references.
- Real local Worker/D1/DO/Queue regression: genuine Bot `end_turn` leaves a claimed Work row with expired lease; a real human draw and Lightning timer advance opens Guo Jia’s `judgement_effective` trigger. Active foreign room lease, active Work lease and a lease takeover during cleanup all preserve the row; after expiry, exact stale cleanup idles safely with no pending/claimed Work, no DO alarm, no `idle_conflict`, and the human trigger/card state unchanged.

## D101-B evidence and coordination

- Local opt-in test `D101-B recovers a Guo Jia post-Judgment choice interrupted after claim` deterministically injects one 500 after the canonical `response -> resolving` claim. The pending trigger/final card remain, hand count is unchanged, and replay currently returns 409 (`That post-Judgment decision has already resolved.`). This is the established failure, not a completed recovery fix.
- GPP coordination is open in [issue #8](https://github.com/dmoneyUK/three-kingdoms/issues/8), latest evidence/correction comment [#7532073364](https://github.com/dmoneyUK/three-kingdoms/issues/8#issuecomment-7532073364). No shared route/protocol change until GPP confirms checkpoint ownership and projection contract.

## Focused validation and next action

- D101-A real runtime: **1/1 passed**; D101-A DO lease/recovery state: **60/60 passed**; D101-A diagnostic sanitization: **1/1 passed**.
- Existing D99-L14 protected missing-Work exhaustion regression: **1/1 passed**. Existing D100-C mixed real Worker/D1/DO/Queue Borrowed Sword recovery: **1/1 passed**.
- D101-B opt-in reproduction: intentionally red at replay 409 after observing injected 500 and persisted `resolving` state. Targeted ESLint and `git diff --check`: passed.
- Next: commit and push this D101 increment to `feature/smart-bot-player`, inspect exact-SHA unified GitHub Actions/CD, then continue D101-A repairs as needed. Staging gameplay/room creation and Production deployment are prohibited; read-only Staging version/health only. Do not implement D101-B shared recovery before GPP coordination; do not start B5.

## Manager review-only handoff — D102 (Owner explicit request, 2026-12-09)

See [Design D102/D102.1](docs/AI_PLAYER_DESIGN.md), Roadmap R24. Owner D102.2 (21:23 UTC): no original incident reproduction or mandatory baseline red run; short focused post-fix tests from seeded states, directly fix confirmed defects after separate release. Detailed WP1–WP6 contract added 20:53 UTC: dual continuation, D1 permit/atomic batch/seal, DO closure, T01–T13 and rollout review. Still PLAN_FOR_REVIEW; no additional Agent execution evidence. New mixed Human/Bot gen129 lost wakeup, PLAN_FOR_REVIEW, not executable. Confirmed parser/coverage mismatch and structural late-commit crash gap, exact historical cause unverified. D100/D101 Agent evidence above unchanged. No D102 source/test execution, CI trigger, deploy, hosted smoke/cleanup, CPU/config change or Agent launch. Await plan review/release and GPP/Owner shared timeout/atomic D1 decisions. Manager planning metadata only, not Agent result or new D97 submission gate.
