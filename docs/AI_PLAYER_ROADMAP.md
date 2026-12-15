# WTK AI Player — Roadmap

Revision R56 · Manager-owned · 2026-12-14

## Authority and baseline

Owner task scope and direct allowances remain controlling. Main [WTK Master Roadmap R1 §§2/2.1](https://github.com/dmoneyUK/three-kingdoms/blob/326abb07b9580f41d6de769e64bccb4123fe1384/docs/WTK_MASTER_ROADMAP.md), [ADR-007 §16](https://github.com/dmoneyUK/three-kingdoms/blob/02c27ec6b32880f3915c863596bdbfa028a08ce8/docs/GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14), [Matrix §13](https://github.com/dmoneyUK/three-kingdoms/blob/02c27ec6b32880f3915c863596bdbfa028a08ce8/docs/GPP_WRITER_PROJECTION_MATRIX.md#13-cross-domain-evidence-stage-reconciliation-2026-12-14), and Issue #9 comments [7717064652](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7717064652) and [7717126604](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7717126604) control the current stage and narrow supersession. The Main Master is read-only for this Manager. AI Design remains the technical contract; Manager Roadmap owns dynamic sequencing and current disposition. Preserve all 53 AI leaf IDs and exact technical contracts. The Master supersedes only conflicting old release and serial wording for its named units.

At this revision, Main is 326abb07b9580f41d6de769e64bccb4123fe1384, AI source/Handover delivery tip is 5e77cdf3211e1f089e6aa0a4461d5dd6557d0267, and UX3 is da197e80b6eaf809ffa95e53df44401c22f2529b. Main's moves from 02c27 through 326abb are UX3 D22.91 reservation/assignment documentation updates only. The Manager task branch safely merged current Main 326abb at `16bf408ea4fe863d2618d5bc438d1c2b252e0b90`; the last delivered AI source/Handover remains `5e77cdf3211e1f089e6aa0a4461d5dd6557d0267`.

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
| FND-PORT-02C / W05 | APC-000161 source 951375cf is still PENDING_REVIEW; APC-000162 requests one same-room, different-member-credential regression. Review found its new cross-room credential test proves room-context denial but does not prove a different authenticated member of the same protected room cannot act as the current actor. Correct that remaining wrong-actor case under the same task. The Peach compiler proof and exact-SHA CI/Staging evidence remain usable. |
| AI Architect shared work | F1.12 detailed amendments and linked contracts are present on the AI branch. AI Design still contains historical phase/serial wording around the current stage. Manager is routing a narrow Architect-owned reconciliation through Issue #9 and does not edit Architect-owned Design. |

## Current execution frontier

1. **W05 same-task correction — active.** Keep FND-PORT-02C open until same-room wrong-actor evidence is corrected and independently accepted. Then prepare the accepted-scope Main PR from the latest Main baseline, preserving only the approved 02C source/tests. Hold 02D1 and 02D2A until that 02C Main merge. After Main, inspect their exact file/test overlap and release one or both with isolated refs as safe.
2. **Foundation §18 Operational Guard candidate — APC-000163 TASK_AVAILABLE; direct/durable ACK pending.** Use only the exact static candidate in Foundation §18/ADR §16.7 and prove it on isolated local D1 baselines, including nested audit-trigger behavior, legacy parity, collisions, rollback and changes(). Do not change formal migration 0016, publish a new migration, invoke remote D1, deploy, or claim FND-ROLLOUT-01A complete. This candidate proof is the prerequisite for A05.
3. **FND-CONT-01A — next independent component slice.** After an Agent is free, release only the inactive normal automatic Draw descriptor/classifier with READ-01A and 02B as accepted Main producers. Require the pure classifier proof in the existing contract. Do not add scheduling, transport, Work/lease behavior, another descriptor or a false full-leaf acceptance.
4. **A05 fixed local read fixture — queued behind the actual §18 candidate proof.** Use the existing exact two-phase R contract: create and verify a real protected PORT-01 grant/roster, stop and join the runtime, reopen the same isolated local D1 without DO/Queue/scheduler, apply only the fixed typed scope4 seed under actual candidate guards, and prove all required privacy/order negatives and 4/5 read batches. This is not W17/Work proof, formal fence acceptance, or an A04 substitute. UX3 owns actual A05 reader acceptance.
5. **READ-01B — hold only the affected Development/Component slice until exact shared seam alignment.** AI owns outer GET dispatch; UX owns the single reader/orchestrator. Align the exact D22.91 union, selector and tests, including the deferred implicit multi-seat Test viewer. Explicit-selector inert dispatch can proceed once the exact seam is frozen. Do not wait for all CONT or invent a second reader. The Architect alignment request goes through Issue #9; no Agent chooses the architecture.
6. **A04 real playing coverage — architecture/evidence dependency remains open.** Preserve actual Jijiang/DrawTwo producers, W07 response/Negation rows, both parsers and durable playing coverage/receipt. No lobby-only ACK, raw row seed, fake fixture or extra producer closure is authorized. Architect resolves the exact reachable PORT/CONT closure; only A04/WP2-A C is held by it.
7. **Writer continuation.** Existing order remains 02C → 02D1/02D2A → 03A → 03B1 → 03C1/03D3 → 03E1 → 04A1 → 04C1, with each exact named predecessor and remaining grant. Do not infer 02D2B, 03B2, 03C2, extra A04 closure or complete CONT authority.
8. **Other existing stages.** UX Manager confirms WP2-A inactive D is ACTIVE/ACKED on code base Main 39577; Main 326abb only refreshes the reservation record. WP4-B remains the next independent UX lane after its single-writer boundary. WP2-A C still needs actual A01–06, PORT-01 roster/grant and qualified A04/A05. Keep 05C3 → WP6 → ROLLOUT-B2 acyclic; B2 preactivation is distinct from Owner Activation.

## Parallel dispatch and integration

One active unit per Agent, not one per domain. Manager may run multiple existing Coding Agent sessions only after confirming dependency readiness, disjoint normalized source/test files, separate worktrees/task refs, isolated local D1/process/port state, and no Shared Staging conflict. Assign each Agent one unit; record TASK_AVAILABLE in the existing Automation Channel and verify matching direct plus durable ACK before edits. Agent pushes only its assigned task ref. The Manager alone advances the canonical AI feature branch; independently review each exact SHA, then integrate accepted units sequentially. Serialize shared Handover/APC writes and Shared Staging operations. If isolation is not proven, use one source writer in that lane while other independent work continues. No new tracker, skill, leaf ID, CI gate, budget, paid resource or routine approval.

## Genuine holds and boundaries

- Main, scoped PR and normal CI remain required for accepted material; do not merge an unaccepted successor.
- Actual A04 coverage and the READ-B deferred-auto selector are bounded shared design/evidence holds. They do not stop the unrelated Writer, Guard or CONT work.
- A05 depends on actual candidate Guard proof. 02D1/02D2A depend on accepted 02C Main.
- Formal Operational Guard migration and its automatic Staging/Production consequences remain separately unauthorized. No manual migration/deploy, CI change, hosted gameplay, protected activation, Production operation or cleanup.
- Route shared architectural amendments to the responsible Architect through Issue #9. Manager closes ordinary same-contract implementation and test issues.
