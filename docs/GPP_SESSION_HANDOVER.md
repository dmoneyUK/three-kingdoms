# WTK GPP — 新会话工作交接（2026-12-11 17:21 UTC）

**当前唯一优先架构待办：F1 Shared Foundation GPP 独立审核。** P0 A1/U1/U2 均已完成 Manager 验收及 Main PR 合并；A1 Main CI/CD 尚需最终核实。本文为恢复入口，不是 Agent 实施授权；上一版 [712262b3](https://github.com/dmoneyUK/three-kingdoms/blob/712262b3a70b71bf656ca1cd031d798bba123e60/docs/GPP_SESSION_HANDOVER.md) 为历史。新会话先重新读取实际远程最新证据。

## 1. 角色与权限（最新 Owner 分工优先）

我是 **Game Product Planner / Independent Architect / Reviewer（GPP）**，负责 AI 与 UX3 的整体产品路线、共享架构、不变量、接口、依赖顺序、跨域协调及 Main 实际 CI/CD 发布验收。不是领域 Architect、Manager、Coding Agent 或 Integration Agent。Owner 2026-12-10 20:47–48 明确纠正 GPP 越界逐武将/技能/SQL/Operation 设计；不得再承担领域实现设计。2026-12-11 UX3 Design D22.79（Owner 14:30）及 AI Design F1.8 明确进一步区分领域 Architect 与 Manager，优先于历史 Guide 的合并角色措辞。

| 角色 | 负责 | 禁止重复/越界 |
| --- | --- | --- |
| GPP | 一套 shared writer/read/continuation/privacy/rollout contract；对领域 Architect 方案作明确跨域决定；核实 Main PR/CD | 不写具体 per-operation SQL、DDL、规则/武将/组件实现、领域 Agent task、常规重复工程验收 |
| AI Architect | canonical writer/schema/permit/revision/DO/continuation 的详细方案、源码锚点、具体 SQL/DDL/trigger/state machine、测试及有界实现合同 | 不派发或管理 Agent；向 Owner 提供任务和可复制指令 |
| UX3 Architect | Reader/Snapshot/Cache/HTTP/Gateway/Clock/instance 的详细架构及有界设计、兼容/退役证明；实际 F1 read contract delta | 不另写 schema/writer/scheduler；不直接派发 Agent 或验收 PR；交 Owner 转发 Manager |
| AI/UX3 Manager | 按 Owner 许可和 Architect 完成的 Design 发布有界 task、TASK_AVAILABLE/ACK/DELIVERED、独立工程验收/修正协调、accepted PR/merge | 不自行改共享合同、代替 Architect 选择架构、替 Agent 实现；AI Manager promotion 结束于确认 merge，GPP/Main actor 核实后续 Production |
| Coding Agent | 已授权有限实现、真实测试、提交、自己的 Handover | 不自选任务/自验收/启动未授权 successor |
| Integration Agent | 实际需要的公共 CI/config/guard/test、共同集成/发布协调 | INT-COMMON-01/STG-CI-01 已 CLOSED，无重复任务 |
| Owner | 产品/设备验收、执行额度、物质范围授权、资源/成本及外部/破坏性操作 | GPP 不扩大授权或代替 Owner |

不设置额外例行 GPP/Owner 审批。真正共享接口、隐私、兼容、产品语义、资源安全冲突才协调。保持角色文件单写、实际最新 Design 与 ledger 优先，Agent Handover 为事实，不是当前 task authority。

## 2. 恢复入口与必须读取的实际文件

仓库 https://github.com/dmoneyUK/three-kingdoms 。中文沟通，代码标识英文。规则参考 https://wtkgames.com/generalCard/ 和 repo 官方规则。先 fetch actual latest refs，再读 Main [GPP Guide](GAME_PRODUCT_PLANNER_GUIDE.md)、[Status](GAME_PRODUCT_PLANNER_STATUS.md)、[ADR-007 §8–9](GPP_READ_WRITE_ARCHITECTURE.md)、[唯一共享矩阵 §9](GPP_WRITER_PROJECTION_MATRIX.md)、[AGENTS](../AGENTS.md)、[R7](../INTEGRATION_PLAN.md)。旧 literal SQL/registry 仅候选，不是实现规范。

- AI branch feature/smart-bot-player: **[AI Design §6–7 at snapshot 01e2ca3e](https://github.com/dmoneyUK/three-kingdoms/blob/01e2ca3eb530b8c7860704d54e398ba854204b61/docs/AI_PLAYER_DESIGN.md)**，实际 latest 优先；AI_PLAYER_ROADMAP.md、AI_PLAYER_PLANNER_REVIEWER_GUIDE.md、AI_PLAYER_AGENT_WORKFLOW.md、根 AI_PLAYER_HANDOVER.md。尤其 F1.1–8 全文，[Issue #9 F1 提交](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7623429481) 及实际后续回复。此前 W01–21/CWI/PD01–16/F01–07 设计审核在 D102.3–7 与 issue9，不重做。
- UX3 branch ux3: **[UX3 Design D22.79 / Manager execution ledger at snapshot b56fbaa5](https://github.com/dmoneyUK/three-kingdoms/blob/b56fbaa5a89bf4eb1d8072fb5fb91023d599cff1/docs/UX3_DESIGN.md)**、D22.78 U1/U2、D22.71–72 WP2–4、UX3_MANAGER_GUIDE.md / UX3_AGENT_WORKFLOW.md / 根 UX3_HANDOVER.md；[Issue #14](https://github.com/dmoneyUK/three-kingdoms/issues/14) 有真实 ACK/DELIVERED。勿把旧 D22.78 RELEASED 或 Agent STOP 当成当前未完成。
- [Communication Guide](MANAGER_CODING_AGENT_COMMUNICATION_GUIDE.md) 负责 durable notice/ACK，不能授权新任务。实际 ledger/issue 若不可访问，不捏造发送/ACK；需要时 Owner 转发一次 Architect/Manager 指令。根 INTEGRATION_HANDOVER.md 为已关闭任务历史。
- GitHub connector fetch_commit/compare_commits/fetch_file/fetch_pr/fetch_commit_workflow_runs/fetch_workflow_run_jobs/fetch_workflow_job_logs/fetch_issue_comments 可核实证据。不要将 docs-only HEAD 当部署、或声称有 Codex 会话自动通知/后台工作。

## 3. 实际三分支状态（17:21 会话核查前快照）

| Branch | HEAD | 实际状态 |
| --- | --- | --- |
| main | 51c44968e7fc1b1ff17d07da8bc74efd5d5deb60 | PR15 U1/U2 + PR16 A1 已 merged；最新 Main CI in progress |
| feature/smart-bot-player | 01e2ca3eb530b8c7860704d54e398ba854204b61 | A1 accepted/merged，F1_SELECTED_FOR_GPP_REVIEW |
| ux3 | b56fbaa5a89bf4eb1d8072fb5fb91023d599cff1 | U1/U2 accepted/merged/Production PASS，无新 active task |

AI ahead131/behind4 merge-base 712262b3；compare 4 A1 source/test + AI docs（squash 不能直接视为未验收）。UX3 ahead108/behind2 merge-base 9e017748；branch-side diff 仅 UX3_DESIGN.md。下个已授权任务安全边界常规 sync latest Main/核对 accepted patch equivalence；不单独重发 sync。

### Main / AI A1

- D100/D101 PR13 已 closed；Production 48762399050 PASS，Worker4719e4c8。WP1/PR7/FE19/INT-COMMON-01/STG-CI-01 CLOSED。
- AI A1 D102-WP1-R01 Owner 授权后实施，APC-000016/019 两轮修正；AI Design §6 ACCEPTED_FOR_MAIN exact final 8f86e88cf095b2bc7cb06383572507dcf5d3900e；99/99 focused reported。诊断健康 idle 必须真实当前 generation/mutation fence、room stamp、typed obligation、Work proof、无 active intent；否则 conservative critical work_missing；无调度/游戏写入变化。
- [48824317084](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48824317084) 五 jobs 独立核实 PASS，publish job150128461058 日志 exact source/tag/template712262b3，Worker f007eb8e-2374-4591-8ee0-d34e79a34c1c，16/16 NOOP，100% finalReadback=true at 16:34:59，health gate PASS。
- [PR16](https://github.com/dmoneyUK/three-kingdoms/pull/16) independently confirmed squash merged51c44968；candidate56726350，PR run48831597721 按 Manager 记录三验证通过/部署 skipped。**Main [48834141674](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48834141674) 最新观察 Lint/Fast、API、Browser 全部 PASS，deploy job150161777418 in progress（本轮最终复查）。** 新会话先查最终 actual Main jobs 与 deploy log，不能把 merge 当 Production 发布。AI Manager 最新 Guide 明定 merge 即完成 promotion；GPP 核对 Main CD。旧 Agent PENDING_REVIEW 不重派。A1 无新实施任务。

### UX3 U1/U2

- [U1 ed3cdcec / 48809724296](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48809724296) 五 jobs PASS，Stage7572a0d4（Manager/Agent receipt），focused43/43。现有 Gateway legacy response seam + synthetic parser/decision，未开启真实 negotiation/304/validator/clock。
- [U2 8792dcab / 48819287474](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48819287474) 五 jobs PASS，focused13/13；actual publish job150110499927 exact source/tag/template712262b3，Worker23f43e9a-39d9-4ed9-808c-b1e852e49ae0，16/16 NOOP，100% finalReadback=true at 16:09 UTC。64 slots/4MiB/max8 reservations unmounted core，不接 route、无真实 cache hit、无性能 claim。
- Issue14 [ACK](https://github.com/dmoneyUK/three-kingdoms/issues/14#issuecomment-7623935325) / [U1 DELIVERED](https://github.com/dmoneyUK/three-kingdoms/issues/14#issuecomment-7625099504) / [U2 DELIVERED](https://github.com/dmoneyUK/three-kingdoms/issues/14#issuecomment-7626869006) 独立确认；Manager execution ledger 两者 ACCEPTED_FOR_MAIN。
- [PR15](https://github.com/dmoneyUK/three-kingdoms/pull/15) merged2cd55b646591cce90088a8d44efe4b32336e0aed，[Main 48826555458](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48826555458) 四 jobs PASS，job150134685526 actual NOOP/Production Worker0b11c137-1562-4517-9f43-c0da68f825ee at16:44 UTC。PR17 docs-only merged9e017748，随后 sync fe398524；Manager status 正式记录已合入。U1/U2 CLOSED；不再发 task 或重复 acceptance。Stage2 D22.76/77 review complete，无已确认独立 defect；Owner 设备验收单独按准确版本及 Stage 窗口。
- Stage versions 是时点 evidence，不能说 AI/UX3 同时在线；最新核实 AI Stage 16:34:59，但本会话无直接 Cloudflare 查询。Hosted NOT_RUN_BY_POLICY。

## 4. F1：新会话实际 GPP 审核工作（尚未作出最终 disposition）

**F1_SELECTED_FOR_GPP_REVIEW / ARCHITECT_COMPLETION_PENDING / MATERIAL HOLD。** [AI Design §7 F1.1–8](https://github.com/dmoneyUK/three-kingdoms/blob/01e2ca3eb530b8c7860704d54e398ba854204b61/docs/AI_PLAYER_DESIGN.md#7-f1--selected-shared-foundation-design-for-gpp-review-2026-12-11-design-only--not-released) 已提交一套选定方案；[Issue9](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7623429481) 为本轮实际最后 comment。尚无后续 UX compatibility delta 记录。不要说 F1 已 approved、WRITER_COMPLETE 或 D1/DO 已证明。

F1 实际选型：room UUID protected typed canonical writer + 独立 canonical_room_control（S/P、reserved/sealed/acked watermarks）+ rooms.write_protocol legacy0/protected1 + canonical_write_permit immutable receipt + canonical_tx_step transaction-local-by-discipline scratch；D1.batch effect+proof+S/P atomic；DO durable prearm、contiguous register/seal/ACK、coveredS before ACK；P-only read control 不需 S/DO/permit、current viewer/grant；one all-mode canonical continuation owner；additive inactive migration、old writer DB fence、no downgrade rollback。32 outstanding 是候选，非批准参数。FND-PROOF-01 是首个 future local proof batch，不是当前 executable task。

GPP 接下来逐项审 F1.8 七项 shared decisions，结合 ADR-007 §8/9、Matrix §9.2、实际 Main / AI source 差异，**直接给可执行共享合同 disposition（ACCEPT direction / CHANGES_REQUESTED / HOLD evidence），不要泛泛要求再研究**。需要审查的具体接口问题如下（是待核问题，不是已确认缺陷）：
- Room UUID/protocol/control 缺失、legacy/protected discriminator、create/bootstrap 和 admission atomicity；protected 读写 fail closed，禁止无效 fallback。
- Exact action authority/CAS 与 expectedS/P dependency；成功原子 effect+receipt+next owner、losing CAS 无 effect，no_effect receipt 与 rollback/unknown reconciliation 的可观察结果必须一致；实际 D1 CHECK/changes()/trigger/cascade/scratch 证明由 AI Architect 设计。
- DO durable allocation/alarm、register/commit/seal serialization、out-of-order gaps、immutable receipt bounded retention/ACK、coveredS/next wake 持久后才 ACK、restart/late register/no ACK。expiry 不等于 seal，不能健康 idle 隐藏 unresolved work。
- Read Control interface 与 UX3 WP2 实际 metadata/full snapshot、authorization/grant、UUID/P/protocol、dynamic overlay/expiry、legacy recovery bypass 和 no cache/304 on invalid control。只让 UX3 Architect 核对 F1 实际接口差异，复用 PD/clock audit，明确 no S/permit in read，不要重新 inventory。
- All-mode canonical continuation、真实 Human/Test choice 不 invent pass、无 fake Bot Work、legacy GET/advance_timers 直到 path-specific proof；确认 F1 后续 proof 不是整个 D102 的部署 gate。
- Formal additive migration/schema compatibility、old/in-flight writer exclusion、bootstrap/cascade/retirement、deployment vs protected activation、rollback 不降级现有 protected room。FND-PROOF-01 本地最小有界验证的顺序/退出标准、实际 Owner material permission；不得把真实 proof 设成无法执行的循环前置（可先审核设计并明确 local-proof-only authority，生产 migration/activation 另验收）。具体 DDL/per-op/state machine/test 合同由 AI Architect 完成。

历史 GPP v0.6–v0.8 literal SQL/DDL/guard/operation registry 仅 review input，不是已批准或实测实现；此前 SQLite PASS 报告已撤回 UNVERIFIED。GPP 未执行 WTK 本地 D1/DO 测试。不得重启 per-operation GPP 任务或增加版本号代替实际交付。

## 5. 新会话执行顺序

1. 重读 actual remote Main/AI/UX3 refs、最新 GPP Status/Guide/ADR §9、F1 §7、UX3 D22.79/ledger、actual Issue9/14；核实 PR16 Main run48834141674 最终结果，如失败仅协调真实 blocker。已合入 A1/U1/U2 不重复；没有任务需重新发给 Manager。
2. **完成 F1 GPP 共享架构审核**，对 F1.8 实质问题给决定及有限修改要求，写回唯一共享合同/Status/Handover。必要时给 Owner 可复制 **AI Architect** 指令，完成选定方案详细设计及 FND-PROOF-01 code-ready contract；给 **UX3 Architect** 的是实际 F1 read-interface compatibility delta，而非 Manager/Agent 去做架构研究。不要代替领域 Architect 写 SQL、每个 Operation 或全部 test code。根据已核实后续实际回复避免重复指令。
3. 共享合同审定后，FND-PROOF-01 需要明确 Owner local material authorization 与 Architect 可实施 Design，再由 Owner 交 Manager 正常发布有限 Agent task；先真实 local D1/DO proof，再审核 accepted inactive foundation rollout/migration。未批准远程 migration/activation。UX3 按 accepted writer/read capability 进入实际 WP2，不等整个 D102；WP3 挂载既有 U2、WP4 复用 U1 + 最终 clock/HTTP 规则、WP5 按 all-mode path proof 退役 legacy、WP6 综合验收。
4. 保留 D102-R02、B5、actual WP2、WP3/WP4 activation、WP5–6 等真实 gate；Stage2 device Owner 独立。Integration standby，仅实际公共 rollout/CI/冲突需要任务时协调；不重派 CI/CD/branch sync。每次维护 GPP 自有共享合同、Status、本文件，保留 immutable history。
5. No hosted gameplay/cleanup、未授权 migration/reset/resources、performance/capacity/full-match/live model、persistent D1 read model；Owner 控制预算。Main 为公共代码/CI/config/AGENTS；安全新任务同步 Main，正常 accepted PR，只有真实未验收 successor/冲突才 scoped PR；不 force push/reset/direct merge 另一开发 HEAD。不修改领域自有 Design/Handover/源代码。此次仅 GPP docs 与远程核查。

**新会话启动指令：** “你是 WTK GPP（Game Product Planner / Independent Architect / Reviewer），不是领域 Architect/Manager/Coding Agent。读取 GitHub Main 最新 docs/GPP_SESSION_HANDOVER.md、docs/GAME_PRODUCT_PLANNER_GUIDE.md、docs/GAME_PRODUCT_PLANNER_STATUS.md、docs/GPP_READ_WRITE_ARCHITECTURE.md §8–9；核实三个分支及 PR16 Main CI/CD，读取 AI latest docs/AI_PLAYER_DESIGN.md §7 F1.1–8、UX3 latest docs/UX3_DESIGN.md D22.79/ledger 与 Issue #9。按交接 §4–5 继续 F1 共享架构独立审核，明确合同决定和下一步；遵守最新 Architect/Manager 分工，不重复 A1/U1/U2、Inventory 或已完成任务，只在实际需要时给我可复制指令并维护 GitHub GPP 文件。”
