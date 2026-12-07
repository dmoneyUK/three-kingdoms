# WTK Shared Staging CI — 统一开发分支验证及部署契约

**版本：STG-CI-01 / 2026-12-07**  
**Owner 决定：** AI Bot 与 UX3 的 Staging CI 必须一致；CI 不执行浏览器模拟测试；不得影响 Main CI/CD。  
**权威范围：** 仅覆盖 feature/smart-bot-player、ux3 的 Staging 验证/部署；与 [GPP-04](GAME_PRODUCT_PLANNER_GUIDE.md)、[R6](../INTEGRATION_PLAN.md) 配合使用。对其公共测试契约中开发分支必须自动运行 Browser 的旧要求，本决定仅在 Staging 路径替代；Main PR/push Browser 保持原样。保留 R6 持续交付、Manager 审核、权限、额度和 accepted-scope PR。  
**状态：** Owner 已决定目标；本文件定义统一契约和有界实施建议，尚未实际改变 Workflow、凭证或部署。由 GPP 统一释放一个跨域 CI 实施任务，两个 Manager 在安全任务边界切换。不得自行重开旧任务。

## 1. 当前差异（仓库事实）

核查 main d8c221b15cd800b8b4ab98a9fbd987f3204149d4、AI 0d8023c6ee2ac789669605689c0beb048d8b71a2、UX3 cbe7fbd4a153005a53f19f92410986740979fbd0。执行前刷新准确 SHA，保持各自未完成工作。

- Main 与 AI 的 .github/workflows/deploy.yml 当前相同 blob 1ebf769c9c46e757d9120c681a89298ef9112ec8。含 Main/UX2/AI push 和 PR 触发、Lint/Fast、API、Browser、AI Staging deploy 和 Production deploy。Main push 自动 Production；Main PR 不部署。**Main 的所有这些既有行为本任务不修改。**
- UX3 .github/workflows/ux3-ci.yml blob 377506c6d8814886c126a408c93768deda89f381，独立 staging-config、分区 full-rule lint、API、Browser、Shared Staging deploy；大量内联独立 config/版本/清理断言。
- 同一 package.json blob b4984c0589ec2da795fd7e4f24a39bb3778463ba；现有公共 npm 入口已统一。Node 22.13.0。AI 整体 lint，UX3 分区 lint；两者必须都覆盖全部同等规则和文件，不得漏 GameRoom。
- AI 在验证 canonical prefix 后自动 apply 正式迁移；UX3 要求已完成 canonical ledger，不能迁移。UX3 独立从 Handover 读取 baseline marker；重复 marker 曾导致 predeploy fail，尚未创建房间却执行 cleanup。统一后不再从自然语言 Handover 解析部署授权。
- AI 与 UX3 已共享名为 cloudflare-deploy-refs/heads/feature/smart-bot-player 的锁（AI workflow-level、UX3 deploy job-level）；不能因重构产生不同锁，或在可重入的 caller/callee 同时加同一把锁。锁必须保护 migration 至 cleanup 与 final version readback。
- AI D99 在进行 CI 修复；UX3 D22.56 VISUAL-01 有部署前检查修复。旧任务在安全边界协调，不能靠新 CI 宣称旧失败通过。UX3 Handover 记录 run 47880717208 未写入 Cloudflare；AI run 47877341973 的既有 hosted liveness/closure 失败仍需实际核实和处置。以上是源码及 Handover 证据，当前 live Worker/room/queue 不在本次文档核查范围。

## 2. 唯一标准流水线

| Job（统一名称） | 内容 | PR/push | 写 Cloudflare |
| --- | --- | --- | --- |
| staging-lint-fast | npm ci、全规则 ESLint、默认 Production build（本地测试基准）、npm run test:fast | 两分支 | 否 |
| staging-api | npm ci、默认 Production build、npm run test:api，保留 legacy-api 与 bot-runtime 真实本地 D1/DO/Queue profiles | 两分支 | 否 |
| staging-config | ai-staging build、生成目标校验、部署/迁移安全脚本 Node 测试和 dry-run（本地、无凭证） | 两分支 | 否 |
| staging-publish | 上述 gate 全绿，持有统一环境锁及授权，按 §4 迁移/部署/版本验证/一次有界 HTTP API smoke/清理 | 仅授权开发分支 push 或经明确授权的重跑 | 仅 Shared Staging |

