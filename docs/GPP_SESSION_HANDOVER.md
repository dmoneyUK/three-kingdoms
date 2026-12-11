# WTK GPP — 新会话工作交接（2026-12-11，F1 shared review completed）

**当前状态：P0 CLOSED / F1_SHARED_DIRECTION_ACCEPTED / CHANGES_REQUESTED / MATERIAL_HOLD.** 唯一共享裁决在 [ADR-007 §10](GPP_READ_WRITE_ARCHITECTURE.md#10-f1-shared-foundation--gpp-independent-disposition-2026-12-11-current)。上一版 [ecd92ce5](https://github.com/dmoneyUK/three-kingdoms/blob/ecd92ce57a824fca1ddef15af2f7cc53bd5fa59c/docs/GPP_SESSION_HANDOVER.md) 保留全部 P0 详细证据及历史审查问题。本文不是 Agent 实施授权。

## 1. 角色和权威

最新 Owner 分工（AI F1.8 / AI Architect session handover；UX D22.79）优先于旧 Guide 的 Manager-as-Architect 措辞。GPP 只负责跨域共享架构、接口、产品约束、依赖、实际 Main CI/CD 核验，不写领域 SQL/DDL/operation/state machine、组件或具体 Agent task，不重复领域工程验收。AI Architect 负责 writer/schema/permit/DO/continuation 全部详细设计；UX3 Architect 负责 read/snapshot/cache/HTTP/Gateway/clock/instance 全部详细设计；Architect 返回完整有限 Design 和可复制指令给 Owner，不直接派发或管理 Agent。Owner 许可后交相应 Manager 发布 TASK_AVAILABLE、ACK/DELIVERED、工程验收和 accepted-scope PR。Coding Agent 实施且独占自己 Handover。Owner 控制 material、额度、实机及迁移/资源授权。GPP 不修改领域自有文档。

## 2. 新会话入口

刷新三分支实际 HEAD、PR/Actions、最新 Issue9/14；读 Main [Guide](GAME_PRODUCT_PLANNER_GUIDE.md)、[Status](GAME_PRODUCT_PLANNER_STATUS.md)、[ADR-007 §8–10](GPP_READ_WRITE_ARCHITECTURE.md)、[Matrix §9.2](GPP_WRITER_PROJECTION_MATRIX.md)、R7/AGENTS。优先 §10 与本交接。旧 v0.6–0.8 literal SQL/DDL/registry 仅未验证候选，SQLite PASS 已撤回。AI [Design §7 F1.1–8 at 6a97e55a](https://github.com/dmoneyUK/three-kingdoms/blob/6a97e55a60e23a87ece67a64c5778adf6fe20e97/docs/AI_PLAYER_DESIGN.md)、[AI Architect handover](https://github.com/dmoneyUK/three-kingdoms/blob/6a97e55a60e23a87ece67a64c5778adf6fe20e97/docs/AI_PLAYER_ARCHITECT_SESSION_HANDOVER.md)、[Issue9](https://github.com/dmoneyUK/three-kingdoms/issues/9); UX3 [D22.79 and ledger at b56fbaa5](https://github.com/dmoneyUK/three-kingdoms/blob/b56fbaa5a89bf4eb1d8072fb5fb91023d599cff1/docs/UX3_DESIGN.md)、Issue14。若 Architect 已经交付后继设计，直接核对实际变化，不重发指令。

## 3. 当前核实状态

| Branch | HEAD before GPP docs | State |
| --- | --- | --- |
| main | ecd92ce57a824fca1ddef15af2f7cc53bd5fa59c | P0 material published, docs-only tip |
| feature/smart-bot-player | 6a97e55a60e23a87ece67a64c5778adf6fe20e97 | A1 closed; Architect F1 correction pending |
| ux3 | b56fbaa5a89bf4eb1d8072fb5fb91023d599cff1 | U1/U2 closed; F1 actual read delta pending |

AI ahead132/behind8, UX ahead108/behind6 vs pre-review Main. A1 four source/test blobs plus route/read-snapshot identical AI/Main; UX branch-side only own Design. Normal sync at next authorized unit; no standalone sync. A1 [PR16](https://github.com/dmoneyUK/three-kingdoms/pull/16) merge51c44968, [Main push48834141674](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48834141674) four jobs independently PASS, actual deploy job150161777418 NOOP migration, Worker c88dd6a4-5fa9-4399-b06b-1b06f3d20442 at17:25 UTC, production health PASS. U1/U2 PR15 merge2cd55b64 / 48826555458 Production PASS; PR17 docs-only. Issue14 ACK/DELIVERED and D22.79 Manager acceptance confirmed; no repeated task. D100/D101/PR13, WP1/PR7/FE19, INT-COMMON-01/STG-CI-01 CLOSED. Stage2 Owner device separate. Deployment-time evidence, not direct current Cloudflare read. Hosted NOT_RUN_BY_POLICY.

## 4. F1 review disposition and immediate design work

GPP review completed in [ADR-007 §10](GPP_READ_WRITE_ARCHITECTURE.md#10-f1-shared-foundation--gpp-independent-disposition-2026-12-11-current), not WRITER_COMPLETE or material release. Selected UUID/protocol typed writer, separate control/permit/scratch candidate, atomic D1 effect+S/P+receipt, DO prearm/seal/coveredS/ACK, P-only read and all-mode owner direction accepted. Seven binding dispositions in §10.1. Actual correction: durable no_effect vs rollback/unknown distinction, bounded all unresolved allocation + safe reclamation/anti-replay, current coverage vs ACK, atomic bootstrap/invalid control, W19 member authority, old/in-flight writer fence. AI Architect completes technical details and code-ready FND-PROOF-01. UX3 Architect targeted delta only: current grant/UUID/protocol/P/snapshot/overlay/bypass and accepted WP2–4 dependencies; no repeated inventory or second schema/cache/Gateway. Issue9 last observed comment7623429481 at review; no newer UX delta. Owner forwards the two design instructions (parallel), not Manager dispatch. No new coding instruction now.

## 5. Next execution order

1. Read actual Architect updates; reconcile only concrete cross-domain contradictions against ADR §10. Do not repeat F1 selection review or W01–21/PD/clock inventory. Detailed design corrections remain Architect-owned. No extra routine GPP gate for conforming design.
2. Code-ready FND-PROOF-01 + explicit Owner local material authority -> Owner forwards to AI Manager -> normal bounded dispatch/independent acceptance. Real local D1/DO proof is output, not precondition to own run. Local-only candidate schema and proof per ADR §10.2; no remote migration. GPP reviews actual shared proof before inactive rollout.
3. Separately authorized additive inactive formal migration/foundation, bounded writer-port scopes and Main accepted PRs. UX actual WP2 after accepted read-control and required writer capability, not all D102. WP3 mounts existing U2; WP4 reuses U1 + approved wire/clock; no protected optimization before applicable writer coverage/fleet/activation evidence. All-mode continuation and path-specific WP5 retirement, then WP6 integration. No downgrade of protected rooms.
4. D102-R02/B5 retain existing gates; Stage2 Owner device separate. Integration standby only actual shared issue; no repeated CI/branch sync. GPP maintains own Status/ADR/Matrix/Handover, not domain records.
5. No hosted gameplay/cleanup, remote migration/reset/resources, persistent D1 read model, performance/capacity/full-match/live model or new allowance. No actual local WTK tests by GPP. Distinguish design approval, material authorization, engineering acceptance, protected activation and Production evidence.

**新会话启动：** “你是 WTK GPP。读 Main 最新 GPP_SESSION_HANDOVER、Guide、Status、ADR-007 §10 及 Matrix §9.2，核对实际三分支与 Issue9/14、AI F1 最新修订、UX3 F1 delta。F1 选型审核已完成；只处理真实 Architect 修正与下一阶段 FND-PROOF-01 的设计/Owner 本地授权/验收边界，不重复 A1/U1/U2、F1 选型、Inventory 或领域实现设计。仅实际需要时给 Owner 可复制角色指令并维护 GPP 文件。”
