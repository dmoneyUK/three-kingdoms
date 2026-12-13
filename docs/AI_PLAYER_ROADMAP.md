# WTK AI Player — Roadmap

Revision R43 · 2026-12-13 · Manager-owned

**Authority:** This is the concise progress and dependency index. Current task authority remains the [AI Design phase grant](https://github.com/dmoneyUK/three-kingdoms/blob/6b05e5ace0f9f7c8fee6b161cc08ae8841fee400/docs/AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13) and the [F1.12 BASE/PORT contracts](AI_PLAYER_FND_ROLLING_BASE_PORTS_01_02.md). The Coding Agent maintains [AI_PLAYER_HANDOVER.md](../AI_PLAYER_HANDOVER.md). Current Main base for this accepted-scope promotion: `a294c60369b8b43c8a2fb365b6b64f2a3a70a2bf`.

## Current phase

AI Foundation delivery is **IN PROGRESS**. UX3 WP2-A is the earliest capability handoff; the UX3 Manager leads its implementation after all required accepted Main dependencies are present.

| Work | Status | Checkpoint |
| --- | --- | --- |
| FND-PROOF-01 | **CLOSED — shared proof accepted** | Reuse the accepted local evidence. Do not repeat the proof matrix or same-DO restart test. Main ADR-007 §14 and GPP status govern. |
| FND-BASE-01A | **MERGED** | PR #20 at Main `b653cf53cd4499651baf1ce1e4296d5dae6c0f70`; exact-source and exact-PR checks and its authorized Staging migration are recorded in [R42 history](https://github.com/dmoneyUK/three-kingdoms/blob/a294c60369b8b43c8a2fb365b6b64f2a3a70a2bf/docs/AI_PLAYER_ROADMAP.md). No post-merge deployment state is claimed. |
| FND-BASE-01B | **MERGED** | PR #21 at Main `5ac38f443a24d6e9ec83c1343b321b5badccbc36`; required PR checks passed and deploy was skipped. See [APC-000071](https://github.com/dmoneyUK/three-kingdoms/blob/aa7e3fa3e335a0d3613c4cf7f84f96d4a6bc9913/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000071). |
| FND-READ-01A | **MERGED** | Accepted source `5737fa9adabf42fdce7b88cfce20ae5573af28ab`; merged in Main `a294c60369b8b43c8a2fb365b6b64f2a3a70a2bf`. Preserve the UX-owned reader/batching and keep route integration within its accepted scope. |
| FND-BASE-01C | **ACCEPTED_FOR_MAIN — [APC-000086](https://github.com/dmoneyUK/three-kingdoms/blob/260719a34d44a2b59bdc9cc89bba3e7c2fac1b4a/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000086)** | Source `c2b2310df877dfe35b07bfb59db566d41d195d87`; Standards findings 0 and implementation-spec findings 0 after the Handover-only APC-000083 correction. Exact-source Actions [49139953533](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49139953533) passed all five jobs; Fast 1,395/1,395. Focused Worker/D1/DO/Queue passed 7/7; existing regressions passed 20/20, 1/1 and 3/3; targeted ESLint and diff checks passed. Shared Staging ledger 17/17, migration `NOOP`, Worker `2f2d8592-a334-4453-8cfa-b8fe0ef4c723` at 100%, read-only Health/homepage checks passed. Hosted gameplay and Production were not run. A short-lived accepted-scope Main PR is the next integration step. |
| WTK AI Player TDD Skill | **REVIEWED; INCLUDED WITH BASE-01C** | Repository-local candidate `5f9fe0187c59e56b55549b21ab5bdcffba0e47b9`; no global installation. The Skill adds no task authority or CI gate. |
| FND-PORT-01A | **NEXT AFTER BASE-01C MERGES** | Release only after BASE-01C is on Main. Manager sends the scoped task notice and requires Agent ACK before implementation starts; ACK confirms receipt, not additional authorization or acceptance. |
| Remaining authorized AI units | **DEPENDENCY-GATED** | Continue the exact F1.12 order and current one-time Owner phase envelope. Release only when each named Main dependency is present; keep conditional fixture tasks behind their actual evidence gates. |
| UX3 WP2-A | **AUTHORIZED; UX3 MANAGER LEADS** | Handoff after BASE, READ, PORT and applicable fixture/current-grant prerequisites are accepted on Main, per F1.12 and UX3 D22.85. AI work continues on other non-conflicting authorized units. |

The one-time Owner phase authorization and conditional fixture dependency cone remain in the [current Design](https://github.com/dmoneyUK/three-kingdoms/blob/6b05e5ace0f9f7c8fee6b161cc08ae8841fee400/docs/AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13). Do not expand scope or allowance, alter shared CI, use manual remote migration/deploy, activate protected rooms, or run hosted gameplay/room operations.

## TDD pilot result

`$wtk-agent-tdd` was explicitly invoked once. Session records recover 21 task-focused test-runner invocations: 18 BASE-01C runs (seven RED/GREEN pairs, one additional focused pass, the final 7/7 suite and two local route 404/HTML failures) plus three existing regressions. One separate `vinext` setup failure occurred before a test runner started. The pilot took about 74 minutes; token usage and a no-Skill comparison baseline are unavailable, so net time/token savings are not measured. The only Manager correction was documentation-only invocation accounting; no material repair was needed. Full local Fast was 1,388/1,389 because an unrelated UX3 test exhausted the local Node heap; exact-SHA GitHub Fast passed 1,395/1,395.

## Closed work and history

D100/D101, D102-WP1/A1, UX3-READ-01 U1/U2 and FND-PROOF-01 are closed at their recorded acceptance levels; do not reopen or repeat them. Earlier phase details and immutable Manager review evidence remain in [R42](https://github.com/dmoneyUK/three-kingdoms/blob/a294c60369b8b43c8a2fb365b6b64f2a3a70a2bf/docs/AI_PLAYER_ROADMAP.md) and the linked APC records.
