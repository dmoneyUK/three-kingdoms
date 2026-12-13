# WTK Game Product Planner — 当前项目状态

**2026-12-13 09:05 UTC recovery** · 当前事实，不是任务授权。常设 [Guide](GAME_PRODUCT_PLANNER_GUIDE.md)，技术 [ADR-007](GPP_READ_WRITE_ARCHITECTURE.md)，下一步 [Session Handover](GPP_SESSION_HANDOVER.md)。[整理前完整历史状态、实际审核及发布证据](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/docs/GAME_PRODUCT_PLANNER_STATUS.md) 保留所有旧时点记录；不再把历史 snapshot 标为 current。

## 当前交付

| 项目 | 实际状态 / 证据 |
| --- | --- |
| FND-PROOF-01 | **CLOSED / GPP_SHARED_PROOF_ACCEPTED**，[ADR-007 §14](https://github.com/dmoneyUK/three-kingdoms/blob/21d7e8c30568e0060d3a0e759fcaa2005ad3cef6/docs/GPP_READ_WRITE_ARCHITECTURE.md)，[实际见证](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7668134695)。仅有界 local mechanism，不是生产功能/activation 验收；不重跑 proof。 |
| AI/UX3 阶段授权 | 生效，[Manager exact grant @e5aeb1cd](https://github.com/dmoneyUK/three-kingdoms/blob/e5aeb1cd900640bc602292ce46ae1d749f4e324b/docs/AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13) 是唯一范围/依赖/额度来源；含 BASE A/B/C、READ-A、PORT-01A/B/C、UX WP2-A 及条件性完整 A05 fixture cone，无新增额度。 |
| BASE-01A | **STAGING_PASS / Manager review & Main pending at observation**。material [852a0582](https://github.com/dmoneyUK/three-kingdoms/commit/852a0582ae273d5fd2bcaed55e82a3b3cdfb1c68)，[Actions 49087542269](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49087542269) 最新 attempt 5/5 success；0016 正式 additive migration 在 Staging applied，Worker 65830519-50bc-4ef2-a86e-7183a808a92a，exact source/100% traffic/final readback，09:00:50 UTC。APC-000056 的 per-SHA migration BLOCKED 已被实际结果解除；不重授权/重跑该历史阻塞。 |
| 后续 AI / UX | 按现有 F1.12/D22.85 exact dependencies，BASE-01B 等 01A accepted Main；WP2-A 等 BASE A/B/C、READ-A、PORT-01A/B/C 及适用真实 producer/grant/fixture（包括 A05）。Manager 主导连续执行，无额外 GPP routine approval。 |

## 已关闭事项及最近正式发布

| 关闭范围 | 证据入口 |
| --- | --- |
| 首次集成、FE-19、PR7 T1–T5、WP1 | [历史验收及 release ledger](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/docs/GAME_PRODUCT_PLANNER_STATUS.md)；WP1 PR10；不重复派发。 |
| INT-COMMON-01 / STG-CI-01 | [Integration final handover @0679aecf](https://github.com/dmoneyUK/three-kingdoms/blob/0679aecf7971eee4ea3f6d5025166c82d12aba29/INTEGRATION_HANDOVER.md)，CLOSED。保留现有 CI 规范，无新 CI 改造任务。 |
| D100/D101 | PR13 merged c560ac30；[Main CI 48762399050](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48762399050) PASS，Owner targeted device 已记录。 |
| P0 A1/U1/U2 | CLOSED，PR15/16；[PR15 Main 48826555458](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48826555458)，[PR16 Main 48834141674](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48834141674)。 |
| 最后已核验 Production material | 51c44968e7fc1b1ff17d07da8bc74efd5d5deb60 / PR16，Main CI PASS，NOOP migration，Worker c88dd6a4-5fa9-4399-b06b-1b06f3d20442。为历史实际部署 receipt，不是当前 Cloudflare live query。BASE-01A 未确认 Main/Production。 |

## 仍适用的独立 gate

- Stage2 Owner 实机验收独立；D102-R02/B5、W20 actual consumer/fencing、WP5 按路径替代及 WP6 integrated proof、protected admission/fleet/rollback 等按权威设计及实际授权，不从 inactive deployment 推断 activation。
- D1 persistent read model、性能/容量/完整对局、live model、未授权远程操作/资源/reset/hosted gameplay/cleanup 仍 HOLD。无新的 Owner 决策或技术阻塞从旧历史自动恢复。

恢复时先核验最新 refs、Manager ledger、PR 和实际 Actions/Production，详见 [Session Handover](GPP_SESSION_HANDOVER.md)。GPP 不重复 Manager 普通工程验收；未直接读取本地 raw patch/log 的证据边界见对应 immutable review。
