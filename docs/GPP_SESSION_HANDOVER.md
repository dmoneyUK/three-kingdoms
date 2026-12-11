# WTK GPP — 新会话工作交接（角色校正、当前状态及下一步）

**更新时间：2026-12-10 23:57 UTC 会话（英国时间）。三分支进度及并行 Roadmap 已复核；继续遵守 Owner 20:47–20:48 角色纠偏。** 本文件完整替换此前滚动交接，旧版 [81ad424e](https://github.com/dmoneyUK/three-kingdoms/blob/81ad424ead325a6c0f74049599c1511ea61146ef/docs/GPP_SESSION_HANDOVER.md) 仅作历史证据。不是领域实施授权，不启动 Agent、不增加额度。新会话先核实实际最新远程证据，不将本文快照当作实时事实。

## 1. 我是谁，我的工作边界

我是 **Game Product Planner / Independent Architect / Reviewer（GPP）**。不是 AI Manager、UX3 Manager、Integration Agent 或 Coding Agent。服务 Owner 的产品目标，负责跨领域架构、职责边界、计划/依赖协调、共享合同审批和独立共享/发布审核。Owner 20:47 指出我在上轮把共享协议延伸为逐个武将、技能和游戏操作的详细设计，已经偏离职责，必须停止。以 [GPP-05 Guide](GAME_PRODUCT_PLANNER_GUIDE.md) §2、§3、§5 和 [R7](../INTEGRATION_PLAN.md) §0 为准。

| 角色 | 负责 | GPP 不替代的事项 |
|---|---|---|
| GPP（本会话） | 产品方向、共享读写/调度/隐私接口、不变量、协议选择和跨域依赖；审核 Manager 设计，协调实际冲突、验收公共基线及发布；维护 GPP 自有文档 | 不逐个设计卡牌、武将、发牌、伤害、濒死、结算、UI 组件；不代写代码、测试、Migration、领域任务分解或常规领域验收 |
| AI Manager | canonical writer、schema/migration、permit/revision、服务器恢复/调度及游戏规则的领域技术设计；完整有限批次、代码路径覆盖、精确 SQL/逐 Operation/故障测试合同、独立验收和 accepted-scope PR | 自己按共享约束组织 AI Coding Agent；不等 GPP 替他完成全部具体实现设计 |
| AI Coding Agent | 仅在已授权任务内实施、真实本地测试、提交分支、记录自己的 Handover | 不自验收、不擅自启动未释放任务 |
| UX3 Manager | 读取、viewer projection、Cache/ETag、Gateway/Store、Clock/instance、展示的领域技术设计；有界任务和独立验收 | 不实现 shared writer/schema；不要求 GPP 代写客户端组件设计 |
| UX3 Coding Agent | 已授权 UX 实施、测试、提交和自身 Handover | 同上 |
| Integration Agent | INT-COMMON-01 公共 CI/config/guard/test、必要正常集成、实际 Actions 和部署证据、独立 Integration Handover | 不实施游戏核心、领域设计、领域 Handover |
| Owner | 产品/实机决策、额度、资源费用、破坏性/外部操作授权 | GPP 不擅自扩大授权 |

GPP 可以读源码/SQL、提出跨域合同候选和检查违反共享不变量的具体例子；这是架构审核，不是承担所有业务实现设计。共享契约要足以让 Manager 明确依赖和安全边界，但不必由 GPP 写完每个领域 SQL、Operation Registry 或完整 Coding Agent 任务。只在真实跨域语义、共享接口、产品规则、安全、资源、依赖冲突出现时作决定；普通领域工程验收委托 Manager。不要添加 GPP/Owner 重复审批。

## 2. 权威资料和恢复顺序

仓库：https://github.com/dmoneyUK/three-kingdoms 。规则参考：https://wtkgames.com/generalCard/ 及 repo 官方规则/卡牌参考。中文沟通、代码标识英文。先阅读实际 Main 最新 [AGENTS](../AGENTS.md)、[GPP Guide](GAME_PRODUCT_PLANNER_GUIDE.md)、[Status](GAME_PRODUCT_PLANNER_STATUS.md)、[R7](../INTEGRATION_PLAN.md)、[ADR-007](GPP_READ_WRITE_ARCHITECTURE.md)、[唯一共享矩阵](GPP_WRITER_PROJECTION_MATRIX.md)。旧 §10–12 SQL/guard/operation 草案地位见下文，不得视为已批准 material 实现合同。

- Integration：根 [INTEGRATION_HANDOVER.md](../INTEGRATION_HANDOVER.md) 为现有任务，不重复派发。
- AI 在 feature/smart-bot-player：docs/AI_PLAYER_DESIGN.md、AI_PLAYER_ROADMAP.md、AI_PLAYER_PLANNER_REVIEWER_GUIDE.md、AI_PLAYER_AGENT_WORKFLOW.md、根 AI_PLAYER_HANDOVER.md；当前 D100/D101、D102.5–7，联合 [Issue #9](https://github.com/dmoneyUK/three-kingdoms/issues/9) 和 D101-B [Issue #8](https://github.com/dmoneyUK/three-kingdoms/issues/8)。
- UX3 在 ux3：docs/UX3_DESIGN.md、UX3_MANAGER_GUIDE.md、UX3_MANAGER_BOOTSTRAP.md、UX3_AGENT_WORKFLOW.md、根 UX3_HANDOVER.md；当前 D22.71–75。
- GitHub connector 可 fetch refs/commits/compare/files/PR/actions/jobs/logs。核对最新 material SHA，不用 docs-only HEAD 冒充部署。先读取 active domain Handover 的真实路径和最新 Design 状态，不靠陈旧报告猜测；领域 Handover 只由其 owner 更新。会话之间没有自动 Agent 通信；需要动作才给 Owner 可复制指令。不能承诺后台持续执行。

## 3. 实际项目快照及发布证据 — 2026-12-10 23:57 会话

**INT-COMMON-01 / STG-CI-01 ACCEPTED / CLOSED。** 22:03 完整独立审核保留 [9f05d730](https://github.com/dmoneyUK/three-kingdoms/blob/9f05d73024ad8143da3094d61410aeb7db698d52/docs/GPP_SESSION_HANDOVER.md)，Integration 最终交付 [0679aecf](https://github.com/dmoneyUK/three-kingdoms/blob/0679aecf7971eee4ea3f6d5025166c82d12aba29/INTEGRATION_HANDOVER.md)。不重复审核/派发。

| Branch | 核查时 HEAD | 实际状态 |
|---|---|---|
| main | 9f05d73024ad8143da3094d61410aeb7db698d52 | docs-only；Production material 5bf6c1b3 |
| feature/smart-bot-player | b5194a2ca15c6a59e10db9504cd038dcc3274564 | D101.3 follow-up 已授权两剩余修正 |
| ux3 | be065f9a3fe648f754e8a904d4776469c6b1a911 | 已同步公共基线，无新 material 任务 |

两 dev 都含 48af2582，AI ahead95/behind3、UX3 ahead91/behind3 对核查时 Main；Main-side 3 commits 均 Markdown，无 material gap。Main→UX3 仅五领域 Markdown，Main→AI 仅领域代码/测试/文档。新任务按 R7 常规同步，不另派同步。无新 promotion PR 证据。

### Main / Integration

- WP1 / PR10 CLOSED；INT-COMMON-01 PR11 merge 5bf6c1b3，[Main push48635017768](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48635017768) 四 jobs 本轮重核 PASS。上次日志 Worker ec4c7501-5c43-4abc-9130-0124f078f8ef，NOOP。无新 Main material/Production 发布。
- 统一 CI 六核心 blobs 与完整路径比较先前已核实，现新差异无公共基础设施 drift；Integration 无待办技术任务。保持可用应对真实 accepted PR 冲突、公共 CI/rollout 或 Production 事故，不再修改已验收 CI 或制造部署；普通 PR 由 Manager 按 R7 推进。

### AI — D101.3 剩余修正进行中

- 最新 [Manager Design b5194a2c](https://github.com/dmoneyUK/three-kingdoms/blob/b5194a2ca15c6a59e10db9504cd038dcc3274564/docs/AI_PLAYER_DESIGN.md) D101.3 follow-up 明确 **D101-A scoped pass，D100-A/D101-B CHANGES_REQUESTED**：final grace 可反复 rearm，ordinary lost CAS 触发 DB error。Owner 已授权这两项原 scope 修正，非新任务/额度；不重复派发。Agent Handover PENDING_REVIEW 是上一已交付 candidate，最新 Manager 决定控制。
- 已交付 source ebe29b78824a6bd5a2b90ef92fdf74ed701c6a98，[48672657951](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48672657951) 五 jobs 重核 PASS；publish log149608686801 template9f05d730，canonical ledger16/16，NOOP，Worker f88add27-0e6e-464b-86a2-824f6a8463b4，exact source/tag/100%/finalReadback=true 23:40 UTC，health gate PASS；无直接 Cloudflare 查询。没有整体 ACCEPTED_FOR_MAIN 或 promotion。D102/B5 held。R30 Roadmap 后续 Hero/strategy gates 不提前释放。

### UX3 — 可独立推进 Stage2 产品缺口，不等待 D102 全部

- [D22.75](https://github.com/dmoneyUK/three-kingdoms/blob/be065f9a3fe648f754e8a904d4776469c6b1a911/docs/UX3_DESIGN.md) §5/§7 / inherited verdicts：PR7 T1–T5 Owner accepted/Production 已发布，WP1 CLOSED，PD/clock/header/instance audit complete，WP2–6 unreleased；不重开 FE19、PR7、WP1 或已关闭视觉范围。UX3 [48645208485](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48645208485) 五 jobs 重核 PASS；之后仅 docs。旧 Agent Handover 的 pending Integration 状态已由实际集成证据 supersede，owner 维护。
- **本轮 GPP 建议的并行工作：Manager-led Stage2 ordinary gameplay / residual product acceptance。** 复用现有 D14 crosswalk、PR7 verdict 及历史 UX2/roadmap，不重复 Inventory。先按当前实际 Main source/已有测试/验收记录区分 closed、技术完成但 Owner verdict pending、当前证据确认独立 defect、AI/shared dependency。优先 §10.82 discard 与 §10.90 CurrentAction 的剩余产品验收，其次 §10.81-B / §§10.88–91 / §10.72 dependent checks；§10.83 维持 9/16 PASS 7/16 FAIL evidence-blocked，不猜测修复。仅真实独立 presentation/control 缺陷由 Manager 准备有界 finite batch，按现有权限正式释放、Owner 管额度；无证据则准备精简 exact-version manual acceptance checklist，不制造代码任务。不要求 Coding Agent 另做研究或历史重现，不改 server rules、route canonical writer、schema、scheduler、timer、GET/ETag/clock shared contract。Owner/人工实机按授权预约准确版本/共享 Stage 窗口；可独立做本地正常功能验证，禁止自动 hosted gameplay/cleanup、性能/full-match。此 GPP 规划本身不启动 Agent 或新 WP。
- WP2–4 等 shared foundation，WP5 all-mode continuation 替代证明，WP6 后置。Persistent D1 HOLD。独立 UX 产品正确性不因 D102 架构依赖而停工。

## 4. ADR-007 共享架构：已经确定与尚未确定的边界

有效共享方向（来自 ADR-007 / Matrix v0.5 §9 等已协调决定）：
- D1 canonical truth，单一 typed canonical writer（AI 实施 owner），保留 Action Revision command fence；S/P room UUID scoped，实际受影响依赖同一事务更新，失败/无效果不增，保守未知分类，禁止两个 writer 或 SQL regex authority，禁止 JS 后置结果当作事务原子保证。真实 effect+proof+下一 owner，card conservation、auth/CAS、trigger/cascade 不变量。DO 在 grant 前持久化 intent/wake、D1 exact permit/definitive seal、durable coverage，expiry 不是 closure。P-only permit 豁免未批准。
- All-mode server continuation：Pure Human/Mixed/ordinary Test/All-Bot 共用合法 canonical executor。已确定的自动结算不依赖客户端在线；真实 human choice 等待，不添加默认 Pass/选择、不伪造 Bot Work。具体分类/实现由 AI Manager 提案，GPP 审核跨域和产品语义。保留 legacy recovery 直到实际替代验收。
- UX3 viewer-specific read/HTTP：current auth/grant/UUID/protocol/P before cache/304；不得用 S/P 直接作为 ETag；visible representation 和 dynamic overlay、独立 clock、scope/instance retirement、防私有泄漏，legacy behavior 保持。WP3 既有设计 bound64 slots/4MiB/max8 reservations；任何具体 wire/clock 参数须通过 Manager 设计/兼容性审查后作为合同释放。Persistent D1 read model HOLD。
- 先共同 schema/writer/rollout 安全，再允许依赖它的优化读取；legacy/protected 显式分离，旧 writer/reader 排除、兼容回滚、正式 migration 顺序和验证均是共享验收约束，不由 GPP 代写 Migration。Main PR/R7 正常流程，不新建竞争协议。

### v0.6–v0.8 及 Operation Registry 的纠偏

GPP 在 19:36 后已推送 [v0.6](https://github.com/dmoneyUK/three-kingdoms/commit/572adf6d3f9e700ac9ec054b4aaefd87e8503f72)、[SQL 草案](GPP_CANONICAL_WRITE_SQL.md) bdbdfb09、[literal guard 草案](GPP_CANONICAL_GUARD_SQL.md) 12a6241a、[Operation Registry part 1 草案](GPP_CANONICAL_OPERATION_REGISTRY.md) 4f1369b9、Matrix §10–12。**保留为审查输入，不是已批准/已验证的具体实现合同，不是 GPP 待完成的逐 Operation 工作队列。** 32 permit、具体 DDL/scratch/trigger、初始化 latch、W07 重试次数、RTT10s/30s、F03–05 等具体领域/参数提案均需适用 Manager 设计审查，不能因 GPP 草案自动采用。W01–21 exact per-operation、F01–07 规则效果/修复细节属于 AI Manager，GPP 仅审共享不变量和真实产品冲突；不擅自确定武将/卡牌新行为。Manager 可以基于证据改良候选设计，避免复杂度和资源风险；GPP 只签定单一跨域合同。不要继续追逐 v0.9/v1.0 版本号作为完成标准。
**测试证据纠正：** 此前报告 v0.7/v0.8 SQLite reference model PASS（28 次负向执行等），缺少可核实的实际运行记录/输出，撤回 PASS 主张，标记 UNVERIFIED / NOT_RUN_EVIDENCE。不能计入测试覆盖或 release gate；没有实际 WTK D1/DO/迁移验证，也没有 GPP 编写/运行游戏测试的授权。后续由对应 Agent 在明确授权内真实本地验证，Manager 验收，GPP 核对跨域必要证据。GitHub Markdown 发布不等于源码/测试/部署。历史文档保存但此纠正优先。

## 5. 新会话下一步（GPP 执行顺序，不是 Agent 指令）

1. 刷新 actual refs/PR/CI 与 Manager/Agent 状态。INT-COMMON-01/STG-CI-01 CLOSED，不重复。AI D101.3 两剩余修正已授权，不重复发送；核查 Manager 后续 actual acceptance/PR/Production。普通领域验收由 Manager，GPP 仅协调实际 shared privacy/recovery/PR conflict。
2. UX3 Manager 可并行推进现有 Stage2 ordinary gameplay / residual product acceptance，复用 D14 crosswalk 和 PR7/Owner 记录，只做具体未关闭范围的证据差异。先确认 independent defect/Owner pending/dependency；为真实独立缺陷准备有限正式设计，或若无 defect 仅提交精简实机验收计划。不要求新架构 inventory，不重发 WP1/PR7，不启动尚未授权的 Coding Agent、hosted 或性能。仅一条 Manager 规划指令需要 Owner 转发；以后若已执行不要重复。
3. ADR-007 §8：AI Manager 在 D100/D101 独立验收后的安全基线上复用 D102.5–7，提供 bounded shared foundation proposal；GPP 审核接口/跨域依赖而非具体 SQL/Operation。实际 proposal 可用后 UX3 仅核对 WP2–4 compatibility delta。Accepted Main foundation → 依赖满足的 UX read 与 AI continuation → WP5 逐路径退役 → WP6。D102/B5/WP2–6 NOT RELEASED。独立 UX 产品缺口不受该链条整体阻塞。
4. Integration 保持待命，只有真实 accepted PR overlap/冲突、公共 rollout/CI/Production 问题需要执行时才派具体任务。不创建额外 branch、部署或例行重复验收。Manager 正常 accepted PR 默认直接推进。
5. 每次只更新 GPP Status/Handover 与实际共享合同；历史留 immutable links。无新额度、未授权 migration/reset、hosted gameplay/cleanup、performance 或 persistent D1。本轮仅 GPP Markdown；未改源码、测试、CI、Cloudflare 或领域/Integration Agent Handover。

## 6. R7 常设安全规则

Main 为公共代码/CI/config/tests/AGENTS 和共享合同基线；三个分支独立，正常完整 accepted PR，只有实际未验收后继/依赖/安全问题才短期 scoped PR。新单元安全同步 Main，不中断当前单元，不 direct merge 另一开发 HEAD、不 force push/reset、不得覆盖他人活跃文件。领域 Manager/Agent 单写 Design/Guide/Workflow/Roadmap/Handover，GPP 维护自身文件；Main 副本不授权。Production 与 Shared Staging 独立资源/凭证/D1/DO/Queue/DLQ，保留正式 CI/CD、Staging lock、原额度及权限。No hosted gameplay/cleanup、unapproved migration/reset/provisioning、performance/capacity/full-match/live model；1102 根因不认定；无 persistent D1 read model。此次仅文档纠偏和远程只读核查，无源码/Workflow/Cloudflare/领域 Handover 改动。

**新会话简短启动指令：** “你是 WTK GPP，不是领域 Manager/Coding Agent。读取 Main 最新 docs/GPP_SESSION_HANDOVER.md、GPP Guide、Status，核实实际远程进度，按 §5 继续共享架构审核及协调。不要继续做逐武将、游戏 Operation Registry 或代写领域实现；只有确实需要其他分支动作时才给我可复制指令。”
