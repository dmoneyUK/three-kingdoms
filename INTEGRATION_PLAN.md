# WTK 集成执行计划 R5 — 同步已验证 AI + Production clean baseline

日期：2026-12-05 03:32 UTC。Owner 最新决定：目前没有正式用户，直接在 main 工作，立即安排代码合并，然后由 UX3 Manager 将 UX3 CI 的部署目标改为 Staging；**main 的 CI 保持原样**。本文件取代 R2/R3 的执行顺序及所有冲突的旧计划。历史方案通过 Git 历史保留，不再作为任务队列。

**Owner 16:50 最新决定：** 指定代码直接合并、缺少的 Production 配置/资源直接补齐、原 CI 发布 Production；然后 AI/UX3 Manager 将分支及 Shared Staging 对齐已部署 main。Main 不承担跨环境历史兼容。详细逐步执行合同以 [INTEGRATION_HANDOVER.md](INTEGRATION_HANDOVER.md) 为准；保留在途工作和 Owner 额度。18:51 最新指令改用两个开发分支最新 HEAD，详见本轮 Handover。

## 当前唯一 Integration Agent 任务：INT-MERGE-03（RELEASED）

**Owner 2026-12-06 01:01 最新授权，优先于下方历史要求：** AI 已同步 Main，Staging 已重建并使用正式 drizzle/production（16 项），CI 47587084647 和普通真人+3 Bot smoke 通过。Main 只需 merge AI HEAD 8594b441（material ff5f1645），保留 Main 原 workflow、公共测试与完整代码。Owner 明确允许 Production 游戏 D1 无保留数据重置，采用现有 UUID 的一次性原位重建并应用同一正式链；不要求旧数据或迁移兼容。只按当前 [INTEGRATION_HANDOVER.md](INTEGRATION_HANDOVER.md) Step 1–5 执行，下方旧任务、source pin、旧房间清理或数据保留约束不再作为本轮执行合同；安全隔离、性能 HOLD、禁止自动全库 reset 不变。无需再等待 Manager 复核或 Staging。

- 停止 INT-FND-02、额外 Release Contract、Foundation PR 推进及新发布平台建设。PR #3 的离线实现虽通过审核，但不符合新的 Owner 决定，**不要合并 PR #3**。不用继续维护 integration/foundation，不创建 integration 或任何新工作分支。
- Integration Agent 使用独立干净 worktree 的本地 main，基于最新 origin/main 开始。允许在 main 完成代码合并、验证、交接及满足下述最小安全条件后正常 push。不要重置/清理其他 worktree、force-push 或覆盖未提交工作。
- 保留 main 现有所有 .github/workflows 文件逐字节一致；不得引入 AI/UX3 专属工作流到 main（包括 ux3-ci.yml），不得改 main CI、加新 Release gate 或把现有 npm 命令偷偷改成跳过验证/部署。正常 main push 原有 CI 通过后会自动执行 Production D1 migration、build、deploy、smoke。这是实际发布，不是仅 push 代码。本轮按 Owner 明确授权合并最新两 HEAD，不以旧独立审核状态作为额外前置。
- 不做性能优化、容量/性能测试或未经批准的完整对局测试。不另外设计用户在线切换，不新增付费资源或删除数据。

## 1. 历史 INT-MERGE-02 输入（已完成，不重复执行）

Owner 2026-12-05 18:51 UTC 明确授权合并两个开发分支最新代码，覆盖旧验收 pins 及等待 S1/R6 审核的合并限制。当前任务 INT-MERGE-02，以最新 INTEGRATION_HANDOVER.md 执行；上一轮 INT-MERGE-01 已部署，不重做。Agent 启动 fetch origin，记录一次实际两个 HEAD，已是 main ancestor 的输入直接跳过；否则正常 merge 并保留 ancestry。18:51 观察 AI 4b8a64379818499299876034556b6ec1e5adb54e（S1，5 个未合并提交），UX3 eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f（已在 main）。旧 pin 及首次发布历史见 Git 历史。授权合并不等于独立功能验收；不改 main CI，不等待 Staging。维持旧 UX2 无 Production 发布。

## 2. 合并要求

Owner 18:58 明确要求三分支测试代码、注册、配置和入口一致。当前 INT-MERGE-02 增加公共本地测试配置及 Runner 修复（Handover Step 3A），Main 发布后两个 Manager 同步并对齐（Step 6）。不新建 CI 或测试项目；部署目标检查与本地功能测试分离，性能测试 manual-only。旧文档与此冲突的测试执行要求由最新 Handover 覆盖。

- 以 AI canonical server/runtime 为基础保留 Bot identity、DO 唯一调度、Queue、D1 lease/CAS/预算、隐私、技能及人类共用规则；以 UX3 为客户端基础保留 FE-19 GameRoom、RoomSession/Gateway/Store、CurrentAction、H4/PAC/Console、Lord Badge。把 AI Lobby add/remove Bot、Bot 状态、Hero refresh 等迁到 UX3 实际组件，不恢复旧巨型 page.tsx 或第二个状态/轮询 owner。
- 普通 Normal Game 默认可添加 Bot（不是强制加入），真人-only 正常；保留 UX3 Test Game、Test Player 和已有受控切换/预设手牌；Test Player 和真正 Bot 不混用，不能接管正常玩家身份。保持真实模型关闭，Production 不开放固定测试 fixture/私有 diagnostics；Test Game 的授权由现有 server authority 与 GPP 已定安全边界决定，缺少认证机制时先 fail closed，不假装 host 即 tester。
- 合并 package.json/lockfile、测试注册及本地 harness，保留两个分支原有功能/安全测试。main CI 文件不变，因此其现有 lint/fast/api/browser/build 命令必须继续运行并覆盖合并后的测试；不得借此删除 UX3 或 AI 回归。对 main CI 不覆盖的既有检查额外运行相应现有命令验证，不新建流水线。
- 对 .github/workflows 以当前 main 版本为准并检查 git diff；禁止把 UX3 D17 或 AI branch staging job 带入 main。保留本计划和 Planner 管理文档，不能用旧分支版本覆盖。

