# WTK Master Roadmap — R2.1 (2027-01-01)

**GPP-owned, Main-only, read-only for both Managers.** One global coordination DAG, not a live status ledger, task dispatcher or additional acceptance gate. Existing task IDs, technical contracts, direct allowances and role ownership remain.

## 1. Authority, sources and versioning

- Technical authority: [GPP ADR-007 §16/16.7](GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14), [Matrix §13](GPP_WRITER_PROJECTION_MATRIX.md#13-cross-domain-evidence-stage-reconciliation-2026-12-14), [AI F1.12 @951375cf](https://github.com/dmoneyUK/three-kingdoms/blob/951375cf1da202d6f8a70cb8334a95e8ba6e1d7a/docs/AI_PLAYER_DESIGN.md#f112--current-rolling-architecture-design-backlog-architect-2026-12-11-design-only), [UX D22.91 @d17f1f39](https://github.com/dmoneyUK/three-kingdoms/blob/d17f1f39c386b6f17c49bad83d7dd5e584288a32/docs/UX3_DESIGN.md#2-existing-19-ux-leaf-dependency-map--d2291-stage-amendment-binding-design-not-release), and their linked exact contracts. [AI Architect parallel proposal, 22:40 UTC](https://github.com/dmoneyUK/three-kingdoms/blob/951375cf1da202d6f8a70cb8334a95e8ba6e1d7a/docs/AI_PLAYER_DESIGN.md#f112--cross-domain-parallel-development-proposal-2026-12-14-2240-utc-for-gpp-coordination). The tables below are a coordination projection of those pinned dependency rows, not a second technical specification. Reconcile changed edges with Architect/GPP before acting on the affected edge; unrelated work continues.
- [Original finite Owner grant @e5aeb1cd](https://github.com/dmoneyUK/three-kingdoms/blob/e5aeb1cd900640bc602292ce46ae1d749f4e324b/docs/AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13) records the original grant; §2.6 supersedes its narrow phase restrictions. Do not reinterpret a design proposal, priority, ACK, green CI, or planned lane as scope/budget/acceptance. Owner retains direct Agent allowances.
- AI Manager owns [AI Roadmap R54/live](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_ROADMAP.md) and [APC durable channel](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md). UX Manager owns [UX live Design execution/acceptance record](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_DESIGN.md) and existing agreed UX channel. UX may extract its current execution section into a lightweight UX3_EXECUTION_PLAN.md if it becomes the single Manager-owned execution record, with a pointer instead of duplication; not a second planning DAG. Each Agent owns its Handover. No Manager writes this master or another Manager's record. GPP Status is an on-demand snapshot, not another live ledger.
- For a long interruption, recover from the current [GPP handover](GPP_SESSION_HANDOVER.md) and each domain's own Handover and Roadmap. Verify the exact source, working tree, PR/CI state, retained failures and next authorized action before resuming. Managers and Agents keep their own records current at safe checkpoints. A handover does not grant new scope or automatically restart paused work.
- At startup and safe task boundary read current Main master version and actual domain records/accepted Main SHAs; reload changed/relevant contract sections only. No full historical reread on each task, duplicate acceptance, polling or scheduler service. Document changes only when shared dependencies/priority/authority change. Use existing Guide, R7 and communication protocol; no changes to Skill, CI, workflow or resources.

## 2. Execution authority

**Current authority is §2.6.** The earlier phase restrictions below are historical. The [complete prior text](https://github.com/dmoneyUK/three-kingdoms/blob/7f77e99cd33c1cc7426a1df6d1a7f4d36664260c/docs/WTK_MASTER_ROADMAP.md) retains the original scoped proofs, approvals and predecessor details. Technical contracts, safety, role ownership and external gates remain in force.

### 2.1 Binding removal of obsolete execution restrictions — Owner 2026-12-14 23:14 UTC

The earlier finite parallel phase removed blanket serial restrictions for named work. Managers own ready selection and independent review. The historical phase table and exact isolation conditions are in the [prior revision](https://github.com/dmoneyUK/three-kingdoms/blob/7f77e99cd33c1cc7426a1df6d1a7f4d36664260c/docs/WTK_MASTER_ROADMAP.md#21-binding-removal-of-obsolete-execution-restrictions--owner-2026-12-14-2314-utc). Preserve actual file/resource isolation and existing allowances.

### 2.2 Owner direction — deliver independently useful player behavior (2026-12-27)

A bounded behavior may be promoted when a player can lawfully act, see the result and continue or resume. Define included modes and paths in BDD terms. Managers independently review and use normal R7 PR/CI. Coding Agents own internal tests and status codes. Preserve authorization, privacy, card conservation, replay and restart safety. Record only the delivered scope; do not close a wider leaf or infer activation.

<a id="22-owner-approval-2026-12-20-for-two-local-proof-paths"></a>

### 2.2.1 Owner approval 2026-12-20 for two local proof paths

Historical controlled Human/Test proof grants for Jijiang/DrawTwo and Lu Xun Second Wind allowed local composition only. They do not establish broader leaf acceptance or production activation. Exact evidence and limits remain in the [prior revision](https://github.com/dmoneyUK/three-kingdoms/blob/7f77e99cd33c1cc7426a1df6d1a7f4d36664260c/docs/WTK_MASTER_ROADMAP.md#22-owner-approval-2026-12-20-for-two-local-proof-paths).

### 2.3 Product delivery measurement — Owner request 2026-12-27

[Product Delivery Scorecard](WTK_PRODUCT_DELIVERY_SCORECARD.md) measures independent outcomes and fixed scenarios. §§3–4 remain the technical dependency index. Count each behavior once; do not change the denominator without versioned scope reconciliation. Scoring grants no execution authority.

### 2.4 Owner approval — two independently useful hero behaviors (2026-12-27)

The approved Human/Test Guo Jia damage-to-card-distribution and Zhuge Liang turn-start card-reordering paths are within the planned scope. Preserve private ownership, legal order and insufficient-card rules. No Bot/Work, migration or activation was granted by this decision.

### 2.5 Owner resumption — ordinary discard and turn handoff (2026-12-28)

The approved ordinary Human/Test excess-hand discard and next-living-seat handoff include protected writes, continuation, receipts/ACK and restart. Nested turn triggers, Bot/Work, migration and activation were outside that grant. Track actual delivered paths in the Scorecard.

### 2.6 Owner direction — authorize the remaining planned work (2026-12-28)

Owner authorizes continued delivery of the unfinished work already defined in §§3–4 and the linked current domain contracts. Both Managers may release design, implementation, focused local validation, independent review, and accepted-scope R7 PR integration for their own planned work without seeking a new Owner or GPP approval for each item. This supersedes the earlier narrow phase and per-item release restrictions in §§2–2.5 and older domain documents where they conflict. The Scorecard remains the measure of product delivery. Completed work is not reopened.

- AI may advance the remaining gameplay, protected writers, continuation, read and rollout preparation paths, including ordinary discard successors, shared and nested rescue, work allocation and settlement, and their actual consumers. UX may advance the remaining reader, clock, presentation, lifecycle and replacement paths. Each Manager chooses complete, independently useful player outcomes and works directly with the domain Architect on the existing contracts.
- Use actual dependencies and exact controlled candidate references for isolated development and local integration where compatible. Do not require an unrelated whole leaf to merge before work that can safely proceed. Formal acceptance and Main integration require the actual applicable dependency evidence and the normal R7 checks. Record the scope delivered and the remaining coverage separately.
- Managers maintain continuous handoff and verify the next Agent has actually started. A local blocker stops only the affected work. After three failures of the same test or repair, the Manager works directly with the Architect on a concrete diagnosis and repair, retaining the failure history. Other safe work continues.
- This authorization covers planned engineering work and ordinary authorized PR/CI consequences. It does not authorize a new formal production migration, per-environment activation, new paid resources, destructive operations, manual deployment or hosted gameplay. Prepare and review the necessary local candidates where permitted, and escalate only an actual operation requiring separate Owner authority. The specific release decision for #170 remains with the Owner and Architect.

## 3. AI global DAG index — 53 existing leaves

Predecessor column is the exact F1.12 dependency row (D unless a different stage is named). All common acceptance/actual Main/producer and applicable authority constraints in linked contracts apply; B/P/R/X/Y are the immutable contract links in the pinned F1.12 section above. No new task, no live completion state.

| Existing ID | Required predecessor / stage | Contract |
|---|---|---|
| FND-BASE-01A | FND-PROOF-01 local independent ACCEPTED + GPP shared proof accepted | B |
| FND-BASE-01B | BASE-01A MAIN + authorized schema capability | B |
| FND-BASE-01C | BASE-01B MAIN + actual D01–06 accepted | B |
| FND-PORT-01A | BASE A/B/C MAIN | B |
| FND-PORT-01B | PORT-01A MAIN | B |
| FND-PORT-01C | PORT-01B MAIN | B |
| FND-PORT-02A | PORT-01 A/B/C MAIN | B |
| FND-PORT-02B | PORT-02A MAIN | B |
| FND-PORT-02C | PORT-02B MAIN | B |
| FND-PORT-02D1 | PORT-02C MAIN | P |
| FND-PORT-02D2A | BASE + 02C MAIN | X §0 |
| FND-PORT-02D2B | 02D2A/02D1/02C MAIN; named consumers for enabled successor | X §1 |
| FND-PORT-03A | 02D1 + BASE + PORT-01 MAIN | P |
| FND-PORT-03B1 | 03A MAIN | P |
| FND-PORT-03B2 | 03B1 MAIN | P |
| FND-PORT-03C1 | 03B1 MAIN | P |
| FND-PORT-03C2A | 02D2A/03C1/03D2/02C MAIN | X §2 |
| FND-PORT-03C2B | 03C2A/03A/03B1/03C1 + 03E1/04A2A relevant MAIN | X §3 |
| FND-PORT-03D1 | 02D1/03B1 MAIN | P |
| FND-PORT-03D2 | 03D1/03B1 MAIN | P |
| FND-PORT-03D3 | 03B1/02B MAIN | P |
| FND-PORT-03D4A | 03D3/02D2A/03B1 MAIN | X §4 |
| FND-PORT-03D4B | 03D4A/03D3/02D2A MAIN | X §5 |
| FND-PORT-03E1 | 02D2A/03C1/03D3 relevant MAIN | X §6 |
| FND-PORT-03E2 | 03E1/02D2A/03D4A relevant MAIN | X §7 |
| FND-PORT-03F1 | 02D2A/02D2B applicable/03E1/03B1/03D1 MAIN | X §8 |
| FND-PORT-03F2A | 02D2A/03E1 + applicable E2/D4/D1 MAIN | X §9 |
| FND-PORT-03F2B | 02D2A/03E1 + applicable 03D1/D4 MAIN | X §9 |
| FND-PORT-03F2C | 02D2A/03E1 + relevant 03B2 MAIN | X §9 |
| FND-PORT-04A1 | 03E1 core and 03D3 applicable MAIN | R |
| FND-PORT-04A2A | 04A1/02D2A/03A/03E1/03F2C relevant MAIN | X §10 |
| FND-PORT-04A2B | 04A2A/03C2B MAIN | X §10 |
| FND-PORT-04B1 | 02B and 04A1 applicable MAIN | R |
| FND-PORT-04B2 | 04B1/03F2C/03E1/03F2A relevant/02D2A MAIN | X §11 |
| FND-PORT-04C1 | 01C/04A1 MAIN | R |
| FND-PORT-04C2 | 04A1/05A1/A2 MAIN | R |
| FND-PORT-05A1 | BASE/01C/02A genuine Bot action MAIN + accepted applicable Foundation §18 fence | R |
| FND-PORT-05A2 | 05A1/03C1/04A1 relevant MAIN | R |
| FND-PORT-05B | BASE/01C/05A1/04C1 MAIN + accepted applicable Foundation §18 fence | R |
| FND-PORT-05C1 | Accepted PORT01–05A/B + complex leaves + CONT-B2 relevant writer capability MAIN | Y §6 |
| FND-PORT-05C2 | BASE guard proof + accepted applicable Foundation §18 fence + 05B/01C/02A/04C2/05A2/B2 relevant MAIN + exact actual consumer compatibility before release | Y §7 |
| FND-PORT-05C3 | I: 05C1/C2, exact CONT-A/B1/B2/C1/C2/C3, READ-B and actual UX shared-interface packet (WP4-F + exact WP5 + shared acceptance), NOT WP6 final/B2 | Y §8 |
| FND-READ-01A | BASE schema/core MAIN + §15/D22.81 | R |
| FND-READ-01B | D: BASE/READ-A + frozen UX D22.91 seam; C: inert dispatch; I: actual UX adapter + exact CONT-A/B1/B2/affected C1/C2/C3 MAIN; A: exact closure/rollout/Owner | R |
| FND-CONT-01A | READ-A + exact accepted path producers MAIN (02B for normal automatic Draw) | R + Y §2.1 |
| FND-CONT-01B1 | BASE-01C + CONT-A selected classifier MAIN | Y §1 |
| FND-CONT-01B2 | B1/CONT-A/05A1/A2 + named relevant writer MAIN | Y §2/2.1 |
| FND-CONT-01C1 | B2/READ-A and exact named checkpoint producer/consumer MAIN | Y §3 |
| FND-CONT-01C2 | B2/READ-A/03A/B1/B2/C2B/D1/04A2A/B relevant MAIN | Y §4 |
| FND-CONT-01C3 | B2/CONT-A/02A/02B/04A2 and affected C1/C2 MAIN | Y §2.1/5 |
| FND-ROLLOUT-01A | BASE accepted + actual proof/GPP + separate applicable migration/CD authority | R |
| FND-ROLLOUT-01B1 | BASE/ROLLOUT-A relevant accepted evidence; full coverage/READ/CONT before admission | Y §9 |
| FND-ROLLOUT-01B2 | Preactivation: B1/ROLLOUT-A + 05C3 + WP6-A/B actual local I (not final release) + READ-B/CONT/GPP proof/actual 05C2; A: separate Owner per-env cap/fleet/rollback/activation | Y §10 |

## 4. UX global DAG index — 19 existing leaves

Exact D22.91 stage dependencies below. The original D22.85 detailed producer map remains the exact I/A closure where applicable. Stage-specific original acceptance assertions, files, STOP and tests are linked above, not redefined here. WP5-C1 is retained compatibility, no dispatch. No full program gate is an early D prerequisite.

| Existing leaf | D entry | C evidence | I evidence | A restriction |
|---|---|---|---|---|
| WP2-A | Accepted BASE-01A/B/C + READ-01A + WP1; now present, subject to amended grant | A01–06 actual local D1 4/5 batches, PORT-01A/B/C current grant/roster and qualified guarded A04/A05 fixture per D22.90/91; no READ-B/CONT/05C3 | Actual selected P/grant/H/N/overlay producers per original map; read seed not W17 proof | Unused adapter, no live route |
| WP2-B | WP2-A stable interface and actual adapter for consumption; §16.3 seam, no completed CONT required | Actual metadata/full bounded retry, UUID/grant, missing/deny/503, no duplicate reader/query; unchanged legacy/POST/compact/diagnostic behavior | READ-01A/B plus exact CONT-01A/B1/B2 and affected C1/C2/C3 with named producers, real pure GET and no-client replacement; same uncached reader, no live WP2 prerequisite | Only exact proven pure path, never protected fallback to legacy mutator |
| WP3-A | WP2-B actual composition contract and existing projector | Fresh split/assemble full visible parity, actual projector, overlay and conservative timed-private candidate bypass; no cache | Actual selected P/A/PD producers; PORT-05A1/A2 + CONT-01B2 Work, 01C/05B presence, 04C1/C2 and 02D2A/paid successors only as reached | Fresh-only parity per path; no cache activation |
| WP3-B | WP3-A actual core contract + WP2 metadata + existing U2 | Real U2 single cache, current-grant/key isolation, reservation/eviction/late completion, bypass and actual read counts; inert | Actual selected P/A/grant/overlay coverage including relevant 05C1, WP3-A producers, no uncovered writer claimed safe | Active cache only with exact P coverage and current grant; no stale/private hit |
| WP4-A | WP3 assembled DTO contract + U1 parser; actual relevant local modules | Canonical visible digest, 200/304 bodyless, instance/clock, private no-store and auth before validator; no POST change | READ-01A/B and selected P/A/PD/overlay, actual server+client, 05C2 W20/diagnostic compatibility as applicable | No P-only/hidden tag; negotiated path requires all actual relevant clock/instance consumers |
| WP4-B | U1 + existing Gateway/Store and fixed HTTP contract; no full server producer prerequisite | Real Gateway with controlled responses: 304 no JSON/publish/replay, one unconditional recovery, POST barrier, clock | Actual WP4-A HTTP, READ-B current UUID/grant and accepted body/scope | No negotiation by default |
| WP4-C | WP4-B actual lifecycle + opaque instance contract | Real Gateway/Store/presentation retire, abort old read/ignore old POST, A→B→A state/seen/private scope | Actual 01A/B/C grant/reuse, READ-A/B UUID and applicable 04C1/C2 lifecycle, actual header | Never carry private state or suppress public event across instance |
| WP4-D | Actual B/C scope/clock + existing proof ABI | Real private proof/arrival consumers, inclusive timing, invalid/bounded clock, no Hand loss or extended receipt | Actual selected 02B/02D2A/B, 03C2A/B, 03D1/D2/D3/D4A/D4B, 03E1/E2, 03F1/F2A/F2B/F2C, 04A2A/B as reached | Valid same-scope clock only; retain legacy revealUntil and no private checkpoint wire |
| WP4-E | Actual B clock and existing timer/draft contracts; D only where relevant | Real controllers/drafts with monotonic clock, stale callback and lawful arming/expiry/Draw tests; no new defaults | Selected 02B,03A/B1/B2/C1/C2A/C2B/D1,04A2A/B; CONT-C2/C3 for claimed replacement/retention | Clock adaptation only, no retirement |
| WP4-F | A–E actual relevant local components available; prepare cases earlier | Actual local Worker/D1/browser mounted 200→304, privacy/instance/POST/clock parity, not controlled mock | Actual READ-A/B + exact selected PORT and CONT-A/B1/B2/C1/C2/C3 supported paths; contribute shared packet, no full 05C3/B2 prerequisite | Full applicable closure/rollout/Owner for enabled configuration |
| WP5-A | Existing GET seam and exact five checkpoint ownership contract; compatibility-only preparation | Legacy recovery/POST unchanged, default retain; no duplicate removal | WP2-B/READ-B + CONT-A/B1/B2/C1 actual no-client/restart/effect/next owner: defeat 04A1; recovery 03F2C/04A2A/B; judgement 03D3/D4A/D4B and 02D2A/complex successor; turn 04B1/B2; discard 04B1. Verify only if READ-B already removed protected invocation | Remove only exact proven invocation, never legacy or unsupported fallback |
| WP5-B1 | Existing shared-window watcher/clock compatibility | Default retain, cancel/stale/retry, current lawful actions | CONT-A/B1/B2/C2 + 03A/B1/C1/C2B (C2A transitive), 03E1,04A2A/B, reached 03E2/F1/F2A/B/C and 04A1/B1/B2 successor, WP4-E as applicable; actual early/deadline once | Exact supported shared variants only |
| WP5-B2 | Existing Harvest final-hold contract | Retain chooser/completeAt watcher unless proven | CONT-A/B1/B2/C2 + 02D1/03D1, reached 03B1/C1,04B1/B2,04A1/A2A/B, WP4-E as applicable; real final-hold once | Final hold only, never auto-pick |
| WP5-B3 | Existing Negation watcher contract | Retain sequential/noncovered and draft | CONT-A/B1/B2/C2 + 03A/B1/B2, reached 03C1/C2B,D3/D4A/D4B,E1/E2,F2C,04A1/A2A/A2B/B1/B2, WP4-E as applicable; actual successor once | Exact proven window/chain only |
| WP5-C1 | RETAINED_COMPATIBILITY; no dispatch | Existing positive arming regression in WP6 | CONT-C3 + actual 04A2A/B and relevant 03C1/C2B/current actor arming writer; 05C3 evidence | **Never delete under current design** |
| WP5-C2 | Exact positive sequential dying deadline contract | Retain lawful arming/ordinary trigger/mandatory choice and default expiry | CONT-A/B1/B2/C2 + 04A2A, reached 03E1/E2/F2C,04A1/B1/B2,03C1,D3/D4A/D4B; CONT-C3 retained arming, WP4-E; real no-client exact subtype once, shared B1 separate | Suppress skip_rescue only if exact safe subtype identifiable; otherwise retain |
| WP5-C3 | Existing Draw controller and private Y §2.1 contract; compatibility tests/preparation only | Lawful automatic/manual Draw unchanged; no invented selector | 02B + CONT-A/B1/B2/C3 actual physical commit, no-client/race/restart; 02A/04B1 and reached 03D3/D4A/D4B/F1/F2A/B/C/04B2; 05A1/A2 and CONT-B2 real Work, WP4-E; exact safe UX selective evidence | No suppression from v1/P/phase/canDraw, retain if discriminator absent |
| WP6-A | Frozen existing integration cases/fixture plan | Available actual local subsets, exact exclusions; no aggregate completion | Integrated WP2–4, applicable WP5, selected READ/CONT + 05C1/C2 and shared interface packet → 05C3, actual local intended-config evidence; ROLLOUT-A/B1 inactive compatibility | B2 preactivation and Owner cap/activation separate from local I |
| WP6-B | WP6-A evidence format + WP4-F mounted contract | Actual browser subset/device preparation, no inferred device PASS | WP6-A + WP4-F + exact WP5 retained/replaced, selected READ/CONT, 05C3, ROLLOUT-A/B1; REPLACED_PROVEN/RETAINED_LEGAL/NOT_PROVEN_NOT_ENABLED | B2/fleet/Owner activation and separate Owner product/device receipt; no aggregate PASS with missing cases |

## 5. Cross-domain edges and scheduling priorities

- BASE/READ-A + WP1 → WP2-A D; actual PORT01/current grant + A04 real playing + A05 equivalent fixture → WP2-A C. A04/A05 do not block independent D. A05 local proof can run independent of the 02C gameplay chain. Actual adapter + stable seam → WP2-B D/C; frozen precise shared seam + BASE/READ-A → READ-B D/C. WP2-B and READ-B I require each other's actual selected components and real CONT as specified, not a circular prerequisite for D/C. AI owns sole outer GET dispatch; UX owns sole reader/projector and shared pure selector. For absent-selector authorized multi-seat Test, deferred-auto full coherent selection only, no cache/tag/304, original UUID pinned, one retry max; no fallback on deny/invalid.
- WP3 fresh/core/cache and WP4 server/client gates as above; WP4-B is independent from unfinished WP2; WP4-E only actual clock/draft dependencies. WP4-F local mounted parity + exact WP5 retained/replaced + READ/CONT + shared UX packet + 05C1/C2 → 05C3 → WP6 actual local I + inactive ROLLOUT-A/B1 → B2 preactivation → separate Owner per-env activation. Never require WP6 final/activation before 05C3 or B2. No premature removal of protected/legacy timer/recovery paths.
- Global priority: (1) eligible work unlocking another domain's earliest real capability (WP2-A D and A05 guard/fixture, actual A04 design closure, seam alignment), (2) critical accepted-Main producer path and current review/repair, (3) eligible independent client/normal-draw work, (4) remaining authorized tasks. Priorities are advisory within actual safety, dependency, cost and capacity; do not pause active work merely to rebalance or wait for unrelated future phase. Do not guess durations or rank from downstream count alone.
- Two routes per Manager are an opportunity, not four mandatory active writers. Each Manager first makes its existing lane productive. Existing two-writer isolation/host preflight and explicit pilot scope remain controlling; UX pilot demonstrated one writer + read-only analyst, not proven independent parallel writers. No automatic extra Agent, budget or changed Skill. If two writers not safely possible, use one per domain in parallel; read-only help only under actual permitted scope. Shared route.ts/registry.ts/contracts.ts/writer.ts/permit-store.ts, reader tests, runner and generated paths require exact ownership. Same normalized file is exclusive in existing pilot, even different lines; no arbitrary split of atomic leaf. Serial shared integration or sequence affected tasks; core-only overlap only if already bounded contract allows and scope/evidence remain complete. Shared Staging exact-SHA lock stays serial, local D1/DO/Queue/ports/build/Browser isolation remains; no unaccepted sibling or direct branch-to-branch merge.

## 6. Independent Manager execution protocol (no central dispatcher)

At session start, accepted delivery, actual Main merge, relevant handoff, or actual blocker resolution:
1. Read current Main master revision and own current execution state, relevant peer receipt and actual latest Main. Reconcile incumbent assignment/ACK/worktree and review before redispatch. Verify exact task contract and stage, material scope, local imports, prerequisites, capacity and safety. Calculate own Ready Queue; separate technically ready, authority-ready, resource conflict, awaiting review and blocked. No synthetic readiness or stale task reopening.
2. Each Manager independently dispatches only own existing leaf/authorized stage; exact scope and directly necessary support files, tests, allowed environment, limits, pinned spec/base and dependency receipts, standard durable task/ACK and existing skill rules. Agent never self-selects or self-accepts. Manager reviews continuously, fixes within existing grant, merges accepted scope normally and rechecks frontier. Ordinary work never waits for GPP or peer approval. Keep a short current record and immutable evidence pointers; no second task tracker.
3. For a cross-domain milestone, producer Manager updates own existing ledger first, then posts targeted INFO handoff in existing [Issue #9](https://github.com/dmoneyUK/three-kingdoms/issues/9) (use existing direct Manager message if available, with same durable link). Fields: stable event key (domain/task/stage/source SHA), sender/recipient, exact leaf/stage, accepted Main SHA or specifically allowed actual controlled component ref and limitations, contract/export/version, evidence links, applicable missing gates, affected consumer IDs. No private state/credentials, no new ledger. Receiver ACKs same event once, independently verifies actual required stage/ref and remaining gates, records own dependency observation and selects eligible work. ACK = receipt, not acceptance or permission. Duplicate/late event no duplicate dispatch. Correction/revocation linked to same event; stop affected successor if evidence invalid, preserve unrelated work.
4. Pull recovery: even without message or active peer session, on next real execution boundary read relevant peer ledger and accepted Main/CI receipts; verify required evidence and proceed if sufficient. Do not wait for an ACK when evidence independently satisfies a dependency; send handoff ACK when observed. If receiver unavailable record durable notification only; no claim it is awake/started; no polling or background service. GPP only handles changed shared contracts/loops/authority ambiguity, never standard handoff acceptance.

## 7. Closeout

Phase ends when all applicable named scope is accepted or held on explicitly recorded missing gate, and Managers can identify next real cross-domain handoff. GPP reviews the global DAG only for genuine changed dependencies/authority and updates this file then; historical versions via Git, no live completed/active checkboxes here. Managers publish their own latest state and immutable evidence. No routine new status PR per task beyond existing workflow; no task or acceptance duplicated.
