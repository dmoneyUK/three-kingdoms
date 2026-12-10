# WTK Shared Staging CI — 统一开发分支验证及部署契约

**版本：STG-CI-01 R3 / 2026-12-07 18:35 UTC**  
**Owner 决定：** AI Bot 与 UX3 的 Staging CI 必须一致；禁止自动执行真实线上游戏测试（Hosted Game Smoke）及其配套房间清理；保留本地 Browser Smoke；不得影响 Main CI/CD。Owner 18:09–18:10 澄清截图中红色两步才是移除对象，R2 替代 R1 的错误理解。  
**权威范围：** 仅覆盖 feature/smart-bot-player、ux3 的 Staging 验证/部署；与 [GPP-04](GAME_PRODUCT_PLANNER_GUIDE.md)、[R6](../INTEGRATION_PLAN.md) 配合使用。仅替代开发分支自动 Hosted Game Smoke/cleanup 的旧要求；原本地 Browser、Fast、API、Runtime 测试不变，Main PR/push 全部不变。保留 R6 持续交付、Manager 审核、权限、额度和 accepted-scope PR。  
**状态：RELEASED — 立即实施。** Owner 18:35 指定 Integration Agent 一人负责两个开发分支的全部 CI 改造、实际推送和 Actions 验证，取消 R2 的 A/B 分段交接及等待 Manager 实施的要求。§5 是当前可执行任务，覆盖其他文件的旧 CI 授权和等待条件；不是仅供评估的设计稿。Main CI/CD 保持不变。

## 1. 当前差异（仓库事实）

核查 main d8c221b15cd800b8b4ab98a9fbd987f3204149d4、AI 0d8023c6ee2ac789669605689c0beb048d8b71a2、UX3 cbe7fbd4a153005a53f19f92410986740979fbd0。执行前刷新准确 SHA，保持各自未完成工作。

- Main 与 AI 的 .github/workflows/deploy.yml 当前相同 blob 1ebf769c9c46e757d9120c681a89298ef9112ec8。含 Main/UX2/AI push 和 PR 触发、Lint/Fast、API、Browser、AI Staging deploy 和 Production deploy。Main push 自动 Production；Main PR 不部署。**Main 的所有这些既有行为本任务不修改。**
- UX3 .github/workflows/ux3-ci.yml blob 377506c6d8814886c126a408c93768deda89f381，独立 staging-config、分区 full-rule lint、API、Browser、Shared Staging deploy；大量内联独立 config/版本/清理断言。
- 同一 package.json blob b4984c0589ec2da795fd7e4f24a39bb3778463ba；现有公共 npm 入口已统一。Node 22.13.0。AI 整体 lint，UX3 分区 lint；两者必须都覆盖全部同等规则和文件，不得漏 GameRoom。
- AI 在验证 canonical prefix 后自动 apply 正式迁移；UX3 要求已完成 canonical ledger，不能迁移。UX3 独立从 Handover 读取 baseline marker；重复 marker 曾导致 predeploy fail，尚未创建房间却执行 cleanup。统一后不再从自然语言 Handover 解析部署授权。
- AI 与 UX3 已共享名为 cloudflare-deploy-refs/heads/feature/smart-bot-player 的锁（AI workflow-level、UX3 deploy job-level）；不能因重构产生不同锁，或在可重入的 caller/callee 同时加同一把锁。锁必须保护 migration 至 final version readback；旧流程中的 cleanup 必须安全结束后再切换。
- AI D99 在进行 CI 修复；UX3 D22.56 VISUAL-01 有部署前检查修复。旧任务在安全边界协调，不能靠新 CI 宣称旧失败通过。UX3 Handover 记录 run 47880717208 未写入 Cloudflare；AI run 47877341973 的既有 hosted liveness/closure 失败仍需实际核实和处置。以上是源码及 Handover 证据，当前 live Worker/room/queue 不在本次文档核查范围。

## 2. 唯一标准流水线

| Job（统一名称） | 内容 | PR/push | 写 Cloudflare |
| --- | --- | --- | --- |
| staging-lint-fast | npm ci、全规则 ESLint、默认 Production build（本地测试基准）、npm run test:fast | 两分支 | 否 |
| staging-api | npm ci、默认 Production build、npm run test:api，保留 legacy-api 与 bot-runtime 真实本地 D1/DO/Queue profiles | 两分支 | 否 |
| staging-config | ai-staging build、生成目标校验、部署/迁移安全脚本 Node 测试和 dry-run（本地、无凭证） | 两分支 | 否 |
| staging-browser | 保留现有本地 Chromium/Playwright Browser Smoke，使用统一 local Worker profile | 两分支 | 否 |
| staging-publish | 上述四个 gate 全绿，持有统一环境锁及授权，按 §4 迁移/部署/版本与只读 Health 检查 | 仅授权开发分支 push 或经明确授权的重跑 | 仅 Shared Staging |

