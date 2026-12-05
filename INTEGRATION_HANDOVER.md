# INT-MERGE-01 — Production Handover

**执行状态：** 指定源码已在 `main` 集成，现有 GitHub Actions 已成功完成 Production Migration、Worker 部署和 Smoke。交 Game Product Planner / Managers 独立审核；本记录不代表 Agent 自行验收。

## 源码与合并证据

- Worktree：`/Users/jingedai/.codex/worktrees/integration-merge-01-20261205/WTK`，branch `main`。
- Owner 指定 AI Bot SHA：`cbd025c3543439a2b70d2c9028561412ce08ac9b`；真实 merge commit：`60560805c64b6c77088055dfcebbbc8032fc622e`。
- Owner 指定 UX3 SHA：`0f730edacee7b5279658e4a426dbd56212e22af5`；真实 merge commit：`0a8ab87041bc9f2e01c0286a36322ff56ff2b3ef`。
- 本地既有 ancestry 还包含 UX3 R6 merge `6b882aa270091f02c67a19dec459464e3aa7e47d` 和先前 `origin/ux3` merge `a8fdbfa5c88baee3f6fe3fdf961c71cff989a1a6`（对应当时 UX3 tip `eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f`）；按“保留已完成本地合并”要求原样保留。本次没有改动 AI Bot 或 UX3 分支。
- 拉取并合入的执行前 `origin/main` 文档基线：`8e7c2de357a2380f90ab9847a20c8030380d5be2`。
- Production 配置提交：`4dcac09e0e6f88c6f533ddae008a249c37dac355` (`feat: configure production bot runtime`)。
- CI 修复提交及最终部署源码 SHA：`03c59e98b23c0ecbdea7a7913a37d5fb741ffe80` (`test: isolate legacy API harness from production runtime bindings`)。
- 精确 AI/UX3 pins 均是 `main` 的祖先。`.github/workflows/` 与 Main 原配置一致；workflow blob `0a51c47f3cac5c9d57a9ed804222fa4f0860f8da` 未改。PR #3 仍为 OPEN，未合并。

## 首轮 CI 失败与 Manager 审核摘要

首轮部署 CI：`47546766500` — <https://github.com/dmoneyUK/three-kingdoms/actions/runs/47546766500>，源码 SHA `4dcac09e0e6f88c6f533ddae008a249c37dac355`。

- Lint/Fast、Browser Smoke、Bot Runtime 专项（90 tests）通过；API job 未通过，因此 Migration/Deploy 没有启动。
- API 失败集中在 `tests/api/bot-scheduler.test.mjs` 的普通 legacy scheduler shard 与 hourly-limit opt-out shard。完整 API 日志记录两次执行分别有 36 和 34 个失败用例；这是同一测试文件重复运行，不是 70 个不同根因。失败响应集中为：`409 {"error":"The Bot execution lease expired before canonical mutation.","stale":true}`。
- 复现路径是 `createBotGame()` -> `/__test/run-bot-step` -> Hero 选择。合并 Production 默认配置后，`tests/run-tests.mjs` 仍用含 `BOT_PROGRESS_DO`/Queue 的 Production 生成配置运行 legacy scheduler。该测试入口没有 runtime lease fence，因而触发真实 Bot lease guard。Production Bot 运行时代码的 lease guard 按预期 fail closed；直接根因是本地 API harness 没有将 legacy shard 与真实 Queue/DO runtime 隔离。
- **Agent 的错误：** 合并后只做了有针对性的配置/源码检查，Push 前没有在顶层 Production DO/Queue 配置下运行普通 API shard；因此未提前发现 harness 的旧环境假设。首轮 CI 暴露后，我又先把它当作源码运行故障排查，随后才用本地复现确认。这个验证疏漏属于 Main 集成工作，不归因于 AI Bot 或 UX3 分支单独测试失败。
- 修复仅改 `tests/run-tests.mjs`：普通 API 测试生成一次性的本地 Wrangler 配置，不挂载 Bot DO/Queue/DO migration；保留 Production D1 migration path 和 Production 原始构建配置。专用 Bot Runtime shard 仍使用隔离 AI Staging Worker/D1/Queue/DO。没有删测试、改断言、改 workflow 或放松 lease guard。
- 修复后本地普通/opt-out scheduler 各 `37 pass, 1 skipped`；Release Contract + AI Staging 配置测试 `27/27`。完整 CI 重新运行后 API 与专用 Bot Runtime 均通过。

**请 Manager 重点审核：** merge commit ancestry 是否对应指定 pins；`tests/run-tests.mjs` 的 legacy 隔离是否没有屏蔽 Production runtime 覆盖；专用 Queue/DO runtime 测试和 Production 实测是否足以证明 Bot canonical lease 机制仍受保护。AI/UX 分支自身的历史 CI 本次没有由我重新执行或重新判定。

