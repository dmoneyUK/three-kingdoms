# AI Player Manager — Current Handover

**Checkpoint 2027-01-01 03:40 UTC.** Use the existing [APC channel](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md) for dispatch and acknowledgments. Agents maintain their own handovers. Replace rows at safe checkpoints.

| Owner | Current evidence | Next action |
| --- | --- | --- |
| Manager / CI | #259 merged as `f776c71353fd93b6aba113ca8580f9593e093769`. [Main run 53080863941](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53080863941) failed: C07 smoke deadline with 11 playing revisions and only epoch 1; bot job also reached 20 minutes, deploy skipped. Other required jobs passed. | Prioritize C07; retain historical STOP and counts. No product bottleneck proven. |
| Coding Agent D101 / C07 | APC-715–717 verify exclusive `/private/tmp/wtk-c07-stages.B1cH1l/WTK` at `f776c713`. Narrow local opt-in clock-bound diagnosis assigned, ACK verified. | Verify actual execution and independently review evidence. No threshold, CI, guard or product changes. |
| Architect | C07 source review found cross-process timing labels cannot attribute Queue alone. Bounded monotonic spans and clock uncertainty are specified in APC-715. | Review new evidence only if it distinguishes the remaining causes. |
| Manager / Jianxiong | [#255](https://github.com/dmoneyUK/three-kingdoms/pull/255) exact `546af897`, [CI green](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53081074470), base `f776c713`. | Preserve historical C07 STOP and prior oracle failure; serialize shared files after CI recovery. |
| Manager / 03E2 | [#262](https://github.com/dmoneyUK/three-kingdoms/pull/262) exact `176b7602`, [CI green](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53081285758), base `f776c713`. Local focused 1/1. | Failure-only Draw evidence; original #256 HTTP 500 remains unexplained. Reanchor after preceding merge. |
| Manager / Betrothment | [#263](https://github.com/dmoneyUK/three-kingdoms/pull/263) `bc18fb33`, [CI green](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53081315759), base `f776c713`. Combined focused 1/1, build/lint passed; standalone typecheck exhausted heap. | Reanchor in shared-file order. No claim of standalone typecheck success. |
| Manager / Zhiheng | Agent source `5d0b835b`, handover `056e6c2d`, two failures then 1/1. Manager review added a null-causal guard in isolated `/private/tmp/wtk-zhiheng-r7.VmyWnz/WTK` at `f2ed8120`; original focused failed `plan_unavailable` (third failure, [local log](/private/tmp/wtk-zhiheng-r7-focused.log) SHA256 `62fe24a9f19a997309e3b284fc2088566c95f87e877d92d0463818fda2b19930`). Build/lint passed. | STOP. Architect to review strict evidence for retiring a completed equipment causal envelope. No further edits or runs pending concrete correction. |

No manual deployment, migration, activation, hosted gameplay, shared CI changes or extra test matrices are authorized.
