# WTK Game Product Planner — 当前项目状态

**2026-12-13 12:45 UTC recovery** · 当前事实，不是任务授权。常设 [Guide](GAME_PRODUCT_PLANNER_GUIDE.md)，技术 [ADR-007](GPP_READ_WRITE_ARCHITECTURE.md)，下一步 [Session Handover](GPP_SESSION_HANDOVER.md)。[整理前完整历史状态、实际审核及发布证据](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/docs/GAME_PRODUCT_PLANNER_STATUS.md) 保留所有旧时点记录；不再把历史 snapshot 标为 current。

## 当前交付

| 项目 | 实际状态 / 证据 |
| --- | --- |
| FND-PROOF-01 | **CLOSED / GPP_SHARED_PROOF_ACCEPTED**，[ADR-007 §14](https://github.com/dmoneyUK/three-kingdoms/blob/21d7e8c30568e0060d3a0e759fcaa2005ad3cef6/docs/GPP_READ_WRITE_ARCHITECTURE.md)，[实际见证](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7668134695)。仅有界 local mechanism，不是生产功能/activation 验收；不重跑 proof。 |
| AI/UX3 阶段授权 | 生效，[Manager exact grant @e5aeb1cd](https://github.com/dmoneyUK/three-kingdoms/blob/e5aeb1cd900640bc602292ce46ae1d749f4e324b/docs/AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13) 是唯一范围/依赖/额度来源；含 BASE A/B/C、READ-A、PORT-01A/B/C、UX WP2-A 及条件性完整 A05 fixture cone，无新增额度。 |
| BASE-01A | **MANAGER_ACCEPTED / MAIN_MERGED / PRODUCTION_CD_PASS (inactive schema)**。material [852a0582](https://github.com/dmoneyUK/three-kingdoms/commit/852a0582ae273d5fd2bcaed55e82a3b3cdfb1c68)；[APC-000057](https://github.com/dmoneyUK/three-kingdoms/blob/ad1f7352231f5c97fa82740fd40eb1bc529e50e8/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000057) independent acceptance；[Staging 49087542269](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49087542269) 5/5, 0016 applied, Worker 65830519-50bc-4ef2-a86e-7183a808a92a, exact source/100% traffic/final readback；[PR #20](https://github.com/dmoneyUK/three-kingdoms/pull/20) four files, merged 09:56:51 UTC; PR checks [49091443804](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49091443804) PASS (API retry history in APC-000059). Main/Production receipt below. No protected activation or Owner product acceptance. |
| BASE-01B | **BLOCKED / MANAGER_REVIEW_REQUIRED**。[APC-000060–063](https://github.com/dmoneyUK/three-kingdoms/blob/ad1f7352231f5c97fa82740fd40eb1bc529e50e8/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000060), [material 60ef4883](https://github.com/dmoneyUK/three-kingdoms/commit/60ef4883c1523fa9a286c4261d18bf52935c19ef), [Agent Handover at c3b2c0c6](https://github.com/dmoneyUK/three-kingdoms/blob/c3b2c0c6a49995429a3443b4e1cde8bbdea76068/AI_PLAYER_HANDOVER.md). Nine-file candidate on review ref; Agent reports focused real-D1 API 34/34, build/lint/diff PASS; Fast 1388/1389 (unchanged UX3 test OOM, Node 26.3); exact-source Actions/Staging NOT RUN. [Architect clarification and mutable plan-alias concern](https://github.com/dmoneyUK/three-kingdoms/blob/12e35fe121449f2f10c67f3a7f87d37250078402/docs/AI_PLAYER_ARCHITECT_SESSION_HANDOVER.md): existing grant permits normal inactive CI/CD, no manual remote operation or new migration; Manager resolves release wording, equivalent Node 22.13.0 test profile and immutable digest/pre-batch fence concern under F1.17. No new shared architecture decision or GPP engineering approval. |
| 后续 AI / UX | 按现有 F1.12/D22.85 exact dependencies，BASE-01A accepted Main dependency met; 01B independent acceptance/Main pending；WP2-A 等 BASE A/B/C、READ-A、PORT-01A/B/C 及适用真实 producer/grant/fixture（包括 A05）。Manager 主导连续执行，无额外 GPP routine approval。 |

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
