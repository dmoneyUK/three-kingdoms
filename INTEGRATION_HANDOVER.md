# Main Integration Handover — INT-MERGE-02

**RELEASED — Owner 2026-12-05 18:51 UTC：合并 AI Bot 和 UX3 两个分支最新代码，直接通过原 main CI 发布 Production。** 取代先前旧验收 pin 限制；不等待 S1/R6 独立 Manager review 或 Staging。Owner 本次授权保留当前 UX3 R6。最新 HEAD 的合并授权不等于独立功能验收。保持性能 HOLD、现有功能/隐私测试与 Production 安全。不重新做 INT-MERGE-01。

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

## Step 4 — Push 并完成 Production

执行 npm ci（依赖未变可复用）、npm run build、git diff --check，必要的针对性功能验证；不重复完整本地 CI。确认两个实际输入为 HEAD ancestor、Main CI 未变、Production 配置不指向 Staging，正常 git push origin main。无需额外审批。
用 gh run list --branch main --commit <SHA> 和 gh run watch <RUN_ID> --exit-status 跟进精确 CI。失败读取 gh run view <RUN_ID> --log-failed，范围内修复实际错误、push、跟进新 SHA；不降低断言、不启用性能测试、不更改 CI、不手工替代 Production 发布。按 Owner 额度执行，真实外部权限/安全/资源限制才报告具体阻塞。
CI 完成后核实 deploy job/migration、Worker version、root/health 及一次必要的正常真人+Bot bounded functional smoke；关闭测试房间。禁止 live model、full-match、性能/容量测试、生产测试后门。没有新 migration 就不制造 migration。

## Step 5 — 交付

更新本文件仅记录本轮实际两 branch HEAD、merge/final SHA、实际测试 diff、两 benchmark 不在普通 CI 执行的日志/注册证据、exact Actions、Production version/health/smoke、剩余问题。已部署的旧结果保留在 Git 历史，不重复审核。停止，交 GPP；两个 Manager 随后各自 merge 最新已部署 main 并将 Shared Staging 对齐 Production（资源/数据独立），本轮 Main Agent 不操作开发分支或 Staging。

本次任务发布为文档变更，不代表实际代码已经合并或部署。