# AI Player Manager — Current Handover

**Checkpoint 2026-12-29.** This is the current Manager recovery view. Replace current rows at safe boundaries. Immutable dispatch and delivery history stays in the [APC ledger](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md). Each Agent owns its detailed `AI_PLAYER_HANDOVER.md`. This file grants no new scope.

## Current owners and last assignments

| Owner | Last assignment and actual state | Next responsibility |
| --- | --- | --- |
| `reactions_takeover` | **03C2A DELIVERED.** Source `4bd0a975`, Handover `7887d5ba`, focused 1/1 passed. Manager preserved the #180 correction with identical patch ID and opened [#184](https://github.com/dmoneyUK/three-kingdoms/pull/184) at `b5fae9ce`. | Manager owns required CI and merge. Unsupported extra triggers and dying remain fail-closed. Agent is idle. |
| `recovery_takeover` | **03F2C ACTIVE.** Original three failures and diagnostic failures remain. The missing `f1.w06.recovery` permit allowlist entry was fixed in an isolated copy. The next run reached Prudence but the test reused its first deadline. The Agent is now correcting that second wait in `/private/tmp/wtk-03f2c-resume-test.0nEs3u/WTK`. | One original focused run after the test correction, with failure-only fixed state evidence. Stop on failure. Manager reviews the result; original WIP and diagnostic trees stay untouched. |
| `c07_recovery` | **D98 DELIVERED**, source `af1f31e9`, APC-546–548. No privacy cause proven. Manager integrated failure-only classification into [#181](https://github.com/dmoneyUK/three-kingdoms/pull/181) at `a0bb6917`. | Manager owns required CI. Agent is idle. The paid-read seam `1845a68c` is also integrated in #181. UX owns its reader and Browser evidence. |
| `AI_CODING_AGENT_C07_TAKEOVER` | **C07 diagnostic DELIVERED**, source `7a9d076d`. Manager opened [#185](https://github.com/dmoneyUK/three-kingdoms/pull/185) at `5a1a4fa5` for failure-only persisted epoch/phase evidence. Historical three-failure STOP remains. | AI Manager owns C07 interpretation and any next concrete fix. No product cause or repair is proven. Agent is idle and UX does not own this work. |
| Manager | **#180** 03F1 merged as `088b1a48677634664cc048ffd5350f63770c707a`; Main CI/CD is running. **#181** exact head `a0bb6917` has Lint/Browser green and API running. #184 and #185 required CI are running. | Review exact heads, results and Main deployment evidence. Merge only after required checks and independent acceptance. Coordinate UX after #181 merges. |
| Prior sessions | Original 03C2A and 03F1 sessions are idle. Their old trees and counts remain preserved. Retired C07 sessions have no assigned work. | Do not reuse a frozen tree or restart old tests. Assign one owner before resuming any item. |

## Communication and recovery

- Read the current APC and this handover at startup and safe task boundaries. Record each assignment, matching ACK, actual start, delivery or STOP in the existing APC. Replace current rows when ownership or the next action changes.
- Keep detail in the Agent's Handover. Send one concise notification for an actionable blocker or delivery when the recipient needs to act. Routine progress and duplicate acknowledgements stay in APC. Avoid interrupting atomic work or polling repeatedly.
- A sent message does not prove execution. Match the assignment, isolated worktree and actual start. If a session becomes unavailable, preserve WIP and counts, confirm it has stopped, then assign one replacement. The Manager owns integration and the next action.
- Three failures of the same test or three unsuccessful corrections stop that item. The Architect supplies a concrete fix or bounded discriminator; the Manager authorizes the next action. Other independent work continues. No blind reruns or relaxed gates.
