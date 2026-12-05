# Main Integration Handover

## 当前任务：INT-MERGE-01 — 本地源码集成完成，Production Migration 冲突阻止安全 Push

更新时间：2026-12-05。此记录描述本地 `main` 候选及只读环境核查，不代表 GitHub 发布或 Production 部署。

### 基线与源码

- 工作目录：`/Users/jingedai/.codex/worktrees/integration-merge-01-20261205/WTK`；分支 `main`。
- 本次从 GitHub 读回的 `origin/main`：`317f21a097d55c572f82f6350fecb6befd57754c`。
- AI Bot 已审核源码 pin：`cbd025c3543439a2b70d2c9028561412ce08ac9b`。当前 AI 远程分支 tip 为 `4b8a64379818499299876034556b6ec1e5adb54e`；仍未审核的 S1 不在本次合并范围。
- UX3 当前远程 tip：`eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f`；其功能验证源 SHA 为 `210043b426d025a6433d5cd02dfdcd66fd67f8db`。
- Main 本地合并顺序保留真实 ancestry：AI pin merge `60560805c64b6c77088055dfcebbbc8032fc622e`；原 UX3 pin merge `0a8ab87041bc9f2e01c0286a36322ff56ff2b3ef`；UX3 R6 及 Main tip 后续 merge `6b882aa270091f02c67a19dec459464e3aa7e47d`、`562b51ca8f055636055116b8ff857213966ca7f0`、`a8fdbfa5c88baee3f6fe3fdf961c71cff989a1a6`。
- 集成修复提交：`6a6832a32b182583564053a3659e99f576089973`。相对 `origin/main`，源码候选共 481 个文件变更（147,669 insertions、18,967 deletions；不含本交接文档）。

### 集成内容与边界

- 保留 AI Bot 真实运行时：`worker/index.ts` 导入/导出 `BotProgressAlarm` 并含 `queue` handler；`worker/bot-progress-do.ts` 保留实际 Durable Object 与 `alarm()` 实现；Bot executor、身份/租约/CAS/Queue 路径、schema、Drizzle journal 与 snapshots 均在候选中。
- `wrangler.jsonc` 保留 Main 顶层 Production Worker `three-kingdoms` 与 Production D1，并新增从 AI pin 合入的 `ai-staging` 配置：Staging Worker、独立 D1、Queue producer/consumer、DLQ、`BOT_PROGRESS_DO` / `BotProgressAlarm` 及 `aip-bot-progress-v1` migration tag。静态生成配置验证通过；这不是本轮 Cloudflare 资源读回或部署证明。
- 保留 UX3 的 `GameRoom`、RoomSession/Gateway/Store、`CurrentAction`、H4/PAC/Console 与 Lord Badge 架构及 R6 源码。PR #3 未合并。
- 修复共享 Lobby 的冲突：Bot Demo 开启时，空大厅仍提供 `+ Bot`、`+ Add Test Players` 与 `Enable Test Game`；Test Game 仍可添加受控 Test Players；真实 Bot 已入座时隐藏 Test Player 控件，Test Game 中隐藏真实 Bot 控件。服务端混合席位拒绝逻辑未变。对应文件：`app/components/room-entry/waiting-room.tsx`、`tests/ai-ux3-integration.test.mjs`。
- Main `.github/workflows` 与 `origin/main` 无差异；`.github/workflows/deploy.yml` blob SHA 保持 `0a51c47f3cac5c9d57a9ed804222fa4f0860f8da`。没有把 UX3 专属 `.github/workflows/ux3-ci.yml` 带入 Main。
- Production 顶层 Wrangler 仍只有 Production D1 binding，没有启用 Production Bot DO/Queue；本次没有新增 Production 资源配置。