相同源代码、依赖、Node 版本、环境、测试注册、规则、资源 guard、重试策略和 timeouts 使用同一规范。保留当前 API runner 的串行 shard 与注册完整性检查、真正 runtime 测试、已声明 manual-only 性能/完整对局文件。新领域功能可增加正常测试，但不能独立改变 common profile。lint 使用同一 full-rule 分区策略（若 UX3 当前分区确能覆盖完整文件集合，作为共同实现；否则用完整 lint）；证明 GameRoom 和其余文件覆盖等价，不能借资源问题关掉 React Compiler 规则。采用 Node 22.13.0 + npm ci + lockfile，不修改依赖。普通测试失败按现有 Manager 额度和日志处理，不扩大 timeout/删断言/skip 来过关。

**禁止自动真实线上游戏测试：** 不运行 scripts/run-ai-staging-hosted-smoke.mjs、scripts/initialize-ai-staging-hosted-smoke-evidence.mjs、scripts/close-ai-staging-smoke-room.mjs 或任何等价的线上房间创建、加入、开局、武将选择、出牌、Bot 调度、游戏写操作及对应测试房间清理；删除 Require successful smoke and verified normal room closure 等依赖上述步骤的 gate，不以 no-op 或假 PASS 替代。允许 curl/HTTP GET /api/health、首页及只读 build/version metadata 检查，不允许改用其他脚本间接执行真实游戏。保留本地 Playwright Browser Smoke（必须使用本地 Worker/隔离资源，不得指向远程 URL）、本地 Fast/API/Runtime/组件测试及全部已有测试源码与 npm scripts。真实设备验收规则不变；不自动启动额外真实线上游戏测试，今后如需此类测试须 Owner 新授权。旧 Hosted Smoke 失败或遗留房间不得伪造为通过或自动删除，另由 GPP 协调安全处置。

## 3. 单一实现，避免 Main 受影响

设计：一份 reusable workflow（workflow_call），两个开发分支仅有最薄的 caller。不能再复制 500 行 YAML 或分别维护 deployment guards。

- 由独立 Integration Agent 与 AI/UX Managers 协调实现，放在现有一个开发分支的独立授权提交（建议 ux3 中 .github/workflows/shared-staging-reusable.yml，引用完整不可变 commit SHA；也可由 GPP 审核选择 AI 分支作为宿主）。无需增加长期分支，不依赖移动 main/ux3/AI HEAD。两个 caller 使用完全相同的 owner/repo/.github/workflows/shared-staging-reusable.yml@40位SHA。该 ref 上共同实现受 GPP 审核；修改需新版本、共同切换。调用时 checkout caller 的准确 source SHA，不是模板宿主的源码。验证 caller/ref/event/SHA，不接受自由输入覆盖 Worker、D1、Queue、路径、命令或环境。公共的可执行 guard/脚本也必须来自同一审核版本或验证 blob 等价，不能 YAML 一致而执行各自漂移的 guard。游戏源码、测试与 migration 从 caller candidate checkout。不可直接信任任意未验收代码作为有凭证 guard；资源验证和部署 orchestration 来自审核过的固定实现，凭证仅有界部署步骤可用。
- AI 分支现有 deploy.yml 同时承载 Main 路径。切换时仅在 AI 自己分支停用旧 AI push/目标为 AI 的 PR 触发及旧 Staging deploy 路径；保留 Main PR 的既有 job、名称、命令、依赖。新 caller 只针对本分支；UX3 以新 caller 替代原 ux3-ci.yml 独立实现。杜绝同一 push 两套 CI/两次部署。若测试断言绑定旧 workflow 路径，调整分支专用 wiring 测试使其检验新同等/更强的真实安全合同，不改共同游戏/API测试和 Main 专用 guard。需要 Main 共享测试变更才能通过时停止，提交独立影响分析，不擅自改 Main。
- Main 仍使用当前原 deploy.yml，生产流程、现有 required checks、PR/push Browser、依赖、Production migration/build/deploy/health、资源、权限均不变。Main 不运行新 Staging caller；不因本任务推送 material 文件到 main，不改变 Main 的 branch protection、repository secrets、Production token/Worker/DB/DO/Queue。Main PR 仍使用原完整 Main workflow；尤其不能因 PR head 的 AI trigger 修改而减少 Main 验证。采用现行 accepted-scope PR-only head（从最新 main 准备已接受功能及完整共同测试/依赖），剔除 staging caller、模板、分支 CI overlay、专用 guard 差异；合并前验证 PR head 上原 Main deploy.yml blob 与当时 main 完全一致，且无新增/删除 Main workflow 或影响其测试入口的变更。若整个开发 HEAD 含这些差异则不得直接 whole-head merge。每次同步 main 保留分支的 Staging overlay，检查未复活旧 AI/UX3 deploy trigger。禁止改变 GitHub Actions 主分支保护来解决 Staging 问题。
- Integration Agent 直接负责共同切换；先验证模板调用/本地事件矩阵，确认旧 workflow 不会同时部署。通知两个 Manager 不再编辑 CI；无需等待 Manager 另行设计、批准或实现。切换不得引起非预期 Cloudflare 写入。保留现有 staging-only 权限，如无法证明与 Production 凭证隔离则暂停远程 deploy，报告 GPP/Owner；不能为建立新 Staging token 修改 Main 现有授权。无权限绕过、无远程变更测试、无新付费资源。文档提交不自动启动 Agent。

