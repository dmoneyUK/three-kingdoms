# Integration Agent — INT-COMMON-01 / Common Repository Baseline

**Status: RELEASED — Owner decision 2026-12-10 19:23 UTC.** [R7 §0](INTEGRATION_PLAN.md#0-r7--owner-2026-12-10-1923-utc-common-repository-baseline最新常设规则) is controlling. Executor: Integration Agent; independent reviewer: GPP. Preserve historical results below; this task supersedes the remaining STG-CI-01 closeout, not a repeat of its completed work. No new domain coding authorization.

## Baseline and acceptance evidence (refresh before edits)

- AI material 12ae653884a15118016ec2c2ce05df6d70cb2926 includes Main 2138d1bb; run [48614582391](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48614582391) five jobs PASS, Staging version 467fd941-8c73-4f4c-8f93-976fd7862b3e, 100% traffic, ledger16/16 NOOP, health PASS, hosted NOT_RUN_BY_POLICY. UX3 merge be8ed3ce, docs tip a22bf7ef: Main 2138d1bb ancestor, zero behind at review, sync verified, merge only Markdown -> no new CI. Previous UX3 48599282302 four tests PASS but publish blocked by pre-sync Main ancestry. Do not rerun old SHA or pretend candidate PASS.
- Actual AI and UX3 shared caller, verify-ai-staging-config.mjs, verify-shared-staging-contract.mjs, three ai-staging tests and wrangler.jsonc identical at review. Reusable only exists in AI, latest fixes including mkdir evidence directory are mandatory. Main deploy.yml baseline blob 1ebf769c9c46e757d9120c681a89298ef9112ec8. Only wrangler difference observed Main vs both dev branches: ai-staging observability.logs.invocation_logs false vs true; Production blocks identical. Main's workflow tests still assert old deploy.yml Staging paths; adapt to common contract without losing Production assertions. UX3-only .github/ux3 preflight pair and historical perf script differ; verify actual references, keep required behavior or retire only proven redundant wiring; no performance execution. Main current SHA advanced by R7 Markdown; refresh all refs.

## Ordered work, one bounded task, no interim approval loop

1. Use independent worktree / short-lived PR-only ref from latest Main. Read current actual CI source across all three branches, map triggers and job guards, shared lock, env/credentials, migration and tests. Preserve active local domain work; no direct cross-domain merges or force pushes. Bring latest shared reusable/caller/CI guards into Main candidate, common environment config and contract tests. Move caller to shared Main-hosted reusable only after target exists; verify job.workflow_sha provenance (template and trusted guard resolved at same ref) and caller source SHA. Bootstrap via existing AI template or two-phase PR if necessary, never missing-ref intermediate. One public shared file per function; no separate permanent branch or duplicate caller. Do not indiscriminately copy an entire development tree.
2. Ensure actual event matrix: Main PR keeps existing required validation and no deploy; Main push retains existing Production validation/CD exactly (normal PR merge may trigger existing Production CD; do not manually deploy or alter production behavior). AI/UX3 pushes run exactly one shared Staging validation/publish path, no Production; PRs do not deploy; docs-only skip, stale material reject, fork/unauthorized ref deny. Review current legacy deploy.yml triggers/AI Staging job and remove/disable only conflicting development staging path across common baseline as necessary; retain Main job names, tests, build/dependencies, Production predicates, resources, permission boundaries and migration policy. Avoid extra required-check ambiguity or double CI on Main-target PR; verify actual events before claiming parity. No auto hosted gameplay, room lookup/creation/cleanup, previous Worker baseline requirement. Preserve read-only health/version, shared lock, pre-write config verification, exact source ancestry and final tag/100% traffic, existing authorized migration only (NOOP expected here; pending unexpected migration BLOCKED). No secrets or cloud changes outside ordinary existing approved CI.
3. Keep same wrangler.jsonc environment-specific resources; reconcile Staging invocation_logs to the already used common dev value true (Staging only), preserve Production block exact. Maintain old guard safety in common tests; Main current tests that inspect old YAML must be migrated, not skipped. Review unused historical .github/ux3 preflight and perf helper differences, do not bring obsolete active gates or run performance. If a non-CI historical helper has a real unresolved domain change, report separately to UX3 Manager rather than broadening task.
4. Submit a scoped Main PR containing only shared baseline files/tests; no game/UI/runtime/schema/migration/lockfile changes, no domain Design/Handover, no unauthorized successors. Run original Main required PR CI and offline trigger/resource/guard contract tests; compare Production job semantics before/after and demonstrate no duplicate path. GPP reviews cross-domain baseline before merge under existing authorized PR process; no manual deploy, no permission bypass. Normal Main push CD may run as existing policy; record actual result. No artificial source edits merely to trigger old UX3 run.
5. After Main baseline accepted, coordinate AI/UX3 Managers to sync latest Main at safe unit boundary and preserve ongoing work; Integration owns CI-only transition/overlay cleanup, Managers own any gameplay merge conflicts. Ensure both branches inherit identical common workflow/config/scripts/tests and use @main, no old staging route. Validate exact material Actions on each branch with normal authorized Staging publish and read-only health/version. If docs-only/no available lawful trigger, report NOT_RUN and use next real authorized change, not fake PASS or fabricated changes. Keep prior Staging environment safe; serialize deployment with existing lock. No unnecessary additional approvals or re-dispatch of WP1/D100/D101.
6. Deliver one independent Integration Handover with actual PR/merge/source/template SHAs, tree comparison of all shared paths, workflow event matrix, actual Actions/Worker version/health and any remaining drift, proof Production behavior unchanged. GPP handles common AGENTS routing and document ownership; Managers maintain own documents, no domain handover edits by Integration. Existing STG-CI repair allowance preserved, do not silently reset or increase; new baseline work bounded by this task, report actual blockers rather than bypass controls.

**Completion:** Common infrastructure exists in Main and both dev branches inherit it, standard PR promotion works without artificial persistent branch overlays, actual CI evidence recorded for each required path; no gameplay work lost. Ordinary domain conflicts resolved normally. If actual required cloud/permission or Production semantic change exceeds scope, stop only affected operation and report precise cause; other authorized work continues. D102/WP2–6 not released, no real hosted game/cleanup/migration reset/performance/Cloudflare resource provisioning.

---

## Historical STG-CI-01 closeout at GPP review

AI latest run passed all five jobs; UX3 synchronized and no new CI due docs-only; outstanding UX3 exact candidate publish validation is carried into INT-COMMON-01, not a separate duplicate assignment. Prior task authority archived at [previous handover](https://github.com/dmoneyUK/three-kingdoms/blob/2138d1bbc5e14fac805ab5f10ad27bdc60c3233f/INTEGRATION_HANDOVER.md). Integration Agent's local report has not been read directly; remote Actions/refs independently checked. Historical Main Integration Handover follows.

## 2026-12-10 — INT-COMMON-01 branch synchronization and verification

**执行状态：集成工作完成，等待 GPP 独立审核。** 本节记录 Main PR #11 验收后的 AI Bot、UX3 分支同步、公共 CI 基线对齐及 Shared Staging 实际读回。未修改 Main Workflow、游戏源码、AI/UX3 Design 或领域 Handover。

### 分支基线与合并

- Main 最新 HEAD：`48af25821c1fb89c50e9fe2358c34da64efa7bfd`。PR #11 的 Production Actions [48635017768](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48635017768) 已成功，Migration 为 NOOP，Production Worker Version `ec4c7501-5c43-4abc-9130-0124f078f8ef`。Main 在该发布后只增加 GPP 文档提交。
- AI Bot 当前远端 HEAD：`5253c63f79b7891ad50b374b941aac10c7e5cc62`。Main merge commit `ca415d8166dc353778419172c838163dbfaac662` 保留真实双亲 ancestry，父提交为 AI `7f7a311287def330d8275ecad218a3bd4321923f` 和 Main `48af25821c1fb89c50e9fe2358c34da64efa7bfd`。随后 AI Agent 在安全边界完成并推送 D100/D101 Handover 更新；Integration 仅修改公共测试夹具并提交 `5253c63f`。
- UX3 当前远端 HEAD：`be065f9a3fe648f754e8a904d4776469c6b1a911`。Main merge commit 保留真实双亲 ancestry，父提交为 UX3 `c9f8ddcfb8f25be9d540bf6f5f84982108173df2` 和 Main `48af25821c1fb89c50e9fe2358c34da64efa7bfd`。Manager 已确认 `SAFE_TO_SYNC — APPROVED`；UX3 领域 Design、Handover 和代码均予保留。文档同步没有制造额外触发提交。

### 公共 CI 基线与 Main 保护

- Integration 修改的唯一源码文件：`tests/ai-staging-deployment.test.mjs`，将 AI 分支的 `"a".repeat(40)` fixture 对齐 Main 的 `eeeeb641a2574c517948648c89ecaa53532a88f1`。定向 Node 测试 2/2 通过，`git diff --check` 通过。该文件现在在 Main、AI Bot 和 UX3 的 Blob SHA 都是 `8028de8c3b8f5e35eac555cffbbab03ae2d4be13`。
- 三分支公共配置 Blob SHA 一致：`deploy.yml` `256c9cc9e3d35931bf8e606fb45d3fa5378366dc`；`staging-ci.yml` `18d9f96ef6cdebe3af84313830a9af6c105630bc`；`staging-ci-reusable.yml` `fe271a9f3d319f456d49b6b93a4f403e24782feb`；共享 Guard `d7f717f8afeefdd98f4ffc4d444f7e965da5431b`；`wrangler.jsonc` `5f3887cb3c5794c6802e7d16266951583e71ebc0`。相关公共路径对比无差异；UX3 不再包含 `.github/ux3` 旧 CI Overlay。
- Main `deploy.yml` Blob SHA 与两个开发分支相同，Production Workflow 未被修改。该 Workflow 对 Markdown 使用 `paths-ignore`；本交接文档提交不会触发 Main CI 或 Production 部署。

### Actions 与实际 Shared Staging 读回

- UX3 Actions [48645208485](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48645208485)，源码 SHA `c9f8ddcfb8f25be9d540bf6f5f84982108173df2`，五个 Job 成功。发布时 Worker Version `05dec74b-f277-49f2-a149-771feeb2cd3e`、100% 流量、最终读回通过。之后的 `be065f9a` 是 Main 文档同步合并，没有改动该候选的源码或 Staging Workflow，故未人为制造新 Run。
- AI Actions [48651013846](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48651013846)，源码 SHA `23775345b38787b8ddc810cbaa5decaf9004ce26`，五个 Job 成功；Worker Version `79d5fd41-0156-49e2-a289-d1883c1e83bf`，100% 流量。随后 AI Agent 的 Handover 文档更新没有触发额外 Run。
- 公共测试夹具对齐后的 AI Actions [48655051668](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48655051668)，head/source SHA `5253c63f79b7891ad50b374b941aac10c7e5cc62`，五个 Job 全部成功：Lint/Build/Fast、API/Bot Runtime、Local Playwright Browser Smoke、Staging Config/Release Safety、Publish/Verify。
- Run `48655051668` 的 resolved reusable template SHA 为 Main `48af25821c1fb89c50e9fe2358c34da64efa7bfd`。Staging D1 UUID `62616495-59ea-4a9c-b669-2d3267a83cab` 的实际 CI 读回为 canonical Migration `16/16`、`NOOP`，无待执行项。Worker `three-kingdoms-ai-staging` Version `268c4355-c2de-4220-9232-03456d76b0bf`，source SHA 匹配 `5253c63f`、tag 精确匹配、100% 流量且 `finalReadback=true`。
- 发布后直接只读请求首页 HTTP 200、`/api/health` HTTP 200，body `{"ok":true,"worker":"available"}`；Wrangler deployment list 再次读回相同 Worker Version 和 100% 流量。该统一 Staging 流程未执行 Hosted Gameplay、创建房间或房间清理。
- 本地曾用 Main 默认 `wrangler.jsonc` 直接查询 AI Staging D1 Migration；因 Main 配置没有 Staging D1 binding，Wrangler 无法按该配置解析该资源，命令未产生远程写入。实际 Staging ledger 证据来自成功 Actions 中使用生成的 Staging 配置执行的真实远程只读检查。

### 交接

- 当前三分支 HEAD 已于交付前重新 Fetch 核实：Main `48af2582…`、AI Bot `5253c63f…`、UX3 `be065f9a…`。Main/AI/UX3 工作区均无未提交源码修改；AI Integration Worktree 的单文件提交已推送并由精确 SHA Actions 验证。
- AI Bot Manager 此前已获知需等 D100/D101 安全边界并保留 Agent 工作；D100/D101 Agent 现已完成并将领域 Handover 置为 `PENDING_REVIEW`。本轮尝试向 Manager 补发最终状态时，Codex App 对话工具返回目标不可用，因此未确认该条新消息送达。该限制不影响分支同步和实际 Actions 证据。
- 无未解决的 CI、Worker、Health 或 Migration 阻塞。请 GPP 独立核对上述 SHA、分支 ancestry、Actions 与 Cloudflare 只读证据；任务到此交由 GPP 审核。

---

# Main Integration Handover — INT-MERGE-03

**执行状态：已完成，等待 Game Product Planner 独立审核。** 本文记录源码同步、Production D1 重置、Main CI/部署和实际 Production 功能验证的读回结果。未合并 PR，也未修改 AI Bot、UX3 或 Staging 资源。

## 源码合并

- Worktree：`/Users/jingedai/.codex/worktrees/integration-merge-01-20261205/WTK`；分支 `main`。同步时本地 Main 从 `64156b1fef4cd4fc0968e714c7763b4e11b29986` 开始。
- 授权 AI HEAD：`8594b44117bc4f5eefb373b4982b89d8df5433f0`；已验证源码 material：`ff5f1645acbf0c3bfdcefe356f3e289952a29541`。
- 实际 merge commit / Production 源码 SHA：`80d2aed579f57b498736d2d42d435dcc57dcb834`。真实双亲 ancestry：Main `64156b1fef4cd4fc0968e714c7763b4e11b29986`、AI `8594b44117bc4f5eefb373b4982b89d8df5433f0`。
- 应用、Bot Runtime、数据库、正式 migrations、公共测试/Runner 和依赖配置与已验证 AI material 一致。AI HEAD 自带已合入 Main 的 UX3 集成；本次没有重新合并 UX3。Main `.github/workflows/` 保持原样，`deploy.yml` blob 为 `0a51c47f3cac5c9d57a9ed804222fa4f0860f8da`。

## Production D1 重置与 Migration

- Owner 授权丢弃旧游戏数据。唯一操作目标：Production `three-kingdoms-db`，UUID `3151997a-f69e-4a45-ab51-9e4fd062aeb3`。Staging D1 UUID 为 `62616495-59ea-4a9c-b669-2d3267a83cab`，本次未操作。
- 在默认 Production Build 配置下核对 Worker、D1 binding 和 `drizzle/production`。重置前 D1 有 14 个相关对象：平台 `_cf_KV`、`d1_migrations`，9 个应用表和 3 个触发器；重置前确认没有并发部署、近 15 分钟活动房间、活跃 Bot Work 或有效 Lease。
- 复用 AI Staging 已验证脚本中的纯 SQL 生成函数，审阅 SQL 后只执行一次原位重置；未删除 D1 实例、UUID、Worker binding、Queue 或 Durable Object namespace。reset SQL SHA-256：`4d2987599d0a491d0514c455506a3bf5fbbdcac0387d26c97e79beebf36f038a`；Wrangler 回报 13 queries、31 rows written。执行后保留 `_cf_KV` 和 `d1_migrations` 表结构，应用对象及 migration 记录已清空。
- 随即应用 `drizzle/production` 的 16 项正式 Migration；Production ledger 与 16 个 Migration 文件顺序一致。Main CI 再次核对显示 `No migrations to apply!`。重置发生于 2026-12-06 UTC、Main push 之前；本地没有记录到更精确的秒级时间。

## Main CI 与 Production 部署

- Push 的源码 SHA：`80d2aed579f57b498736d2d42d435dcc57dcb834`。
- 原 Main Actions：[Run 47592367985](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47592367985)，event `push`，head SHA 与上述 merge commit 一致，结论 `success`。
- 实际 job 结果：
  - Lint and fast tests：成功；Fast `1269/1269`。
  - API tests：成功；`581` total，`579` pass、`0` fail、`2` skipped。
  - Bot Runtime：API job 内 `93/93` pass。
  - Browser startup and room smoke：成功，`1/1`。
  - Production deploy：成功；Migration 无待执行项、Build、Worker deploy 和 Production health smoke 均成功。
- Cloudflare Worker `three-kingdoms` 实际部署版本：`6c570e00-909a-42d0-aecc-70b6a94c89df`，100% 流量，创建时间 `2026-12-06T01:26:13Z`。Wrangler 部署列表确认该版本。
- Production 首页 `https://three-kingdoms.dai-jinge.workers.dev/` 与 `/api/health` 均实际返回 HTTP 200；Health body 为 `{"ok":true,"worker":"available"}`。部署配置使用 Production D1 UUID，并保留 Production BotProgressAlarm、Queue/DLQ 与安全 Runtime 参数；真实 OpenAI 调用保持关闭。

## Production 普通游戏 smoke 与清理

- 对当前 Production Worker 执行一次普通应用 API smoke，复用 `tests/api/four-bot-headless-integration.mjs` 中 `runNormalBotGameSmoke`。未启用 Test Mode、诊断变量、测试端点或手动 Scheduler。
- 实际结果：真人 1 席、真实 Bot 3 席；3 个 Bot 均自动完成武将选择并进入 `Playing`；观察到 3 次 Bot 游戏操作、4 次真人操作、14 个 revision；Bot 行动后回到真人行动位；私有投影隔离断言通过。烟测结束状态为 `playing/response`，未执行完整对局。
- 按应用五分钟无游戏事件规则等待并调用正常 `expire_inactive_room` API。认证读回结果为 `status=finished`、`phase=finished`。Production D1 对该房间的只读汇总为：活跃 Bot Work `0`、活跃 Work Lease `0`、活跃房间 Lease `0`。关闭后的 finished 房间记录保留，未直接删除数据库行。
- 清理后再次读回 Migration 无待执行项、首页和 Health 均 HTTP 200，Worker 版本仍为 `6c570e00-909a-42d0-aecc-70b6a94c89df`。

## 已知事项与审核交接

- `npm ci` 和 Production Build 成功。安装过程报告 36 项 npm audit findings；本任务未改依赖版本或 lockfile。Build 的非致命 chunk-size/deprecation 提示不影响构建和 CI。
- 本次没有 CI 失败、Migration pending 或已观察到的 Production 功能阻塞。两项 API skipped 按原 Main CI 汇总如实保留。
- Main Workflow 对 `**/*.md` 使用 `paths-ignore`。本交接文档的后续文档提交不会触发另一轮 CI/部署；Production 源码和实际部署仍对应 `80d2aed579f57b498736d2d42d435dcc57dcb834`。
- 请 GPP 独立核对上述精确 SHA、Actions Run、D1 ledger、Worker 版本和 smoke/关闭证据。本文仅为执行记录，任务等待 GPP 审核。

## 2026-12-07 — AI Bot PR #4 merge and Production CI/CD

**执行状态：合并与原 Main CI/CD 均成功；记录交 GPP 核对。** 本节追加 PR #4 的新发布结果；INT-MERGE-03 记录保持历史事实。

### PR 合并

- PR：[ #4 — Merge AI Player feature branch into main](https://github.com/dmoneyUK/three-kingdoms/pull/4)。目标基线 `ad9ef5466b34de515380b391577e637231b4776c`；合并前 Head `67b4d746c89f675709165e70eb50ba43dbdb3f91`，GitHub 显示 `MERGEABLE / CLEAN`。
- 按本轮直接用户指令，以 merge commit 合并，保留真实 ancestry。合并 SHA：`e983f62f558f8261319d0cd0c0f188f2b71c52c9`；父提交为 Base `ad9ef5466b34de515380b391577e637231b4776c` 与 AI Head `67b4d746c89f675709165e70eb50ba43dbdb3f91`。合并前 PR Review 列表为空。
- PR 包含 49 个文件，增量包含 AI Bot Runtime/测试、D98 shared-continuation 修复和 `.github/workflows/deploy.yml` 的 AI Staging 触发/job。PR run 期间两个 deploy job 均按 `pull_request` 条件跳过。Main push 上 AI Staging job 仍跳过，Production job 执行成功。

### 精确 SHA CI 与 Production

- PR CI：[Run 47790485542](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47790485542)，head `67b4d746…`，结论 `success`：Lint/Fast、API 和 Browser 成功；PR 事件没有部署。
- 合并后 Main CI：[Run 47794143513](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47794143513)，head `e983f62f558f8261319d0cd0c0f188f2b71c52c9`，结论 `success`。
- 实际结果：Fast `1308/1308`；API `602` total、`598` pass、`0` fail、`4` skipped；Bot Runtime shard `112` total、`110` pass、`0` fail、`2` skipped，另有 D95 normal-paced `2/2`；Browser `17/17`。
- 原 Main deploy job 中 `npm ci`、`db:generate`、Production D1 Migration、Build、Worker deploy 和 Production health smoke 全部成功。CI 日志明确显示 `No migrations to apply!`。AI Staging deploy job 在 Main push 上 skipped。
- Production Worker `three-kingdoms` 实际新 Version ID：`7f90d841-89fe-43e3-911f-5b41212cb0ab`，Wrangler 读回为 100% 流量，创建于 `2026-12-07T10:00:26Z`。Actions deploy job 对应源码 SHA 为 `e983f62f558f8261319d0cd0c0f188f2b71c52c9`。
- 部署后直接读回首页和 `/api/health` 均为 HTTP 200；Health body `{"ok":true,"worker":"available"}`。Production D1 migrations list 显示无待执行项。

### 遗留与范围

- `AI_PLAYER_HANDOVER.md` 在 PR Head 上记载：Owner 报告的具体 Lu Xun Harvest stall 仍未被确定性复现；D99 所述 Lightning/Negation timer 后 orphaned Bot successor 事件的 runtime repair 不在本 PR 中。本次 CI/Production 部署没有关闭这些领域问题。
- 本次按请求验证 PR CI、Main CI、Production 发布和现有 Health smoke；没有额外创建 Production 游戏房间或运行完整对局专项。CI 的 Browser/API Bot 测试按上述 run 结果记录。
- PR merge 未改数据库 Migration 历史；本次没有执行数据库 reset。只有 Main CI 的原 Production migration step 运行并回报 no-op。
