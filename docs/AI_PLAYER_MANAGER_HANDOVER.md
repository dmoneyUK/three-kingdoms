# AI Player Manager — Current Handover

**Checkpoint 2026-12-30.** Replace current rows at safe boundaries. The [APC channel](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md) retains dispatch history. Each Agent owns its detailed `AI_PLAYER_HANDOVER.md`. This view grants no new scope.

| Owner | Last assignment and observed state | Next responsibility |
| --- | --- | --- |
| `c07_recovery` | ACTIVE in `/private/tmp/wtk-03d4b-luoshen.l8itWf/WTK` for 03D4B Luoshen. The strict missing reader was implemented. Original focused reached Sima replacement but returned 503 with W10 committed and ACK behind. A single isolated, failure-only diagnostic is in progress. Five actual failures and one setup failure in the current sequence, plus the earlier history, remain recorded. | Manager and Architect use the fixed evidence to choose a concrete repair. No blind rerun. |
| `reactions_takeover` | ACTIVE in `/private/tmp/wtk-03e2-equipment.5RgjGn/WTK` from controlled `925b4c4b`, for 03E2 equipment-cost Deflection. Hand-cost source remains scoped to [#214](https://github.com/dmoneyUK/three-kingdoms/pull/214). One setup and four actual failures retained. | Deliver the real equipment-loss and redirected Attack continuation with exact receipt/ACK evidence. Manager integrates shared files serially. |
| `recovery_takeover` | Assigned 03D4B Cavalry in a separate tree from Main `5d827234`, with `925b4c4b` as a controlled compatibility reference. | Verify actual ACK/ACTIVE and review the bounded source and focused evidence on delivery. |
| Manager | [#212](https://github.com/dmoneyUK/three-kingdoms/pull/212) merged at `5d827234` after all required head checks passed. [#214](https://github.com/dmoneyUK/three-kingdoms/pull/214) is synchronized to that Main; shared code conflicts were resolved and the integrated tree matched the locally validated tree. Build, targeted lint, diff-check and original 03E2 focused 1/1 passed. | Verify the new #214 exact-head CI and Main CI/CD for #212. Merge #214 only after the required checks and scoped acceptance. |

Keep three-failure and three-repair STOP counts across handoffs. Manager directs tests and acceptance. Architect supplies technical solutions. No manual deployment, new migration, activation, hosted games or additional test matrix is authorized.
