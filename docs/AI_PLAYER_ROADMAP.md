# WTK AI Player — Roadmap

Revision R41 · 2026-12-13 · Manager-owned

**Authority:** This is the concise phase/progress index; docs/AI_PLAYER_DESIGN.md owns task contracts, dependencies and execution authority. AI_PLAYER_HANDOVER.md remains Coding Agent-owned. The Manager and Agent follow their workflow guides and current AGENTS.md.

**Integration checkpoint:** BASE-01A was squash-merged through PR #20 at Main merge commit b653cf53cd4499651baf1ce1e4296d5dae6c0f70. This SHA is the returned merge result; no post-merge Actions or deployment was inspected. PR base was adf204239ecdf66da4fb1396083f61c8980d039b; AI Manager documents before this cleanup were at bc24d4f59a491190196eb066769f8df6db5337c8; UX3 baseline is c67f3dcb36fce6dfde4242958b2d9428fed1d346.

## Current phase

AI Foundation delivery is **IN PROGRESS**. WP2-A is the earliest UX3 capability handoff; the UX3 Manager leads its implementation after its Main prerequisites are accepted.

| Work | Status | Checkpoint |
| --- | --- | --- |
| FND-PROOF-01 | **CLOSED — shared proof accepted** | Reuse accepted local evidence; no full proof-matrix or same-DO restart. Main ADR-007 §14 and GPP status govern. |
| FND-BASE-01A | **MERGED** | Source 852a0582ae273d5fd2bcaed55e82a3b3cdfb1c68; PR #20 squash merge b653cf53cd4499651baf1ce1e4296d5dae6c0f70. Exact-source Actions [49087542269, attempt 2](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49087542269) passed 5/5, including Staging migration 0016 (ledger 17), Worker 65830519-50bc-4ef2-a86e-7183a808a92a at 100%, and final read-only verification. Exact PR head bed53a50d2a5dd81fcc318029ce06f85a33bb8cf passed required Lint/Fast, API and Browser checks in [run 49091443804](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49091443804). API passed on the final retry after two C07/D64 10-second smoke-deadline failures; the same test passed in earlier exact-source and PR runs. No test/source change was made for the retries. No post-merge Main CI/CD result is claimed. |
| FND-BASE-01B | **MERGED** | Accepted source `2a7bc8aec84e5247c6517d70ce92e01eb67e8239`; PR #21 squash-merged at `5ac38f443a24d6e9ec83c1343b321b5badccbc36`. Exact PR run [49116394739](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49116394739): Lint/Fast, API and Browser passed; deploy skipped. No post-merge Actions/Production state checked. [Review](https://github.com/dmoneyUK/three-kingdoms/blob/4a96692913a3ebfcb8b21f8da9b97c95e2540506/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000067), [acceptance](https://github.com/dmoneyUK/three-kingdoms/blob/bb4d07211414bf43cdf9974da37e48c93a5e8bf2/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000070), [merge/next release](https://github.com/dmoneyUK/three-kingdoms/blob/aa7e3fa3e335a0d3613c4cf7f84f96d4a6bc9913/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000071). |
| FND-READ-01A | **RELEASED — APC-000072** | Current next unit: composable P-only read-control predicate and typed result; UX reader/batching and route remain untouched. Delivered on a non-deploying review ref for independent acceptance. [Task release](https://github.com/dmoneyUK/three-kingdoms/blob/aa7e3fa3e335a0d3613c4cf7f84f96d4a6bc9913/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000072). |
| Remaining authorized AI units | **DEPENDENCY-GATED** | BASE-01C, READ-01A and PORT units follow the exact F1.12 order, accepted Main dependencies and existing STOP conditions. |
| UX3 WP2-A | **AUTHORIZED; UX3 Manager leads** | Handoff after required BASE, READ, PORT, producer/current-grant and applicable fixture evidence is accepted on Main, as specified by F1.12 and [UX3 D22.85](https://github.com/dmoneyUK/three-kingdoms/blob/c67f3dcb36fce6dfde4242958b2d9428fed1d346/docs/UX3_DESIGN.md). |

The one-time Owner phase authorization and conditional A05 producer/fixture dependency cone remain in the [current AI Design](AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13). Preserve the named dependency order; do not expand scope or allowances, alter CI/workflows, use manual remote migration/deploy, activate protected rooms, or perform hosted gameplay/room operations. BASE-01A Production consequences were allowed only through its normal PR/CI/CD path.

## Closed work and history

D100/D101, D102-WP1/A1, UX3-READ-01 U1/U2 and FND-PROOF-01 are closed at their recorded acceptance levels; do not reopen or repeat them. The detailed prior roadmap and Manager review rounds remain in the [immutable R36 Roadmap and Design at AI commit bc24d4f5](https://github.com/dmoneyUK/three-kingdoms/blob/bc24d4f59a491190196eb066769f8df6db5337c8/docs/AI_PLAYER_ROADMAP.md). The current Design and linked acceptance records govern present status.
