# Main Integration Handover

## INT-MERGE-01 — Production first / Owner 2026-12-05 16:50 UTC

**当前唯一任务：把指定 AI Bot 和 UX3 代码合并到 main，补齐实际运行所需的配置，通过原有 CI 发布 Production，并验证运行。** 本执行合同覆盖 R4/GPP-03 中所有多环境历史兼容、Staging 前置、重复本地全套验证及额外审批要求。无需重新设计架构，不重新开始已完成工作。Owner 已明确：Production 先运行，随后 AI/UX3 和 Shared Staging 向 Production 对齐。Main Agent 不做 Staging 同步或迁移。Owner 直接授权的具体 source pins/执行额度优先。

### Step 1 — 接续当前本地工作

1. 在现有 main worktree 执行 `git status --short --branch`、`git fetch origin`、`git log -8 --oneline --graph`，确认当前分支和已完成的 merge/修复。保留现有本地工作；非破坏性 merge 最新 origin/main 文档更新。已完成的步骤直接跳过，不 reset、force-push、另建分支或重开任务。
2. 默认已授权输入（如 Owner 另给了准确 SHA，则使用其指令）：
   - AI: `cbd025c3543439a2b70d2c9028561412ce08ac9b`
   - UX3: `0f730edacee7b5279658e4a426dbd56212e22af5`
3. 记下 origin/main SHA 与两个实际输入。使用 `git merge-base --is-ancestor <PIN> HEAD` 判断是否已合并，成功即跳过。不要自行换成移动 HEAD 或把 S1/R6 未独立验收的提交加入；不合并 Foundation PR #3。

### Step 2 — 合并代码

1. 对未合并的 AI PIN 执行 `git merge --no-ff <AI_PIN>`；解决冲突并提交 merge。对未合并的 UX3 PIN 执行 `git merge --no-ff <UX3_PIN>`；解决冲突并提交 merge。两次 merge 保留真实 ancestry，不 push 半成品。
2. 冲突处理按已定代码归属：server/game rules/AI runtime 使用 AI canonical 实现，UX client 使用 UX3 FE-19 GameRoom、RoomSession/Gateway/Store、单 transport owner；将 AI Lobby 添加/移除正常 Bot、Bot 状态、Hero 选择接入 UX3 实际组件。保留 main 独有代码。不要整仓 ours/theirs。
3. `worker/index.ts` 必须保留真正的 `BotProgressAlarm` import/export、queue handler；保留 `worker/bot-progress-do.ts`、Bot work/lease/CAS、canonical executor。普通 Bot 与 Test Player 分开，真人-only 可玩，Test Game 保留既有受控功能、server tester 权限 fail closed。禁止开启真实模型或生产私有诊断/fixture。
4. 合并 package.json、lockfile、测试 harness 与注册；保留两边功能及安全回归，既有 npm CI 命令继续覆盖合并后的代码。必要时 `npm install --package-lock-only` 解决 lockfile，再 `npm ci`。
5. .github/workflows 目录严格以最新 origin/main 为准，删除此次 merge 新引入的分支 workflow，不能删除 main 原有文件。用 `git diff origin/main HEAD -- .github/workflows`（以及未提交 diff）确认无变更。main deploy.yml 原始 blob `0a51c47f3cac5c9d57a9ed804222fa4f0860f8da`。不改变 CI 命令、测试范围或部署方式。

### Step 3 — 整理 Production 唯一数据库 Migration

1. 直接使用现有 Production D1 `three-kingdoms-db`（`3151997a-f69e-4a45-ab51-9e4fd062aeb3`）。执行一次 `npx wrangler d1 migrations list three-kingdoms-db --remote` 确认已执行/待执行基线；只有真实疑问才查询相关表 schema。不要读取或兼容 Staging ledger，不做多历史 fixture。
2. 合并 `db/schema.ts`，保留两分支实际需要的字段、表、约束、索引。保留 Production 已执行的 SQL 文件原样。
3. GPP 已对比默认两 PIN 的实际 SQL：UX3 `0013_fancy_marvel_zombies.sql` 与 AI `0016_ux2_shared_response_window_submissions.sql` 内容相同；UX3 `0014_lovely_lily_hollister.sql` 与 AI `0017_confused_marvel_boy.sql` 内容相同。每组仅保留一份正式 SQL。若 Production 基线确实止于 0012，直接保留 AI 的 0013–0017 序列及对应 `drizzle/meta`，移除这两份未执行的 UX3 重复 SQL 及冲突 metadata；0013 identity、0014 work、0015 rate limit 保留。若实际 Production 已执行其他文件，保留其历史，只补缺失变更。不要把已执行 SQL 删除/重命名。
4. 运行 `npm run db:generate` 检查最终 schema 与 journal/snapshot 一致；只补实际缺失的 migration。默认 AI PIN 的 journal 止于 0017；不要凭旧文档新增不存在的 0018，若 Owner 实际指定不同 PIN，以该 PIN 的源码和生成结果为准。检查不会重复建表或增加同名字段。空库直接使用这套正式 SQL 正常初始化，不增加独立空库兼容专项。
5. 不手工执行 Production D1 migration，交给原 Main CI。无需 Staging migration 检查、历史兼容、额外平台、回滚方案设计或跨环境验证才能 push。不得擅自删生产数据、修改已执行账本。

### Step 4 — 补齐 Production 运行配置和资源

