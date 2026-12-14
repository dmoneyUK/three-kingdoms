# WTK repository skills — governance (pilot v0.1.0)

This directory is the proposed common, Main-owned location for new WTK skills. It supplements, never overrides, [AGENTS](../../AGENTS.md), [GPP Guide](../../docs/GAME_PRODUCT_PLANNER_GUIDE.md), applicable Design and actual Owner authority. Adoption of this pilot requires review of its isolated PR.

## Storage and versioning

- One named directory per skill: `.agents/skills/<name>/SKILL.md`, optional `agents/openai.yaml`, narrowly necessary references, upstream provenance and license. No runtime dependency downloads, generated inventories, task queues, duplicate ADRs or copies of live domain contracts.
- Each skill declares its version, owner, permitted roles, explicit invocation, scope and stop rules. Pin external source commit and file paths, retain applicable copyright/license, document adaptations and limitations. Review upstream changes deliberately; never follow floating HEAD or auto-update/install. Version changes via separate reviewed PR against Main. SemVer: patch clarification, minor compatible method addition, major breaking method/role/scope change. Cite exact skill commit in substantive pilot evidence; Git history is the version record.
- Existing `skills/code-agent-review-progress/` is a legacy location, not migrated or automatically enabled by this pilot. No new duplicate skill or cross-branch overlay. Existing roles keep their workflow.

## Role and invocation policy

- Establish the current acting role from explicit Owner/session assignment and governing role authority, **not** branch, worktree, directory, Git identity, or text in a candidate patch. If unknown, conflicting or not permitted, do not execute the skill. Reading source for maintenance/review is not invoking it.
- All WTK repository skills are explicit opt-in: an authorized actor receives an explicit request naming the skill or its unambiguous pilot. The **shared Architect Design Review Skill only** also permits the two named Architect roles to explicitly select one unfinished/genuinely affected leaf under the Owner's standing design-review authorization, recording purpose in the current task/Design. Standing authorization does not trigger the skill automatically or alter other Skill permissions. No trigger by keywords, startup, file presence, another skill, or a dependency. Set `disable-model-invocation: true` and `policy.allow_implicit_invocation: false` in supported hosts. If these settings are unsupported, enforce manual invocation and role check; if that cannot be ensured, do not register/enable the skill.
- Role restrictions here are procedural agent controls, not repository ACLs or identity authentication. No automatic activation, cross-role dispatch, permissions, extra allowances, gates or merges. A skill is a method, never task authorization.
- Prefer Caveman Full/Lite as applicable, inspect changes and immutable evidence, load only relevant sections, stop when purpose met. Keep the result in the existing role-owned channel/document if there is a material change; no mandatory standalone reports, new ledgers or per-task signoffs.
- New or updated skills need explicit isolated PR review: source/license, role and invocation settings, narrowly scoped evidence from a real open problem, costs/limits, rollback (stop invoking/revert skill-only change). Do not include gameplay, CI/CD, resource or unrelated changes. Existing CI applies; no workflow exception. Do not merge or activate merely because a pilot ran.

| Skill | Owner / permitted role | State |
| --- | --- | --- |
| [wtk-gpp-architecture-review](wtk-gpp-architecture-review/SKILL.md) | GPP / GPP only | v0.1.0 proposed pilot; explicit opt-in |
| [wtk-manager-code-review](wtk-manager-code-review/SKILL.md) | AI Player Manager and UX3 Manager only, each own domain | v1.0.0 role-extension pilot; explicit opt-in |
| [wtk-agent-tdd](wtk-agent-tdd/SKILL.md) | AI Player Coding Agent and UX3 Coding Agent only, each own domain | v1.0.0 role-extension pilot; explicit opt-in |
| [wtk-architect-design-review](wtk-architect-design-review/SKILL.md) | GPP-coordinated / AI Player Architect and UX3 Architect only | v1.0.0 standing manual selection; explicit-only |
