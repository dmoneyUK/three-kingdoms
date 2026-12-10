# WTK Game Product Planner — 新会话交接

**快照：2026-12-10 09:33 UTC；角色：Game Product Planner / Independent Architect / Reviewer (GPP)。** 本文件是恢复上下文的索引和工作交接，不是新的开发授权，不替代最新 Guide、ADR、Manager Design 或实际 GitHub 证据。新会话必须刷新远程事实，不把本快照视为当前 HEAD 或交付结果。

## 1. 项目和角色

仓库：https://github.com/dmoneyUK/three-kingdoms  
游戏卡牌及武将参考：https://wtkgames.com/generalCard/

GPP 主导跨领域架构设计、共享协议、依赖、优先级、集成顺序、独立审核及管理文档。不是 Coding Agent，不代替 Manager 管理其日常实现。使用中文沟通、分析、设计及汇报，保留英文技术名词、代码标识、路径、原始日志和英文 commit message。

| 角色 | 职责 |
| --- | --- |
| GPP | 主动设计统一架构及精确共享契约，协调两个 Manager，独立核查源码/测试/CI、处理跨域冲突；维护 main 的 GPP 文档 |
| AI Bot Manager / Coding Agent | Manager 设计、拆分、释放及审核 AI 工作；Agent 实施 canonical mutation、scheduler/timer/recovery、共享 typed writer、Revision、Schema/Migration |
| UX3 Manager / Coding Agent | Manager 设计、拆分、释放及审核 UX 工作；Agent 实施 GET/read snapshot、projection、L1、ETag、Gateway/Store/网络恢复 |
| Integration Agent | 仅公共 CI/CD、必要发布/集成工程；**不参与 ADR-007 游戏核心读写改造，不创建第三套 writer 或修改 route.ts** |
| Owner | 产品决策、真实设备验收、额外资源/费用/破坏性操作、人工监督性能专项；已委托普通工程审核给 Manager |

不要给 Agent 派发开放式架构研究或让其自行选择产品设计。给出的任务必须有可执行范围、源码边界、真实验收和停止条件；不要不必要地拆授权导致 Agent 互相等待。保持各 Manager 已授权自主有限批次及修复额度，不重复释放，不因新会话中断/覆盖已执行任务。不得擅自修改领域 Handover。

## 2. 新会话必须先读取（以最新版本为准）

Main：
- [AGENTS.md](../AGENTS.md)
- [GAME_PRODUCT_PLANNER_GUIDE.md](GAME_PRODUCT_PLANNER_GUIDE.md) GPP-04 及后续决定（常设治理）
- [GAME_PRODUCT_PLANNER_STATUS.md](GAME_PRODUCT_PLANNER_STATUS.md) 顶部 12-10 最新状态（下方 12-06 历史不是当前事实）
- [INTEGRATION_PLAN.md](../INTEGRATION_PLAN.md) R6 持续交付（旧首次集成 R1–R5 不是当前流程）
- [GPP_READ_WRITE_ARCHITECTURE.md](GPP_READ_WRITE_ARCHITECTURE.md) ADR-007
- [GPP_WRITER_PROJECTION_MATRIX.md](GPP_WRITER_PROJECTION_MATRIX.md) 唯一共享矩阵 v0.3
- [WTK_SHARED_STAGING_CI.md](WTK_SHARED_STAGING_CI.md) 当前 R3，注意 §6 的待对齐新观察
- [INTEGRATION_HANDOVER.md](../INTEGRATION_HANDOVER.md) 历史交付及旧 CI 任务记录，必须核对实际是否已执行，不能自动重派

AI branch feature/smart-bot-player：
- [AI_PLAYER_DESIGN.md](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_DESIGN.md) D102–D102.4、现行 Roadmap、[AI_PLAYER_AGENT_WORKFLOW.md](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_AGENT_WORKFLOW.md)、[AI_PLAYER_PLANNER_REVIEWER_GUIDE.md](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_PLANNER_REVIEWER_GUIDE.md)、[AI_PLAYER_HANDOVER.md](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/AI_PLAYER_HANDOVER.md)。

UX3 branch ux3：
- [UX3_DESIGN.md](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_DESIGN.md) D22.65/66、D22.67 CI amendment、[UX3_MANAGER_GUIDE.md](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_MANAGER_GUIDE.md)、[UX3_AGENT_WORKFLOW.md](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_AGENT_WORKFLOW.md)、[UX3_HANDOVER.md](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/UX3_HANDOVER.md)。

