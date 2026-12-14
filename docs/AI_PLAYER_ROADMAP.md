# WTK AI Player — Roadmap

Revision R52 · 2026-12-14 · Manager-owned · PORT-02B accepted for Main

**Authority:** Owner grants material scope and limits; Architect Design owns task contracts; the Manager owns sequence, independent acceptance and Main integration; the Coding Agent owns its Handover; APC is the durable message ledger. The existing 53 AI and 19 UX leaf IDs remain unchanged.

## Current baseline

- Main: [`e418731daade0af13c6d0e43010fdcb451b080f5`](https://github.com/dmoneyUK/three-kingdoms/commit/e418731daade0af13c6d0e43010fdcb451b080f5). It includes UX3 PR #34 (`47e985d`) and accepted FND-PORT-02A PR #36.
- AI feature branch tip at acceptance review: `9452bba0100456016701b1cd9fd3dfc56a758190`; accepted W04 source: `41858901f16cb55a0909d4c3f8fb59af51bd27dc`. The PORT-02B worktree safely merged current Main at `9991b8ee8fdd84b5edd547d4670fc48d9b50edfc` before implementation.
- UX3 latest reviewed design: [D22.91](https://github.com/dmoneyUK/three-kingdoms/blob/d17f1f39c386b6f17c49bad83d7dd5e584288a32/docs/UX3_DESIGN.md#d2291--gpp-16-binding-detailed-ux-amendment-2026-12-14).
- Current authorities: [GPP ADR-007 §16](https://github.com/dmoneyUK/three-kingdoms/blob/e418731daade0af13c6d0e43010fdcb451b080f5/docs/GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14), [Writer/Projection Matrix §13](https://github.com/dmoneyUK/three-kingdoms/blob/e418731daade0af13c6d0e43010fdcb451b080f5/docs/GPP_WRITER_PROJECTION_MATRIX.md#13-cross-domain-evidence-stage-reconciliation-2026-12-14), [AI Design](https://github.com/dmoneyUK/three-kingdoms/blob/977fab52be95ddb72154bce2fe7d4f5c662d2c8e/docs/AI_PLAYER_DESIGN.md), and the current [PORT/READ/CONT rollout contract](https://github.com/dmoneyUK/three-kingdoms/blob/977fab52be95ddb72154bce2fe7d4f5c662d2c8e/docs/AI_PLAYER_FND_ROLLING_PORTS_04_05_READ_CONT_ROLLOUT.md).

## Evidence stages

- **Development (D):** agreed interface, bounded source scope and applicable authority.
- **Component Acceptance (C):** actual component and required tests; real Worker/D1 proof where semantics require it.
- **Integration (I):** actual selected producer/consumer path, authorization, coherent state and relevant continuation evidence.
- **Activation (A):** compatible fleet, rollout/rollback proof and separate environment authority.

These are evidence stages inside existing tasks, not extra approval gates. Integration and activation are not default development prerequisites. Preserve genuine component dependencies.

## Delivery state

| Work | State | Manager checkpoint |
| --- | --- | --- |
| FND-PROOF-01 | **CLOSED** | GPP Shared Proof accepted; do not repeat its matrix or same-DO restart proof. |
| BASE-01A/B/C; READ-01A; PORT-01A/B/C | **ACCEPTED / ON MAIN** | Existing accepted capabilities; PORT-01A/B/C are the W03 predecessor chain. |
| FND-PORT-02A / W03 | **ACCEPTED / ON MAIN** | Source [`54517a9c`](https://github.com/dmoneyUK/three-kingdoms/commit/54517a9cc2e293f2adc35197adc1b14f6f27e044); Manager accepted with 0 Standards and 0 Spec findings (APC-000139). Accepted-scope [PR #36](https://github.com/dmoneyUK/three-kingdoms/pull/36) merged at Main [`e418731d`](https://github.com/dmoneyUK/three-kingdoms/commit/e418731daade0af13c6d0e43010fdcb451b080f5). Exact-source Actions #49319399453 passed all five jobs; Shared Staging migration NOOP, version/readback/Health passed. PR-head API, Browser and Lint/Fast checks passed; deploy was skipped. No hosted gameplay or Production operation; no post-merge deployment monitoring. |
| FND-PORT-02B / W04 | **ACCEPTED_FOR_MAIN / PR #37 OPEN** | Exact source `4185890`; APC-000151 records Standards 0 and Spec 0 after the APC-000147 stale-epoch test correction. Accepted-scope [PR #37](https://github.com/dmoneyUK/three-kingdoms/pull/37) targets Main `e418731d`, with head `dd24443e`; it contains only the 12 accepted task source/test files. Required PR checks are pending. Exact-SHA Actions #49366216355 attempt 2 and Shared Staging verification passed; Handover `9452bba` is task-only. |
| UX3 WP2-A | **NOT STARTED** | UX3 Manager owns execution. Hand off when the actual shared A01–A06 conditions are met; do not wait for unrelated full CONT or activation work. |

## Execution sequence and dependencies

1. Merge accepted-scope PR #37 after Main PR checks pass. It contains the accepted 12 source/test files only. Do not include the feature-branch Handover, Manager Roadmap, Design or other domain documents. After 02B is on Main, release the already-authorized PORT-02C and sync its worktree to the resulting Main before implementation. No judgement or unsupported producer path is enabled under 02B.
2. PORT-02C becomes eligible only after 02B is accepted on Main. Continue other already-authorized conditional leaves only when their specific predecessors are on Main; the one-time Owner envelope is not authority for unlisted CONT work.
3. **A04 / playing proof:** use genuine W07 producers, current grant/UUID, response and Negation rows, both parsers and durable playing coverage. No synthetic ACK, raw row seed, fake closure or weakened guard. The Architect must resolve the exact reachable PORT/CONT proof chain; this does not block independent PORT-02B development.
4. **A05 / local read fixture:** keep the real protected lobby/grant creation separate from the fixed typed local D1 fixture read. Stop and reopen the runner-owned D1 without DO/Queue/scheduler execution. This is not Work integration and does not authorize migration.
5. **Operational Guard:** validate the §18 candidate locally. Keep local proof separate from formal Migration; any formal migration beyond the explicit BASE-01A allowance needs its own Owner authority. Preserve migration 0016.
6. **READ-01B:** the D22.91 read seam and AI outer GET dispatch can be developed at their actual D/C boundary without waiting for all CONT. The shared selector/type/test alignment and a finite Owner task release are still required; I/C retain their named UX adapter and selected CONT prerequisites.
7. Preserve the acyclic order **05C3 → WP6 → ROLLOUT-B2**. WP6 uses its specified accepted producer/read/CONT evidence; B2 remains a preactivation gate, and Owner activation remains separate.

## Parallel work and UX handoff

PORT-02B is currently the only released, dependency-ready AI implementation unit. No second Coding Agent lane is safe now: the remaining potentially useful tasks are either outside this Owner task release, depend on PORT-02B/other unfinished producers, or share route/continuation files. Reassess at the next safe boundary. Start a second Agent only for an already-authorized, dependency-ready unit with stable contracts, disjoint file/test ownership and no unresolved shared interface or Staging-lock conflict. Use an isolated worktree/ref, one APC task message, direct+durable ACK before edits, and Manager-owned sequential review/integration. No extra approval or CI gate is added.

Notify the UX3 Manager at the actual WP2-A handoff with the exact Main SHA, accepted scope and proof limits. Do not present a planned, staged or assertion-only path as accepted producer evidence.

## Holds and authority

- Ordinary in-scope defects and necessary supporting-file changes stay within the active task and Manager-led repair loop; no routine Architect/GPP/Owner review is required.
- Route only real shared-contract or architecture conflicts through the existing Issue #9 coordination path; do not ask the Coding Agent to choose an architecture or send direct messages to the Architect.
- No unlisted task, CI/workflow edit, resource expansion, manual remote migration/deploy, hosted gameplay, room operation, protected activation or Production operation is authorized here. Normal authorized CI/CD consequences remain governed by the task and shared workflow.
