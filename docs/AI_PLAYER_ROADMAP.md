# WTK AI Player — Roadmap

Revision R43 · 2026-12-13 · Manager-owned

**Authority:** This is the concise phase/progress index. `docs/AI_PLAYER_DESIGN.md` owns task contracts, dependencies and execution authority. `AI_PLAYER_HANDOVER.md` remains Coding Agent-owned. Follow the current repository `AGENTS.md` and role workflows.

**Integration checkpoint:** FND-PORT-01A source `ea9fc32296d1144f7c5bceb8bfedab6caf37f150` was independently accepted and promoted through PR #27. Exact candidate `d0f3694cfdaa386567ff597c5e55d814ee15cc7f` on base `4ea49ae92a667e300eb55afc1316227f41757a7a` passed PR Actions [#49176397451](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49176397451): Lint/Fast, API and Browser passed; API was 662 total, 658 passed, 0 failed, 4 existing skips; deploy skipped. PR #27 squash merge SHA: `93b5cd87b9a8162098a70462ae4f94ec4f614871`. No post-merge workflow or deployment was inspected. Acceptance and release are recorded in [APC-000105/106](https://github.com/dmoneyUK/three-kingdoms/blob/8a0cb9faf0406470d9b21b3e4a5d34ecc3b80c8a/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000105).

## Current phase

AI Foundation delivery is **IN PROGRESS**. The phase goal is the earliest valid UX3 WP2-A capability handoff; the UX3 Manager leads WP2-A once its F1.12/D22.85 prerequisites are accepted on Main.

| Work | Status | Checkpoint |
| --- | --- | --- |
| FND-PROOF-01 | **CLOSED — shared proof accepted** | Reuse accepted evidence under GPP ADR-007 §14; do not rerun the proof matrix or same-DO restart. |
| FND-BASE-01A/B/C | **MERGED** | Integrated through PRs #20, #21 and #25. |
| FND-PORT-01A | **MERGED** | PR #27; merge SHA `93b5cd87b9a8162098a70462ae4f94ec4f614871`. |
| FND-PORT-01B | **TASK_AVAILABLE — ACK pending; not started** | APC-000106; W02 Test Mode, generated Test seats and presets. The Coding Agent must ACK before implementation. |
| Remaining authorized AI units | **DEPENDENCY-GATED** | Follow F1.12 order and release only after the actual predecessor and required proof are accepted on Main. |
| UX3 WP2-A | **AUTHORIZED; UX3 Manager leads** | Handoff only when the complete F1.12 and UX3 D22.85 conditions are met. |

The one-time Owner phase grant and conditional producer/fixture dependency cone remain in the [current AI Design](AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13). Preserve task scope, safety and STOP conditions. No additional authorization is implied for CI/workflow edits, manual remote migration/deploy, protected activation, hosted gameplay, resource expansion or later task families.

## Closed work and history

FND-PROOF-01 and the completed D100/D101, D102-WP1/A1, UX3-READ and foundation implementation/review history remain in their immutable APC records and prior Roadmap revisions. See the prior R42 snapshot at [AI commit ca5804d4](https://github.com/dmoneyUK/three-kingdoms/blob/ca5804d4c9c3439013bbe477d02dfe0ab37deff8/docs/AI_PLAYER_ROADMAP.md) for its checkpoint history; current status and task authority are this Roadmap and current Design.
