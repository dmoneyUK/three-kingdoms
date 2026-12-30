# AI Player Manager — Current Handover

**Checkpoint 2026-12-30.** Replace current rows at safe boundaries. The [APC channel](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md) retains dispatch history. Each Agent owns its detailed `AI_PLAYER_HANDOVER.md`. This view grants no new scope.

| Owner | Last assignment and observed state | Next responsibility |
| --- | --- | --- |
| `c07_recovery` | Eight Trigrams fixture delivered `17a5fc2f` from Main `5d827234`. Original #213 CI observed only one color. Two legal seeded setups passed the original focused 1/1. | Manager integrates the test-only correction; retain prior failures and await required CI. |
| `reactions_takeover` | 03E2 Equipment cost delivered `9b3d02d1` in `/private/tmp/wtk-03e2-equipment.5RgjGn/WTK`. Focused 1/1, build and lint passed. A separate 03D4B Luoshen W10 failure-only diagnostic has been assigned from frozen WIP. | Manager serially integrates Equipment after #214. For Luoshen, verify actual ACK/ACTIVE and receive the fixed guard/persistence discriminator. |
| `recovery_takeover` | ACTIVE on 03D4B Cavalry in `/private/tmp/wtk-03d4b.4PLEEj/WTK`, based on Main `5d827234`. | Review actual source and original focused evidence at delivery. |
| Manager | [#212](https://github.com/dmoneyUK/three-kingdoms/pull/212) merged as `5d827234`; Main CI/CD pending. [#214](https://github.com/dmoneyUK/three-kingdoms/pull/214) exact `5ae91935` is awaiting API, with Lint/Browser green. The isolated Eight Trigrams correction is scoped to the original test. | Verify required exact-head checks, merge accepted work under R7, and verify normal Main CI/CD. No manual release. |

Keep three-failure and three-repair STOP counts across handoffs. Manager directs tests and acceptance. Architect supplies technical solutions. No manual deployment, new migration, activation, hosted games or additional test matrix is authorized.