## 4. 同一 Staging 部署事务

1. Gate：验证 caller 为授权 feature/smart-bot-player 或 ux3，确切 SHA 的四个 job 成功，最新 main material ancestry、当前分支 material、授权候选未过期。PR/fork/review/任意 ref/main 不进入部署。只允许当前任务授权的候选。文档-only 不触发 material CI。两分支固定同一环境锁，过渡期间兼容现有锁；等待人工保留窗口结束，不能取消正在 mutation 或旧版 smoke/cleanup 的 run。
2. Build：CLOUDFLARE_ENV=ai-staging，dist/server/wrangler.json。固定 Worker three-kingdoms-ai-staging、URL https://three-kingdoms-ai-staging.dai-jinge.workers.dev、DB three-kingdoms-ai-staging-db / 62616495-59ea-4a9c-b669-2d3267a83cab、DB binding、BOT_PROGRESS_DO/BotProgressAlarm（aip-bot-progress-v1）、BOT_CONTINUATIONS、three-kingdoms-ai-staging-bot-progress 与其 DLQ，drizzle/production。校验生成配置实际路径、无额外 binding/route/cron、无 Production ID 3151997a-f69e-4a45-ab51-9e4fd062aeb3、无 external DO/共享资源、无 sentinel；维持当前已批准 flags（live AI false、正常 Bot true、其他测试/诊断按最新批准值），不由 CI 自选。采用两个现有 guard 的强约束并集，统一维护一份配置合同。dry-run。
3. Baseline：锁内读回当前实际 Worker version/tag/100% traffic、migration ledger，记录机器可读本次 run receipt；部署前重新核对实际 version 与 receipt、candidate SHA/main material。人工保留窗口优先，若只存在历史 smoke 失败/closure 未验证记录，不阻塞代码改造、push 或本地/Actions CI；Owner 2026-12-09 21:01 UTC 明确授权：即使存在未结束的 lobby/playing 房间，Staging 仍允许正常部署；不得查询房间状态作为部署前置条件，不得因房间数或房间状态阻塞发布，不得自动清理房间。明确人工保留窗口、独立资源/权限/迁移风险仍按既有规则处理。既往 smoke 功能失败不能自动归类为当前部署失败，也不能自动宣称已修复；不得盲目覆盖，不用硬编码 Handover 标记作为持续运行授权。未知真实状态不判成功。
4. Migration：两个分支采用完全相同的 canonical ledger policy。先 read-only verify-canonical-prefix。完全相等则 NOOP；只有已审查、当前任务明确包含的 append-only canonical migration 且确认现有两个分支兼容、获现有明确 Staging migration 权限时，在锁内对唯一 staging D1 apply 一次并复核 exact ledger；否则 pending/不兼容/未知 prefix 统一 BLOCKED，GPP 协调授权，绝不自动 reset/rebuild/删除表/修改已执行文件或触及 Production。保留原脚本纯验证入口，禁止用重建入口替代。普通无 migration 的任务不得产生远程 schema 写入。
5. Publish：exact candidate、同一构建来源及 config，统一 tag 格式（branch/run/attempt/SHA）、部署一次。校验 Wrangler deployment/version/100% traffic、HTTP health/root 与可用的 build marker，分别记录 CI/部署/功能状态。不得以 HTTP 200 代替版本证明。
6. Post-deploy：仅执行无游戏写入的 HTTP GET /api/health、首页、build marker、Wrangler deployment/version/100% traffic 读回；最终版本必须与本次部署一致。上传脱敏 JSON 和必要日志，不含私有状态或凭证。不运行 Hosted Game Smoke、测试房间初始化/创建/关闭/清理、对应验收 gate。取消本次 CI 对 hosted game 的强制依赖，不将其降级为 continue-on-error 或后台运行。旧流程的证据与脚本保留，历史遗留安全处置另行授权。
7. 输出独立结果：VALIDATION、CONFIG、MIGRATION（NOOP/APPLIED/BLOCKED）、DEPLOY、HEALTH、FINAL_VERSION；记录 source SHA、Main baseline、template SHA、Actions run/job、version ID、迁移摘要及首次失败点。明确 HOSTED_GAME_TEST=NOT_RUN_BY_POLICY（不是 PASS），不再要求 CLEANUP 本次证据。部署/健康成功不等于真实游戏功能已线上验证；不改旧失败结果，不自动做性能修复、游戏规则修改或回滚。

