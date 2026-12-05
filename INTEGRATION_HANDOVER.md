# Main Integration Handover

## 当前任务：INT-MERGE-01 — 本地源码集成完成，等待 GPP 独立审核

更新时间：2026-12-05 11:48 UTC。此记录描述本地 `main` 候选，不代表 GPP 验收、GitHub 发布或 Cloudflare 部署。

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

### 已读回的远端证据与未核实项

- GitHub Actions [47506601448](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47506601448)，head `210043b426d025a6433d5cd02dfdcd66fd67f8db`：Staging config guard、Lint/Fast、API、Browser 均成功；`Deploy UX3 to Shared Staging` 失败，Smoke skipped。部署日志显示旧 UX3 bundle 仅绑定 D1，Cloudflare 返回 10064：新 Worker 版本未导出既有 `BotProgressAlarm`。日志显示部署步骤失败，未创建新 Worker version；本地候选现已包含真实 class/export、queue handler 和对应 Staging 配置。该 Run 不是本地候选的 CI。
- 本轮没有调用 Cloudflare API/凭证、写入资源、部署 Worker 或执行远程 D1 Migration。Owner 已说明 Production 与 Staging 数据库结构相同且无需 Migration；本轮未重新读取云端 Migration Ledger，因此没有额外作出云端 schema/ledger 结论。
- 代码中的 D1 schema、`drizzle/0013`–`0018` SQL 文件及对应 journal/snapshots 已并入；本地 API tests 使用隔离的本地数据库。云端资源是否仍与配置一致需由后续已授权的 Staging 验证确认。
- 本地 `npm run db:generate` 没有产生新文件，但发现 AI pin 中 `drizzle/0018_bot_room_scheduler_budget.sql` 未列入 `drizzle/meta/_journal.json` 且没有 `0018_snapshot.json`；该 SQL 把 `actions_reserved` CHECK 上限改为 400，而 `db/schema.ts` 与 snapshot 0017 仍为 200。没有擅自调整 AI 已审核迁移或 schema；AI Manager/GPP 需在任何依赖新 Drizzle 迁移生成的 Production 发布前确认这项差异及“不需要 Migration”的 Owner 决定。

### 当前状态与下一步

- 远程 `origin/main` 仍为 `317f21a097d55c572f82f6350fecb6befd57754c`；本候选仅在本地 `main`，未 Push、未创建 PR，因此 AI/UX3 Managers 目前还不能从 GitHub 同步此候选。Main Push 会运行原有 Production Migration/Deploy workflow；本轮没有触发该真实发布。
- GPP 请独立审核本地 Main 候选源码。候选发布到 GitHub 后，由 UX3 与 AI Bot Manager 分别同步 Main，再按共同 Staging 发布窗口恢复部署。
- UX3 Manager 同步后，必须先将分支 Workflow 中两处 `verify-ux3-staging-config.mjs` 检查改为 AI Staging 兼容的 guard（例如 `verify-ai-staging-config.mjs`），确认生成配置含完整 Bot DO/Queue/DLQ 与 Staging D1，再运行一次 Shared Staging 部署及精确版本 smoke。Main CI 不改。
- AI Bot Manager 同步 Main 并协调同一个 Staging 发布窗口。Staging 部署仍由对应 Manager/既有 Workflow 执行；本 Agent 未部署、未 Push、未合并远端 Main。

## 唯一待办

GPP 对本地源码候选 `6a6832a32b182583564053a3659e99f576089973` 做独立审查，并决定候选如何发布到 GitHub 供两个 Manager 同步。此交接不声明任务验收，也不启动后续阶段。