1. 修改 `wrangler.jsonc` 的顶层（默认 Production），保留 name=three-kingdoms、main=worker/index.ts、现有 D1。AI PIN 的 Bot DO/Queue 只在 env.ai-staging 下，不能靠该配置让默认 Production 运行。直接将必要的真实运行配置补到顶层，而不是新增发布系统。
2. 在正确 Cloudflare account 下运行 `npx wrangler queues list`。生产队列如已存在则复用；如缺失，使用 `npx wrangler queues create three-kingdoms-bot-progress-dlq` 和 `npx wrangler queues create three-kingdoms-bot-progress` 补齐所需资源（这是本次必要的普通运行资源；若账号权限或新增付费要求确实阻塞，立即报告具体命令/错误）。不创建新 D1 或 Worker，不使用 staging 队列。
3. 顶层配置增加 DO binding `BOT_PROGRESS_DO` -> `BotProgressAlarm`；Production 首次注册该类时增加 `migrations: [{ "tag": "aip-bot-progress-v1", "new_sqlite_classes": ["BotProgressAlarm"] }]`，由现有 deploy 注册。如果该生产类/tag 已存在，则保持实际已部署的迁移历史，不重复注册。无需创建独立 DO 平台。
4. 增加 Queue producer `BOT_CONTINUATIONS` -> `three-kingdoms-bot-progress`；consumer 同一 queue，沿用已验收 AI 配置 max_batch_size=1、max_batch_timeout=1、max_retries=10、dead_letter_queue=`three-kingdoms-bot-progress-dlq`。若已有合法 production-only 名称，使用实际名称并记录。
5. 顶层 vars 依据实际源码设置 `BOT_AI_ENABLED=false`、`BOT_DEMO_ENABLED=true`（正常确定性 Bot 需要），`BOT_TEST_MODE_ENABLED=false`（除非现有 server tester 权限明确要求且安全），`BOT_DIAGNOSTICS_ENABLED=false`、`BOT_DIAGNOSTICS_PRIVATE_STAGING=false`；禁止 `WTK_TEST_CAPABILITIES=1`、live OpenAI、legacy scheduler 与真实 DO/Queue 竞争。保留现有安全的 Test Game 入口；若普通 Bot 有实际其他必要配置，按源码补齐，不设计新功能。可添加 version_metadata binding CF_VERSION_METADATA 以便版本证据。
6. 原有 staging env 如已随代码合并保留即可，不要求修复其配置、DB 或资源。本次只确认默认 Production 绝不指向 staging/sentinel 资源。不要构建/部署 Staging。

### Step 5 — 本地最小验证并 Push

1. 运行 `npm ci`（若 Step 2 已执行且依赖未变则跳过）、`npm run build`、`git diff --check`；针对实际冲突运行必要的 focused 功能测试，不重复完整 Fast/API/Browser CI。检查生成的 `dist/server/wrangler.json` 指向 production Worker/D1/DO/Queue，真实 Worker 导出 DO/queue。必要时 `npx wrangler deploy --dry-run --config dist/server/wrangler.json`，不手工 deploy。
2. 修正构建、配置、代码实际错误，提交所有 material changes；确认两个输入均为 HEAD ancestor、无未解决冲突、没有 main CI diff。再次 fetch origin；非破坏性合并并发文档提交，保留工作。
3. 直接 `git push origin main`。不再等待 GPP push 审批、不等 Staging、不做 Foundation、不做性能/容量/完整对局测试。

### Step 6 — 现有 CI 部署 Production，失败即修复

1. 记录 `git rev-parse HEAD` 的实际 material SHA；用 `gh run list --branch main --commit <SHA>` 找对应 run（如尚未排队出现，继续查询）；用 `gh run watch <RUN_ID> --exit-status` 或 GitHub Actions 查看最终结果。
2. 原 deploy.yml 执行 lint/fast、API、browser smoke；通过后执行 db:generate、remote D1 migration、build、Worker deploy、root/health smoke。不要新建 workflow 或手工 deploy 替代 CI。
3. 若失败，用 `gh run view <RUN_ID> --log-failed` 读取真实错误，修复实际代码/配置/migration/测试实现（不弱化断言），提交并 push，再跟进新 SHA 对应 run。正常 CI 修复在 Owner 额度内直接执行，不每轮审批。
4. 若发生真实外部权限、资源/费用、安全或不可逆操作限制，列出具体命令、错误和唯一所需操作；先完成可独立处理的工作。不要因为历史兼容或 Staging 问题停止。CI green 但 deploy skipped/failed 仍未完成。

### Step 7 — Production 实际验证并交接

1. 核实最终 run 的 deploy job 成功及 migration 结果；读取实际 Worker Version（CI 部署日志或 `npx wrangler deployments list --name three-kingdoms`），记录对应 material SHA。
2. `curl -fsSL https://three-kingdoms.dai-jinge.workers.dev/` 和 `curl -fsSL https://three-kingdoms.dai-jinge.workers.dev/api/health`。使用正常公开游戏流程做一次必要的 bounded 功能 smoke：真人房间及正常确定性 Bot 可加入、选将/开始、至少实际推进一次合法操作，检查隐私并关闭测试房间；不开启测试后门、不做完整对局或性能测试。
3. 更新本 Handover：实际 AI/UX3 输入、merge/final SHA、Production 资源/配置、CI run URL、migration/deploy/version、功能结果与真实剩余问题。只在 Production 实际运行后报告完成；未验证项不得标 PASS。
4. STOP，交 GPP 独立审核。下一阶段由 AI Manager、UX3 Manager 分别同步已部署的 main，按照 Production 的代码、正式 migration、配置结构和 runtime 对齐各自分支与 Shared Staging（资源 ID 和数据保持隔离；保留后续合法开发）。若 staging 历史冲突，由 Manager 单独处理，必要的破坏性清理另获 Owner 授权；不回头要求 Main 兼容旧 Staging。

**禁止扩大任务：不做历史兼容专项、跨环境统一发布平台、Foundation、Release Contract、额外分支、性能/容量测试、重复审批。目标只有指定代码在 Production 真正运行。**