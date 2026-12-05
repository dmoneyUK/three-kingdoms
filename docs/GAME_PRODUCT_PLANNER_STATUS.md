# WTK Game Product Planner — 当前状态及新对话交接

**状态快照：2026-12-05 18:08 UTC（INT-MERGE-01 独立 CI/测试范围审核；领域验收证据沿用历史记录）。**  
**常设设计及工作流程：** [GAME_PRODUCT_PLANNER_GUIDE.md](GAME_PRODUCT_PLANNER_GUIDE.md) GPP-03。  
**历史状态：** [2026-11-26 完整记录](https://github.com/dmoneyUK/three-kingdoms/blob/317f21a097d55c572f82f6350fecb6befd57754c/docs/GAME_PRODUCT_PLANNER_STATUS.md)；旧集成 [R2](https://github.com/dmoneyUK/three-kingdoms/blob/16f336f7d8080589ea3ebabc302607792df3580e/INTEGRATION_PLAN.md)、[R3](https://github.com/dmoneyUK/three-kingdoms/blob/8119b31d331708171dce5a3dcca5c9addfb0f13a/INTEGRATION_PLAN.md) 仅历史。此状态文件不授权新任务。

## 1. Owner 当前决定

- 目前没有正式用户，使用 main 直接合并、push、原有 CI 自动部署 Production。不要 Foundation、额外发布系统、临时开发分支、复杂在线迁移或重复审批；main CI 不变。
- Main Agent 只负责集成及 Production；AI/UX3 各自 Manager/Coding Agent 负责自己的功能、CI、Shared Staging、同步 main。后者须用完整集成 runtime，不能覆盖为单域 Worker。
- 2026-12-05 12:27 Owner 已直接给 Main Agent 指派执行指令，要求 GPP 只检查之前的任务和 handover，不再修改当前工作指令。该直接指令具体文字/本地执行情况未在 GPP 对话提供；不猜测，不重新派发。
- 16:50 Owner 明确纠正：先合并指定代码、缺什么 Production 配置/资源就补什么、原 CI 发布 Production；不考虑跨环境历史兼容。之后两个 Manager 按已部署 main 对齐开发分支和 Shared Staging，数据/资源隔离。GPP 更新 Main Handover 的完整执行步骤以及 R4/guide/status；未改变 source pins、开发分支任务、CI 或云资源。
- 性能/容量测试、优化全部 HOLD，未来另行人工监督；普通功能测试继续，live OpenAI 禁用。真实完整对局专项仍需单独许可。Owner 直接管理执行额度，Manager 设计完整有序批次，不因每个绿色单元重新申请审批。

- **18:51 Owner：合并两个 branch 最新代码。** 本轮 INT-MERGE-02 已授权，以 Main Handover 为执行合同，覆盖旧 pin 限制；UX3 R6 保留，不重做已部署的合并。AI HEAD 4b8a6437 尚缺 5 commits，UX3 eb2b327d 已在 main。保留独立审核证据与性能 HOLD 纠正要求，不新增测试项目。完成本轮 Production 发布后由两 Manager 对齐 Main/Staging。

## 2. 最新远程基线（更新 Planner 文档前读取；新会话须刷新）

| 分支 | 实际 HEAD | 最新材料/证据 |
| --- | --- | --- |
| main | f3c23ad1f54472982363039e7a14c5c2b5335b6b | Agent Handover；实际部署源码 03c59e98b23c0ecbdea7a7913a37d5fb741ffe80，CI 47548103410 |
| ux3 | eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f | R6 source 34e1b340c6f9c7677782ba99124898d582cd9190；deploy attempt 210043b426d025a6433d5cd02dfdcd66fd67f8db |
| feature/smart-bot-player | 4b8a64379818499299876034556b6ec1e5adb54e | D91 B1/S1 source 0f574054adcca39b280868873214ac5f16e0efc5，PENDING_REVIEW |
| ux-v2 | 上次读回 f8dbda6f90f33d9ca1b4421a1884447aa2e06c3f（本次未重新 pin） | legacy，不再开发/部署 |
| integration/foundation | 上次读回 1902a07604a1c898355bf7b61593e5aaa0c47241 | PR #3 历史离线 Foundation；取消后续，勿合并 |

本次 Handover、R4、guide/status 文档更新不能当作集成源码交付。

## 3. Main Agent — INT-MERGE-01 独立审核（Production PASS；测试/合并范围有待纠正）

Agent 完成报告 [INTEGRATION_HANDOVER.md](../INTEGRATION_HANDOVER.md) @ f3c23ad1f54472982363039e7a14c5c2b5335b6b。实际部署源码 03c59e98b23c0ecbdea7a7913a37d5fb741ffe80。独立读取 [CI 47546766500](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47546766500) 首轮失败及 [CI 47548103410](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47548103410) 最终成功的 jobs 和实际日志；最终 Fast 1267/1267、API 各 shard 264+182+3+37+90 pass、2 skipped、Browser 17/17；原 deploy.yml blob 0a51c47f3cac5c9d57a9ed804222fa4f0860f8da 未变。Deploy job 145763078547 实际记录 0015_production_bot_runtime.sql 应用成功、Production DO/Queue、Worker Version 6c2fc76c-7b2f-4ea6-a4c2-b2715a110f6f、root/health smoke success。Agent 报告真人+3 Bot gameplay smoke 及房间 cleanup，未在本次独立重演或读回实际 D1；Test Game 未实测。Production 交付事实 PASS，不等于全功能/独立 UI 验收。

**测试审核：**
- 失败 API job 145757016972：普通 shard 36 失败实际含 scheduler 34、FREE-BUDGET Runtime benchmark 1、server-owned Bot 功能 1；opt-out shard scheduler 34。并非所有失败均来自同一文件。真实 lease 409 已读日志。
- AI pin cbd025c3543439a2b70d2c9028561412ce08ac9b 与最终 main 的 bot-scheduler、bot-runtime-integration、bot-card-scenarios、run-api-suite、run-bot-runtime-tests 文件 blob 一致。API 修复提交 03c59e98 仅改 tests/run-tests.mjs，在普通本地 API harness 临时配置去掉 DO/Queue/DO migrations；真实 runtime shard 仍强制隔离的 local Worker/D1/DO/Queue，前后 90/90 pass。此修复合理，不恢复旧错误 harness，不删除安全测试，不放松 lease guard；不是 Production runtime 所有路径的证明。
- Production 配置提交 4dcac09e0e6f88c6f533ddae008a249c37dac355 修改配置校验脚本及 tests/ai-staging-config.test.mjs、tests/shared-deploy-config.test.mjs，新增一项实际执行的配置测试 requires isolated Production Bot resources and bounded Queue delivery；不能称本次完全没新增测试。安全断言本身合理。另 AI/UX3 merge 0a8ab870 改写 tests/ai-ux3-integration.test.mjs 原 mount-only readiness 用例为 Bot Hero refresh single Gateway owner，新增对 add/remove 与新 session 的断言，旧 readiness 断言不再直接覆盖；不能仅凭 CI 假定等价，需保持已认可功能覆盖。
- 指定 AI cbd025c3、UX3 0f730eda 均是最终源码祖先；但 UX3 R6 merge 6b882aa270091f02c67a19dec459464e3aa7e47d 和 origin/ux3 merge a8fdbfa5c88baee3f6fe3fdf961c71cff989a1a6 亦是交付历史。最终 ancestry 含 UX3 eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f；非仅指定 pins，Owner 若另行授权则按其指令，否则属 scope deviation。Fast 注册：main premerge 20、AI 108、指定 UX3 93、final 122；对三个指定 baseline 并集仅额外 tests/ux3-public-draw-journey.test.mjs，无缺失文件；与实际 UX3 tip 的并集完全一致。Browser H4 文件及 R6 draw journey 文件 blob 与实际 UX3 tip 相同。package.json browser smoke 从旧 main 单文件变为两指定分支继承的三个文件，实际 17 tests；workflow 文件未改。没有证据证明新增 R6 测试由 Main Agent 原创，但额外合并范围需 Owner 确认。
- **性能 HOLD 未落实：** 真实测试 tests/free-budget-benchmark.test.mjs、tests/api/free-budget-runtime-benchmark.test.mjs 已在最终 Fast/API CI 日志输出 FREE_BUDGET_BENCHMARK_JSON / FREE_BUDGET_RUNTIME_BENCHMARK_JSON，后者首次失败。两项来自 AI pin，并非 Main Agent 新写；应暂停常规自动执行，保留历史源码及合法性、安全功能回归。勿按文件名盲目删 ai-offline-benchmark 或 perf-baseline-metrics 的普通逻辑测试。现有 full-match manualOnlyFiles 隔离继续保留。

**判定：** Production deploy PASS；API harness 修复 PASS；合并/测试授权范围 REVIEW_REQUIRED（不宣称全部完成）。18:51 Owner 已授权两 branch 最新代码，因此 R6 合并范围问题关闭；不擅自回滚已部署源码、不删合理安全断言、不触发新发布。建议下一步仅针对实际问题：保留 Owner 18:51 已批准的 R6；移除两个真实性能 Benchmark 的常规注册并保留手工入口/显式 manual-only 分类及发现完整性验证；核对现有功能断言迁移；不得再加新的测试项目或修改 workflow。后续两个 Manager 按已确认的 Production 基线同步并对齐 Staging，非 Main 新的跨环境兼容任务。本状态记录不独立派发任务；18:51 本轮执行合同另见 Main Handover。

## 4. UX3 — 功能验证 green，Shared Staging 部署阻塞

当前 [UX3_DESIGN.md D22.50](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_DESIGN.md)、[UX3_AGENT_WORKFLOW.md AUTO-06](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_AGENT_WORKFLOW.md)、[UX3_HANDOVER.md](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/UX3_HANDOVER.md)。

- R6 修复真实 DrawTwo public proof：exact canonical linked result 归属证明，不要求实际 producer 不存在的单独 root actor；若 present metadata 矛盾仍 fail closed。保留实际 painted rect/collision，Owner 接受 recipient seat 为运动 endpoint，H4/PAC/其他 seat/control/hand privacy 不变。R6 不等于 iPhone Owner acceptance；独立 Manager 复核不可仅凭 CI 代替。
- [CI 47502220766](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47502220766) source 34e1b340，Agent 记录验证全绿，deploy 由 CI-only fence skipped。
- [CI 47506601448](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47506601448) source 210043b4：GPP 独立核实 4 validation jobs success（guard145632183488、API145632183594、Browser145632183600、Lint/Fast145632183670）；Agent 数量 Fast1021/1021、API397/397、Browser17/17、Guard53/53。Deploy145633507397 fail，preflight/build/dry-run/read-only D1 list success、publish failed、smoke skipped。
- Agent 报告 Cloudflare 10064，existing DO class BotProgressAlarm 未导出；5 个静态资源上传、无新 Worker version、无 remote migration apply。该失败发生在 Main 集成前；现 Main Production 已部署真实 Bot runtime。配置-only、空壳 DO、删除迁移、反复 retry 都不能解决。完整 AI + UX3 runtime 由 Main Agent 集成后，UX3 Manager 同步并实际验证导出、queue/ledger、重新部署 Shared Staging。无需重复开发 R6，不恢复旧 D17 Production 部署。
- UX3 已修改工作流指向 Shared Staging 且取消旧 queued Production run（Agent 报告）；仍需在集成后核实完整 runtime gate、与 AI 部署锁及真实 smoke。当前不宣称部署 PASS。
- FE-19、Lord Badge 已验收工程基线保留；UX2 crosswalk 残余（普通回合 §10.90、实机 §10.83、A/B discard owner §10.82）由 Manager 按当前状态处理。性能暂停。

## 5. AI Bot — D91 自主有限批次

当前 [AI_PLAYER_DESIGN.md D91](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_DESIGN.md)、[AI_PLAYER_ROADMAP.md R3](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_ROADMAP.md)、[AI_PLAYER_AGENT_WORKFLOW.md](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_AGENT_WORKFLOW.md)、[AI_PLAYER_HANDOVER.md](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/AI_PLAYER_HANDOVER.md)。

- D90 Lu Xun 独立工程 PASS，safe pool 16/30（不是全部技能/全局完整玩法验收），GAP-01 由 AI Manager 维护。D91 B1–B18 是已设计 ordered batch，G1/B19/B20 特定 gate，Roadmap 不独立授权。
- B1 S1 public tactical targeting：source 0f574054adcca39b280868873214ac5f16e0efc5；[CI 47478804973](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47478804973) GPP 独立核实 lint/Fast、API、Browser、AI Staging success，Production skipped。Agent 报告 Fast1152/1152、API579 pass/2 skipped、Browser2/2；Worker version 56ea0090-acef-4614-b424-6efb14b0624b，bounded smoke 15 revisions、epoch1→2、5 successors、privacy true、room closed/runtime idle/pending+claimed0/lease inactive/alarm cleared。具体日志/代码尚未在本次独立审核，当前 Agent 明确 PENDING_REVIEW/STOP，H1 B2 未启动；不能自动改成 Manager PASS 或另派 H1。
- 继续 canonical rules、public-only strategy、D1/DO/Queue lease/CAS，live model off、1 bounded hosted smoke 和同房间 cleanup，D71 不自动 full-match。当前 perf/LOG-02/OBS-02/RSP-01 历史证据缺口不等于当前功能失败，不擅自重新开启。
- Main 合并后，AI Manager 同步 main，协调与 UX3 共用 Staging 锁/验收窗口；各自完整 runtime，不覆盖成单域 Worker。保持自己工作流程与测试，不改 main CI。

## 6. 继续工作规则及下一次会话

1. 阅读 GPP-03 和本状态文件，再读取最新 main/INTEGRATION_HANDOVER.md、R4、三条 branch HEAD、两个 Manager 最新设计/工作流和相关 handover。必要时按具体任务读源码/CI；不要用旧状态猜测今日交付。
2. Main 已实际部署；先处理 §3 的测试/合并授权范围问题。无新交付不重复审核，不擅自重新派发、回滚或触发部署。
3. Main 集成实际交付后检查 exact SHA、原 CI、真实 Production deployment；再通知两个 Manager 自行同步/恢复 Shared Staging。完整游戏和性能验收不是本次集成的前置条件。
4. 继续使用中文沟通及工作文档、英文代码与 commit message。不要自行实现游戏代码，不更改 Agent 当前任务、Cloudflare、CI 或其他分支，除非 Owner 明确要求相应操作。

本次仅更新 GPP status 审核事实，未修改 Agent Handover、源码、CI、领域任务或真实环境。
