# Main Integration Handover — INT-MERGE-02

**当前状态 — 2026-12-05：公共测试配置已在 Main 完成；源码 SHA `4a59320a17c657be1db9117dcfadbf005fdc8ec2` 的原 Main CI 全绿并部署 Production。CI 前的失败已定位为 Main 本地测试配置错配并修复。真实 Production Bot 冒烟停在 Hero 选择阶段，根因未定；本任务不作通过验收，交 GPP / AI Manager 独立复核。**

**授权记录：Owner 2026-12-05 18:51 UTC 授权合并 AI Bot 和 UX3 最新代码并经原 Main CI 发布 Production；不等待 S1/R6 独立 Manager review 或 Staging，保留 UX3 R6。最新 HEAD 的合并授权不等于独立功能验收。保持性能 HOLD、现有功能/隐私测试与 Production 安全。不重新做 INT-MERGE-01。**

## INT-MERGE-02 公共测试交付与失败分析 — 2026-12-05

### 源码与合并基线

- Main 源码、测试与实际部署 SHA：`4a59320a17c657be1db9117dcfadbf005fdc8ec2`。AI Bot `4b8a64379818499299876034556b6ec1e5adb54e` 和 UX3 `eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f` 均为该 Main HEAD 的祖先；AI merge commit 为 `70aa769b94c63d4f20bb611f11bc0f73493bffb3`。只读 `git ls-remote` 复核时远端三分支仍分别指向这些 SHA 和当前 Main SHA。
- 本轮公共测试实现文件：`tests/local-worker-config.mjs`、`tests/run-tests.mjs`、`tests/run-bot-runtime-tests.mjs`、`tests/browser/worker-server.mjs`、`tests/run-api-suite.mjs`、`tests/run-fast-tests.mjs`。`package.json`、`package-lock.json`、Playwright 配置及 `.github/workflows/deploy.yml` 未修改；对照 `70aa769` 的工作流 diff 为空。
- `tests/local-worker-config.mjs` 从默认 Production build 派生固定的 `legacy-api`、`bot-runtime`、`browser` 本地 profile；所有 profile 使用隔离本地 D1/state 和 `drizzle/production`。Legacy API 去除 DO/Queue 绑定；Runtime 保留真实本地 `BotProgressAlarm`、Queue/consumer/DLQ 与 D1；Browser 使用同一 helper。测试不按 branch 或 `GITHUB_REF` 选配置，不连接远程数据库。
- `tests/free-budget-benchmark.test.mjs` 与 `tests/api/free-budget-runtime-benchmark.test.mjs` 依 Owner 的 Performance HOLD 移出普通自动执行，文件及手工入口保留。`tests/api/normal-bot-match-driver.test.mjs` 仍为既有 full-match manual-only。没有删除断言或常规功能测试。

### CI 失败的根因及纠正

- 失败 Run [47546766500](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47546766500)，HEAD `4dcac09e0e6f88c6f533ddae008a249c37dac355`（`feat: configure production bot runtime`）。Lint/Fast 和 Browser 成功；API 失败，Production deploy 被跳过。该 SHA 的父提交是 `c9fb154399b254fddcb21eafb7bb376fc985e4ed`；失败发生于 17:15 UTC，AI merge `70aa769` 于 19:12 UTC 才创建，且不在失败 SHA 的祖先链上。因此，这次 CI 失败不是 AI/UX 源码 merge 冲突造成的。
- API 日志有 36 个不同失败用例：34 个位于 `tests/api/bot-scheduler.test.mjs`，另有 `tests/api/free-budget-runtime-benchmark.test.mjs` 和 `tests/api/lobby-heroes-wei.test.mjs` 各 1 个。主要错误是 `409 The Bot execution lease expired before canonical mutation`；另有旧手动 Scheduler 断言实际消耗数为 `0`、预期 `3`。
- **这是 Main 集成测试配置的疏漏，责任在本次集成执行。** Main Production Wrangler build 已有 `BOT_PROGRESS_DO` 和 Queue 绑定，但旧 `tests/run-tests.mjs` 将该默认配置直接用于 Legacy API 手动 Scheduler fixtures。`--local` 只把 Cloudflare 资源留在本机，并不会移除 Worker 上的 runtime binding；fixture 因此进入了真实 runtime/lease guard 路径，和 Legacy Scheduler 预期不符。这个错配解释了为何开发分支原有 CI 通过、Main 当时的 API CI 失败；它不是可以忽略的测试问题。
- 已通过 `03c59e98b23c0ecbdea7a7913a37d5fb741ffe80` 先隔离 Legacy API 的本地 DO/Queue 配置，再由 `4a59320` 的公共 helper 统一 Legacy、真实本地 Bot Runtime 和 Browser profile。测试用例断言、lease guard 和 runtime capability 验证保留；常规 API 使用 Legacy profile，Bot Runtime 的 93 个用例仍在真实本地 D1/DO/Queue 上执行。此次纠正的是本地 Worker 配置，不是修改远程 Production / Staging 资源，也不是改游戏规则。

