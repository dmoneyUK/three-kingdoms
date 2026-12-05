# WTK Game Product Planner — 当前状态及新对话交接

**状态快照：2026-12-05 16:50 UTC（Production first 任务修订；开发分支证据沿用此前已核实记录）。**  
**常设设计及工作流程：** [GAME_PRODUCT_PLANNER_GUIDE.md](GAME_PRODUCT_PLANNER_GUIDE.md) GPP-03。  
**历史状态：** [2026-11-26 完整记录](https://github.com/dmoneyUK/three-kingdoms/blob/317f21a097d55c572f82f6350fecb6befd57754c/docs/GAME_PRODUCT_PLANNER_STATUS.md)；旧集成 [R2](https://github.com/dmoneyUK/three-kingdoms/blob/16f336f7d8080589ea3ebabc302607792df3580e/INTEGRATION_PLAN.md)、[R3](https://github.com/dmoneyUK/three-kingdoms/blob/8119b31d331708171dce5a3dcca5c9addfb0f13a/INTEGRATION_PLAN.md) 仅历史。此状态文件不授权新任务。

## 1. Owner 当前决定

- 目前没有正式用户，使用 main 直接合并、push、原有 CI 自动部署 Production。不要 Foundation、额外发布系统、临时开发分支、复杂在线迁移或重复审批；main CI 不变。
- Main Agent 只负责集成及 Production；AI/UX3 各自 Manager/Coding Agent 负责自己的功能、CI、Shared Staging、同步 main。后者须用完整集成 runtime，不能覆盖为单域 Worker。
- 2026-12-05 12:27 Owner 已直接给 Main Agent 指派执行指令，要求 GPP 只检查之前的任务和 handover，不再修改当前工作指令。该直接指令具体文字/本地执行情况未在 GPP 对话提供；不猜测，不重新派发。
- 16:50 Owner 明确纠正：先合并指定代码、缺什么 Production 配置/资源就补什么、原 CI 发布 Production；不考虑跨环境历史兼容。之后两个 Manager 按已部署 main 对齐开发分支和 Shared Staging，数据/资源隔离。GPP 更新 Main Handover 的完整执行步骤以及 R4/guide/status；未改变 source pins、开发分支任务、CI 或云资源。
- 性能/容量测试、优化全部 HOLD，未来另行人工监督；普通功能测试继续，live OpenAI 禁用。真实完整对局专项仍需单独许可。Owner 直接管理执行额度，Manager 设计完整有序批次，不因每个绿色单元重新申请审批。

## 2. 最新远程基线（更新 Planner 文档前读取；新会话须刷新）

| 分支 | 实际 HEAD | 最新材料/证据 |
| --- | --- | --- |
| main | d7f4d0beaa0d71438ebef3a581646081b37b8032 | Production first 执行合同文档；尚未发现集成源码交付 |
| ux3 | eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f | R6 source 34e1b340c6f9c7677782ba99124898d582cd9190；deploy attempt 210043b426d025a6433d5cd02dfdcd66fd67f8db |
| feature/smart-bot-player | 4b8a64379818499299876034556b6ec1e5adb54e | D91 B1/S1 source 0f574054adcca39b280868873214ac5f16e0efc5，PENDING_REVIEW |
| ux-v2 | 上次读回 f8dbda6f90f33d9ca1b4421a1884447aa2e06c3f（本次未重新 pin） | legacy，不再开发/部署 |
| integration/foundation | 上次读回 1902a07604a1c898355bf7b61593e5aaa0c47241 | PR #3 历史离线 Foundation；取消后续，勿合并 |

本次 Handover、R4、guide/status 文档更新不能当作集成源码交付。

## 3. Main Agent — INT-MERGE-01，当前优先审核

任务文件：[INTEGRATION_PLAN.md R4](../INTEGRATION_PLAN.md)；[INTEGRATION_HANDOVER.md](../INTEGRATION_HANDOVER.md)。远程 handover 是 GPP 16:50 更新的 Step 1–7 执行合同，不是 Agent 完成报告。main 原 .github/workflows/deploy.yml blob 0a51c47f3cac5c9d57a9ed804222fa4f0860f8da，push 到 main 或 legacy ux-v2 时验证成功后自动远程迁移/发布。未见合并源码、exact main CI/Production deployment 交付；本地据 Owner 转述 Agent 已合入文档，实际 material 进度未核实。Owner 已自行调整指令，下一次要求审核时直接检查最新实际 source SHA、CI/deploy、版本及 handover；不把状态文件当新派发。

R4 初次明确 pin：AI cbd025c3543439a2b70d2c9028561412ce08ac9b（Lu Xun，D90 工程 PASS，CI 47453613672），UX3 0f730edacee7b5279658e4a426dbd56212e22af5（Lord Badge，CI 47425179386，FE-19 已验收）；AI 与 UX3 共同祖先 0a08e7960725988584dc740c0cfa5f8f6969ff98。较新 S1/R6 不因绿色 CI 自动改 pin；Owner 后续直接授权优先，审核时核对实际输入。不得重新强制旧 pin 覆盖新授权。

重点：真实 merge ancestry、保留 main CI、AI canonical runtime/DO/Queue 和 UX3 RoomSession/Gateway/Store、普通 Bot/Test Game 安全、正式 Production migration、独立 Production bindings。主分支执行目标为 push → 原有 CI → 修复 → Production 发布，不以本地 commit 或 Staging 为终点。只处理具体阻塞；无需再等待 Foundation、PR、额外 GPP push 审批。实际 Production D1/DO/Queue/ledger/version 尚未由 GPP 读回，不声称就绪。详细执行步骤见最新 Handover。禁止以 Staging 或空库历史兼容作为 Main gate。Main 发布后两个 Manager 向 Production 对齐，保留自己后续工作。

## 4. UX3 — 功能验证 green，Shared Staging 部署阻塞

当前 [UX3_DESIGN.md D22.50](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_DESIGN.md)、[UX3_AGENT_WORKFLOW.md AUTO-06](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_AGENT_WORKFLOW.md)、[UX3_HANDOVER.md](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/UX3_HANDOVER.md)。

- R6 修复真实 DrawTwo public proof：exact canonical linked result 归属证明，不要求实际 producer 不存在的单独 root actor；若 present metadata 矛盾仍 fail closed。保留实际 painted rect/collision，Owner 接受 recipient seat 为运动 endpoint，H4/PAC/其他 seat/control/hand privacy 不变。R6 不等于 iPhone Owner acceptance；独立 Manager 复核不可仅凭 CI 代替。
- [CI 47502220766](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47502220766) source 34e1b340，Agent 记录验证全绿，deploy 由 CI-only fence skipped。
- [CI 47506601448](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47506601448) source 210043b4：GPP 独立核实 4 validation jobs success（guard145632183488、API145632183594、Browser145632183600、Lint/Fast145632183670）；Agent 数量 Fast1021/1021、API397/397、Browser17/17、Guard53/53。Deploy145633507397 fail，preflight/build/dry-run/read-only D1 list success、publish failed、smoke skipped。
- Agent 报告 Cloudflare 10064，existing DO class BotProgressAlarm 未导出；5 个静态资源上传、无新 Worker version、无 remote migration apply。Main 仍无 Bot runtime。配置-only、空壳 DO、删除迁移、反复 retry 都不能解决。完整 AI + UX3 runtime 由 Main Agent 集成后，UX3 Manager 同步并实际验证导出、queue/ledger、重新部署 Shared Staging。无需重复开发 R6，不恢复旧 D17 Production 部署。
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
2. 当前最优先等 Owner 要求审核 Main 已实际 push 的集成结果；如远程未变化，只说明未交付、需要实际 Agent 报告，不重复派任务或改 live 指令。若 Owner 请求新设计，再明确 scope 和权限。
3. Main 集成实际交付后检查 exact SHA、原 CI、真实 Production deployment；再通知两个 Manager 自行同步/恢复 Shared Staging。完整游戏和性能验收不是本次集成的前置条件。
4. 继续使用中文沟通及工作文档、英文代码与 commit message。不要自行实现游戏代码，不更改 Agent 当前任务、Cloudflare、CI 或其他分支，除非 Owner 明确要求相应操作。

本次更新 Main Handover/R4/GPP guide/status，未实际运行 Main Agent、合并源码、发布 Worker 或修改领域任务。
