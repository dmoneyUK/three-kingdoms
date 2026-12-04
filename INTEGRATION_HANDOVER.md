# INT-FND-01 Integration Handover

日期：2026-12-04
状态：**PR #3 已创建并保持 OPEN、未合并；最新已完成的 CI 在 handover 本次更新前验证 PR head `3882bea55bc1139622f715d24a0611f2b9aa4c95`，Run `47443910034` 的全部五个 job 均通过。实现提交 `02dddc7b273248f14f554c063cf7a5f7d86fff49` 未变化。等待 Game Product Planner 独立源码审核；未部署。**

## 任务与源码基线

- 授权任务：`INT-FND-01 — Main Release Foundation`，仅按 `INTEGRATION_PLAN.md` §5 执行。
- 独立工作区：`/Users/jingedai/.codex/worktrees/integration-foundation-20261204/WTK`，本地分支 `integration/foundation`。未使用 AI Bot 或 UX3 Agent 的 worktree。
- 固定源码基线：Main `16f336f7d8080589ea3ebabc302607792df3580e`。已核对相对 `67d6942d10b882f6a9b1debfd42ee8e689dfe838` 仅增加根目录 `INTEGRATION_PLAN.md`，符合 §5 pin 条件。
- 实现提交：`02dddc7b273248f14f554c063cf7a5f7d86fff49`（`feat: prepare WTK release foundation`）。本提交只含下列五个 §5 允许路径。
- 前序 handover 提交：`bfc8ab8eb1ef02ea94506b91e224bbafe34b26c5`（`docs: record INT-FND-01 handover`）。
- 首个 PR head：`04a2b272878de1b5ff07a16e6d43aecdb23f8b44`（`docs: record INT-FND-01 push authorization`），其 PR merge checkout SHA 为 `c92d7751255c3417c0b5ed2c9cb4cd4c3d209381`。
- 最新已完成 CI 验证的 PR head：`3882bea55bc1139622f715d24a0611f2b9aa4c95`（handover-only，`docs: record latest INT-FND-01 CI`）。其完整 PR 检查见 Run `47443910034`；实现代码仍集中在 `02dddc7b273248f14f554c063cf7a5f7d86fff49`。本次 handover 更新只记录该次已完成证据，不改变实现代码。
- 远程分支快照（2026-12-04，本次只读 `git ls-remote`）：Main `16f336f7d8080589ea3ebabc302607792df3580e`；AI `feature/smart-bot-player` `6b5d552d75c6ff108ee617148f122fa9e1517225`；UX3 `ux3` `7adf1507411f05f4994ead0318a7e379e17b29b2`；UX2 `ux-v2` `f8dbda6f90f33d9ca1b4421a1884447aa2e06c3f`。
- AI 当前文档为 AIP-D87，`AI_PLAYER_HANDOVER.md` 记录 Owner 已授权 `AIP-PLAY-06B — Huang Yueying, HY01–HY03` 并标为 `IN_PROGRESS`。Integration Agent 未修改 AI 分支、设计、工作流或 handover。
- UX3 当前远程 SHA 含 `UX3-DRAW-JOURNEY-01` 功能和 Browser 调试提交；但该分支 `UX3_HANDOVER.md` 仍记录上一项 Lord Badge 工作、要求停止等待 Manager Review，并称 Draw Journey 尚未启动。该 handover 与当前分支内容不一致，需 UX3 Manager 核实；Integration Agent 未修改 UX3 分支、设计、工作流或 handover。
- Cloudflare 环境没有进行 live readback。仓库基线记录 Production Worker `three-kingdoms` / D1 `3151997a-f69e-4a45-ab51-9e4fd062aeb3`；Shared Staging 的 `three-kingdoms-ai-staging` / D1 `62616495-59ea-4a9c-b669-2d3267a83cab` 是计划中的复用目标，不代表资源绑定、版本、migration ledger 或权限已在线验证。

## Push 授权与触发安全核对

