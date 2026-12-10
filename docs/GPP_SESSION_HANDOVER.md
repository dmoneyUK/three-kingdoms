# WTK Game Product Planner — 新会话交接与下一阶段执行计划

**快照：2026-12-10 19:36 UTC（英国时间），GPP-05 / Integration Protocol R7。** 角色：Game Product Planner / Independent Architect / Reviewer。本文替代上午的 09:33 交接（[历史版本](https://github.com/dmoneyUK/three-kingdoms/blob/6ab6c0624526ab7f75099d43fe739bf9e5449056/docs/GPP_SESSION_HANDOVER.md)）。本文为状态和执行顺序，不新增领域实施授权、修复额度或云端操作权限。每次恢复必须刷新真实 GitHub 证据。

## 1. 项目、权威资料及责任

仓库：https://github.com/dmoneyUK/three-kingdoms
卡牌与武将参考：https://wtkgames.com/generalCard/

- GPP：唯一共享架构及协议 owner，负责设计精确契约、跨域依赖、独立源码/CI 审核、产品及共享发布协调；不是 Coding Agent。
- AI Manager/Agent：Manager 拆分设计并独立验收；Agent 在已授权范围内实施 canonical mutation、typed writer、S/P revisions、permit/seal、schema/migration、server scheduler、recovery 和 Bot 决策。
- UX3 Manager/Agent：Manager 负责 read/UX 设计与验收；Agent 实施 versioned read、viewer projection、L1、ETag、Gateway/Store、客户端恢复退出。
- Integration Agent：仅公共 CI/CD、配置、测试基础设施、必要集成工程；不修改游戏核心或领域 Handover。
- Owner：产品/实机 gate、Agent allowance、资源/破坏性操作；普通领域工程验收委托 Manager。

恢复前按最新版本阅读 Main [GPP Guide](GAME_PRODUCT_PLANNER_GUIDE.md) GPP-05、[Status](GAME_PRODUCT_PLANNER_STATUS.md)、[R7](../INTEGRATION_PLAN.md) §0、[AGENTS](../AGENTS.md)、[ADR-007](GPP_READ_WRITE_ARCHITECTURE.md)、[唯一 Matrix v0.5](GPP_WRITER_PROJECTION_MATRIX.md)、[Staging CI 历史契约](WTK_SHARED_STAGING_CI.md)（R7/INT-COMMON-01 优先于旧冲突规定）、[Integration Handover](../INTEGRATION_HANDOVER.md) 当前任务。
AI branch：docs/AI_PLAYER_DESIGN.md、AI_PLAYER_ROADMAP.md、AI_PLAYER_PLANNER_REVIEWER_GUIDE.md、AI_PLAYER_AGENT_WORKFLOW.md、AI_PLAYER_HANDOVER.md。
UX3 branch：docs/UX3_DESIGN.md D22.75、UX3_MANAGER_GUIDE.md、UX3_MANAGER_BOOTSTRAP.md、UX3_AGENT_WORKFLOW.md、UX3_HANDOVER.md。
联合审核 [Issue #9](https://github.com/dmoneyUK/three-kingdoms/issues/9)、D101-B [Issue #8](https://github.com/dmoneyUK/three-kingdoms/issues/8)。使用 GitHub connector 核对准确 refs/diff/blob、PR、CI jobs/logs、部署版本和实际任务状态。中文沟通，保留英文代码标识；给 Agent 有界、可执行、可复制合同。

## 2. 本轮总结与真实状态（写本文前的远程快照）

| Branch | HEAD | 状态 |
| --- | --- | --- |
| main | 6ab6c0624526ab7f75099d43fe739bf9e5449056 | GPP-05/R7 五个 Markdown 治理提交，非新 material 发布 |
| feature/smart-bot-player | 12ae653884a15118016ec2c2ce05df6d70cb2926 | Main 2138d1bb 已同步，最新公共 CI-only material green；R7 docs 尚待安全同步 |
| ux3 | 753d16ecf0b51bca8508ce75d2b6270266e49e8a | D22.75 治理更新；Main 2138d1bb 已同步，R7 docs 待安全同步 |

- UX3 WP1-A/B/R1/R2 CLOSED。PR [#10](https://github.com/dmoneyUK/three-kingdoms/pull/10) merged 272233ba；五个 accepted common blobs 与 76ab9e23 一致；Stage run48564387869 5/5、Main PR48570016261 validation PASS、Main push [48574163720](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48574163720) PASS，Production f32f10ce-aaac-4ccc-b19a-09a5aa490c77 15:09 UTC。无新游戏源码需重复提升。WP1 是读取分离，不是 pure GET/cache/ETag/revisions。
- UX3-SYNC-01 merge be8ed3ce，Main 2138d1bb ancestor；仅 Markdown delta，CI_NOT_TRIGGERED_DOCS_ONLY。Manager D22.74 已独立验收同步；不重复同步旧 SHA 或伪造 candidate Stage PASS。UX3 上一 run48599282302 四项验证 PASS，部署旧 ancestry 失败；剩余验收并入 INT-COMMON-01。
- UX3 D22.71 PD01–16 family review / WP2–4 design baseline 已接受，D22.72 [Clock/HTTP/Instance delta](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7596270112) 完成；GPP 仍须决定 RTT/freshness、verified denial/instance retirement、exact contracts。D22.75 及三份 Guide/Workflow/Bootstrap 已推送并独立读回。无新 UX Agent material task；WP2–4 NOT RELEASED，WP5 等实际 all-mode server replacement，WP6 等前置，persistent D1 HOLD。
- AI D99 Main CLOSED。D100 39e990b8 receipt ordinal/final-grace race CHANGES_REQUESTED；D101-A 606d30f 已推送，待完成 Manager safety/acceptance；D101-B 确定 500 后 resolving/409 缺陷，Issue #8 的 private durable chosen-intent checkpoint / atomic effect proof 已在原 D101 权限内明确并由 Manager 设计，尚无新修复交付证据。B5 HOLD，保留 AUTO-9。AI Handover 仍是 D101-A 待 push、D101-B 待 GPP 的旧记录，Manager 自行协调 Agent 刷新，不能由 GPP 覆盖。
- AI run [48614582391](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48614582391) 5/5 PASS，真实 Stage source/template 12ae6538、Worker467fd941-8c73-4f4c-8f93-976fd7862b3e 100% traffic、ledger16/16 NOOP、Health PASS；hosted NOT_RUN_BY_POLICY。CI pass 不等于 D100/D101 业务独立验收。已同步 WP1，不重新派发旧 Main 同步；仅下一安全边界同步 R7 更新。
- AI D102.5–7 已提供 390 SQL candidates/66 helper indexes、C01–08、W01–21 operation family 和 exact winning groups。最后 [16:58 增量](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7593727233) 补 W01–03/W12/W17/recursive defeat/migration/capability；F01–07 静态风险不是全部已复现缺陷。最后 Main sync 后 re-anchor 和完整调用/绕过覆盖待确认。NOT WRITER_COMPLETE / D102 material NOT RELEASED。AI Manager 已确认 R7，尚未见新 AI governance/source commit。
- Integration STG-CI-01 两分支 moving ref、移除 prior version baseline、禁止 hosted/cleanup、公共 guard/config/test 一致已实际实施；AI 成功，UX3 尚待 exact deploy。现有任务并入已 RELEASED 的 [INT-COMMON-01](../INTEGRATION_HANDOVER.md)，不要重复旧任务。Main deploy.yml 原 blob 1ebf769c9c46e757d9120c681a89298ef9112ec8 仍未改；实际公共基线 Main PR 尚未交付。

## 3. GPP-05 / R7 常设治理（Owner 19:23 决定）

Main 是公共代码、CI/CD、guards/tests、环境配置、AGENTS role routing、独立命名领域文档的唯一发布基线。AI、UX3 独立开发，完成且全部 diff 适用验收后默认直接开发分支 PR；正常解决 Git conflict。仅未验收 successor、未批准依赖或真实安全差异才使用短期 scoped PR。禁止 direct-push feature、self-accept、直接 merge 另一开发分支、reset/force-push 或覆盖他人工作。领域 Design/Guide/Workflow/Roadmap/Handover 原 owner 单写，Main 副本非任务授权，docs-only 可按自身 owner 正常发布。
Integration 按 INT-COMMON-01 统一 Main 托管 Staging reusable/caller/guards/tests/config，允许有限 Staging wiring 去重；保持原 Main PR validation 与 Main push Production 的行为、权限、资源和 migration safety。不要引入重复 CI/部署，不制造无意义 material commit，不绕过 ancestry。
现有有限自主批次、修复额度、Owner 实机 gate 不变；Manager 不等每个 GPP approval。所有后续任务开始前安全同步实际 latest Main；无需中断正在执行的单元。共同 AGENTS 已在 Main，两个分支下一边界继承，不保留 overlay。

## 4. 已批准架构方向（ADR-007，不重新设计）

D1 canonical truth；Action Revision 保留，room UUID-scoped Scheduling Revision S、Projection Revision P 同一 atomic transaction 按实际依赖更新，失败/无效果不增；unknown conservative S/P；不直接用 P/S 作 ETag。单一 server-owned typed writer，原子必要 effects/card conservation/CAS/auth/trigger/cascade/proof/revisions；DO durable prearm + exact D1 permit + definitive seal/receipt + durable coverage；P-only exemption 未批准。All-mode（Pure Human/Mixed/Test/All-Bot）server-owned 已提交合法 continuation，真实 human choice 等待，不伪造 Bot Work 或增加自动选择/时间规则。
UX WP2 版本读取、current grant/UUID/protocol/P fence，legacy uncached；WP3 64 combined slots / 4MiB serialized / max8 reservations，viewer-only 初始安全，expiry 候选；WP4 negotiated header/weak ETag/visible overlay/independent clock 与 instance retirement，auth before 304，no hidden state or token leakage；WP5 逐模式/continuation 替代验收后移除 legacy GET/client recovery。Matrix v0.5 §9 是唯一批准设计方向，仍非 executable final contract。Persistent D1 HOLD。

## 5. 下一阶段执行安排（不得重复分派）

### A. Integration Agent — INT-COMMON-01（已释放，并行）
按当前独立 Handover 完成 Main scoped common-baseline PR、实际 event matrix、同一 @main template/guard provenance、wrangler environment、CI tests、重复触发去除；保留 Production 语义及 Main required checks。GPP 独立验收 PR；两 Manager 在安全边界同步，实际验证两个 Staging paths。旧 UX3 Stage gap 一次性并入；无合法触发时 NOT_RUN 等下一真实授权 material，不伪造。完成标准为三分支公共基线一致、实际证据完整或明确真实阻塞，独立 Handover。不能开发 writer 或领域代码。

### B. AI Manager/Agent — 现有 D100/D101（已授权，并行）
按原额度在安全边界同步 Main/R7；D100 修正 receipt ordinal/final-grace race 后独立验收，D101-A 复核 lease/work reconciliation 与 local runtime safety，D101-B 按 Issue #8 实施 private durable choice intent + atomic effect/proof/resume，不能猜旧孤立 resolving 选择。各已验收范围按 R7 PR 发布，不等整个 D102。Agent 更新自己的 Handover，Manager 核对 actual source/test/CI；B5 不启动，D102 material 不释放。Manager 仅补最后实际 post-sync re-anchor/具体未覆盖路径，复用 D102.7/16:58 appendix，不重复通用 inventory 或自行创建第二个协议。

### C. UX3 Manager/Agent — 当前设计准备完成
在安全边界继承 R7/AGENTS，保留独立 D22.75/最新 Handover/暂时安全 CI overlay；可单独发布自有 docs，不改他人文件。无需重复 WP1、PD、Clock/HTTP/Instance 审核或旧 SYNC-01；不派新 Coding Agent material。Integration 公共基线任务与 GPP 合同完成后，按已批准 writer/read dependency 准备有界 WP2–4 交付任务。任何未发布的 revision/cache/ETag 不提前激活；WP5 逐模式等实际 server replacement。

### D. GPP — 首要共享架构设计关键路径（当前下一项，不委派 Integration 或 UX3）
1. 合并 Issue #9 的最后 AI 增量、UX clock/header/instance audit 与当前 post-WP1 source；核对 exact mandatory effect groups、direct/indirect bypass、W01–21、PD01–16、trigger/cascade 与 F01–07 disposition，明确已证实/未证实和剩余缺口。不是再发一轮 grep，先自行综合，必要时只问精确未闭合项。
2. 形成 Matrix v0.6+ 共享 Atomic Canonical Write Protocol：typed mutation intent/result、authorization/CAS、per-operation ordered mandatory counts、conditional insert/no-effect、rollback assertions、immutable proof、loss-of-ACK reconciliation；精确 control/permit/transaction scratch DDL、integer constraints、S/P masks。保留现有 rules 和 audit/privacy；D1 实际 CHECK/changes()/batch rollback 需授权实现阶段真实本地验证，不能把设计当实测。
3. 确定 DO/D1 allocation high-water、durable alarm prearm、registration/commit/seal floor、gap/tombstone、receipt retention/ack 和双重 bound（不能 floor 前移但未 ack 无界）、restart/corrupt state、terminal closure、bounded retry/failed recovery；给出具体状态机、SQL、linearization points、failure matrix 和 exact proof。缺失 durable allocation 不自动重用序号；不以 expiry 代替 seal，不以 CAS return true 代替 commit proof。
4. 明确 W01 bootstrap、有/无 autonomous obligation、legacy/protected discriminator、formal production/dev journal 顺序、capability/fleet fence、旧 writer 排除、兼容 rollout/rollback，未证实旧 writers 退出不启用 protected room，不允许 unsafe downgrade 或 schema-only fence；实际 migration 需正式 release。
5. 全模式 Pure Human scheduler 的 continuation/wait/terminal typed table、server time/deadline semantics、与 Bot Work 分离、compatibility handoff；同时定 UX Clock RTT/freshness、expiry uncertainty、verified authorization loss、instance retire/HTTP exact headers/304 fallback。UX 不自写 P；no client rule changes。
6. 按依赖发布有界实施批次计划：AI 最先 writer/schema/permit 基础证明及覆盖，再 accepted Main 共享契约；UX WP2–4 可在实际满足其依赖后并行，未覆盖 writer 不激活 optimized cache；AI all-mode scheduler 按可独立安全切片；WP5 只在实际替代 accepted Main 后退出旧 recovery。最终本地 seeded D1/DO/Queue/browser regression、privacy/card conservation、rollback/lost ACK/concurrency、four-mode no-client progress；不要求原事故复现、完整对局或 performance。所有 material release 必须明确由 GPP/现行授权规则签定；本文不是 release。普通实现验收依现有 Manager 权限，不设重复 gate。

**阶段完成定义：** INT-COMMON-01 公共基线验收；D100/D101 accepted-scope 发布；GPP 提供可执行单一协议和精确实施批次（不是只给原则）；UX3 有正式可实现依赖合同。随后才按批准批次实施 ADR-007，不能宣称现已解决所有卡局/性能或 pure GET。

## 6. 安全和限制

Production 与 Shared Staging 独立资源/凭证/D1/DO/Queue/DLQ；现有正式 drizzle/production，首次 reset 授权已使用；不批准新资源、reset、未授权 Migration、线上真实游戏测试/房间清理、自动性能/容量/full-match、D1 persistent read model、live OpenAI。1102 已知 CPU 超限日志不证明 Bot 无限循环；独立 HOLD。普通本地测试保留；只读 health/version 不是游戏功能验收。
本轮 GPP 仅管理 Markdown 更新，未改实际 Workflow、游戏源码、领域 Handover 或 Cloudflare。历史 CI/部署证据按实际 SHA，不把 docs-only HEAD 当部署。每次恢复先刷新 remote，按 §5 直接推进当前未完成工作，不重复询问 Owner 已明确决定，不宣称后台完成。


## Latest resume delta — v0.7 / INT-COMMON-01 Main accepted

GPP v0.7 [SQL appendix](GPP_CANONICAL_WRITE_SQL.md) and [Matrix §11](GPP_WRITER_PROJECTION_MATRIX.md) now published bdbdfb09/f2521225. Read these before next GPP step; older v0.5/0.6 candidates superseded where conflicting. GPP next owns literal expanded I/U/D trigger SQL including cross-room unique collisions, exact operation registry/recursive passed-write closure and release-ready local D1/DO acceptance; no new Agent work until a bounded implementation release. Simplified SQLite reference proof only, not actual D1. D100/D101 continue, no D102/B5/WP2–6 material release.
INT-COMMON-01 PR11 merged 5bf6c1b3; Main push run48635017768 all four jobs success, migration NOOP, version ec4c7501-5c43-4abc-9130-0124f078f8ef. Main phase PASS, branch sync/final Stage proof outstanding. AI 12ae6538 and UX3 753d16ec still pre-common merge at check. Integration Agent coordinates both Managers normal sync at safe boundaries, shared CI-only conflicts resolve to accepted Main, domain changes preserved, verify exact actual Actions and common baseline parity; no fake triggers or old rerun. Owner asks for copyable branch instructions only when an actual branch action/check is needed; GPP continues own design directly, no repeated approval.


## Latest resume delta — v0.8 / exact registry part 1

Owner 20:35: Integration Agent already working; GPP continue independent design, no duplicate instructions to Managers. Read [Matrix §12](GPP_WRITER_PROJECTION_MATRIX.md), [literal guard SQL](GPP_CANONICAL_GUARD_SQL.md) (12a6241a) and [operation registry part 1](GPP_CANONICAL_OPERATION_REGISTRY.md) (4f1369b9). Real simplified local SQLite model (not D1/DO) passed both recursive trigger settings; v0.7 assertion lacked separate recorded execution evidence. AI observed post-sync 598f1a4c, route 4ba66442, new domain changes not independently accepted. Next GPP: exact W03 hero selection/deal, W08 claim/settlement, nested W05/06/10/11/12/13 and remaining operational/trigger reachability. Preserve current AI D100/D101, no D102/B5/WP2–6 implementation release. Await Integration actual result only for sync/final infrastructure review; no need to stop design.