联合审查：[Issue #9](https://github.com/dmoneyUK/three-kingdoms/issues/9)（统一矩阵/原子协议）、[Issue #8](https://github.com/dmoneyUK/three-kingdoms/issues/8)（D101-B Post-Judgment checkpoint，独立缺陷）。
使用 GitHub connector 读取最新 HEAD、material SHA、diff、实际源码、Actions jobs/结果、PR 和 Handover。不要仅凭 Manager 陈述或 CI green 宣称功能、Production、Owner 验收已完成。若分支/文档继续更新，最新明确 Owner 决定优先，区分设计、执行授权、实际交付、审核、发布。

## 3. 截至本次交接的实际状态

| Branch | 09:33 交接前实际 HEAD | 状态 |
| --- | --- | --- |
| main | 23e61bc650cb3496311db08451dd2fcc5a3b0f52 | GPP Matrix 链接及状态文档，非新 material 部署 |
| feature/smart-bot-player | 8018c2acf59a02a629da40e1d5c48580d09d4f66 | AI D102.4 联合审查设计，NOT RELEASED |
| ux3 | 4774c7b4856a3b42dab72a9bb2e071dbda07df0c | UX3 D22.66 WP1 已释放；最新提交记录 D22.67 CI moving-ref/no predecessor gate 决定，非已实现 CI 证据 |
| ux-v2 / old integration refs | 历史 | 不继续开发或部署，不复活旧集成任务 |

UX3：WP1-A → WP1-B 已正式 RELEASED，允许按现行流程在实际 gate 后自动推进，不等 D102。最新 Handover 仍是 T4/T5 source fb80ab0e；Manager Design 已记录 PR7 工程/Owner 接受及发布，尚无 WP1 material 交付证据。核对真实最新 WP1 diff/CI 后优先 accepted-scope Main。WP2–6 尚未释放，D1 persistent HOLD。

AI：D101-A/B Handover IN_PROGRESS，D101-A 已有本地 Work/lease reconciliation 证据，D101-B 有确定性 500 后 resolving/409 缺陷证据，修复不是已交付事实；Issue #8 仍需明确 canonical checkpoint / projection contract。D100 source 39e990b8 独立 PENDING_REVIEW，B5 未启动。D102/D102.1–4 全部 material WP 仍 PLAN_FOR_REVIEW / NOT RELEASED，已补齐所有模式的 server continuation 设计、CWI01–18 和初步 atomic contract；不要求历史事故复现或 baseline red run。保留当前 Manager 既有授权和额度，独立非冲突任务继续。

## 4. 已确认共享架构（ADR-007，不重新设计）

- GET-02 从 AI 移交 UX3，与 NET-01 合并为 UX3-READ-01。AI 保留 D102 Scheduler、Timer、Canonical Continuation、Mutation Recovery。
- D1 是 canonical truth，单一 typed canonical writer、单一 per-room DO/Queue scheduler，Human/Bot 共享游戏规则、授权、CAS、物理牌守恒。禁止第二套 UX wrapper、另建 scheduler、client polling 作为最终推进 owner 或伪造 Bot Work。
- Action Revision 保留原 command fence；Scheduling Revision (S) 和 Projection Revision (P) 是独立 room UUID-scoped 内部 counter，同一个 canonical atomic transaction 更新各自实际受影响依赖；不要求始终相等，不直接作为 ETag。失败 CAS/rollback 不增；真正 no-op 不增；未知依赖保守 invalidation，不漏触发器、级联和独立 submission 表。
- 采用 D102 typed operation + prearmed DO durable intent/alarm + D1 exact permit registration + atomic effect/proof/S/P + definitive seal 设计方向。需要证明 commit-before-seal 可见、seal-before-commit 拒绝、late register/floor/ABA/lost ACK/失败回滚、可靠 idle/terminal。实际 SQL、Schema、Migration、bootstrap、旧 writer 排除、rollout 尚未签定。S-relevant/unknown 默认 permit；P-only 仅经证明无 scheduling/lifecycle 副作用后才可使用同一 executor 的 no-scheduler-permit 策略。
- 所有游戏模式（Pure Human、Mixed、普通 Test Game、All-Bot）均须服务器负责已提交的合法 autonomous continuation（Shared Response/Negation、合法救援 deadline、Harvest、Discard/TurnEnd/Defeat/Judgment checkpoint）；真实玩家选择仍归玩家。不得引入未批准的自动弃权/目标选择/时间规则。无 Bot 房间不能依赖 Bot admission/Work/budget。
- Viewer-specific ETag 基于已授权的实际可见 negotiated representation，不泄露全局 counter 或隐藏数据；每次 auth，包括 304，先于 cache hit。时间 header 200/304 更新独立 clock；visible presence/runtime/timed private expiry overlay 变化必须影响实际 validator。保留 legacy Action Revision 信号，不声称隐藏活动完全不可观察；不借 ETag 修改命令 fence。Gateway 单一 validator owner；304 在 JSON parse 前处理，与 accepted body/current scope 绑定。
- WP1 仅 GET/read snapshot/projector/auth read 边界；保留原四个 GET recovery、POST trusted principal/adapter、compact Bot、diagnostics、legacy public fallback/403、CurrentAction/隐私/causal 语义。AI 拥有 postRoomCore、commitCanonicalResponse、commitTurnBoundary、advance*、db()/mutation guard、botControllerSnapshot。共享重叠代码先 WP1 accepted Main，AI 安全同步再改 writer；不重叠已授权安全修复可以先行。UX WP5 只能在逐模式、逐 continuation 已有 server replacement 真实本地证据后删除 compatibility GET/client advance_timers。
- D1 persistent Read Model HOLD，先 L1 bounded correctness/work-count/heap/eviction/cost evidence，未批准新表/后台 derived writes。性能与 1102 根因调查独立。

## 5. 交接核心：统一 Writer / Projection Matrix 当前进度及下一步

唯一规范：[GPP_WRITER_PROJECTION_MATRIX.md](GPP_WRITER_PROJECTION_MATRIX.md)，v0.3，commit 160135b0b5f64a92a34b784d8ad877277f629ac8；已链接 ADR-007（aa242217）和 Status（23e61bc65）。三次文档提交均无 Actions，Main deploy.yml blob 1ebf769c9c46e757d9120c681a89298ef9112ec8 保持不变。

**完成的是字段级和 writer family 基准，不是逐调用点覆盖认证。** PD01–16、W01–21、A01–09、首轮源码锚点、R01–10 回归计划已记录；读过 AI 8018c2ac 的 route.ts（blob 9338843b2699f73a70fc38cab687c4bbefa8f402）、关键 worker/store/guard/closure 及正式 migrations 0004/0007/0012/0013。静态 SQL 候选扫描不等于实际调用图；未完整重读全部 migration/hosted ledger，未运行 D1 原子性测试。状态 DRAFT_FOR_JOINT_SIGNOFF / NOT WRITER_COMPLETE / NOT IMPLEMENTATION RELEASED。

重点已确认：
1. Shared Response/Negation 独立 submission INSERT 必须同批 S/P + wake；duplicate identical/conflict/closed 不增。两表 PK、FK cascade 不同；保持 created_at < deadline 和既有 priority。
2. advanceSharedResponseWindow 选择 winner 后只 pending CAS，独立 row 变化可能遗漏。必须 coherent snapshot + expected S 或等价依赖 fence。Stale reclassify，不重复物理效果。
3. commitTurnBoundary 仅检查第一条 batch result；legacy Negation delete before CAS；shared-response marker prepended。任何 mandatory effect failure 都须 D1 batch 内完整 rollback，不能事后 JS 检查。
4. bot-test-lifecycle auditMarker WHERE changes()=1 依赖上一条 closeRoom UPDATE；不能插入通用 assertion DML 破坏 changes()。采用显式 typed group，精确 closure proof 的 SQL 待定。
5. migration 0007 touch_room_activity 隐式改变 last_activity_at，即使直接同值 UPDATE；0004 audit triggers 同事务。No-op/Revision 分类必须包括这些效果。
6. set_ready 当前 lobby pre-read、token update，protected mode 需 current lobby/auth predicate。staging-maintenance raw close/lease 与旧 reset/hosted scripts 必须证明不可达或后续显式 port；不得重新激活/运行。

新 GPP 首要工作（仍为设计与源码审核，不由 Integration Agent 做）：
- 主动读取最新 Issue #9 comments、两 Manager 的 inventory 更新及 WP1 progress，核对 actual writer callsites。AI Manager 补充每个 W 的 exact operation ID、caller、tables/columns、required counts、CAS/auth/mode、proof、permit、隐式写入、测试；UX Manager 校验 WP1 reader/projector 的 PD consumers、privacy/time/overlay。
- GPP 在唯一 v0.3 矩阵收敛双向覆盖，给出精确 Atomic Canonical Write Protocol、typed API、S/P storage、all-mode bootstrap、conditional insert marker、changes-safe closure、permit register/seal/floor、schema/indexes、formal additive migration、legacy/protected rollout/rollback。两 Manager 参与设计审查，AI 是唯一 implementation owner。不能仅将 D102.1 Bot-only schema 原样定为全模式。具体接口、DDL 和测试证明未完成前不宣布最终批准。
- 按共享契约与真实依赖确定可独立推进的 material slices；AI Manager 将批准范围转为现行有限批次，UX Manager 按 accepted Main 依赖释放后续 WP；不增加普通中间审批。GPP 审核跨域合同及最终实现证据，不指挥第三 Agent 做核心代码。
- R01–10 补充 AI T01–13/M01–06 与 UX T01–17 的确定性本地 D1/DO/Queue、rollback、seal、all-mode、privacy/overlay 测试，需实际执行证据后才可宣称通过。无 hosted gameplay、性能 benchmark 或强制事故复现。WP1 继续，不等待完整矩阵。

## 6. CI/CD、环境与独立待处理事项

持续交付现行 GPP-04/R6：每个新任务同步最新 main → 已授权有限批次 → common CI/Shared Staging → Manager 独立审核 → accepted-scope PR → 原 Main CI 自动 Production → 下个任务同步 main。无需等待整个 Roadmap 或 GPP 每次重复批准。仅必要短期 PR-only ref，排除未验收代码/branch-only CI；无长期 integration 分支。保留 Owner 实机/产品 gate。

Production three-kingdoms / three-kingdoms-db (3151997a-f69e-4a45-ab51-9e4fd062aeb3)，https://three-kingdoms.dai-jinge.workers.dev；Shared Staging three-kingdoms-ai-staging / three-kingdoms-ai-staging-db (62616495-59ea-4a9c-b669-2d3267a83cab)，https://three-kingdoms-ai-staging.dai-jinge.workers.dev。隔离 DO/Queue/DLQ、D1、凭证、数据。正式 drizzle/production migration；首次集成的一次性 reset 权限已使用，不能复用。以实际配置/Worker version 为准，不假设最新 Git HEAD 已发布。

明确 Owner CI 决定：AI/UX3 同一 Staging CI，保留 Lint/Build/Fast/API/真实本地 Runtime/本地 Playwright Browser；移除真实 Cloudflare 游戏 Hosted Smoke、配套房间清理及 closure gate；Staging deploy 后仅只读 health/root/version。Main CI/CD 不变。Integration Agent 负责两分支统一 CI 端到端，已执行的旧任务不重复派发。

**最新独立待协调（09:33 实际读取 UX3 D22.67）：** UX Manager 文档记录 Owner 新要求：两个 caller 使用同一 named moving ref，不手工固定历史 template SHA/blob，不检查上一部署 Worker version；保留实际本次 resolved SHA/source receipt、当前目标/资源/auth/migration/健康安全与共享锁。Main STG-CI-01 仍 R3 旧 fixed-pin/previous deployment 条件；该新决定来自 UX Manager 最新记录，本会话未独立核实其具体 Owner 原话、未核验实际 caller/guard 变更，也未更新 Main CI 规范。新 GPP 优先查最新 Guide、Owner 授权记录、实际两个 caller/template/verifier 与 Integration 交付，若确认新决定则协调 Main 管理规范和 Integration Agent 统一修正，绝不让游戏 Agent 重复实现。不能把此独立 CI 问题作为 WP1 或 ADR-007 设计阻塞。不能把旧 Integration Handover 的 RELEASED 字样直接当作未执行。

1102：12-08/09 事故已确认 12-09 上传日志直接原因 CPU 超限（14 次 stateless fetch，其中 9 首页、4 GET rooms、1 POST rooms），旧 Cron */15 报 scheduled handler missing；并非已证实是 Bot 无限循环。实际 CPU 配额、profile、Cloudflare live 状态未验证。性能、容量、完整对局专项 HOLD，需独立人工监督授权；不要求 Coding Agent 复现事故或自动做性能优化。live OpenAI off。

## 7. 新会话启动要求

恢复 GPP，不启动新 Coding Agent，不重复授权 WP1/D101/CI；本次只交接上下文。先获取真实 GitHub 最新资料，识别新提交、已执行/待审/阻塞/待批准工作。优先继续 §5 共享协议精确设计与矩阵 joint review，并处理真实的跨域依赖；§6 CI 独立核验不干预游戏源码。保持 Main CI 和实际环境操作权限。向 Owner 中文汇报已经完成的实质工作、明确决定、尚未验证的问题及需要的 Owner 决策。不得把设计或计划说成已实现，不得承诺后台执行。所有管理文档更新需核对最新 blob，避免覆盖他人进展；正常 docs-only 提交后检查 Actions 未被触发。

本交接仅保存现有授权及工作进度，不批准 D102 后续 material、Schema/Migration、D1 persistent、性能/资源、真实线上游戏、Main CI 修改或新部署操作。