## 最终 Actions 与 Production 证据

- 最终完整 CI：`47548103410` — <https://github.com/dmoneyUK/three-kingdoms/actions/runs/47548103410>；`headSha` 为 `03c59e98b23c0ecbdea7a7913a37d5fb741ffe80`，结论 `success`。
- 成功 job/step：Lint and Fast（含 release/config contract tests）、API Tests、Browser startup and room smoke、`db:generate`、Build、Deploy Worker、Production Smoke。
- CI 先从 Production 读到唯一 pending migration `0015_production_bot_runtime.sql`，随后在真实 `three-kingdoms-db` 上执行成功（9 SQL commands，Migration 状态 `✅`）。部署后 `npx wrangler d1 migrations list three-kingdoms-db --remote` 返回 `No migrations to apply!`。
- Production Worker：`three-kingdoms`；Worker Version ID：`6c2fc76c-7b2f-4ea6-a4c2-b2715a110f6f`。同一 run 的 Deploy job 环境变量 `NEXT_PUBLIC_BUILD_SHA=03c59e98b23c0ecbdea7a7913a37d5fb741ffe80`，Deploy Worker 日志记录该版本上传及路由生效。Wrangler 部署列表把来源标为 `Upload`，不单独提供源码 SHA；SHA 与版本的关联证据来自上述精确 SHA Actions run 和 deploy log。
- Production D1：`three-kingdoms-db` / `3151997a-f69e-4a45-ab51-9e4fd062aeb3`。
- Production Durable Object：`BOT_PROGRESS_DO` -> `BotProgressAlarm`，migration tag `production-bot-progress-v1`；Queue producer/consumer 均部署到 `three-kingdoms-bot-progress`。DLQ 为 `three-kingdoms-bot-progress-dlq`。实际 Queue IDs：`0e2f7c4f8cea434a9da89179ee3fa468` 和 `209c69f94ca04d9d8cab5871b6eef16b`。
- 部署运行变量：`BOT_AI_ENABLED=false`、`BOT_DEMO_ENABLED=true`、`BOT_TEST_MODE_ENABLED=false`、`BOT_DIAGNOSTICS_ENABLED=false`、`BOT_DIAGNOSTICS_PRIVATE_STAGING=false`。没有启用 OpenAI 或 Production 测试能力。
- CI Production Smoke 成功；部署后实测首页 HTTP `200`，`/api/health` 返回 `{"ok":true,"worker":"available"}`。

## 有限 Production 游戏验证

- 创建一次普通 Human + 3 genuine Bot 房间；无 Test Player、`test_room=0`。Host 正常开始游戏，三名 Bot 均通过 Bot Runtime 完成武将选择并进入 Playing。
- Host 成功执行正常摸牌与服务端要求的弃牌操作。之后实际观察到 Bot 回合推进并向 Host 发出 `Bumper Harvest` 选择；在完整对局开始前停止进一步游戏操作。
- 隐私检查：认证 Host 投影含其私有手牌；匿名 GET 的 `myHand` 长度为 0，所有公开玩家投影中的 `handCards` 均为空，没有读到 Bot 手牌身份。
- 临时房间 ID `189d0ba1-94a6-4b40-b301-0b7742611411` 经现有 `expire_inactive_room` 路径关闭，读回 `status=finished`、`phase=finished`、`test_room=0`、active Bot work=0、active Bot lease=0；没有直接改写或删除 D1 数据。阈值边界首次调用 HTTP 200 但仍为 playing；只读 ledger/room 查询确认 idle 已超过 5 分钟后再调用，Worker 随后正常关闭房间。

## 遗留事项与审核交接

- Production Test Game 没有实际启动或清理：已部署 `BOT_TEST_MODE_ENABLED=false`，没有创建 `test_room=1` 房间。项目安全约束要求已认证的 tester 身份；普通 Host 身份不足以授权。若 GPP 需要 Production Test Game 验收，需先提供/确认已有 server-side tester 授权入口及测试操作身份；不能仅为测试开启生产入口。
- `npm ci` 曾报告 36 个依赖 advisories（1 low、16 moderate、17 high、2 critical）；本任务未做 advisory 分类或依赖升级。CI 另有既有 React Hook lint warnings、Node 20 action runtime deprecation warning，但 job 成功；未在本任务修正。
- 未读取或修改 Shared Staging D1/资源；未 Push AI Bot/UX3；未合并 PR #3；未做性能、容量或完整对局测试。
- 当前已将源码推送至 `origin/main`。本文件变更只属于交接记录；按 Main workflow 的 `**/*.md` `paths-ignore` 不触发 Worker 部署。等待 Game Product Planner / Managers 独立审核，不自行宣布审核通过或开始下一阶段。
