---
name: wtk-agent-tdd
description: Test-first implementation for explicitly authorized WTK AI Player Coding Agent tasks. Never infer the agent role from a branch or worktree name.
---

# WTK AI Player test-first development

## Eligibility and authority

This is a first-round pilot for the WTK AI Player Coding Agent only. Before using it, verify from the current conversation or explicit task dispatch that this session is the AI Player Coding Agent and that the Owner or Manager explicitly authorized this skill for the current implementation task. The Owner's instruction to try it on the next suitable new implementation task is explicit authorization for exactly one such use. Do not infer role from the repository, branch, worktree, file path, or commit author. Do not use it for Manager/GPP review or planning. If the role or authorization is unclear, do not load or apply this skill.

The Owner's pilot instruction authorizes exactly one trial use on the next suitable new implementation task; it does not retroactively apply to completed work, pending review, or FND-READ-01A. Further uses need explicit task authorization. The skill adds no code, branch, CI, deployment, migration, test-scope, architecture, or commit authority. The task's Owner/Manager authorization, latest AI Design and test contract, AGENTS.md, AI Player Agent Workflow, and current Handover remain authoritative. Preserve their ordering, transaction boundaries, security/privacy rules, repair process, and required final validation. Never self-accept or start an unreleased successor.

## Before the first test

Read the current task contract and only the relevant portions of its current Design, Workflow, AGENTS.md, Handover, architecture records, and source/tests. Reuse a document already verified unchanged during this task instead of rereading it. Extract the required behavior, invariants, test cases, and required delivery checks into a compact traceability list. Prefer the public seam and scenarios already named by the contract; do not add a new seam or test matrix without authorization. Ask the Manager to resolve a material contract conflict or an unspecified architectural choice; ordinary implementation choices within an agreed seam do not require a new approval.

Select one behavior at a time. Do not write a batch of speculative tests up front. A behavior may include several coupled assertions when the contract defines them as one atomic operation. TDD sequencing never permits splitting a transaction, CAS, durable handoff, card transfer, or other business behavior that must succeed or roll back as a unit.

## One behavior at a time: RED → GREEN → REFACTOR

1. **RED:** Add the smallest useful regression at the authorized seam for the next specified behavior. Use an independent expected result from the Design, an established rule, or a known literal. Run that focused test and confirm it fails because the behavior is missing. A fixture, build, timeout, or infrastructure failure is not a valid RED result; correct the test setup or diagnose the environment before proceeding. Do not weaken existing assertions.
2. **GREEN:** Make the smallest production change that satisfies the complete behavior and its required atomic/security invariants. Run the same focused test and the relevant existing regressions. Do not implement imagined future behavior. Keep each required atomic business change intact; do not commit or expose a partial transaction merely to make the cycle smaller.
3. **REFACTOR:** Only after GREEN, make a justified behavior-preserving cleanup within the authorized files and scope. Re-run the focused tests. If no worthwhile safe refactor exists, leave the code as-is and record that; refactoring is not a reason to widen the change.
4. Repeat for the next contract behavior, preserving all earlier passing cases. Keep test failures, valid RED cycles, setup failures, and repair attempts distinct in the evidence.

## Test choices for WTK

Prefer observable behavior through the real public game/API interface and production Worker modules. For runtime or persistence behavior, prefer the repository's real local Worker/D1/DO/Queue harness when the task contract requires it. Avoid tests that only exercise a private helper or mock one WTK module while asserting it called another. Use boundary fakes only when a real external dependency is unavailable or the contract explicitly calls for it; derive their behavior from an actual protocol, type, fixture, or recorded response.

Some WTK contracts require storage-level proof of transaction rollback, CAS fencing, replay safety, privacy, physical-card conservation, or absence of durable work. In those cases, combine the real public action/result with the explicitly required D1/DO/Queue witness; a direct database assertion alone does not prove user-visible behavior. Use only the test fixture setup and observation access allowed by the contract. Never invent a legal game state, hand-drive a scheduler, bypass canonical execution, expose hidden information, or replace a required real-runtime case with a convenient mock.

For detailed examples and WTK-specific mock boundaries, read [WTK test design](references/wtk-testing.md). No other Skill is a dependency of this pilot.

## Validation and delivery

During implementation, run focused tests for the changed behavior and avoid unrelated or repeated passing suites. At the delivery boundary, still perform every applicable validation required by the current task and AI Player Workflow, including exact-SHA CI or deployment only when that task authorizes/requires it. This Skill never replaces a test contract, reduces a CI gate, or permits changing shared CI/CD. Report actual commands, case counts and outcomes; do not describe a test as passing if only the command started or failed before reaching assertions.

Keep the implementation diff limited to the authorized task. Preserve the current task's commit/push and Handover rules. Before handoff, map each acceptance item to the exact evidence that covers it and flag any gap; this is preparation for independent review, not agent acceptance.

## Pilot measurement

When this Skill is actually used on the next eligible new implementation task, record the observed pilot measures in that task's existing Agent-owned Handover, without adding unrelated history or changing another role's Handover:

- task ID and exact candidate/source SHA;
- number of valid RED cycles, GREEN runs, focused test invocations, and test cases executed (pass/fail/skip); distinguish cases from command runs and exclude setup failures from valid RED counts;
- observed focused-test elapsed times and total implementation/validation time when available;
- task-level token usage only if the runtime exposes a trustworthy figure; otherwise write `unavailable`, never estimate;
- number of Manager-requested repair rounds after the initial delivery, separately from RED/GREEN cycles;
- Manager's first independent disposition for the exact submitted SHA (`ACCEPTED_FOR_MAIN`, `CHANGES_REQUESTED`, or still pending), with its evidence reference.

Do not claim that one pilot proves a causal efficiency gain. Record measurements factually so Manager/GPP can compare suitable tasks later.
