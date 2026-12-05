# Main Integration Handover

## INT-MERGE-01 — RELEASED / 继续执行至 Production 实际部署成功

Owner 2026-12-05 16:33 UTC 要求：完成代码合并和 CI 部署到 Production。本次是同一任务的执行目标重申，不重启任务、不改变 Owner 已直接给 Agent 的更具体指令或执行额度。以 Owner 最新明确授权为准；[INTEGRATION_PLAN.md R4](INTEGRATION_PLAN.md) 和 [GPP-03](docs/GAME_PRODUCT_PLANNER_GUIDE.md) 提供架构与安全约束，不增加审批轮次。

16:33 远程核对：main `3c9ac1d92cf21c3dbf7d469f43d2629e25ac919a`，仅新增 Planner 文档，尚未见集成源码；AI HEAD `4b8a64379818499299876034556b6ec1e5adb54e`；UX3 HEAD `eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f`。Agent 本地工作未知，必须保留并继续，不重做。

### 1. 完成两分支源码合并

- 在现有独立 main worktree 检查 git status、fetch origin，非破坏性同步最新 main（包括本 Handover），保留已有 merge、冲突解决和未提交工作。不要创建新分支、重置、force-push 或覆盖其他 worktree。若已完成某一步，验证后跳过。
- 若 Owner 未另行明确授权更新输入，沿用 R4 已验收 source pins：AI `cbd025c3543439a2b70d2c9028561412ce08ac9b`，UX3 `0f730edacee7b5279658e4a426dbd56212e22af5`；先 AI 再 UX3，保留真实 merge ancestry、main 独有代码及文档。Owner 已明确授权的其他 pins 优先，记录实际输入；不得仅因移动 HEAD/CI green 自动纳入 AI S1 或 UX3 R6。禁止合并 Foundation PR #3。
- 保留 AI canonical server executor、Bot identity、真实 `BotProgressAlarm` export、DO alarm、Queue consumer、D1 work/lease/CAS/budget、隐私与卡牌守恒；保留 UX3 FE-19 GameRoom、RoomSession/Gateway/Store、单 transport owner、H4/PAC/Console/Lord Badge。正常房间可添加/移除真实 Bot，也可纯真人游戏；保留 Test Game/Test Player、受控切换和预设手牌，服务端 tester 权限 fail closed。不得混用普通 Bot 与 Test Player、开放 Production fixture/私有诊断或开启 live OpenAI。
- 合并 package/lockfile、schema、test harness 和测试注册；保留双方功能、安全回归。不使用 blanket ours/theirs 或恢复旧巨型 page.tsx。
- main 的所有现有 .github/workflows 文件保持逐字节不变（deploy.yml blob `0a51c47f3cac5c9d57a9ed804222fa4f0860f8da`）；不引入 AI/UX3 分支专属 workflow，不通过修改 npm scripts 弱化 CI。

### 2. 完成必要的发布安全预检

- 以实际资源和生成的 Wrangler config 为准，确认 Production Worker `three-kingdoms`、D1 `three-kingdoms-db` / `3151997a-f69e-4a45-ab51-9e4fd062aeb3`，以及独立 Production DO、Queue、DLQ、迁移和回滚可用性；不得使用 Shared Staging 的数据库/Queue/DO。确认旧 UX2/UX3 不存在竞争 Production deploy。
- 核对实际 D1 schema/ledger。UX3 0013_fancy_marvel_zombies 与 AI 0016_ux2_shared_response_window_submissions、UX3 0014_lovely_lily_hollister 与 AI 0017_confused_marvel_boy 存在逻辑重叠；AI 0013 identity、0014 work、0015 rate limits、0018 budget 独立。确保统一 SQL/journal/snapshot 对实际 Production、Shared Staging 及空库历史兼容，原 CI 的 db:generate + remote migrate 不重复执行或遗漏。保留实际 ledger 和数据；不擅自删库、改账本或做手工生产迁移。
- 完成针对冲突、核心功能和环境隔离的 focused tests、必要 build/dry-run 及迁移验证。完整常规 CI 由原 GitHub Actions 执行，不因重复全套本地测试、Staging 部署、PR、额外审批或性能测试拖延已授权的 push。新资源/权限/不可逆变更若不在 Owner 已授权范围，立即报告具体资源名、错误和所需唯一操作，同时完成所有独立可做的工作。

### 3. 正常 Push main，持续跟进原 CI 直至 Production

- 两个合并及必要安全预检完成后，正常 push main；检查远程包含实际合并源码及两个授权输入的 ancestry。不要只提交 Markdown 或本地 commit 后停止。
- 查询实际 material SHA 的 GitHub Actions run，等待 lint/fast、API、browser smoke 全部通过，并由原 deploy job 自动执行 db:generate、Production D1 migration、build、Worker deploy、health/root smoke。
- 任一阶段失败，读取对应 job/step 日志，修复实际原因并在授权额度内正常 push，继续检查新 material SHA 的 CI 和 Production；不反复重跑确定性错误，不跳过测试、不修改 CI、不用其他分支或手工部署替代原 main CI。CI queued/in_progress 或 green 但 deploy skipped/failed 都不是完成。权限/资源、安全/语义冲突或 Owner 额度耗尽时才报告真实 blocker；无需重复申请正常 push、范围内 CI 修复和既定 Production 发布许可。

### 4. 实际发布验证与最终交接

- 必须确认最终 material SHA 对应 CI 所有必需 jobs 成功（包括 deploy），记录实际 Production migration 结果、Worker version/source 对应关系和 https://three-kingdoms.dai-jinge.workers.dev/ 及 /api/health 实际响应；进行授权范围内普通真人及真人+确定性 Bot 的 bounded functional smoke，验证正常游戏、隐私和测试房间清理。不做 full match、性能/容量测试或优化，不启动 live OpenAI。不能验证的项目明确记录，不得自称 PASS。
- 更新本 INTEGRATION_HANDOVER.md 为最新任务执行事实，记录 base、实际两个输入完整 SHA、merge SHA/最终 material SHA、冲突和决策、关键测试、每轮 CI run/job URL、迁移和部署结果、实际版本、smoke/cleanup，以及仍存在的 blocker。Handover-only commit 不是部署 SHA。正常发布成功后 STOP，交 GPP 独立审核。
- Main Agent 不修改 AI/UX3 分支、其 Handover/Workflow，也不操作 Shared Staging 部署。Main 交付后由两个 Manager 分别同步 main 并保留 S1/R6 后续工作，以完整 runtime 恢复 Shared Staging。UX3 既有失败 [47506601448](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47506601448) 为 Cloudflare 10064（缺少 BotProgressAlarm），不能用空壳、删迁移或盲目重试处理。

**完成标准：真实合并 → 远程 main 源码 → 原 CI 全绿 → Production 实际发布 → 版本及功能验证 → Handover。** 本文仅重申同一执行任务；不代表 Agent 已启动、代码已合并或 Production 已部署。