## 5. 当前唯一执行任务 — STG-CI-01 R3 / RELEASED

**Executor：Integration Agent；Reviewer：GPP。立即执行并交付两个真实远程分支，不再拆 A/B/C 等待或让其他 Agent 执行。** 允许在 feature/smart-bot-player、ux3 上提交并 push 本任务 CI 专用修改，执行正常 GitHub Actions 并在既有授权、现有资源及安全 guard 下正常 Shared Staging 部署/只读健康检查。无需再申请 push gate、第二分支授权或中间设计审批。不得改 main、Production 或游戏代码。两个领域 Manager 后续维护自己的工作说明，不承担此次 CI 改造，也不是完成本任务的前置条件。

### 5.1 最新起点（刷新而非强制回退）

- main 5ab7d278fe31dc9b602667753f4742543044f224（R2 文档）；AI 31857aef8fcd1636e71ae38eae2cde3554274c83；UX3 58f4527681e8ec262227b8e6f296026c089a4b7c。
- AI D99 因旧 CI 仍执行禁止的 hosted smoke/cleanup，明确暂停 material push；其五个本地未提交文件必须保留，禁止访问/覆盖/暂存/提交到本次 CI 任务。UX3 正在推进 VISUAL-01，保留其全部源码与未提交工作。使用独立 worktree，基于各自最新远程 tip；不 reset/force push，不把两分支功能代码相互合并。
- Main deploy.yml 当前 blob 1ebf769c9c46e757d9120c681a89298ef9112ec8，package.json b4984c0589ec2da795fd7e4f24a39bb3778463ba。记录开始/结束实际 blob；本任务不得改变。主分支可能正常接受其他任务，不能将他人合法发布归为本任务变更。

### 5.2 具体执行步骤（连续完成）