相同源代码、依赖、Node 版本、环境、测试注册、规则、资源 guard、重试策略和 timeouts 使用同一规范。保留当前 API runner 的串行 shard 与注册完整性检查、真正 runtime 测试、已声明 manual-only 性能/完整对局文件。新领域功能可增加正常测试，但不能独立改变 common profile。lint 使用同一 full-rule 分区策略（若 UX3 当前分区确能覆盖完整文件集合，作为共同实现；否则用完整 lint）；证明 GameRoom 和其余文件覆盖等价，不能借资源问题关掉 React Compiler 规则。采用 Node 22.13.0 + npm ci + lockfile，不修改依赖。普通测试失败按现有 Manager 额度和日志处理，不扩大 timeout/删断言/skip 来过关。

**Staging 不运行任何实际浏览器模拟：** 不安装 Chromium/Playwright browsers，不运行 test:browser、test:browser:smoke、Playwright spec、headless browser/DOM 视觉自动化，不上传 Playwright 报告，也没有 browser job 或 browser required needs。保留源码中的 browser tests、现有 npm scripts、Main 的 browser job、Main PR/push 检查。Node 源码/组件/状态/投影测试和不启动浏览器的纯逻辑测试可以继续；文件位于 tests/browser/ 并不自动代表浏览器模拟，必须核查实际 runner/import/调用，不允许间接启动浏览器。用 HTTP fetch/curl/Node 的真实应用 API smoke，不是浏览器测试。真实手机/浏览器人工验收仍由 Owner/UX Manager 负责；需要实机证据的功能不得用绿色 CI 替代。单独授权的本地人工或针对性浏览器诊断不作为 CI 步骤。

## 3. 单一实现，避免 Main 受影响

设计：一份 reusable workflow（workflow_call），两个开发分支仅有最薄的 caller。不能再复制 500 行 YAML 或分别维护 deployment guards。

- 由独立 Integration Agent 与 AI/UX Managers 协调实现，放在现有一个开发分支的独立授权提交（建议 ux3 中 .github/workflows/shared-staging-reusable.yml，引用完整不可变 commit SHA；也可由 GPP 审核选择 AI 分支作为宿主）。无需增加长期分支，不依赖移动 main/ux3/AI HEAD。两个 caller 使用完全相同的 owner/repo/.github/workflows/shared-staging-reusable.yml@40位SHA。该 ref 上共同实现受 GPP 审核；修改需新版本、共同切换。调用时 checkout caller 的准确 source SHA，不是模板宿主的源码。验证 caller/ref/event/SHA，不接受自由输入覆盖 Worker、D1、Queue、路径、命令或环境。公共的可执行 guard/脚本也必须来自同一审核版本或验证 blob 等价，不能 YAML 一致而执行各自漂移的 guard。游戏源码、测试与 migration 从 caller candidate checkout。不可直接信任任意未验收代码作为有凭证 guard；资源验证和部署 orchestration 来自审核过的固定实现，凭证仅有界部署步骤可用。
- AI 分支现有 deploy.yml 同时承载 Main 路径。切换时仅在 AI 自己分支停用旧 AI push/目标为 AI 的 PR 触发及旧 Staging deploy 路径；保留 Main PR 的既有 job、名称、命令、依赖。新 caller 只针对本分支；UX3 以新 caller 替代原 ux3-ci.yml 独立实现。杜绝同一 push 两套 CI/两次部署。若测试断言绑定旧 workflow 路径，调整分支专用 wiring 测试使其检验新同等/更强的真实安全合同，不改共同游戏/API测试和 Main 专用 guard。需要 Main 共享测试变更才能通过时停止，提交独立影响分析，不擅自改 Main。
- Main 仍使用当前原 deploy.yml，生产流程、现有 required checks、PR/push Browser、依赖、Production migration/build/deploy/health、资源、权限均不变。Main 不运行新 Staging caller；不因本任务推送 material 文件到 main，不改变 Main 的 branch protection、repository secrets、Production token/Worker/DB/DO/Queue。Main PR 仍使用原完整 Main workflow；尤其不能因 PR head 的 AI trigger 修改而减少 Main 验证。采用现行 accepted-scope PR-only head（从最新 main 准备已接受功能及完整共同测试/依赖），剔除 staging caller、模板、分支 CI overlay、专用 guard 差异；合并前验证 PR head 上原 Main deploy.yml blob 与当时 main 完全一致，且无新增/删除 Main workflow 或影响其测试入口的变更。若整个开发 HEAD 含这些差异则不得直接 whole-head merge。每次同步 main 保留分支的 Staging overlay，检查未复活旧 AI/UX3 deploy trigger。禁止改变 GitHub Actions 主分支保护来解决 Staging 问题。
- 在两个 Manager 安全边界协调共同切换；先验证模板调用/本地事件矩阵，确认旧 workflow 不会同时部署；切换不得引起非预期 Cloudflare 写入。保留现有 staging-only 权限，如无法证明与 Production 凭证隔离则暂停远程 deploy，报告 GPP/Owner；不能为建立新 Staging token 修改 Main 现有授权。无权限绕过、无远程变更测试、无新付费资源。文档提交不自动启动 Agent。

