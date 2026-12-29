# AI Player Manager — Current Handover

**Checkpoint 2026-12-29.** Replace current rows at safe boundaries. Immutable dispatch and delivery history stays in the [APC ledger](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md). Each Agent owns its detailed `AI_PLAYER_HANDOVER.md`. This view grants no new scope.

## Current owners and last assignments

| Owner | Last assignment and actual state | Next responsibility |
| --- | --- | --- |
| `reactions_takeover` | **#184 repairs ACTIVE.** Source `4bd0a975` was integrated as `b5fae9ce`. API run `52420112038` failed 02D1 borrowed-sword compiler, 03D2 target choice and 03F1 Negation. Agent owns an isolated repair; prior failure counts remain. | Manager reviews the exact candidate and required CI. Preserve real Negation and existing guards; no blind reruns. |
| `recovery_takeover` | **02B ACTIVE.** Main #180 run `52420060715` and #178 failed concurrent Draw with `[200,503]`. Agent is preserving the protected draw result status in a new isolated tree `/private/tmp/wtk-02b-draw-status.GsBhjd/WTK`. The inner cause of those runs is not yet proven. | Review the narrow status propagation and evidence. Preserve prior counts and stop conditions. Main deployment did not run on the failed #180 CI. |
| `c07_recovery` | **03F2C diagnostic ACTIVE.** Frozen WIP `/private/tmp/wtk-03f2c-dying-resume.D5ynos/WTK`, HEAD `4293af94`, tracked diff `2e11fc67`, untracked recovery `6cc93fba`. HP branch fix passed build but original focused still stopped at `dying_resume` with `[26,26,25,25,25]`, no permit. Agent is preparing one discriminating local capture. | Manager reviews the first failure evidence before any further repair. Preserve all prior failures and WIP; no repeated run without new evidence. |
| `AI_CODING_AGENT_C07_TAKEOVER` | **C07 diagnostic DELIVERED.** [#185](https://github.com/dmoneyUK/three-kingdoms/pull/185) merged as `e9635ba0`. It adds failure-only persisted epoch/phase evidence. Historical STOP remains; no product cause or repair is proven. | Manager owns interpretation of any new required CI evidence. Main run `52453325821` was in progress at this checkpoint. UX does not own C07. |
| Manager | [#181](https://github.com/dmoneyUK/three-kingdoms/pull/181) now at `9a2911d7` after a confirmed-collision-only fixture retry; required CI is running. The paid-read seam `1845a68c` is unchanged. #180 merged at `088b1a48`; its Main API failed 02B. | Review exact heads and required CI, integrate accepted scope normally, and report the Main SHA to UX when #181 merges. No manual deployment or waived gates. |

## Communication and recovery

- Read the current APC and this handover at startup and safe boundaries. Match assignment, ACK, actual start, delivery or STOP. Replace current rows when ownership changes.
- Keep detail in each Agent's Handover. Send one concise actionable blocker or delivery. Routine progress stays in APC. Avoid interrupting atomic work or polling repeatedly.
- A sent message is not execution. If a session stops, preserve WIP and counts, confirm the writer has stopped, then assign one replacement. The Manager owns integration and the next action.
- Three failures of the same test or three unsuccessful corrections stop that item. The Architect supplies a concrete fix or bounded discriminator; the Manager authorizes the next action. Independent work continues without relaxed gates.
