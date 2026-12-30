# AI Player Manager — Current Handover

**Checkpoint 2026-12-29, Main `527959cb`.** Replace current rows at safe boundaries. The [APC ledger](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md) retains dispatch history. Each Agent owns its detailed `AI_PLAYER_HANDOVER.md`. This view grants no new scope.

## Current owners and last assignments

| Owner | Last assignment and actual state | Next responsibility |
| --- | --- | --- |
| `c07_recovery` | 03D4B Luoshen stopped in `/private/tmp/wtk-03d4b-luoshen.l8itWf/WTK`. Original 3 failures and later pass retained, plus one new failure at fixture configuration before Luoshen. Log SHA256 `3123b73be536f5c365d40e89d1fc72d7f510e4c6c8d8eacb7a115ccc3cf276c7`. Runner setup failure counted separately. | Manager and Architect identify the first committed W02 ACK rejection. No retry until a concrete repair or distinguishing evidence is agreed. Preserve WIP. |
| `reactions_takeover` | 03E2 Deflection ACTIVE in `/private/tmp/wtk-03e2.0NWAF6/WTK`. Architect identified the normalized decline action at the outer dispatch. Agent is performing the narrow fix and one original focused verification. Prior 1 setup and 4 actual failures retained. | Agent reports source SHA, original focused result and own Handover. Manager independently reviews and integrates only the proven scope. |
| `recovery_takeover` | 04B2 source `3085fe51` and Handover `42dc2c15` delivered. Original focused passed after 1 setup and 8 actual failures. Manager integrated the candidate on Main `527959cb` in `/private/tmp/wtk-04b2-main-20261229`. Integrated 04B2, 04A2B and 03F2B original focused cases passed. | Manager completes independent integration and normal R7 PR/CI. Agent source and failure history remain intact. |
| Manager | [#210](https://github.com/dmoneyUK/three-kingdoms/pull/210) merged as `527959cb`; Main run [52653687851](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52653687851) is in progress. [#209](https://github.com/dmoneyUK/three-kingdoms/pull/209) head `96085a40` includes the UX-authored failure-only DrawTwo diagnostic and latest Main. Original Browser failures retained, local diagnostic pass is not a CI fix. | Check exact-head required CI and Main deployment/health. For #209 use new diagnostic evidence if required. Integrate 04B2 only after its own required checks. |

## Recovery and boundaries

- [#205](https://github.com/dmoneyUK/three-kingdoms/pull/205) Main `dc8277f3` completed CI/CD in [run 52607247649](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52607247649), deployed version `f9d43aa6-78e2-44e5-90ac-aa583371ebed`, health available.
- 04B2 integrated focused log `/private/tmp/wtk-04b2-final-focused.log` SHA256 `00680b60d7c35dcbad4576e7a183fb9fa338b8fcc9d05a9451b37566798d4`. Adjacent 04A2B and 03F2B passed on the integrated tree before the final W13 guard correction. The scoped TypeScript check reported errors including missing D1 globals and existing project diagnostics. New local type issues were corrected, but a clean TypeScript check is not claimed.
- Match dispatch, ACK, actual start and delivery or STOP. Preserve failure counts across handoffs. Three same-test failures or three unsuccessful repairs stop only the affected item. Manager directs execution and acceptance. Architect provides technical solutions. No relaxed gates, manual deployment or edits to another Agent's tree.
