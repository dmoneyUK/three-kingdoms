# WTK Project Execution Rules

## Common routing — GPP-05 / R7 (Owner 2026-12-10)

Read the latest Main [GPP Guide](docs/GAME_PRODUCT_PLANNER_GUIDE.md), [Integration Protocol R7](INTEGRATION_PLAN.md) and applicable task authority before acting. Main is the common code/test/config/CI/governance baseline; the three branches retain independent work. This common root file supersedes branch-specific startup overlays and old routing below. Explicit user instructions and newer approved design decisions control. A role-specific file on Main is a reference, not authorization to execute that role's tasks.

- Main/GPP/authorized integration actor: use GPP Guide, Status, Integration Plan and independently accepted PR scope/evidence. Standard developer-branch PR is preferred if all changes are accepted; otherwise use a short-lived accepted-scope PR. Preserve existing required Main PR validation and normal Production CD; no direct-push development features or manual Production commands.
- AI Manager/Coding Agent on `feature/smart-bot-player`: read latest own `docs/AI_PLAYER_ROADMAP.md`, `docs/AI_PLAYER_DESIGN.md`, `docs/AI_PLAYER_PLANNER_REVIEWER_GUIDE.md`, `docs/AI_PLAYER_AGENT_WORKFLOW.md`, `AI_PLAYER_HANDOVER.md`. Follow D92 and authorized autonomous finite batch. AI owns canonical writer, revisions, schema/migration and server continuation only within released task scopes. Do not self-accept or import UX task authority.
- UX3 Manager/Coding Agent on `ux3`: read latest own `docs/UX3_MANAGER_GUIDE.md`, `docs/UX3_DESIGN.md`, `docs/UX3_AGENT_WORKFLOW.md`, `docs/UX3_DEBUGGING_SKILL.md`, `UX3_HANDOVER.md`. Follow current Design scope/order, existing Owner device and allowance rules, and authorized finite batch. UX owns reader/projection/client presentation; do not implement AI/shared writer work outside released scope.
- Integration Agent: read `INTEGRATION_PLAN.md` and `INTEGRATION_HANDOVER.md`; execute only authorized shared infrastructure/CI tasks, never domain gameplay or other Agent Handover. Current INT-COMMON-01 permits common CI/config/test normalization, not changed Production semantics, resource/permission expansion or migration outside existing explicit authority.
- Before each new authorized unit, safely fetch/sync latest Main into own branch, preserving uncommitted work and newest domain-owned documents; resolve ordinary Git conflicts normally, escalate semantic conflicts. Preserve common CI/config/tests; no permanent branch overlays after common baseline acceptance. Do not merge the other development branch directly, reset/force-push or overwrite active work. Existing approved batches and repair allowances continue without routine intermediate approvals. Manager independently accepts actual source and arranges PR; no unaccepted successor or self-acceptance.
- Domain Design/Guide/Workflow/Roadmap/Handover filenames are independent and may be published to Main. Each role maintains its own file; Main snapshots do not grant execution rights or override newer domain work. No other role edits domain Handover. Docs-only publication follows existing paths-ignore; do not manufacture material changes.
- Preserve resource/data isolation, shared Staging lock, gameplay/privacy/safety, local Browser/Fast/API/Runtime. No automated hosted gameplay or room cleanup, unapproved migration, database reset, performance/capacity/full-match or live model work. No workflow edit or task launch implied by a document update. Historical UX2 rules below apply only to ux-v2, except common gameplay/privacy/engineering safety.

## Shared Architect Skill — Owner standing adoption (2026-12-13)

- AI Player Architect and UX3 Architect: at session startup discover the current shared [WTK Architect Design Review Skill](.agents/skills/wtk-architect-design-review/SKILL.md) on Main and its availability; this does **not** invoke it. For AI, also read the latest domain-owned `docs/AI_PLAYER_ARCHITECT_ENGINEERING_AUTONOMY.md` and Architect Session Handover on the AI branch; UX3 uses its current Architect design/governance.
- Invoke `wtk-architect-design-review` only on an explicit Owner request naming this Skill or its unambiguous pilot in the current task. Never auto-invoke on keywords, startup, ordinary design changes, Manager/Agent review or completed tasks. If no supported skill loader exists, explicitly requested use may read Main SKILL.md and apply its method manually; do not claim a tool invocation. Role and invocation restrictions remain binding even when loader metadata is unsupported.
- Main is the single common version. GPP coordinates changes with both Architects; no independent branch copies. Preserve upstream commit and full MIT notice, and use isolated reviewed PRs for changes. This adds no task ID, approval gate, scope/allowance, Manager/Agent responsibility change or authority for source/tests/migration/deploy.

## Document roles

Use each repository document for one job only:

- `docs/UX2-refine.md` — current UX2 product/UI design authority during the refinement phase. It defines the current reviewer-approved UX behavior, interaction presentation, responsive requirements, and measurable acceptance criteria. It is **not** a task queue.
- `docs/UX_V2_INTERACTION_STAGE_DESIGN.md` — prior UX2 baseline/reference. Preserve its established architecture and closed foundations, but when a refinement requirement conflicts with older presentation wording, `docs/UX2-refine.md` is the current authority for refinement work.
- `HANDOVER.md` — current execution handoff. It contains the latest relevant result and exactly one current or next bounded task. The Coding Agent maintains it.
- `docs/AUTONOMOUS_UI_LAYOUT_AGENT_WORKFLOW.md` — execution method for autonomous UI/Layout work: startup, task boundaries, CI cadence, planning gate, and stop conditions.
- `docs/AUTONOMOUS_UI_ROADMAP.md` — durable history only: completed milestones, important implementation evidence, and known deferred gaps. It is not task authority.
- `docs/UX_V2_RELEASE_GATE.md` — release-gate evidence only. It is not task or design authority.

