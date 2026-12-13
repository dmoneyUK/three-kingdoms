# Upstream provenance

- Project: [mattpocock/skills](https://github.com/mattpocock/skills)
- Source file: [skills/engineering/code-review/SKILL.md](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/code-review/SKILL.md)
- Pinned upstream commit: 7dd7987c1ed67ba8703b93955830fc755546ec21 (the upstream main ref resolved to this SHA when prepared on 2026-12-13)
- Upstream source SHA-256: 034f9ad06a221478f76139f907727782a4f30514142838136761c7b5446bb06d
- License: MIT, copyright © 2026 Matt Pocock. The complete upstream license text is preserved in LICENSE; see the [pinned upstream license](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/LICENSE).

## Preserved method

The WTK adaptation keeps the upstream fixed-point comparison, task/spec discovery, repository-standard discovery, Standards and Spec as separate review axes, the smell baseline as a heuristic, and a side-by-side report with separate counts and worst findings.

## WTK adaptations

- The Role Gate restricts use to the AI Player Manager and resolves identity from the current session and WTK role norms, never from branch or worktree names.
- WTK Design and acceptance contracts replace the generic issue-tracker lookup as the authoritative Spec source. Roadmap and Handover remain non-authoritative for task permission.
- WTK Manager review rules require the Manager to inspect and accept work independently. The upstream parallel-subagent step is therefore adapted to two separate Manager-led passes, with no delegated audit.
- WTK exact-SHA evidence, task scope, CI/CD, safety, and promotion rules override the generic upstream procedure.

No game implementation, tests, dependencies, CI/CD, hooks, or shared configuration are part of this skill.

## WTK role extension — v1.0.0 (Owner approval 2026-12-13)

Supersedes the earlier AI-only gate above: the same independent two-axis method is available to the two named Managers, only within their own role authority and explicitly authorized use. UX3 ROLE-REVEAL-01 is the bounded first UX3 pilot; preserve Owner device and direct allowance rules. No new upstream dependency, no change to pinned source or MIT notice.
