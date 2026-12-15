# WTK AI Player — Roadmap

Revision R60 · Manager-owned · 2026-12-15

## Authority and baseline

Owner task scope and direct allowances remain controlling. Main [WTK Master Roadmap R1 §§2/2.1](https://github.com/dmoneyUK/three-kingdoms/blob/ecefaa2a1ea6238dc453c411200b4dcb2b116fc1/docs/WTK_MASTER_ROADMAP.md), [ADR-007 §16](https://github.com/dmoneyUK/three-kingdoms/blob/02c27ec6b32880f3915c863596bdbfa028a08ce8/docs/GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14), [Matrix §13](https://github.com/dmoneyUK/three-kingdoms/blob/02c27ec6b32880f3915c863596bdbfa028a08ce8/docs/GPP_WRITER_PROJECTION_MATRIX.md#13-cross-domain-evidence-stage-reconciliation-2026-12-14), and Issue #9 comments [7717064652](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7717064652) and [7717126604](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7717126604) control the current stage and narrow supersession. The Main Master is read-only for this Manager. AI Design remains the technical contract; Manager Roadmap owns dynamic sequencing and current disposition. Preserve all 53 AI leaf IDs and exact technical contracts. The Master supersedes only conflicting old release and serial wording for its named units.

At this revision, Main is `ecefaa2a1ea6238dc453c411200b4dcb2b116fc1`; PR #46 changes only UX3 Design documentation from the prior Main `f35f99b3`. The AI feature tip before the R60 Main sync was `cb8a4077d3d7d455d2b13907e16dc5fb1bd08271`; R60 is based on the latest Main. The current UX3 branch tip is `a0c195053c0356be0235bb344e8de76ab9fb602b`. FND-PORT-02C / W05 candidate `5810a8f1a25783ce485be864487d5f9e8ca2d43d` was integrated by accepted-scope PR #44, whose exact head was `3bbfbcf66003cc64eab97c0f1ddbb43d8384c022`; exact-head checks passed after the API-only retry, and Main now contains the merge. UX3 current design ref is `a0c195053c0356be0235bb344e8de76ab9fb602b`.

## Four evidence gates

- **Development Gate:** the unit has current authority, its exact contract and a stable component seam. Unrelated later Integration or Activation work is not a default prerequisite.
- **Component Acceptance Gate:** independently verified implementation and the contract's actual component tests; use real Worker/D1 proof when the component changes those semantics.
- **Integration Gate:** the selected real producer and consumer, current grant/UUID, coherent state, receipt and exact continuation path are proven. Controlled fixtures do not stand in for real integration.
- **Activation Gate:** separate fleet/rollback and per-environment authority. It does not block eligible inactive Development or Component work.

An accepted inert component may be promoted to Main through its normal scoped PR and required checks while later Integration/Activation evidence remains open, if the contract permits it. Main integration is not a substitute for the product Integration Gate.

## Accepted Main baseline

| Existing work | Current state |
| --- | --- |
| FND-PROOF-01 and BASE-01A/B/C | Accepted and closed; GPP Shared Proof accepted. |
| READ-01A and PORT-01A/B/C | Accepted on Main. |
| FND-PORT-02A / W03 and 02B / W04 | Accepted on Main, through PR #36/#37. |
| FND-PORT-02C / W05 | Candidate `5810a8f1a25783ce485be864487d5f9e8ca2d43d` was independently reviewed: Standards 0 / Spec 0. The real local Worker/D1 same-room denial regression passed 1/1 in Manager review. Accepted-scope PR #44 contained only the 12 W05 source/test files at exact head `3bbfbcf66003cc64eab97c0f1ddbb43d8384c022`; exact-head Actions #49432837039 passed after retrying only the unrelated existing API timing failure. PR #44 merged to Main `4111fd618ce6b68f7cd996770ded716372abcf1d`; latest Main `ecefaa2a` adds UX3 Design docs only via PR #46. 02D1 is now dependency-ready; 02D2A follows 02D1 because the contracts share route/registry integration surfaces. |
| AI Architect shared work | F1.12 detailed amendments and linked contracts are present on the AI branch. Older phase/serial wording remains in Architect-owned Design; Main Master R1 §§2/2.1 is the binding narrow supersession. The Manager has requested a Design pointer/reconciliation through Issue #9 and does not edit Architect-owned Design or wait on that wording to block unaffected released work. |

## Current execution frontier

1. **FND-PORT-02D1 — TASK_AVAILABLE to the existing primary Coding Agent.** Its 02C/Main predecessor is satisfied by PR #44 merge `4111fd618ce6b68f7cd996770ded716372abcf1d`; task start will sync to latest Main `ecefaa2a1ea6238dc453c411200b4dcb2b116fc1`. Execute only the existing typed stratagem-root opening contract in `AI_PLAYER_FND_ROLLING_PORTS_02D_03.md` §FND-PORT-02D1, with its named source/test boundaries and actual Worker/D1 evidence. Require direct plus durable ACK before edits/tests. Do not broaden to generic play or activate unsupported continuations.
2. **FND-ROLLOUT-01A Operational Guard — TASK_AVAILABLE to the second existing Agent; ACK not yet verified.** The Agent has completed read-only startup checks and invoked the authorized TDD Skill, but no matching direct+durable ACK, source/test edit or proof run is observed. Refresh its task base to current Main `ecefaa...` and current AI feature after this Roadmap update, then verify both ACKs before any local proof. Scope remains exact Foundation §18/ADR §16.7 selected-candidate proof on isolated local D1; no formal migration 0016 change/publication, remote D1, deployment or migration. Its result is a prerequisite only for the A05 fixture.
3. **FND-PORT-02D2A — next Writer unit after 02D1 is independently accepted and integrated to Main.** Keep 02D1/02D2A sequential because both touch route/registry and related protected-operation tests; do not let separate task refs conceal overlapping writers.
4. **FND-CONT-01A — independent normal-Draw classifier slice.** Release to a freed existing Agent when its exact task contract/file-test ownership is rechecked. READ-01A and 02B are accepted Main producers. Implement only the inactive normal automatic Draw descriptor/classifier and pure classifier proof; no scheduler, transport, Work/lease, other descriptor or full-leaf acceptance. It need not wait for A04/A05 or later integration.
5. **A05 fixed local read fixture — queued behind actual §18 candidate proof and PORT-01 roster/grant.** Use the exact two-phase R contract: create/read back a real protected roster, stop and join runtime, reopen the same isolated local D1 without DO/Queue/scheduler, apply the fixed typed scope4 seed under actual candidate guards, and prove required privacy/order negatives and 4/5 read batches. Not W17/Work proof, formal fence acceptance, or an A04 substitute; UX3 owns actual reader acceptance.
6. **READ-01B — prepare only the compatible inactive reader dispatch after seam freeze.** AI owns outer GET dispatch; UX owns the single reader/orchestrator. Pin the D22.91 union, selector and test seam before release. Explicit-selector inert Development can proceed independently; hold only protected implicit multi-seat Test auto-selection until a minimal identity proof or approved compatibility contract exists. Do not wait for all CONT or add a second reader.
7. **A04 real playing coverage — bounded architecture/evidence hold.** Preserve actual Jijiang/DrawTwo producers, W07 response/Negation rows, both parsers and durable playing coverage/receipt. No lobby-only ACK, raw seed, fake fixture or extra producer closure. Architect/GPP resolve only the reachable PORT/CONT producer path; this holds A04 and UX WP2-A Component acceptance, not 02D1, Guard or CONT classifier.
8. **Remaining Writer sequence and cycles.** Continue 03A → 03B1 → 03C1/03D3 → 03E1 → 04A1 → 04C1 only at each exact accepted predecessor and remaining grant. Do not infer 02D2B, 03B2, 03C2 or extra A04 closure. Preserve 05C3 → WP6 → ROLLOUT-B2 without a dependency cycle; no Activation authority is inferred.

## Parallel dispatch and integration

One active unit per Agent, not one per domain. Current parallel plan uses only the two existing AI Coding Agent sessions: isolated local-only §18 Guard proof and isolated 02D1 Writer implementation. Their source/test ownership and local stores/processes must remain separate; Guard must not modify source/test files, and neither lane runs Shared Staging concurrently. The 02D1/02D2A overlap is serialized. After each Agent is free, dynamically release CONT-01A or the next exact dependency-ready unit. Record TASK_AVAILABLE in the existing APC, send the matching direct assignment, and require both direct and durable task-specific ACK before edits/tests. Agent pushes only its assigned task ref. The Manager alone advances the canonical AI feature branch; independently review exact SHAs and integrate accepted units sequentially. Serialize shared Handover/APC and Shared Staging operations. If isolation is not proven, hold only that assignment. No new tracker, Skill, leaf ID, CI gate, budget, paid resource or routine approval.

## Genuine holds and boundaries

- Main, scoped PR and normal CI remain required for accepted material; do not merge an unaccepted successor.
- Actual A04 coverage and the READ-B deferred-auto selector are bounded shared design/evidence holds. They do not stop the unrelated Writer, Guard or CONT work.
- A05 depends on actual candidate Guard proof. 02D1/02D2A depend on accepted 02C Main, now satisfied at `4111fd...` and synced through `ecefaa...`; 02D2A also waits for 02D1 Main because of shared route/registry ownership.
- Formal Operational Guard migration and its automatic Staging/Production consequences remain separately unauthorized. No manual migration/deploy, CI change, hosted gameplay, protected activation, Production operation or cleanup.
- Route shared architectural amendments to the responsible Architect through Issue #9. Manager closes ordinary same-contract implementation and test issues.
- The Manager Guide and Agent Workflow were checked at AI feature base `52c7edb` and carried unchanged through Main `ecefaa2a`: they already define the R1 per-Agent parallel model, isolated task refs/worktrees, direct+durable ACK/ACK_VERIFIED, Manager-only feature integration, and Main sync. No conflicting serial restriction remains there, so they are unchanged in this revision.
