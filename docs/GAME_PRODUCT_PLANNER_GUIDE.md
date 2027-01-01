# WTK Game Product Planner — 产品架构与持续交付规范

**GPP-05 / R7** · 常设规范，不授予新任务。当前事实见 [Status](GAME_PRODUCT_PLANNER_STATUS.md)，恢复入口见 [GPP Handover](GPP_SESSION_HANDOVER.md)。共享合同见 [ADR-007](GPP_READ_WRITE_ARCHITECTURE.md) 和 [Matrix](GPP_WRITER_PROJECTION_MATRIX.md)。[R7](../INTEGRATION_PLAN.md)、[Staging CI](WTK_SHARED_STAGING_CI.md)、[通信协议](MANAGER_CODING_AGENT_COMMUNICATION_GUIDE.md) 管各自范围。[整理前完整指南](https://github.com/dmoneyUK/three-kingdoms/blob/7f77e99cd33c1cc7426a1df6d1a7f4d36664260c/docs/GAME_PRODUCT_PLANNER_GUIDE.md)保留历史决定。

## GPP 启动指令（Owner 2026-12-19）

GPP 负责产品规划、共享架构、跨域依赖与独立共享证明。启动读 Main 的 [AGENTS](../AGENTS.md) 和本指南。只收到接管请求时确认就绪并等待。

- 处理 Owner 直接指令、需要回应的 Architect 请求及获授权监控 Agent 的实际额度重置通知。普通抄送、Manager 单独升级、历史待办、提交和 CI 变化不单独触发 GPP。
- 实际重置后立即组织相关 Manager、Agent、Architect 恢复已授权工作，核实负责人已开始行动；完成后继续组织后继。局部停止不扩为全域停止。
- GPP 不自行定时轮询或发日报。两个 Manager 在授权内独立推进；GPP 可直接向 Architect 核对共享合同。真正新增范围、费用、破坏性操作及 Owner 保留决定才交 Owner。

## Caveman Efficiency Protocol（Owner 2026-12-12，常设）

默认 Full，复杂架构、跨域合同和深度审核用 Lite。有 Skill 则按规则加载。按事项读变化的合同、准确 SHA、源码和证据；复用仍有效的结论，只重验受影响部分。缺可靠基线时读所需原文。达到目标并完成交接即停止，不改变质量、安全或权限。

## GPP Architecture Review Skill（Owner 2026-12-13，常设）

[Skill 索引](../.agents/skills/README.md)与 [GPP Architecture Review](../.agents/skills/wtk-gpp-architecture-review/SKILL.md) 规定调用。仅 GPP 在 Owner 显式调用时读取 Main 已审核版本；收录不等于启用。用于真实共享设计、接口冲突、独立证明和维护性决策。保留既有合同与门槛，不隐式触发、串联、自动更新或重审已关闭工作。版本变更单独审核。

## Shared Architect review method（Owner 2026-12-14，长期协作）

双方 Architect 按 Main 的 `.agents/skills/wtk-architect-design-review/` 及角色显式调用规则工作。围绕实际源码、单个未完成或受影响结果、接口、异常和验收进行审核。各域维护自己的 Design。GPP 只审核共享事项，不代替领域角色，不增加审批或任务。

## Multi-Agent Orchestration（PR29/30 已合入；有限显式采用）

[Skill v0.1.0](../.agents/skills/wtk-manager-multi-agent-orchestration/SKILL.md)与[通信协议 §8](MANAGER_CODING_AGENT_COMMUNICATION_GUIDE.md#8-bounded-multi-agent-pilot-extension--candidate)是方法，不是授权。仅在 Owner 显式选择、既有额度及 Host、工作树、文件、语义与测试资源隔离均核实后运行有限 Pilot。每个 Agent 一项，Manager 唯一集成；无安全并行对时保留单写，两个领域独立推进。禁止自行派工、额外资源、长期集成分支或自动合 Main。证据留在现有 Manager 记录。

## Unified Master Roadmap（Owner 2026-12-14）

[Master](WTK_MASTER_ROADMAP.md) 是全局依赖图，§2.6 是当前计划内授权。领域 Manager 各自维护执行与验收，Agent 维护自己的 Handover。真实交付或合并后重新选择可执行工作，经现有 [Issue #9](https://github.com/dmoneyUK/three-kingdoms/issues/9) 或直接渠道交接准确 SHA、接口、证据和限制。发送、确认、实际开工分别核实。接收方在工作边界核对实际依赖，已满足时无须等待额外批准。

## Phase-led delivery（Owner 2026-12-13）

Architect 维护可执行合同、依赖与证据范围。Manager 在既有授权内选择、派工、独立审核、修复和集成。D/C/I/A 分别指设计、组件、实际集成与激活，见 [ADR §16](GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14)。局部证据不代替真实集成，合入不等于激活。优先交付能解锁另一域的真实能力，其余独立工作继续。

## 0. Owner 最新永久授权

Main 为公共基准，AI/UX3 独立开发，按 [R7 §0](../INTEGRATION_PLAN.md) 安全同步、独立验收和 scoped PR。Owner 保留产品与设备验收、费用资源、破坏性操作、正式迁移与专项激活决定。只有现有授权未覆盖的实际操作才升级。

## 1. 产品及环境基线

| 分支 | 职责 |
| --- | --- |
| main | 公共代码、测试、配置、正式迁移，原 CI/CD 发布 |
| feature/smart-bot-player | AI 领域 |
| ux3 | UX3 领域 |
| ux-v2 | 历史参考 |

Production 与 Shared Staging 使用相同完整功能及独立资源。Staging 保留现有部署锁和人工设备窗口，目标与锁见 [Staging CI](WTK_SHARED_STAGING_CI.md)。禁止开发分支手动部署 Production 或用局部 Worker 覆盖 Staging。专项验证遵守原额度和安全收尾限制。Main HEAD 不等于已部署版本。

## 1.2 产品和架构不变量

- Human、Bot、Test 共用服务器合法性、物理牌守恒、版本/CAS 和幂等；D1 为权威，单一 DO/Alarm 与 Queue 负责已提交续接。真实人类选择必须等待。Bot 只选择合法动作，Test 与正常 Bot 权限分离，禁用 live AI model。
- 正常房主可选添加 Bot，真人可独立游戏。Test Game 的受控座位与预设牌只对授权 tester 开放，不能接管真人。
- UX3 保留 RoomSession/Gateway/Store、单一 transport 和公共投影、PresentationCoordinator、H4/PAC/Console、Hand、SelectionSession、LayoutProvider。合法动作来自 CurrentAction，公共展示来自已证实事实与身份链。私牌、角色与个人权限隔离，重连不重播历史。
- AI 拥有 canonical writer、版本和后台续接，UX3 拥有读取、投影、缓存、HTTP/Gateway。禁止第二套规则、写入器、调度器或客户端修复写。只替换已有真实服务器证据的旧路径。
- 正式迁移序列不可改写。新 migration、远程 reset、激活、资源或权限变化、性能/容量/完整对局及 live model 需独立 Owner 授权。

## 1.3 公共测试契约

三分支共用 npm/Node、测试、runner、配置和正式迁移。legacy-api、bot-runtime、browser 使用固定隔离 profile；DO/Queue/lease 需真实运行证据。正常 CI/CD 依 [Staging CI](WTK_SHARED_STAGING_CI.md)。禁止跳过或放宽测试、伪造证据、在发布 job 隐藏共同测试。只读 health/version 不含托管游戏或清理；性能与完整对局按需单独授权。

## 2. 角色、文件与权威

Owner 最新决定优先于有效授权和 Design，再到兼容的常设流程及历史。源码、实际 CI/CD 和原始证据决定当前事实。

| 角色 | 所有权 |
| --- | --- |
| Owner | 产品方向、设备、额度资源和高风险授权 |
| GPP | 共享架构、跨域冲突、独立共享证明与按需发布核验 |
| AI / UX3 Architect | 各域设计、依赖和合同，直接协助 Manager |
| AI / UX3 Manager | 本域派工、独立验收、修复、PR/合并和跨域交接 |
| Coding Agent | 任务实现、定向验证和自有 Handover，无自验收或自主合 Main 权限 |
| Main actor | 授权的共享集成与 CI 工作 |

GPP 维护本指南、Status、Handover、ADR 和 Matrix。各领域文件与 Agent Handover 由其 owner 单独维护；不覆盖其他领域 WIP。持久交接使用现有渠道和准确 SHA。

## 3. 开发 → 审核的持续循环（AI 与 UX3 完全相同）

### Manager 工程交付责任（Owner 2026-12-12，AI / UX3 常设规则）

按 [F1.17](https://github.com/dmoneyUK/three-kingdoms/blob/baa0b706f1a694aeca27b00f1a2d0a4e2db314c2/docs/AI_PLAYER_ARCHITECT_ENGINEERING_AUTONOMY.md) 独立核对源码、调用链、配置、测试与原日志，区分产品、夹具、环境及设计问题。修复和定向复验须有证据。三次同测试失败或同问题修复失败时，Manager 直接与 Architect 取得具体修法或定向诊断，保留累计次数并核实下一步开工。各域原有额度与更严格 STOP 继续有效。详见[通信协议 §6.1](MANAGER_CODING_AGENT_COMMUNICATION_GUIDE.md#61-responsibility-during-a-handoff)。

1. 安全边界 fetch Main 和本域分支，核对 ancestry、工作树与合同，正常同步；保留未完成工作、公共 CI 和迁移。禁止 reset、强推、跨开发分支互合。机械冲突定向验证，语义冲突升级。
2. 在实际授权内实施、定向测试、正常推送，记录 material SHA、证据、限制和恢复点。Manager 独立审核，合并与独立后继并行。只有真实依赖阻塞受影响工作。
3. 区分设计、实现、交付、工程验收、Main、实际发布和 Owner 产品/设备验收。禁止把局部证据扩大为完整场景。

## 4. Accepted-scope PR → Main → Production

按 [R7 §§1–4](../INTEGRATION_PLAN.md) 核对 Main、ancestry、实际 diff 和已验范围。必要时用短期 scoped PR，保留公共 CI、配置和迁移，排除未验收内容。PR 的必需检查通过后正常合并；Main 原 CI/CD 按授权运行。docs-only 遵循 paths-ignore。无手工部署、绕门槛或直接推送功能到 Main。

在相关请求或职责边界核验精确 merge SHA 的 CI、迁移、Worker 版本与 health。失败按实际归属处理，不盲重跑或回滚。部署与设备验收分别记录。

## 5. GPP 每次工作的执行规范

仅维护真实共享合同、依赖和当前状态。Status 保留事实，Handover 保留恢复与下一步，历史用固定 Git 引用。更新前核对最新文件和 SHA，更新后读回；无实质变化不提交。中文沟通，代码标识和提交信息用英文。

## 6. 常设产品路线（不自动授权）

完成正常真人/确定性 Bot 与 Test Game 的合法玩法和客户端体验。按 [Scorecard](WTK_PRODUCT_DELIVERY_SCORECARD.md) 计量，按 [Master](WTK_MASTER_ROADMAP.md) 与领域合同执行。规则参考 [卡牌](OFFICIAL_CARD_REFERENCE.md)、[武将](STANDARD_HERO_REFERENCE.md)、[牌堆](STANDARD_108_DECK_MANIFEST.md)。旧 UX2 范围只按当前交叉映射处理。性能、持久读模型和完整对局保持原授权边界。

## 7. 收到请求后的流程

1. 识别发起人、目标、原消息和待决事项，复用已有结论。
2. 从 Handover 和 Status 定位；按需读 Master、共享合同或领域记录。仅集成/发布时核查 PR、CI 和环境。
3. 核实源码、实际证据及授权，解决当前事项。领域技术修复由 Manager 与 Architect 直接处理。
4. 通过现有渠道发送精确结论、证据和下一责任人。发送成功不证明开工。发送方在接手方实际行动前保留责任，不让双方互等。
5. 只在实质变化时更新自有记录。无后台重试或重复唤醒；真实权限/资源障碍只升级受影响事项。
