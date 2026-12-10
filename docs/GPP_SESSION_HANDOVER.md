# WTK GPP — 新会话工作交接（角色校正、当前状态及下一步）

**更新时间：2026-12-10 22:03 UTC 会话（英国时间）。INT-COMMON-01 已通过 GPP 独立审核并关闭；继续遵守 Owner 20:47–20:48 角色纠偏。** 本文件完整替换此前滚动交接，旧版 [81ad424e](https://github.com/dmoneyUK/three-kingdoms/blob/81ad424ead325a6c0f74049599c1511ea61146ef/docs/GPP_SESSION_HANDOVER.md) 仅作历史证据。不是领域实施授权，不启动 Agent、不增加额度。新会话先核实实际最新远程证据，不将本文快照当作实时事实。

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

## 3. 实际项目快照及发布证据 — 2026-12-10 22:03 会话

**INT-COMMON-01 ACCEPTED / CLOSED（GPP 独立审核）。** 原 21:02 状态留 [48af2582](https://github.com/dmoneyUK/three-kingdoms/blob/48af25821c1fb89c50e9fe2358c34da64efa7bfd/docs/GPP_SESSION_HANDOVER.md)。Integration 最终交付见 [0679aecf](https://github.com/dmoneyUK/three-kingdoms/blob/0679aecf7971eee4ea3f6d5025166c82d12aba29/INTEGRATION_HANDOVER.md)。GPP 不覆盖 Agent 自有交接；本文件和 Status 是独立审核决定的权威。

| Branch | 核查时 HEAD | 实际状态 |
|---|---|---|
| main | 0679aecf7971eee4ea3f6d5025166c82d12aba29 | 最终 Integration docs-only；最近 Production material 5bf6c1b3 |
| feature/smart-bot-player | 5253c63f79b7891ad50b374b941aac10c7e5cc62 | 公共基线同步；五 jobs PASS；领域 D100/D101 PENDING_REVIEW |
| ux3 | be065f9a3fe648f754e8a904d4776469c6b1a911 | 公共基线同步；material c9f8ddcf 五 jobs PASS；后续仅 docs |

两开发分支都含 Main 48af25821c1fb89c50e9fe2358c34da64efa7bfd，分别 ahead86/behind0 与 ahead91/behind0；对核查时 Main 0679aecf 仅落后1个 Integration Handover Markdown，无 material gap。GPP 新 Markdown 也不是新部署/紧急同步任务。

### Main / Production

- WP1-A/B/R1/R2 CLOSED，PR [#10](https://github.com/dmoneyUK/three-kingdoms/pull/10) merge 272233ba；此前 Stage48564387869 / PR48570016261 / push48574163720 PASS。不重复。
- INT-COMMON-01 PR [#11](https://github.com/dmoneyUK/three-kingdoms/pull/11) merge 5bf6c1b3d46e715f1c5f529100914eaa61ee57b8；实际 [PR48628961853](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48628961853) Lint/Fast、API、Browser PASS，deploy skipped；[push48635017768](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48635017768) 四 jobs PASS；部署 log Worker ec4c7501-5c43-4abc-9130-0124f078f8ef，NOOP。PR diff 保留 Production deploy block 和环境资源，移除重复旧 Stage path、加入公共 offline 检查。Main 0679aecf exact push 无 Actions。无直接 Cloudflare 实时读回。

### Integration — ACCEPTED / CLOSED

- 三分支六项核心 Blob 独立一致：deploy.yml 256c9cc9、staging-ci.yml 18d9f96e、staging-ci-reusable.yml fe271a9f、scripts/verify-shared-staging-contract.mjs d7f717f8、tests/ai-staging-deployment.test.mjs 8028de8c、wrangler.jsonc 5f3887cb。完整 compare 仅 AI 领域代码/测试/文档及 UX3 领域 Markdown，无剩余公共基础设施 drift。旧 fixture 差异已修复，Caller @main，shared lock、trusted template ref、Main material delta、source/tag、migration authority、health 及 final-readback 边界保留。
- UX3 [48645208485](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48645208485) source c9f8ddcf，template 2919c82e，五 jobs PASS，Worker 05dec74b-f277-49f2-a149-771feeb2cd3e、100%/NOOP/health 证据此前已核；c9f8ddcf→be065f9a 只改三 GPP Markdown，不造新 run。
- AI [48655051668](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48655051668) exact source 5253c63f，五 jobs PASS；publish job149547206383 actual log template 48af2582、canonical ledger16/16、NOOP、Worker 268c4355-c2de-4220-9232-03456d76b0bf、exact tag/100%/finalReadback=true、health PASS at 21:58 UTC。Agent direct homepage/HTTP200/health/Wrangler readback 属交付报告，GPP 独立核实实际 CI 日志，未直接访问 Cloudflare 或单独审计 repo branch protection。Hosted NOT_RUN_BY_POLICY。版本为单 Shared Stage 的时间点证据。
- Integration 最终通知 AI Manager 失败（target unavailable），已记录；不是技术 blocker，不重启 Integration。STG-CI-01 剩余范围同时关闭。不要再派发同步、CI、部署或修复夹具任务。

### AI Bot — D100/D101 已交付 PENDING_REVIEW；Manager 验收待办

- 实际 [AI Handover](https://github.com/dmoneyUK/three-kingdoms/blob/5253c63f79b7891ad50b374b941aac10c7e5cc62/AI_PLAYER_HANDOVER.md) 已更新，不再陈旧。D100 与 D101-A/B corrective delivery exact source 23775345b38787b8ddc810cbaa5decaf9004ce26，[48651013846](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48651013846) 五 jobs PASS，Agent 记录 Stage79d5fd41-0156-49e2-a289-d1883c1e83bf；后续 5253c63f 只有领域 Handover 和一行公共 fixture 差异，完整新 CI 五 jobs PASS。历史红 48639219842 非当前 blocker。D100 原 Manager CHANGES_REQUESTED 尚未被独立接受决定替代；不得把 Agent PENDING_REVIEW 当 ACCEPTED_FOR_MAIN。
- AI Manager 已有 review 职责，但 Integration 最终通知未送达；本轮唯一需 Owner 转发的动作是请 Manager 读取最新 Handover，独立审核 D100/D101 exact material、按原权限记录接受/更正和正常 accepted-scope PR；不是新 Coding Agent 任务。然后在安全、已接受 Main 基线上复用 D102.5–7，准备 ADR-007 §8 所需 bounded foundation proposal。D102/B5 NOT RELEASED，无新额度。GPP 只审实际共享依赖、隐私和合同，不替 Manager 写领域实现或重复工程验收。

### UX3

- WP1 CLOSED；D22.71–75 的 PD/Clock/HTTP/Instance 设计审核已交付。公共基线及 Staging 验证已完成，无新 UX gameplay material，WP2–6 NOT RELEASED。
- 等实际 AI shared foundation proposal/accepted dependency 后仅做必要 read compatibility delta，WP5 按 all-mode continuation 证据逐路径退役；persistent D1 HOLD。当前不需发 UX3 Manager 新指令或重复旧同步。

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

1. INT-COMMON-01 与旧 STG-CI-01 剩余范围已 CLOSED。无需重新派发、重新验收或重跑相同 CI。新会话刷新 actual refs/PR/CI，仅真实新材料或故障时协调公共集成。Integration Agent 最终通知 AI Manager 未送达；请 Owner 转发一次现有 D100/D101 独立验收请求，避免重复派发实施。GPP 不替 AI Manager 验收普通领域工程。
2. AI D100/D101 exact 23775345 delivery、5253c63f 公共 fixture 对齐后全绿，Agent PENDING_REVIEW。核对 Manager 后续实际 ACCEPTED_FOR_MAIN/CHANGES_REQUESTED 与 accepted-scope PR/Production；旧红不重发。只有实际共享 privacy/recovery/PR conflict 才由 GPP 协调。
3. ADR-007 §8 已发布共享接口与验收边界。AI Manager 在 D100/D101 独立验收后的安全基线复用 D102.5–7，提供 bounded writer/revision/permit/schema/compatibility foundation proposal、all-mode continuation 依赖、实际本地验证计划。不重做 inventory，不采用未经审查 literal SQL/参数，不逐个 Operation 由 GPP 设计。D102/B5 尚未释放。
4. Foundation proposal 可用后，UX3 Manager 仅核对 actual read compatibility 与 WP2–4 依赖，不重做 PD/clock/instance audit 或 WP1。GPP 解决真实跨域矛盾及共同 rollout/rollback，审核共享合同和 release 顺序；accepted Main foundation → 依赖满足的 UX read 与 AI continuation → WP5 逐路径退役。WP2–6 未释放，不增加例行审核 gate。
5. 每次更新 GPP 自有 Status / 本交接；保留历史 immutable links。无新 Agent allowance、无 hosted gameplay/cleanup、未授权 migration/reset、performance 或 persistent D1。此次仅 GPP Markdown 更新，无源码、测试、CI、Cloudflare 或领域/Integration Agent Handover 修改。

## 6. R7 常设安全规则

Main 为公共代码/CI/config/tests/AGENTS 和共享合同基线；三个分支独立，正常完整 accepted PR，只有实际未验收后继/依赖/安全问题才短期 scoped PR。新单元安全同步 Main，不中断当前单元，不 direct merge 另一开发 HEAD、不 force push/reset、不得覆盖他人活跃文件。领域 Manager/Agent 单写 Design/Guide/Workflow/Roadmap/Handover，GPP 维护自身文件；Main 副本不授权。Production 与 Shared Staging 独立资源/凭证/D1/DO/Queue/DLQ，保留正式 CI/CD、Staging lock、原额度及权限。No hosted gameplay/cleanup、unapproved migration/reset/provisioning、performance/capacity/full-match/live model；1102 根因不认定；无 persistent D1 read model。此次仅文档纠偏和远程只读核查，无源码/Workflow/Cloudflare/领域 Handover 改动。

**新会话简短启动指令：** “你是 WTK GPP，不是领域 Manager/Coding Agent。读取 Main 最新 docs/GPP_SESSION_HANDOVER.md、GPP Guide、Status，核实实际远程进度，按 §5 继续共享架构审核及协调。不要继续做逐武将、游戏 Operation Registry 或代写领域实现；只有确实需要其他分支动作时才给我可复制指令。”
