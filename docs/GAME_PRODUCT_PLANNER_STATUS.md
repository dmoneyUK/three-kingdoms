# WTK Game Product Planner — 当前状态及新对话交接

**状态快照：2026-12-06 01:01 UTC（INT-MERGE-03 已授权并派发，AI Production-parity Staging 已核验）。**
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
| main | 78ac1be376bf2800bf7eb5ec1972fddacc954e96（本轮 GPP 更新前） | material 4a59320a；INT-MERGE-03 RELEASED |
| ux3 | eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f | R6 source 34e1b340c6f9c7677782ba99124898d582cd9190；deploy attempt 210043b426d025a6433d5cd02dfdcd66fd67f8db |
| feature/smart-bot-player | 8594b44117bc4f5eefb373b4982b89d8df5433f0 | material ff5f1645；CI 47587084647；Staging parity PASS |
| ux-v2 | 上次读回 f8dbda6f90f33d9ca1b4421a1884447aa2e06c3f（本次未重新 pin） | legacy，不再开发/部署 |
| integration/foundation | 上次读回 1902a07604a1c898355bf7b61593e5aaa0c47241 | PR #3 历史离线 Foundation；取消后续，勿合并 |

本次 Handover、R4、guide/status 文档更新不能当作集成源码交付。

## 3. Main Agent — INT-MERGE-03 RELEASED / INT-MERGE-02 历史

**当前指令（覆盖以下历史）：** Owner 01:01 授权 Main 合并 AI 已验证最新代码并完成原 CI/Production；允许重置 Production 游戏 D1，无需保留数据。AI HEAD 8594b441，material ff5f1645，已含 main 78ac1be3；CI 47587084647 实际 Fast1269/1269、API success/runtime93/93、Browser17/17、Staging deploy success、Production skipped；Staging D1 16 canonical migrations、version 21819c1d-8840-46fb-b871-aa5c0746bdd4，普通真人+3 Bot smoke all heroes/4 Bot actions/11 revisions/private isolation/playing 通过，Agent 报告关闭。原 stall 未复现、根因未知。Main 当前唯一合同 [INT-MERGE-03](../INTEGRATION_HANDOVER.md)；一次性现有 Production D1 UUID 原位重建、正式 chain、原 CI 发布、真实游戏 smoke，后续 UX3 同步。GPP 未执行实际 reset/merge/deploy。

历史：Owner 18:51 授权最新两分支；18:58 要求公共测试体系。最新 Main material 4a59320a17c657be1db9117dcfadbf005fdc8ec2（AI merge 70aa769，AI tip 4b8a6437、UX3 tip eb2b327d），Agent 报告 dc7d8476。GPP 20:42 独立读 CI 47561221972 全部 jobs/logs：Fast 1270/1270、API 578 pass/2 skipped/0 fail（真实本地 Bot runtime 93/93）、Browser17/17、两个性能 benchmark 未执行；deploy 145804712356 success、D1 No migrations to apply、Worker Version 118ba829-6b0b-4b26-b990-873214e813a9。原 Main CI 不变。公共测试 helper 和五个 Runner 文件修改，正式 drizzle/production、local-only profile/DO/Queue、安全断言保留。未新增测试用例。纯可移植 deployment/script 单测的 common Fast 注册尚待整理；两开发分支尚未同步，不能称 parity PASS。

实际 Production 真人+3 Bot smoke 据 Agent 报告 Human 和一个 Bot 选将后停在 heroes；一条 consumed work、attempts=1、actions_reserved=1、lease_until=0，heartbeat 不恢复；原房间 UUID/DO/Queue 证据尚未提供。GPP 已核实 worker/index.ts、worker/bot-progress-do.ts、wrangler.jsonc 与上一部署 03c59e98 blob 一致；不能归因于 S1 或 CI helper，亦不能排除其他源代码/配置问题。Production 诊断关闭，缺日志不代表无异常。现有 expireInactiveRoom 仅适用 playing，heroes 无现成安全清理路径。禁止直接修改/删除生产数据、启用测试后门或盲回滚。

**历史 INT-MERGE-02 后续任务（由新指令取代）：** [INTEGRATION_HANDOVER.md](../INTEGRATION_HANDOVER.md) 已替换为聚焦排查的 Step 1–4；Main Agent 保留原房间只读证据，AI Manager 协助追踪 canonical successor→DO persist/alarm→Queue→claim→D1 work，已有正常速度测试 P02 有界复核（注意已有 deadline 局限），证据驱动最小修复，原 CI 发布并实际正常 Bot smoke；如房间仍无法通过正常路径关闭，先提供准确 UUID/状态及安全清理方案让 Owner 授权。完成后两个 Manager 按历史 [dc7d8476](https://github.com/dmoneyUK/three-kingdoms/blob/dc7d8476d4e97296dc62636521880d011dedac6f/INTEGRATION_HANDOVER.md) Step 6 对齐 Main 公共测试及 Shared Staging。性能 HOLD 不变，不重做已完成合并/CI 修复。

历史 INT-MERGE-01 独立审核见 [8144fa22](https://github.com/dmoneyUK/three-kingdoms/blob/8144fa22fb379bd616585557a097d16eae3b5a41/docs/GAME_PRODUCT_PLANNER_STATUS.md)。旧 CI 47546766500 的 36 个不同失败为 scheduler34 + benchmark1 + lobby1，另 opt-out 34 重复；真实根因为 legacy harness/Production DO/Queue 错配，已修复。AI 历史两 benchmark 本就自动执行，非 Main 新写；已暂停。R6 合并范围 Owner 18:51 已授权。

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
2. Main 已实际部署，当前优先 §3 Production Bot follow-up；公共测试修复不重复执行，三分支 parity 待后续同步。
3. Main 集成实际交付后检查 exact SHA、原 CI、真实 Production deployment；再通知两个 Manager 自行同步/恢复 Shared Staging。完整游戏和性能验收不是本次集成的前置条件。
4. 继续使用中文沟通及工作文档、英文代码与 commit message。不要自行实现游戏代码，不更改 Agent 当前任务、Cloudflare、CI 或其他分支，除非 Owner 明确要求相应操作。

本次更新 Main Handover 和 GPP status；未修改源码、CI、领域分支或真实环境，未独立重演生产房间。
