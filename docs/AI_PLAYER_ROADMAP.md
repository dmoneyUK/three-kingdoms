# WTK AI Player — Roadmap

Revision R67 · Manager-owned · 2026-12-16

## Authority and baseline

Main [WTK Master Roadmap R1 §§2/2.1](https://github.com/dmoneyUK/three-kingdoms/blob/bf45ef0bb8040865992993a72c0a23160f2b53d0/docs/WTK_MASTER_ROADMAP.md) is GPP-owned and read-only. GPP's active finite phase direction is [Issue #9 comments 7717064652](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7717064652) and [7717126604](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7717126604); current shared-dependency reconciliation is [7748101028](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7748101028). The latest UX3 rolling frontier is [7755964793](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7755964793). AI Design and each task contract remain the technical authority. This Roadmap records Manager sequencing and observed status; it creates no new leaf, allowance, gate or acceptance.

At this snapshot, Main is `bf45ef0bb8040865992993a72c0a23160f2b53d0`; its code baseline is `e9d47f65c531d749b039aecf10cea89528428cdf`, with later Manager/UX3 documentation commits. AI feature includes this Main at merge `c44cd2eb7f3970268ba03389e356ff756ce8ea1a`; current feature tip before R67 is `681712f495373e0bb7bfa343a079ab503935a770`. UX D22.94's deferred-auto seam is frozen at `9e06ab7fbb504ffdbba6ec634e154c76c1a90a4f`. The Manager Guide and Agent Workflow were reread against Master R1 §§2/2.1 and GPP #7717064652/#7717126604; both already remove obsolete serial/reapproval restrictions and specify isolated parallel assignments, direct plus durable ACK verification, and Manager-only feature integration. No further change to these task-neutral guides was needed.

Preserve all 53 AI Leaf IDs and existing task grants. Distinguish the four gates:

- **Development:** exact authority, contract and usable component seam.
- **Component Acceptance:** independent source review and actual contract evidence.
- **Integration:** actual selected producer/consumer, grant and coherent receipt/continuation.
- **Activation:** separate fleet, rollback, environment cap and Owner authority.

A later Integration or Activation gate is not a default prerequisite for eligible Development.

## Accepted Main baseline and progress counts

- **AI Player: 10/53** accepted Main — BASE-01A/B/C, READ-01A, PORT-01A/B/C, and PORT-02A/B/C. This is 18.9%.
- **UX3: 3/19** accepted Main — WP4-B/C/E via PRs #48, #58 and #59. This is 15.8%.
- **Combined: 13/72 (18.1%)** accepted Main task count. These fractions count scoped leaves, not engineering effort or whole-game completion.

Main deploy workflow #49688269968 succeeded on source-code baseline `e9d47f65`; subsequent Main changes through `be7ed918` are UX3 documentation only. Feature Staging CI #49690739991 succeeded on `045188cc`; later feature commits through `6081389c` are documentation-only Main syncs. Neither result accepts the local-only D02D1 candidate or any inactive UX3 component.

## Current execution frontier

1. **FND-PORT-02D1 — Manager review pass, local-only; not accepted for Main.** Exact candidate `a7cae9c86f71541c36edc963f609a650770fd326` passed the local compiler and protected Worker/D1/DO/Queue review; APC-000225 records the disposition. Its task-specific boundary prohibits source push and Actions/CI. Keep this candidate isolated; do not consume it as a D02D2A dependency.
2. **FND-ROLLOUT-01A Operational Guard — local §18 candidate proof accepted by Manager only.** It is a prerequisite proof for A05, not formal migration, full leaf acceptance, Main acceptance, remote migration or activation. No formal Guard migration is currently released.
3. **A05 — local fixed read-data proof accepted by Manager and GPP (APC-000215).** No further A05 source work is requested. This evidence does not accept WP2-A C, prove A04, authorize route wiring, or establish a formal Guard.
4. **FND-CONT-01A — ACK_VERIFIED, implementation active.** Master R1 §2 releases the exact existing normal-Draw classifier contract after READ-01A and PORT-02B, both accepted on Main. Direct and durable ACKs matched the refreshed feature task base `6081389c6c72d59dda0093703c29948aea61efbc`, with Main `be7ed918` an ancestor; Manager recorded ACK_VERIFIED as APC-000234. Limit work to the named pure classifier and tests. No scheduler, transport, Work/lease, other descriptor or false full-leaf acceptance.
5. **C07/D64 — read-only diagnosis complete; no code defect established.** On failed run #49501411416, last budget-window change was at 9.825s; the deadline diagnostic read at 10.102s first observed epoch 3, with the DO scheduled and matching pending Work. The unchanged case later passed at 8.002s in Main run #49688269968. This does not prove a runtime stall, flaky test, or the exact latency source. Preserve the 10-second deadline/assertions; if it recurs, correlate commit and observation timestamps. Manager disposition and run links are recorded in APC-000236.
6. **READ-01B / UX WP2-B — hold only the real shared-contract alignment.** UX D22.94 §16.7 freezes `VersionedReadInput`, selector binding, deferred-auto metadata and final grant/action-owner mapping. Current AI contract still uses the older `readVersionedRoom(db, scope)` shape. AI Architect must align the exact imports/types/result/tests through Issue #9; AI owns outer GET dispatch/guard/legacy UUID revalidation, UX owns the sole reader/projector/selector. No duplicate reader or route work before alignment.
7. **A04 / WP2-A Component Acceptance — actual producer evidence remains unresolved.** Preserve real Jijiang and DrawTwo playing paths, W07 response/Negation rows, both parsers and durable receipt/coverage. No lobby-only ACK, raw seed or invented producer. This holds A04 and WP2-A C only; it does not hold CONT-01A, A05's already accepted local proof or unrelated Writer work.
8. **FND-PORT-02D2A — ACK_VERIFIED; implementation active on its exclusive paths.** X §0 and the AI Design dependency row require BASE and PORT-02C on Main, both satisfied; they do not require 02D1. APC-000238 corrected the path reservation; Manager verified Agent 2's direct/durable ACK and clean isolated task ref `codex/fnd-port-02d2a-20261216` at `681712f495373e0bb7bfa343a079ab503935a770`, with Main `bf45ef0` an ancestor (APC-000240). It may implement the exact §0 source plus `tests/api/concurrency.test.mjs` and `tests/api/privacy-response.test.mjs`. CONT-01A owns `tests/api/bot-runtime-integration.test.mjs` and the shared Handover until delivery; Agent 2 completes those same-task obligations after Manager confirms release. This is a file reservation, not a technical predecessor. Do not import the unaccepted local D02D1 candidate. 03A still waits for accepted D02D1 Main. Continue `03A → 03B1 → {03C1,03D3} → 03E1 → 04A1 → 04C1` at each exact accepted predecessor. Preserve the no-cycle order `05C3 → WP6 → ROLLOUT-B2`. No implied release of 02D2B, 03B2/03C2, extra A04 producer, formal migration or activation.

## Parallel dispatch and handoff

Two existing AI Coding Agent sessions are active on parallel implementation lanes: Agent 1 owns CONT-01A; Agent 2 owns D02D2A's exact source plus concurrency/privacy test paths under verified APC-000240. Their current code writes are disjoint. `tests/api/bot-runtime-integration.test.mjs` and `AI_PLAYER_HANDOVER.md` remain exclusively reserved to Agent 1 until delivery; Agent 2 then completes those same-task deliverables after Manager confirms handoff. C07/D64 diagnosis is complete. D02D1's local-only candidate remains parked and must not be merged into D02D2A. APC-000234/235 record prior releases; APC-000236 records the C07 disposition; APC-000237/238/239/240 record D02D2A availability, path correction, matching ACK and ACK_VERIFIED. No new Agent resource, task ID, paid capacity or parallel Staging operation is created.

Each implementation unit syncs latest Main at a safe boundary, uses a separate task ref/worktree, exclusive source/test ownership and isolated local Worker/D1/DO/Queue/process/ports. Serialize APC/Handover writes, canonical feature integration and Shared Staging. Agents publish only to assigned task refs; Manager independently reviews exact source SHA and alone integrates accepted scope through normal R7 PRs. A blocked lane holds only its true dependents.

## Cross-domain coordination and reserved limits

WP4-B/C/E are on Main; WP4-C integration still needs the actual WP4-A header plus READ-B UUID/grant/body/scope evidence. UX3 branch `af49c2c9d44a88e5360b1942687d28faa9a641ed` is synced through Main `bf45ef0` with documentation-only changes. WP2-A D remains local-only at `36867b6f`; its C still requires actual A01–A06 evidence, including A04 and qualified A05. AI accepted Main capabilities already provide PORT-01, W05 and normal draw/turn primitives; UX may consume only the exact accepted Main contracts applicable to its own task. The AI Architect's stale F1.12 authorization pointer and READ-01B/D22.94 type, selector, result and route-owner alignment remain routed through Issue #9, not edited by Manager or delegated as a design choice to the Coding Agent. A04's reachable producer/coverage closure remains an Architect question and holds A04/WP2-A C only; independent work continues without waiting. D02D2A dependency is resolved by its exact X §0 contract and no longer blocks development.

No remote Guard migration, new migration, protected activation, hosted gameplay, room operation/cleanup, CI/workflow change, new resource or quota is authorized here. Preserve the existing safety, privacy, receipt, and STOP conditions.
