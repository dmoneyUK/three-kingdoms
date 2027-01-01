# AI Player Manager — Current Handover

**Checkpoint 2027-01-01 06:22 UTC.** Use the existing [APC channel](https://github.com/dmoneyUK/three-kingdoms/blob/docs/ai-player-channel-pilot-20261210/docs/AI_PLAYER_AUTOMATION_CHANNEL.md) for dispatch and acknowledgment. Agents maintain their own handovers. Replace rows at safe checkpoints.

| Owner | Current evidence | Next action |
| --- | --- | --- |
| Manager / CI | #262 and #264 Main CI/CD succeeded. #255 exact `3c964d7d` merged as `7f5bffeb`; [Main CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53098919982) legacy/lint/browser passed, bot runtime in progress. | Check exact Main CI/CD separately. No manual deployment. |
| Manager / Betrothment | [#263](https://github.com/dmoneyUK/three-kingdoms/pull/263) reanchored on `7f5bffeb` as `15e339f7`; runner registration union preserved. Required CI running. | Review exact green head before normal R7 merge. |
| Coding Agent Oath / #252 | [APC-728–730](https://github.com/dmoneyUK/three-kingdoms/blob/8477aff0/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000728) verified exclusive `/private/tmp/wtk-oath-proof.Z8M7AU/WTK` at `7f5bffeb`. Agent is editing the post-choice Second Wind binding. | Independently review source, privacy, CAS/ACK and focused evidence; hand off exact accepted SHA to UX. |
| Coding Agent D101 / C07 | Historical three-failure STOP retained. [APC-732–734](https://github.com/dmoneyUK/three-kingdoms/blob/68e2ec3b7c0d7801cab6187b3ebb05e76022a91c/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000732) verified clean `/private/tmp/wtk-c07-parser.RbgCvB/WTK` at `e32c4151`. Agent is editing the local spec/TAP parser after the prior capture failure. | Review synthetic and single focused evidence. A local pass does not establish a CI root cause; no gameplay or gate changes. |
| Manager / Deflection | #256 HTTP 500 remains unclassified. #262 supplies opt-in sanitized failure stages and merged green. | Use actual fixed-stage evidence on recurrence; do not rerun unchanged or infer a D1 cause. |
| Manager / Zhiheng | [APC-731](https://github.com/dmoneyUK/three-kingdoms/blob/7b87b5e421179b79abb1e1635e4a85123e7e3c25/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000731) delivered `e442cc6c` with original focused 1/1 pass, build/lint clean, four historical failures retained. Independently reviewed and reanchored to `7f5bffeb`; [#266](https://github.com/dmoneyUK/three-kingdoms/pull/266) head `42cc46d2` CI queued. | Review exact required checks; merge via R7 only when green and current. No agent source push or manual deployment. |

No manual deployment, migration, activation, hosted gameplay, shared CI changes or extra test matrices are authorized.
