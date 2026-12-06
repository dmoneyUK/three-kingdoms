# Main Integration Handover — INT-MERGE-03

**RELEASED — Owner 2026-12-06 01:01 UTC：AI Bot 已同步 Main 并通过 CI、部署 Staging；Main Agent 同步 AI 最新已验证代码，完成原 Main CI 和 Production 部署。Owner 明确授权重置 Production 游戏数据库，无数据需要保留；不再维护旧数据/迁移兼容。** 本任务替代旧 INT-MERGE-02 Production 排查合同；不要重新执行已完成的公共测试统一或旧房间专项排查。历史 [INT-MERGE-02](https://github.com/dmoneyUK/three-kingdoms/blob/78ac1be376bf2800bf7eb5ec1972fddacc954e96/INTEGRATION_HANDOVER.md)。

## 已核实的输入

- Main 执行前 HEAD：78ac1be376bf2800bf7eb5ec1972fddacc954e96；旧实际部署 4a59320a17c657be1db9117dcfadbf005fdc8ec2。
- AI 最新 HEAD：8594b44117bc4f5eefb373b4982b89d8df5433f0，最终 material ff5f1645acbf0c3bfdcefe356f3e289952a29541；最新 HEAD 仅 AI Handover。AI 已包含 78ac1be3 main ancestor。UX3 eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f 已在 main，未有新增 UX3 源码。
- [AI Handover](https://github.com/dmoneyUK/three-kingdoms/blob/8594b44117bc4f5eefb373b4982b89d8df5433f0/AI_PLAYER_HANDOVER.md)；GPP 独立读取 [AI CI 47587084647](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47587084647) jobs/logs：Fast1269/1269、API success（真实 runtime93/93）、Browser17/17、Staging deployment success、Production skipped；两真实性能 benchmark 无执行。Staging D1 reset 12 objects、canonical ledger16、No migrations to apply；Worker Version 21819c1d-8840-46fb-b871-aa5c0746bdd4。实际普通真人+3 Bot smoke JSON 3 Bot heroes、4 Bot actions、11 revisions、humanActions1、handoff/privateIsolation true、playing/response，Agent 报告 room closed finished。Hero stall 未复现，不声称原根因已明确或绝不会复发。
- AI 实际 delta 包括 route.ts 小改动、原 Bot/hero regression、Staging config/guard/smoke/reset scripts/tests，公共 tests/local-worker-config.mjs 与 Main profiles 继续使用。Staging 已使用 drizzle/production，runtime vars 与 Production 相同，资源独立。

## Step 1 — 直接同步已验证 AI 代码

1. 现有 main worktree git status、git fetch origin、正常同步 origin/main；不破坏本地其他工作。记录实际远端 SHA。确认 AI HEAD 对应上述已通过的 material（若仅新文档可一并 merge；若出现新未验证 material，使用本次已授权 HEAD 8594b441，不顺带引入无关新代码）。
2. git merge --no-ff 8594b44117bc4f5eefb373b4982b89d8df5433f0（如果已是 ancestor 则跳过）。真实 merge ancestry，不新建分支，不重新 merge UX3。解决 GPP 文档/AGENTS 冲突时保留最新 Main 执行合同与领域结果。
3. 以 AI 已验证 material 为完整应用/公共测试基准，保留 AI 最新 route、Bot/hero tests、scripts、wrangler.jsonc 和统一 profiles。不要为 Main 重写代码、配置或测试。保留 Main 所有 .github/workflows 原样；AI 的 Staging deploy workflow 不带入 main。main deploy.yml 必须仍为 blob 0a51c47f3cac5c9d57a9ed804222fa4f0860f8da。AI 的实际 Staging wiring guard 仍由 AI CD 执行，不要求 main 假装有 Staging job；公共功能测试仍完全继承。无新增测试项目/测试用例，无性能/full-match。
4. 检查 git diff <AI verified material> HEAD -- app ai game worker db drizzle tests scripts package.json package-lock.json wrangler.jsonc。预期同一完整源码及公共测试配置；只有必要 Main 文档和 workflow 目标差异，任何 material 差异必须具体说明并保持现有功能断言。检查原 Main npm scripts、测试注册、生产 D1/Queue/DO 目标。不要恢复旧 staging schema 或为了 main 单独跳过测试。

## Step 2 — Production 数据库使用同一干净基线

Owner 已明确允许 Production 游戏数据库数据丢弃（含旧 smoke room），不要求保留旧房间或备份，不需为 reset 再请示。仅授权 WTK Production 游戏 D1 数据库；不删除 Worker、D1 实例、账号、Queue/DO namespace 或其他环境资源。Main Agent 可直接执行一次性 reset；本轮采用保留现有 D1 UUID 的原位重建，避免修改硬编码 binding/test guards 或新建资源。

1. npm ci、npm run build（默认 Production，不设置 CLOUDFLARE_ENV=ai-staging）、git diff --check。校验生成 config name three-kingdoms，DB binding 指向 three-kingdoms-db / 3151997a-f69e-4a45-ab51-9e4fd062aeb3，migrations_dir 解析到 drizzle/production；保留原 Worker、DO tag production-bot-progress-v1、Queue three-kingdoms-bot-progress、DLQ three-kingdoms-bot-progress-dlq。明确排除 Staging D1 62616495-59ea-4a9c-b669-2d3267a83cab。确认当前没有并行 Production deploy/write；短暂维护窗口允许旧游戏数据删除，避免 reset 时有游戏/测试写入。若实际活跃写入无法安全停止，报告具体阻塞，不做破坏性并发操作。
2. 先只读取得 Production D1 ledger 与 sqlite_master application tables/views/triggers，记录名字/数量，不输出私有数据。保留 Cloudflare reserved _cf_KV、sqlite_* 和 d1_migrations 表结构。采用 AI 已在 Staging 实际验证的 reset 逻辑（scripts/rebuild-ai-staging-d1.mjs 的 createStagingResetSql：视图/触发器先删、依赖子表先删、清空 d1_migrations 记录）；只复用纯 SQL 生成函数，不更改 Staging-only 脚本的 target guard 或将其指向 Production。Production 一次性本地受控操作明确锁定上述 UUID/名称，review 实际生成 SQL 后执行。不要复用 Staging 的 classifyStagingMigrationLedger 跳过 already-canonical：本次明确授权重置旧 Production 游戏数据，即便 ledger 已 canonical 也可原位重建。不要删除数据库实例或改 UUID，不创建长期自动 reset job。
3. 使用已验证 Production 默认 config、现有 Wrangler 凭证，执行一次性 reset SQL（例如 npx wrangler d1 execute three-kingdoms-db --remote --config dist/server/wrangler.json --file <reviewed-local-reset.sql>）；确认 target 再执行。检查仅应用对象及 d1_migrations rows 清空，平台表未动。立即使用原正式链 npx wrangler d1 migrations apply three-kingdoms-db --remote（根配置）初始化，随后 npx wrangler d1 migrations list three-kingdoms-db --remote，核实实际 ledger 与 drizzle/production 的 16 SQL 文件完全一致且无 pending。原 CI 的同一 migrate step 保留，随后将是 no-op。若 reset/apply 失败，优先完成同一正式链并核实 schema，禁止编造 ledger 或反复 drop/recreate。不要新增 migration 或修旧历史。
4. 旧房间 UUID 被删除后，核实没有活跃旧 work/lease，旧 DO/Queue ticket 应按已有 missing-room/identity/stale 保护安全停止或 ack；不得全局清空共享 Queue、删除 DO namespace 或放松 lease fence。若平台确有持续重试或告警，定位 Production 具体旧 ticket 并报告，不能顺手动 Staging 或其他资源。原停滞房间随授权 reset 清除，不再设计额外清理 API。记录实际 reset 时间、D1 UUID、ledger/对象结果（不含私有数据）。无真实权限则报告，不伪造成功。

## Step 3 — 原 Main CI 发布 Production

1. 在同一合并结果确认 build 正常、AI ancestry、公共 tests/runner/config 与验证基准一致、Main workflow 未改、无新性能 gate。无需重复完整本地 CI；正常 git push origin main。
2. gh run list --branch main --commit <实际 material SHA>、gh run watch <RUN_ID> --exit-status。原 lint/fast/API/browser 都成功后自动执行 db:generate、D1 migrate、build、deploy、health。实际失败只根据日志修真正集成配置问题，不改变游戏规则、不隐藏测试、不创建第二套 runner、不手工部署绕过 CI。不要因为 Staging green 就忽略 Main 失败。最终精确 SHA 与 Worker version 必须对应；若已有部署后更改 material，重新由原 CI 发布。
3. 旧性能 benchmark 仍 manual-only、live OpenAI 关闭、生产 Test Mode/diagnostics 与已验证配置一致。不要新增部署 gate、额外测试项目或跨环境兼容任务。

## Step 4 — 实际 Production 功能验证

CI 成功后确认 Worker three-kingdoms、实际 version、D1 canonical ledger16/no pending、root/health HTTP200。仅做一次与 AI Staging 已通过的相同普通真人+3 Bot 有界功能 smoke：创建正常房间、添加3 Bot、真人选将、3 Bot 自动选将、进入 Playing、至少一次合法 Bot 操作和 handoff、私有投影隔离。复用已合入 AI 的普通游戏 smoke 逻辑或等价正常应用 API；**不能将 Staging-only target guard 改为 Production，也不能用其直接远程 D1 cleanup script**。不启用 Test Mode/diagnostics/test endpoints；正常应用现有安全关闭路径优先。若又停滞，记录实际 room UUID、状态、work/lease、版本与可获得的 DO/Queue 证据，停止创建更多房间，交 AI Manager；不要以 CI 或 staging smoke 替代实际 production smoke。不要为清理新 smoke 房间重复全库 reset。必要后续清理采用已有正常路径；若仍 heroes 无现成 API 则如实报告。

## Step 5 — 交付

更新 INTEGRATION_HANDOVER.md，仅记录实际 AI merge/final SHA、公共测试一致性/原 workflow blob、Production reset 实际证据、CI run/jobs/counts、Worker version、正式 ledger、实际 gameplay/cleanup 及剩余问题。完成后停止交 GPP。后续 UX3 Manager 同步最终 main；AI Manager 不重复重做已通过的 Staging。Main Agent 不部署 Staging，不新增测试项目，不执行性能、容量、full-match。GPP 本次仅核实 GitHub evidence 并发布任务；未直接执行 reset、代码 merge、CI 或云部署。