## 4. 同一 Staging 部署事务

1. Gate：验证 caller 为授权 feature/smart-bot-player 或 ux3，确切 SHA 的三个 job 成功，最新 main material ancestry、当前分支 material、授权候选未过期。PR/fork/review/任意 ref/main 不进入部署。只允许当前任务授权的候选。文档-only 不触发 material CI。两分支固定同一环境锁，过渡期间兼容现有锁；等待人工保留窗口结束，不能取消正在 mutation/smoke/cleanup 的 run。
2. Build：CLOUDFLARE_ENV=ai-staging，dist/server/wrangler.json。固定 Worker three-kingdoms-ai-staging、URL https://three-kingdoms-ai-staging.dai-jinge.workers.dev、DB three-kingdoms-ai-staging-db / 62616495-59ea-4a9c-b669-2d3267a83cab、DB binding、BOT_PROGRESS_DO/BotProgressAlarm（aip-bot-progress-v1）、BOT_CONTINUATIONS、three-kingdoms-ai-staging-bot-progress 与其 DLQ，drizzle/production。校验生成配置实际路径、无额外 binding/route/cron、无 Production ID 3151997a-f69e-4a45-ab51-9e4fd062aeb3、无 external DO/共享资源、无 sentinel；维持当前已批准 flags（live AI false、正常 Bot true、其他测试/诊断按最新批准值），不由 CI 自选。采用两个现有 guard 的强约束并集，统一维护一份配置合同。dry-run。
3. Baseline：锁内读回当前实际 Worker version/tag/100% traffic、migration ledger，记录机器可读本次 run receipt；部署前重新核对实际 version 与 receipt、candidate SHA/main material。人工保留窗口优先，遇未知/失败上一版本、未闭合 smoke、活动测试房间或资源风险先阻塞并告知 Manager；不得自动覆盖，不用硬编码 Handover 标记作为持续运行授权。未知真实状态不判成功。
4. Migration：两个分支采用完全相同的 canonical ledger policy。先 read-only verify-canonical-prefix。完全相等则 NOOP；只有已审查、当前任务明确包含的 append-only canonical migration 且确认现有两个分支兼容、获现有明确 Staging migration 权限时，在锁内对唯一 staging D1 apply 一次并复核 exact ledger；否则 pending/不兼容/未知 prefix 统一 BLOCKED，GPP 协调授权，绝不自动 reset/rebuild/删除表/修改已执行文件或触及 Production。保留原脚本纯验证入口，禁止用重建入口替代。普通无 migration 的任务不得产生远程 schema 写入。
5. Publish：exact candidate、同一构建来源及 config，统一 tag 格式（branch/run/attempt/SHA）、部署一次。校验 Wrangler deployment/version/100% traffic、HTTP health/root 与可用的 build marker，分别记录 CI/部署/功能状态。不得以 HTTP 200 代替版本证明。
6. Hosted smoke：复用现有 scripts/run-ai-staging-hosted-smoke.mjs 的 Node HTTP API 普通 1 真人+3 真 Bot 测试；不启浏览器，不用强制测试夹具或手动 scheduler。保留武将选择、真实 Bot/真人操作、稳定交接及私有投影断言；不降低成功阈值、不把 deadline 失败说成通过。现有 180s 外层 smoke cap 和内部更严格 deadline 不扩大；每 material 一次，已有有效同源证据不重复；不运行完整对局、容量、性能 benchmark。保留现行 post-activation ≤20min（活动验证≤14min，至少6min 安全收尾）及任务更严限制。
7. Cleanup：在创建房间前初始化证据，记录确切房间及创建状态。仅当确已创建或有受控待确认的创建记录时进行正常 idle expiry/认证 readback；若确认未进入创建步骤，标记 NOT_STARTED/NOT_APPLICABLE，不额外制造 missing evidence failure；若创建状态不明，标记 UNKNOWN/BLOCKED，绝不当作未创建。已创建必须验证 finished 与零 active work/lease 等既有清理合同，失败则明确 BLOCKED；不扩大清理范围、不直接删除游戏数据、禁止新的 hosted room 直到安全处理。保留主要失败原因，不被 cleanup 噪声覆盖。最终版本/流量仍一致，上传脱敏 JSON/必要日志，不含 token、私有手牌/身份、不上传私有 context。
8. 输出各 stage 独立结果：VALIDATION、CONFIG、MIGRATION（NOOP/APPLIED/BLOCKED）、DEPLOY、HOSTED_SMOKE、CLEANUP、FINAL_VERSION；记录 source SHA、Main baseline、template SHA、Actions run/job、version ID、迁移摘要、首次失败点、恢复边界。整体只有必需阶段满足才 GREEN。发布成功但 smoke 失败不能说 CI 通过；旧失败证据保留。单次失败不自动做性能修复/改游戏规则/回滚。

