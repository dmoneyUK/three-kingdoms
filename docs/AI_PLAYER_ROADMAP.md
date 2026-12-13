# WTK AI Player — Roadmap

Revision R36 · 2026-12-13 · Manager-owned

**Authority:** This file is the concise phase and progress index; it does not release work. `docs/AI_PLAYER_DESIGN.md` owns task contracts, dependencies and execution authority. `AI_PLAYER_HANDOVER.md` is Coding Agent-owned evidence. The Manager and Agent follow their respective workflow guides and current `AGENTS.md`.

**State checked before this cleanup:** Main `adf204239ecdf66da4fb1396083f61c8980d039b`; AI `c0f4318c4542db84728e17854cb907f34508c5c9`; UX3 `c67f3dcb36fce6dfde4242958b2d9428fed1d346`.

## Current phase

AI Player remains **IN PROGRESS**. The Foundation work below does not establish full-game, strategy, device or Owner product acceptance.

| Work | Status | Current checkpoint |
| --- | --- | --- |
| FND-PROOF-01 | **CLOSED — GPP shared proof accepted** | Reuse the accepted local evidence; no proof-matrix or same-DO restart. See Main ADR-007 §14 and [GPP status](https://github.com/dmoneyUK/three-kingdoms/blob/adf204239ecdf66da4fb1396083f61c8980d039b/docs/GAME_PRODUCT_PLANNER_STATUS.md). |
| FND-BASE-01A | **ACCEPTED_FOR_MAIN** | Material source `852a0582`; Manager acceptance is recorded in [APC-000057](https://github.com/dmoneyUK/three-kingdoms/blob/fd1436524b417ad5440698f4874bbd7d41fa0e2e/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000057). Exact-source [Actions 49087542269](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49087542269) passed 5/5. Authorized Staging migration 0016 applied (ledger 17); exact source deployed at 100%, Worker `65830519-50bc-4ef2-a86e-7183a808a92a`, final readback passed. |
| PR #20 | **OPEN — exact-head checks in progress** | Accepted scope is the four BASE-01A files. Current PR head `bed53a50d2a5dd81fcc318029ce06f85a33bb8cf`, base Main `adf204239ecdf66da4fb1396083f61c8980d039b`; [PR](https://github.com/dmoneyUK/three-kingdoms/pull/20), [run 49091443804](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49091443804). No Main merge or Production result is claimed yet. |
| BASE-01B | **WAITING** | Starts only after BASE-01A is merged to Main. |
| Remaining authorized AI units | **DEPENDENCY-GATED** | BASE-01C, READ-01A and PORT units follow the exact F1.12 order and acceptance gates in the current Design. |
| UX3 WP2-A | **AUTHORIZED; UX3 Manager leads** | Handoff only after its required BASE, READ, PORT, producer/current-grant and fixture evidence is accepted on Main, as specified by F1.12 and [UX3 D22.85](https://github.com/dmoneyUK/three-kingdoms/blob/c67f3dcb36fce6dfde4242958b2d9428fed1d346/docs/UX3_DESIGN.md). |

The Owner's one-time phase authorization is recorded in the [current AI Design](AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13). It includes the conditional A05 producer/fixture dependency cone only if read-only qualification shows existing accepted evidence is insufficient. Preserve all named dependencies; no fixture bypass, task expansion, allowance reset, CI/workflow change, manual remote migration, protected activation, resource expansion, hosted gameplay or room operation. BASE-01A Production consequences proceed only through its authorized normal Main PR/CI-CD path. Shared Staging follows [STG-CI-01](https://github.com/dmoneyUK/three-kingdoms/blob/adf204239ecdf66da4fb1396083f61c8980d039b/docs/WTK_SHARED_STAGING_CI.md).

## Closed work and history

D100/D101, D102-WP1/A1, UX3-READ-01 U1/U2 and FND-PROOF-01 are complete at their recorded acceptance levels; do not reopen or reissue those tasks. Detailed evidence, prior review rounds and superseded milestone snapshots remain in the [immutable R35 roadmap at AI commit `c0f4318`](https://github.com/dmoneyUK/three-kingdoms/blob/c0f4318c4542db84728e17854cb907f34508c5c9/docs/AI_PLAYER_ROADMAP.md). Use the current Design and linked acceptance records for present status.
