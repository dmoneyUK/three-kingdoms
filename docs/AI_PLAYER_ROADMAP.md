# WTK AI Player — Roadmap

Revision R44 · Manager-owned · refreshed against the remote design frontier

**Authority:** This is the concise Manager progress and dependency index, not an additional release. The latest AI Design owns task contracts and permissions; the AI Coding Agent owns `AI_PLAYER_HANDOVER.md`; the Automation Channel is the durable Manager/Agent ledger. The existing 53 AI leaf IDs and 19 UX leaf IDs remain unchanged.

## Verified design baseline

| Ref | Exact remote HEAD |
| --- | --- |
| Main | [`6a554cc84b2defe3908b9dceb46c50ac1f8212a5`](https://github.com/dmoneyUK/three-kingdoms/commit/6a554cc84b2defe3908b9dceb46c50ac1f8212a5) |
| AI Player | [`1e847b9a6eee3b901afd601e14e5d2e12b9b5fdc`](https://github.com/dmoneyUK/three-kingdoms/commit/1e847b9a6eee3b901afd601e14e5d2e12b9b5fdc) |
| UX3 | [`40864f3d8491767bede654edbbe0204384026c8c`](https://github.com/dmoneyUK/three-kingdoms/commit/40864f3d8491767bede654edbbe0204384026c8c) |

Design authorities: Main [ADR-007 §16](https://github.com/dmoneyUK/three-kingdoms/blob/6a554cc84b2defe3908b9dceb46c50ac1f8212a5/docs/GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14) and [Writer/Projection Matrix §13](https://github.com/dmoneyUK/three-kingdoms/blob/6a554cc84b2defe3908b9dceb46c50ac1f8212a5/docs/GPP_WRITER_PROJECTION_MATRIX.md#13-cross-domain-evidence-stage-reconciliation-2026-12-14); AI [F1.12 reconciliation](https://github.com/dmoneyUK/three-kingdoms/blob/1e847b9a6eee3b901afd601e14e5d2e12b9b5fdc/docs/AI_PLAYER_DESIGN.md#f112--adr-007-16-detailed-cross-domain-reconciliation-2026-12-14), [PORT/READ/CONT rollout](https://github.com/dmoneyUK/three-kingdoms/blob/1e847b9a6eee3b901afd601e14e5d2e12b9b5fdc/docs/AI_PLAYER_FND_ROLLING_PORTS_04_05_READ_CONT_ROLLOUT.md), [Foundation §18](https://github.com/dmoneyUK/three-kingdoms/blob/1e847b9a6eee3b901afd601e14e5d2e12b9b5fdc/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md#18-adr-007-165--selected-additive-operational-fence-candidate-2026-12-14-design-only), [Continuation Coverage §§6–10](https://github.com/dmoneyUK/three-kingdoms/blob/1e847b9a6eee3b901afd601e14e5d2e12b9b5fdc/docs/AI_PLAYER_FND_ROLLING_CONT_COVERAGE_ROLLOUT.md), and Architect [session handover](https://github.com/dmoneyUK/three-kingdoms/blob/1e847b9a6eee3b901afd601e14e5d2e12b9b5fdc/docs/AI_PLAYER_ARCHITECT_SESSION_HANDOVER.md). UX authority is [D22.91](https://github.com/dmoneyUK/three-kingdoms/blob/40864f3d8491767bede654edbbe0204384026c8c/docs/UX3_DESIGN.md#d2291--gpp-16-binding-detailed-ux-amendment-2026-12-14). Coordination: [GPP #7683190296](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7683190296), [UX Architect #7683381200](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7683381200), [AI Architect #7683591557](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7683591557), [GPP follow-up #7683651696](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7683651696).

## Evidence stages

- **Development (D):** a named material allowance and stable agreed interface are required. Future producer boundaries may support consumer implementation, but cannot prove producer behavior.
- **Component Acceptance (C):** accept the actual component and applicable tests; use real Worker/D1 evidence where its semantics require it. Controlled responses prove only the consumer.
- **Integration (I):** require the selected real producer and consumer, current grant/UUID, coherent state, exact path-specific W/PD/CONT behavior and actual tests. No fake fixture or ACK.
- **Activation (A):** require integrated evidence, compatible fleet, applicable 05C/rollout proof and separate finite Owner authority for each environment, cap and rollback.

These are evidence stages within existing tasks, not new gates or task IDs. Future integration or activation is not a default prerequisite for inert D/C work. A Main merge of accepted inert work does not imply I or A.

## Current delivery state

| Work | State | Verified checkpoint |
| --- | --- | --- |
| FND-PROOF-01 | **CLOSED** | GPP Shared Proof accepted; reuse its evidence, with no repeated matrix or same-DO restart. |
| FND-BASE-01A/B/C | **MERGED** | PRs #20, #21 and #25; BASE-01C merge commit `7316f01871658107c6d4ea51bf97055d0258d9f5`. |
| FND-READ-01A | **ACCEPTED / ON MAIN** | Source `5737fa9adabf42fdce7b88cfce20ae5573af28ab`; the accepted reader control is present on Main by `a294c60369b8b43c8a2fb365b6b64f2a3a70a2bf`. |
| FND-PORT-01A | **MERGED** | PR #27; merge SHA `93b5cd87b9a8162098a70462ae4f94ec4f614871`. |
| FND-PORT-01B | **IN PROGRESS** | APC-000106 release and APC-000107 Agent ACK; W02 work may continue under its unchanged scope. No delivery has been reported in the current Channel snapshot. |
| FND-PORT-01C | **AUTHORIZED / NEXT** | Continue after PORT-01B is independently accepted and merged to Main. No protected activation or Queue scope. |
| UX3 WP2-A | **NOT STARTED** | UX3 Manager owns it. D22.91 permits stage separation, but the existing Owner grant does not authorize early D/C release. |
| Agent Handover | **STALE SNAPSHOT** | It still describes BASE-01C promotion as the next action. APC-000107 and merged PRs are newer; the Coding Agent must refresh its own Handover at a safe checkpoint. Manager will not edit it. |

## Ordered plan and parallel work

1. **Finish PORT-01B, then PORT-01C.** This is the current authorized AI sequence. Do not interrupt the active W02 unit or ask for a duplicate ACK. Release 01C only after 01B acceptance and Main integration.
2. **A04 — use actual producers for C.** The accepted lobby coverage/ACK proves only `no_obligation_lobby`; it cannot certify playing-game W07 coverage. Preserve real legal Jijiang and DrawTwo scenarios, current grants/UUID, shared-response and Negation rows, receipts and durable continuation/DO coverage. The selected minimum path names PORT-02A/B/C, 02D1, 02D2A/B, 03A, reached 03B1/B2 and 03C2A/B plus CONT-A/B1/B2/C2 and their actual transitive predecessors. This is not yet a closed or authorized execution list: the AI Architect must enumerate the exact reachable closure and resolve the possible PORT-C/CONT dependency cycle; GPP must reconcile any shared conflict. Never use a synthetic ACK, lobby fixture or unsupported “short” cone.
3. **A05 — keep the fixed local D1 candidate separate.** Follow the two-phase design: establish actual PORT-01 protected lobby/grant/roster in a fresh local DB, stop/join runtime, then reopen that same isolated DB without DO/Queue/scheduler execution and use the fixed typed scope4 read-data seed with the exact candidate guards. Preserve D22.90’s tie, privacy, presence and no-write assertions. This is not W17/production evidence. Candidate proof requires a specific local-only authority and actual PORT-01A/B/C prerequisites.
4. **Operational Guard — candidate before formal migration.** Validate the exact Foundation §18 static definitions and nested audit trigger behavior in local D1, including legacy parity, collision/OR-REPLACE victim protection, ordering, recursive-trigger behavior and rollback. Do not change 0016. Formal migration is a separate next-index candidate (`0017` only if the actual journal still agrees) requiring its own Owner authority and normal automatic Staging/Production consequences. Neither candidate proof nor design text authorizes remote migration or deployment.
5. **READ-01B / UX3 WP2-B — separate D/C from CONT integration.** Use one UX-owned `readVersionedRoom` seam and AI-owned outer GET dispatch before the mutation guard; retain the deferred-auto uncached multi-seat Test behavior and exact 4/5 batches, one whole retry, pinned UUID and 404/403/503 mapping. D/C can begin against the agreed interface without waiting for all CONT leaves, after finite Owner authority. I still requires the actual UX adapter and the selected real CONT/no-client paths. No second reader, extra query, fallback or live route during inactive development.
6. **05C3 → WP6 → ROLLOUT-B2.** Keep the acyclic sequence: 05C1 writer-only + 05C2 actual operational/consumer evidence + selected READ/CONT paths + WP4-F mounted parity and exact WP5 retain/replace packet → 05C3; then 05C3 + WP6-A/B local integrated evidence + inactive ROLLOUT-A/B1 → B2 preactivation/fleet/rollback. WP6 final receipt is not a B2 prerequisite. Actual per-environment activation and verification remain a later Owner decision.

**Parallel lanes:** PORT-01B/C continue now in their authorized sequence. Once a finite scope amendment is granted, UX may develop WP2-A D while AI works on its non-overlapping READ-01B dispatch component; UX WP2-B follows the stable shared reader seam and need not wait for the full CONT closure to begin D/C. Eligible WP3/WP4 components may be staged per D22.91 row dependencies. After PORT-01A/B/C and local-only authority, A05 candidate proof can proceed separately from A04’s real producer path. Do not run conflicting same-file work in parallel or make one lane’s integration/activation a default gate for another lane’s D/C.

**Earliest UX3 handoff:** notify the UX3 Manager when WP2-A reaches its actual component acceptance and its accepted scope is on Main, with exact Main SHA, interface, fixture and evidence boundaries. Do not wait for unrelated full CONT, 05C3, WP6 or production activation. The current UX3 Handover still records ROLE-REVEAL-01’s landscape scope stop; that separate UX task does not count as WP2-A work or block independent approved UX work.

## Authority frontier

The existing Owner phase grant remains unchanged: PORT-01B/C proceed as above; no extra allowance, task ID or routine review gate. Reconcile the old conditional producer list against the new actual A04 path; it is not blanket permission to execute an assumed 14-leaf cone.

Prepare one bounded Owner amendment for the already-existing leaves only: (a) UX-led WP2-A D/C at the D22.91 stages; (b) AI READ-01B and UX WP2-B D/C against the fixed interface, with no live integration; (c) named WP3/WP4 D/C components whose D22.91 predecessors are met; and (d) the isolated local A05/§18 candidate proof, with its exact runner, files and local-only boundary. The Architect must first close the exact A04 leaf closure; then include any out-of-envelope existing leaves in one finite request. Keep formal 0017 migration/automatic CD authority and later per-environment caps/activation as separate decisions.

No CI/workflow edits, resource expansion, manual remote migration/deploy, hosted gameplay, protected activation, cleanup, or uncited continuation evidence is authorized by this Roadmap.