## 5. 实施分工和验收（待 GPP 释放）

**STG-CI-01A — Integration Agent：** 从精确当前 main/AI/UX3 读源码和现有 tests，提交公共 reusable workflow、共用 guard 与离线矩阵测试的有界方案；用独立 worktree/授权宿主 ref，禁止写 main material，禁止 Cloudflare 实际部署作为模板开发验证。列出 exact allowlist、caller/source/template mapping、旧路径关闭和迁移权限差异。先离线和 CI-only 验证，远程 push/切换由 GPP 与 Managers 协调。每步保持原 Main CI。不可自行修改 game/runtime/UX、公共 Main runner、migration SQL、资源或依赖。

**STG-CI-01B — 两个 Managers：** 在 D99/VISUAL-01 现有任务安全边界记录真实状态；由各自 Agent 只修改本分支 caller/旧 Staging wiring 与 branch-specific workflow tests。Manager 自行重定义自己的 Design/Agent Workflow/Guide，引用本契约和固定 template SHA；Agent Handover 归自己维护，保留未闭环问题、原修复额度和真实证据，不因 CI 政策更改清零。切换前双向确认无竞争部署。GPP 审核一份公共实现；不让两 Agent 独立重写同样脚本。

**STG-CI-01C — GPP 独立验收：** 
- 矩阵覆盖 AI/UX3 push、PR、Main push/PR、fork/review、docs-only、过期 SHA、错误目标、无审批 migration、未启动/创建失败/已创建 cleanup、上一 smoke 未闭合、竞争部署。证明 Staging 只运行同一 template/no browser；Main PR/push 原 job/命令/依赖/触发器保持原样；模板本身不自触发；无双 deploy。检查 API runner 不间接启动 Playwright 浏览器。
- exact source 的两个分支实际 CI 验证成功；先无远程写的 check-only 验证模板与调用，再在现有授权/预约下按顺序分别交付实际 Staging candidate（不得仅为了验证模板重复创建房间或覆盖未经清理的失败版本）。同一模板 SHA、同一 jobs/guards、同一 migration/cleanup policy；允许领域代码和测试数量不同。真实 smoke/closure 失败分别定位 CI wiring vs product defect，不能用模板整改掩盖。保留失败则不宣布完整 cutover PASS。
- 对 main 当前工作流路径和 blob 做只读前后比对；确认无 Main material push、无 Main release rerun、无 Production 操作。后续 accepted-scope PR 做相同防护。Main 的 Browser 继续由原 CI 执行。
- 任何真实 Cloudflare 权限/资源、生产变更、性能/完整对局工作均不属于本任务。权限不足、未闭合房间、不可避免 Main CI 变更、需要额外文件/新依赖时暂停并提交具体 blocker。

**完成定义：** 两分支 Staging 共用唯一审核过的 immutable workflow/guards，实际没有自动浏览器模拟，部署和清理安全合同一致，Main 原 CI/CD 不变。Manager 更新自身工作流程并以相同状态字段报告。当前文件仅定义标准，未声称新流水线已经上线。
