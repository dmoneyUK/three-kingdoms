# WTK 集成执行计划 R4 — Production first（2026-12-05 16:50 修订）

日期：2026-12-05 03:32 UTC。Owner 最新决定：目前没有正式用户，直接在 main 工作，立即安排代码合并，然后由 UX3 Manager 将 UX3 CI 的部署目标改为 Staging；**main 的 CI 保持原样**。本文件取代 R2/R3 的执行顺序及所有冲突的旧计划。历史方案通过 Git 历史保留，不再作为任务队列。

**Owner 16:50 最新决定：** 指定代码直接合并、缺少的 Production 配置/资源直接补齐、原 CI 发布 Production；然后 AI/UX3 Manager 将分支及 Shared Staging 对齐已部署 main。Main 不承担跨环境历史兼容。详细逐步执行合同以 [INTEGRATION_HANDOVER.md](INTEGRATION_HANDOVER.md) 为准；保留在途工作和 Owner 已授权 pins/额度。

## 当前唯一 Integration Agent 任务：INT-MERGE-01（RELEASED）

- 停止 INT-FND-02、额外 Release Contract、Foundation PR 推进及新发布平台建设。PR #3 的离线实现虽通过审核，但不符合新的 Owner 决定，**不要合并 PR #3**。不用继续维护 integration/foundation，不创建 integration 或任何新工作分支。
- Integration Agent 使用独立干净 worktree 的本地 main，基于最新 origin/main 开始。允许在 main 完成代码合并、验证、交接及满足下述最小安全条件后正常 push。不要重置/清理其他 worktree、force-push 或覆盖未提交工作。
- 保留 main 现有所有 .github/workflows 文件逐字节一致；不得引入 AI/UX3 专属工作流到 main（包括 ux3-ci.yml），不得改 main CI、加新 Release gate 或把现有 npm 命令偷偷改成跳过验证/部署。正常 main push 原有 CI 通过后会自动执行 Production D1 migration、build、deploy、smoke。这是实际发布，不是仅 push 代码。不要合并未通过审核的源代码。
- 不做性能优化、容量/性能测试或未经批准的完整对局测试。不另外设计用户在线切换，不新增付费资源或删除数据。

## 1. 精确源码选择与顺序

2026-12-05 03:32 观察到 main 8119b31d，AI HEAD fe9d246ff1e1e4486c495bcb432970ec56614ecd（D90 已接受 Lu Xun，S1 已释放），UX3 HEAD b05d17fc3a5e8a33465447f56e47b50dbedbac7f（D22.47：Draw Journey R5 Browser 16/17，R6 未释放）。不要直接合并两个移动 HEAD。

首次候选：
- AI 已技术验收源码 cbd025c3543439a2b70d2c9028561412ce08ac9b，CI 47453613672，含 Lu Xun。D90 Manager 判定工程 PASS；保留仍开放的功能缺口，不声称全武将或完整游戏认证。S1 未交付不进入首次 merge。
- UX3 已技术验收源码 0f730edacee7b5279658e4a426dbd56212e22af5，CI 47425179386，含 Lord Badge 与 FE-19 架构。排除后续未通过的 Draw Journey；不重启或修改该任务。
- AI 已含 UX3 W1–W3 共同祖先 0a08e7960725988584dc740c0cfa5f8f6969ff98；按实际三方 diff 解决 W4 及后续冲突。若最新 Manager 已交付新的独立 PASS，可由 GPP 明确更新 pin；否则使用以上准确 SHA。
- 保留 main 独有变更；先 merge AI pin，再 merge UX3 pin，使用真实 merge ancestry。两个 merge 都先在本地 main 完成，不分别 push 半成品。发现无法机械解决的游戏语义冲突只向相应 Manager/GPP 报告具体符号和差异，不扩大范围。不要 blanket ours/theirs，不 squash 掉源历史。
- 旧 UX2 不再开发/部署；核对其独有已验收功能是否需要迁入。两个 Manager 不打断已有任务，在各自安全边界协作；正式 main 发布窗口须禁止旧 UX3 D17、UX2 的竞争性 Production 部署；Shared Staging 的协调属于后续 Manager 工作，不是 Production 前置。可由 Owner 在 GitHub 暂停旧部署，或者确认旧任务已结束且无新部署；不得因此长期停住所有开发。

## 2. 合并要求

- 以 AI canonical server/runtime 为基础保留 Bot identity、DO 唯一调度、Queue、D1 lease/CAS/预算、隐私、技能及人类共用规则；以 UX3 为客户端基础保留 FE-19 GameRoom、RoomSession/Gateway/Store、CurrentAction、H4/PAC/Console、Lord Badge。把 AI Lobby add/remove Bot、Bot 状态、Hero refresh 等迁到 UX3 实际组件，不恢复旧巨型 page.tsx 或第二个状态/轮询 owner。
- 普通 Normal Game 默认可添加 Bot（不是强制加入），真人-only 正常；保留 UX3 Test Game、Test Player 和已有受控切换/预设手牌；Test Player 和真正 Bot 不混用，不能接管正常玩家身份。保持真实模型关闭，Production 不开放固定测试 fixture/私有 diagnostics；Test Game 的授权由现有 server authority 与 GPP 已定安全边界决定，缺少认证机制时先 fail closed，不假装 host 即 tester。
- 合并 package.json/lockfile、测试注册及本地 harness，保留两个分支原有功能/安全测试。main CI 文件不变，因此其现有 lint/fast/api/browser/build 命令必须继续运行并覆盖合并后的测试；不得借此删除 UX3 或 AI 回归。对 main CI 不覆盖的既有检查额外运行相应现有命令验证，不新建流水线。
- 对 .github/workflows 以当前 main 版本为准并检查 git diff；禁止把 UX3 D17 或 AI branch staging job 带入 main。保留本计划和 Planner 管理文档，不能用旧分支版本覆盖。

