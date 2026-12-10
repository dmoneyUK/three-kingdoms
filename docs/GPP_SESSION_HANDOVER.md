# WTK GPP — 新会话工作交接（角色校正、当前状态及下一步）

**更新时间：2026-12-10 21:02 UTC 会话（英国时间）。Owner 20:47–20:48 明确要求重新校正 GPP 身份与范围；本轮已刷新远程状态。** 本文件完整替换此前滚动交接，旧版 [81ad424e](https://github.com/dmoneyUK/three-kingdoms/blob/81ad424ead325a6c0f74049599c1511ea61146ef/docs/GPP_SESSION_HANDOVER.md) 仅作历史证据。不是领域实施授权，不启动 Agent、不增加额度。新会话先核实实际最新远程证据，不将本文快照当作实时事实。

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

## 3. 实际项目快照及发布证据 — 2026-12-10 21:02 会话

核查于本轮 GPP docs-only 更新之前；旧 20:48 快照留 [2919c82e](https://github.com/dmoneyUK/three-kingdoms/blob/2919c82ed53e052155f829edb51594a7de204bb3/docs/GPP_SESSION_HANDOVER.md)。不将本轮 Markdown 更新视为新 material 或要求运行中的 Agent 再同步。

| Branch | HEAD | 实际状态 |
|---|---|---|
| main | 2919c82ed53e052155f829edb51594a7de204bb3 | GPP docs-only；最近成功 material 5bf6c1b3 |
| feature/smart-bot-player | 7f7a311287def330d8275ecad218a3bd4321923f | 核查时 Main ancestor；ahead81/behind0；四项 validation PASS，publish running |
| ux3 | c9f8ddcfb8f25be9d540bf6f5f84982108173df2 | 核查时 Main ancestor；ahead90/behind0；四项 validation PASS，publish PASS |

### Main / Production

- WP1-A/B/R1/R2 CLOSED：PR [#10](https://github.com/dmoneyUK/three-kingdoms/pull/10)，merge 272233ba，Stage48564387869 / PR48570016261 / push48574163720 PASS；历史 Production f32f10ce-aaac-4ccc-b19a-09a5aa490c77。不要重做 WP1。
- INT-COMMON-01 [PR #11](https://github.com/dmoneyUK/three-kingdoms/pull/11) 已实际 merged 5bf6c1b3d46e715f1c5f529100914eaa61ee57b8，20:01:20 UTC；[Main push48635017768](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48635017768) 四 jobs 本轮独立重核 PASS。此前 deploy log 20:12:05 NOOP migration、20:12:25 Worker ec4c7501-5c43-4abc-9130-0124f078f8ef；本轮无直接 Cloudflare 读回。Main phase PASS。

### Integration

Owner 已启动 INT-COMMON-01，不重新派发。两开发分支已含核查时 Main，UX3 旧未同步记录失效。两者及 Main 的 staging-ci.yml blob 18d9f96ef6cdebe3af84313830a9af6c105630bc 一致，uses reusable @main。实际 Main→UX3 compare 仅五领域 Markdown；Main→AI 有领域 material 及一个公共测试差异 tests/ai-staging-deployment.test.mjs（Main/UX3 8028de8c，AI d5b91bd2；可见 sourceSha fixture 字面量固定 SHA vs "a".repeat(40)）。不推断此差异导致 CI fail，不由 GPP 修改；现有 Integration 收尾应核实完整公共路径 parity/差异处置、actual source/template SHA、发布/health/version/migration；未收到新 Integration Handover 结果。UX3 发布已验证，AI 发布在途；尚不能宣布 INT-COMMON-01 CLOSED。无需重复同步或新 CI 任务，保留 shared lock。

### AI Bot — D100/D101 现有授权，不启动 D102/B5

- D99 已进 Main；D101.1/2：D100 39e990b8 CHANGES_REQUESTED，D101-A 606d30f published 未独立接受，D101-B 已由 Issue #8 确定 private durable chosen-intent checkpoint + atomic effect/proof/resume。AI Handover 仍陈旧，由 owner 维护，不当作最新 material 事实。
- 上次红 [48639219842](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48639219842) exact 598f1a4c，API 三项失败（delayed-card interrupted commit resolving；Wushuang/Eight Trigrams；Judgement replacement causal identity），publish skipped。当前 7f7a3112 相比 598f1a4c 实际有 route.ts、concurrency.test.mjs、lobby-heroes-wei.test.mjs 改动；[48645048001](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48645048001) config/lint-build-fast/API-runtime/browser 已全部 PASS，publish running job149512119138。不得将旧红当作当前 blocker，亦不可把绿色 job 当作三项根因已独立证实或 Manager 验收。继续现有 D100/D101 自主工作；无需重复派修复或增加 allowance。
- D102.5–7 W01–21 等审查是 substantial design input，NOT WRITER_COMPLETE；现有 Manager 后续重定位请求仅在实际 safe post-D101 checkpoint 执行，不重复 inventory。B5、D102 material 尚未释放。

### UX3

- WP1 closed，D22.71 PD01–16 与 WP2–4 design baseline、D22.72 targeted Clock/HTTP/Instance review 已交付，[Issue #9 delta](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7596270112)。D22.75 R7 adoption 仍为最新设计。
- 新 [48645208485](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48645208485) exact c9f8ddcf config/lint-build-fast/API-runtime/browser 全 PASS，publish PASS job149511698897。日志已核实 template 2919c82e、Worker 05dec74b-f277-49f2-a149-771feeb2cd3e、exact source/tag、final 100% traffic、16/16 canonical ledger NOOP、health PASS、hosted NOT_RUN_BY_POLICY（21:04 UTC）。此为 UX3 精确发布证据，不代表 AI 发布期间 Stage 当前版本。旧 UX3-SYNC-01 Handover 仍反映旧同步；不重发旧任务。Main→UX3 仅领域 Markdown，无新 UX game material。
- WP2–4 等共享 foundation accepted Main 及实际接口依赖；WP5 等各模式 Server Continuation 替代验收，WP6 后置，persistent D1 HOLD。无新 Coding Agent task。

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

1. 刷新三分支 refs、现有 PR、Actions、Manager/Agent Handover。检查 AI 在途 run48645048001 的最终 publish、template/source/version/health/migration 和 Integration report；UX3 run48645208485 已验证，不重复；如失败按实际日志及 ownership 定位，已有 Agent 在执行不重复派发。仅在真实需协调时给 Owner 可复制指令。完成后独立审核 INT-COMMON-01 common parity 与实际发布证据，特别 AI 共同部署测试 fixture drift；不得用旧 CI 或 Main PASS 替代。
2. AI D100/D101 原任务继续，旧失败已有后继修复提交和当前绿色 validation，不重新要求同一修复。Manager 负责 actual source/CI/独立验收；D101-B Issue #8 边界不变。Handover 陈旧由 owner 更新。只核实真实跨域影响（WP1/私有 projection/canonical recovery），不代写修复或新增例行审批。
3. 本轮 [ADR-007 §8](GPP_READ_WRITE_ARCHITECTURE.md)（d7c219e0）已发布简明共同接口与验收边界，区分已接受方向与候选 SQL/参数。不要继续逐 Operation registry 或重做两 Manager inventories。AI D102.5–7 与 UX PD/Clock/HTTP/Instance 审查复用；现有 AI Manager 后续工作是 safe post-D101 checkpoint 的实际变化及 bounded foundation proposal（writer/permit/schema/revision/compatibility、全模式 continuation 与真实本地证明）。不重复派已请求的 re-anchor；若确实缺该设计交付，再给 Manager 单一目的 review/design 指令，不启动 Coding Agent。
4. Foundation proposal 可用后，UX Manager 仅核对实际 read interface/compatibility delta 与 WP2–4 依赖，不重做 WP1/PD/clock audit。GPP 解决真实共享矛盾，审核兼容/激活/rollback 与 release 顺序。共享 foundation accepted Main → 依赖满足的 UX read 与 AI continuation → WP5 逐路径退役；实际安全可独立工作不阻断。Manager 负责有限技术设计/执行与独立验收，GPP 不增加额外 routine gate。D102/B5/WP2–6 NOT RELEASED。
5. 每次更新 GPP Status / 本交接，只维护 GPP 自有文件并记录 exact evidence/限制；历史留 immutable Git links。无新 Agent 任务或额度、无 hosted gameplay/cleanup、未授权 migration、性能或 persistent D1。本轮仅 GPP Markdown 更新；未修改领域 Handover、代码、测试、CI 或 Cloudflare。

## 6. R7 常设安全规则

Main 为公共代码/CI/config/tests/AGENTS 和共享合同基线；三个分支独立，正常完整 accepted PR，只有实际未验收后继/依赖/安全问题才短期 scoped PR。新单元安全同步 Main，不中断当前单元，不 direct merge 另一开发 HEAD、不 force push/reset、不得覆盖他人活跃文件。领域 Manager/Agent 单写 Design/Guide/Workflow/Roadmap/Handover，GPP 维护自身文件；Main 副本不授权。Production 与 Shared Staging 独立资源/凭证/D1/DO/Queue/DLQ，保留正式 CI/CD、Staging lock、原额度及权限。No hosted gameplay/cleanup、unapproved migration/reset/provisioning、performance/capacity/full-match/live model；1102 根因不认定；无 persistent D1 read model。此次仅文档纠偏和远程只读核查，无源码/Workflow/Cloudflare/领域 Handover 改动。

**新会话简短启动指令：** “你是 WTK GPP，不是领域 Manager/Coding Agent。读取 Main 最新 docs/GPP_SESSION_HANDOVER.md、GPP Guide、Status，核实实际远程进度，按 §5 继续共享架构审核及协调。不要继续做逐武将、游戏 Operation Registry 或代写领域实现；只有确实需要其他分支动作时才给我可复制指令。”