### 修复后的实际验证

- 精确 SHA CI [47561221972](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47561221972)：Lint 成功；Fast `1270/1270` 通过；API `580` 个用例、`578` pass、`0` fail、`2` skipped，其中 Bot Runtime shard `93/93` 通过；Browser startup/room smoke 通过；Build、Production deploy 及 CI `/api/health` smoke 成功。
- CI Production Migration 输出 `No migrations to apply!`；Worker `three-kingdoms` Version ID `118ba829-6b0b-4b26-b990-873214e813a9`。本次独立只读 HTTP 核验首页 `200`、`/api/health` `200`，返回 `{"ok":true,"worker":"available"}`。
- 现有 Main Workflow 未修改，部署仍由 Main 原 CI 完成。CI 仅验证本地 runtime 测试和 Worker 健康 smoke，不代表真实 Production Bot 对局通过。

### 尚未解决的 Production Bot 冒烟问题与复核请求

- 为执行真人 + Bot 基本功能验证，创建了一个普通（`test_room=0`、非 Test Mode）Production 房间，添加 3 个 Bot 并开始 Hero 选择。Human 选将后只有一个 Bot 完成选择；下一位 Bot 未继续，房间仍处于 `heroes`，无法据此确认正常 Bot 游戏可运行。
- 该房间只读 D1 记录显示：一条 Bot work 为 `consumed`、`attempts=1`、无错误；调度器 `actions_reserved=1`、`lease_until=0`；4 个座位中仅 Human 与一个 Bot 已选将。`heartbeat` 返回 200 后状态仍不变。Tail 未观察到 `bot_mutation_finish_deferred` 错误日志。当前证据不足以确定是 Production Queue/DO 调度、应用运行时还是其他原因，也不能把它归因于已修复的 Legacy API 配置错配。
- 该 Smoke 房间是普通房间而非 Test Mode。现有 `expire_inactive_room` 仅关闭已进入 `playing` 且空闲五分钟的房间；当前房间仍在 `heroes`，仓库未发现可关闭此状态普通房间的应用 API。没有直接修改或删除 Production D1 数据。该房间清理尚未完成，应由 Owner/Manager 选择有授权的安全处理方式。
- **请 GPP 审核上述 Main 测试配置失误、修复范围与精确 SHA CI 证据；请 AI Manager / 运行时负责人协助判定 Production Bot 停滞根因，并由 Owner 指定该普通 Smoke 房间的安全清理操作。** 在根因和清理得到处理前，不将 Production Bot 功能验证标记为通过，也不宣称 INT-MERGE-02 全面完成。

