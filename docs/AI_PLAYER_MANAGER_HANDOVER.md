# AI Player Manager — Current Handover

**Checkpoint 2026-12-29, Main `dc8277f3`.** Replace current rows at safe boundaries. The [APC ledger](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md) retains dispatch history. Each Agent owns its detailed `AI_PLAYER_HANDOVER.md`. This view grants no new scope.

## Current owners and last assignments

| Owner | Last assignment and actual state | Next responsibility |
| --- | --- | --- |
| `c07_recovery` | 04A2B delivered at source `6919a0bf`. Manager integrated it on `dc8277f3` with Fanjian guards and corrected the test's premature ACK observation. Original focused passed 1/1. [#210](https://github.com/dmoneyUK/three-kingdoms/pull/210) head `ae560730e4b3d7ab54e63840fca3a5043daa5734` is awaiting required CI. Prior failures remain counted. | Manager checks exact-head CI, then performs normal R7 integration. Agent was assigned 03D4B Luoshen on a separate isolated tree. Confirm actual start at its next acknowledgment. |
| `reactions_takeover` | 03E2 delivered narrow Frost/Yin/Green source `434e67a2`. [#209](https://github.com/dmoneyUK/three-kingdoms/pull/209) head `e20aea9e2c7dc4c8feecdb3d0780bc3ef25871d8` includes the verified Yin test-only SQL NULL correction. Agent is ACTIVE on independent hand-cost Deflection in `/private/tmp/wtk-03e2.0NWAF6/WTK`. | Manager handles #209 CI and integration. Agent preserves WIP and failure counts, and delivers exact Deflection evidence at its next safe boundary. Equipment-loss nesting remains outside this narrow candidate. |
| `recovery_takeover` | 04B2 STOP after 1 setup and 5 actual failures in `/private/tmp/wtk-04b2.bGt262/WTK`. The cover fix passed discard and both Dauntless/Beauty choices, then Composure decline reached discard_cards 409. WIP `d460978b` preserved. Log `/private/tmp/wtk-04b2-cover-fix-07.log` SHA256 `9385dd7d6054e777a129a714dfa4aeb536a69357e7dcaa40987dde2a9f7e07ad`. | Manager is working directly with Architect on the Composure-to-discard rejection. Resume only with a reviewed concrete fix or distinguishing diagnostic. No blind retry. |
| Manager | [#205](https://github.com/dmoneyUK/three-kingdoms/pull/205) merged `dc8277f3`; [Main run 52607247649](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52607247649) is in progress. [#199](https://github.com/dmoneyUK/three-kingdoms/pull/199) Main `9e12b8cc` completed CI/CD successfully; health available. | Verify #205 Main CI/CD and actual health. Review #209/#210 exact heads, integrate sequentially after required CI, and preserve independent active work. |

## Recovery and boundaries

- #200's cancelled Main run is superseded by successful [#203 Main run](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52559113678) for `3b1076e0`. Its deploy version was `0d03f3fe-851f-4674-aeb8-4e6f2d47aca5` and health returned available.
- #195 delivered the scoped 03F2C behavior. Prior takeover trees are historical STOP evidence. 04A2B integration retained its original failures and the additional integration failure. Its final focused log is `/private/tmp/wtk-04a2b-ack-focused.log`, SHA256 `340fb3d19c04ffeae76ce463e27b093f287930b354c18430691761deeb06c163`.
- Match dispatch, ACK, actual start and delivery or STOP. Preserve failure counts across handoffs. Three same-test failures or three unsuccessful repairs stop only the affected item. Manager directs execution and acceptance. Architect provides technical solutions. No relaxed gates, manual deployment or edits to another Agent's tree.
