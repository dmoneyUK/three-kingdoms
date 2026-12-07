# WTK Project Execution Rules

## Current integrated delivery routing (Owner 2026-12-06; GPP-04 / R6)

The current permanent cross-project governance is [GPP Guide](docs/GAME_PRODUCT_PLANNER_GUIDE.md) and [Integration Protocol R6](INTEGRATION_PLAN.md). Read the latest Main versions and the role-specific documents before new work. This section supersedes the historical UX2-only task routing below for Main, AI and UX3. The gameplay and architecture boundaries below remain mandatory.

- **Main / authorized integration actor:** read GPP Guide, Status and Integration Protocol, plus the relevant independently accepted PR scope and actual CI/CD evidence. Main is the formal integrated code/test/config/migration baseline. Normal delivery is accepted-scope PR -> existing PR CI -> authorized merge -> existing Main push CI/Production. Do not direct-push development features, merge unaccepted work, alter Main CI, or invent a new integration task from an old Handover. A completed Main Handover is evidence, not authority.
- **AI** (`feature/smart-bot-player`): preserve the branch's latest AI-specific AGENTS/startup, AI_PLAYER_DESIGN, AI_PLAYER_AGENT_WORKFLOW, Manager Guide, Roadmap and Agent-owned AI_PLAYER_HANDOVER. Follow AI D92 and the authorized autonomous batch.
- **UX3** (`ux3`): preserve the branch's latest UX3-specific startup/Design/Agent Workflow/Manager Guide and Agent-owned UX3_HANDOVER. Follow the same Main sync and accepted-scope PR rules as AI, with its existing authorized batch and Owner device/allowance rules.
- Both development Agents fetch/sync latest Main before each new authorized unit, preserve branch-specific Staging workflow and governance, run identical common tests/config/migration profiles, deploy only the authorized full Shared Staging Worker, record evidence and continue eligible batch successors without intermediate review/PR wait. Managers independently accept exact material scope and arrange PRs; only a Manager or authorized Main integration actor may finalize merge. Short-lived PR-only heads are allowed when necessary to exclude unaccepted work or branch-specific deployment wiring; no new long-lived integration/release branch. Never overwrite branch-specific AGENTS when synchronizing Main.
- Preserve actual resource/data isolation, shared Staging lock, canonical rules, privacy and safety. Previous one-time database reset authority is not reusable. No automatic performance/capacity/full-match work or live model. No workflow edit, task launch, or approval is implied by a document update.

## UX3 mode (ux3 branch only)

When acting as UX3 Manager/Planner or UX3 Coding Agent on `ux3`, read `docs/UX3_MANAGER_GUIDE.md` (Manager role), `docs/UX3_DESIGN.md`, `docs/UX3_AGENT_WORKFLOW.md`, `docs/UX3_DEBUGGING_SKILL.md` and Agent-owned `UX3_HANDOVER.md`. The current UX3 Design is sole live task scope/order; historical UX2 routing below is not a UX3 task queue. Preserve shared gameplay/privacy/engineering safety below and UX2 accepted behavior, including cancelled visible graph exclusions. Do not execute AI strategy/scheduler/Hero tasks or import AI Agent instructions.

**Before each new UX3 unit fetch and non-destructively synchronize latest released Main into ux3** at a safe boundary, retaining compatible unmerged UX work, common gameplay/Bot runtime/tests/runner/config/formal migrations, UX3-owned live governance and Handover, this UX3-only AGENTS section and branch-only Shared Staging workflow. Inherit latest Main's shared AGENTS content below; preserve this branch-only section, not stale shared rules. No direct AI branch merge or force/reset. Execute the predesigned finite UX3 batch in order, validate exact source CI and applicable guarded Shared Staging, update Handover and automatically advance without intermediate Manager review wait. Manager may independently review completed units concurrently and prepare accepted-scope PRs to Main. Only explicitly promotion-accepted immutable changes with all applicable device/shared gates may merge via PR after current Main PR CI; exclude unaccepted successors, branch-only workflow/governance and secrets. Manager coordinates authorized merge with GPP/Main integration actor; Agent never self-accepts or merges/direct-pushes Main. Main Production automation is a consequence of accepted PR merge, not UX3 direct cloud authority. Owner controls Agent allowance and real iPhone acceptance. Preserve all ordinary UX regression coverage, actual shared Staging lock/window and no performance/full-match without separate authority. See current UX3 role guides for exact rules. No new long-lived branch; short-lived accepted PR-only head allowed only under scoped promotion procedure.

The following legacy document roles and working mode are historical **ux-v2 only**. Do not start UX2 tasks or use its old Production route for AI, UX3 or Main.

## AI Player mode (AI branch only)

When acting as AI Bot Manager/Planner or AI Player Coding Agent on `feature/smart-bot-player`, use the AI-specific `docs/AI_PLAYER_ROADMAP.md`, `docs/AI_PLAYER_DESIGN.md`, `docs/AI_PLAYER_PLANNER_REVIEWER_GUIDE.md`, `docs/AI_PLAYER_AGENT_WORKFLOW.md` and Agent-owned `AI_PLAYER_HANDOVER.md`. Execute preauthorized integrated batch units sequentially on exact-SHA green and safe Shared Staging closure, without mandatory intermediate review pauses. Before each new unit, fetch and non-destructively synchronize latest Main into AI, preserving shared code/tests/migrations and destination-specific deployment configuration plus AI-owned governance and Handover. After independent Manager acceptance of exact source, arrange a scoped PR to Main; merge only accepted content after applicable Main PR CI and verify actual Main push CI/CD. Never direct-push Main, self-accept, or treat Main automatic Production CD as permission for direct AI production commands, data resets, extra resources or live models. Keep unaccepted successors out of PR and preserve one active unit at a time. This AI-specific rule survives Main sync; historical UX2 instructions remain unchanged for their role. All common gameplay/privacy/repository safety rules below remain.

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
