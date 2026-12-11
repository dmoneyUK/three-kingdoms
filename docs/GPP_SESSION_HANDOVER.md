# WTK GPP — 新会话工作交接（角色校正、当前状态及下一步）

**更新时间：2026-12-11 13:57 UTC 会话（英国时间）。ADR-007 双分支并行实施规划已更新；继续遵守 GPP 角色边界。** 本文件完整替换此前滚动交接，旧版 [81ad424e](https://github.com/dmoneyUK/three-kingdoms/blob/81ad424ead325a6c0f74049599c1511ea61146ef/docs/GPP_SESSION_HANDOVER.md) 仅作历史证据。不是领域实施授权，不启动 Agent、不增加额度。新会话先核实实际最新远程证据，不将本文快照当作实时事实。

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

## 3. 实际项目快照 — 2026-12-11 13:57 会话

**当前执行路线：[ADR-007 §9](GPP_READ_WRITE_ARCHITECTURE.md#9-gpp-adr-007-execution-decomposition--2026-12-11-current-roadmap)，GPP 已批准有界架构切片，Manager 正式任务与 Owner material authority 尚需落实。** 上次快照留 [b73a7071](https://github.com/dmoneyUK/three-kingdoms/blob/b73a7071b1a42a25a659e71193f25ff60973e51c/docs/GPP_SESSION_HANDOVER.md)。INT-COMMON-01 / STG-CI-01 CLOSED。

| Branch | 核查时 HEAD | 状态 |
|---|---|---|
| main | c560ac30a3c7249fb0f5cf44fbc2300f30176cd2 | PR13 已合并 D100/D101；Production 已发布 |
| feature/smart-bot-player | 2ee32f94cad1ab923fb20b42fa48210717c34268 | D100/D101 accepted，D102 等分批释放 |
| ux3 | bb15ec7932606b63008ac81c9e57a4667d76cf37 | 已同步 Main；Stage2 Manager review 完成，无新 defect；WP1 closed |

- AI Design D101.3 最新独立决定 accepts 8daf7567，记录 Owner targeted device PASS；[PR #13](https://github.com/dmoneyUK/three-kingdoms/pull/13) merged c560ac30，[Main run48762399050](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48762399050) 四 jobs PASS，log Worker 4719e4c8-2bd3-4e41-81be-a25ba1b0c3b1、NOOP。不因旧 Agent Handover PENDING_REVIEW 重发 D100/D101。AI 对 Main ahead111/behind3，merge base b73a7071；下个新单元正常同步 Main、核对 accepted patch equivalence，保留较新角色文档和 communication guide 工作；不直接合并另一开发分支。
- UX3 ahead96/behind0，Main→UX3 仅五领域 Markdown；material f8d9a52c [48764668327](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48764668327) 五 jobs PASS，实际日志 template c560ac30，Stage3985e030-a8be-4dd3-837f-7762092650de、100%、finalReadback=true、16/16 canonical ledger/NOOP、health PASS。D22.76/77 证明 Stage2 Manager 调查完毕，没有确认新独立代码缺陷；实机仅 Owner 按准确版本/窗口验收，§10.83 evidence-only。不重复 Stage2 调查、PR7、FE19、WP1、PD/clock inventory。GPP 未直接访问 Cloudflare。
- **AI next A1 = D102-WP1-R01**：Main bot-progress-do.ts L1555–1587 completion finish() 遮蔽 observed obligation object 后读 .kind，已确认独立诊断缺陷。Manager 定义并发布有限修复/测试，保留真实 human wait/terminal/timer/Work 的区别、sanitized bounded diagnostics；不得更改 scheduler 语义、游戏写入、schema/permit 或公有 DTO。F1 由 AI Manager 并行选定一套有界 foundation 方案（typed writer/revision/permit、schema、read-control 接口、all-mode continuation/closure、activation/rollback 及首个真实本地 D1/DO 证明），复用 D102.3–7，只 re-anchor D100/D101 实际变化；不要重做 Inventory。
- **UX3 next U1 = WP4-PREP**：Gateway 单一响应处理 seam，legacy behavior 保持，纯 parser/decision + synthetic 200/304/generation/invalid/fallback 测试，不启用真实 negotiation、304、validator、clock，不改 route。**U2 = WP3-CORE**：独立 bounded viewer-only immutable cache component，64 slots/4MiB/max8 reservations，synthetic key/eviction/late completion/error tests，不接生产 route，不依赖 real revision table、不新增 authority，不持久化或共享 private data。Manager 决定具体文件/测试和有序 finite batch。U1/U2 为非激活准备切片，不是整个 WP3/4 release。WP2 实际读控制需已接受 writer/revision 合同；WP4 activation 需实际读依赖、clock/freshness 和授权；WP5 逐路径等 all-mode 证明，WP6 后置。
- **Authorization:** GPP §9 批准上述有界架构边界；以前 D102 docs-only 及 WP2–4 未释放，必须由 Owner 明确批准 A1/U1/U2 material scope（转发本轮两条 Owner 指令即可），Manager 再写自身 executable Design 和 durable TASK_AVAILABLE，Agent ACK，实施与 DELIVERED，独立验收和 PR。不需要重复 GPP 审批同一边界；不增加或设置 Owner 管理的额度。Main 新 [communication guide](MANAGER_CODING_AGENT_COMMUNICATION_GUIDE.md) 提供标准；使用实际可访问的 agreed ledger/channel，不捏造通知或 ACK。
- Integration 保持 CLOSED/standby，仅后续实际 shared PR/rollout/CI 问题。B5 保留原 gate，persistent D1、性能、full-match、live model、hosted gameplay/cleanup、未授权 migration/reset/resources HOLD。没有执行游戏测试或代码；本次仅 GPP Markdown。

## 4. ADR-007 共享架构：已经确定与尚未确定的边界

有效共享方向（来自 ADR-007 / Matrix v0.5 §9 等已协调决定）：
- D1 canonical truth，单一 typed canonical writer（AI 实施 owner），保留 Action Revision command fence；S/P room UUID scoped，实际受影响依赖同一事务更新，失败/无效果不增，保守未知分类，禁止两个 writer 或 SQL regex authority，禁止 JS 后置结果当作事务原子保证。真实 effect+proof+下一 owner，card conservation、auth/CAS、trigger/cascade 不变量。DO 在 grant 前持久化 intent/wake、D1 exact permit/definitive seal、durable coverage，expiry 不是 closure。P-only permit 豁免未批准。
- All-mode server continuation：Pure Human/Mixed/ordinary Test/All-Bot 共用合法 canonical executor。已确定的自动结算不依赖客户端在线；真实 human choice 等待，不添加默认 Pass/选择、不伪造 Bot Work。具体分类/实现由 AI Manager 提案，GPP 审核跨域和产品语义。保留 legacy recovery 直到实际替代验收。
- UX3 viewer-specific read/HTTP：current auth/grant/UUID/protocol/P before cache/304；不得用 S/P 直接作为 ETag；visible representation 和 dynamic overlay、独立 clock、scope/instance retirement、防私有泄漏，legacy behavior 保持。WP3 既有设计 bound64 slots/4MiB/max8 reservations；任何具体 wire/clock 参数须通过 Manager 设计/兼容性审查后作为合同释放。Persistent D1 read model HOLD。
- 先共同 schema/writer/rollout 安全，再允许依赖它的优化读取；legacy/protected 显式分离，旧 writer/reader 排除、兼容回滚、正式 migration 顺序和验证均是共享验收约束，不由 GPP 代写 Migration。Main PR/R7 正常流程，不新建竞争协议。

### v0.6–v0.8 及 Operation Registry 的纠偏

GPP 在 19:36 后已推送 [v0.6](https://github.com/dmoneyUK/three-kingdoms/commit/572adf6d3f9e700ac9ec054b4aaefd87e8503f72)、[SQL 草案](GPP_CANONICAL_WRITE_SQL.md) bdbdfb09、[literal guard 草案](GPP_CANONICAL_GUARD_SQL.md) 12a6241a、[Operation Registry part 1 草案](GPP_CANONICAL_OPERATION_REGISTRY.md) 4f1369b9、Matrix §10–12。**保留为审查输入，不是已批准/已验证的具体实现合同，不是 GPP 待完成的逐 Operation 工作队列。** 32 permit、具体 DDL/scratch/trigger、初始化 latch、W07 重试次数、RTT10s/30s、F03–05 等具体领域/参数提案均需适用 Manager 设计审查，不能因 GPP 草案自动采用。W01–21 exact per-operation、F01–07 规则效果/修复细节属于 AI Manager，GPP 仅审共享不变量和真实产品冲突；不擅自确定武将/卡牌新行为。Manager 可以基于证据改良候选设计，避免复杂度和资源风险；GPP 只签定单一跨域合同。不要继续追逐 v0.9/v1.0 版本号作为完成标准。
**测试证据纠正：** 此前报告 v0.7/v0.8 SQLite reference model PASS（28 次负向执行等），缺少可核实的实际运行记录/输出，撤回 PASS 主张，标记 UNVERIFIED / NOT_RUN_EVIDENCE。不能计入测试覆盖或 release gate；没有实际 WTK D1/DO/迁移验证，也没有 GPP 编写/运行游戏测试的授权。后续由对应 Agent 在明确授权内真实本地验证，Manager 验收，GPP 核对跨域必要证据。GitHub Markdown 发布不等于源码/测试/部署。历史文档保存但此纠正优先。

## 5. 新会话下一步（GPP 执行顺序）

1. 读取最新 [ADR-007 §9](GPP_READ_WRITE_ARCHITECTURE.md#9-gpp-adr-007-execution-decomposition--2026-12-11-current-roadmap)、Status、两 Manager Design/Handover、实际 refs/PR/CI。D100/D101 PR13 已合并、INT-COMMON-01 closed、Stage2 review complete，不重复。两条任务指令已准备，由 Owner 转发一次明确 material authority；确认 actual Manager Design release、durable TASK_AVAILABLE / ACK，不能以 GPP 文档或通知替代授权。
2. AI A1 R01 diagnostics 与 F1 selected foundation 设计并行；UX3 U1 Gateway prep、U2 isolated cache core 独立有界推进，不激活新协议。不替 Manager 写详细实现/SQL/Operation，不要求 Agent 研究；不重复 PD/clock/W01–21 inventory。Manager 正常验收并按 R7 提交安全 accepted slices。
3. F1 提交后 GPP 审核 single shared protocol、schema/rollout/rollback 和实际 read interface delta，UX Manager 仅核对兼容性。确认 local D1/DO 证明及 applicable Owner material/migration authority 后才进入 foundation material batch；approved inactive capability 不等于 activation。然后实际 writer/revision coverage → WP2 coherent reader → WP3 bounded L1 → WP4 negotiated wire/clock 与 AI continuation → WP5 逐路径退役 → WP6 integrated acceptance；可独立切片先行，禁止不安全部分 protected activation。
4. Stage2 phone acceptance 由 Owner 使用准确 source/version 和已协调 Shared Stage 窗口独立完成；没有新实际 defect 不安排修复。Integration 只处理真实共同集成/CI/rollout；不派重复同步/测试任务。普通 Manager 工程验收无附加 GPP gate。
5. 更新 GPP Status/Handover 与共享合同，保留 immutable evidence；不得修改领域 Design/Handover、源码/CI、未授权 migration/资源/游戏环境或扩大额度。当前 A1/U1/U2 之外全部 D102/WP2–6 material 未释放；B5 separate gate。

## 6. R7 常设安全规则

Main 为公共代码/CI/config/tests/AGENTS 和共享合同基线；三个分支独立，正常完整 accepted PR，只有实际未验收后继/依赖/安全问题才短期 scoped PR。新单元安全同步 Main，不中断当前单元，不 direct merge 另一开发 HEAD、不 force push/reset、不得覆盖他人活跃文件。领域 Manager/Agent 单写 Design/Guide/Workflow/Roadmap/Handover，GPP 维护自身文件；Main 副本不授权。Production 与 Shared Staging 独立资源/凭证/D1/DO/Queue/DLQ，保留正式 CI/CD、Staging lock、原额度及权限。No hosted gameplay/cleanup、unapproved migration/reset/provisioning、performance/capacity/full-match/live model；1102 根因不认定；无 persistent D1 read model。此次仅文档纠偏和远程只读核查，无源码/Workflow/Cloudflare/领域 Handover 改动。

**新会话简短启动指令：** “你是 WTK GPP，不是领域 Manager/Coding Agent。读取 Main 最新 docs/GPP_SESSION_HANDOVER.md、GPP Guide、Status，核实实际远程进度，按 §5 继续共享架构审核及协调。不要继续做逐武将、游戏 Operation Registry 或代写领域实现；只有确实需要其他分支动作时才给我可复制指令。”
