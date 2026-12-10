# GPP-ADR-007 — Canonical Write / Versioned Read Architecture

**决定日期：2026-12-10。状态：架构方向及职责 APPROVED；UX3 WP1 协调许可 APPROVED；后续共享协议的具体实施、migration 与激活仍需有界设计释放。**  
权威：本决定与 [GPP-04](GAME_PRODUCT_PLANNER_GUIDE.md)、[R6](../INTEGRATION_PLAN.md)、最新 [Shared Staging CI](WTK_SHARED_STAGING_CI.md) 一起使用；替代历史 ADR-005 中 GET-02 的 AI 归属及两份新设计中待 GPP 确认的职责。性能/容量/完整对局专项 HOLD，禁止自动真实线上游戏/清理，不变更 Main CI、Cloudflare 资源或权限。不是新的 Agent 执行额度，也不重置历史任务。Manager 在自身 Design 中正式释放具体已批准范围，GPP 不覆盖其 Handover。

## 1. 已核查依据与当前状态

- UX3 [D22.65 / UX3-READ-01](https://github.com/dmoneyUK/three-kingdoms/blob/91304004695a8b76512eff19522511f2227ab189/docs/UX3_DESIGN.md) 91304004695a8b76512eff19522511f2227ab189，PLAN_FOR_REVIEW，WP1–WP6。
- AI [D102/D102.1/D102.2](https://github.com/dmoneyUK/three-kingdoms/blob/899bf11486bd17ba91e61bd0603dbb097dd8e3e0/docs/AI_PLAYER_DESIGN.md) 899bf11486bd17ba91e61bd0603dbb097dd8e3e0，PLAN_FOR_REVIEW，D102 尚未执行。D102.2 禁止强制历史事故复现或 baseline red run；只保留有界确定性本地回归。
- Main 8ac424c5138b22b8a4d05e1c24d445c988044bcb（读取时），最近设计引用 released material 55c249f8c2891216681b2caf83add23a9da0d024 / PR #7。UX3 旧 Agent Handover 仍显示 T4–T5 STOP，Manager Design 已记录 Owner 接受及 PR7 发布；不是新任务执行证据。AI Handover D101-A 已有本地验证及后续源码工作，D101-B resolving checkpoint 恢复仍需跨域协调（issue #8），D100 独立审核状态不重置。刷新最新 HEAD/CI/状态再释放具体单元。
- 独立读取 UX3 reviewed source 2253d0bf2fe7eb32d508e270d24d74815a2aeeb2：route.ts L1052–1077 actionRevisionFor 包含全玩家手牌/skill/pending digest；L8919–8965 effective viewer 与私有 submission 读取；L9287–9340 getRoomCore 仍在认证 GET 执行四个 checkpoint recovery；L15157–15265 GET/POST 共用 authenticatedBotRoomIdentity 且 genuine Bot/status/namespace 决定 guard；L10180–10248 botControllerSnapshot(true) 有现有 timer/checkpoint advancement 且依赖 Bot 模式；Gateway L365–402 在 status 检查前 json()。这些事实支持两设计的方向，也说明不能立即移除 GET/客户端推进或启用 304。此次是跨域设计审核，不是全 writer inventory、D1 原子性实测或性能认证。

## 2. 所有权与单一权威

- UX3 Manager / Agent：GET-02 read architecture 正式从 AI 转移，与 NET-01 合并为 UX3-READ-01；GET auth/read、consistent Snapshot Reader、public/private projection、L1 read model、viewer HTTP validator、Gateway/Store/网络恢复。GET-02 不再作为 AI 独立任务，SCALE/GP/performance 不因此释放。
- AI Manager / Agent：D102 scheduler、DO/Queue、timer/continuation、canonical mutation/recovery、D101-B checkpoint 的 canonical write/恢复实现（仍需明确其独立现有任务授权）。AI 是后续共享 atomic write protocol **唯一 material 实施 owner**，包括 GPP 批准的 schema/migration、revision 更新、permit/seal、现有 wrapper 迁移与完整 writer porting；不是独立拥有 schema 决策。UX3 提供 projection dependency inventory、读取契约及测试，审核实际共享 diff，不另写 wrapper/迁移/规则。
- GPP：唯一共享契约、canonical writer inventory、revision dependency matrix、D1 schema/migration、HTTP/privacy、timeout authority、跨分支 PR 顺序与激活兼容设计。Owner 保留产品语义改变、预算/资源、破坏性操作和明确外部验收。普通领域实现仍由其 Manager 验收，无额外常规中间 gate。
- Canonical state D1 唯一事实；Reader/Projection/cache 不写 canonical、不产生 scheduler wake（WP1 的原有显式 compatibility continuation 例外，WP5 后移除）。一个 canonical classifier、一套规则、一个 per-room server scheduler；禁止独立 UX scheduler、client-poll repair、全局 cron、两个 commit wrappers 或两套 schema 分叉。读模型是派生数据，cache miss/error 不重复执行命令。

## 3. UX3 WP1 — 允许先行，精确共享源码边界

**GPP 批准 D22.65 WP1-A/B 的现有有界范围；无需等待 D102 全部完成。** UX3 Manager 可直接将 WP1 从 prepared 转为其正式有限批次并按现有额度执行，不需再次取得 GPP 架构批准。当前决定不自动启动 Agent，也不把 WP2–6 变成执行授权。开始前正常 fetch/sync latest main，保留两边工作。

| 共享文件/符号 | UX3 WP1 | AI/D102/D101-B |
| --- | --- | --- |
| app/api/rooms/route.ts: GET、getRoomCore、authenticatedBotRoomIdentity GET 部分 | 仅 request-local auth/read evidence、GET-only adapter、read orchestration；保留现有 guard 和恢复调用顺序、错误合同 | checkpoint 语义、mutation guard 契约；不在 WP1 中独立重写 GET/read adapter |
| roomState / loadRoomReadSnapshot / buildRoomProjection | UX3 唯一实现 owner；保留 POST response adapter、compact Bot null path、诊断/observer/audit、现有 visibility/CurrentAction | 提供写入/新 checkpoint 输出契约；不另实现 read projection，不重写 Bot compact response |
| actionRevisionFor、canonical legality、postRoomCore、commitCanonicalResponse、causalRoomStateWrite、commitTurnBoundary、advance*、db()、botControllerSnapshot / classifier | 保持语义和实现；只调用既有恢复函数及投影 helper，不修改 bodies 或 trusted POST | AI mutation/continuation owner；GPP 协调公共语义变更 |
| authenticatedBotRoomIdentity POST、trusted nested Bot principal/cache | 不改变；若提取 GET helper 需保持 POST 函数路径/错误/身份契约等价 | AI owner，preserve trusted boundary |
| app/api/private-response-window-store.ts、shared-response-commit.ts | 仅读 helper/parser reuse，禁止写入/settlement 变更 | AI 按统一 writer map 维护 submission/claim/atomic settlement |
| worker/bot-*、worker/index.ts、db/schema.ts、drizzle/production | 不修改 | AI 后续有界实施；共享 schema/commit 前置 GPP 设计 |
| room-command-gateway / Store / HTTP schema | WP1 不改 wire；后续 UX WP4 | AI 保留 canonical command fence，不新增竞争 transport |

WP1 不得引入 schema、ETag、revision、持久化缓存、L1 激活、调度或 gameplay 变更。可以在 route 内拆读函数，必要时新增 read-snapshot.ts；不能整体移动 route 或复制 canonical Row/Parser 定义。GET code normalization/legacy no-token/invalid-token public fallback、explicit viewer mismatch 403、audit/trace/observer、namespace missing fail-closed 与 local harness、genuine Bot guard 均保留。尤其不能将“member token 有效”与“requested viewer 被授权”合并为同一布尔并改变恢复条件；现有 GET guard 与 recovery membership predicate 分开保留，不能让未授权 viewer 引起新增写入。对实际 checkpoint 兼容路径保留四个调用及其现有异常/短路合同，运行后废弃旧 snapshot，重新读取 room UUID/code/auth/有效 viewer；不能依据 stale snapshot 投影。不得删除现有 client advance_timers watchers。

Reader 与 projector 分离：同一真实 D1 batch 读取 room/players/有效 scope 的 active-window submissions，证明事务一致性和恶意/无效 pending 的安全解析；若无法证明，保留原兼容读取路径，不声称 coherent snapshot。Overlay 仅非 canonical legality 的 presence/Runtime。Projector 无 db/guard/scheduling；共享/Negation 私有 row 存在语义、controlled seats、all-Bot controller-only、H4/PAC/event IDs、legalActions、expiry 与旧 DTO 不变；POST 返回写后 fresh snapshot。显式无效 viewer 不得发布或缓存私有投影。按 D22.65 §3 WP1 的原有测试范围进行 focused local D1/API/fixture、full common CI 与只读 Staging health/version，无 hosted gameplay。记录 query statements/round trips 的确定性测试计数，不做性能 benchmark。不以旧事故复现作为前置。

并行：AI 继续原已授权独立 D101-A 和非冲突工作；D102 仍为规划，允许 Manager/GPP 做共享 inventory/契约及独立 diagnostics 设计。D102 的独立 scheduler/diagnostic material 后续按原审批释放，不必因 UX WP1 阻塞；不能在 WP1 正编辑的 GET/roomState/auth/read symbols 上同时写入。WP1 accepted-scope PR 优先合入 Main（完整必要测试/依赖），AI 在下一 safe unit sync 后以其为公共 route 基线，再开始重叠 writer/guard/read-boundary patch；如果实际 D101-B/其他已授权安全修复先到且不涉及读边界，可以先合其精确 scope 并让 UX WP1 更新基线，不中断在途工作。出现实际语义冲突由两 Manager/GPP 依据 exact diff 协调；不直接互 merge 开发 HEAD、不额外强制每个普通 PR 审批。

## 4. 一个原子协议，三个不同 revision

**唯一共享依赖矩阵：** [GPP_WRITER_PROJECTION_MATRIX.md](GPP_WRITER_PROJECTION_MATRIX.md) v0.3（GPP baseline / DRAFT_FOR_JOINT_SIGNOFF）。已合并 UX PD01–16 与 AI CWI01–18，补充 W19–21、A01–09 原子边界及首轮实际调用点。以该文件维护字段/写入映射；Issue #9 仅审查讨论。未完成逐调用点覆盖和具体 SQL/schema/rollout 签定，不释放 D102；UX WP1 独立推进。



1. Action Revision：保留现有 command legality/CAS/idempotency 语义和 wire compatibility；不改作 cache 版本，不用 ETag 替代 command fence。
2. Scheduling Revision：internal monotonic room UUID-scoped；涵盖所有影响下一合法 actor、eligibility、server timer/checkpoint/closure 的 canonical dependencies；DO 用于 covered revision/唤醒 proof。
3. Projection Revision：internal monotonic room UUID-scoped；涵盖全部实际 viewer-core representation dependencies（room, players, hero/role, hand, deck/discard/HP/equipment/skill, pending/causal/log, member/controller grant, both independent submission tables, lifecycle）。Scheduling 与 Projection 可在同一 transaction 同时变化，也可只变化其受影响者；不是两个独立 commit，也不要求 counter 相等。可保守多失效，不可漏 invalidation；失败 CAS/rollback 不递增；明确 no-op 的处理及真实 progress 不由递增次数推断。Presence/Runtime overlays 独立，只要不影响 canonical legality 或 core 字段；不能以表名 blanket 排除。
4. 统一 writer inventory：AI D102 WP1 负责收集全写入调用（包括 nested Bot/Human/legacy GET/server continuation, admission/hero, both submission writers, direct Worker SQL, shared-response marker, checkpoint/turn/lifecycle/test presets），UX 提供读依赖、两 Manager 与 GPP 共同维护一份矩阵（file/function, table/column, atomic group/CAS, scheduling/projection impact, protocol mode, owner, tests）。必须覆盖 pure-human/test rooms；SQL literal count 不是完成证据。
5. D102 WP3/4 的 **typed canonical batch + prearmed DO intent + D1 register/seal** 为选定设计方向：原子 transaction 内确认 exact permit/room identity 和 domain CAS、执行必要 effects/commit proof、同批更新两个受影响的 marker；任何必需 CAS/effect/marker 失败整批 rollback。不另建 UX commit wrapper 或 SQL regex-based rewrite，不使用 JS commit 后检查代替原子性。DO 在 grant 前持久化 intent/wake，expiry/finish 必须 definitive seal；commit-before-seal 可见，seal-before-commit 拒绝；无 finally 也不能遗失有效后续工作。已选方案仍需证明当前 D1.batch 的 CHECK/changes()/rollback/serialization、绑定顺序、同房间并发、lost ACK、sealed floor/ABA/上限、原有 shared-response guard 的实际组合。精确 schema/table naming、列/索引、typed writer API、permit admission 与 pure-human scope、migration/rollout 由 GPP 根据统一 inventory 签定后才实施；目前不批准直接把 D102 混合/All-Bot-only bot_mutation_room SQL 原样作为全房间 schema。全房间统一 canonical writer，允许明确 typed policy 区分需要 permit 的房间/写入，不能有两个 writer 或通过 guard=null 绕过 protected mode。
6. 只维护正式 drizzle/production additive migration 序列，由 AI 单一实施、GPP 协调，UX 等 Main 已接受共同协议再使用；任何实际 migration/激活按现有授权/PR/CI。旧 mode/未知 version/混合旧 writer 不得使用 revision cache 或声称 protected quiescence。先证明所有 writer 覆盖和完全兼容的 worker/DO/queue cutover，再对明确 admission mode 启用（建议 new rooms first、旧房间 legacy 自然结束）；旧 writer 不能访问已保护房间，旧 active room 不能被强制转换/重置。回滚不能绕过新保护或丢弃 marker/permit。实际资源成本/配额或生产风险另由 Owner 决定。

## 5. HTTP / ETag / 动态时间 / 隐私：确认设计合同

- 赞成 UX WP4 opt-in versioned GET；默认 legacy GET/POST DTO、command fence 与 diagnostics 行为不变。认证和有效 viewer authorization 每次在当前一致 snapshot/重新验证后完成，先于 hit/304；匿名/invalid-token legacy public fallback 不自动改为 403，但不得进入 private conditional path。明确 requested viewer 无权依然按原 403；授权撤销、controlled seat set 变化、room code reuse/new UUID 必须失效。Audit/trace/observer 与 privileged/compact context 独立，不使用普通 conditional cache。
- ETag 不暴露 internal Scheduling/Projection Revision，不由完整 canonical/hidden state/raw token 派生。采用当前已授权 viewer-visible **完整 negotiated stable representation**（含可见 dynamic overlay、timed eligibility）确定性序列化的 digest，加 opaque room UUID/scope/schema/mode domain separation；不允许把原始私有 state、credential、cross-viewer choice 作为输入公开或记录。强 ETag 仅实际 representation bytes 相同；否则明确弱等价规范。遵循合法有界 If-None-Match 解析及适用 GET comparison，wildcard/错误或未协商请求不能绕过 auth，未匹配或无可信 body 返回 fresh 200；不宣称内部 revision 不变等于 304。认证后的 200/304/error 使用 private/no-store，禁止 CDN/public response cache。内部 L1 key 必须精确 roomUUID/revision/viewer/auth visibility scope/schema/mode；公共 cache 仅实际证明跨 viewer 等价的 safe derived facts，raw state request-only，绝不共享完整 player/currentAction/PV2/timeline。
- 隐私限度：现有 actionRevisionFor 已包含全玩家手牌等私有派生 digest，legacy command DTO 存在变化信号。本阶段保留现有 fence/可见信号，不承诺 strict hidden-activity indistinguishability；新 validator/cache 不得扩大现有可观察信息、暴露内部 counter 或他人提交内容。未来 opaque command fence 改造为独立 GPP/Owner 安全设计，不能在 WP1 或 WP4 偷换 CAS。新增隐私等价/不同 viewer、token revoke、own submission without room-row update、旧 room/seat reuse 测试。
- serverNow 从 negotiated stable body 移至明确的时间 header，在 200 和 304 均提供，Gateway 在合法同 scope response 上更新独立 clock metadata/offset，不改写缓存 snapshot、不重播动画。绝对 deadline 仍为权威；时间本身不触发 core invalidation；可见 presence（90s 现有边界）、Bot status、timed private participant proof expiry（inclusive eligibleUntil）、可见 controller/role changes 必须影响实际 ETag 或返回 fresh body，即使 Projection Revision 不变。不得将 legacy privateStealResult/transfer revealUntil 当作同一时效规则；保持原语义，未能安全拆分则保守重建。精确 header name/格式、clock fallback、ETag 序列化版本与错误状态测试由 UX Manager 在 WP4 前提出并经 GPP 一次共享 wire review，未批准前不改 wire。
- 唯一 ETag owner 为 Gateway；memory-only, bound to accepted body + roomUUID/effective viewer/session epoch/generation/mode。304 在 JSON parse/response.ok 前处理，匹配当前 body/validator 才成功，不发布新 core、不重播 causal/H4/animation；无 body/stale session/forced rejoin/write barrier/diagnostics 一次 unconditional fresh，不能循环。POST wrapper ETag 默认不复用，写后 resync；不能把 opaque ETag 排序。控制切换/token retire/room change 清除旧 validator。保留本地 Browser/Fast/API/Runtime 与真实隐私 regression。

## 6. Pure Human、Mixed、Test Game 都由服务器拥有已提交的自动推进

GPP 确认产品目标：服务器是所有 game modes 的 **canonical autonomous continuation** owner，与房间是否有 genuine Bot 无关。真正的玩家选择仍由真人/授权 test controller 执行；Bot 才可由 Bot policy 决策。不能把 pure Human 伪装为 Bot 房间、创建虚假 Bot Work 或以 BOT_DEMO flag 决定是否有服务器推进。AI Manager 扩展现有单房间 DO/Queue continuation ownership 设计（可以保留现有资源/class 名称，不新增 scheduler/cron/服务），统一 classifier 与 canonical resolver；UX 不负责实施 scheduler。

| continuation | 目标 authority |
| --- | --- |
| Shared response / Negation | 已有 server deadline、合法 all-submitted early settlement、claimed lease；保留既有合法顺序与 CAS |
| discard_turn_handoff / harvest.completeAt / positive dying deadline | 已有 canonical settlement/expiry timer；不是任意 player-choice deadline |
| defeat/recovery/turn_end checkpoint、已批准 post-Judgment checkpoint | 即时/既有持久 checkpoint 恢复，exact identity、no duplicate effect |
| Ordinary response / trigger / mandatory choice / unarmed zero | 保留现有 human decision 与 display countdown；不从 timestamp 推断 auto-pass/decline/target；新增默认行为、arming point 或规则须 Owner 明确批准 |
| Genuine Bot action | 原有合法 Bot Work，独立 serverContinuation 同时存在时由同一 scheduler 按实际合法时序处理 |
| True human wait / terminal | 真正无 autonomous continuation、无未关闭写入且无合法待办才 idle/terminal；无循环唤醒 |

D102 当前 proposal 初期 mixed/All-Bot-only 及 botControllerSnapshot 的限制 **不足以证明 pure Human 已覆盖**。AI Manager 要把纯真人及普通 Test Player 房间的准入、无 Bot 的 exact continuation ticket/lease、生命周期、bounded wake、旧协议兼容、资源影响纳入共享设计，GPP 协调精确 release；不在本次自动启用或新建真实资源。No polling after last required input 的实际 local D1/DO/Queue tests 必须分别覆盖纯真人、混合、授权测试模式与真 human wait；不要求真实线上测试或长对局复现。D101-B canonical checkpoint 可独立按既有协调完成，projection 仅展示 resolving/no duplicate action、无私有 payload；未获其实施授权不伪造已修复。
UX WP5 只有在每个现有 GET/advance_timers/Worker checkpoint 的真实 replacement owner、exact mode、部署兼容和 regression 已验收后才能移除该 compatibility path；必须通过 Main 同步 D102 accepted material。未覆盖的模式/旧房间保留旧 recovery，不能一刀切。纯 GET 不推进、不修复、不触发 DO/Queue，即使 cache miss；真正 player command/合法 timer arming 的所有权按经批准的表保留。D102 的结构缺陷不是已证实的 1102 历史根因，本工作不承诺修复 CPU 超限。

## 7. 执行顺序与验收

| 顺序 | Owner | 状态 / 交付 |
| --- | --- | --- |
| 1 | UX3 | WP1-A/B 架构许可已确认，Manager 可立即释放有限批次；优先 accepted scope Main，原 CI/CD 不变 |
| 并行 | AI | 现有 D101 非冲突工作保持原授权；D102 WP1 inventory/diagnostics 与 WP2 timer 设计按现有审批释放，不要求等待 UX 全部 Roadmap；D102 仍 PLAN_FOR_REVIEW，不因本决定启动未释放代码 |
| 2 | GPP + AI + UX3 | 单一 writer/dependency matrix、D1 atomic proof/permit/pure-human policy、schema/rollout 具体设计；一次共享审批 |
| 3 | AI | 后续经释放的 D102 shared write/revision/migration implementation，唯一作者；UX 参与 read dependency/privacy regression review；安全兼容的完整 accepted slices 进入 Main，不激活未完成 protected mode |
| 4 | UX3 | WP2 消费同一 revision/snapshot contract，WP3 bounded L1（无 D1 persistent），WP4 approved wire/overlay；Manager 逐批释放、已接受依赖经 Main 同步，允许不依赖 D102 最终闭环的 slice 先行 |
| 5 | AI + UX3 | D102 continuation/closure including pure Human 测试与模式 rollout，UX WP5 移除已替换 compatibility；WP6 integrated evidence，双方 Manager 验收，GPP 共享契约审核 |
| 后续决策 | GPP + Owner | D1 persistent Read Model 不批准实施；仅在 L1 确定性 work-count、正确性、isolate/heap/eviction 证据和获准的成本评估后选择是否需要持久化、retention、额外 migration/resources |

L1 方向批准，不代表 WP3 代码立即释放。D22.65 proposed 64 entries / 4 MiB serialized cap 仅候选，须 bounded entries/bytes/in-flight keys、safe cache failure/fallback、old result cannot overwrite new、auth isolation；不当作实际 heap/cross-isolate guarantee。不得将 D1 derived cache write 混入 canonical protocol；若未来批准，由独立受限 derived writer 写安全投影、条件版本更新、清理与成本契约，不能现在新增表或后台 fan-out。
统一接受条件：精确 material SHA、正常本地 focused tests 与统一 CI（含本地 Browser），Shared Staging only health/version、HOSTED_GAME_TEST=NOT_RUN_BY_POLICY、Main 原 CI/CD 和 accepted-scope PR 不变。确定性 local counters/atomic regression 是正确性证据，不是 CPU benchmark；不要求历史事故复现。明确技术接受、Owner 实机接受、Production release、CPU 事故根因分别记录。当前只修改 GPP 管理 Markdown，不执行代码、测试、部署或 migration，不编辑两个领域 Design/Handover；Manager 按本文自行更新其文件并释放有界 WP1。


## 8. GPP shared interface and review boundary — 2026-12-10 session recovery

**APPROVED SHARED DESIGN BOUNDARY / NOT MATERIAL RELEASE.** Read with Matrix §9 and the role/evidence correction in [GPP_SESSION_HANDOVER.md](GPP_SESSION_HANDOVER.md). This section consolidates the existing joint decisions and defines their interface/acceptance boundary; it does not approve the v0.6–v0.8 literal SQL, DDL, operation registry, numeric permit limits, clock timeout or game-rule proposals. AI D102 and UX WP2–6 remain unreleased. D100/D101 independent existing authority continues. Managers own the implementation design, including actual per-operation coverage and local proofs.

| Shared seam | Binding interface and invariant | Owner / independent evidence |
| --- | --- | --- |
| Canonical mutation → read | One canonical D1 truth and typed writer; exact room instance, authority and action fence. Successful effect, proof and affected Scheduling/Projection revisions atomic; failed/no-effect writes cannot publish false progress. Unknown dependency classified conservatively. Action Revision remains command authority. | AI implements; UX supplies existing PD dependencies. Manager evidence must cover atomicity, negative paths, invalidation and bypass prevention; GPP reviews cross-domain coverage and contracts. |
| Canonical mutation → scheduler | Persisted autonomous obligation survives process/client failure; exact durable admission, definitive seal and completion/coverage evidence before healthy idle. Expiry alone cannot prove closure. One server continuation owner for Pure Human, Mixed, ordinary Test and All-Bot; actual human choice remains a wait, no fabricated Bot Work/default choice. | AI designs permit, durable wake, recovery and scheduler; demonstrate lost ACK/crash, replay/concurrency and mode boundaries using real local Worker/D1/DO/Queue evidence as applicable. |
| Read → projection/cache | Current authenticated room-instance/protocol/P/grant fence; readers never infer write success or expose private checkpoint. No optimized read of unknown/invalid protected state. Separate stable viewer-safe representation and dynamic overlay, revalidate scope each request. Legacy path remains while compatibility recovery is needed. | UX owns snapshot/reader/HTTP, AI owns revision supply. Use Matrix §9.2 explicit viewer and bounded read design; no second writer, shared cache of private data or persistent D1 read model. |
| HTTP → session | Existing Matrix §9.2 negotiated v1 headers and weak visible-representation validator direction remain. 304 only for current authorized equivalent representation; fresh clock independent of accepted body, no JSON parsing/replay; invalid scope/sample retires or safely resyncs, never substitutes client clock for negotiated authority. | UX designs exact consumers, transport and retirement. AI does not implement client validator. Review header/clock/instance compatibility and existing legacy fallback before release. |
| Deployment → activation | Shared writer/schema compatibility precedes dependent protected reads. Distinguish deployed inactive capability from activated room protocol; old/in-flight writers must not bypass protected writes, safe rollback must not downgrade protected rooms. Legacy recovery removed only for paths with accepted all-mode server replacement. | AI proposes migration/activation/rollback, UX proposes dependent read rollout. GPP reviews shared compatibility and dependency order; ordinary engineering acceptance remains Manager-owned. |

### Review and dependency order (not a Coding Agent batch)

1. Existing D100/D101: continue within original authority. Do not tie ordinary domain correction to the D102 design process. Use accepted Main source as the future foundation baseline, not an unaccepted moving branch tip.
2. AI Manager's next safe design checkpoint: reuse D102.5–7 and Issue #9 (no repeated inventory); reconcile only actual post-sync/D101 writer changes, select an implementable bounded shared foundation proposal (atomic writer/revisions/permit/schema and compatibility), and identify exact interface inputs/outputs, proof obligations, unsupported paths, activation and rollback. Detailed SQL/operation registry, numeric parameters and test implementation belong to that Manager, not GPP. The earlier GPP literal drafts are optional review inputs, not requirements.
3. UX Manager's PD/clock/header/instance audit is already delivered. Do not request it again. Once the foundation proposal is available, review only the actual read interface and compatibility/dependency delta against existing WP2–4 design. Define which safe bounded increments depend on which accepted Main capability; no premature cache/ETag or competing schema.
4. GPP adjudicates actual shared interface contradictions, approves the common contract and dependency sequence on concrete Manager evidence; no routine duplicate gate. Manager then releases only a finite eligible implementation scope under existing Owner authority. Shared foundation accepted into Main before dependent protected read activation; independent no-conflict work may proceed only under its existing authorization. WP5 retires legacy continuation path-by-path after actual replacement proof across applicable modes; WP6 follows its existing dependencies.

**Review disposition now:** read-side family/clock audit already accepted as design input; AI D102.7 is substantial draft coverage, not WRITER_COMPLETE. Neither is a released material task. The specific next shared dependency is a Manager-owned bounded foundation proposal reconciled with the accepted post-D101 baseline, not another GPP per-operation appendix. No new execution allowance, schema change, hosted gameplay/cleanup, performance or persistent read-model work. GPP has not run local WTK tests or independently proved the proposed SQL.
