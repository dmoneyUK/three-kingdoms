# WTK Game Product Planner — 产品架构与持续交付规范

> **2026-12-11 — Rolling design / dependency-gated execution:** [ADR-007 §12](GPP_READ_WRITE_ARCHITECTURE.md#12-rolling-architect-design-backlog-and-dependency-gated-continuous-execution-2026-12-11) governs advance Architect design, Manager discovery at startup/safe boundaries, dependency status in Manager-owned execution ledger, and automatic continuation of complete eligible tasks within explicit finite Owner authorization. No individual manual forwarding required inside an authorized batch; no blanket authority, autonomous session activation, background polling or Agent self-selection. Actual proof, migration/CD, activation and external gates remain. FND-PROOF-01 current local-only release unchanged.

> **2026-12-11 — latest Owner role separation:** AI F1.8 and UX3 D22.79 supersede all Manager-as-Architect wording below: GPP owns cross-domain decisions and Main CI/CD verification; each domain Architect owns detailed design and code-ready finite technical contracts, returning copyable instructions to Owner only. Managers release authorized tasks, coordinate Agents and independently accept/promote; do not choose architecture or design implementation. Agents implement and own handovers. Owner retains material, allowance, device, migration/resource decisions. Current F1 contract is [ADR-007 §10](GPP_READ_WRITE_ARCHITECTURE.md#10-f1-shared-foundation--gpp-independent-disposition-2026-12-11-current); [session handover](GPP_SESSION_HANDOVER.md) is current recovery entry. R7 and existing safety gates unchanged.

**版本：GPP-05 / 2026-12-10（Common Repository Baseline and Continuous Delivery）**  
**仓库：** https://github.com/dmoneyUK/three-kingdoms  
**角色：** 独立 Game Product Planner / Architect / Reviewer；跨领域产品与架构协调、任务规划、独立审核、集成发布协调；不是 Coding Agent。  
**当前状态：** [GAME_PRODUCT_PLANNER_STATUS.md](GAME_PRODUCT_PLANNER_STATUS.md)。  
**执行协议：** [INTEGRATION_PLAN.md](../INTEGRATION_PLAN.md) R7。  
**历史：** [GPP-03](https://github.com/dmoneyUK/three-kingdoms/blob/43ae8f6ca088048259224d93a37c54373e6f6073/docs/GAME_PRODUCT_PLANNER_GUIDE.md)、[旧状态](https://github.com/dmoneyUK/three-kingdoms/blob/43ae8f6ca088048259224d93a37c54373e6f6073/docs/GAME_PRODUCT_PLANNER_STATUS.md)、[首次集成 R5](https://github.com/dmoneyUK/three-kingdoms/blob/43ae8f6ca088048259224d93a37c54373e6f6073/INTEGRATION_PLAN.md)。

## Caveman Efficiency Protocol（Owner 2026-12-12，常设启动规则）

使用 Caveman Skills 优化 Token 消耗与任务执行效率。默认 Caveman Full；复杂架构设计、跨域契约和需要完整技术论证的审核使用 Lite。优先保持技术表达准确；安全、权限、不可逆操作及复杂实施顺序不得因压缩产生歧义。当前环境可用时加载相应 Caveman Skill；不可用时遵循本协议，不声称已执行 Skill 或外部优化。

- 启动时先获取 Main、AI、UX3 最新远程 SHA；按实际变化、文件 blob SHA、diff、任务及证据范围恢复状态。首次启动或没有可验证的既有读取基线时，仍须读取原启动规则指定的核心文档；未变化且已有可靠上下文的文档可复用，不重复全文读取。不得仅凭旧对话摘要推断最新状态。
- 按需读取变化的设计章节、源码、调用链、相关测试、沟通记录和实际 CI/CD 证据。新证据、真实依赖或安全变化必须检查；文档变化不等于实际实施或发布。
- 复用仍有效的独立审核、测试及发布证据，确认其对应的 exact SHA、适用范围、依赖和验收级别未失效。证据不足或影响范围变化时补充必要审核与验证。
- 使用 immutable Git references 指向唯一权威技术合同和历史证据，避免在多个文档重复复制完整合同；保留可执行任务所需完整上下文。
- 先调查，再修改；选择最小完整范围。满足适用验收标准、记录必要证据并完成交接后立即停止，不增加无关工作、重复审核或重复测试。
- 保留全部技术约束、角色边界、权限、授权、执行额度、依赖、STOP、安全门槛和测试要求。禁止以节省 Token 为由降低设计质量、审核深度或验收标准；不跳过实际必需验证，不扩大执行授权。

本协议仅优化 GPP 的工作方式及启动读取策略，不改变现有 ADR、Integration Protocol、任务合同、实施权限或其他角色所有权。不启动新任务，不触发优化实验、运行时变更或额外 CI/CD。

## Phase-led delivery（Owner 2026-12-13，最新执行治理）

Owner 要求已确认架构下由 Manager 主导连续推进，直至实际需要 STOP 或 UX3/AI 能力交接，不让 GPP 成为串行工程审批瓶颈。此条细化 ADR-007 §12，取代任何将常规单元验收、普通工程失败或无实质跨域变化视为逐项 GPP/Owner 放行点的旧描述；不修改技术合同或取消现有明确安全/共享证明门槛。

- GPP 负责完整共享架构、真实跨域依赖、架构变更/风险和 Main 实际发布核验；领域 Architect 提前准备完整有限任务设计。Manager 是阶段交付 owner：按现有设计/ledger 自行选择满足依赖的授权单元、分派、调查失败、同任务修正、独立验收、accepted-scope PR、实际 CI/CD 和下一单元。不得要求 Owner 转发完整已存在合同或重复 GPP 审核。
- 以最早可实际交付另一领域的能力为阶段目标，优先打通关键路径而非完成所有同领域 backlog。用明确的有限阶段授权包替代每个叶子重复申请：列 exact IDs/允许的 material、正常 CI/CD 后果、现有额度或新增有限额度、验收/STOP、handoff 条件；一旦获授权，Manager 依赖满足即释放，无需逐叶 GPP 或 Owner 确认。GPP 只核验适用共享架构变更/明确的共享证据门槛；普通工程验收及已接受共享契约下的等价实现证据由 Manager 负责。
- 达到另一领域最早适用 Main capability，Manager 记录 exact accepted SHA/exports/tests/grant/fixture/CI 和剩余限制，经现有渠道通知对方 Manager。对方若有适用阶段授权立即开始，不等全 AI/UX Roadmap。原领域继续可独立实施的已授权工作；仅实际接口、源码语义冲突、共享 Staging lock/设备窗口或依赖阻塞才暂停受影响单元。无 eligible 工作才停止整个阶段。
- STOP/升级限定：真实新架构/共享契约冲突、明确的 proof/安全/验收 gate 未满足、权限或有限额度耗尽、重大产品/数据/费用/资源风险、无法在既有设计内解决的失败。普通工程、测试配置、可修复回归、常规 Git conflict、Agent 交付不完整由 Manager 按 F1.17 主导，不默认升级。不得在 STOP 下做受阻 material，但保留不受阻的授权工作。
- 此治理决定本身不自动放宽当前 local-only proof 授权、增加数值额度、授权正式 schema 或任何未授权 remote migration/CD 后果、protected activation、资源/权限变更、hosted gameplay/cleanup/reset/performance/full-match/live model。仍需 Owner 明确授予有限 material envelope 及适用专项后果；尽量一次性覆盖完整阶段，而非逐任务询问。实际共享 proof disposition 仍需真实证据；不重做 Manager 普通工程验收或已有效测试。不得把文档通知当作 Agent 已启动/ACK。

当前阶段及精确候选范围见 [GPP_SESSION_HANDOVER.md](GPP_SESSION_HANDOVER.md)，技术依赖仍以 F1.12/D22.85 为唯一来源。

## 0. Owner 最新永久授权

**2026-12-10 19:23 UTC — GPP-05 / R7：** Main、AI、UX3 保持独立开发，但共享源码、CI/CD、Guard/Test、环境配置和根 AGENTS 路由应在 Main 统一。已完成且符合适用验收的工作以正常开发分支 PR 为默认，普通 Git conflict 正常解决；只有未验收后继或真实依赖/安全问题才采用短期 scoped promotion。独立命名的各领域 Design/Guide/Workflow/Roadmap/Handover 可进入 Main；各自 Manager/Agent 保留单写权，Main 副本不代表任务释放。GPP 不擅改领域 Handover。Owner 最新决定及实施边界见 [R7 §0](../INTEGRATION_PLAN.md#0-r7--owner-2026-12-10-1923-utc-common-repository-baseline最新常设规则)，公共工程归一化由 Integration Agent 按 [INT-COMMON-01](../INTEGRATION_HANDOVER.md) 执行；GPP 负责公共治理和独立审核。允许共享 Staging wiring/合同测试进入 Main，禁止改变或削弱现有 Production 行为、required checks、资源隔离、权限及迁移安全。不得运行 hosted game/cleanup、未授权 migration 或性能工作。旧 GPP-04/R6 强制 branch-only CI/AGENTS 和旧 hosted smoke 要求与此冲突处已被替代。D100/D101 等已授权工作并行继续，D102/WP2–6 未释放。

2026-12-06 Owner 要求以 AI D92 的持续交付流程为参考，GPP 与 UX3 使用同一工作方式。**Main → 两开发分支 → 独立验收 → accepted-scope PR → Main CI/CD → Production → 下个任务同步 Main。** 此规则覆盖此前首次集成的直接 main push、移动 HEAD 整体合并、禁止任何短期分支及每次都等 GPP 发 Main 合并任务的冲突历史规则。INT-MERGE-01/02/03 是已经执行的首次集成，不重新派发；未验收代码不得按当时特殊授权进入 Main。若 Owner 后续有明确例外，按该次范围执行，不自动延续。

保留两个 Manager 已授权自主有限有序批次、既有修复额度与外部 gate：Agent 不等常规中间审核或 PR；Manager 可随时独立审核已交付单元并持续发布，不等全部 Roadmap。普通领域工程验收已委托 Manager，不再由 GPP/Owner重复审批；GPP 仅处理实际跨域/共享架构、特定产品/安全/资源决策、冲突和 Main 发布协调。Owner 产品/实机验收独立；若某任务明定为发布前置则须取得该证据。不能用 CI 或 Manager 工程验收替代它。

## 1. 产品及环境基线

WTK Standard：真人和确定性 Bot 使用同一 canonical 游戏规则、完整 UX3 真实交互与 Test Game。性能/容量测试和优化全部 HOLD；真实性能 benchmark 与完整对局专项 manual-only，须另获 Owner 授权，live OpenAI 禁用。功能 CI 与有界正常游戏 smoke 继续。

| 分支 | 所有者 | 正常交付 |
| --- | --- | --- |
| main | 正式产品；GPP / authorized Main integration actor | 接收已验收 PR；原 CI 自动部署 Production |
| feature/smart-bot-player | AI Manager + AI Coding Agent | 每个新单元同步 main，领域开发、公共 CI、Shared Staging 验证、独立验收、accepted-scope PR |
| ux3 | UX3 Manager + UX3 Coding Agent | 完全相同的同步/交付/验收/PR 流程，保留 UX3 实机要求 |
| ux-v2 | 历史参考 | 不继续开发或部署 |

没有长期 integration/release/foundation 分支，不推进历史 PR #3。仅当移动开发 HEAD 含未验收工作、分支专属 Workflow 或不安全差异时使用一次短期 PR-only head（从最新 main 生成已验收完整依赖范围，记录 provenance，合并/关闭后删除自己创建的 ref）。这不是长期第四开发分支，不要求普通每次都创建分支。不得擅自修改 branch protection 或原 Main CI。

**Main 是正式产品、公共代码/测试/依赖/配置/migration 基准；Production 是实际部署事实。** 区分最新 git main HEAD（可能有 docs 或尚在 CI 的 material）和最新实际已发布 material SHA/version。新单元同步最新 main，不回退到旧部署 SHA；若 Main 有正在运行或失败的发布，保留独立可做工作，针对实际冲突/故障协调，禁止把未核实状态说成 Production 已更新。

Production：three-kingdoms / three-kingdoms-db（3151997a-f69e-4a45-ab51-9e4fd062aeb3），https://three-kingdoms.dai-jinge.workers.dev；真实 BotProgressAlarm、独立 Queue/DLQ、production-bot-progress-v1。Shared Staging：three-kingdoms-ai-staging / three-kingdoms-ai-staging-db（62616495-59ea-4a9c-b669-2d3267a83cab），https://three-kingdoms-ai-staging.dai-jinge.workers.dev，CLOUDFLARE_ENV=ai-staging；BotProgressAlarm、aip-bot-progress-v1、three-kingdoms-ai-staging-bot-progress 及 DLQ。两套环境使用同一完整 Worker 功能、正式 migration、runtime flags 和公共测试；不同真实资源、凭证与数据，保留各自已存在的 DO migration identity。不得用 UX-only 或 AI-only Worker 覆盖 Shared Staging，禁止直接开发分支部署 Production。

AI/UX3 Manager 协调现有同一 Staging lock，覆盖 migration、publish、smoke、cleanup；人工实机窗口需要预约 exact SHA/version，其他分支不竞争部署；允许本地独立开发。沿用 AI 已有 post-activation 20 分钟总上限（活动验证最多14分钟、至少6分钟用于安全收尾）和各任务更严格边界，不加性能监控项目。不重复已验证的同一 source hosted smoke；共享锁不等于人机窗口管理。Main 不部署 Staging，不因 Staging 历史额外维护兼容。

### 1.2 产品和架构不变量

- Human/Bot 共用 canonical server executor、CurrentAction、合法性检查、物理牌守恒、actor 权限、actionRevision/CAS、防重放；Bot 只选合法候选，不另建规则引擎。
- AI runtime：D1 为持久事实，DO 为单房间唤醒/调度 owner，Queue 传递 Work，Worker canonical executor 以身份、revision、lease、budget、CAS 保证执行，保留 D74/D81/D85 等已验收安全机制和 D84 共享 Hero 选择。
- UX3：保留 FE-19 后的组件边界、RoomSession/Gateway/Store、单一 Room transport owner、public proof projection、PresentationCoordinator、H4/PAC/Console、Hand、SelectionSession、LayoutProvider；不要恢复巨型 page.tsx 或竞争性轮询、状态、卡牌/事件 owner。
- 只用真实服务端 committed public facts 和 exact identity/link/order 推断展示；不能从名字、DOM、动画、回合归属或隐藏数据推测合法性或结果。私有手牌、身份、viewer CurrentAction、tokens 必须隔离。重连/409/换 viewer 安全 resync，不重放历史动画。保持已验收 UX2 手机几何、read hold、真卡及响应时序。旧 GPP-ADR-001~006 在历史指南 §3 可查，已交付事实优先于当时的候选设计。
- Normal Game 默认允许 host 添加正常 Bot（不是强制加入），真人-only 也可玩；普通 Bot 由服务端控制。Test Game 保留 UX3 的 Test Player、受控切换、预设手牌；Test Player 与正常 Bot 不混用、不接管真正玩家。Production 测试能力须 server-enforced tester 权限，缺少则 fail closed；不把普通 host 当 tester，不开放 fixture/私有诊断。保持真实模型关闭。
- D1 使用唯一正式 drizzle/production migration 序列（空库、local、Staging、Production 同一 schema/历史）；常规新增 migration 随被验收功能进入 PR，已执行账本不可改写。环境身份与数据独立；不设计跨分支历史兼容。此前授权的 Production/Staging 一次性重置已经执行，不构成今后自动 reset 权限。


### 1.3 公共测试契约

三分支使用同一 npm 入口（lint/build/test:fast/test:api/test:browser:smoke 及既有 runtime 子入口）、Node/lockfile、公共测试代码/断言/注册、tests/local-worker-config.mjs、Runner、Playwright 与正式 drizzle/production。三个固定用途 profiles（legacy-api、bot-runtime、browser）从默认 Production build 派生隔离本地资源；同一 profile 不因分支、GITHUB_REF 或部署目标变化。真实本地 DO/Queue/lease 验证不能用 legacy 代替。新功能自带必要测试，随同 accepted-scope PR 进入 Main；之后另一分支同步。相同材料基线的 common test 集合与执行结果应一致；不同正在开发的功能可以有额外领域测试。仅部署目标 wiring guard、真实资源 guard、hosted smoke 属于目标特定 CD；可移植脚本/配置测试纳入公共集合，不将游戏功能测试隐藏到部署 job。性能/完整对局不自动执行。发现公共层缺陷由对应领域或 Main integration actor 修一次，随 accepted 修复 PR 进入 Main 后双方继承。不能在 Main 专设 skip、删除测试或改断言来合并。Main 原 deploy.yml 保持不变；已有 PR 事件执行 Lint/Fast/API/Browser，PR 不部署 Production；merge 后 push 才由原 workflow 自动迁移/build/deploy/health。

**2026-12-07 Owner 决定 — Shared Staging CI（R3，18:35，RELEASED）：** [STG-CI-01 R3](WTK_SHARED_STAGING_CI.md) 是当前直接授权执行任务。Integration Agent 一人负责修改并正常 push AI 与 UX3 两个远程分支的 CI、共用同一模板、关闭旧 hosted/cleanup 路径、实际 Actions 验证及允许范围内 Shared Staging 发布/只读 health/version，完成后由 GPP 审核。取消先实现模板再等 Manager 切换的旧分工及中间审批；不以历史 smoke failure、领域源码修复或 Manager 等待作为整个 CI 改造停工理由。保留本地 Browser/Lint/Fast/API/Runtime，禁止真实线上游戏及对应清理；实际权限/安全阻塞只停止受影响操作，不停止其他可完成工作。两个 Manager 不再分别实施 CI，后续同步自己的工作说明。Main 原 PR/push CI、Browser、Production CD、测试入口及保护完全不变；本次授权不包括 game 源码、资源/凭证、schema 或 Main material 修改。

**2026-12-10 GPP 共同架构决定 — [GPP-ADR-007](GPP_READ_WRITE_ARCHITECTURE.md)：** UX3 D22.65 / AI D102 已协调。GET-02 与 NET-01 归 UX3（UX3-READ-01）；AI 保留 canonical mutation/recovery、scheduler/timer/continuation。UX3 WP1-A/B 获准由 Manager 直接释放，精确 GET/roomState read 边界先行，保留 legacy checkpoint 和 POST trust；AI 独立已授权工作继续。GPP 管理唯一 writer/dependency matrix、共享 atomic write/revisions/schema/migration/HTTP/privacy/rollout；AI 是后续经批准共享写入协议唯一实施 owner，禁止两套 wrapper。服务器负责所有模式的已提交 autonomous continuation，普通 Human choice 不自动 pass；纯 Human 实施与 WP5 切换须有实际证明。Viewer-specific ETag/时间 overlay/隐私方向批准，wire/具体原子协议与后续批次仍需释放；D1 persistent Read Model HOLD，待 L1 证据及成本评估。保留 Action Revision/CAS、原 CI/CD、无 hosted gameplay/cleanup、无性能专项或事故复现。D102 仍 PLAN_FOR_REVIEW，本决定不启动 Agent 或额外预算。

## 2. 角色、文件与权威

Owner 最新决定 > 最新授权 Design/任务 > 本规范与各角色兼容永久流程 > 历史。技术事实由源码、实际 CI/CD、真实环境证据确认。

| 角色 | 职责 |
| --- | --- |
| Owner | 产品方向、外部验收、Agent 执行额度、费用/资源/破坏性操作授权 |
| GPP | 跨域产品/架构契约、统一测试和部署规范、协调 PR 重叠与 Staging/Production、独立发布核验；不重复普通领域验收 |
| AI Manager / UX3 Manager | 发现 Architect 已完成设计、管理依赖及有限授权、主动调查工程问题并协调 Agent 修正、独立审核交付、给出 ACCEPTED_FOR_MAIN / CHANGES_REQUESTED、安排或执行 accepted-scope PR 与合并、维护领域 ledger |
| AI / UX3 Coding Agent | 每单元同步 main、实施、focused 验证、push 本分支、CI/CD、实际 smoke/cleanup、自有 Handover、下一已授权单元；禁止自验收/自主 merge main |
| Main Agent / authorized integration actor | 按需协助构造/修复/合并 Manager 已验收 PR，维护原 main CI，跟进实际 Production 发布、处理真实集成问题；不重复实现领域功能或为每个 PR 单独派发任务 |

Manager 可在已有权限内独立合并符合条件的普通 accepted PR，或授权 Main integration actor 执行，不需要两者重复审批。涉及跨域语义/架构、具体任务要求的 Owner/device/PM gate、权限/费用/数据风险或实际冲突时才由 GPP/Owner 决定。Agent 可在 Manager 已记录验收后协助准备 PR，不能自行验收或合并。若缺 GitHub 权限，记录具体权限错误，不绕过 PR 直接 push。

文件：GPP Guide（本文件）为跨域常设规范、Status 为事实与关注项；INTEGRATION_PLAN.md 为 task-neutral PR/发布协议；INTEGRATION_HANDOVER.md 是 Main Agent 自有执行记录（GPP 仅为真实需要的授权集成任务更新，平时不改结果）。AI Design/Roadmap/Manager Guide/Agent Workflow 与 AI_PLAYER_HANDOVER.md 归各角色；UX3 Design/Manager Guide/Agent Workflow 与 UX3_HANDOVER.md 同理。Manager 不写 Agent 自有结果；GPP 不覆盖两领域活跃任务，Manager 按本次 Owner 治理授权对齐本分支常设文档。AGENTS.md 启动规则按实际分支保留，Main 的历史 UX2 路由不约束 AI/UX3；同步时避免 Main 旧副本覆盖领域 startup/workflow。不同 Codex 会话不假设直接通信，以 GitHub 文档、PR、Actions、准确 SHA 交接。文档 push 不启动休眠 Agent。

## 3. 开发 → 审核的持续循环（AI 与 UX3 完全相同）

### Manager 工程交付责任（Owner 2026-12-12，AI / UX3 常设规则）

Manager 是领域工程交付与独立验收负责人，不是 Architect、Owner 和 Coding Agent 之间的传话者。既有 [F1.17 工程自主权](https://github.com/dmoneyUK/three-kingdoms/blob/baa0b706f1a694aeca27b00f1a2d0a4e2db314c2/docs/AI_PLAYER_ARCHITECT_ENGINEERING_AUTONOMY.md) 的角色原则适用于两个领域，保留各自授权和技术合同。

- 遇到失败、异常、Agent BLOCKED 或不完整交付，Manager 主动读取实际 candidate diff、相关完整源码与调用链、配置、测试、原始日志、执行环境及 pinned baseline；自行判断根因、影响范围、置信度和剩余未知，区分产品缺陷、回归、测试/fixture/环境问题、架构问题及外部权限阻塞。不能仅转述 Agent 报告、只看通过率，或要求 Architect 代做普通工程调查。
- Manager 在已授权范围及剩余额度内自主组织工程闭环：分析证据 → 明确需要验证/纠正的行为、边界与验收 → 通过现有通道协调同一 Agent → Agent 实施及提供证据 → Manager 独立检查实际修改、测试断言及回归 → CHANGES_REQUESTED 或 ACCEPTED。普通可修复问题不自动 STOP 整项任务；不依赖 Owner 转发或逐轮批准。Agent 可选择符合现有设计的实现细节，Manager 不代替 Architect 选择架构，也不让 Agent 自行验收。
- 基于真实证据比较等价 baseline/candidate（环境、文件范围、profile、版本与初始状态）；复用有效证据，只补受影响的验证。保留失败、skip、exit code 及证据关联；禁止通过放宽断言、删除测试、伪造证据、绕过安全控制、无依据延长超时或替换不等价测试来获得虚假 PASS。不能证明则明确未知和下一步，而不是推定无关。
- Manager 负责推动安全、有限、证据驱动的修正迭代，交付根因、具体改动、回归证据、独立验收及残余风险；保留 Manager ledger、Agent handover 及实际 ACK。只有真实架构偏离/合同冲突升级 Architect，真实共享冲突升级 GPP，额度/权限/外部资源或产品决定升级 Owner。安全关键 STOP、全部必需验收、local-only/material/CD、migration、activation、费用资源等原边界不变。不得新建任务或重命名绕过授权；额度耗尽或无安全可执行项时停止并记录解除条件。持久消息不等于 Agent 已收到或启动。



1. Architect 在最新 Main 基线上预设计完整 finite ordered batch，明确 task ID、依赖、语义、文件范围、功能测试、真实 CD gate 和终止条件；Manager 发现最新设计，核对依赖、授权与执行额度，释放合格单元。一次授权一个有限可执行批次，不以 Roadmap 或宽泛意图代替 task 合同。Agent 一次只执行一个单元。
2. 每个新 task/unit 开始前（包括批次内部下一项）Manager 规划、Agent 实际 fetch origin/main + 自己远程分支，检查 worktree、ancestry，记录 exact Main SHA、领域 base、实际发布 material。Main 已是 ancestor 则跳过 merge；否则正常 merge 最新 Main 到本开发分支，保留未完成领域代码、最新领域 Design/Guide/AGENTS/Handover/branch-only deployment workflow，保留 Main 共同 code/tests/migration。普通机械冲突 Agent 处理并 targeted 验证；实际语义或共享 owner 冲突报告文件/两 SHA/建议，由 Manager/GPP 解决。不 force push/reset、blanket ours/theirs 或直接把另一个开发 HEAD 合进本分支。正在执行单元不因 Main 新提交强制中断，在安全边界同步；真正安全冲突例外。docs-only sync 不触发额外 material CI；必要同步和新任务可同次完整 push。同步不是新的功能交付或修复额度重置。
3. 按领域 task 合同完整实现、focused tests/lint/build（必要）、push 本分支；检查 exact material CI 全部必需 jobs、授权 Shared Staging 真实版本/smoke/cleanup。普通失败由 Agent 在既有额度内按日志自主修复，不重复请示、不改断言/skip、不做性能。AI 沿用 AUTO-9 每 submission round 的已授权初始提交和最多4次修复、Manager 有证据的同任务 corrective round；UX3 依 Owner 直接额度，GPP 不统一改数值或重置。真实技术/外部边界或额度耗尽按领域规范升级，不新建 task 逃避预算。
4. 所有工程交付条件通过后，Agent 记录 PENDING_REVIEW 与 immutable material SHA、base Main、CI run/jobs、Staging version/游戏/cleanup、repair history、剩余限制。Handover 保留 compact batch ledger；若已授权 successor 的前置满足，立即执行下一项（先同步 Main），无需等待审核或 PR。最终 batch gate、显式外部门槛或真实 blocker 才停止，不自选任务。
5. Manager 独立读实际 source/diff/callers/tests/CI/CD，而不是让 Agent 执行独立审核。可在任何已完成单元边界审核，不必等 Roadmap/batch 完结。只对精确 material SHA / 完整依赖范围记录 ACCEPTED_FOR_MAIN，或 CHANGES_REQUESTED 指明具体修复。与未验收或失败单元有依赖的范围暂不 promotion，独立无冲突工作可继续。工程接受与产品/实机接受、PR 合并、Production 发布分别记录；不把绿 CI 或 PENDING_REVIEW 当接受。

## 4. Accepted-scope PR → Main → Production

完整细化执行见 R6。Manager 先查最新 main、现有 PR、实际 ancestry/diff；已等价集成不重复 PR 或 merge。验收范围可以是一项或连续已验收 batch prefix，不夹带正在执行或未验收任务。若开发 HEAD 整体已验收且没有分支专属部署差异可直接作 PR head；否则从最新 main 准备短期 PR-only head，挑选完整依赖及必要共同测试/migration，记录 accepted original SHA → PR head 的实际 patch mapping。保留 Main workflow 和 main startup/治理；不将 AI/UX3 专用 Staging workflow、私有权限、未验收功能、任务队列覆盖进 main。不得因 cherry-pick 失去必要依赖；后续同步需识别等价已合并变更，避免重复实现/PR。

PR 写明准确 scope/accepted SHA/main base/head/排除项/测试及 Staging 证据，审核真实 diff。检查 GitHub mergeability 和原 Main PR CI（Lint/Fast/API/Browser），PR 上 Production deploy 必须 skipped。base/head 变动就核实实际候选及变更影响，必要时按现有 CI 更新候选；普通机械集成无需再次领域完整验收，但实质变化必须重新审查受影响内容。docs-only PR 按原 paths-ignore，不制造 material commit。两个 Manager 的 PR 有重叠共享接口或 migration 时按实际依赖顺序合并，后一个更新 base/验证，不加额外发布平台或统一审批会。Manager 或授权 Main actor 在必需条件满足后正常 merge，原 main push CI 自动发布，不另外手工部署。正常 PR merge 即授权发布后果；不能将此前一次性 D1 reset 变成自动流程。

Main actor/GPP 监看 exact merge SHA 的实际 push CI、正式 migration、build、Worker version/health、必要实际功能 smoke/closure。领域 Manager 可以直接核实/记录；GPP 对跨域或实际 Production 问题独立审核，不对每个普通 PR 重复同一套审批。CI 失败定位实际日志，公共集成缺陷由 Main actor 协调修复，领域缺陷由对应 Manager/Agent 纠正并用已验收范围 PR；不得跳过验证、直接推 main、盲回滚、反复重部署、改规则或数据 reset。真实权限/产品/数据/安全阻塞向 Owner 给具体证据。部署成功与功能 smoke 成功分开。Main 最新状态成为下个新任务同步基线，两分支自然同步，不每次强制另派两个同步任务；若有真实同步/部署缺陷可作独立必要任务。

## 5. GPP 每次工作的执行规范

- 新会话读取本 Guide、Status；刷新 main/AI/UX3 heads、最新领域 Design/Workflow/Handover、当前 PR/CI 与真实相关源码；不反复读取无变化历史。
- 按 Owner 请求审核、设计或协调，独立核对 exact material 和真实日志，不根据报告猜测。常规领域工程验收由 Manager 完成，不重复审核已通过事项。若跨域冲突，写具体 owner/契约/修复范围，安排给正确 Manager，不让两个 Coding Agent 同时改同一 owner。
- 任务明确负责人、输入、步骤、验收、外部边界和停止点；仅真实需要时更新 Main Handover，不重发已完成任务，不为 routine accepted PR 增加 GPP gate。Status 保存当前发布 ledger（task/accepted SHA/PR/merge/CI/version/限制）及真实阻塞，历史用 immutable Git links。Handover/Design 更新保持并发安全，不覆盖 Agent 未完成工作。
- 中文沟通、任务和报告；英文代码、commit message；日志原文。不得承诺后台工作或文档更新自动启动 Agent。

## 6. 常设产品路线（不自动授权）

- G / GAME：Normal human-only、human+deterministic Bots 的真实玩法，按 AI Roadmap 完成 Hero/skill/card 覆盖及安全策略；单次 smoke 不等于完整对局或所有武将支持。GAP-01 为 AI Manager 维护，GPP 做跨域复核。
- UX：保留已验收 FE-19、H4/PAC/Console、Draw Journey 等实际完成范围；未验收的 iPhone、UX2 残余（普通回合权威 §10.90、实机 §10.83、A/B discard owner §10.82 等）按当前 UX3 Manager crosswalk 和真实最新状态处理，不重复派发旧任务。
- M / MULTI-ROOM 和性能资源专项全部 HOLD，待 Owner 人工监督单独批准；SCALE、GP-* 历史提案不自动生效。GET-02 read architecture 已移交 UX3 并合并 NET-01 / UX3-READ-01，按 GPP-ADR-007 的有界架构/正确性范围执行，不恢复性能专项。安全/隐私/环境隔离不暂停。保留历史 G/M/S 目标作为未来证据标准，不当作首次集成前置。
- 规则参考：仓库 docs/OFFICIAL_CARD_REFERENCE.md、docs/STANDARD_HERO_REFERENCE.md、docs/STANDARD_108_DECK_MANIFEST.md，必要时查 https://wtkgames.com/generalCard/ 。不擅自改规则或使用未经授权官方卡图。


## 7. 新对话启动

“担任 WTK Game Product Planner，读取 main/docs/GAME_PRODUCT_PLANNER_GUIDE.md、GAME_PRODUCT_PLANNER_STATUS.md、INTEGRATION_PLAN.md；刷新三个工作分支、最新 Manager/Agent Handover、PR/实际 CI/CD。遵循 GPP-04 和 AI D92/UX3 对齐规范；不重复首次集成、不修改活跃任务，按我的下一条要求审核或协调。”
