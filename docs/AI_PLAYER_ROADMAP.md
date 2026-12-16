# WTK AI Player — Roadmap

Revision R71 · Manager-owned · 2026-12-16

## Authority and current refs

This Roadmap records current execution order and evidence; it creates no task, allowance, acceptance or CI gate. Main Master R1 §§2/2.1 and GPP stage decisions control phase authority; AI Design and each task contract control technical scope. GPP instructions #7717064652 / #7717126604 and current coordination #7778872393 / #7779144906 are the active release guidance.

Snapshot before this Roadmap commit: Main `08ad4a525992b5dedecc4de9c01736116dc5d687`; AI feature `807f1852646ede8120e7f8e7033c7ee8aa48c8ec`; UX3 `83bf7b5c9ce93bace21869a32c57e11a4b5690b4`; Automation Channel `f6f8314582db9dca10b02ffcd66785d8835d307a`. The AI feature ref does not yet contain latest Main, but the active 03A task worktree does. Do not interrupt that task to sync; sync the canonical feature at its next safe integration boundary and coordinate the normal shared Staging lock.

I reread the current Manager Guide and Agent Workflow on the AI feature. They already direct dynamic dependency scheduling, one active unit per Agent, isolated worktrees/files/processes, direct plus durable ACK, APC cross-Agent coordination, sequential integration, and continuing independent work. No stale serial restriction or extra routine approval remains there, so this revision updates only the Roadmap.

Keep the four gates distinct:

- **Development:** released scope, complete contract, actual usable dependency seam.
- **Component Acceptance:** independent review of the component and its required evidence.
- **Integration:** actual selected producer/consumer, grant, receipt and continuation evidence.
- **Activation:** separately authorized fleet, rollback and environment checks.

Future Integration or Activation does not block eligible Development.

## Accepted Main baseline

- AI Player: **11/53** accepted leaves.
- UX3: **3/19** accepted leaves.
- Combined: **14/72**. These are task counts, not effort or whole-game completion.

Main includes the earlier accepted D02D1 delivery through PR #73. Local-only proofs, corrections and UX candidates do not increase these counts. CONT-01A's normal-Draw classifier from PR #70 is a bounded merged slice; the full CONT leaf remains open. Local Operational Guard §18 candidate evidence and A05 fixture evidence are accepted only for their stated proof scopes; neither authorizes formal Guard migration or closes WP2-A C.

## Active engineering frontier

### FND-PORT-03A — W07 protected submission

Agent 1 owns the same active task. Source `823f243555fb2933a6f4779d9b244cdebbad0c71` has a locally verified Negation correction: exact receipt/ACK progression, open window, unchanged responder hand and a legal next actor. Manager review then found a separate real RED: after ACK the future W07 deadline remains open while DO reports `alarmAt: null`.

APC-000279 extended only the same task's test support: runtime files remain `worker/canonical-permits.ts` and `worker/bot-progress-do.ts`; `tests/run-tests.mjs` may add a default-off, bot-runtime-only loopback restart control; `tests/api/concurrency.test.mjs` owns its regression. APC-000280 was verified and Manager ACK_VERIFIED is APC-000281. The agent may now implement and must prove real Wrangler process restart over the identical `--persist-to` path, retained D1/DO state, exact next obligation/alarm and natural deadline wake without a client nudge. The prior source remains NOT_ACCEPTED until the repair and all task gates pass.

A separate legal Shared Jijiang producer is still missing. Architect identified the current legacy-write stop and the exact 02D2B `influencing_attack` producer edge; no 02D2B implementation is released. No fake fixture, raw D1 seed, guard bypass, settlement or private-choice persistence. This blocks the shared-producer/A04 portion and full 03A acceptance only.

### FND-PORT-02D1 correction — local review passed, promotion pending

Exact correction source `5e6fda6e3378860df4e650f936aa309f5a99a24a` passed Manager's local Standards/Spec review and focused evidence. It is not in latest Main; the current Main contains the earlier PR #73 delivery. The correction modifies `route.ts`, canonical registry/Worker permit paths and concurrency tests. Manager owns its accepted-scope promotion. The Worker permit and concurrency-test paths are currently reserved by Agent 1's 03A correction; keep promotion sequential until that use reaches a safe boundary. AI retains the `route.ts` reservation for this promotion. Agent 2 has completed this local correction handoff and has no active implementation assignment.

### FND-PORT-02D2A — parked at bounded scope and lawful fixture

