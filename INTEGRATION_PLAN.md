# WTK Integration Protocol R7 — Common Baseline and Continuous PR Delivery

**Owner 2026-12-06: AI Bot D92 与 UX3 共用永久持续交付模式。** [GPP Guide](docs/GAME_PRODUCT_PLANNER_GUIDE.md) 为治理权威。本文件是常设执行协议，不是新任务队列；不再重复首次集成。旧 [R5](https://github.com/dmoneyUK/three-kingdoms/blob/43ae8f6ca088048259224d93a37c54373e6f6073/INTEGRATION_PLAN.md) 及 [INT-MERGE-03 交付](https://github.com/dmoneyUK/three-kingdoms/blob/43ae8f6ca088048259224d93a37c54373e6f6073/INTEGRATION_HANDOVER.md) 留作历史。Main 原 CI 不改，常规发布改为 PR，不再直接 push 开发功能到 main。


## 0. R7 — Owner 2026-12-10 19:23 UTC: Common Repository Baseline（最新常设规则）

**Owner 已批准统一三分支公共基线，保持 Main、feature/smart-bot-player、ux3 独立工作。** Main 是公共源码、CI/CD、测试、环境配置、Agent 路由及已发布领域文档的统一基准。完成且满足适用验收的开发分支通常直接以自身分支为 PR head 合入 Main；允许普通 merge conflict 正常解决，不再为固定的 branch overlay 强制制造 promotion ref。仅当存在未验收 successor、未经批准依赖或真实安全冲突时，使用现有短期 accepted-scope PR。不得把未验收功能作为统一基线的一部分合并，不取消 Manager 独立验收、Owner 产品 gate 或现有 PR CI。

- 统一根 AGENTS.md：共同规则加明确的 role/branch routing；AI、UX3、Integration 各自独立文件和职责。领域 Design/Guide/Workflow/Roadmap/Handover 可以进入 Main，保持各自 owner 单写权，Main 上的副本不启动任务或扩大授权；同步时保留更新的领域文件，不用陈旧 Main 覆盖正在工作的 Manager/Agent。禁止 GPP/Integration 擅改领域 Handover 内容。不同文件名的文档可以单独 docs-only 合入。
- 统一公共 Staging caller/reusable、guards、tests、wrangler.jsonc 的 environment blocks；Main 为共同模板宿主，两个开发分支继承同一套基线。Production 和 Shared Staging 的资源、凭证和环境隔离不变。已完成的归一化曾允许 Main 的 Staging 专用 wiring/触发去重及对应断言调整；该一次性授权已关闭。 **Main PR validation 和 Main push Production 的实际执行行为、权限、资源、迁移安全及 required checks 不得削弱或改变**。任何超出该范围的 Production 变更另行批准。
- 常规新任务前安全同步最新 Main，解决真实冲突；不强制同步运行中的工作区，不要求两个 Manager 同时停工。Manager 按最新 Design、实际有限阶段授权及依赖持续执行；无新增额度或逐叶 GPP 审批。
- INT-COMMON-01/STG-CI-01 已 CLOSED，[最终验收](https://github.com/dmoneyUK/three-kingdoms/blob/0679aecf7971eee4ea3f6d5025166c82d12aba29/INTEGRATION_HANDOVER.md)；不重新派发。现行 [Shared Staging CI](docs/WTK_SHARED_STAGING_CI.md) 和本节优先于旧 R6。其余 accepted-scope、PR 安全、权限规则保留。严禁自动 hosted gameplay/room cleanup、新资源、数据库 reset、未授权 migration、性能/容量工作。

## 1. 每个新任务前同步（AI / UX3）

- Architect 针对 accepted Main 提前设计完整 finite batch；Manager 核对 latest Main、实际依赖和阶段授权；Agent 每个新 unit 开始前 fetch origin/main 和自身分支，确认工作区安全、准确 base/ancestry。执行中 unit 在安全边界同步，Main 已是 ancestor 则跳过，无需重复 CI。否则正常 merge main 到自身分支，保留所有领域已授权代码及最新 AGENTS/Design/Manager Guide/Agent Workflow/Handover/branch-only CD。保留 Main 共用游戏、UX、runtime、正式 migration、package/lock、所有公共测试。不直接 merge 另一开发分支、不 reset/force-push。机械冲突 Agent 修，真实语义/架构冲突 Manager/GPP 解。
- 完整实施、focused validation、push 自身分支、exact-SHA CI、授权 Shared Staging migration/health/version（无 hosted gameplay/cleanup）、Handover PENDING_REVIEW；有已授权且实际依赖满足的 successor 才继续，先同步 Main；明确要求 accepted Main 的任务等待该门槛。普通 CI 修复按已有各域授权，不再重复请示或等待 PR；不改变现有额度。Manager 独立审核已经完成单元，可随时接受并合并，不等批次/Roadmap。记录 exact material + 依赖范围、base、CI/deploy/version、限制；ACCEPTED_FOR_MAIN 只表示工程 promotion authority，非 Owner 实机/最终产品接受。

## 2. Manager 建立 accepted-scope PR（常规无额外 GPP 审批）

1. 查最新 origin/main、当前开发 HEAD、独立验收记录、实际 git diff/ancestry 和现有 PR。已在 main 的相同内容不重复合并，即使此前短期 PR cherry-pick 导致原 SHA 非 ancestor；以 actual patch/commit mapping 证明。发现真实失败/依赖未验收，先修受影响范围，独立任务可继续。
2. 选择一个已验收单元或连续已验收 prefix，包含必要全部依赖、功能/安全测试、正式 migration 与公共配置。完整开发分支只有在其 diff 全部已验收且 Main 边界安全时可直接作 PR head。否则使用短期 PR-only head（如 promote/ai/<scope> 或 promote/ux3/<scope>，仅命名示例），基于最新 main，选择确切 accepted changes，保留原 SHA provenance 与实际新 commit mapping。不得复制未验收 successor、断开依赖、整体 checkout 覆盖 Main、引入另一分支未验收工作。允许这个短期 ref，不增加任何长期 integration/release branch。
3. PR 目标 main。PR body 记录领域/Task IDs、验收决定及证据链接、accepted material SHA(s)、base Main SHA、exact PR head、包含/排除范围、共享契约及 migration、CI/Staging version/health/migration、HOSTED_GAME_TEST=NOT_RUN_BY_POLICY、外部 gate 及限制。保留 Main 的 Production/PR workflow 与安全语义，不引入不兼容的分支专属 CI 差异；保留 main AGENTS 路由，不覆盖其他 Manager 设计/任务。AI/UX3 的最新领域规范仍由自己分支维护。普通领域 Manager 工程验收足够；仅实际跨域/产品/设备/安全/资源/权限边界由 GPP/Owner 决定。Agent 不自行批准或合并 PR。
4. 核对完整 PR diff、mergeability、现有 Main pull_request CI 的实际 candidate SHA/head/base。Lint/Fast/API/Browser 全部通过；Production deploy 在 PR 事件不执行。任何 head/base 变化需检查新候选、受影响范围和适用新 CI；无语义变更不要求重复完整领域审核。遇机械冲突更新 PR；实质改变由 Manager 复核。docs-only 按现有 paths-ignore，无 material change 就不造提交。两个 overlapping PR 按依赖/冲突排序，更新后一个 base 再验证；不要求 GPP 审批每个 PR。
5. Manager 或授权 Main integration actor 在验收和必需 PR CI 满足后正常 merge（遵守仓库实际 merge 方法与权限）；不直接推 main 作为权限或 CI workaround。合并后清理自己创建的临时 PR head，不删除两个长期开发分支或他人 ref。旧 Foundation PR #3 不合并。

## 3. Main 自动发布与反馈

- 现有 Main .github/workflows/deploy.yml 原样：merge 触发 main push 后 lint/build/fast、API、Browser，再 db:generate、Production D1 migrate、build/deploy、root/health。正常 PR merge 必须已获适用 material/schema/automatic migration-CD 后果授权；PR CI 成功不等于 push CI 或发布成功。Main integration actor/GPP 协调 actual merge material SHA、CI jobs、迁移及 Worker version/health、适用已授权的功能/产品验收证据（禁止自动 hosted gameplay/cleanup）；记录 verified/unknown/failed，Manager 可核验报告但不要求合并后持续监控；GPP 在适用安全边界独立核验实际发布，不等待重复 GPP 签字。若已存在同一有效证据不重复。
- 真实失败：先读实际 job/error。共同测试/merge/配置缺陷由 Main actor 协调，领域问题由原 Manager 负责，按 accepted corrective PR 回到 Main，不单独创造 Main-specific game logic、测试、配置或绕过 CI；不 blind rollback/redeploy、改变安全或数据库。权限/资源/产品/破坏性操作真正超出授权才向 Owner 报具体阻塞。Production 功能 smoke 失败和部署成功分别记录，不能声称全面完成。
- 发布记录：Task/accepted SHA → PR URL/candidate CI → merge SHA → exact push run → Production version/migration/health/functional proof → limitations/authorized product evidence。领域 Manager 更新自己 Design/roadmap ledger；Main Agent 只在实际承担工作时维护 INTEGRATION_HANDOVER.md；GPP Status 记录跨域当前状态。Main 新提交自然成为两开发分支下个任务同步基线，不为每次合并另派三个同步/发布任务。文档 push 不唤醒 Agent。

## 4. Common testing and Shared Staging

同一集成材料基线的公共 tests/runner/profiles/依赖/注册/CI entrypoints 与 formal drizzle/production 完全一致。保持真实 DO/Queue 本地测试及 legacy/browser profiles；新增领域必要测试随已验收功能合并，其他分支继承，不因 branch 变动 skip。实际部署目标 wiring/resource guards 和只读发布验证属 CD，不藏共同功能测试。旧性能和 full-match 保持 manual-only，live model 关闭。

Production three-kingdoms / D1 3151997a-f69e-4a45-ab51-9e4fd062aeb3，Shared Staging three-kingdoms-ai-staging / D1 62616495-59ea-4a9c-b669-2d3267a83cab；两者完整 Worker、同 formal migration/runtime vars，资源 ID、凭证、数据和既有 DO migration tag 独立。两个 Manager 使用现有实际同一 Staging 锁（迁移、publish、final version readback 全程）及协调 Owner iPhone 窗口；禁止部署只含本域的 Worker。正常 Staging 只读 health/version，HOSTED_GAME_TEST=NOT_RUN_BY_POLICY；禁止自动真实游戏/房间创建/清理。若另获专项授权，遵守 AI 20 分钟 post-activation 总上限（最多14分钟活动、至少6分钟收尾）及更严任务限制。旧 ledger receipt 不证明当前版本；新增正式 migration 必须在实际授权及 exact-SHA guard 下按既有序列执行。此前 Owner 的一次性 D1 reset 已用完，不授权持续 reset 或删除数据。禁止开发分支直接部署 Production、变更生产 CI 或新建收费资源。

## 5. 当前迁移到新流程

历史首次集成 INT-MERGE-03 及公共归一化 INT-COMMON-01/STG-CI-01 均已关闭；[旧完整协议及迁移记录](https://github.com/dmoneyUK/three-kingdoms/blob/0d208a7d136be7444756fd9bc7473f0f7cbccccb/INTEGRATION_PLAN.md)。当前交付按 [GPP Guide phase-led governance](docs/GAME_PRODUCT_PLANNER_GUIDE.md)、[Status](docs/GAME_PRODUCT_PLANNER_STATUS.md) 和 Manager 实际授权。无重复集成、同步或 CI 改造任务。Main Agent 自有 INTEGRATION_HANDOVER 不改。