上一轮真实部署：源码 `03c59e98b23c0ecbdea7a7913a37d5fb741ffe80`，CI [47548103410](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47548103410)，Worker version `6c2fc76c-7b2f-4ea6-a4c2-b2715a110f6f`；[原 Agent 交付](https://github.com/dmoneyUK/three-kingdoms/blob/f3c23ad1f54472982363039e7a14c5c2b5335b6b/INTEGRATION_HANDOVER.md)，[独立审核](https://github.com/dmoneyUK/three-kingdoms/blob/8144fa22fb379bd616585557a097d16eae3b5a41/docs/GAME_PRODUCT_PLANNER_STATUS.md#3-main-agent--int-merge-01-独立审核production-pass测试合并范围有待纠正)。旧任务已部署，不重复执行。

## Step 1 — 获取两个最新远程 HEAD

在现有 main worktree 执行 git status、git fetch origin、正常同步 origin/main，不破坏本地工作。执行 git rev-parse origin/main origin/feature/smart-bot-player origin/ux3，记录一次准确 SHA 快照，使用这次 fetch 的两个 HEAD 作为本轮 merge 输入，不追逐无限移动的 HEAD。

18:51 GPP 实际核实：
- Main：8144fa22fb379bd616585557a097d16eae3b5a41。
- AI：4b8a64379818499299876034556b6ec1e5adb54e（比已合并 AI cbd025c3 多 5 commits，S1 material 0f574054adcca39b280868873214ac5f16e0efc5；CI 47478804973 成功）。
- UX3：eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f（已是 main ancestor，含 R6，无需重新 merge）。
若启动时远程有更新，记录并使用最新实际 HEAD。不要回到旧 pins 或引入其他分支。

## Step 2 — 仅合并新增代码

1. git merge-base --is-ancestor <AI_HEAD> HEAD；不是 ancestor 才执行 git merge --no-ff <AI_HEAD>。同样检查/合并 <UX3_HEAD>。真实 merge ancestry；不 cherry-pick 替代，不重做已合并工作，不创建新分支。两者均为 HEAD ancestor 才算合并完成。
2. 当前 AI delta 已核实仅三项 material 实现：ai/role-target-policy.ts、ai/target-pressure.ts、app/api/rooms/route.ts；既有 tests/ai-role-target-policy.test.mjs、tests/api/bot-card-scenarios.test.mjs 的 S1 增量及 AI 领域文档。合并 S1 的公开 HP/weapon threat 排序、ROLE-01 优先、合法候选和隐私不变量；route.ts 按真实三方 diff 保留 Main/UX3/Production 已有实现与 lease/CAS。禁止整文件盲目替换、引入 S1 以外自创策略。
3. 保留 Main 现有 Production 配置、正式 Migration（包括已执行 0015_production_bot_runtime.sql）、真实 BotProgressAlarm、Queue/DLQ、现有 CI harness 修复 03c59e98、UX3 FE-19/Draw R6、测试及 GPP 文档。当前 AI delta 无 db/schema.ts、drizzle 或 wrangler 改动；不重新整理迁移，不检查 Staging ledger、不重建资源。若最新 HEAD 有实际新 schema/配置才补 Production 缺项。
4. 保持 .github/workflows 原样（deploy.yml blob 0a51c47f3cac5c9d57a9ed804222fa4f0860f8da）；不引入开发分支部署 workflow、旧 branch-specific 工作规则覆盖 main/AGENTS 或 GPP 文件。领域文档可保留作参考，不能重新授权 Main 去执行领域批次。

## Step 3 — 测试范围纠正（只处理已证实问题）

1. 原样合并最新 AI/UX3 现有功能及安全测试；不新增测试文件/测试用例/新测试项目，不重复注册，不自行设计测试；仅允许接口/配置的必要适配并保留原断言语义。保留已验收的 03c59e98 本地 legacy harness 隔离、真实 runtime shard；不改变 lease、安全、隐私、游戏规则。
2. 按 Owner 已有性能 HOLD，暂停两项已在上一轮普通 CI 实际执行的性能 benchmark：从 tests/run-fast-tests.mjs 的 fastTests 移出 tests/free-budget-benchmark.test.mjs；从 tests/run-api-suite.mjs 的 shardGroups 移出 tests/api/free-budget-runtime-benchmark.test.mjs，并放入现有 manualOnlyFiles（与 normal-bot-match-driver.test.mjs 同为非默认执行项，注释分别说明性能/完整对局 HOLD）。保留两文件、既有手工执行入口与所有功能回归；保留 discovery/registration 完整性检查。不要按名字删除 ai-offline-benchmark、perf-baseline-metrics、功能限额测试或其他普通测试。不要运行这两个 benchmark。
3. 保留现有必要 Production 配置安全断言，不再增加同类用例；不要恢复与已上线 Bot 运行配置冲突的旧断言。先前 readiness 断言迁移问题如影响现有实际功能则报告具体差异，不为此新开测试项目或改 UI。
4. 确认 git diff --name-status 与实际两个 HEAD delta 一致，额外 material 只允许必要冲突修复及上述明确暂停项。记录本轮测试文件及注册差异；不得静默新增/删除其他测试。原 package CI 命令、Browser smoke 范围和 workflow 保持已部署版本，不增加新 gate。

## Step 3A — 统一三个分支的测试执行环境（Owner 18:58 新增授权，当前任务内完成）

Owner 要求：两个开发分支的每一项常规功能测试必须可在 main 执行并通过，测试配置、测试代码、注册、运行命令必须统一。**main 是唯一公共测试基准**。不允许针对 main 和 AI/UX3 使用不同游戏测试环境或为 main 特制跳过失败测试。Main Agent 先在本轮合并结果修复公共测试层，随后两个 Manager 同步；不等 Staging，不改 Production deploy workflow，不建新测试项目。如果本轮源码已经 push，则保留工作，在当前任务完成本节增量并跟进最后一个 material SHA。

### 3A.1 已核实的根因与文件

- Main 原 workflow 与 AI workflow 的常规验证都调用 npm run lint / build / test:fast / test:api / test:browser:smoke，Node 22.13.0。UX3 也调用这些测试入口（lint 曾分片，非不同功能测试）。无需另建流水线或更换 Production deploy job。
- Main 首次失败不是性能阈值：普通 API 使用新增 Production DO/Queue 的默认配置，legacy fixture 手动调度撞上 lease fence。03c59e98 仅给普通 API 临时配置去除 DO/Queue/DO migrations；真实 runtime shard 没改。
- tests/run-bot-runtime-tests.mjs 仍强制 CLOUDFLARE_ENV=ai-staging 并覆盖 dist/server/wrangler.json，使用旧 staging migration 链；tests/browser/worker-server.mjs 直接使用默认构建配置。三者都应收敛为下面的公共本地配置来源。已部署 Production D1 migration dir 是 drizzle/production；当前 staging 使用 drizzle，但其真实对齐属于后续 Managers。
- AI 历史 CI 47453613672、47478804973 确实执行并通过两项性能 Benchmark，UX3 没有；它们来自 AI，不是 Main 自创。执行 Step 3 的 HOLD 修正，不能再将这两项作为常规 gate。

### 3A.2 实施：统一本地测试配置，不新建云环境

1. 在 tests/ 下新增一个**公共配置 helper（不是测试文件）**，建议 tests/local-worker-config.mjs。所有 Worker-backed API/Runtime/Browser runner 使用它；禁止按 git branch / GITHUB_REF / 是否 main 选择测试行为。只接受显式测试用途 profile，例如 legacy-api、bot-runtime、browser，三分支相同 profile 必须产生相同有效配置；用途不同的既有 fixture 可保持不同，不能靠分支不同。
2. 只从默认 Production build 的 dist/server/wrangler.json 读取一次真实构建结果（确认 Worker three-kingdoms、正确默认环境、D1 migration dir 指向正式 drizzle/production，完整 BotProgressAlarm/Queue/consumer）。不要从 ai-staging build 派生普通测试；禁止修改原 dist/server/wrangler.json 或 wrangler.jsonc 的真实部署配置。运行本地测试前清除继承的 CLOUDFLARE_ENV、云凭证及非显式的 GAME_TEST_ override；若输入实际是 staging 或远程目标则明确失败，不静默选择另一套规则。
3. helper clone 默认生成配置，为本地测试生成独立临时文件（与原 artifact 同目录或正确重定位相对路径，保留 Worker entry/assets、正式 migration 路径）。使用固定本地测试 Worker/D1 名称与仅本地 fixture UUID、固定本地 Queue/DLQ 名称；所有 --local 运行使用独立 mkdtemp persist path。拒绝 remote:true、生产/测试环境真实资源写入和不安全绑定；删除远程账户凭证，所有 D1 apply/dev 均强制 --local，不调用 deploy/remote。不增建真实 Worker/D1/Queue，不修改生产部署 artifact。finally 清理临时配置/state；不输出 secrets。
4. 统一明确三种 profile：
   - legacy-api：保留 03c59e98 已证实的行为，移除 DO/Queue/DO migrations，仅在本地启用 WTK_TEST_CAPABILITIES=1、现有 deterministic Bot demo/诊断 fixture；保留当前 legacy 手动 scheduler 与 opt-out 的显式局部参数，不弱化 lease guard、不将该模式当真实 Bot runtime。
   - bot-runtime：保留实际 Production build 中 BotProgressAlarm、SQLite DO migration、Queue producer/consumer/DLQ、batch/retry 结构，名称替换为本地测试资源。使用同一正式 D1 migration 链；显式保留既有 runtime test 的 seed、fast pacing、hourly opt-out 及所需本地诊断/test capability，live AI=false。禁止 legacy fallback；保留 /__test/bot-runtime-capabilities 的真实 D1/DO/Queue/legacy=false 验证。不能用 fake DO/Queue 或手动 scheduler 代替 90+ 原真实 runtime 测试。
   - browser：保留当前已上线 Main 的完整 Worker runtime 默认行为及已有 Browser fixture/test capabilities；固定默认 Bot demo 和其他本地 flag，允许已有显式 fixture override（例如 BROWSER_BOT_DEMO_ENABLED），不依分支或远程变量决定。仅需要 legacy 的现有专用手工测试若有，使用明确 profile 而非隐式分支差异。
5. 修改 tests/run-tests.mjs 使用公共 helper，保留 GAME_TEST_FILES、显式测试模式、注册、timeout、退出码、cleanup、local-only fixture 的原功能。将 GAME_TEST_AI_STAGING_RUNTIME 改为明确本地 runtime profile（旧手工入口可兼容映射，不再表示远程 Staging）。普通 legacy shard 与 runtime shard 统一 migration path。
6. 修改 tests/run-bot-runtime-tests.mjs：不再 CLOUDFLARE_ENV=ai-staging 构建或覆盖默认 artifact。复用 CI 先前的默认 Production build；单独调用 npm run test:bot:runtime/cards/all 时，如没有有效默认 artifact 则用清洁环境执行原 npm run build；不要误用 stale/staging build。保留 --runtime/--cards/--all 及已有 manual-only 入口、原 seed/pacing/fixture；调用公共 helper 的 bot-runtime profile。删除硬编码 Staging 资源名称的本地 runtime 校验，替换为本地专用名称 + 完整 runtime binding + 正式 migration 校验，不能删真实 capabilities 检查。
7. 修改 tests/browser/worker-server.mjs：统一 helper/browser profile，D1 apply 与 dev 都指向同一临时 config、--local、独立 state。保留 restart/log/cleanup、Playwright 配置、原 browser spec 和 smoke 入口。所有 profile 的运行参数只取显式允许的本地 fixture override，不读取生产/Stage secrets。不要改变游戏源码、Production vars 或远程 D1 来让测试通过。

### 3A.3 实施：统一测试注册、部署 guard 与公共测试入口

1. package.json 中现有 lint、build、test:fast、test:api、test:browser:smoke、test:bot:* 为公共入口；保持现有 npm scripts 语义与 Main Workflow 文件不变。以合并后 main 的 package-lock.json、Node 22.13.0、Playwright/Wrangler 依赖为基准；不为每个分支定制 runner。Fast/API/Browser 现有功能回归全集保留，AI/UX3 新功能自带测试正常合入。执行 Step 3 的两个真实性能 manual-only 分类，不移除其他测试；完整对局继续 manual-only。测试 runner 不允许按 branch skip、改断言、增加无授权新测试。
2. 检查现有测试对分支 Workflow 的硬编码：tests/ai-staging-workflow.test.mjs 当前直接读 .github/workflows/deploy.yml，并要求存在 AI Staging job；main 原 workflow 没有该 job，此文件目前由 AI deploy job 单独执行，不在 common fastTests。tests/ai-staging-deployment.test.mjs 也由 AI deploy job 单独执行。将纯脚本/配置/版本验证等可移植的现有断言统一纳入公共 Fast；其中直接检查某实际部署 workflow 的断言保留为 deployment wiring guard，针对其真实目标执行，不在 common suite 里因 branch 缺 job 而失败或 skip。若现有文件混合两类断言，按职责最小拆分/重构已有测试逻辑并保留每项安全断言，不能新增测试用例、伪造 workflow 或删除真实部署校验。UX3 的 staging-config guard 同理：公共测试检查完整统一配置和隔离；真实目标/凭证/发布检查属于 CD。**每个共享功能/配置单元测试在三个分支都执行；真实部署目标 guard 与 hosted smoke 不属于共享本地测试，不允许把游戏功能回归藏到此例外。**
3. 公共 runner 输出实际 test file 列表、profile、正式 migration 相对路径、实际 case pass/fail/skip 数；可在现有 runner 输出最小必要信息，不增建证据平台、不加新测试 job。用现有注册及 git diff 检查无遗漏、无重复、无 branch-specific skip、无 benchmark 自动执行。手工过滤参数只用于明确本地调试，正常 CI 不设置过滤。

### 3A.4 验证本轮 Main 修复

1. 在同一次合并后的 main checkout，运行 npm ci、npm run build；用公共 helper 生成并检查三种本地 profile，确认不变更默认 artifact、正式 migration 一致、runtime 真实 DO/Queue、legacy 仅限本地。针对普通 scheduler（两种既有 quota case）、真实 runtime 与 Browser 的现有相关回归做必要本地验证；不增加测试、不跑性能 benchmark。完整 Fast/API/Browser 交给原 Main CI，不额外完整重复。
2. 正常 push main，实际 Main job 必须通过原完整 Fast/API/Browser；验证普通 API 不再发生 409 lease 环境错配、runtime 真实队列/DO 仍验证、Browser 使用统一配置、无性能日志。任何失败读日志，修 runner/配置真实根因，不能只让 main skip、关闭安全检查或给 main 配一份特殊测试。Production CI 原样部署。记录有效 profile/文件列表、最终日志与版本；如实际测试断言需改变业务语义，报告 Manager，不自行改游戏规则。
3. Main Agent 本轮交付的是公共测试基准及 Production 发布，不负责两个开发分支的实际同步；不能宣称三分支已对齐，直到后续 Managers 交付下述证据。

## Step 4 — Push 并完成 Production

执行 npm ci（依赖未变可复用）、npm run build、git diff --check，必要的针对性功能验证；不重复完整本地 CI。确认两个实际输入为 HEAD ancestor、Main CI 未变、Production 配置不指向 Staging，正常 git push origin main。无需额外审批。
用 gh run list --branch main --commit <SHA> 和 gh run watch <RUN_ID> --exit-status 跟进精确 CI。失败读取 gh run view <RUN_ID> --log-failed，范围内修复实际错误、push、跟进新 SHA；不降低断言、不启用性能测试、不更改 CI、不手工替代 Production 发布。按 Owner 额度执行，真实外部权限/安全/资源限制才报告具体阻塞。
CI 完成后核实 deploy job/migration、Worker version、root/health 及一次必要的正常真人+Bot bounded functional smoke；关闭测试房间。禁止 live model、full-match、性能/容量测试、生产测试后门。没有新 migration 就不制造 migration。

## Step 5 — Main 交付

更新本文件仅记录本轮实际两 branch HEAD、merge/final SHA、实际测试 diff、两 benchmark 不在普通 CI 执行的日志/注册证据、exact Actions、Production version/health/smoke、剩余问题。已部署的旧结果保留在 Git 历史，不重复审核。停止，交 GPP；两个 Manager 随后执行 Step 6；本轮 Main Agent 不操作开发分支或 Staging。

## Step 6 — Main 成功后两个 Manager 各自执行同步（不阻塞本轮 Production）

AI Manager、UX3 Manager 各自负责自己的 Agent，在 Main 最终 material SHA 和测试基准确定后：
1. Fetch 并 merge 最新 main（包括公共测试 helper、runner、package/lock、测试注册、正式 migration 和 Worker runtime），保留各自未合并的合法功能及已有测试；不 reset/force-push，不恢复旧 harness/旧 migration。不重复设计公共配置。
2. 公共 tests/ 文件、配置 helper、runner、package scripts、依赖版本、playwright 配置及正常验证命令与 main 在同一代码基线逐文件一致；新增领域测试只能由实际新增功能产生，不能改公共环境或隐藏测试。比较 git diff <main-material-SHA> HEAD -- tests package.json package-lock.json，列出合理新增领域文件；对公共 runner/config/已合并测试的差异清零。对同一已集成源码，三分支必须执行同一测试集合、同一 profile 和 migration，case 数及预期 skip 一致（新增领域代码未合入 main 之前可有新增测试，合并后必须全部继承）。
3. 两开发分支 workflow 的常规 lint/build/Fast/API/Browser 调用相同 npm 入口和 Node/依赖；UX3 lint 旧分片如有实际内存必要可保留相同规则的执行切分，不能少 lint 或少 test。清理只在开发分支额外重复运行的公共测试；实际 Staging wiring/config/hosted smoke 仍由 CD 验证。不要把 remote Staging smoke 当公共本地测试；不要让 main 执行真实 Staging 资源操作。
4. 各自同步 Shared Staging 的完整 runtime、正式 Production schema/migration、配置结构（实际资源 ID 保持独立）；既有历史差异由 Managers 在此阶段一次性解决，必要破坏性数据操作另获 Owner 授权，不能反向要求 Main 兼容。修正原 UX3 guard 拒绝 Bot bindings 的旧假设，用统一完整 runtime 的 guard；保留生产/测试隔离。两个 Managers 使用同一 Staging 部署锁，保持各自 workflow 不触发 Production。
5. 正常 push 各自分支，真实 CI 验证全部公共测试成功，完成 Shared Staging 实际部署和必要 smoke。报告实际 main base、分支 SHA、公共配置/runner 文件一致证据、三组 CI 对应公共测试文件和 case/skip 结果及实际 Staging version。GPP 复核三分支 parity 后关闭本问题。此 Step 由两个 Manager 在 Main 成功后执行，Main Agent 不另起分支或阻塞 Production。
6. 此后开发顺序：每次开发先同步已发布 main；新测试必须使用公共配置。开发分支通过 CI 后 merge main 时保留同一测试并执行；Main 如果需要修公共 harness，只修一次并由两个 Manager 继承。不同代码本身仍可能有真实 merge conflict/业务回归，不能以配置统一保证未来所有 CI 无条件通过；共同测试标准用于消除此类环境差异。

上文实际结果优先于本计划中的待办描述：Main 源码已合并、公共测试配置已实现并通过精确 SHA CI，Production 已由原 CI 部署；三个分支的公共测试 parity 尚未由两个 Manager 交付证明，Production Bot 基本功能与 Smoke 房间清理仍待复核。GPP / Owner 完成上述复核和操作授权前，不宣称任务全面完成。
