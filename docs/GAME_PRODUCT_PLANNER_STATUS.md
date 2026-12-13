# WTK Game Product Planner — 当前项目状态

**2026-12-13 21:03 UTC Owner approval** · 当前事实，不是任务授权。常设 [Guide](GAME_PRODUCT_PLANNER_GUIDE.md)，技术 [ADR-007](GPP_READ_WRITE_ARCHITECTURE.md)，下一步 [Session Handover](GPP_SESSION_HANDOVER.md)。[整理前完整历史状态、实际审核及发布证据](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/docs/GAME_PRODUCT_PLANNER_STATUS.md) 保留所有旧时点记录；不再把历史 snapshot 标为 current。

## 当前交付

| 项目 | 实际状态 / 证据 |
| --- | --- |
| FND-PROOF-01 | **CLOSED / GPP_SHARED_PROOF_ACCEPTED**，[ADR-007 §14](https://github.com/dmoneyUK/three-kingdoms/blob/21d7e8c30568e0060d3a0e759fcaa2005ad3cef6/docs/GPP_READ_WRITE_ARCHITECTURE.md)，[实际见证](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7668134695)。仅有界 local mechanism，不是生产功能/activation 验收；不重跑 proof。 |
| AI/UX3 阶段授权 | 生效，[Manager exact grant @e5aeb1cd](https://github.com/dmoneyUK/three-kingdoms/blob/e5aeb1cd900640bc602292ce46ae1d749f4e324b/docs/AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13) 是唯一范围/依赖/额度来源；含 BASE A/B/C、READ-A、PORT-01A/B/C、UX WP2-A 及条件性完整 A05 fixture cone，无新增额度。 |
| BASE-01A | **MANAGER_ACCEPTED / MAIN_MERGED / PRODUCTION_CD_PASS (inactive schema)**。material [852a0582](https://github.com/dmoneyUK/three-kingdoms/commit/852a0582ae273d5fd2bcaed55e82a3b3cdfb1c68)；[APC-000057](https://github.com/dmoneyUK/three-kingdoms/blob/ad1f7352231f5c97fa82740fd40eb1bc529e50e8/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000057) independent acceptance；[Staging 49087542269](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49087542269) 5/5, 0016 applied, Worker 65830519-50bc-4ef2-a86e-7183a808a92a, exact source/100% traffic/final readback；[PR #20](https://github.com/dmoneyUK/three-kingdoms/pull/20) four files, merged 09:56:51 UTC; PR checks [49091443804](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49091443804) PASS (API retry history in APC-000059). Main/Production receipt below. No protected activation or Owner product acceptance. |
| BASE-01B / READ-01A / BASE-01C | **MANAGER_ACCEPTED / MAIN_MERGED**: [PR21](https://github.com/dmoneyUK/three-kingdoms/pull/21) 5ac38f44, [PR24](https://github.com/dmoneyUK/three-kingdoms/pull/24) a294c603 ([APC-000079](https://github.com/dmoneyUK/three-kingdoms/blob/0fbd9293333aac7b967f533c40ec839aeebec497/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000079)), [PR25](https://github.com/dmoneyUK/three-kingdoms/pull/25) 7316f018 ([APC-000086/089](https://github.com/dmoneyUK/three-kingdoms/blob/0fbd9293333aac7b967f533c40ec839aeebec497/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000086)). Manager reports BASE-01C Staging 5/5, NOOP ledger17, Worker 2f2d8592-a334-4453-8cfa-b8fe0ef4c723. Prior 01B blocker closed; no repeated proof or review. No new post-merge CD inspection in this coordination. |
| PORT-01A | **MANAGER CHANGES_REQUESTED / pending re-delivery**; [APC-000093/094](https://github.com/dmoneyUK/three-kingdoms/blob/0fbd9293333aac7b967f533c40ec839aeebec497/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000093), source 437631e1. Exact lost-response-after-commit join receipt/one-seat regression within same task; no confirmed implementation defect, no GPP routine review. PORT-01B after accepted Main prerequisite. |
| UX3 WP2-A | Wait PORT-01A/B/C and applicable actual producer/current grant/real fixture including A05; BASE A/B/C and READ-A met. Existing F1.12/D22.85 dependencies unchanged. |
| UX3 independent features / data transfer | [ROLE-REVEAL-01](https://github.com/dmoneyUK/three-kingdoms/blob/b33f6fb3e978f198e033dd98f5727342ccd5c79d/docs/UX3_DESIGN.md#ux3-manager-release--ux3-role-reveal-01-owner-request-2026-12-13) already released by UX Manager, held until [Skill role-extension PR26](https://github.com/dmoneyUK/three-kingdoms/pull/26) reaches Main; Owner approved finished-survivor scope reconciliation, no duplicate IDENTITY-01. LOG-01 one independent client-only batch Owner-approved, pending detailed safe contract/Manager release. LOG-02 design only, STATIC-01 read-only investigation only. [Owner approval ADR §15.6](GPP_READ_WRITE_ARCHITECTURE.md#156-owner-approval--2026-12-13-2103-utc); no server/schema/protocol expansion, additional Staging, migration, performance/hosted or resource authorization. |

## 已关闭事项及最近正式发布

| 关闭范围 | 证据入口 |
| --- | --- |
| 首次集成、FE-19、PR7 T1–T5、WP1 | [历史验收及 release ledger](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/docs/GAME_PRODUCT_PLANNER_STATUS.md)；WP1 PR10；不重复派发。 |
| INT-COMMON-01 / STG-CI-01 | [Integration final handover @0679aecf](https://github.com/dmoneyUK/three-kingdoms/blob/0679aecf7971eee4ea3f6d5025166c82d12aba29/INTEGRATION_HANDOVER.md)，CLOSED。保留现有 CI 规范，无新 CI 改造任务。 |
| D100/D101 | PR13 merged c560ac30；[Main CI 48762399050](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48762399050) PASS，Owner targeted device 已记录。 |
| P0 A1/U1/U2 | CLOSED，PR15/16；[PR15 Main 48826555458](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48826555458)，[PR16 Main 48834141674](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48834141674)。 |
| 最后已核验 Production material | **b653cf53cd4499651baf1ce1e4296d5dae6c0f70 / PR20**；GPP directly inspected exact Main push [49095445801](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49095445801), 4/4 jobs PASS, [deploy job 151023691531 raw log](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49095445801/job/151023691531): Production 0016 applied 10:05:48 UTC; Worker version `1aabd0b8-2656-418a-a82e-951aa1569896` deployed 10:06:05 UTC; Production smoke step PASS. Historical actual CI/CD receipt, not live Cloudflare traffic/version readback; no hosted gameplay or protected activation claim. Prior PR16 receipt in archived Status. |

## 仍适用的独立 gate

- Stage2 Owner 实机验收独立；D102-R02/B5、W20 actual consumer/fencing、WP5 按路径替代及 WP6 integrated proof、protected admission/fleet/rollback 等按权威设计及实际授权，不从 inactive deployment 推断 activation。
- D1 persistent read model、性能/容量/完整对局、live model、未授权远程操作/资源/reset/hosted gameplay/cleanup 仍 HOLD。无新的 Owner 决策或技术阻塞从旧历史自动恢复。

恢复时先核验最新 refs、Manager ledger、PR 和实际 Actions/Production，详见 [Session Handover](GPP_SESSION_HANDOVER.md)。GPP 不重复 Manager 普通工程验收；未直接读取本地 raw patch/log 的证据边界见对应 immutable review。
