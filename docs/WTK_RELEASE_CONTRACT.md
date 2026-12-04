# WTK 统一发布合同（INT-FND-01 离线准备版）

状态：**离线准备完成；未启用、未部署、未验收。**

本文件是 Main / integration 发布基础的共同接口说明，不替代 Game Product Planner、AI Manager、UX3 Manager 或人工操作人员的权限。当前版本只定义验证证据和 fail-closed 条件。`deploy.yml` 中没有生产部署任务；`wtk-release.yml` 只读 GitHub 元数据并校验 release 合同，代码中没有 Cloudflare migration/deploy 操作。任何未来启用变更必须由后续获批任务明确修改。

## 分支、事件与检查矩阵

| Ref | 事件 | 必需检查 | Cloudflare 权限 |
| --- | --- | --- | --- |
| `main` | `push` / 指向 `main` 的 `pull_request` | Lint and fast tests、API tests、Browser startup and room smoke (1 test)、Release contract tests、Release provenance | 无；只验证 |
| `integration` | `push` / 指向 `integration` 的 `pull_request` | 同上 | 无；只验证 |
| `feature/smart-bot-player` | 由 AI 自有工作流验证 | 由 AI Manager 维护 | 本次合同不修改 AI 工作流 |
| `ux3` | 由 UX3 自有工作流验证 | 由 UX3 Manager 维护 | 本次合同不修改 UX3 工作流 |
| `ux-v2`、review、临时 ref | 只读历史或另行授权的 CI | 不由 Main 验证 workflow 授予发布权限 | 禁止通过本合同发布 |

Main 的验证 workflow 不再监听 `ux-v2`，不再有 push 自动 Production migration/deploy，也不再忽略 Markdown-only 变更。Push/PR 验证 job 的 `GITHUB_TOKEN` 权限是 `contents: read`；不传递 Cloudflare token、account ID 或其他部署凭证。现有 Lint/Fast、API、Browser、Build 和 Playwright 日志/报告 artifact 保留。`Release provenance` 只在全部必需验证通过后生成。

真实分支保护规则、required check 配置和 GitHub Environment 保护状态没有在 INT-FND-01 中读取或更改。合并前必须由操作人员读回并确认 Main 的 required checks、集成分支保护和 release ref 限制。

## 手动 Release 合同

`wtk-release.yml` 只接受 `workflow_dispatch`，输入为一个固定环境选项和一个完整 40 字符 source SHA：

- `wtk-staging` 只能从 `refs/heads/integration` 执行。
- `wtk-production` 只能从 `refs/heads/main` 执行。
- 输入 SHA 必须等于该次 dispatch SHA，也必须等于 release 校验时远程分支的当前 tip；短 SHA、陈旧 SHA、其他分支、PR/push 事件、未知环境或分支变化都会被拒绝。
- Dispatch 工作流只 checkout 自身触发 ref 的 SHA，不按用户输入 checkout 任意代码。
- Release job 引用相应的 GitHub Environment，并有固定串行组 `wtk-release-wtk-staging` / `wtk-release-wtk-production`；队列采用 `queue: max`、不取消运行中的 job。该 GitHub job 锁只覆盖 workflow job 的执行时间。
- Release job 的 GitHub 权限限于 `contents: read`、`actions: read`，供读取分支、Actions run 和 provenance artifact。它不读取 Cloudflare secret。

Release gate 必须找到同一仓库、相同分支和精确 SHA 的 `push` 验证 run，并确认其 conclusion 为 `success`、五个指定 check 均成功。PR run、部分 job、失败或取消的 run、其他 SHA 和不存在的 artifact 均不满足条件。

`wtk-release-provenance-<run_attempt>` artifact 是经过验证的**元数据**，包含 repository、workflow、run ID/attempt、event、ref、source SHA，以及根 `wrangler.jsonc`、`package-lock.json` 和所有 tracked `drizzle/` 文件的 SHA-256 摘要。Release gate 从该 run 下载 artifact，并对当前精确 checkout 重新计算摘要。此 artifact 不是构建后的 Worker 产物，不代表环境绑定正确，也不能证明云端部署版本；当前 release workflow 不构建或部署 Worker。artifact 保留 14 天，超过保留期时必须重新运行同一 SHA 的完整验证。

## 环境与资源 allowlist

| 环境 | Worker / URL | D1 | 状态与限制 |
| --- | --- | --- | --- |
| Production | `three-kingdoms` / `https://three-kingdoms.dai-jinge.workers.dev` | `three-kingdoms-db` / `3151997a-f69e-4a45-ab51-9e4fd062aeb3` / `drizzle` | 当前 Main 配置中存在；本次只验证仓库文件，不代表 live Worker/D1 已读回。当前 Main 根配置没有 Bot DO、Queue 或 Bot enable flags。 |
| Shared Staging（预期） | `three-kingdoms-ai-staging` / `https://three-kingdoms-ai-staging.dai-jinge.workers.dev` | `three-kingdoms-ai-staging-db` / `62616495-59ea-4a9c-b669-2d3267a83cab` / `drizzle` | 计划建议复用现有 AI Staging。此 target 是代码内 allowlist/计划值；Main 当前没有该 named environment，资源绑定和 ledger 尚未由操作人员读回，不能视为已配置或可用。 |

