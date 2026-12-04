# INT-FND-01 Integration Handover

日期：2026-12-04
状态：**本地实现已提交，等待 Game Product Planner 独立审核；未验收、未推送、未部署。**

## 任务与源码基线

- 授权任务：`INT-FND-01 — Main Release Foundation`，仅按 `INTEGRATION_PLAN.md` §5 执行。
- 独立工作区：`/Users/jingedai/.codex/worktrees/integration-foundation-20261204/WTK`，本地分支 `integration/foundation`。未使用 AI Bot 或 UX3 Agent 的 worktree。
- 固定源码基线：Main `16f336f7d8080589ea3ebabc302607792df3580e`。已核对相对 `67d6942d10b882f6a9b1debfd42ee8e689dfe838` 仅增加根目录 `INTEGRATION_PLAN.md`，符合 §5 pin 条件。
- 实现提交：`02dddc7b273248f14f554c063cf7a5f7d86fff49`（`feat: prepare WTK release foundation`）。本提交只含下列五个 §5 允许路径。
- 远程分支快照（2026-12-04，本次只读 `git ls-remote`）：Main `16f336f7d8080589ea3ebabc302607792df3580e`；AI `feature/smart-bot-player` `6b5d552d75c6ff108ee617148f122fa9e1517225`；UX3 `ux3` `7adf1507411f05f4994ead0318a7e379e17b29b2`；UX2 `ux-v2` `f8dbda6f90f33d9ca1b4421a1884447aa2e06c3f`。
- AI 当前文档为 AIP-D87，`AI_PLAYER_HANDOVER.md` 记录 Owner 已授权 `AIP-PLAY-06B — Huang Yueying, HY01–HY03` 并标为 `IN_PROGRESS`。Integration Agent 未修改 AI 分支、设计、工作流或 handover。
- UX3 当前远程 SHA 含 `UX3-DRAW-JOURNEY-01` 功能和 Browser 调试提交；但该分支 `UX3_HANDOVER.md` 仍记录上一项 Lord Badge 工作、要求停止等待 Manager Review，并称 Draw Journey 尚未启动。该 handover 与当前分支内容不一致，需 UX3 Manager 核实；Integration Agent 未修改 UX3 分支、设计、工作流或 handover。
- Cloudflare 环境没有进行 live readback。仓库基线记录 Production Worker `three-kingdoms` / D1 `3151997a-f69e-4a45-ab51-9e4fd062aeb3`；Shared Staging 的 `three-kingdoms-ai-staging` / D1 `62616495-59ea-4a9c-b669-2d3267a83cab` 是计划中的复用目标，不代表资源绑定、版本、migration ledger 或权限已在线验证。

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
- 未运行整套 npm build / Fast / API / Browser；未运行 GitHub Actions，未 push、dispatch、merge、deploy、访问 Cloudflare、读取凭证或操作数据库。远程 CI 和生产状态均未验证。

## 排查结果与剩余问题

- 初次测试暴露测试 fixture 的浅层覆盖错误，已改为分别合并嵌套 dispatch、run、source metadata；不是生产实现缺陷。
- 发现 provenance 若只接受 branch ref 会使 PR provenance job 失败；已允许 PR merge ref 生成验证 metadata，同时保留 release 侧仅接受 push/ref/SHA 的拒绝规则，并用回归用例覆盖。
- 本地 `INTEGRATION_HANDOVER.md` 将作为实现提交后的记录提交，以便写入已知的实现提交 SHA；源码实现仍集中在一个提交中。
- GitHub branch protection、required check 设置、GitHub Environment reviewers/ref restrictions、已有 Cloudflare Git integration / token lockout、已排队或执行中的旧部署、实际 Worker 版本、D1 schema/ledger、DO/Queue、回滚目标均未读取或验证。
- Staging allowlist 和 `WTK_APPROVED_MIGRATION_MANIFEST_SHA` 只形成后续 gate 输入；当前 staging 配置、环境变量和 approval 尚未设置或验证。合同通过也不等于部署、资源就绪、游戏集成完成或 Reviewer acceptance。
- 原始工作区 `/Users/jingedai/Documents/ChatGPT/WTK` 的既有 UX 脏文件及未跟踪 handover / 临时测试均保留，未在其中编辑；所有实现均在独立 worktree。

## 等待事项与授权边界

- **当前停止点：等待 Game Product Planner 独立审核本地源码提交 `02dddc7b273248f14f554c063cf7a5f7d86fff49`。** Agent 不自行验收，不启动 FND-02 或其他阶段。
- 远程 PR push 仍需 F0 操作人员完成并读回旧部署权限 / lockout 状态，再由 Game Product Planner 明确释放 PR-push gate。此前不得 push 或运行远程 workflow。
- GitHub Environment / branch protection 配置和任何 Cloudflare 操作需独立授权及人工 readback；本 handover 不构成这些授权。