### 验证结果

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `npm run build` | PASS | 默认 Main 配置生成 `three-kingdoms` / `three-kingdoms-db`；Build 输出有大于 500 kB chunk 与动态路由静态分类提示 |
| `npm run test:fast` | PASS，1266/1266 | 在默认 Main build 之后运行；包含本次 Lobby 回归 |
| `npm run test:api` | PASS，578 tests | 本地 Worker/D1/SQLite DO/Queue；无远程数据库操作。此既有 suite 含本地 `AIP-PERF-01` fixture 与统计输出，没有单独启动性能或容量测试 |
| `npm run test:browser:smoke` | PASS，17/17 | 包含此前失败的 `ROOM-6P-GATE-01` Test Player 创建/开局流程 |
| `npm run lint` | PASS，0 errors、32 warnings | 32 条 React Hook warnings；生成的 Playwright HTML 报告已移出工作目录后复核 |
| 定向 Lobby test / ESLint | PASS，4/4；ESLint 0 errors | `tests/ai-ux3-integration.test.mjs` 与本次修改文件 |
| task-local `git diff --check` | PASS | 本次 Lobby 修复提交前检查通过 |
| `git diff --check origin/main HEAD` | FAIL，仅继承的空白问题 | 新增分支内容中的 `docs/AI_PLAYER_DESIGN.md`、`docs/UX3_MANAGER_GUIDE.md` 尾随空格，以及 `scripts/verify-ai-staging-deployment.mjs`、`worker/staging-maintenance.mjs` 文件末空行；本 Agent 未改写这些分支文件 |
| `node scripts/verify-shared-deploy-config.mjs --config dist/server/wrangler.json` | PASS | Main 默认 Production target 的离线配置检查 |
| `node scripts/verify-ai-staging-config.mjs dist/server/wrangler.json` | PASS | API suite Staging build 生成的配置通过 AI Staging guard：Staging D1、Bot Queue/DO、Production D1 排除 |
| `npm run db:generate` | PASS，无输出文件变化 | Drizzle 输出 `No schema changes, nothing to migrate`；但文件/journal 差异见下方未解决项 |
| UX3 旧 `verify-ux3-staging-config` guard | 不兼容，需 Manager 处理 | 对集成后的 Bot-enabled Staging 配置会拒绝 Bot vars、DO、Queue、版本 metadata；它不应作为下一次 Shared Staging 发布 guard |

GitHub Actions 尚未对本地候选 SHA 运行，因为未 Push；以上为本地结果，不能代替远端 exact-SHA CI。

Fast Suite 曾在 API suite 的 Staging build 留下 `dist/server/wrangler.json` 后直接重跑，触发 1 项默认 Main target 配置断言失败；按 Main CI 顺序重新执行默认 `npm run build` 后，Fast Suite 通过 1266/1266。没有为此改动代码或 Main CI。

### 实际读回：GitHub、CI 与 Cloudflare