## 3. Production 配置与数据库（直接补齐）

- 以实际 Production D1 three-kingdoms-db / 3151997a-f69e-4a45-ab51-9e4fd062aeb3 为唯一正式基准；保留已执行 migration，只加入合并代码所需的新 schema。两个分支重复 SQL 各保留一份。默认 AI pin 的 journal 止于 0017。运行 db:generate 检查正式序列；无需设计多种历史、Staging 或空库兼容专项。空库使用正式 migration 初始化。
- 保留 Production Worker three-kingdoms；补齐顶层 wrangler.jsonc 的实际 BotProgressAlarm DO/export、migration tag、独立 Queue/DLQ/consumer、必要 vars；缺少必要普通运行资源则创建，已有则复用。保持 live model 和私有诊断关闭、server tester 权限、环境隔离。不新增付费项目或擅自删数据。
- 不检查 Staging ledger，不做 Staging build/deploy，不让 Staging 历史阻塞 Main。Production 成功后两个 Manager 将开发分支和 Shared Staging 对齐 main 的正式代码、schema、migration 和运行配置，数据和资源 ID 分离。必要的破坏性清理另获 Owner 授权。

## 4. 执行和验收

按 INTEGRATION_HANDOVER.md 的 Step 1–7 接续现有工作：merge 指定源码 → 整理 Production migration → 补配置和实际资源 → 必要 focused tests/build → push main → 原 CI → 修复实际失败直至 Production 发布成功 → 验证实际版本、health/正常游戏 bounded smoke → Handover。无需重复本地全套测试、Staging、PR、额外审批、复杂回滚设计或性能项目。保留原 CI、不弱化测试、不手工替代 CI 部署；真实外部权限/安全/费用或 Owner 额度限制才报告具体阻塞。记录实际 SHA、CI run、deploy/version 和验证证据。GPP 独立审核。

## 5. UX3 Manager — 后续独立任务 INT-UX-STAGING-01

现在可准备设计，**部署切换在合并基线和资源隔离确认后执行**。UX3 Manager 负责本分支设计/Workflow/Handover 更新及指导自己的 Agent，不由 Integration Agent 修改 UX3 分支。现有 Draw Journey R5 未通过，不将其当作已验收；保留未完成工作，不重置 ux3。若 Owner 另行批准 R6 则遵照其范围。

1. 将已集成 main 同步到 ux3，保留现有 UX3 后续提交，不丢未完成工作，明确下一可部署的绿色源 SHA。保留 main 共同规则、Bot Runtime 及 schema；不能把旧 UX-only Worker 部署到 AI Staging。
2. 把 ux3 的 .github/workflows/ux3-ci.yml 现有 D17 Production job 改为 Shared Staging：构建使用 CLOUDFLARE_ENV=ai-staging、有效 dist/server/wrangler.json、现有三件套 Staging Worker/D1/DO+Queue。删除 UX3 直接 production deploy 和生产 URL smoke；替换 sentinel guard，复用 AI 已验证的 Staging guard 和版本核验，保留原有完整 lint partition、Fast/API/Browser、真实设备验收。不改 main CI。
3. 只对通过 CI 的 ux3 push 部署 Staging；在真实写操作前严格验证生成配置和目标，D1 migration 使用 Production 已发布的正式序列；旧 Staging 历史冲突由 Manager 在本阶段处理，部署后精确 SHA/Worker Version、health 和必要 bounded smoke。旧分支未同步 main 或 CI 红灯不得部署。没有任何 Production 访问。
4. 与 AI Manager 使用同一 Staging 部署 concurrency group，cancel-in-progress:false，覆盖迁移、部署、smoke，协调人工验收窗口；另一个分支不得在验收期间覆盖版本。不要再创建第三个常规环境。没有必要引入复杂 release platform。
5. Manager 更新自己工作流程：后续从最新 main 同步、分支 CI + Shared Staging、GPP 集成批准后回 main。具体实现及任务细节由 Manager 决定。GPP 验收精确工作流 diff 与真实 Staging 版本。

## 6. AI Manager — 同步和共用 Staging

保留 D90 S1 已释放任务，不重复派发或中断。首次 main 合并后在安全边界同步 main 保留未完成工作。现有 AI Staging CI 继续使用，Manager 只需做与 UX3 同一 staging concurrency/reservation、禁止任何 Production 路径及共同迁移历史/版本验证的必要调整，保留一次 bounded Hosted Smoke 与现有清理约束。不要开启性能专项。两个 Manager 分别重定义自己的流程，GPP 控制 main 合并和测试窗口。

**后续常规模式：** main 唯一正式代码基线及现有自动 Production CI；AI/UX3 分支各自开发并使用同一个 Staging，完成后经 GPP 审核合入 main，及时同步 main。无常设 integration/foundation 或 integration 分支。此计划由 Owner 最新指令授权；不将旧计划的额外审批、Release Contract 或环境 Foundation 当作新的前置条件。
