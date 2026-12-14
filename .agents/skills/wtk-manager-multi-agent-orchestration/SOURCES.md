# Upstream provenance and selective adaptation

Reviewed pinned upstream revisions on 2026-12-14. Original WTK adaptation v0.1.0, not wholesale installation or runtime dependency. All four repositories report MIT license; full notices retained in [LICENSE.md](LICENSE.md). No scripts, prompts, agent configurations or runtime plugins imported. No upstream Skill automatically invoked. Version changes require isolated reviewed PR; no floating ref or runtime downloads.

## mattpocock/skills

Pinned commit: [`dc4eb4d7e5e8c7a6720fb10d7823984ad11b49bf`](https://github.com/mattpocock/skills/commit/dc4eb4d7e5e8c7a6720fb10d7823984ad11b49bf). [Upstream license](https://github.com/mattpocock/skills/blob/dc4eb4d7e5e8c7a6720fb10d7823984ad11b49bf/LICENSE).

Read source and relevant references:
- [skills/engineering/implement-spec/SKILL.md](https://github.com/mattpocock/skills/blob/dc4eb4d7e5e8c7a6720fb10d7823984ad11b49bf/skills/engineering/implement-spec/SKILL.md)

WTK adaptation: Use real dependency frontier, pointer-first context and immediate downstream readiness. Reject persistent integration branch, resetting worktrees, auto-TDD/review invocation and merger subagent.

## obra/superpowers

Pinned commit: [`522986dabe61efd8bee711a6ffe30df679cf6195`](https://github.com/obra/superpowers/commit/522986dabe61efd8bee711a6ffe30df679cf6195). [Upstream license](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/LICENSE).

Read source and relevant references:
- [skills/dispatching-parallel-agents/SKILL.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/dispatching-parallel-agents/SKILL.md)
- [skills/using-git-worktrees/SKILL.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/using-git-worktrees/SKILL.md)
- [skills/subagent-driven-development/SKILL.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/SKILL.md)
- [skills/subagent-driven-development/references/preflight.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/references/preflight.md)
- [skills/subagent-driven-development/references/resuming.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/references/resuming.md)
- [skills/subagent-driven-development/references/branch-guard.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/references/branch-guard.md)
- [skills/subagent-driven-development/references/fix-loop.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/references/fix-loop.md)
- [skills/subagent-driven-development/references/batching.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/references/batching.md)
- [skills/subagent-driven-development/references/handling-reports.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/references/handling-reports.md)
- [skills/subagent-driven-development/references/final-review.md](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/subagent-driven-development/references/final-review.md)

WTK adaptation: Use independent scopes, isolated worktrees, branch preflight, per-leaf review, recovery and evidence-directed repair. Reject shared-workspace fallback, resetting/auto .gitignore edit, default 5 repair rounds, unconditional worktree deletion, new plan workspace ledger and implicit Skill chain. Existing Manager owns both review axes; no review Agent by default.

## rubenmarcus/agent-skills

Pinned commit: [`e1aa1184c5cb79a9fcdaa8ad896c91c813694455`](https://github.com/rubenmarcus/agent-skills/commit/e1aa1184c5cb79a9fcdaa8ad896c91c813694455). [Upstream license](https://github.com/rubenmarcus/agent-skills/blob/e1aa1184c5cb79a9fcdaa8ad896c91c813694455/LICENSE).

Read source and relevant references:
- [skills/multi-agent-collaboration/SKILL.md](https://github.com/rubenmarcus/agent-skills/blob/e1aa1184c5cb79a9fcdaa8ad896c91c813694455/skills/multi-agent-collaboration/SKILL.md)
- [skills/multi-agent-collaboration/references/message-contract.md](https://github.com/rubenmarcus/agent-skills/blob/e1aa1184c5cb79a9fcdaa8ad896c91c813694455/skills/multi-agent-collaboration/references/message-contract.md)

WTK adaptation: Use targeted reproducible handoff, immutable revision and evidence, durable message cursor/dedup, single integration lane. No second mailbox platform, peer command authority or task scope from messages.

## mengxiangsama/codex-agent-orchestration-skill

Pinned commit: [`965c70a127ef1547a77b4719f63e0386a7e5a586`](https://github.com/mengxiangsama/codex-agent-orchestration-skill/commit/965c70a127ef1547a77b4719f63e0386a7e5a586). [Upstream license](https://github.com/mengxiangsama/codex-agent-orchestration-skill/blob/965c70a127ef1547a77b4719f63e0386a7e5a586/LICENSE).

Read source and relevant references:
- [SKILL.md](https://github.com/mengxiangsama/codex-agent-orchestration-skill/blob/965c70a127ef1547a77b4719f63e0386a7e5a586/SKILL.md)
- [references/runtime.md](https://github.com/mengxiangsama/codex-agent-orchestration-skill/blob/965c70a127ef1547a77b4719f63e0386a7e5a586/references/runtime.md)
- [references/ledger.md](https://github.com/mengxiangsama/codex-agent-orchestration-skill/blob/965c70a127ef1547a77b4719f63e0386a7e5a586/references/ledger.md)
- [references/dispatch.md](https://github.com/mengxiangsama/codex-agent-orchestration-skill/blob/965c70a127ef1547a77b4719f63e0386a7e5a586/references/dispatch.md)
- [references/parallel-boundaries.md](https://github.com/mengxiangsama/codex-agent-orchestration-skill/blob/965c70a127ef1547a77b4719f63e0386a7e5a586/references/parallel-boundaries.md)
- [references/acceptance.md](https://github.com/mengxiangsama/codex-agent-orchestration-skill/blob/965c70a127ef1547a77b4719f63e0386a7e5a586/references/acceptance.md)
- [references/review.md](https://github.com/mengxiangsama/codex-agent-orchestration-skill/blob/965c70a127ef1547a77b4719f63e0386a7e5a586/references/review.md)

WTK adaptation: Use actual runtime capability discovery, real IDs, unknown-spawn quarantine, stage-specific dependency/ownership, rolling acceptance and bounded recovery. Reject separate JSON tracker/script, default retry budget, main agent coding fallback (Manager role prohibits it), implicit task splitting and auto role escalation.

## Official Codex documentation (reference only)

[Subagents — ChatGPT Learn](https://learn.chatgpt.com/docs/agent-configuration/subagents), retrieved 2026-12-14; page is live documentation, no immutable source version available. Describes actual supported client delegation, thread messaging/control, settings and inherited permission policy; notes additional token consumption. Not proof of current WTK host tool availability, independent worktree or ability to receive individual completion events. No reproduction of vendor text; verify actual runtime via PILOT P0. Current GPP session did not expose a Codex Agent creation/management tool. No Agent launched.

## WTK authority

Main is sole version; explicit Manager-only opt-in, existing domain scope and Owner direct allowance, [communication extension](../../../docs/MANAGER_CODING_AGENT_COMMUNICATION_GUIDE.md#8-bounded-multi-agent-pilot-extension--candidate), R7 and existing Shared Staging contract override upstream methods. Candidate pilot v0.1.0 is not adopted or a permission grant.