Preserve candidate refs `3b73b99c` and `6493adea`. Architect X §0.1 selects the real Second Wind path, but the current W06 binder is Human/Test-only and rejects `internalBot`; existing public Test Mode does not deterministically create the required Lu Xun Bot. Architect requested a finite GPP material/stage disposition and confirmation of an allowed lawful fixture. Do not restart implementation or use raw-seeded state until those exact boundaries are resolved. Agent 2 remains available for the next dependency-ready, disjoint authorized unit.

### READ-01B / UX WP2-B

Architect alignment is complete: AI READ-01B `e18f026a95c0fdc47730842a6ecf36756777b113` matches UX D22.94 `9e06ab7fbb504ffdbba6ec634e154c76c1a90a4f`; UX Architect confirmed mutual alignment in Issue #9 comment #7779590257. The old architecture hold is removed. UX WP2-B-D candidate `c75abee08c68bd197c3d00ff4f8184999b9e9474` is locally accepted, not Main-integrated. AI route coding still needs the actual reader module on a controlled compatible ref and the Manager-owned `route.ts` reservation cleared. Do not merge the UX3 development branch directly into AI. Do not wait for A04 or all CONT once those actual code/path dependencies are available.

## Parallel dispatch and next order

- Agent 1 continues APC-279 / FND-PORT-03A. Manager independently reviews its exact delivery; the Shared Jijiang producer remains separately held.
- Agent 2 is not idle because of oversight: its D02D1 local unit is complete, D02D2A lacks finite authority and a lawful fixture, and READ-01B's route/source seam is reserved. Do not manufacture an overlapping task. After the current 03A shared-file work reaches a safe boundary, promote the reviewed D02D1 correction; then release READ-01B when the UX reader source is available on an allowed ref. Resume D02D2A only after the specific GPP scope/fixture disposition.
- WP3-A may proceed on UX-owned disjoint projection files under its contract; the UX Manager has been told that AI's 03A does not edit `route.ts`, while the D02D1 promotion does.
- Keep APC and Handover writes serialized. Use separate task worktrees, exact Main ancestry, non-overlapping file/test ownership and isolated local Worker/D1/DO/Queue/process/ports. Never run simultaneous Shared Staging operations. Manager reviews independently and integrates accepted work sequentially.
- Continue authorized independent work while A04, D02D2A or another specific lane is blocked. Do not reopen completed Guard/A05 proof, create task IDs, add approvals, modify shared CI/CD, or release new material scope by this Roadmap.

## External decisions still required

1. GPP's finite stage/material disposition for the additional Second Wind W05 successor/W06 path identified in X §0.1, including which lawful Test ABI fixture is allowed.
2. GPP/Architect authority for the missing 02D2B Shared Jijiang `influencing_attack` producer and its exact next-owner coverage; no implementation is authorized from the current evidence alone.
3. UX Manager's delivery of the D22.94 reader source on an allowed compatible ref and confirmation when the D02D1 route reservation clears.

These decisions hold only their named work. Routine code fixes, tests, reviews and accepted-scope PRs continue under existing authority.

## Revision R72 · APC-000282 independent review · 2026-12-16

- Agent 1 delivered APC-000282 source `753d04e6f3a7d3a023aeef31fcc9b1171d6848df`. Manager independently reran the real local Worker/D1/DO/Queue same-store restart/deadline case (1/1), protected Negation regression (1/1), and build; all passed. Review found that several raw receipt/hand/pending JSON equality assertions could print private values in Node assertion failures. APC-000284 authorizes a same-task, test-only correction in `tests/api/concurrency.test.mjs`; Agent 1 ACKed and is awaiting re-review. This source remains NOT_ACCEPTED_FOR_MAIN until that correction is reviewed.
- Full FND-PORT-03A remains BLOCKED / NOT_ACCEPTED: the lawful Shared/Jijiang producer still cannot reach W07. Architect found no accepted Main producer and identified the missing 02D2B `influencing_attack` edge (#7779660842); finite GPP stage/material disposition and its actual next-owner coverage remain pending. No partial 03A promotion, fabricated fixture, raw seed, or Guard bypass.
- Agent 2 has no currently dispatchable AI leaf: D02D2A still lacks a finite scope and lawful deterministic fixture; READ-01B's mutual design alignment is complete, but its controlled reader source and the route reservation are not ready. D02D1's reviewed local correction remains queued for sequential promotion after Agent 1 releases the overlapping permit/test paths. UX3 may continue its disjoint projection work.
- This status update adds no task, authority, approval or gate. Continue independently authorized work; integrate only after exact-scope acceptance and normal Main PR checks.
