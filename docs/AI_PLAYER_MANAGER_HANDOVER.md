# AI Player Manager — Current Handover

**Checkpoint 2026-12-29.** Replace current rows at safe boundaries. The [APC ledger](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md) retains dispatch history; each Agent owns its detailed `AI_PLAYER_HANDOVER.md`. This view grants no new scope.

## Current owners and last assignments

| Owner | Last assignment and actual state | Next responsibility |
| --- | --- | --- |
| `c07_recovery` | **03F2C diagnostic ACTIVE.** Frozen WIP `/private/tmp/wtk-03f2c-dying-resume.D5ynos/WTK`, HEAD `4293af94`, tracked `2e11fc67`, untracked recovery `6cc93fba`. Prior in-memory probe yielded no usable stage; a single isolated read-only stable D1/DO snapshot probe was assigned. | Manager reviews the result; preserve all failures and original WIP. Stop if unavailable or unstable; no guessed product fix. |
| `recovery_takeover` | **03C2B ACTIVE** in `/private/tmp/wtk-03c2b.O7wQvm/WTK`, based on controlled #184 candidate `2b80ad50`. Implement shared claimed settlement per X §3. | Manager integrates only after #184 and applicable predecessors reach Main. Review actual scoped source, focused evidence and counters. |
| `reactions_takeover` | **03D4A ACTIVE** in `/private/tmp/wtk-03d4a.Tev7q7/WTK`, clean at Main `839af5e2`. Verify actual 03D3/02D2A/03B1 support and implement judgement reveal, replacement and effective destination per X §4; no §5 work. | Review exact source and focused evidence, then serialize shared writer integration. |
| Manager | [#181](https://github.com/dmoneyUK/three-kingdoms/pull/181) merged as `839af5e288`; paid-read seam and protected turn fix accepted, exact PR CI green. UX received the Main SHA. [#185](https://github.com/dmoneyUK/three-kingdoms/pull/185) Main `e9635ba0` run `52453325821` passed including deploy and production smoke. | Observe #181 Main CI/CD normally; no manual deployment. C07 historical STOP and strict budget remain; #185 is diagnostic evidence, not a C07 product fix. |
| Manager | [#184](https://github.com/dmoneyUK/three-kingdoms/pull/184) head `645ba9fe` in CI after 02D1 fixture, 03D2 settlement export and failure-only 03F1 diagnostics. [#189](https://github.com/dmoneyUK/three-kingdoms/pull/189) head `d7c66ed1` in CI for 02B protected conflict status. | Check exact heads and required CI; merge normally under R7 only when green. If a new failure occurs, inspect its actual log and retain prior counts. #184's 03F1 cause remains unproven. |

## Communication and recovery

- Match assignment, ACK, actual start, delivery or STOP. Keep technical details in the Agent Handover and APC; replace these current rows at safe boundaries.
- A sent message is not execution. Confirm a stopped writer before replacing it, preserve WIP and failure counts, and keep independent work moving.
- Three failures of the same test or three unsuccessful corrections stop that item. Architect supplies a concrete fix or bounded discriminator; Manager owns execution, review and integration. No blind reruns or relaxed gates.
