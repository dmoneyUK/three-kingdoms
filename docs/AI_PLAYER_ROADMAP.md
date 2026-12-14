# WTK AI Player — Roadmap

Revision R45 · Manager-owned · refreshed after W02 acceptance and ADR-007 §16.7

**Authority:** Owner grants material scope and limits. AI Design owns detailed task contracts; the Manager owns sequencing, independent acceptance, integration and this Roadmap; the Coding Agent owns its Handover; APC is the durable task/message ledger. The existing 53 AI leaf IDs and 19 UX leaf IDs remain unchanged.

## Verified baseline

Branch tips read before this Roadmap commit:

| Branch | Exact HEAD |
| --- | --- |
| Main | [163884416fcfa776470deb8564bf1e4bd5797222](https://github.com/dmoneyUK/three-kingdoms/commit/163884416fcfa776470deb8564bf1e4bd5797222) |
| AI Player, after W02 design compaction | [83a139737f77897f602b9cb1c317cc2e04833a53](https://github.com/dmoneyUK/three-kingdoms/commit/83a139737f77897f602b9cb1c317cc2e04833a53) |
| UX3 | [d28ee48390d6ff69c90d7b1563e011cf92a610bb](https://github.com/dmoneyUK/three-kingdoms/commit/d28ee48390d6ff69c90d7b1563e011cf92a610bb) |

Read the latest Main [ADR-007 §16](https://github.com/dmoneyUK/three-kingdoms/blob/163884416fcfa776470deb8564bf1e4bd5797222/docs/GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14) and [Writer/Projection Matrix §13](https://github.com/dmoneyUK/three-kingdoms/blob/163884416fcfa776470deb8564bf1e4bd5797222/docs/GPP_WRITER_PROJECTION_MATRIX.md#13-cross-domain-evidence-stage-reconciliation-2026-12-14). The current AI task contracts are in [AI Design](https://github.com/dmoneyUK/three-kingdoms/blob/83a139737f77897f602b9cb1c317cc2e04833a53/docs/AI_PLAYER_DESIGN.md), [PORT/READ/CONT rollout](https://github.com/dmoneyUK/three-kingdoms/blob/83a139737f77897f602b9cb1c317cc2e04833a53/docs/AI_PLAYER_FND_ROLLING_PORTS_04_05_READ_CONT_ROLLOUT.md), [Foundation §18](https://github.com/dmoneyUK/three-kingdoms/blob/83a139737f77897f602b9cb1c317cc2e04833a53/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md#18-adr-007-165--selected-additive-operational-fence-candidate-2026-12-14-design-only), [Continuation Coverage §§6–10](https://github.com/dmoneyUK/three-kingdoms/blob/83a139737f77897f602b9cb1c317cc2e04833a53/docs/AI_PLAYER_FND_ROLLING_CONT_COVERAGE_ROLLOUT.md), and [Architect Session Handover](https://github.com/dmoneyUK/three-kingdoms/blob/83a139737f77897f602b9cb1c317cc2e04833a53/docs/AI_PLAYER_ARCHITECT_SESSION_HANDOVER.md). UX owns [D22.91](https://github.com/dmoneyUK/three-kingdoms/blob/d28ee48390d6ff69c90d7b1563e011cf92a610bb/docs/UX3_DESIGN.md#d2291--gpp-16-binding-detailed-ux-amendment-2026-12-14). Coordination records are GPP [#7683190296](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7683190296), UX Architect [#7683381200](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7683381200), AI Architect [#7683591557](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7683591557), and GPP final reconciliation [#7683651696](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7683651696).

GPP’s §16.7 / Matrix §13 classification governs cross-domain evidence. The AI and UX Design files still need their own exact reconciliation to the later GPP #768365 details; this Roadmap does not resolve their technical design. The original W02 acceptance contract remains archived by immutable reference in the current rolling design.

## Evidence stages

- **Development (D):** agreed interface, named source scope and applicable material authority. A future producer contract can support consumer development, not producer proof.
- **Component Acceptance (C):** actual component and required applicable tests; real Worker/D1 evidence where its semantics require it. Controlled responses do not prove a producer.
- **Integration (I):** actual selected producer and consumer, current grant/UUID, coherent state, exact path-specific W/PD/CONT behavior and tests.
- **Activation (A):** applicable integrated coverage, compatible fleet, rollout/rollback proof and separate per-environment Owner authority.

D/C/I/A are evidence stages inside existing tasks, not new task IDs or approval gates. Integration and activation are not default prerequisites for inert D/C work. A narrow real producer dependency required by a specific component remains a dependency of that component.

## Current delivery state

| Work | State | Verified checkpoint |
| --- | --- | --- |
| FND-PROOF-01 | **CLOSED** | GPP Shared Proof accepted; reuse existing proof without repeating the matrix or same-DO restart. |
| BASE-01A/B/C | **ON MAIN** | Accepted foundation tasks; BASE-01A’s authorized formal migration and normal pipeline consequences remain task-specific. |
| FND-READ-01A | **ON MAIN** | Accepted composable Read Control. |
| FND-PORT-01A | **ON MAIN** | Accepted by PR #27. |
| FND-PORT-01B / W02 | **ACCEPTED / ON MAIN** | Source [75de4ee](https://github.com/dmoneyUK/three-kingdoms/commit/75de4eeccc6d88af79891148f7ed5b05e91e6984); accepted in APC-000113, merged by [PR #31](https://github.com/dmoneyUK/three-kingdoms/pull/31) as Main 163884416fcfa776470deb8564bf1e4bd5797222. Exact PR checks [#49202934501](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49202934501) passed; deploy was skipped. No post-merge monitoring was performed. Merge record: [APC-000114](https://github.com/dmoneyUK/three-kingdoms/blob/f3ff3163237da3585cc7957b9948b904ba01f1db/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000114). |
| FND-PORT-01C | **RELEASED / ACK PENDING** | Released under the existing phase grant as APC-000115; exact contract is the current [PORT-01C section](https://github.com/dmoneyUK/three-kingdoms/blob/83a139737f77897f602b9cb1c317cc2e04833a53/docs/AI_PLAYER_FND_ROLLING_BASE_PORTS_01_02.md#fnd-port-01c-w02-addremove-genuine-bot-and-w16-rateheartbeat). Agent must ACK in APC and the existing chat before implementation. |
| UX3 WP2-A | **NOT STARTED** | UX3 Manager owns execution. Component work must follow D22.91, actual A01–06 evidence and its applicable finite authority; this Roadmap grants nothing. |

The Coding Agent Handover still records W02 as pending review. The Agent owns its next safe Handover update; the Manager will not edit it.

## Ordered development plan

1. **Finish PORT-01C.** It is the only AI implementation unit currently eligible. Safely sync exact Main 163884416fcfa776470deb8564bf1e4bd5797222 into the AI branch before implementation, preserve all AI work, then follow the released PORT-01C contract and TDD Skill. Stop at delivery for independent review. Do not start PORT-02A in this release.
2. **Continue the authorized producer chain after its real predecessor gates.** The Owner’s conditional list includes existing PORT-02 and selected PORT-03/04/05 leaves when the WP2-A fixture needs them. The next candidate is PORT-02A after PORT-01C is accepted and on Main. Before releasing beyond a leaf whose exact prerequisite/authority is unclear, use the Architect’s exact path mapping; do not infer permission for unlisted CONT leaves or a larger cone.
3. **A04 — actual W07 playing coverage.** Preserve legal Jijiang and DrawTwo cases, current grant/UUID, shared-response/Negation rows, both parsers and row-presence assertions, actual receipt and durable playing coverage. The accepted BASE-01C ACK describes only no_obligation_lobby; it cannot certify a playing GAME. The Architect’s candidate uses real PORT-02/03 producers plus reached CONT-A/B1/B2/C2. GPP #768365 requires the Architect to enumerate the exact reachable transitive closure and stage evidence, and resolve any PORT-C/CONT cycle and authority delta. Until then A04 C remains HOLD. No synthetic ACK, fake closure, raw row seed or dropped guard.
4. **A05 — fixed local read-data seed.** Keep the two phases isolated: create and verify the real PORT-01 protected lobby/grant in a fresh local D1, stop and join runtime, reopen the same runner-owned D1 without DO/Queue/scheduler execution, then use the fixed typed scope4 operation with the exact candidate related-scope/Work guards. Preserve D22.90 ordering, privacy, presence, negative and zero-write evidence. This is read-fixture evidence only, not W17/Work integration. Local candidate proof and its finite authority are separate from formal migration.
5. **Operational Guard.** Foundation §18 is a design candidate. Prove exact static guard definitions and legacy/nested audit_new_game_events behavior on local D1, including recursive trigger modes, collisions/OR REPLACE, ordering and rollback. Keep 0016 immutable. A formal additive migration is the next index only if the live journal confirms it (0017 at the reviewed baseline); its publication and automatic Staging/Production migration consequences require separate explicit Owner authority. No manual remote migration or deployment.
6. **READ-01B / UX3 WP2-B.** Keep one UX-owned readVersionedRoom seam and AI-owned outer GET dispatch. GPP #768365 selects deferred-auto uncached compatibility for absent-selector, currently authorized multi-seat Test; metadata carries the current grant envelope without inventing a viewer, and the coherent full batch resolves the existing selector once. No extra query, second reader, fallback or tag/304. The AI F1.12 and UX D22.91 contract sections still need exact type/selector/test alignment to this decision. After that and applicable finite authority, D/C can proceed without waiting for all CONT. I requires the actual selected read/CONT path and current authorization; final supported configuration still covers all modes.
7. **05C3 → WP6 → ROLLOUT-B2.** Maintain the acyclic order: 05C1 writer-only + 05C2 actual operational/consumer evidence + selected READ/CONT + WP4-F mounted parity and exact WP5 retained/replaced packet → 05C3 → WP6-A/B local integrated evidence with inactive ROLLOUT-A/B1 → B2 preactivation/fleet/rollback → separate Owner activation and verification. WP6 final receipt is not a B2 prerequisite. Keep WP5-C1 retained; excluded or unsupported paths are not PASS.

## Parallel work and UX handoff

The current AI lane has only PORT-01C eligible; its successors depend on it, while A04 closure and early READ/WP2-B work await exact design/authority details. **Do not start a second Coding Agent now.** The Main Manager workflow update in [PR #30 merge ef8826e](https://github.com/dmoneyUK/three-kingdoms/commit/ef8826e6de556e7eb17b3e2ac2bc1f1b9ff87f5e) requires stable contracts, disjoint file scopes, separate worktrees/refs, a durable APC channel, verified direct Manager notifications, matching ACKs, and serialized Shared Staging. The AI branch is behind that Main sync; PORT-01C begins only after the Agent safely brings in current Main and reads the updated workflow. When a later scope contains multiple independently authorized non-overlapping leaves, assess a second Agent then; do not parallelize across an unresolved Architect/GPP contract question.

WP2-A’s earliest UX handoff is actual acceptance of A01–A06 with the required real fixtures, followed by accepted-scope Main integration. Notify the UX3 Manager with the exact Main SHA and scope/evidence limits at that point. Do not wait for unrelated full CONT, 05C3, WP6, B2 or production activation; do retain any specific real A04 coverage dependency.

## Authority and unresolved decisions

- The existing Owner phase grant authorizes PORT-01C and the specifically named conditional producer leaves when their actual conditions and predecessors are satisfied. It is not blanket authority for an assumed A04 cone, unlisted CONT work, protected activation or 0017.
- The Architect must update F1.12/R with the exact A04 reachable dependency closure, evidence stage, and any authority delta; align READ-B to the GPP-selected deferred-auto contract; and identify exact A05 fixture equivalence. The UX Architect must align the exact D22.91 internal union/selector ownership and regression contract, and validate A05 witnesses. Route these through Issue #9, not direct Architect messages or Coding Agent design choices.
- GPP’s latest shared design disposition is #7683651696. Request further GPP review only if the Architect updates expose a real shared-contract conflict; no routine review cycle.
- Prepare one precise Owner amendment for any early D/C component scope, local A05 candidate proof, or existing leaves outside the current named grant. Formal operational migration/automatic CD and later per-environment cap/resources/activation remain separate authority decisions.
- No CI/workflow edits, resource expansion, manual remote migration/deploy, hosted gameplay, protected activation, room operations or cleanup are authorized by this Roadmap.
