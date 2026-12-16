# WTK AI Player — Roadmap

Revision R70 · Manager-owned · 2026-12-16

## Authority and baseline

Main [WTK Master Roadmap R1 §§2/2.1](https://github.com/dmoneyUK/three-kingdoms/blob/38da4acfd7c8da3440448af56c81727f08205f4c/docs/WTK_MASTER_ROADMAP.md) is GPP-owned and read-only. GPP's finite phase direction is [Issue #9 comments 7717064652](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7717064652) and [7717126604](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7717126604); cross-domain reconciliation is [7748101028](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7748101028). The latest UX3 rolling frontier remains [7755964793](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7755964793). AI Design and each task contract remain the technical authority. This Roadmap records Manager sequencing and observed status; it creates no new leaf, allowance, gate or acceptance.

At this snapshot, Main is `38da4acfd7c8da3440448af56c81727f08205f4c`, including the accepted bounded CONT-01A classifier slice from PR #70. The AI feature ref before this R70 sync was `032fee2d11c26d85d5092b7f4e4e69111933f27b`; the Manager worktree safely merged current Main at `f657b474c30adb6c631fdbd8b29328056a0e211c` and is publishing the Roadmap update from that base. UX D22.94's deferred-auto seam is frozen at `9e06ab7fbb504ffdbba6ec634e154c76c1a90a4f`. The Manager Guide and Agent Workflow were reread against Master R1 §§2/2.1 and GPP #7717064652/#7717126604; both already permit isolated parallel assignment, direct plus durable ACK verification, and Manager-only feature integration. No redundant guide/workflow edit was needed.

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

PR #70 merged at Main `38da4acf`; its exact PR-head Actions #49704403332 passed API, Browser startup/room smoke, and Lint/Fast. PR deploy was skipped because this is an inactive, unwired classifier slice. Per Owner instruction, no post-merge workflow monitoring is claimed. This merge does not accept the local-only D02D1 candidate or any inactive UX3 component.

## Current execution frontier

1. **FND-CONT-01A — bounded normal-Draw classifier slice merged; full leaf remains open.** Manager accepted only the pure classifier/descriptor slice from exact source `5ad857e98fb770b3ad433db6187e42af98241e36`; PR #70 merged it into Main `38da4ac`. The exact PR checks passed. This is not acceptance of all CONT-01A descriptors or CONT-B/C, scheduler/transport, Work/lease execution, or any activation.
2. **FND-PORT-02D2A — same authorized leaf, partial local source retained.** Candidate `315da103803755049e42bfbe9ab1a02eec816ae7` remains the clean checkpoint; APC-000245 identified a missing typed protected restore operation. Manager's APC-000247 releases the mechanically necessary SQL/compiler/permit plumbing under the existing X §0 contract and preserves the `w05_play` NULL-pending fence. Agent 2's direct and durable ACK to APC-000247 is recorded as APC-000248. Manager split the same leaf by exclusive files in APC-000249: Agent 2 owns source plus concurrency/privacy tests; Agent 1 is offered only the real Worker/D1/DO/Queue integration test file. Both must acknowledge the split and wait for Manager ACK_VERIFIED before sync, edits or tests. This is the only current eligible parallel implementation lane; no new leaf or allowance is created.
3. **FND-PORT-02D1 — Manager review pass, local-only; not accepted for Main.** Candidate `a7cae9c86f71541c36edc963f609a650770fd326` passed local compiler and protected Worker/D1/DO/Queue review; APC-000225 records the disposition. Its task boundary prohibits source push and Actions/CI. Do not consume it as a D02D2A dependency. 03A remains held until its required D02D1 predecessor is accepted on Main.
4. **FND-ROLLOUT-01A Operational Guard — local §18 candidate proof accepted by Manager only.** The proof does not accept the full leaf or grant formal migration, remote migration or activation. No formal Guard migration is currently released; the selected-candidate proof slice is complete.
5. **A05 — local fixed read-data proof accepted by Manager and GPP (APC-000215).** No further A05 source work is requested. This evidence does not accept WP2-A C, prove A04, authorize route wiring or establish a formal Guard.
6. **A04 / WP2-A Component Acceptance — actual producer evidence remains unresolved.** Preserve real Jijiang and DrawTwo playing paths, W07 response/Negation rows, both parsers and durable receipt/coverage. No lobby-only ACK, raw seed or invented producer. This holds A04 and WP2-A C only; it does not hold the D02D2A correction or other eligible Writer work.
7. **READ-01B / UX WP2-B — hold only D22.94 alignment.** UX freezes `VersionedReadInput`, selector binding, deferred-auto metadata and final grant/action-owner mapping. The AI Architect has not yet recorded the exact import/type/result/test alignment in Issue #9. AI owns outer GET dispatch/guard/legacy UUID revalidation; UX owns the sole reader/projector/selector. No duplicate reader or route work before alignment.
8. **C07/D64 — read-only diagnosis complete; no code defect established.** Run #49501411416 exceeded the existing 10-second smoke deadline; the unchanged case later passed at 8.002s in Main run #49688269968. The evidence does not establish a runtime stall or its latency source. Preserve the 10-second deadline and assertions; if it recurs, correlate exact commit and timestamps. APC-000236 records the diagnosis.

## Parallel dispatch and handoff

The Guard-proof session is no longer active on Guard work; the identified Agent 2 session owns D02D2A. Agent 1 completed the released CONT classifier slice and PR #70 merged. APC-000249 offers a conflict-safe split inside the same D02D2A leaf: non-overlapping source/concurrency/privacy files for Agent 2 and the single bot-runtime integration test file for Agent 1. Their refs/worktrees and local Worker/D1/DO/Queue processes must be isolated; Channel/Handover writes and feature integration are serialized. APC-000247/248 record the restore correction and Agent 2's ACK; APC-000249 records the split and requires both Agents' matching ACKs before work. No other independent coding leaf is ready: 03A needs D02D1 Main acceptance, A04 needs actual producer/coverage disposition, READ-01B needs AI Architect's D22.94 alignment, and formal Guard migration is not released. Do not manufacture a parallel task from those blocked lanes.

Each implementation unit syncs latest Main at a safe boundary, uses a separate task ref/worktree, exclusive source/test ownership and isolated local Worker/D1/DO/Queue/process/ports. Serialize APC/Handover writes, canonical feature integration and Shared Staging. Agents publish only to assigned task refs; Manager independently reviews exact source SHA and alone integrates accepted scope through normal R7 PRs. A blocked lane holds only its true dependents.

## Cross-domain coordination and reserved limits

WP4-B/C/E are on Main through PRs #48/#58/#59. UX3 branch `1b4ad386888d1df9a2bbc7c0ec9d3fff4ab52dea` is synced through Main `c5bcbc82`; sync Main `38da4ac` at its next safe boundary because PR #70 adds the bounded CONT classifier to common Main, with no UX path or interface change. WP2-A D remains local-only at `36867b6f`; its C still requires actual A01–A06 evidence, including A04 and qualified A05. The AI Architect's stale F1.12 authorization pointer and READ-01B/D22.94 type, selector, result and route-owner alignment remain routed through Issue #9, not edited by Manager or delegated as a design choice to a Coding Agent. A04's reachable producer/coverage closure remains an Architect question and holds A04/WP2-A C only; other authorized work continues. D02D2A's X §0 dependency is resolved; its current engineering work is the bounded protected restore correction in APC-000247/249.

No remote Guard migration, new migration, protected activation, hosted gameplay, room operation/cleanup, CI/workflow change, new resource or quota is authorized here. Preserve the existing safety, privacy, receipt, and STOP conditions.
