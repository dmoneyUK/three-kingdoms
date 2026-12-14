# WTK AI Player — Roadmap

Revision R54 · 2026-12-14 · Manager-owned · FND-PORT-02C in progress

**Authority:** Owner grants scope and limits; Architect Design owns technical contracts; the Manager owns sequencing, independent acceptance and Main integration; the Coding Agent owns its Handover. Existing 53 AI and 19 UX leaf IDs remain unchanged.

## Current baseline

- Main is [`efd029d2f7c70a95b72d547c242a40ac211d4fe7`](https://github.com/dmoneyUK/three-kingdoms/commit/efd029d2f7c70a95b72d547c242a40ac211d4fe7), including accepted UX3 PR #34, AI PR #36 and AI PR #37.
- Before R54, the AI feature tip was `14a5b20ebcefb8310cede38f52b843d9420bcbfb`. PORT-02C startup sync `14df565037323857af985f1ae69c2bac601df7c3` has parents at that tip and Main; Main is an ancestor and the sync adds no file changes.
- Current cross-domain authority: [GPP ADR-007 §16](https://github.com/dmoneyUK/three-kingdoms/blob/efd029d2f7c70a95b72d547c242a40ac211d4fe7/docs/GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14), [Writer/Projection Matrix §13](https://github.com/dmoneyUK/three-kingdoms/blob/efd029d2f7c70a95b72d547c242a40ac211d4/docs/GPP_WRITER_PROJECTION_MATRIX.md#13-cross-domain-evidence-stage-reconciliation-2026-12-14), [AI Design](https://github.com/dmoneyUK/three-kingdoms/blob/a9dbea51c3a9bbebc21173bf5aca41f12055836d/docs/AI_PLAYER_DESIGN.md), and the [PORT/READ/CONT rollout contract](https://github.com/dmoneyUK/three-kingdoms/blob/a9dbea51c3a9bbebc21173bf5aca41f12055836d/docs/AI_PLAYER_FND_ROLLING_PORTS_04_05_READ_CONT_ROLLOUT.md).

## Evidence gates

- **Development:** agreed interface, bounded source scope and applicable authority.
- **Component acceptance:** actual component behavior and required tests, including real Worker/D1 proof where needed.
- **Integration:** selected producer/consumer path, authorization, coherent state and relevant continuation proof.
- **Activation:** compatible fleet, rollout/rollback proof and separate environment authority.

These gates describe evidence within existing tasks; integration and activation are not default development prerequisites. Preserve actual component dependencies.

## Delivery state

| Work | State | Next fact |
| --- | --- | --- |
| FND-PROOF-01 | **CLOSED** | GPP Shared Proof accepted; do not repeat its matrix or same-DO restart proof. |
| BASE-01A/B/C, READ-01A, PORT-01A/B/C | **ACCEPTED / ON MAIN** | Closed foundation and W03 predecessor work. |
| FND-PORT-02A / W03 | **ACCEPTED / ON MAIN** | PR #36 merged in Main `e418731d`. |
| FND-PORT-02B / W04 | **ACCEPTED / ON MAIN** | PR #37 merged in Main `efd029d2`. |
| FND-PORT-02C / W05 | **RELEASED; ACK VERIFIED** | [APC-000156](https://github.com/dmoneyUK/three-kingdoms/blob/1c7011d7/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000156); implement bounded W05 and stop at PENDING_REVIEW. |
| UX3 WP2-A | **NOT HANDED OFF** | UX3 Manager owns execution; hand off when actual shared A01–A06 conditions are met. |

Completed-task CI, Staging and review detail stays in the immutable APC ledger and accepted PRs, not duplicated here.

## Execution order and dependencies

1. **Current — PORT-02C / W05:** ordinary equip, Peach/heal and single-target Attack only. The phase-only claim is not a durable stage: compute the immutable next state and commit claim plus effect atomically, or use the specified final CAS when no intermediate dependency exists. Preserve actor/action/target/physical-card fences, rollback and next-response behavior. Optional triggers, Cavalry, group and stratagem remain later leaves.
2. **After 02C acceptance and Main merge — 02D1 and 02D2A:** assess their exact prerequisites and file/test ownership. Parallelize only if implementation scopes are disjoint, each Agent has an isolated worktree/ref and matching direct/durable ACK, and the shared Staging lock can be respected; otherwise sequence them. Do not infer authority for unlisted CONT work.
3. **A04 / playing proof:** use genuine W07 producers, current grant/UUID, response and Negation rows, both parsers and durable playing coverage. No synthetic ACK, raw-row seed, fake closure or weakened guard. The Architect still owns disposition of the exact reachable PORT/CONT proof chain; this does not block independent released work.
4. **A05 / local read fixture:** keep protected lobby/grant creation separate from the fixed typed local D1 fixture read. Stop the runner-owned D1 before read; do not run DO/Queue/scheduler. This is not Work integration and grants no migration authority.
5. **Operational Guard:** validate the §18 candidate locally. Local proof is distinct from formal Migration; migration beyond explicit BASE-01A authority needs Owner authorization. Preserve migration 0016.
6. **READ-01B:** develop the D22.91 read seam at its actual Development/Component boundary without waiting for all CONT. Shared selector/type/test alignment and finite Owner task release remain prerequisites; Integration retains its named UX adapter and selected CONT prerequisites.
7. Keep the acyclic order **05C3 → WP6 → ROLLOUT-B2**. WP6 uses its specified accepted producer/read/CONT evidence. B2 is pre-activation; Owner activation remains separate.

## Parallelism and UX handoff

PORT-02C is the only currently released AI implementation unit. After it reaches Main, re-evaluate 02D1/02D2A for a second Coding Agent using actual dependency, module, test, migration, CI, resource and integration overlap. Do not open parallel writes in one worktree. Review each exact SHA independently and integrate sequentially; this adds no approval or CI gate.

Notify the UX3 Manager when WP2-A's actual shared A01–A06 handoff conditions are met, with the exact Main SHA, accepted scope and proof limits. Planned, staged or assertion-only paths are not accepted producer evidence.

## Holds and authority

- The Manager closes ordinary in-scope defects and necessary supporting-file changes within the active task. No routine Architect/GPP/Owner review is required.
- Route real shared-contract or architecture conflicts through the existing Issue #9 path; the Coding Agent does not choose architecture. Do not message the Architect directly.
- This roadmap grants no unlisted task, CI/workflow edit, resource expansion, manual remote migration/deploy, hosted gameplay, room operation, protected activation or Production operation. Normal authorized CI/CD consequences remain governed by the task and shared workflow.
