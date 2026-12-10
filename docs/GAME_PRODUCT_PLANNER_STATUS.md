# WTK Game Product Planner — 当前状态及新对话交接

**当前入口：2026-12-10 20:48 UTC，GPP 角色校正。** [新会话工作交接](GPP_SESSION_HANDOVER.md) 优先；以下各时点记录为历史，不是当前任务授权。  
**常设规范：** [GAME_PRODUCT_PLANNER_GUIDE.md](GAME_PRODUCT_PLANNER_GUIDE.md) GPP-05 · [INTEGRATION_PLAN.md](../INTEGRATION_PLAN.md) R7。  
本状态不是任务授权。旧 [GPP 状态](https://github.com/dmoneyUK/three-kingdoms/blob/43ae8f6ca088048259224d93a37c54373e6f6073/docs/GAME_PRODUCT_PLANNER_STATUS.md) 及 [2026-11-26 记录](https://github.com/dmoneyUK/three-kingdoms/blob/317f21a097d55c572f82f6350fecb6befd57754c/docs/GAME_PRODUCT_PLANNER_STATUS.md) 保留历史证据。

## 2026-12-10 20:48 — Current role correction and actual AI CI blocker

- Owner clarified GPP is cross-domain planner/architect/reviewer, not AI/UX Manager or Coding Agent. [Replacement session handover](GPP_SESSION_HANDOVER.md) commit ac8e26a5 controls resume order. Stop GPP per-Hero/per-operation domain design, SQL implementation and duplicate inventory; Managers own domain technical design, finite batches and independent engineering acceptance. GPP owns shared invariants/interfaces/coordination and specific cross-domain review, no routine duplicate approval.
- v0.6–0.8 concrete SQL/guard/operation registry drafts remain review inputs, not final executable contracts or GPP work queue. Earlier SQLite PASS claims lack independently verifiable execution records and are **withdrawn / UNVERIFIED**; no actual WTK local D1/DO/DDL proof. No D102/B5/WP2–6 release or allowance change.
- AI observed 598f1a4c includes common Main merge 5bf6c1b3; exact [run48639219842](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48639219842) API/Runtime failed (623 pass/3 fail/4 skip), publish skipped; config/lint-fast/browser pass. Three failures: D101-B delayed-card interrupted commit still resolving; Lü Bu Wushuang Eight Trigrams expected1 actual2; engine-backed Judgement replacement causal identity not cleared. Exact logs job149483865001. AI Manager/Agent own existing D100/D101 correction and independent acceptance, no new task/allowance. Check actual progress before sending any instruction.
- UX3 observed 753d16ec, not yet common Main ancestor; Integration already executing INT-COMMON-01 per Owner, no duplicate dispatch. Main common phase PASS; dev parity/Stage outstanding. No gameplay/workflow/cloud changes in this GPP correction.

## 2026-12-10 — ADR-007 v0.8 literal guard contract (historical draft; evidence correction above)

- [Matrix §12](GPP_WRITER_PROJECTION_MATRIX.md) / [literal guard SQL](GPP_CANONICAL_GUARD_SQL.md) published 12a6241a / 788dff9f: 12 I/U/D guards, 4 scope views, one-scope index, exact unique-key and OLD/NEW collision protection, explicit protected child deletes, W07 conditional INSERT without IGNORE, heartbeat and nested trigger semantics. Earlier reference-model PASS claims withdrawn: UNVERIFIED, no verifiable execution record; neither version is WTK Worker D1/DO/migration validation.
- AI observed post-sync 598f1a4c, route 4ba66442, +883/-74 from 12ae6538; new D101-related checkpoint recovery visible, not independent acceptance. UX3 observed 753d16ec. Integration Agent is already working; no duplicate Manager dispatch or CI edits. Historical proposed next step superseded by role correction: domain Manager owns exact registry and implementation proof. D100/D101 existing authorization unchanged, D102/B5/WP2–6 NOT RELEASED. No gameplay/Cloudflare/migration changes.

## 2026-12-10 — ADR-007 v0.7 and INT-COMMON-01 Main merge

- [Matrix v0.7 §11](GPP_WRITER_PROJECTION_MATRIX.md) / [SQL appendix](GPP_CANONICAL_WRITE_SQL.md): commits bdbdfb09, f2521225. Exact register/commit/no-effect/seal/ack SQL predicates, scope/REPLACE collision rules, bootstrap and scheduler init latch, covered vs confirmed ACK watermark, failure/acceptance matrix. Source-confirmed sole create is no-obligation lobby; no new cross-HTTP idempotency or autonomous bootstrap. Earlier simplified-model PASS claim withdrawn: UNVERIFIED; no WTK Worker D1/DO proof. No material release; literal trigger expansion, exact per-op registry/post-sync re-anchor and actual local Worker proof remain. No new game/schema/workflow/Cloudflare action by GPP.
- INT-COMMON-01 PR #11 merged 5bf6c1b3d46e715f1c5f529100914eaa61ee57b8 at 20:01:20 UTC. Actual [Main push 48635017768](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48635017768): Lint/Fast, API, Browser, Production deploy all success; deploy job149475660490 log 20:12:05 No migrations to apply; 20:12:25 version ec4c7501-5c43-4abc-9130-0124f078f8ef; health step included in successful job, no independent direct Cloudflare read performed. Main baseline phase PASS; full task not closed. AI 12ae6538 and UX3 753d16ec still pre-common merge. Integration coordinates Manager-controlled normal Main sync at safe unit boundaries; resolve common CI paths to Main, preserve domain changes, verify exact branch Actions and common path parity, no fake trigger or old run; no repeated STG-CI-01. GPP work continues in parallel, D100/D101 existing scope; D102/B5/WP2–6 not released.

## 2026-12-10 — Post-closeout ADR-007 v0.6 design increment

- [Matrix v0.6 §10](GPP_WRITER_PROJECTION_MATRIX.md) published in 572adf6d: source-pinned operation groups, F01–07 disposition, typed principal/fence/result, control/permit/scratch DDL proposal, registration/commit/seal/coverage/ack, dual 32-slot bound, bootstrap/fleet fence/rollback, all-mode continuation classification, UX v1 clock/instance/denial and dependency-ordered future batches. Source Main 84b15ab7, AI 12ae6538 route e60a6bb3 (WP1 included), UX3 753d16ec. Actual development journal idx17 (18 entries), production idx15 (16); append separately, no historical rename.
- NOT WRITER_COMPLETE / NOT MATERIAL_RELEASE: complete exact per-operation/recursive/bypass coverage, literal register/seal/ack/bootstrap/trigger SQL, real local D1/DO transaction/Alarm proof, tombstone/creation replay and fleet activation gate still needed. No repeat general AI or UX inventory, no new domain task/allowance or schema/migration execution. D100/D101 proceed; D102/B5/WP2–6 not released; persistent D1/performance/hosted game/cleanup HOLD.
- INT-COMMON-01 [PR #11](https://github.com/dmoneyUK/three-kingdoms/pull/11) actual candidate ab288f88, [PR CI 48628961853](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48628961853) Lint/Fast, API, Browser success, Production skipped; PR still open at check. Existing Integration Agent execution and independent acceptance retained, no self-merge, no repeat old task. Need recheck current base/head, then normal authorized merge, exact Main push/CD and safe dev sync + actual Staging evidence. No workflow/source/cloud change in this GPP design increment.
 
## 2026-12-10 19:36 — Stage closeout and next work

[Updated GPP session handover](GPP_SESSION_HANDOVER.md) is the current recovery and execution-order index. Prior 09:33 handover is historical.

- Actual pre-closeout refs Main 6ab6c062, AI 12ae6538, UX3 753d16ec. AI and UX3 Managers acknowledge R7; UX3 D22.75 / Guide / Workflow / Bootstrap read back from remote. AI acknowledgement is Manager-reported, no new governance commit yet. Next safe boundary sync latest Main, not repeat old sync or interrupt active work.
- WP1 Production CLOSED; UX3-SYNC-01 ancestry CLOSED, docs-only no new deployment, outstanding Stage evidence absorbed into INT-COMMON-01. UX3 PD and targeted clock/header/instance audit complete; WP2–6 not released, persistent D1 HOLD.
- AI D100 CHANGES_REQUESTED, D101-A published pending acceptance, D101-B existing scope authorized but no new implementation proof; B5 HOLD. AI exact run48614582391 all five jobs PASS including Stage467fd941. CI green not domain acceptance. AI Handover stale; domain Agent/Manager owns refresh. D102.7 + 16:58 audit delta substantial, not WRITER_COMPLETE, no material release.
- Work in parallel: Integration executes existing INT-COMMON-01; AI continues existing D100/D101 plus final source re-anchor; UX3 no repeated design/inventory or new implementation; GPP prioritizes one exact shared atomic protocol, control/permit/receipt/DDL, closure/rollout, pure human scheduler and clock/instance contract, then bounded dependency-ordered implementation release. See handover §5 for exact deliverables. No new Agent quota, no duplicate dispatch, no hosted gameplay/cleanup, no migration/reset/performance, no change to Production behavior. 
- This closeout only updates GPP Markdown; no code/Workflow or domain Handover modification, no new material release.

## 2026-12-10 19:23 — Owner common baseline decision (GPP-05/R7)

- Owner approved one common repository baseline, independent work in all three branches, normal direct branch PR for fully accepted changes; ordinary conflicts resolved normally. Scoped temporary PR only for actual unaccepted successors/dependencies/safety. GPP-05 and R7 §0 supersede historical branch-overlay exclusions; existing domain acceptance, device gates and independent ownership remain.
- Integration task INT-COMMON-01 RELEASED in root INTEGRATION_HANDOVER.md, consolidates shared staging workflow/guards/tests/config into Main and both dev branches, preserving existing Production execution and no hosted gameplay/cleanup. Prior STG-CI-01 remaining UX3 exact deployment evidence carried forward once, not a duplicate task. Common AGENTS routing updated on Main. Domain Managers publish their own separately named documents through docs-only delivery and safely inherit common baseline; GPP/Integration do not edit domain Handover.
- Before R7 docs updates: AI 12ae6538 Main ancestor, run48614582391 five jobs PASS, Staging467fd941; UX3 a22bf7ef Main ancestor, sync be8ed3ce only Markdown and no new CI, WP1 closed; Main 2138d1bb. No new game source to promote from UX3. No workflow/code/Cloudflare change made by these GPP docs commits. D100/D101 continue, D102/WP2–6 NOT RELEASED, ADR-007 GPP design remains critical path. Refresh actual refs before execution.

## 2026-12-10 — 最新跨域架构决定（优先于下方 12-06 历史快照）

- [GPP-ADR-007](GPP_READ_WRITE_ARCHITECTURE.md)：已核查 UX3 D22.65 (91304004695a8b76512eff19522511f2227ab189)、AI D102.2 (899bf11486bd17ba91e61bd0603dbb097dd8e3e0)、Main 8ac424c5138b22b8a4d05e1c24d445c988044bcb 及相关 GET/POST、projection/revision、Gateway、continuation 实际源码。两设计互补，职责/方向批准，不代表实现验收。
- UX3-READ-01 接收 GET-02/NET-01，WP1-A/B GPP 许可已给，Manager 可在现有额度下正式释放有界 read separation；不改 schema、wire、cache、canonical mutation、POST trusted path 或既有 server/client recovery。UX3 Manager Design 已记录 PR7 Owner/技术接受与 Production 发布；旧 UX3 Agent Handover 不等于最新 Manager 状态。
- AI 保留 D102 scheduler/timer/continuation/commit recovery；D102/1/2 仍 PLAN_FOR_REVIEW，未释放全部或启动 Agent。D101-A/D100 原状态保持，D101-B issue #8 canonical checkpoint 仍独立协调。不要求历史事故复现或 baseline red run。AI 为后续经批准共享 atomic writer/revisions/schema/migration 唯一实施 owner；GPP 统一契约、UX 提供 projection dependencies/共同测试。WP1 优先合入 Main 后 AI 同步再处理重叠 route symbols；独立已授权安全修复不被阻塞。
- Projection/Scheduling Revision 同一 canonical transaction，Action Revision 保留；Viewer ETag/time overlay/private scope 方向批准；纯 Human 的已提交 autonomous continuation 必须由服务器负责，非自动替玩家做决定。D102 当前 mixed-only 设计不足，具体纯真人准入、atomic batch/permit/seal、schema/migration/wire、旧 writer cutover 仍待精确契约。UX WP5 按模式及具体 continuation 的实际替代证据切换。
- D1 persistent Read Model 不实施，等待 L1 bounded 工程证据和成本评估；CPU 1102 根因独立、性能/容量/完整对局 HOLD；统一 Staging CI 仅只读 health/version，无 hosted games/cleanup，Main CI 不变。此次仅 GPP Markdown 决策，不改领域 Handover、不派发未授权批次、不触发部署。下次刷新实际 HEAD、Manager release、CI 与共享设计证据。

### 09:00 UTC 复核 — 双方 Manager 已对齐 ADR-007

- UX3 最新 [faeea348](https://github.com/dmoneyUK/three-kingdoms/blob/faeea348fe9fedccd70ae22d9de625aea55d928e/docs/UX3_DESIGN.md) D22.66：WP1-A → WP1-B 已正式 RELEASED；遵守 ADR-007 §3，已提供 Projection Dependency Inventory §5 v0.1。无需再释放同一批次或等待 AI；按实际 CI gate 自动推进 A/B，Manager 独立验收后优先 accepted-scope Main PR。当前远程最新提交仅修改 Design，Agent Handover 仍为旧 T4/T5 证据，尚无 WP1 源码交付或验收证据。
- AI 最新 [52c75fbb](https://github.com/dmoneyUK/three-kingdoms/blob/52c75fbb3e14485935505e44c9998347f8476ac6/docs/AI_PLAYER_DESIGN.md) D102.3：已同步 GET-02 移交、全模式服务器 continuation（Pure Human、Mixed、普通 Test Game、All-Bot）、无虚假 Bot Work、统一 atomic writer/dual revisions 与 WP1 合并顺序；已提供 CWI01–18 对 PD01–16 的 grouped crosswalk draft，并补充 M01–M06 local regression 设计。D102 全部 material WP 仍 PLAN_FOR_REVIEW / NOT RELEASED；D101/D100 原有状态不变。最新提交仅 Design/Roadmap；不将设计当作实现或 CI PASS。
- GPP 下一共享工作是将上述两份 inventory 合为唯一 authoritative per-callsite matrix，并确认 pure-human admission/bootstrap、permit/seal 与 D1 batch rollback、schema/migration/rollout 精确合同；不得把 grouped draft 当作全部 writer 已覆盖。WP1 不等待此工作。既有 ADR-007 决定不变，D1 persistent Read Model HOLD。
- UX D22.66 还报告两分支 reusable CI pin 不同而 YAML blob 相同，verifier digest 有差异；这是待独立核验的 CI 治理观察，不是本次架构决定的新增阻塞或 workflow 修改授权。遵循最新 Shared Staging 规则，不查询/关闭旧房间，不执行 hosted game；Main CI 不变。

### 09:07 后 — GPP 统一依赖矩阵 v0.3

[唯一共享矩阵](GPP_WRITER_PROJECTION_MATRIX.md) 已创建（160135b0）。AI D102.4 最新 8018c2ac、UX D22.66 faeea348 与 Issue #9 合并；PD01–16、W01–21、A01–09、首轮实际 SQL 调用点及 R01–10 验收设计。GPP baseline / DRAFT_FOR_JOINT_SIGNOFF，未达到 writer-complete。AI Manager 补齐 per-operation atomic group/CAS/required effects/permit/schema proposal，UX Manager 核对 WP1 后实际 read dependencies，GPP 在唯一矩阵协调签定；不派发 Agent 研究、不释放 D102 或迁移、不阻塞已授权 WP1。Main CI、性能 HOLD、D1 persistent HOLD 及无 hosted gameplay 保持不变。

### Post-WP1 Main reconciliation — 2026-12-10

- [PR #10](https://github.com/dmoneyUK/three-kingdoms/pull/10) merged as [272233ba](https://github.com/dmoneyUK/three-kingdoms/commit/272233ba5cb327a09779e26fd31f77966be5aef3). Independent Git blob comparison proves all five accepted common paths byte-identical to UX3 76ab9e23; Main deploy.yml remains 1ebf769c. Exact Stage 48564387869 five jobs success; exact Main PR 48570016261 Lint/Fast/API/Browser success, both deploy jobs skipped. Main push 48574163720 last observed Lint/Fast success, API/Browser running; Production deployment/version NOT VERIFIED. No additional device gate for this internal-equivalence scope. WP1 complete for accepted source/Main integration; no repeat R1/R2 or WP1.
- Actual Main reader now request-local identity evidence, one three-statement canonical snapshot with credential-scoped independent submission rows, effective-viewer projection, separately queried Bot overlay and single projection clock. Legacy four recovery calls remain; no pure GET/ETag/cache/revisions/schema. [Matrix v0.4 §8](GPP_WRITER_PROJECTION_MATRIX.md) adds source-pinned WP1 PD anchors and concrete candidate control/permit/transaction assertion/seal/rollout. NOT WRITER_COMPLETE, NOT final SQL/schema, NOT D102 release. GPP coordination published [Issue #9 comment](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7590310486).
- AI 00fc795a (route 9338843b unchanged pre-WP1), Main compare ahead65/behind10: next safe unit sync latest Main, preserve branch-specific CI/AGENTS and D100/D101 ongoing local work/counters, no old read-layer overwrite. D100 independent PENDING_REVIEW, D101-A in progress (local proof, not accepted delivery), D101-B ownership/projection decision published [Issue #8 comment](https://github.com/dmoneyUK/three-kingdoms/issues/8#issuecomment-7590311366): private durable chosen-intent checkpoint, atomic card/proof transition, no repeat player decision or raw checkpoint projection. AI Manager specifies bounded implementation within existing authority; no new budget/D102 schema release. B5 not started. UX3 7b9faa34 update own promotion ledger; WP2–6 remain not released, Manager validates actual read dependencies and exact consumer contract. No additional intermediate gates for existing authorized work.
- Shared CI independently checked: both actual callers currently identical blob 618db977, both fixed @8aa081f03c5487cd67a1660f327c4f5711a5655f; resolved reusable e759f102 still has capture-baseline/assert-baseline and prior version dependency, hosted NOT_RUN_BY_POLICY. Thus shared caller parity improved but UX D22.67 moving-ref/no-prior-version policy not implemented. Integration Agent only; reconcile existing authorized correction and actual current state, no duplicate STG-CI-01 assignment, no gameplay-Agent CI edit or Main CI change. No live Cloudflare query/migration/game/cleanup or performance work performed. D1 persistent HOLD.

### 16:39 onward — Joint Manager review disposition

- WP1 actual Main run [48574163720](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48574163720) completed success; Production f32f10ce-aaac-4ccc-b19a-09a5aa490c77 15:09:17 UTC, health PASS/no pending migration. Prior in-progress statement superseded. WP1/R1/R2 CLOSED, no repeat.
- UX3 [D22.71 628e5281](https://github.com/dmoneyUK/three-kingdoms/blob/628e5281ec9f9e6d0a872bca8fee3465b25a53b9/docs/UX3_DESIGN.md) and [PD review](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7592611060) accepted for read-side families and detailed WP2–4 design baseline, NOT material release. AI [D102.5 fb13f3fe](https://github.com/dmoneyUK/three-kingdoms/blob/fb13f3fe1933a71ef1c7422b1f1882afd737fb26/docs/AI_PLAYER_DESIGN.md) W01–21 source appendix and C01–08 submitted, NOT WRITER_COMPLETE; 390 direct SQL candidates/66 helper index groups are not transaction coverage. D100/D101 and existing authority unchanged.
- Sole [Matrix v0.5 §9](GPP_WRITER_PROJECTION_MATRIX.md) commit 126cb2d9: accepted PD amendments, explicit-viewer read fence, bounded L1, HTTP header/weak representation and security design decisions, C01–08 dispositions. Exact DDL/permit allocation/retention/closure/bootstrap/fleet/cutover and actual D1 proofs remain GPP critical path. UX Manager only targeted clock-consumer/header/instance audit delta; no repeated Inventory or design; AI Manager exact nested operation groups after next safe Main sync, no repeated grep. D102 and WP2–6 not released. GPP final contract and release sequencing responsibility. Integration Agent CI only; no new CI task. No source/schema/hosted/CI changes, no new allowance.

以下保留 2026-12-06 状态历史，不能作为最新任务执行或部署证据。

## 1. Owner 当前决定

- 07:41 最新：AI D92 与 GPP/UX3 一致的永久循环：每个新任务前同步最新 main → 已授权自主有限批次实施 → exact CI/CD/Staging → Agent Handover → 下一已授权任务（不等逐项审批）；Manager 独立审核已交付单元并以 accepted scope PR 合入 main，原 CI 自动部署 Production。不等全部 Roadmap，不合并未验收 HEAD。普通 Manager 工程验收足够，GPP 只协调跨域/实际 release 问题；Owner 实机/产品 gate 独立。仅必要短期 PR-only ref，不增加长期 integration/release branch。覆盖旧直接 push Main 的首次集成规则。
- Main 是公共代码、测试、依赖、配置、formal drizzle/production 基准。Production 与 Shared Staging 同完整 runtime，资源、数据、凭证、DO tag 隔离；统一 local profiles，保留真实 DO/Queue。Shared Staging 同一锁与人工实机窗口。Main workflow 原样。
- 性能/容量/优化、完整对局专项 HOLD（另获 Owner 授权），live OpenAI off，公共测试不按分支 skip。Owner 管理实际额度；AI AUTO-9 与 UX3 直接额度保留，不强行统一次数。
- INT-MERGE-03 一次性授权 Production 游戏 D1 reset 已使用，不允许未来自动或常规重置。无旧历史兼容专项；正常 schema 新增随 accepted PR。禁止改生产 CI、开发分支直发 Production、无授权费用/破坏性操作。
- 规范文档更新不是启动 Agent，不改变当前已授权任务。两 Manager 维护自身治理，GPP 不改其活跃 Design/Handover。UX3 在下一安全边界同步常设 accepted-scope PR 规范。

## 2. 实际远程基线（本轮文档更新前；新会话刷新）

| 分支 | HEAD | 实际材料与状态 |
| --- | --- | --- |
| main | 43ae8f6ca088048259224d93a37c54373e6f6073 | INT-MERGE-03 结果；material 80d2aed579f57b498736d2d42d435dcc57dcb834 |
| feature/smart-bot-player | d0139f3336568092a0e1973392805de903fd0cfa | D92 / Roadmap R4 docs，material ff5f1645 已进入 Main；当前 AI HEAD 尚未同步此 Main |
| ux3 | d4053eede9769e3cd4ae6d75569233838a31cc4b | D22.51/AUTO-07 / canonical Shared Staging sync batch 已设计；尚无新 material sync/CD 证据 |
| ux-v2 / integration/foundation | 历史分支（本轮不刷新） | 不开发/部署；不合并 PR #3 |

实际 Compare：Main 43ae8f6 含 AI 8594b441 且领先5 commits；最新 AI d0139f3 是其后 docs-only 1 commit，双方 diverged（AI ahead1/behind5）。UX3 d4053eed 为其旧 tip eb2b327d 后 docs-only 1 commit，相对 Main ahead1/behind469；已部署 Main 含此前 UX3 tip，不等于当前 UX3 已同步。后续 docs-only Main 变更不意味着新 material 发布。

## 3. Main — INT-MERGE-03 已发布，首次集成结束

[Agent 交付](https://github.com/dmoneyUK/three-kingdoms/blob/43ae8f6ca088048259224d93a37c54373e6f6073/INTEGRATION_HANDOVER.md) 报告 material 80d2aed 双亲 64156b1 + 8594b441。GPP 本轮独立读取 [CI 47592367985](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47592367985) 实际 jobs/logs：Fast1269/1269；API 581 total, 579 pass,2 skip,0 fail（真实 runtime93/93）；Browser **17/17**（Agent 报告 1/1 是 job 名称/数量误读，实际日志明确 Running 17 tests / 17 passed）；deploy145903450081 success，01:25:54 No migrations to apply，01:26:15 version 6c570e00-909a-42d0-aecc-70b6a94c89df 对应 80d2aed；未运行两真实性能 benchmark。CI/部署事实 PASS，未新增验证项目。

Agent 报告已授权原位 Production D1 reset（旧应用对象与 ledger 清理、系统表保留、同 UUID、16 canonical migrations），实际普通 human+3 Bot smoke 全部选将进入 Playing，3 Bot actions、4 human actions、14 revisions、handoff/privacy PASS，idle close finished、active work/lease0。GPP 独立核实 CI/版本/migration no-pending，未独立重演实际游戏或读 D1 reset/cleanup 云端证据；原 Hero stall 在新基线成功 smoke 中未复现，根因未证明。无需重做首次集成或再派发旧故障任务。Main Agent 当前无新的执行任务；历史 Handover 保留 Agent 原始结果。

## 4. AI — D92 永久规范及现有批次

[AI D92 commit d0139f3](https://github.com/dmoneyUK/three-kingdoms/commit/d0139f3336568092a0e1973392805de903fd0cfa)，[AI Manager Guide](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_PLANNER_REVIEWER_GUIDE.md)，[Agent Workflow](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_AGENT_WORKFLOW.md)，[Design](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_DESIGN.md)，[Roadmap](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/docs/AI_PLAYER_ROADMAP.md)，[Handover](https://github.com/dmoneyUK/three-kingdoms/blob/feature/smart-bot-player/AI_PLAYER_HANDOVER.md)。已恢复 AI 专用 AGENTS 路由。D91 有序批次仍由 Manager 管理，D92 更新治理、不发布新 material 或自验收。下一新 unit 先同步 main；已在 Main 的 AI 交付不重复 PR。D90 Lu Xun safe pool 16/30 是历史证据，不是全武将认证。性能 HOLD。

历史 AI Staging CI 47587084647（ff5f1645）：Fast1269/1269、API成功/runtime93/93、Browser17/17、deploy success、Production skipped；canonical ledger16、version21819c1d-8840-46fb-b871-aa5c0746bdd4；实际普通 human+3 Bot smoke 完成所有选将、4 Bot actions、11 revisions、handoff/privacy true，Agent 报告 finished；该 material 已进入 Production，不重复合并。

## 5. UX3 — 同步与持续批次

[d4053eed](https://github.com/dmoneyUK/three-kingdoms/commit/d4053eede9769e3cd4ae6d75569233838a31cc4b) 更新 [Design D22.51](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_DESIGN.md)、[AUTO-07](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_AGENT_WORKFLOW.md)、[Manager Guide](https://github.com/dmoneyUK/three-kingdoms/blob/ux3/docs/UX3_MANAGER_GUIDE.md)。已定义 Main 同步、canonical Staging、真实完整 Worker、同 shared lock、批次自动执行，尚需对齐 D92/GPP-04 每个新 unit sync + Manager accepted-scope PR；原活跃同步批次保留，不重发或改其步骤。GPP 本次不直接写领域规范，由 UX3 Manager 按新共同协议更新；实际 UX3 代码同步及部署尚未交付。历史 R6 已随 Main 部署，不能重复实现；iPhone Owner 接受单列。历史 deploy 47506601448 失败 10064（旧 UX-only Worker 未导出 BotProgressAlarm），新同步后需真实 CI/CD 证据，不称 UX3 Stage 已 PASS。保留 FE-19、Lord Badge、Draw Journey 及 UX2 已验收 UX 约束；后续由 UX3 Manager current Design/crosswalk 管理。

## 6. 下一次 GPP 工作

读取 GPP-04/R6、本状态、实际三分支 HEAD、最新 Manager/Agent 文件、相关 PR 与 CI。优先 review 真实新交付，不重复已发布 INT-MERGE-03、不另建合并任务。普通已验收 PR 按 Manager 委托权限持续合并；有跨域/发布问题再协调 Main Agent。三分支公共测试一致性以实际同步后相同 material CI 验证，不以治理文档代替事实。中文任务、英文代码/commit message。此次只更新 main 治理文档及状态，不修改实际源码、CI、Cloudflare、两领域分支或现有 Handover。