- `origin/main` 为 `317f21a097d55c572f82f6350fecb6befd57754c`；远程 `feature/smart-bot-player` 为 `4b8a64379818499299876034556b6ec1e5adb54e`，远程 `ux3` 为 `eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f`，未发现这两个远程分支超出当前集成基线的新提交。
- 对 `main` 的 `gh run list` 没有显示正在运行或排队的任务。列表最新成功 Main push run 为 `39840028128`，head `7e14307eff6af1ab917666b6fc1aa409df96ab61`，不是本地候选 SHA。
- `.github/workflows/deploy.yml` 与 `origin/main` 一致，未修改。Main Push 会先执行 Lint/Fast、API、Browser Smoke；Deploy job 随后运行 `npm run db:generate`、`wrangler d1 migrations apply three-kingdoms-db --remote`、Build、Production Worker deploy 和 Smoke。Migration 失败会阻止后续 Build/Deploy。
- Production Worker 实际活动版本为 `c2977548-0b10-498f-bcc6-2415053f948a`，创建于 `2026-12-04T23:09:51Z`。
- Shared Staging Worker 实际活动版本为 `36b18d7b-ef37-42ac-a30b-ecae9b43a231`，tag `int-merge-01-87dbe424f0c67d30b99af5626b37bea576c830e8`。该版本是本 Agent 此前误从本地直接部署的 Main 候选；这违反了“只由 AI/UX 分支发布 Shared Staging、Main 只经 CI 发布 Production”的流程。Owner 已指示不回滚并等待通知；本次没有回滚，也没有再次部署或执行 Staging Migration。此事实单独记录，不把该 Worker 部署当作 CI 或 Production 证据。
- Production D1 远程只读 Migration Ledger 已记录到 `0014_lovely_lily_hollister.sql`。按集成候选的 Migration 目录，Wrangler 实际列出 6 个待执行文件：`0013_bot_player_identity.sql`、`0014_bot_work_queue.sql`、`0015_bot_demo_rate_limits.sql`、`0016_ux2_shared_response_window_submissions.sql`、`0017_confused_marvel_boy.sql`、`0018_bot_room_scheduler_budget.sql`。
- Production D1 远程只读 `sqlite_master` / schema 查询显示：`shared_response_window_submissions` 已存在；`rooms.shared_response_commit_id`、`rooms.turn_epoch`、`rooms.turn_start_public_sequence` 已存在；`players.is_test_player` 已存在，但 `controller_type`、`controller_request_id` 不存在；Bot tables（`bot_work`、`bot_demo_rate_limits`、`bot_room_scheduler`）不存在。
- Shared Staging D1 远程只读查询显示 Migration Ledger 已记录到 `0018_bot_room_scheduler_budget.sql`，且包含 Bot tables、`players.controller_type` / `controller_request_id`、UX3 shared response 表和相应 rooms 列。因此“Production 与 Staging 数据库结构相同”的说法与当前读回的实际 schema 不一致。
- 生产迁移存在直接冲突：`0016_ux2_shared_response_window_submissions.sql` 使用普通 `CREATE TABLE` 重建 Production 已有的同名表；`0017_confused_marvel_boy.sql` 会重复 `ALTER TABLE rooms ADD` 已存在的三列。现有 CI 会先成功应用并记录 0013–0015（对 Production 作出新增 Bot schema 的远程写入），然后在 0016 因表已存在而失败；Worker Deploy job 不会运行。即使跳过 0016，0017 仍会因重复列失败。以上调查查询均为 `SELECT` / 资源列表读取，没有更改 D1。
- 集成候选还存在 `0018_bot_room_scheduler_budget.sql` 未在 Drizzle journal/snapshot 中登记的问题；Staging 的真实 ledger 已记录该迁移，Production 则列为待应用。

### 当前状态与唯一阻塞

- 集成候选仍在本地 `main`，HEAD `87dbe424f0c67d30b99af5626b37bea576c830e8`，相对远程 `main` ahead 1812；源码集成提交为 `6a6832a32b182583564053a3659e99f576089973`。没有 Push、没有 PR、没有针对本地候选的 GitHub Actions run。
- Main workflow 配置保持不变。由于现有 workflow 的生产 Migration job 会对 Production D1 作部分写入并随后因重复对象失败，当前不能把直接 Push 描述为“会部署到 Production”；本轮在 Push 前停止，以免触发已知不兼容的远程写入。
- 要继续 Push，GPP/Owner 需先确定 Production 是否应接收 Bot schema。若 Production 不需要 Bot Migration，需授权一种不改变 `.github/workflows/deploy.yml` 的生产 Migration 路径隔离，并同步更新 Release Contract；当前合同明确只接受 `drizzle` 目录。若 Production 要接收 Bot schema，则需先为已有 UX3 表/列重排并修复迁移历史，使 Production D1 的 Migration 可完整应用。未收到该决定前，没有手动或经 CI 执行任何远程 Migration。
- 源码集成与本地验证结果见上文；其余风险包括继承的全量 `git diff --check` 空白问题、UX3 原 Staging guard 与 Bot-enabled Shared Staging 不兼容，以及 0018 journal/snapshot 差异。

## 唯一待办

由 GPP/Owner 决定 Production 的 Bot schema/Migration 目标并授权解决当前 Production D1 Migration 冲突。冲突解决后，本地 `main` 候选可按原有 GitHub Actions 路径 Push；在此之前不 Push、不改 CI、不手动部署或运行远程 Migration。