Direct user instructions override repository process instructions.

A design-document change does **not** automatically replace the active HANDOVER task. If the active bounded task can continue without contradicting the new design, finish it. If it would contradict the new design, stop and request review. Before planning the next task, always review the latest `docs/UX2-refine.md` revision.

Current refinement sequencing: `docs/UX2-refine.md` §5 defers the UX2 Interaction Stage Hero/player visualization refactor and physical-seat causal-graph work **until all active refinement sections before §5 are complete, including §4A and §4B**. Do not interleave Section 6 graph work with unfinished pre-§5 refinement tasks. At the clean planning boundary after those refinements are closed, UX2 §6 is authorized and should begin from §6.25 Phase A unless a newer direct user instruction changes the order. Section 6 is part of completing UX2, not a new UX version. Until that boundary, if HANDOVER contains a Hero/player graph task, defer it and replan from the active pre-§5 refinement sections. Do not delete the deferred implementation as cleanup. UX2 must not be declared complete until the final AOE/multi-target presentation is revalidated and Reviewer-accepted.

## Working mode and branch

The normal mode is one reviewer-authorized task from `HANDOVER.md`.

Autonomous UI/Layout mode is active only when the user explicitly activates it or asks the Agent to follow `docs/AUTONOMOUS_UI_LAYOUT_AGENT_WORKFLOW.md`. In that mode the Agent may plan and execute successive bounded UI/Layout tasks using that workflow.

Autonomous UI/Layout work is performed on `ux-v2`. Do not modify or merge `main` as part of that run.

Before changing files:

1. inspect branch and working-tree state;
2. preserve all existing uncommitted work;
3. safely synchronize `ux-v2` with `origin/ux-v2` only when doing so cannot overwrite local changes;
4. read the complete current `HANDOVER.md`;
5. follow the active mode's workflow.

Never reset, clean, silently stash, force-push, or overwrite unrelated user/agent work.

## Gameplay and architecture boundaries

- `CurrentAction` owns viewer legal actions. React must not reconstruct legality.
- `PresentationSnapshot` / `PresentationClientView` own proven public interaction facts. Do not infer source, target, participant, responder, resolver, causality, or order from timeline order, turn ownership, `actionPlayerId`, names, DOM position, HP changes, or animation state.
- Missing or ambiguous semantic authority fails closed.
- Keep public presentation separate from private viewer data. Never expose private hand identities, providers, hidden roles, or viewer-private legality through the public Interaction Stage.
- Keep gameplay controls in the Local Player Dock; do not move legal-action authority into the public Stage.
- The viewer's Hero stays in the Local Player Dock and is not duplicated centrally.
- Physical opponent seat DOM stays fixed; central interaction uses projected presentation copies.
- Preserve server authority, stale/replay safety, semantic continuations, exact physical-card conservation, privacy boundaries, and existing protocol behavior unless a task explicitly authorizes a protocol change.
- Do not add card/hero-specific HTTP routes or client legality rules when an existing shared capability/continuation path applies.

## Rules and reference sources

WTK Standard is the active ruleset unless the reviewer explicitly changes it.

For card, deck, hero, or skill semantics, consult repository references first:

- `docs/OFFICIAL_CARD_REFERENCE.md`
- `docs/STANDARD_108_DECK_MANIFEST.md`
- `docs/STANDARD_HERO_REFERENCE.md`

Use official WTK/YOKA material only when repository references do not resolve the question. Do not ship official card artwork without permission.

## Validation and delivery

**Test reruns.** Do not repeat a passing or failing test merely to confirm an unchanged result. Before rerunning a failure, locate a plausible cause and take a concrete next step. Each rerun must follow a relevant code or test fix, a targeted diagnostic action that produces new evidence, or improved sanitized logging that can distinguish the remaining causes. Merely restating a hypothesis does not qualify. Before rerunning, record the previous failure, exact command/profile and source SHA, the new change or diagnostic question, and the expected observation. An unchanged rerun without new evidence is prohibited, including a broader suite used to check the same failure. Count setup failures separately from product failures. If either three corrections of the same problem have failed or the same test has failed three times, whichever comes first, stop editing and rerunning that item, preserve the original logs, commands, SHA, uncommitted diff, count and reached stage, and send the evidence to the Manager for Architect review. Existing stricter stop conditions take priority. A transient infrastructure retry requires verifiable transient evidence, the diagnostic action and its expected result, and must stay within its existing limit. Counts do not reset across renamed cases, seeds or handoffs. Do not weaken assertions to obtain a pass.

GitHub Actions is the full validation gate.

Local validation should be focused on the current change. Focused tests, targeted lint, browser geometry checks, and `git diff --check` are allowed when they directly prove the task. Do not routinely run the entire test/build/lint suite locally unless reproducing or diagnosing a relevant failure.

Never claim a test, CI run, deployment, device check, or production state was verified unless it was actually observed.

Commit and push only files belonging to the authorized task. Keep implementation, focused regressions, and required handoff updates together where practical.

For autonomous UI/Layout CI cadence, follow `docs/AUTONOMOUS_UI_LAYOUT_AGENT_WORKFLOW.md`.

## HANDOVER discipline

`HANDOVER.md` must stay short and current. It records:

- the latest relevant implementation/result and truthful CI state;
- the latest design revision reviewed by the Coding Agent;
- exactly one current or next bounded task;
- acceptance/validation scope and any precise resume point.

Do not use HANDOVER as an append-only history. Move durable completed history to the roadmap/archive and replace stale handoff text.

Only the human Reviewer may declare reviewer acceptance. Agent completion or green CI does not imply reviewer acceptance.