Production D1 ID 不得用于 Staging，Staging D1/Worker 不得用于 Production。拒绝 UX3 staging 的 Worker/D1，以及 sentinel D1 ID `00000000-0000-0000-0000-000000000000`。环境 descriptor 必须完整匹配 allowlist；不允许仅按 Worker 名称推断 D1 安全。

Release 环境需要由操作人员在 INT-FND-02 设置并独立读回：`wtk-staging` 仅允许 `integration`，`wtk-production` 仅允许 `main`；配置所需 reviewer/保护规则及各自独立的最低权限凭证。验证、PR、fork 和普通 push 不得取得 Cloudflare 凭证。不得创建 repository-wide token fallback。

## Migration 与审批边界

每个验证 artifact 绑定根配置、lockfile 和完整 tracked migration manifest。Release gate 还要求对应受保护 GitHub Environment 提供 `WTK_APPROVED_MIGRATION_MANIFEST_SHA`，且该值与 artifact 的 migration manifest SHA 完全一致；缺失、陈旧或不匹配时 fail closed。

该摘要只证明源文件身份，不批准 SQL，也不解决 AI/UX3 重复 migration、Production 当前已应用 ledger、部分 schema、backup/restore 或旧版本兼容。上述设计属于 INT-FND-02 / INT-02/05 的人工读回及独立授权范围。不得在本任务中生成/应用 remote migration、修改历史 SQL、创建资源或声称 migration 已获批准。当前 Main 的 production target 是旧游戏配置，不能据此声称已配置 Bot runtime。

## Staging reservation 与启用条件

固定 concurrency group 可阻止同一发布合同下同时运行多个 release-gate job，但不能锁住多小时人工测试，也不能约束未使用相同 group 的旧 workflow。GPP 必须按 candidate SHA 保留唯一 Staging 窗口，并记录 reservation owner、开始/结束时间、测试版本和取消条件。新 candidate 不得 last-push-wins 覆盖尚未结束的人工验收；CI job 锁结束不等于测试 reservation 结束。

在任何 PR push、Main merge 或实际 release 前，必须由 GPP 与操作人员完成并读回：

1. Cloudflare Git integration、旧 workflow、手动 token、已排队/运行中的部署的 lockout 状态；Main、`ux-v2`、AI、UX3 旧部署路径不会绕过集中 gate。当前 AI D86 工作与 UX3 Draw Journey 由各自 Manager 管理，本任务不更改其 branch/workflow/design/handover。
2. GitHub 分支保护、Environment branch/ref 限制、审批人、只读验证 token 与独立 Staging/Production 凭证边界。
3. Worker 版本和 source provenance、D1 ID/schema/实际 migration ledger、DO/Queue/DLQ、活跃 room、rollback 目标、资源额度及成本。只记录脱敏 metadata，不采集 secrets 或玩家数据。
4. 对应环境的正式 target config、已审 migration manifest、审批 SHA、备份/恢复点和兼容性证明。Main 当前没有 Bot runtime，Staging named environment 也未在 Main 配置。
5. FND-01 精确 SHA 的 PR-push gate。即使离线 CI 全绿，也不授权 push、合并、workflow_dispatch、资源操作或部署。

任何后续实际 Cloudflare mutation 都需要另一个明确授权任务、对应 protected Environment 人工审批、精确 SHA 成功验证、target/migration preflight 和回滚方案。当前 `MUTATION_PATHS_ENABLED` 固定为 `false`，release workflow 无 Wrangler deploy、remote migration、Cloudflare action 或 Cloudflare credentials。Metadata gate 通过只表示合同字段满足，不表示发布、环境就绪、游戏集成完成或人工验收。

## INT-FND-01 当前证据边界

- 已准备：Main 验证-only workflow、metadata-only release gate、离线合同 guard/tests 和本文档。
- 仓库基线：计划提交 `16f336f7d8080589ea3ebabc302607792df3580e`；相对 `67d6942d10b882f6a9b1debfd42ee8e689dfe838` 仅增加 `INTEGRATION_PLAN.md`。
- Live 未验证：Cloudflare Worker/D1/DO/Queue 现状、GitHub Environment/ref protection、branch protection、实际 migration ledger、当前运行中的部署与 production source SHA。
- 尚未授权：F0 operator readback、任何 cloud write、workflow dispatch、PR push/merge、FND-02 activation、后续跨分支集成。
