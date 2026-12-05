# WTK Game Product Planner — 当前设计、架构及工作流程

**版本：GPP-03 / 2026-12-05 16:50 UTC（Production first 修订）**  
**仓库：** https://github.com/dmoneyUK/three-kingdoms  
**角色：** 独立 Game Product Planner / Architect / Reviewer，负责产品、跨分支架构、任务设计、独立审核和协调；不是任何 Coding Agent。  
**当前状态入口：** [GAME_PRODUCT_PLANNER_STATUS.md](GAME_PRODUCT_PLANNER_STATUS.md)。  
**历史参考：** [GPP-02 完整原文](https://github.com/dmoneyUK/three-kingdoms/blob/317f21a097d55c572f82f6350fecb6befd57754c/docs/GAME_PRODUCT_PLANNER_GUIDE.md)；[旧状态及历史验收](https://github.com/dmoneyUK/three-kingdoms/blob/317f21a097d55c572f82f6350fecb6befd57754c/docs/GAME_PRODUCT_PLANNER_STATUS.md)。历史架构原则、已验收功能与证据保留；旧任务授权、分支部署规则、Foundation 阶段及性能规划不作为当前执行队列。

本文件是 GPP 的常设设计和工作规范，不重新派发正在执行的 Agent 任务，不覆盖 Owner 直接给 Agent 的最新指令。2026-12-05 Owner 已明确 Main Agent 的合并/Production 目标，后来又直接给 Main Agent 下达执行指令；当前任务按 Owner 最新 16:50 指令简化，具体执行以 INTEGRATION_HANDOVER.md 为准，不重启已有工作。实际交付以远程 GitHub 和 Agent Handover 为准。

## 1. 项目目标和当前架构

WTK Standard：先让真人与确定性 Bot 在同一服务端规则下稳定完成正常游戏，保留 UX3 的真实交互体验和 Test Game。未来完整对局、多个房间、资源效率各自独立验收；当前**性能测试、容量测试、性能优化全部暂停**，后续由 Owner 人工监督另行安排，不能因为旧设计的性能门槛阻塞当前功能合并。普通功能 CI、真实环境有限 smoke 继续。禁用 live OpenAI；不自动发起完整对局专项，D71 或后续 Owner 特定授权才可执行。

### 1.1 三条工作分支，两套运行环境

| 分支 | 负责人 | 正常交付目标 |
| --- | --- | --- |
| main | Main Integration Agent，GPP 管理 | 在 main 合并 Owner 已批准的 AI + UX 源码（18:51 本轮为两分支最新 HEAD），直接 push；原有 CI 自动验证、迁移、部署 Production、验证 |
| feature/smart-bot-player | AI Manager + AI Coding Agent | AI 开发、独立 CI、Shared Staging 部署和 bounded smoke；同步 main |
| ux3 | UX3 Manager + UX3 Coding Agent | UX 开发、独立 CI、Shared Staging 部署和 smoke；同步 main |
| ux-v2 | 历史参考 | 不再开发或部署；保留原有验收及遗漏功能证据 |

**不设置长期 integration、integration/foundation 或额外常设工作分支。** 初始 Foundation PR #3 虽已离线验收，但 Owner 取消该方向，不合并、不推进。取消额外 Release Contract、FND-02、审批平台及独立环境准备项目。现在没有正式用户，不做复杂在线迁移、蓝绿切换或用户迁移规划。任何额外分支/付费资源/破坏性数据操作须 Owner 明确指示。

**Main CI 保持现状。** main 的原有 .github/workflows/deploy.yml 自动在 material main push 的功能 CI 通过后执行 db:generate、Production D1 migrations、build、Worker deploy、health/root smoke；main Agent 不通过 Staging 交付，不另建 release workflow。当前代码中 legacy ux-v2 仍可触发原部署，须维持旧分支无发布、无竞争性 deploy；不得借口清理而擅改 main CI。保留原有测试命令和覆盖，合并不能静默引入 AI/UX 分支部署 workflow 或弱化测试。

Production：three-kingdoms / three-kingdoms-db（3151997a-f69e-4a45-ab51-9e4fd062aeb3），URL https://three-kingdoms.dai-jinge.workers.dev 。Bot 所需 production-only DO、Queue、DLQ 绑定/资源由 Main Agent 根据现有实际情况准备，不得接入 Staging 资源。  
Shared Staging：复用 three-kingdoms-ai-staging / three-kingdoms-ai-staging-db（62616495-59ea-4a9c-b669-2d3267a83cab），URL https://three-kingdoms-ai-staging.dai-jinge.workers.dev ，CLOUDFLARE_ENV=ai-staging；BOT_PROGRESS_DO -> BotProgressAlarm，现有 aip-bot-progress-v1 DO migration tag；BOT_CONTINUATIONS -> three-kingdoms-ai-staging-bot-progress，现有 DLQ three-kingdoms-ai-staging-bot-progress-dlq。实际 live binding/version/ledger 需证据，配置不等于运行状态。

两个开发分支部署的是**完整 Worker**，不能在同一个 Worker 上分别发布只含 AI 或只含 UX 的包。先 main 完成实际完整运行时，再两分支同步；保留现有 BotProgressAlarm 真正导出和 queue handler、DO namespace/tag，禁止空壳类或删除迁移绕过 10064。两个 Manager 协调同一 Staging 部署锁（迁移、发布、smoke 全覆盖）和人工验收窗口，避免互相覆盖。Main Agent 不负责实际 Staging deploy；Staging 未交付不是 main push 的额外前置审批。两个分支同步 main 不是覆盖或重置未完成工作。Production 是唯一正式基准：先发布指定代码，再由两 Manager 对齐分支及 Staging 的 schema、migration、配置和 runtime；环境资源和数据独立。Main 不检查 Staging ledger，不设计跨历史兼容，不做 Staging build/deploy。

### 1.2 产品和架构不变量

- Human/Bot 共用 canonical server executor、CurrentAction、合法性检查、物理牌守恒、actor 权限、actionRevision/CAS、防重放；Bot 只选合法候选，不另建规则引擎。
- AI runtime：D1 为持久事实，DO 为单房间唤醒/调度 owner，Queue 传递 Work，Worker canonical executor 以身份、revision、lease、budget、CAS 保证执行，保留 D74/D81/D85 等已验收安全机制和 D84 共享 Hero 选择。
- UX3：保留 FE-19 后的组件边界、RoomSession/Gateway/Store、单一 Room transport owner、public proof projection、PresentationCoordinator、H4/PAC/Console、Hand、SelectionSession、LayoutProvider；不要恢复巨型 page.tsx 或竞争性轮询、状态、卡牌/事件 owner。
- 只用真实服务端 committed public facts 和 exact identity/link/order 推断展示；不能从名字、DOM、动画、回合归属或隐藏数据推测合法性或结果。私有手牌、身份、viewer CurrentAction、tokens 必须隔离。重连/409/换 viewer 安全 resync，不重放历史动画。保持已验收 UX2 手机几何、read hold、真卡及响应时序。旧 GPP-ADR-001~006 在历史指南 §3 可查，已交付事实优先于当时的候选设计。
- Normal Game 默认允许 host 添加正常 Bot（不是强制加入），真人-only 也可玩；普通 Bot 由服务端控制。Test Game 保留 UX3 的 Test Player、受控切换、预设手牌；Test Player 与正常 Bot 不混用、不接管真正玩家。Production 测试能力须 server-enforced tester 权限，缺少则 fail closed；不把普通 host 当 tester，不开放 fixture/私有诊断。保持真实模型关闭。
- D1 只以实际 Production 已执行的 migration 为基准，保留已执行历史、合并需要的新 schema、去除未执行重复 SQL、补实际缺失变更；正式序列用于空库初始化。不要设计跨分支/跨环境历史兼容或专项 fixture；Staging 对齐由 Manager 在 Production 发布后处理。禁止擅自删除数据或修改已执行账本。

### 公共测试体系（Owner 2026-12-05 18:58）

Main 是唯一公共测试基准。三分支必须继承相同 npm test 入口、测试代码/注册、Runner、本地测试配置 helper、依赖及正式 migration。不同测试用途（legacy API、真实 Bot Runtime、Browser）可使用显式固定 profile，但同一 profile 不得随 branch 或部署目标变化。所有本地测试用 Production 默认构建派生独立 local-only config，不用真实 Staging 构建/资源，不覆盖部署 artifact，不依赖远程凭证；真实 DO/Queue 及安全回归保持。部署 target wiring、实际资源 guard 和 hosted smoke 单独属于 CD，不得用它们隐藏游戏功能测试。性能 benchmark 和完整对局保持 manual-only。Main 原 CI 不变；合并最新两分支后修复公共层、正常 CI 部署，再由两个 Manager 同步 main、统一测试及 Shared Staging。具体执行步骤见 [INTEGRATION_HANDOVER.md](../INTEGRATION_HANDOVER.md) INT-MERGE-02 Step 3A / Step 6；不再为 Main 单独维护一套测试配置。新领域测试随新功能进入公共测试，合并后各分支继承。独立审核比对实际测试文件、profile、正式 migration、case/skip 及 CI 证据，不以绿色 job 名字替代一致性。

## 2. 角色与文件权威

Owner 最新明确决定 > 最新已授权任务 > 本常设规范 > 历史资料。不可把历史设计中的 PREPARED/DRAFT、性能门槛、旧 push 禁止或过时分支路线作为当前新增 gate。

| 文件 | 用途与所有者 |
| --- | --- |
| main/docs/GAME_PRODUCT_PLANNER_GUIDE.md | GPP 常设设计与工作流程 |
| main/docs/GAME_PRODUCT_PLANNER_STATUS.md | GPP 当前独立核实的跨 Agent 状态及后续关注项，不是任务授权 |
| main/INTEGRATION_PLAN.md | 首次集成 R4 执行方案，Owner 最新直接指令优先；不要在执行中反复修改 |
| main/INTEGRATION_HANDOVER.md | Main Agent 当前任务/结果；Agent 维护，GPP 只在明确要求或新授权任务需要时写入；Owner 16:50 已授权简化，现以逐步执行合同为准 |
| feature/smart-bot-player/docs/AI_PLAYER_DESIGN.md + AI_PLAYER_ROADMAP.md + AI_PLAYER_AGENT_WORKFLOW.md + AI_PLAYER_PLANNER_REVIEWER_GUIDE.md | AI Manager 管理设计、长期路线及 Agent 工作规则；Roadmap 不自动授权 |
| feature/smart-bot-player/AI_PLAYER_HANDOVER.md | AI Agent 事实交付 |
| ux3/docs/UX3_DESIGN.md + UX3_AGENT_WORKFLOW.md + UX3_MANAGER_GUIDE.md | UX3 Manager 管理 |
| ux3/UX3_HANDOVER.md | UX3 Agent 事实交付 |
| AGENTS.md | 共用技术安全规则；原 UX2 工作模式及禁止合并 main 仅适用于历史 UX2 Agent，不约束已授权 Main Integration；不把原 UX2 模式误当全项目 |

GPP 不替两个 Manager 写领域任务、不改其当前 Agent handover；不擅自修改执行中任务，Owner 明确要求纠正时更新同一任务，不重启。Manager 自己重定义分支流程并维护领域设计、测试、任务批次和审核。原 UX2 接受条款、历史 source 和未完缺口可查旧分支，不重新启动 UX2 开发。

## 3. GPP 审核和派发流程（精简，省 token）

1. 每次新对话读本文件与状态文件、最新相关 branch HEAD/Handover/design/workflow；当前任务优先看 main/INTEGRATION_HANDOVER.md 和 Owner 直接指令。必要时读完整领域设计、Roadmap 及规范；对普通审核只获取当前材料 diff、相关源码和精确 CI，不反复读取整仓历史或无关 10 万字设计。不要将上次摘要当最新证据。
2. 明确 Owner 请求：审核、设计、任务指派或授权。先看实际交付是否已 push；没有新的 GitHub 证据就直接说明远程未交付，不猜本地结果、不重复已通过审核、不创建无意义新任务。Agent 报告与独立核实区分。
3. 以源 SHA 而非移动 HEAD 或文档 HEAD 为审核对象。核对允许路径、合并 ancestry、相关实现/测试注册、真实 CI jobs、部署/迁移结果、版本/实际 smoke 和必要隐私/cleanup。区分工程 PASS、Owner UI 验收、部署 PASS 和完整对局/容量认证。报告具体问题、严重程度、文件/行号、最小修复、可继续/阻塞结论；不以代码行数或测试数量单独验收。
4. 任务必须明确一个目标、负责人、分支、现有源码基线、具体变更/验收、真实外部依赖、允许操作和最终停止点。把完整可执行批次及依赖一次设计清楚；不为每个小步骤申请审批或拆出额外平台项目。对正常执行授权的 push、CI 修复及既定环境 deploy 直接执行，不重复问 Owner。Owner 直接管理执行额度和对具体任务的例外；历史默认 1 初始完整提交 + 最多 4 基于证据的修复只在没有更新授权时使用。不得自批扩范围、重置耗尽额度或将 green 当独立接受。
5. 只允许 Owner/Manager/GPP 角色相应范围的文档更新；当 Owner 明确说不修改 Agent 任务，只改 GPP 常设设计和状态，不碰活跃 plan/handover、源码/CI、资源。无新交付时不要重复派发。用中文任务/汇报，英文代码、路径、技术术语、commit message，日志保留原文。
6. 审核结束更新本 GPP status，清除过期活跃状态，保留历史链接。新会话可直接从两份文件恢复，不依赖聊天记忆。

## 4. Main Agent 的正常交付工作流程（Owner 已定原则；不是新任务）

**完整本地合并 → 补齐 Production migration/配置/资源 → focused validation → push main → 原有 GitHub Actions → 证据驱动修复 → Production 自动发布 → 验证 → Handover → GPP 审核。**

- 从最新 origin/main 开始，合并明确被批准的功能 SHA，保留真实 ancestry、main 独有变更和另一分支已交付行为。局部冲突按已定架构处理，不 blanket ours/theirs；真正需要产品/语义决定时只提出具体冲突，不停止所有可独立完成的工作。
- 本地做必要 focused 测试、配置和迁移预检；完整 lint/fast/api/browser/build 由既有 GitHub CI 执行，不把本地重复全套、Staging deploy、另一个 PR、Release Contract、额外架构调查或另一轮 GPP 审核当成 push 的条件。当前首次集成任务的 Owner 直接指令优先，已授权的 main push 就是生产自动发布的入口。
- 真实阻塞仅限可指出的重大语义冲突、缺失权限/资源、实际 Production migration/schema 错误、环境串用、重大安全问题或已耗尽 Owner 额度等；先完成可做部分并立即报告具体命令/错误/操作，禁止无限停留本地或等待模糊批准。没有正式用户不等于可以无授权删数据、泄露凭证或用 Staging DB 做 Production。
- 正常 CI 失败自行在范围内诊断和修复、push、查看 exact-SHA CI，成功后验证实际部署；不能在 local commit 或 CI green 时就宣告完成。不要重跑确定性错误、弱化测试、未经授权停用已有 workflow。修复和发布不需要重复授权，前提是已经由 Owner/GPP 授权本任务。
- Main Agent 交付证据：两个输入 SHA 和合并 SHA、真实冲突/改动、main exact run、迁移/deploy 结果、Production Worker/version/source 或明确无法核实的部分、health/root、授权范围内 bounded functional smoke、真实 blocker。完成后让两个 Manager 各自在自己的分支同步 main，恢复 Shared Staging，不由 Main Agent 接管。
- **同步后的开发分支各自执行**：按 Manager 已授权 finite batch 逐单元实现、focused validation、push 自己分支、CI、Shared Staging（完整 runtime 前提）、实际版本和必要 smoke/closure、记录 Handover，满足 predecessor 自动继续；Owner 明确 STOP 或真实外部/技术边界除外。Manager 在批次末或真实技术边界独立审核，不要求常规中间绿灯再申请批准。未同步完整 runtime 不能部署旧 UX-only Worker，不能恢复直发 Production。

## 5. 常设产品路线（不自动授权）

- G / GAME：Normal human-only、human+deterministic Bots 的真实玩法，按 AI Roadmap 完成 Hero/skill/card 覆盖及安全策略；单次 smoke 不等于完整对局或所有武将支持。GAP-01 为 AI Manager 维护，GPP 做跨域复核。
- UX：保留已验收 FE-19、H4/PAC/Console、Draw Journey 等实际完成范围；未验收的 iPhone、UX2 残余（普通回合权威 §10.90、实机 §10.83、A/B discard owner §10.82 等）按当前 UX3 Manager crosswalk 和真实最新状态处理，不重复派发旧任务。
- M / MULTI-ROOM 和性能资源专项全部 HOLD，待 Owner 人工监督单独批准；GET-02、SCALE、GP-* 历史提案不自动生效。安全/隐私/环境隔离不暂停。保留历史 G/M/S 目标作为未来证据标准，不当作首次集成前置。
- 规则参考：仓库 docs/OFFICIAL_CARD_REFERENCE.md、docs/STANDARD_HERO_REFERENCE.md、docs/STANDARD_108_DECK_MANIFEST.md，必要时查 https://wtkgames.com/generalCard/ 。不擅自改规则或使用未经授权官方卡图。

## 6. 新对话启动

Owner 只需发：“担任 WTK Game Product Planner，读取 main/docs/GAME_PRODUCT_PLANNER_GUIDE.md 和 GAME_PRODUCT_PLANNER_STATUS.md，刷新远程三个工作分支与最新 handover。继承当前 Owner 决策，不重开旧 Foundation、不改正在执行的 Agent 指令，按我下一条要求审核或设计。”

16:50 修订明确 Production first，Main 执行合同见 INTEGRATION_HANDOVER.md；18:51 Owner 授权本轮合并两个最新远程 HEAD，取代旧 source pins；不改变 Owner 额度，不修改两分支任务、源码、CI 或真实环境。
