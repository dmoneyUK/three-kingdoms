# WTK Shared Staging CI — 统一开发分支验证及部署契约

**STG-CI-01 CLOSED（随 INT-COMMON-01 验收）/ 常设安全契约。** Owner 2026-12-07 R3: AI/UX3 同一 CI/CD，保留本地 Browser/Fast/API/Runtime，禁止自动真实线上游戏/房间创建及清理，Main PR/push Production 行为不变。R7 统一公共基线优先于旧 R3 分支专属/固定模板宿主方案。当前无 CI 改造任务。[Integration final acceptance @0679aecf](https://github.com/dmoneyUK/three-kingdoms/blob/0679aecf7971eee4ea3f6d5025166c82d12aba29/INTEGRATION_HANDOVER.md)；[完整历史实施与旧任务授权](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/docs/WTK_SHARED_STAGING_CI.md)。此文不授予新的 CI 修改、远程迁移/部署、资源/权限或执行额度。适用 [GPP Guide](GAME_PRODUCT_PLANNER_GUIDE.md)、[R7](../INTEGRATION_PLAN.md)。

## 1. 当前实现与权威

Main 公共 [.github/workflows/staging-ci.yml](../.github/workflows/staging-ci.yml) caller（实际 blob 18d9f96e）与 [staging-ci-reusable.yml](../.github/workflows/staging-ci-reusable.yml)（实际 blob fe271a9f）由两开发分支继承，共同模板 @main，实际 run 记录 resolved template/source SHA。现行 caller 对 feature/smart-bot-player、ux3 push 触发，Markdown-only paths-ignore；Main PR 验证仍由原 Main workflow。以当前 tracked workflow、实际 job/guard 和 R7 为准，不能按旧 R3 实施任务重构/重复派发。每次变更前验证实际源与适用授权；任何 CI、权限、资源调整须独立 Owner 授权及指定 Integration/GPP 协调。

## 2. 唯一标准流水线

| Job（统一名称） | 内容 | 触发范围 | 写 Cloudflare |
| --- | --- | --- | --- |
| staging-lint-fast | npm ci、全规则 ESLint、默认 Production build（本地测试基准）、npm run test:fast | 两分支实际 Staging run | 否 |
| staging-api | npm ci、默认 Production build、npm run test:api，保留 legacy-api 与 bot-runtime 真实本地 D1/DO/Queue profiles | 两分支实际 Staging run | 否 |
| staging-config | ai-staging build、生成目标校验、部署/迁移安全脚本 Node 测试和 dry-run（本地、无凭证） | 两分支实际 Staging run | 否 |
| staging-browser | 保留现有本地 Chromium/Playwright Browser Smoke，使用统一 local Worker profile | 两分支实际 Staging run | 否 |
| staging-publish | 上述四个 gate 全绿，持有统一环境锁及授权，按 §4 迁移/部署/版本与只读 Health 检查 | 仅授权开发分支 push 或经明确授权的重跑 | 仅 Shared Staging |

相同源代码、依赖、Node 版本、环境、测试注册、规则、资源 guard、重试策略和 timeouts 使用同一规范。保留当前 API runner 的串行 shard 与注册完整性检查、真正 runtime 测试、已声明 manual-only 性能/完整对局文件。新领域功能可增加正常测试，但不能独立改变 common profile。使用统一 full-rule ESLint，完整文件/规则覆盖（含 GameRoom），不得关闭 React Compiler 规则。采用 Node 22.13.0 + npm ci + lockfile，不修改依赖。普通测试失败按现有 Manager 额度和日志处理，不扩大 timeout/删断言/skip 来过关。

**禁止自动真实线上游戏测试：** 不运行 scripts/run-ai-staging-hosted-smoke.mjs、scripts/initialize-ai-staging-hosted-smoke-evidence.mjs、scripts/close-ai-staging-smoke-room.mjs 或任何等价的线上房间创建、加入、开局、武将选择、出牌、Bot 调度、游戏写操作及对应测试房间清理；删除 Require successful smoke and verified normal room closure 等依赖上述步骤的 gate，不以 no-op 或假 PASS 替代。允许 curl/HTTP GET /api/health、首页及只读 build/version metadata 检查，不允许改用其他脚本间接执行真实游戏。保留本地 Playwright Browser Smoke（必须使用本地 Worker/隔离资源，不得指向远程 URL）、本地 Fast/API/Runtime/组件测试及全部已有测试源码与 npm scripts。真实设备验收规则不变；不自动启动额外真实线上游戏测试，今后如需此类测试须 Owner 新授权。旧 Hosted Smoke 失败或遗留房间不得伪造为通过或自动删除，另由 GPP 协调安全处置。

## 3. 单一实现，避免 Main 受影响

共同模板及 guard/test/config 由 Main 统一，不分支复制部署实现或另建 CI 平台。caller checkout 实际候选 source SHA，模板记录实际 resolved SHA；验证 caller/ref/event/current source，不能用自由输入替换 Worker/D1/Queue/命令/环境。仅经审核的固定 guard/orchestration 可用凭证；游戏源码、测试、migration 从候选 checkout。部署步骤最小权限并保持 Staging/Production 隔离。不得因分支同步复活旧 AI/UX3 自动 hosted/cleanup 或重复 CI/部署。保留 Main 原 PR/push Production 语义、required checks、资源/权限/migration、安全与 Browser 验证。R7 accepted-scope PR 仅排除未验收或不兼容的真实分支差异，不强制额外 promotion ref。共同 CI 不能由任一领域 Manager/Agent 独立修改、re-pin、绕过。

## 4. 同一 Staging 部署事务

1. Gate：验证 caller 为授权 feature/smart-bot-player 或 ux3，确切 SHA 的四个 job 成功，最新 main material ancestry、当前分支 material、授权候选未过期。PR/fork/review/任意 ref/main 不进入部署。只允许当前任务授权的候选。文档-only 不触发 material CI。两分支固定同一环境锁，等待人工保留窗口结束，不取消正在 mutation 的 run。
2. Build：CLOUDFLARE_ENV=ai-staging，dist/server/wrangler.json。固定 Worker three-kingdoms-ai-staging、URL https://three-kingdoms-ai-staging.dai-jinge.workers.dev、DB three-kingdoms-ai-staging-db / 62616495-59ea-4a9c-b669-2d3267a83cab、DB binding、BOT_PROGRESS_DO/BotProgressAlarm（aip-bot-progress-v1）、BOT_CONTINUATIONS、three-kingdoms-ai-staging-bot-progress 与其 DLQ，drizzle/production。校验生成配置实际路径、无额外 binding/route/cron、无 Production ID 3151997a-f69e-4a45-ab51-9e4fd062aeb3、无 external DO/共享资源、无 sentinel；维持当前已批准 flags（live AI false、正常 Bot true、其他测试/诊断按最新批准值），不由 CI 自选。采用两个现有 guard 的强约束并集，统一维护一份配置合同。dry-run。
3. Baseline：锁内读回当前实际 Worker version/tag/100% traffic、migration ledger，记录机器可读本次 run receipt；部署前重新核对实际 version 与 receipt、candidate SHA/main material。人工保留窗口优先，若只存在历史 smoke 失败/closure 未验证记录，不阻塞代码改造、push 或本地/Actions CI；Owner 2026-12-09 21:01 UTC 明确授权：即使存在未结束的 lobby/playing 房间，Staging 仍允许正常部署；不得查询房间状态作为部署前置条件，不得因房间数或房间状态阻塞发布，不得自动清理房间。明确人工保留窗口、独立资源/权限/迁移风险仍按既有规则处理。既往 smoke 功能失败不能自动归类为当前部署失败，也不能自动宣称已修复；不得盲目覆盖，不用硬编码 Handover 标记作为持续运行授权。未知真实状态不判成功。
4. Migration：两个分支采用完全相同的 canonical ledger policy。先 read-only verify-canonical-prefix。完全相等则 NOOP；只有已审查、当前任务明确包含的 append-only canonical migration 且确认现有两个分支兼容、获现有明确 Staging migration 权限且 WTK_STAGING_MIGRATION_AUTHORIZATION_SHA 等于该 run 的 exact material source SHA 时，在锁内对唯一 staging D1 apply 一次并复核 exact ledger；否则 pending/不兼容/未知 prefix 统一 BLOCKED，GPP 协调授权，绝不自动 reset/rebuild/删除表/修改已执行文件或触及 Production。保留原脚本纯验证入口，禁止用重建入口替代。普通无 migration 的任务不得产生远程 schema 写入。
5. Publish：exact candidate、同一构建来源及 config，统一 tag 格式（branch/run/attempt/SHA）、部署一次。校验 Wrangler deployment/version/100% traffic、HTTP health/root 与可用的 build marker，分别记录 CI/部署/功能状态。不得以 HTTP 200 代替版本证明。
6. Post-deploy：仅执行无游戏写入的 HTTP GET /api/health、首页、build marker、Wrangler deployment/version/100% traffic 读回；最终版本必须与本次部署一致。上传脱敏 JSON 和必要日志，不含私有状态或凭证。不运行 Hosted Game Smoke、测试房间初始化/创建/关闭/清理、对应验收 gate。取消本次 CI 对 hosted game 的强制依赖，不将其降级为 continue-on-error 或后台运行。旧流程的证据与脚本保留，历史遗留安全处置另行授权。
7. 输出独立结果：VALIDATION、CONFIG、MIGRATION（NOOP/APPLIED/BLOCKED）、DEPLOY、HEALTH、FINAL_VERSION；记录 source SHA、Main baseline、template SHA、Actions run/job、version ID、迁移摘要及首次失败点。明确 HOSTED_GAME_TEST=NOT_RUN_BY_POLICY（不是 PASS），不再要求 CLEANUP 本次证据。部署/健康成功不等于真实游戏功能已线上验证；不改旧失败结果，不自动做性能修复、游戏规则修改或回滚。

## 5. 已关闭任务及历史证据

STG-CI-01 R3 已完成，不再执行旧 §5.1–5.4 或使用其一次性初始/修复额度。[原任务及验收合同](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/docs/WTK_SHARED_STAGING_CI.md#5-当前唯一执行任务--stg-ci-01-r3--released)；[最终验收记录](https://github.com/dmoneyUK/three-kingdoms/blob/0679aecf7971eee4ea3f6d5025166c82d12aba29/INTEGRATION_HANDOVER.md)。当前操作以实际授权、正常 CI/CD 与上方常设契约为准；已解决的 exact-SHA migration BLOCKED 不重跑，实际 pending/不兼容或未授权则保持 fail closed。GPP Status/Handover 保存当前发布事实。