1. **先解决可执行路径，不做新架构研究。** 读取实际两分支 YAML、相关 workflow assertion、公共 runner。以已有 AI deploy.yml 和 UX3 更严格的 staging config/部署 guard 为基础，提取一个 reusable workflow（workflow_call）和必要公共 CI helper。仅复用现有脚本/检查、统一 full-rule lint、Build/Fast/API/本地 Browser、config/ledger/version/health、现有环境锁。不要增加新发布平台、新资源、依赖、环境或长期分支。优先采用现有一分支中无自动触发的模板 + 固定完整 SHA，或短期 CI-only ref 存放模板；选择后直接实施，不要求 GPP 预审。确保发布模板的首次提交不会触发旧 Hosted Smoke：可先在无部署触发的短期 ref 发布模板，再安全切换两分支。模板需被两分支以同一 immutable SHA 调用。无远程调用的本地检查先完成。
2. **实际修改 AI 分支。** 停用旧 deploy.yml 的 AI push/AI-target PR 自动 Staging 入口及旧 deploy-staging 执行路径，保留 Main PR 路径原行为；新增薄 caller，调用共同模板。移除自动 Hosted Game Smoke、初始化、房间 cleanup、closure gate 与仅为其服务的 artifact 步骤；不得 continue-on-error 或转后台。保持原 Main workflow 内容不被 promotion 带入（§3 PR-only guard）。同步必要 branch-only wiring tests；不得动 D99 功能代码或其五个本地修复。commit 并正常 push。
3. **实际修改 UX3 分支。** 将 .github/workflows/ux3-ci.yml 改为同一模板 caller，禁用重复的内联 CI/部署。移除相同 hosted/cleanup 步骤、Handover baseline marker 强制依赖。保留已有 UX3 gameplay、局部测试及真实设备验收。同步必要 branch-only wiring tests；commit 并正常 push。两 caller 除合法触发分支标识外使用相同模板、inputs、jobs、guard、migration、lock 和 deploy/health policy。
4. **验证真实 Actions。** 分别观察准确 AI 和 UX3 CI commit 的实际 runs/jobs 至终态。两个分支都执行相同 Lint/Fast、API/Runtime、local Browser、Staging config；没有 Chromium 指向线上游戏、没有真实 hosted 游戏、没有清理步骤；Main/Production job 不执行。正常在同一锁内串行部署到现有 Shared Staging，GET health/root，验证准确版本，不创建游戏房间。为避免竞争按顺序切换/执行；不要取消已进入云写入的旧 run。若实际 publish 存在明确安全/权限阻塞，不得绕过；仍须完成两分支 workflow 修改、push 和所有无云写入 CI 验证，记录精确失败日志及剩余最小操作。历史 smoke failure 或仅缺 closure 证据不是整个 CI 任务停工理由；不能因此要求用户重新批准 CI 改造。禁止为验证而修理/执行历史线上游戏或清理。允许既有权限下的只读安全检查，不新建任何房间。
5. **修复并交付。** CI wiring、共用 guard、workflow assertion 等本任务内失败直接修复并重跑，允许每分支初始提交 + 最多4次有证据修复；不等中间审批、不改 gameplay/test expectation 来过关。普通源码/test 失败保留日志交领域 Manager，不阻塞另一分支的 CI 统一；不能伪造 PASS。发现公共测试对旧 YAML 有硬编码时，优先在开发分支限定的 CI 测试/fixture 适配同等安全断言，禁止改 Main 的 runner、已接受功能断言、npm scripts。若必须改 Main、权限或实际资源才能解决，只停止该受影响操作，其余可交付部分继续。
6. **证明两分支一致和 Main 未变。** 从远程读取实际 caller/共同 template SHA、有效 trigger、job commands/needs、config/guard blob、固定锁、迁移策略；执行事件矩阵（AI/UX3 push/PR、Main push/PR、fork/review、docs-only、过期 SHA、错误目标、未授权 migration）。检查没有旧路径重复 CI/部署、没有生产资源引用作为部署目标、没有远程游戏测试间接调用。记录 Main deploy.yml/package.json 前后 blob 及无本任务 Main material push/Production 操作。以后 accepted-scope PR 必须剔除 branch-only CI 差异。
7. **结果交接，解除领域阻塞。** 把两个远程 commits、模板 SHA、Actions run 链接、每个 job 的真实结果、Staging version/health（或明确 blocked 原因）、Main 不变证据写入独立 INTEGRATION_HANDOVER.md（不覆盖领域 Handover；若写 main 的历史记录须保留历史结果且仅 Markdown，或使用独立任务交付文档）。通知 AI、UX3 Manager 新 CI 已可用的准确状态：新 material push 不再触发 hosted/cleanup；继续各自原授权任务和原修复额度，不再等待另一次 CI 设计任务。若领域源码未通过，不宣称其功能验收。GPP 在两个分支实际交付后独立审核，不是实现或 push 的前置门槛。

### 5.3 修改范围

允许两个开发分支 .github/workflows 下 Staging 相关 YAML、为共享 CI 专用的 .github 下 helper/test 或必要 scripts 中 CI-only guard、对应 branch-only workflow assertions、独立 Integration Handover/交付说明。模板和 helper 必须同版本审核/引用，执行实际 caller 源码测试；只给已核实安全步骤现有 Staging 权限。禁止修改 Main CI/CD、游戏/API/Runtime/UX 源码、公共 gameplay test、依赖、schema/migration SQL、Cloudflare 资源/凭证、其他 Agent 的未提交文件和 Handover。不得进行真实性能、全局重构、完整对局或线上 hosted 游戏。任何超出范围的问题记录为后续项，不作为本任务停止理由；真正外部权限/安全阻塞只暂停受影响操作。禁止使用旧任务报告作为替代交付。

### 5.4 完成定义

两个远程开发分支已经使用同一公共 Workflow（同一 immutable ref）和同等 CI/CD jobs/guards；全部旧 Hosted Game Smoke / room cleanup / closure gate 自动调用已移除；本地 Browser 保留；两分支实际 CI 结果可查，安全允许时完成正常 Staging 发布及只读 health/version；Main CI/CD 完全不变。仅写方案、仅本地实现、仅修改一个分支、只报告问题、等待两个 Manager 自己修改，均不算完成。若真实外部阻塞使部分验收无法完成，精确区分已推送实现与未通过的具体验收，不能宣称完整 PASS。当前任务已释放，立即开始，无需等待下一条指令。
