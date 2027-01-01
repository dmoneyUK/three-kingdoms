# WTK AI Player — Roadmap

[Manager Handover](AI_PLAYER_MANAGER_HANDOVER.md) owns current assignments and STOPs. [Master §2.6](WTK_MASTER_ROADMAP.md) and the [AI Design](AI_PLAYER_DESIGN.md) govern scope. [Full R85 and earlier delivery history](https://github.com/dmoneyUK/three-kingdoms/blob/7f77e99cd33c1cc7426a1df6d1a7f4d36664260c/docs/AI_PLAYER_ROADMAP.md) remains available at its immutable checkpoint.

## R85 · Dauntless delivery

- [#172](https://github.com/dmoneyUK/three-kingdoms/pull/172) merged ordinary over-limit Discard and next-turn handoff as `ac0196fc0ac98645a5fa691f13e13b4d31a70524`.
- [#288](https://github.com/dmoneyUK/three-kingdoms/pull/288) merged ordinary no-Discard lethal Dauntless as `16fe9999126b739b9e81e54963dcd781ea1b15fe8`. Its [Main run](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53214213487) reported pending with no jobs at the checkpoint. Deployment remains unverified.
- [#291](https://github.com/dmoneyUK/three-kingdoms/pull/291) paid-Discard source `4daecef9` passed the local restart case but [failed required CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53214730848). It is unmerged. Preserve the local proof and fix the CI harness boundary before promotion.
- Fankui source `65c7afff` remains stopped after 1 setup + 9 actual 04B2 failures. The partial diagnostic was not run. [No-rescue public defeat proof](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-8293650519) is a separate unfinished contract. The timed Discard handoff does not prove the next turn has started.
- C07 specialist work remains paused. Nested triggers, Bot/Work, activation and migration remain subject to their existing contracts. No leaf is closed by a local proof alone.

This history does not release work or change acceptance gates. See the linked Handover for exact recovery paths and counts.
