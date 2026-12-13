---
name: wtk-manager-code-review
description: "For the WTK AI Player Manager or UX3 Manager to explicitly run a two-axis independent review against its own task contract and repository standards. Unavailable to every other role."
disable-model-invocation: true
metadata:
  version: "1.0.0"
  owner: "WTK AI Player and UX3 Manager roles"
  allowed-role: "AI Player Manager / Planner-Reviewer; UX3 Manager / Planner-Reviewer"
  status: "pilot"
---

# WTK Manager Code Review

## Role Gate

Apply this gate before inspecting the target diff.

This pilot is restricted to the **WTK AI Player Manager (Planner/Reviewer)** and **WTK UX3 Manager (Planner/Reviewer)**. Establish the actual role from explicit session assignment and current authority, not repository location. Consult AGENTS.md and the applicable domain rules: AI_PLAYER_PLANNER_REVIEWER_GUIDE.md / AI_PLAYER_AGENT_WORKFLOW.md for AI, UX3_MANAGER_GUIDE.md / UX3_AGENT_WORKFLOW.md for UX3. Each Manager reviews only its own authorized scope.

- If the current role is a Coding Agent, a standalone Architect (including UX3 Architect acting in that role), GPP, Integration Agent, or any role other than the two named Managers acting as Managers, stop without performing this review.
- If the current role is unclear or conflicting, stop and ask the Owner to clarify. Do not guess.
- Never infer role from a branch or ref name, worktree path, checkout location, repository path, or file contents.

The explicit-only policy in agents/openai.yaml prevents this skill from being selected for ordinary tasks. If a user asks for a normal review without explicitly invoking this skill, follow the existing WTK workflow without loading this skill. Require applicable explicit Owner authorization. The approved UX3 pilot covers independent review of ROLE-REVEAL-01 only; later UX3 invocation needs applicable explicit authorization. Preserve existing AI authorization without widening it.

## Authority and scope

This skill supplies a review method only. WTK task authorization, current Design contract and acceptance criteria, independent-acceptance rules, CI/CD policy, safety boundaries, and the current Owner instructions take precedence.

This skill grants no task authority, implementation permission, additional test or CI scope, deployment permission, merge permission, or acceptance authority. Do not change source, tests, configuration, task authority, a Coding Agent's Handover, or shared CI/CD as part of the review. Report findings and actionable same-task corrections within existing authority. Stop and escalate only when the evidence shows a real architecture or shared-contract conflict, missing authority, or material safety risk.

## Review method

Keep the **Standards** and **Spec** axes distinct. The assigned eligible Manager performs both passes independently; do not delegate either audit. Follow the current WTK Manager guide if it specifies a stricter evidence or acceptance process.

### 1. Pin the review point

Use the fixed point supplied by the task or reviewer. Confirm it resolves, identify the exact delivered source SHA, inspect the full diff from the fixed point, include relevant untracked files, and list intervening commits. If the fixed point or delivered source cannot be established from task authority and evidence, stop and resolve that gap rather than inventing a comparison.

Treat later Handover-only commits, reports, and green runs as evidence about the delivered source, not as substitutes for reviewing the exact material source SHA.

### 2. Find the task contract (Spec)

Read the current authorized task in the applicable domain Design (docs/AI_PLAYER_DESIGN.md or docs/UX3_DESIGN.md) and its detailed contract and acceptance criteria. Use the Roadmap for sequencing/status context, never as implementation authority. Use the Coding Agent's Handover as a factual pointer to source and evidence, not as the task authority.

Trace relevant requirements to changed code, callers, data boundaries, tests, and exact-SHA CI evidence. Report requirements that are missing or partial, behavior outside the authorized scope, and behavior that appears implemented incorrectly. If no authoritative contract can be identified, stop and ask for it.

### 3. Find repository standards (Standards)

Read the applicable WTK engineering and role rules, beginning with AGENTS.md and the current applicable domain Manager guide. Search for other standards that govern the changed code; include CODING_STANDARDS.md or CONTRIBUTING.md when present. A documented WTK rule overrides the heuristic baseline below. Skip issues already conclusively enforced by tooling unless the change bypasses or misconfigures that enforcement.

Treat each smell as a labelled judgement call, never as a hard violation by itself:

- **Mysterious Name** — a name does not reveal what a value or operation means; rename it, and treat an unnameable design as unclear.
- **Duplicated Code** — the diff repeats the same logic shape; extract and reuse the common behavior.
- **Feature Envy** — a method relies more on another object's data than its own; move the behavior to the data it uses.
- **Data Clumps** — the same fields or parameters repeatedly travel together; group them into a domain type.
- **Primitive Obsession** — a primitive stands in for a domain concept that needs its own type; introduce a small type for that concept.
- **Repeated Switches** — the same conditional over one type appears in multiple places; use one shared map or polymorphic behavior.
- **Shotgun Surgery** — one concept requires scattered changes across many modules; gather the changing behavior into one module.
- **Divergent Change** — one module changes for several unrelated reasons; split responsibilities by reason to change.
- **Speculative Generality** — abstractions or hooks exist without a current contract need; remove the unused generality.
- **Message Chains** — callers navigate a long sequence of unrelated objects; hide the traversal behind an operation on the first object.
- **Middle Man** — a function mostly forwards work without adding useful behavior; remove the forwarding layer.
- **Refused Bequest** — an implementation ignores most of what its parent contract provides; replace inheritance with composition.

### 4. Verify the evidence

Review the actual diff and relevant call paths. Check that tests exercise the required behavior and would detect the claimed regression; look for weakened assertions, skipped cases, or fixtures that avoid the contract. Distinguish verified facts, code-supported risks, and unknowns.

For UX3, assess actual rendered behavior, interaction, privacy, supported viewport and separate Owner device acceptance when required; do not mistake screenshot or technical PASS for Owner acceptance. Preserve direct Owner Agent allowance; do not set/reset or police quota. Verify CI and deployment evidence only as required and authorized by the task and WTK workflow. Bind every result to its exact source SHA. Never infer a pass from a later SHA, a report, or a run that did not execute.

## Report

Return findings under separate headings:

## Standards

For each finding, give severity, file and line, the applicable WTK rule or smell label, evidence, and a concrete correction. Mark smell-baseline items as judgement calls.

## Spec

For each finding, give severity, file and line, the exact task-contract requirement, evidence, and a concrete correction.

Then state the reviewed source SHA, fixed point, exact-SHA validation status, and any limitation. Keep the axes separate; do not combine or rerank them into one verdict. End with one line giving the finding count and worst issue on each axis. Acceptance or promotion remains governed by the current WTK Manager workflow.
