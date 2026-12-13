# Upstream and license provenance

This WTK adaptation is based on Matt Pocock's `mattpocock/skills` repository, pinned to commit `7dd7987c1ed67ba8703b93955830fc755546ec21` (2026-12-13). It is not a verbatim copy: the TDD loop and test/mocking guidance were adapted to WTK's authorization, atomicity, real Worker/D1/DO/Queue evidence, and local-first test workflow.

Files read at the pinned commit:

- [TDD SKILL.md](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/tdd/SKILL.md)
- [tests.md](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/tdd/tests.md)
- [mocking.md](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/tdd/mocking.md)
- [upstream agents/openai.yaml](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/skills/engineering/tdd/agents/openai.yaml)
- [upstream LICENSE](https://github.com/mattpocock/skills/blob/7dd7987c1ed67ba8703b93955830fc755546ec21/LICENSE)

The original skill's behavior-focused tests, vertical RED/GREEN slices, independent expected values, and boundary-only mocks informed this adaptation. Its generic seam-confirmation rule was adapted to WTK: use seams already authorized by the Design/task test contract; ask the Manager only for a material conflict or unapproved architectural choice. Its mock guidance is adapted to permit real D1/DO/Queue inspection when the WTK contract explicitly requires atomicity, fencing, privacy, or recovery evidence. The generated upstream UI metadata did not set invocation policy; this WTK package sets `allow_implicit_invocation: false` as requested. The upstream MIT notice is preserved in [LICENSE](LICENSE).

## WTK role extension — v1.0.0 (Owner approval 2026-12-13)

The same method now supports the two named Coding Agent roles under their own domain contracts; no new upstream source or runtime dependency. Explicit invocation and actual task authorization remain mandatory. AI standing authorization is preserved; UX3 ROLE-REVEAL-01 is a bounded pilot, not blanket UX3 authorization. Visible UX proof uses the applicable real render/interaction seam. License and pinned source unchanged.