## 3. Production 配置与数据库（直接补齐）

- 以实际 Production D1 three-kingdoms-db / 3151997a-f69e-4a45-ab51-9e4fd062aeb3 为唯一正式基准；保留已执行 migration，只加入合并代码所需的新 schema。两个分支重复 SQL 各保留一份。当前 Production 已执行 0015_production_bot_runtime.sql；当前 S1 delta 无 schema/migration 变化，不重做。运行 db:generate 检查正式序列；无需设计多种历史、Staging 或空库兼容专项。空库使用正式 migration 初始化。
- 保留 Production Worker three-kingdoms；补齐顶层 wrangler.jsonc 的实际 BotProgressAlarm DO/export、migration tag、独立 Queue/DLQ/consumer、必要 vars；缺少必要普通运行资源则创建，已有则复用。保持 live model 和私有诊断关闭、server tester 权限、环境隔离。不新增付费项目或擅自删数据。
- 不检查 Staging ledger，不做 Staging build/deploy，不让 Staging 历史阻塞 Main。Production 成功后两个 Manager 将开发分支和 Shared Staging 对齐 main 的正式代码、schema、migration 和运行配置，数据和资源 ID 分离。必要的破坏性清理另获 Owner 授权。

## 4. 执行和验收

按 INTEGRATION_HANDOVER.md 的本轮 Step 1–5 接续现有工作：merge 指定源码 → 整理 Production migration → 补配置和实际资源 → 必要 focused tests/build → push main → 原 CI → 修复实际失败直至 Production 发布成功 → 验证实际版本、health/正常游戏 bounded smoke → Handover。无需重复本地全套测试、Staging、PR、额外审批、复杂回滚设计或性能项目。保留原 CI、不弱化测试、不手工替代 CI 部署；真实外部权限/安全/费用或 Owner 额度限制才报告具体阻塞。记录实际 SHA、CI run、deploy/version 和验证证据。GPP 独立审核。

## 5. UX3 Manager — 后续独立任务 INT-UX-STAGING-01

现在可准备设计，**部署切换在合并基线和资源隔离确认后执行**。UX3 Manager 负责本分支设计/Workflow/Handover 更新及指导自己的 Agent，不由 Integration Agent 修改 UX3 分支。R6 已随 Main 部署且 Owner 18:51 已授权保留最新代码；独立设备验收仍单列。保留未完成工作，不重置 ux3。

1. 将已集成 main 同步到 ux3，保留现有 UX3 后续提交，不丢未完成工作，明确下一可部署的绿色源 SHA。保留 main 共同规则、Bot Runtime 及 schema；不能把旧 UX-only Worker 部署到 AI Staging。
2. 把 ux3 的 .github/workflows/ux3-ci.yml 现有 D17 Production job 改为 Shared Staging：构建使用 CLOUDFLARE_ENV=ai-staging、有效 dist/server/wrangler.json、现有三件套 Staging Worker/D1/DO+Queue。删除 UX3 直接 production deploy 和生产 URL smoke；替换 sentinel guard，复用 AI 已验证的 Staging guard 和版本核验，保留原有完整 lint partition、Fast/API/Browser、真实设备验收。不改 main CI。
3. 只对通过 CI 的 ux3 push 部署 Staging；在真实写操作前严格验证生成配置和目标，D1 migration 使用 Production 已发布的正式序列；旧 Staging 历史冲突由 Manager 在本阶段处理，部署后精确 SHA/Worker Version、health 和必要 bounded smoke。旧分支未同步 main 或 CI 红灯不得部署。没有任何 Production 访问。
4. 与 AI Manager 使用同一 Staging 部署 concurrency group，cancel-in-progress:false，覆盖迁移、部署、smoke，协调人工验收窗口；另一个分支不得在验收期间覆盖版本。不要再创建第三个常规环境。没有必要引入复杂 release platform。
5. Manager 更新自己工作流程：后续从最新 main 同步、分支 CI + Shared Staging、GPP 集成批准后回 main。具体实现及任务细节由 Manager 决定。GPP 验收精确工作流 diff 与真实 Staging 版本。

## 6. AI Manager — 同步和共用 Staging

S1 已交付且 Owner 授权合入最新代码；不将合并视作 Manager 独立验收，不重复派发。首次 main 合并后在安全边界同步 main 保留未完成工作。现有 AI Staging CI 继续使用，Manager 只需做与 UX3 同一 staging concurrency/reservation、禁止任何 Production 路径及共同迁移历史/版本验证的必要调整，保留一次 bounded Hosted Smoke 与现有清理约束。不要开启性能专项。两个 Manager 分别重定义自己的流程，GPP 控制 main 合并和测试窗口。

**后续常规模式：** main 唯一正式代码基线及现有自动 Production CI；AI/UX3 分支各自开发并使用同一个 Staging，完成后经 GPP 审核合入 main，及时同步 main。无常设 integration/foundation 或 integration 分支。此计划由 Owner 最新指令授权；不将旧计划的额外审批、Release Contract 或环境 Foundation 当作新的前置条件。
