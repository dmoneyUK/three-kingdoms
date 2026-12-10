# WTK GPP — 新会话工作交接（角色校正、当前状态及下一步）

**更新时间：2026-12-10 20:48 UTC（英国时间）。Owner 20:47–20:48 明确要求重新校正 GPP 身份与范围。** 本文件完整替换此前滚动交接，旧版 [81ad424e](https://github.com/dmoneyUK/three-kingdoms/blob/81ad424ead325a6c0f74049599c1511ea61146ef/docs/GPP_SESSION_HANDOVER.md) 仅作历史证据。不是领域实施授权，不启动 Agent、不增加额度。新会话先核实实际最新远程证据，不将本文快照当作实时事实。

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

## 3. 实际项目快照及发布证据

远程读取于本轮交接前（20:48 附近）：

| Branch | HEAD | 实际状态 |
|---|---|---|
| main | 81ad424ead325a6c0f74049599c1511ea61146ef | 最新 GPP docs；最近 material 为 INT-COMMON-01 merge 5bf6c1b3 |
| feature/smart-bot-player | 598f1a4ce35ce06df55c7d0b1bcadbe1d8d895ee | 已包含 5bf6c1b3（behind 0 相对该 merge），新领域代码未验收；最新 CI FAIL |
| ux3 | 753d16ecf0b51bca8508ce75d2b6270266e49e8a | D22.75；相对 common Main merge behind 8，未同步最新公共基线，当前 docs tip 无 push CI |

### Main / Production

- WP1-A/B/R1/R2 CLOSED。PR [#10](https://github.com/dmoneyUK/three-kingdoms/pull/10), merge 272233ba，五个 accepted blobs 与 UX3 76ab9e23 一致；Stage48564387869 五 jobs PASS，Main PR48570016261 PASS，Main push48574163720 PASS，当时 Production f32f10ce-aaac-4ccc-b19a-09a5aa490c77。WP1 是读取分离，不等于 pure GET、cache、ETag 或 revisions。不要重做。
- INT-COMMON-01 [PR #11](https://github.com/dmoneyUK/three-kingdoms/pull/11) candidate ab288f88，PR run48628961853 三项 Main validation PASS/deploy skipped。20:01:20 UTC 正常 merge 5bf6c1b3d46e715f1c5f529100914eaa61ee57b8；[Main push 48635017768](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48635017768) Lint/Fast、API、Browser、Production deploy 全 PASS；job149475660490 日志 20:12:05 No migrations to apply，20:12:25 Worker ec4c7501-5c43-4abc-9130-0124f078f8ef。Health 属成功 job，无独立 Cloudflare 读回。Main phase PASS，三分支归一化尚未闭环。Main 新 docs 无新部署。

### Integration

Owner 20:35 明确 Agent 已在执行 INT-COMMON-01。不要再次派发；不要直接替 Integration 修改 Workflow 或它的 Handover。原 STG-CI-01 UX3 未完成 exact Stage 证据已并入，不另起旧任务。Main phase 已完成，等 Integration 的同步准备/执行报告。AI 已有 common merge ancestry，不再要求重复合并；仍需共同文件 parity/实际 CI；UX3 尚需安全同步。等 Integration 提供准确差异和分工后，只有真实需要才给两个 Manager 指令；若现有同步已经进行，核实而不重复。实际游戏冲突归 Manager，公共 CI 归 Integration。不得伪造 material change 触发 CI。最终需三分支 common path parity、actual Actions/source/template SHA/Stage version/health/migration、历史 CI wiring disposition，GPP 独立审核。具体发布/验证以现有 Handover 范围为准。

### AI Bot — D100/D101 现有授权，不启动 D102/B5

- D99 已进入 Main。当前 AI Design D101.1：D100 39e990b8 CHANGES_REQUESTED（同 ticket receipt ordinal/final-grace race），D101-A 606d30f published 待 Manager 验收；D101-B 已在原权限内通过 Issue #8 确定 private durable chosen-intent checkpoint + atomic effect/proof/resume，不能猜旧 orphan choice。最新 AI route 4ba6644288f3921d48bffd4b7e87870b772c810e 含新 judgement checkpoint 路径；不能由代码存在推断接受。根 AI_PLAYER_HANDOVER.md 仍陈旧（D101-B 待 GPP 的旧记录），需 owner 自行更新。
- **新真实阻塞：** [AI Staging run48639219842](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48639219842) exact 598f1a4c，config PASS、lint/build/fast PASS、Browser PASS；API/Runtime job149483865001 FAIL，API aggregate630/623 pass/3 fail/4 skip；Bot runtime126/124 pass/0 fail/2 skip；publish skipped，未部署此 candidate。日志三项失败：D101-B resumes failed Overindulgence and Rations after interrupted delayed-card commit（concurrency.test.mjs:345，actual resolving expected play）；Lü Bu Wushuang reopens after successful Eight Trigrams Dodge（lobby-heroes-wei.test.mjs:1483，actual 2 expected1）；engine-backed Judgement replacement exposes reveal and resume evidence（presentation-v2-engine.test.mjs:3232 case，completed delayed Judgement causal identity 未清除）。这些是 test failures，不证明最终根因，不由 GPP 实施修复。AI Manager/Agent 按原 D100/D101 和既有 AUTO-9 allowance 审查并修复，不另建任务或加额度；不要为 CI 红归咎 Integration，config/其他 jobs 已过。需要时把 exact run/log 和三条失败转给 AI Manager，让其核实在途修复，不能替他制定武将/判定详细修复。无 D100/D101 新 ACCEPTED_FOR_MAIN 证据。
- 上次成功 AI Stage 48614582391 source12ae6538 五 jobs PASS，Worker467fd941-8c73-4f4c-8f93-976fd7862b3e，ledger16/16 NOOP、health PASS、hosted NOT_RUN_BY_POLICY；不是当前全局 Stage 实时 version，更不是最新 D101 验收。
- D102.5–7 已有 390 SQL candidate/66 helper indexes、W01–21 family groups 和具体风险 F01–07；非 WRITER_COMPLETE，部分只有源码证据。Manager 负责最终覆盖、逐操作 SQL/row count 和完整领域任务设计。GPP 不再重做这些工作。B5、D102 material 尚未释放。

### UX3

- WP1 已关闭，D22.71 PD01–16 family review / WP2–4 design baseline 与 D22.72 targeted Clock/HTTP/Instance review 已完成，[Issue #9 delta](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7596270112)。D22.75 R7 adoption 已发布。
- UX3-SYNC-01 be8ed3ce 已验证旧 Main2138d1bb ancestry，docs-only CI_NOT_TRIGGERED_DOCS_ONLY；旧 run48599282302 四项验证 PASS / ancestry publish blocked，剩余并入 INT-COMMON-01。不重复旧同步或 WP1。
- 当前无新 UX Coding Agent material。WP2–4 等正式共享接口和实际依赖，WP5 等已验收的各模式 Server Continuation 替代，WP6 后置，persistent D1 HOLD。只在 Integration 实际需要时安排安全同步，不让 UX 自建 Writer/revision schema 或先开 cache/ETag。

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

1. 刷新 Main/AI/UX3 refs、现有 PR、Actions 和领域最新 Design/Handover，识别真实 material 与 docs-only。检查 AI latest failed run 是否已有后续修复和 Manager 审核。只在尚未处理时给 Owner 一条可复制 AI Manager 核对指令：现有 D100/D101 内处理 exact run 48639219842 三项失败、保持修复额度、不得弱化回归断言，提供新的 material/CI/独立验收证据；不另起游戏任务，不在本会话编写游戏修复。AI 不必等 Integration。
2. 查 Integration 当前报告（Owner 已启动）。如果没有报告/仍在运行，记录 IN_PROGRESS，不重复发送；如需要 Manager 配合同步，先核对实际 ancestry/冲突和 CI-only vs domain ownership，再给 Owner 两个具体且必要的指令。Integration 完成后按 Handover 独立核对三分支共同文件及 actual Stage evidence，区分成功、失败、NOT_RUN/阻塞；不可由旧 CI 或 Main PASS 推断完成。保留 R7 普通 PR 流程。
3. 回归真正 GPP 关键路径：把已经协调的 ADR-007 不变量、跨域 Writer/Reader/Scheduler/Revision/Privacy 合同和依赖整理成简洁的共享决策记录，区分 accepted direction 与 candidate。不要编写详细游戏 Operation Registry、逐武将/伤害/结算 SQL、literal implementation 或重跑 Manager inventory。根据实际 AI/UX Manager 现有设计和 Issue #9，仅确定尚有真实跨域争议的具体问题，决定共享接口/责任/验收 gate；由 Manager 完成其领域技术设计与有限任务。
4. 当 Manager 安全边界允许且共享设计确实需要下一输入时，给 Owner 可复制、单一目的、明确禁止项的 review/design 指令（不是 Coding Agent material release）。AI Manager：复用 D102.5–7，补实际同步后变化、可执行 writer foundation/permit/schema/coverage/rollout、全模式 scheduler 分批和测试方案；UX3 Manager：基于现有 PD/Clock/HTTP audit 对共享接口兼容性及 WP2–4 实际依赖/分批提出领域方案，不重复 WP1/Inventory、不自行建立 revision writer。先核对他们已做什么，避免再发相同任务；不要中断已授权 D100/D101。GPP 审核两份方案的共享边界/冲突、要求具体更正，非把任务抢回来。
5. 共享合同清楚且 Manager 有实际可执行设计后，依现有授权规则协调明确有限批次的 release（不因 draft 自动释放），优先 AI shared foundation → accepted Main → UX 依赖满足后 WP2–4 与 AI 合法 continuation → WP5 逐路径退役 → joint acceptance。具体依赖按实际方案和证据决定，不另设例行 GPP gate。Owner 未追加 allowance、产品实机/外部权限仍按现行规范。完成单元由 Manager 独立审核并安排正常 PR，GPP 只做共同架构及真实跨域/发布风险检查。
6. 每次结束更新 GPP Status 和本交接当前状态（替换过期段落，历史留 immutable links），只维护 GPP 自有文件。报告实际做到什么、未完成什么、真实证据和必要协调指令。无需 Owner 每一步审批，也不能承诺后台工作。当前不要启动新领域实施，不需要重新派 Integration 任务。

## 6. R7 常设安全规则

Main 为公共代码/CI/config/tests/AGENTS 和共享合同基线；三个分支独立，正常完整 accepted PR，只有实际未验收后继/依赖/安全问题才短期 scoped PR。新单元安全同步 Main，不中断当前单元，不 direct merge 另一开发 HEAD、不 force push/reset、不得覆盖他人活跃文件。领域 Manager/Agent 单写 Design/Guide/Workflow/Roadmap/Handover，GPP 维护自身文件；Main 副本不授权。Production 与 Shared Staging 独立资源/凭证/D1/DO/Queue/DLQ，保留正式 CI/CD、Staging lock、原额度及权限。No hosted gameplay/cleanup、unapproved migration/reset/provisioning、performance/capacity/full-match/live model；1102 根因不认定；无 persistent D1 read model。此次仅文档纠偏和远程只读核查，无源码/Workflow/Cloudflare/领域 Handover 改动。

**新会话简短启动指令：** “你是 WTK GPP，不是领域 Manager/Coding Agent。读取 Main 最新 docs/GPP_SESSION_HANDOVER.md、GPP Guide、Status，核实实际远程进度，按 §5 继续共享架构审核及协调。不要继续做逐武将、游戏 Operation Registry 或代写领域实现；只有确实需要其他分支动作时才给我可复制指令。”