- 2026-12-04，Owner 确认目前没有正式游戏用户并批准 Push；Game Product Planner 正式释放 PR-push gate。授权范围仅为推送 `integration/foundation`、创建面向 `main` 的 PR、检查 CI 和执行任务范围内必要修复；不包括合并、Cloudflare 部署或远程 Migration。
- 推送前只读确认：远程 `main` 仍为 pin SHA `16f336f7d8080589ea3ebabc302607792df3580e`；远程 `integration/foundation` 尚不存在；同 head/base 的 PR 不存在。
- `.github/workflows/deploy.yml` 的 push/PR 分支匹配器是精确列表 `[main, integration]`；直接 push `integration/foundation` 不会触发它。PR 以 `main` 为 base 会触发该验证 workflow，但当前文件只有 Lint/Fast、API、Browser smoke、Release Contract tests 和 provenance jobs，没有部署或远程迁移 job。
- `.github/workflows/wtk-release.yml` 和 `.github/workflows/ux-browser-diagnostics.yml` 都只响应 `workflow_dispatch`。本次不会 dispatch。三个当前分支 workflow 均未发现 Cloudflare credentials、Cloudflare deploy action 或远程 D1 migration 命令；触发检查已覆盖整个 `.github/workflows/` 目录。
- 推送已完成：远程 `integration/foundation` 在 Run `47443910034` 验证时指向 `3882bea55bc1139622f715d24a0611f2b9aa4c95`。PR [#3](https://github.com/dmoneyUK/three-kingdoms/pull/3) 面向 `main`，base SHA `16f336f7d8080589ea3ebabc302607792df3580e`。PR 当前保持 OPEN、未合并，尚无 review decision。
- GitHub Actions [Run 47441694859](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47441694859)，PR head SHA `04a2b272878de1b5ff07a16e6d43aecdb23f8b44`：attempt 1 的 API job 失败，见下方排查；attempt 2 全部完成且 workflow conclusion 为 `success`。CI 页显示 workflow 名 `Deploy to Cloudflare`，但该 PR 实际 job 列表为以下五项，无 deploy/migration job。
  - `Lint and fast tests`（job `145423397525`）：`npm run lint`、Build、Fast **282/282 通过**。
  - `API tests`（job `145423394489`）：Build 通过，两个 shard 共 **297/297 通过**（169 + 128）。
  - `Browser startup and room smoke (1 test)`（job `145423396750`）：Build 和 1 项 smoke 通过。
  - `Release contract tests`（job `145423443918`）：**39/39 通过**。
  - `Release provenance`（job `145424476864`）：成功生成并上传准确源码 metadata artifact。
- API attempt 1：shard 2 为 128/128；shard 1 为 45/169，随后 124 个用例在 `tests/api/harness.mjs:191` 的 `seedPlayingGame` 遇到 `TypeError: fetch failed`，Wrangler 同时输出一条没有详情的 `[ERROR]`。这些是本地测试 Worker 请求失败，没有失败的任务范围断言。按授权对失败 workflow jobs 做了一次 rerun；attempt 2 两个 API shard 均通过。无源码或测试修复，repair budget 使用 1 次（剩余 3 次）。
- 后续 handover-only head 的 Actions [Run 47443236977](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47443236977)，attempt 1，head `dcf4f5ae3aa19b6711af40c8fe67d57245de373c`：五项 job 均成功。Lint/Fast（job `145426081467`）及其 Build 通过，Fast **282/282**；API（job `145426081477`）Build 通过，shard 1 **169/169**、shard 2 **128/128**，共 **297/297**；Browser（job `145426081057`）Build 与 1 项 smoke 通过；Release contract（job `145426081284`）**39/39**；Release provenance（job `145427280067`）成功。Run conclusion 为 `success`。
- 最新 PR head 的 Actions [Run 47443910034](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47443910034)，attempt 1，head `3882bea55bc1139622f715d24a0611f2b9aa4c95`：五项 job 均成功，workflow conclusion 为 `success`。Lint/Fast（job `145428368933`）：lint 与 Build 通过，Fast **282/282**；API（job `145428369119`）：Build 通过，shard 1 **169/169**、shard 2 **128/128**，合计 **297/297**；Browser（job `145428368559`）：Build 与 **1/1** room/game-start smoke 通过；Release Contract Tests（job `145428368881`）：**39/39**；Release Provenance（job `145429544903`）：精确源码 metadata 生成并上传成功。上述实际 job 列表不含 deploy 或 migration。
- attempt 2 的 `npm ci` 报告 36 项既有 dependency audit vulnerabilities（1 low、16 moderate、17 high、2 critical）；Build 有 >500 kB chunk 警告，Lint 有既有 React Hook warnings；均未使 job 失败，package lock 与这些游戏文件均未改动。本任务不扩展到依赖或游戏代码修复。

## 修改文件

- `.github/workflows/deploy.yml`：将 Main 工作流改为 `main` / `integration` 的 push 与 PR 验证；保留原 Lint/Fast、API、Browser smoke、各 job 内 Build，以及 Playwright 报告和失败日志 artifact。移除旧自动 `db:generate`、Production remote D1 migration、Cloudflare Worker deploy 和 Production smoke。增加离线合同测试与成功验证后的 provenance job；固定 checkout 到 `github.sha`，关闭 checkout credential 持久化，令 GitHub token 只读。
- `.github/workflows/wtk-release.yml`：添加仅 `workflow_dispatch` 的 Staging / Production 合同 gate。检查环境与分支对应关系、完整 SHA、当前分支 tip、同 SHA 成功 push run 的所有指定 job、run attempt 专属 artifact 和 config/lockfile/migration 摘要；引用对应 GitHub Environment，并按环境串行排队。当前没有 Cloudflare credentials、Cloudflare action、Wrangler、remote DB 命令或可达 mutation 路径。
- `scripts/verify-wtk-release-contract.mjs`：实现离线 dispatch、环境 allowlist、精确 run/job、provenance 摘要、Main Production 配置、迁移摘要审批值与只读权限校验。mutation 开关固定为 `false`。PR provenance 可记录 PR merge ref，但 release gate 仅接受同分支精确 SHA 的 push 验证。
- `tests/wtk-release-contract.test.mjs`：覆盖授权 metadata 正例，以及非法 event/ref/SHA、陈旧 tip、失败/缺失 CI、错误 artifact、错配环境资源、sentinel D1、未批准 migration 摘要、非只读权限和 mutation 禁用等拒绝用例。没有新依赖，也未改动现存游戏测试或断言。
- `docs/WTK_RELEASE_CONTRACT.md`：记录事件与检查矩阵、资源 allowlist、验证证据、Environment/secret 边界、人工 Staging reservation、migration/lockout handoff 及未验证的 live 状态。

## 本地验证证据

- `node --test tests/wtk-release-contract.test.mjs`：**39/39 通过**。
- `node --check scripts/verify-wtk-release-contract.mjs`：通过。
- `node --check tests/wtk-release-contract.test.mjs`：通过。
- PyYAML 离线解析 `.github/workflows/deploy.yml` 和 `.github/workflows/wtk-release.yml`，并校验触发分支、job 集合和 `workflow_dispatch`：通过。环境中未安装 `actionlint`，因此没有声称通过 actionlint / GitHub Actions schema 验证。
- `git diff --check`：通过（提交前 staged diff）。
- 静态合同测试确认两个新增/变更 workflow 不含 Cloudflare token/account secret、Cloudflare Action、Wrangler deploy 或 remote migration 命令。
- 初始离线验证阶段未运行整套 npm build / Fast / API / Browser；随后 PR Actions 已完成上列完整 CI。没有 dispatch、merge、deploy、访问 Cloudflare、读取凭证或操作数据库。

## 排查结果与剩余问题

- 初次测试暴露测试 fixture 的浅层覆盖错误，已改为分别合并嵌套 dispatch、run、source metadata；不是生产实现缺陷。
- 发现 provenance 若只接受 branch ref 会使 PR provenance job 失败；已允许 PR merge ref 生成验证 metadata，同时保留 release 侧仅接受 push/ref/SHA 的拒绝规则，并用回归用例覆盖。
- 本地 `INTEGRATION_HANDOVER.md` 将作为实现提交后的记录提交，以便写入已知的实现提交 SHA；源码实现仍集中在一个提交中。
- GitHub branch protection、required check 设置、GitHub Environment reviewers/ref restrictions、已有 Cloudflare Git integration / token lockout、已排队或执行中的旧部署、实际 Worker 版本、D1 schema/ledger、DO/Queue、回滚目标均未读取或验证。
- Staging allowlist 和 `WTK_APPROVED_MIGRATION_MANIFEST_SHA` 只形成后续 gate 输入；当前 staging 配置、环境变量和 approval 尚未设置或验证。合同通过也不等于部署、资源就绪、游戏集成完成或 Reviewer acceptance。
- 原始工作区 `/Users/jingedai/Documents/ChatGPT/WTK` 的既有 UX 脏文件及未跟踪 handover / 临时测试均保留，未在其中编辑；所有实现均在独立 worktree。

## 等待事项与授权边界

- 当前停止点：等待 Game Product Planner 从 GitHub 独立审核 PR #3 的源码与通过证据。Agent 不自行验收，不合并、不部署，也不进入 FND-02。
- GitHub Environment / branch protection 配置、Cloudflare 读回及任何 Cloudflare 操作仍未授权；本 handover 不构成这些授权。
