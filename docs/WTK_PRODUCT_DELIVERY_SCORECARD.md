# WTK 产品交付清单与进度

**R22 · 2027-01-01 · 基线 Main 48d4a7fd**

本清单衡量现有 Master 路线图的独立交付结果。原 53 个 AI 和 19 个 UX 技术项仍作为设计与执行合同，不再用其整项关闭数代表产品进度。清单把已交付的有限行为和剩余范围分开，技术项映射见文末。

## 计分规则

- 每个结果满分 1 分。整项完成数只统计本行范围经独立审核、对应 PR 合入 Main 且适用 PR CI 通过的结果。固定场景覆盖分另按下方表格计算。已合入不代表所有游戏模式或生产开关已启用。
- 推进中、待修复、待前置、待授权不计整项完成。覆盖分只计已经合入且满足固定场景范围的证据，候选和测试次数不计分。
- 每个合并的功能 PR 在对应行记录链接、实际覆盖和剩余范围。修复或回归若未新增验收范围，记录质量改善并记 0 新分。一个 PR 可支持多行，但同一行为只计一次。
- 每项只归一个主责领域。跨域成果由主责计一次，协作 PR 作为同一项证据。后续范围必须排除已计分路径。
- 整项完成率以 38 个结果为分母。覆盖率也以 38 分为满分，每行内固定场景等权，已覆盖场景数除以该行场景数得到该行覆盖分。领域满分分别为 AI 27 分、UX 11 分。两种比例都不代表剩余工时或风险。
- 确认合并、范围变更或阻塞变化时更新状态、证据与阻塞。例行检查只读取本清单。范围变更需列出旧项、新项、原因和分母变化，并保留旧版本。不得为了涨分拆项或删掉未完成项。
- 发布和实际启用单独记录。Main 自动 CI/CD、迁移、环境开关和 Owner 设备验收按各自授权核实。缺少这些证据时不得宣称上线或设备通过。
- 本清单是测量与优先顺序的视图。领域设计、授权、派工和安全门槛仍由 Master、领域合同及 Manager 管理。清单不释放新任务、迁移、Bot 或生产权限。

## 当前分数

| 主责 | 整项完成 | 整项完成率 | 固定场景覆盖分 | 覆盖率 |
| --- | ---: | ---: | ---: | ---: |
| AI Player | 9/27 | 33.3% | 16.1667/27 | 59.9% |
| UX3 | 4/11 | 36.4% | 5.4167/11 | 49.2% |
| **合计** | **13/38** | **34.2%** | **21.5833/38** | **56.8%** |

R3 核对 #172、#176、#180、#181、#184 及对应 UX 合并。AI-15 的普通装备离手、锦囊使用与伤害触发路径由 #140、#180 覆盖，按本行范围关闭。AI-10 的三个普通选牌/借刀场景已有 #129、#176、#184，目标装备离手触发和嵌套组合仍保留。AI-18 的超限弃牌交接由 #172 覆盖，#181 的普通回合结束不覆盖回合结束触发。其余组合、权限与上线边界按对应行继续。#175、#179、#190、#192 增加了客户端限定续读、隔离及完成画面证据，尚未关闭 UX 固定场景组。

R1 的 31.6% 是整项完成率。R2 新增覆盖率，展示整项尚未关闭时已经交付的固定玩家场景。39.0% 包含计量口径变化，不能当作本次新增交付量。原 38 个结果和整项完成条件保持不变。[#143](https://github.com/dmoneyUK/three-kingdoms/pull/143) 的真实观星牌序覆盖 AI-11 的牌序场景，增加 1/3 分。其余技能组和客户端整组范围仍未完成。该 PR 的无关 C07/D64 检查由 Owner 对精确 head 单次豁免，原观星用例在 CI 通过；[#147](https://github.com/dmoneyUK/three-kingdoms/pull/147) 的客户端检查通过。场景表只用于测量，不创建任务、测试或发布授权。

R4 核对 [#200](https://github.com/dmoneyUK/three-kingdoms/pull/200) 的普通 Human/Test 护驾请求、响应和有/无胜者结算，AI-09 增加一个既定场景 1/3，整项仍开放。 [#199](https://github.com/dmoneyUK/three-kingdoms/pull/199) 增加铁骑、洛神、刚烈的受保护判定生产入口，其他适用判定后继与嵌套仍未整体覆盖。 [#202](https://github.com/dmoneyUK/three-kingdoms/pull/202) 与 [#203](https://github.com/dmoneyUK/three-kingdoms/pull/203) 分别补实体损失来源和借刀出杀因果凭据，未新增固定场景。#205 尚未合入，不计分。

R5 核对 Main 已合入且 PR 检查通过的行为。 [#205](https://github.com/dmoneyUK/three-kingdoms/pull/205) 的普通反间猜牌与转移使 AI-16 增加 1/3。甘夫人的回合开始弃牌、回复及谨慎接续已有证据，但 AI-16 的回合开始与回复后技能组仍包含未合入的桃园结义回复接续，暂不计该组。 [#212](https://github.com/dmoneyUK/three-kingdoms/pull/212) 覆盖普通回合边界技能结算后进入下一活座，AI-18 增加 1/2，嵌套后继仍开放。整项完成数不变。相对 R4，固定覆盖增加 0.8333 分，约 2.2 个百分点。

[#209](https://github.com/dmoneyUK/three-kingdoms/pull/209)、[#210](https://github.com/dmoneyUK/three-kingdoms/pull/210)、[#214](https://github.com/dmoneyUK/three-kingdoms/pull/214)、[#216](https://github.com/dmoneyUK/three-kingdoms/pull/216)、[#217](https://github.com/dmoneyUK/three-kingdoms/pull/217)、[#218](https://github.com/dmoneyUK/three-kingdoms/pull/218)、[#219](https://github.com/dmoneyUK/three-kingdoms/pull/219)、[#220](https://github.com/dmoneyUK/three-kingdoms/pull/220) 增加了武器、救援、判定和伤害技能的限定行为。 [#208](https://github.com/dmoneyUK/three-kingdoms/pull/208)、[#223](https://github.com/dmoneyUK/three-kingdoms/pull/223)、[#224](https://github.com/dmoneyUK/three-kingdoms/pull/224) 增加了对应的授权续读或时钟。上述范围仍不足以关闭其余固定场景组，记录证据但不重复加分。 [#222](https://github.com/dmoneyUK/three-kingdoms/pull/222) 和 [#225](https://github.com/dmoneyUK/three-kingdoms/pull/225) 分别是夹具修正和失败诊断，计零分。未合 PR 不计分。

R6 新增 [#226](https://github.com/dmoneyUK/three-kingdoms/pull/226) 的普通刚烈致濒死后救援或败亡接续。PR 检查通过，Main 的 Browser 检查失败且部署跳过。AI-13 的其他适用判定及嵌套、濒死后继组仍未全部覆盖，AI-17 的嵌套共享救援也未完成，本次不增加固定分。

R7 核对 [#221](https://github.com/dmoneyUK/three-kingdoms/pull/221) 已合入普通桃园结义回复及谨慎选择。结合 #205 的神智与谨慎和已交付的回合开始行为，AI-16 的回合开始与回复后技能组增加 1/3。手牌变化后的其他技能仍待完成。AI-16 现为 2/3，整体固定覆盖较 R6 增加 0.3333 分、约 0.9 个百分点。整项数未变。

R8 [#227](https://github.com/dmoneyUK/three-kingdoms/pull/227) 合入华雄受红色杀伤害后来源者回血或摸牌的授权续读。UX-08 的其他进行中写后刷新组仍未完整覆盖，固定分不变。其 Main 自动发布核对时运行中。

R9 [#233](https://github.com/dmoneyUK/three-kingdoms/pull/233) 增加吕蒙克己选择后的授权时钟与下一活座续读。UX-08 的其余游戏写后刷新组尚未完整覆盖，UX-03 已计分，本次无新增固定分。该 Main 的 [CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52815919264) 在 C07 超时后取消 API，部署跳过。

R10 [#232](https://github.com/dmoneyUK/three-kingdoms/pull/232) 增加陆逊打出桃园结义或无懈可击后的连营接续。嵌套来源的私有凭据和其余手牌变化后继仍开放。 [#235](https://github.com/dmoneyUK/three-kingdoms/pull/235) 调整 C07 观察读与测试竞态，计零产品分。当前固定分保持 21.5833/38，Main 自动流程核对时运行中。

R11 核对 [#242](https://github.com/dmoneyUK/three-kingdoms/pull/242) 的桃园结义回复公开结果与同实例时钟续读。该范围补充 UX-08 的写后恢复证据，其他适用场景尚未覆盖，固定分保持 4/6。[#241](https://github.com/dmoneyUK/three-kingdoms/pull/241) 将现有 API 测试分作业执行，保留必需汇总门槛，计零产品分。其精确头 CI 的 C07 通过，历史偶发超时根因仍未证实。两项均已合 Main，自动发布结果单独核实。

R12 核对 [#237](https://github.com/dmoneyUK/three-kingdoms/pull/237) 的普通刚烈非致死续读与 [#245](https://github.com/dmoneyUK/three-kingdoms/pull/245) 的黄盖自断后同实例授权续读及私牌到达。连同 #242、#213 补充既有 UX-07/08 场景，剩余技能和其他进行中路径尚未全部覆盖，固定分保持不变。[#231](https://github.com/dmoneyUK/three-kingdoms/pull/231) 仅增加 DrawTwo 展示失败诊断，历史根因未证实，计零产品分。#241、#237、#231、#245 的 Main 自动 CI/CD 已成功。#213、#240 的 Main 自动流程运行中或排队。#242 的旧 Main 流水线曾因 Deflection 测试夹具失败跳过部署，后续 Main 发布另行核实。

R13 核对 [#247](https://github.com/dmoneyUK/three-kingdoms/pull/247) 的刚烈致濒死后同实例授权续读与救回。真实 Worker/D1 见证覆盖他人用桃救回及恢复出牌，未覆盖败亡或挂载浏览器；UX-07/10 的其他场景仍开放，固定分不变。其 [Main 流程](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52902294783) 已成功。#213、#240 的 Main 自动 CI/CD 均成功。[#243](https://github.com/dmoneyUK/three-kingdoms/pull/243) 已合入 C07 失败时序证据，计零产品分，历史超时根因仍未证实。

R14 核对 [#249](https://github.com/dmoneyUK/three-kingdoms/pull/249) 的潘凤斧摸牌或体力代价及真实濒死续接，补 AI-14 的限定武器反应。其他伤害、转移、防止及嵌套范围仍开放，固定分不变。#249 的 [Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52905151688)、#221 的 [Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52805167176) 均成功。

R15 核对 [#251](https://github.com/dmoneyUK/three-kingdoms/pull/251) 的潘凤斧非致死摸牌私有到达、同实例时钟与恢复出牌。该限定范围已合入， [Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53040387744) 成功。UX-07/08 的其他适用路径仍开放，固定场景分不变。致濒死分支由 [#253](https://github.com/dmoneyUK/three-kingdoms/pull/253) 补充真实救援、恢复出牌与私牌到达；其 PR CI 已通过，Main 流程运行中。

R16 核对 [#252](https://github.com/dmoneyUK/three-kingdoms/pull/252) 的桃园结义或无懈可击付款来源读取，以及 [#256](https://github.com/dmoneyUK/three-kingdoms/pull/256) 的潘凤斧自损未获救援后的败亡与下一活座。#252 的 Main CI/CD 成功。#256 的 PR CI 全绿，Main 的 [bot API](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53076099013) 出现既有流离断言失败及 C07/D64 自动推进超时，部署跳过，AI Manager 处理原日志。[#258](https://github.com/dmoneyUK/three-kingdoms/pull/258) 仅补 C07 失败时的票据阶段耗时证据，根因仍未证实，计零产品分。其余场景及 UX 实际接入仍开放，固定分不变。

R17 核对 [#264](https://github.com/dmoneyUK/three-kingdoms/pull/264) 的潘凤斧未获救援败亡后同实例下一活座授权续读。真实 Worker/D1 见证通过，未覆盖挂载浏览器或同库重启。其 [Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53084409487) 全部成功，包含此前 #256 的代码；#256 原 CI 的流离断言与 C07 超时仍保留为失败记录，不能证明根因已修。#252 的 Second Wind 私有到牌与放弃后恢复因果尚待补齐。固定分不变。

R18 核对 [#255](https://github.com/dmoneyUK/three-kingdoms/pull/255) 奸雄取得实体杀、[#257](https://github.com/dmoneyUK/three-kingdoms/pull/257) 仁德给牌回血、[#259](https://github.com/dmoneyUK/three-kingdoms/pull/259) 主动给牌救治、[#263](https://github.com/dmoneyUK/three-kingdoms/pull/263) 结姻恢复与 [#267](https://github.com/dmoneyUK/three-kingdoms/pull/267) 连营付款根及恢复窗口的私有证明。[#267 的 Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53103663467) 已成功，包含上述源码；#263 原 Main 失败记录保留。其他主动技能、嵌套来源及对应 UX 接入仍开放，固定分不变。#262、#269 为测试诊断/夹具修正，计零产品分；#269 的 [Main CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53130115210) 运行中。

R19 核对 [#268](https://github.com/dmoneyUK/three-kingdoms/pull/268) 的华佗主动救治私牌到达与授权恢复，以及 [#273](https://github.com/dmoneyUK/three-kingdoms/pull/273) 的奸雄取牌或放弃后授权续读。两项 Main [#268](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53132489195)、[#273](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53134558920) 自动 CI/CD 均成功。UX-07/08 的其余技能、完整条件刷新与其余游戏路径仍开放，固定分不变。#272、#274 尚未合入，不计分。

R20 核对 [#272](https://github.com/dmoneyUK/three-kingdoms/pull/272) 普通貂蝉离间决斗、[#274](https://github.com/dmoneyUK/three-kingdoms/pull/274) 仁德授权续读及 [#276](https://github.com/dmoneyUK/three-kingdoms/pull/276) 结姻授权续读。AI-08 的其余主动技能及 UX-07/08 的其余场景仍开放，固定分不变。#272 的实际投影发现因果根与消费条件不一致，修复中，暂不将该链视为完整交付。[#274 Main CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53139052844) 因 C07 超时跳过部署；后继 [#276 Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53141726139) 已成功，包含 #274。 [#270](https://github.com/dmoneyUK/three-kingdoms/pull/270) 仅补 C07 失败证据，不计产品分。

R21 核对 [#279](https://github.com/dmoneyUK/three-kingdoms/pull/279) 洛神/鬼才判定与私牌续读，以及 [#280](https://github.com/dmoneyUK/three-kingdoms/pull/280) 反间选择与授权续读。UX-07/08 其余场景与 AI-16 其余手牌变化后继仍开放，固定分不变。#279 的 [Main CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53171274500) 有 C07 超时与贯石斧 Draw 失败，部署跳过；后继 [#280 Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53177136385) 已全部成功并部署，包含 #279。历史失败仍保留。

R22 核对 [#281](https://github.com/dmoneyUK/three-kingdoms/pull/281) 乐进回合结束时的装备选择与伤害来源、[#285](https://github.com/dmoneyUK/three-kingdoms/pull/285) 无装备非致死后的授权续读。两项的 [Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53205351348) 已成功。后续装备续读与致死救援仍在推进，完整嵌套范围开放。 [#284](https://github.com/dmoneyUK/three-kingdoms/pull/284) 修复包装 D1 批写的变更意图保护，未证明是 C07 根因；[#282](https://github.com/dmoneyUK/three-kingdoms/pull/282)、[#286](https://github.com/dmoneyUK/three-kingdoms/pull/286) 仅补失败诊断。固定场景组未关闭，分数不变。

## AI Player 主责

| 编号 | 交付结果与完成条件 | 状态 | 证据或下一步 |
| --- | --- | --- | --- |
| AI-01 | **可靠保存游戏状态**。受保护写入以当前版本和授权提交，失败不留下半笔状态。 | 已合入 | [#20](https://github.com/dmoneyUK/three-kingdoms/pull/20) [#21](https://github.com/dmoneyUK/three-kingdoms/pull/21) [#25](https://github.com/dmoneyUK/three-kingdoms/pull/25) |
| AI-02 | **建房、入座与准备**。合法创建、加入、准备及既有 Test 座位管理走受保护入口，房间成员保持一致。 | 已合入 | [#27](https://github.com/dmoneyUK/three-kingdoms/pull/27) [#31](https://github.com/dmoneyUK/three-kingdoms/pull/31) [#33](https://github.com/dmoneyUK/three-kingdoms/pull/33) |
| AI-03 | **选将、发牌与普通回合**。合法选将后发放实际手牌，普通摸牌和基础出牌使用现有受保护入口。 | 已合入 | [#36](https://github.com/dmoneyUK/three-kingdoms/pull/36) [#37](https://github.com/dmoneyUK/three-kingdoms/pull/37) [#44](https://github.com/dmoneyUK/three-kingdoms/pull/44) |
| AI-04 | **锦囊使用入口**。合法打出锦囊后，实体牌支付一次并进入对应的受保护结算入口。 | 已合入 | [#73](https://github.com/dmoneyUK/three-kingdoms/pull/73) |
| AI-05 | **陆逊激昂后的回合恢复**。Human/Test 陆逊使用最后一张装备后可发动或放弃激昂，服务器恢复实际出牌。 | 已合入 | [#95](https://github.com/dmoneyUK/three-kingdoms/pull/95) |
| AI-06 | **激将响应闭环**。选定 Human/Test 激将中，合法响应或出闪后结算一次，客户端显示当前回合与时钟。 | 已合入 | [#97](https://github.com/dmoneyUK/three-kingdoms/pull/97) [#99](https://github.com/dmoneyUK/three-kingdoms/pull/99) [#100](https://github.com/dmoneyUK/three-kingdoms/pull/100) [#102](https://github.com/dmoneyUK/three-kingdoms/pull/102) |
| AI-07 | **无中生有响应与公开结果**。选定 Human/Test 无中生有的无懈响应结束后，合法摸牌并恢复回合，旁观者只见公开摸牌结果。 | 已合入 | [#97](https://github.com/dmoneyUK/three-kingdoms/pull/97) [#100](https://github.com/dmoneyUK/three-kingdoms/pull/100) [#101](https://github.com/dmoneyUK/three-kingdoms/pull/101) |
| AI-08 | **其余主动技能支付与恢复**。除 AI-05、AI-06 已交付范围外，现有主动技能按实际手牌、装备、治疗等规则支付并进入正确后继。 | 待前置 | 复用已合入的局部路径，补齐其余适用技能与公共私有续接后独立审核。 |
| AI-09 | **其他共享响应与无懈结算**。其他适用的群体响应、护驾和无懈窗口按当前资格收取响应、选定结果或无胜者并继续。 | 推进中 | [#200](https://github.com/dmoneyUK/three-kingdoms/pull/200) 覆盖普通 Human/Test 护驾的合法响应与结算。其余群体响应和无懈窗口继续，排除 AI-06、AI-07 已计分路径。 |
| AI-10 | **选牌与借刀杀人**。顺手牵羊、过河拆桥和借刀杀人按合法目标与所选区域转移、弃置或继续响应。 | 推进中 | [#129](https://github.com/dmoneyUK/three-kingdoms/pull/129) 覆盖隐藏手牌，[#176](https://github.com/dmoneyUK/three-kingdoms/pull/176) 覆盖普通公开装备和判定区选牌，[#184](https://github.com/dmoneyUK/three-kingdoms/pull/184) 覆盖普通借刀出杀或交武器。#176 排除了装备离手触发，#184 未覆盖额外触发与濒死组合。[#203](https://github.com/dmoneyUK/three-kingdoms/pull/203) 补借刀与实际出杀的因果凭据，按实际关联路径继续。 |
| AI-11 | **公共牌池与牌序选择**。五谷丰登、分配和调整牌序按实际可用牌与合法选择提交，剩余牌和回合正确。 | 推进中 | [#122](https://github.com/dmoneyUK/three-kingdoms/pull/122) 已覆盖选定 Human/Test 五谷丰登的无懈、选牌和收尾；[#143](https://github.com/dmoneyUK/three-kingdoms/pull/143) 已覆盖诸葛亮观星实际牌序与继续摸牌。公共牌池分配仍待完成。 |
| AI-12 | **郭嘉取得延时判定牌后继续**。Human/Test 中乐不思蜀与未命中的闪电完成真实回合交接、判定与合法替换，郭嘉可取或放，随后继续回合。 | 已合入 | [#105](https://github.com/dmoneyUK/three-kingdoms/pull/105) |
| AI-13 | **其他判定与判定后继**。其他实际适用的判定，包括八卦和闪电命中，按原规则处理替换、去向及后续效果。 | 推进中 | [#113](https://github.com/dmoneyUK/three-kingdoms/pull/113)、[#117](https://github.com/dmoneyUK/three-kingdoms/pull/117) 覆盖普通闪电与八卦；[#199](https://github.com/dmoneyUK/three-kingdoms/pull/199) 提供判定入口，[#217](https://github.com/dmoneyUK/three-kingdoms/pull/217)、[#218](https://github.com/dmoneyUK/three-kingdoms/pull/218)、[#220](https://github.com/dmoneyUK/three-kingdoms/pull/220) 分别补铁骑、洛神、刚烈的普通后继。[#226](https://github.com/dmoneyUK/three-kingdoms/pull/226) 增加普通刚烈致濒死续接，其他嵌套仍待验收。 |
| AI-14 | **伤害与伤害前反应**。实际伤害、转移、防止及武器反应按合法选择生效，进入正确的伤害或后续阶段。 | 推进中 | [#110](https://github.com/dmoneyUK/three-kingdoms/pull/110)、[#119](https://github.com/dmoneyUK/three-kingdoms/pull/119)、[#125](https://github.com/dmoneyUK/three-kingdoms/pull/125)、[#132](https://github.com/dmoneyUK/three-kingdoms/pull/132)、[#135](https://github.com/dmoneyUK/three-kingdoms/pull/135) 已覆盖限定激将及多种武器反应。 [#209](https://github.com/dmoneyUK/three-kingdoms/pull/209) 增加寒冰剑、雌雄双股剑、青龙偃月刀续接，[#214](https://github.com/dmoneyUK/three-kingdoms/pull/214) 与 [#216](https://github.com/dmoneyUK/three-kingdoms/pull/216) 补真实手牌及装备支付的流离。[#249](https://github.com/dmoneyUK/three-kingdoms/pull/249) 补潘凤斧的摸牌或体力代价与濒死续接。其余伤害修正、转移、防止与嵌套反应仍开放。 |
| AI-15 | **装备与伤害触发技能**。装备离手、锦囊使用和伤害点上的适用技能按真实选择支付、触发并继续。 | 已合入 | [#140](https://github.com/dmoneyUK/three-kingdoms/pull/140) 覆盖郭嘉遗计；[#180](https://github.com/dmoneyUK/three-kingdoms/pull/180) 覆盖普通孙尚香枭姬、黄月英集智与司马懿反馈的实际支付和恢复。[#255](https://github.com/dmoneyUK/three-kingdoms/pull/255) 补普通奸雄取牌；嵌套或其他组合由对应交互行继续。 |
| AI-16 | **猜牌与回复后技能**。猜牌、回合开始与回复后相关技能根据真实结果转移牌或继续原有流程。 | 推进中 | [#205](https://github.com/dmoneyUK/three-kingdoms/pull/205) 覆盖普通反间猜牌、转移与伤害，并实现神智及谨慎的部分续接；[#143](https://github.com/dmoneyUK/three-kingdoms/pull/143) 的观星牌序计入 AI-11。[#221](https://github.com/dmoneyUK/three-kingdoms/pull/221) 补充桃园结义后的回复与谨慎选择，其余手牌变化后继仍待合入。 |
| AI-17 | **濒死、救援与游戏结束**。濒死时合法救援或放弃后，按实际存活状态恢复、判定死亡或结束游戏。 | 推进中 | [#159](https://github.com/dmoneyUK/three-kingdoms/pull/159) 已合入普通 Human/Test 的真实救援、放弃后死亡与续接；[#163](https://github.com/dmoneyUK/three-kingdoms/pull/163) 已验证真实胜负结束。嵌套共享救援仍待完成。 |
| AI-18 | **回合结束、弃牌与下一座位**。需要弃牌或有回合结束触发时，按规则完成选择、弃牌和交接，进入下一活座。 | 推进中 | [#172](https://github.com/dmoneyUK/three-kingdoms/pull/172) 覆盖普通超限弃牌与交接，[#181](https://github.com/dmoneyUK/three-kingdoms/pull/181) 覆盖普通出杀后结束回合。 [#212](https://github.com/dmoneyUK/three-kingdoms/pull/212) 覆盖普通回合结束、结束阶段和跳过弃牌选择后的交接，[#223](https://github.com/dmoneyUK/three-kingdoms/pull/223) 补吕蒙克己响应时钟。嵌套后继仍开放。 |
| AI-19 | **房间闲置与全机器人停止**。满足现有条件的房间可安全关闭，活跃或正在结算的房间不被误关。 | 推进中 | [#162](https://github.com/dmoneyUK/three-kingdoms/pull/162) 已合入普通 Human/Test 受保护房间闲置关闭。授权的全机器人停止仍待完成。 |
| AI-20 | **机器人工作与租约**。真实机器人领取、执行和结算工作时只持有一个有效租约，过期或重复工作不能再改游戏。 | 待授权 | 先满足适用正式安全围栏与真实 Writer 前置。正式迁移仍须 Owner 授权。 |
| AI-21 | **运行与测试权限隔离**。在线状态、授权测试与受保护诊断按现有规则隔离，未授权请求不能取得或修改受保护状态。 | 待前置 | 完成 W16、W18、W20、W21 中适用的操作边界。 |
| AI-22 | **写入覆盖与整链核对**。已支持的写入均推进正确版本，权限和覆盖缺口可识别，完整链不越权。 | 待前置 | 在实际 Writer、读取与续接就绪后完成覆盖、运行隔离及组合核对。 |
| AI-23 | **授权读取与兼容分流**。每次读取使用当前房间和观看者权限，旧协议重验，读取失败不降级到错误身份。 | 推进中 | [#24](https://github.com/dmoneyUK/three-kingdoms/pull/24) [#88](https://github.com/dmoneyUK/three-kingdoms/pull/88) 已覆盖读取基础及限定大厅。其余受保护入口和实际生产者按范围接入。 |
| AI-24 | **服务器自主推进**。客户端不发请求时，服务器根据真实待办、租约和持久回执继续已支持的流程，重启不重复执行。 | 推进中 | [#70](https://github.com/dmoneyUK/three-kingdoms/pull/70) 已有未启用的普通摸牌分类，部分路径随 [#95](https://github.com/dmoneyUK/three-kingdoms/pull/95)、[#97](https://github.com/dmoneyUK/three-kingdoms/pull/97) 合入。继续补齐真实执行与 Work。 |
| AI-25 | **计时与检查点续接**。已提交检查点、响应期限和自动摸牌按当前规则继续，过期或重启后不重复生效。 | 待前置 | 按实际适用的检查点、窗口及计时拥有者完成替换和恢复。 |
| AI-26 | **上线前兼容与准入**。正式数据结构和运行版本满足既定兼容、保留与恢复要求，受保护房间按授权准入。 | 待授权 | 按既定正式迁移与环境授权执行兼容及准入工作。 |
| AI-27 | **受保护能力正式启用与回退**。在明确授权的环境和额度内启用已覆盖能力，异常可按既定方案安全回退。 | 待授权 | 等待完整依赖与 Owner 的专项启用决定。 |

## UX3 主责

| 编号 | 交付结果与完成条件 | 状态 | 证据或下一步 |
| --- | --- | --- | --- |
| UX-01 | **大厅授权读取与刷新**。限定普通大厅可读取授权画面，无变化时复用结果，写入后刷新，不混用房间实例。当前为受门控能力。 | 已合入 | [#86](https://github.com/dmoneyUK/three-kingdoms/pull/86) [#88](https://github.com/dmoneyUK/three-kingdoms/pull/88) [#90](https://github.com/dmoneyUK/three-kingdoms/pull/90) [#94](https://github.com/dmoneyUK/three-kingdoms/pull/94) |
| UX-02 | **私牌到达与展示期限**。已接入的私牌凭据和到牌提示按同房间时钟显示，旧时钟不延长有效期或清空手牌。 | 已合入 | [#93](https://github.com/dmoneyUK/three-kingdoms/pull/93) [#104](https://github.com/dmoneyUK/three-kingdoms/pull/104) |
| UX-03 | **新时钟恢复自动动作**。同一会话收到有效新时钟后，已有响应、救援和摸牌控制重新评估，不提前或重复推进。 | 已合入 | [#103](https://github.com/dmoneyUK/three-kingdoms/pull/103) |
| UX-04 | **房间实例与请求隔离**。切换房间或身份时清除旧实例状态、忽略旧请求结果，已接入的条件读取与写屏障保持一致。 | 已合入 | [#48](https://github.com/dmoneyUK/three-kingdoms/pull/48) [#58](https://github.com/dmoneyUK/three-kingdoms/pull/58) |
| UX-05 | **完整授权读取批次**。实际授权的元数据和完整画面在同一请求范围内一致，变更时按原边界重读，不泄露其他座位。 | 推进中 | [#88](https://github.com/dmoneyUK/three-kingdoms/pull/88) 仅覆盖限定大厅。补齐其余实际读取、权限与批次场景。 |
| UX-06 | **游戏画面投影与安全缓存**。进行中的授权画面与原展示一致，缓存仅在完整当前权限与版本成立时复用，否则读取新画面。 | 推进中 | [#86](https://github.com/dmoneyUK/three-kingdoms/pull/86) [#88](https://github.com/dmoneyUK/three-kingdoms/pull/88) 已覆盖 fresh 与限定大厅。其余游戏场景按实际写入版本和授权覆盖推进。 |
| UX-07 | **其余私有展示与计时**。后续真实技能、判定和救援的私牌、到牌提示与倒计时遵循对应房间及当前选择。 | 推进中 | [#142](https://github.com/dmoneyUK/three-kingdoms/pull/142) 郭嘉遗计、[#147](https://github.com/dmoneyUK/three-kingdoms/pull/147) 诸葛亮观星、[#161](https://github.com/dmoneyUK/three-kingdoms/pull/161) 普通救援及 [#192](https://github.com/dmoneyUK/three-kingdoms/pull/192) 司马懿反馈已有选定续读；其余适用场景待完成。 |
| UX-08 | **真实进行中房间的条件刷新**。受支持的游戏画面在真实请求中完成 200/304、权限变化、写后刷新与实例隔离。 | 待前置 | [#94](https://github.com/dmoneyUK/three-kingdoms/pull/94) 已覆盖限定大厅，[#108](https://github.com/dmoneyUK/three-kingdoms/pull/108) 已覆盖选定激将出闪后的授权刷新，[#116](https://github.com/dmoneyUK/three-kingdoms/pull/116) 已覆盖选定激将不出闪后的伤害续读。[#111](https://github.com/dmoneyUK/three-kingdoms/pull/111) 已覆盖选定无中生有续读，[#118](https://github.com/dmoneyUK/three-kingdoms/pull/118) 已覆盖选定郭嘉判定取牌续读。[#123](https://github.com/dmoneyUK/three-kingdoms/pull/123) 已覆盖选定闪电、八卦及麒麟弓的授权时钟续读。[#130](https://github.com/dmoneyUK/three-kingdoms/pull/130) 已覆盖选定寒冰剑防止或拒绝后的授权续读。[#134](https://github.com/dmoneyUK/three-kingdoms/pull/134) 已覆盖选定贯石斧支付或拒绝后的授权续读。[#138](https://github.com/dmoneyUK/three-kingdoms/pull/138) 已覆盖选定拆迁、偷取手牌及雌雄双股剑的授权续读。[#139](https://github.com/dmoneyUK/three-kingdoms/pull/139) 已覆盖选定青龙偃月刀跟随或放弃后的授权续读。 [#208](https://github.com/dmoneyUK/three-kingdoms/pull/208) 补损失与借刀来源续读，[#224](https://github.com/dmoneyUK/three-kingdoms/pull/224) 补流离实体装备选择后的续读。[#227](https://github.com/dmoneyUK/three-kingdoms/pull/227) 补华雄恃勇后的授权续读，[#233](https://github.com/dmoneyUK/three-kingdoms/pull/233) 补克己时钟后的回合续读。其他进行中场景与条件刷新、权限和实例隔离仍待联调。 |
| UX-09 | **共享窗口由服务器可靠结束**。已覆盖的共享响应、五谷牌池与无懈窗口到期后由正确一方推进，旧客户端不重复提交。 | 推进中 | [#106](https://github.com/dmoneyUK/three-kingdoms/pull/106) 已合入选定无中生有到期的服务器处理。[#127](https://github.com/dmoneyUK/three-kingdoms/pull/127) 已覆盖选定五谷丰登最终结果的客户端保留与续读；其余窗口按实际覆盖处理。 |
| UX-10 | **救援与摸牌计时兼容**。濒死、强制选择和普通摸牌在有真实服务器替代时才调整旧计时路径，仍需人工选择的保持可用。 | 推进中 | [#161](https://github.com/dmoneyUK/three-kingdoms/pull/161) 已覆盖普通受保护救援的时钟所有权与授权续读。其余救援、强制选择和普通摸牌计时仍待完成。 |
| UX-11 | **完整浏览器与设备验收**。实际房间组合覆盖所选游戏路径的读取、呈现、切换与恢复，记录保留路径和待 Owner 设备验收范围。 | 待前置 | 按真实可用的服务器与客户端组合完成浏览器联调，设备结论由 Owner 另行确认。 |

## 固定场景覆盖表

每行的场景只拆解原行范围。每个场景须有匹配的独立验收、合入与 PR CI 证据才能计覆盖分。未列为已覆盖的候选不计分。若发现原行还有未覆盖范围，须保留该范围并说明清单修订原因，不能借改表涨分。

| 结果 | 已覆盖场景 | 尚未覆盖场景 | 覆盖分 |
| --- | --- | --- | ---: |
| AI-08 | — | 其余主动技能的手牌支付与恢复 / 其余主动技能的装备支付与恢复 / 其余主动技能的治疗支付与恢复；[#272](https://github.com/dmoneyUK/three-kingdoms/pull/272) 覆盖普通离间的服务端路径，实际展示因果根仍在修复。 | 0/3 |
| AI-09 | [普通护驾的合法响应与结算](https://github.com/dmoneyUK/three-kingdoms/pull/200) | 群体响应的合法提交与收尾 / 其余无懈窗口的选择与结算 | 1/3 |
| AI-10 | [顺手牵羊合法转移目标牌](https://github.com/dmoneyUK/three-kingdoms/pull/176)（含 [#129](https://github.com/dmoneyUK/three-kingdoms/pull/129) 隐藏手牌） / [过河拆桥合法弃置目标牌](https://github.com/dmoneyUK/three-kingdoms/pull/176)（含 #129） / [普通借刀杀人出杀或交武器后继续](https://github.com/dmoneyUK/three-kingdoms/pull/184) | 目标装备离手触发与额外嵌套组合仍待完成 | 3/3 |
| AI-11 | [五谷丰登依座位选择并收尾](https://github.com/dmoneyUK/three-kingdoms/pull/122) / [诸葛亮观星调整实际牌序后继续摸牌](https://github.com/dmoneyUK/three-kingdoms/pull/143) | 分配牌池按合法归属提交 | 2/3 |
| AI-13 | [闪电非濒死命中后恢复](https://github.com/dmoneyUK/three-kingdoms/pull/113) / [普通八卦红黑判定及闪电最终判定展示](https://github.com/dmoneyUK/three-kingdoms/pull/117) | 其他适用判定及嵌套、濒死后继（[#217](https://github.com/dmoneyUK/three-kingdoms/pull/217)、[#218](https://github.com/dmoneyUK/three-kingdoms/pull/218)、[#220](https://github.com/dmoneyUK/three-kingdoms/pull/220) 已覆盖普通铁骑、洛神、刚烈后继，[#226](https://github.com/dmoneyUK/three-kingdoms/pull/226) 补普通刚烈致濒死） | 2/3 |
| AI-14 | [激将普通非濒死命中后恢复](https://github.com/dmoneyUK/three-kingdoms/pull/110) / [麒麟弓选择后继续原伤害](https://github.com/dmoneyUK/three-kingdoms/pull/119) | 其他伤害修正、转移与防止 / 其余武器和技能伤害反应（[#125](https://github.com/dmoneyUK/three-kingdoms/pull/125) 已覆盖限定寒冰剑和贯石斧，[#132](https://github.com/dmoneyUK/three-kingdoms/pull/132) 已覆盖限定雌雄双股剑，[#135](https://github.com/dmoneyUK/three-kingdoms/pull/135) 已覆盖限定青龙偃月刀，组内其余范围仍待完成） | 2/4 |
| AI-15 | [孙尚香装备离手](https://github.com/dmoneyUK/three-kingdoms/pull/180) / [黄月英锦囊使用](https://github.com/dmoneyUK/three-kingdoms/pull/180) / [司马懿反馈](https://github.com/dmoneyUK/three-kingdoms/pull/180) 与 [郭嘉遗计](https://github.com/dmoneyUK/three-kingdoms/pull/140) 的普通伤害触发 | — | 3/3 |
| AI-16 | [反间猜牌后转移或继续](https://github.com/dmoneyUK/three-kingdoms/pull/205) / [回合开始与回复后技能](https://github.com/dmoneyUK/three-kingdoms/pull/221)（含 [#143](https://github.com/dmoneyUK/three-kingdoms/pull/143) 观星、[#205](https://github.com/dmoneyUK/three-kingdoms/pull/205) 神智与谨慎） | 相关手牌变化后的技能后继（[#232](https://github.com/dmoneyUK/three-kingdoms/pull/232) 已补陆逊特定用牌后的连营，[#267](https://github.com/dmoneyUK/three-kingdoms/pull/267) 补桃园结义/无懈付款根的私有连营结果与恢复证明，其他嵌套来源仍待覆盖）；[#280](https://github.com/dmoneyUK/three-kingdoms/pull/280) 补反间选择的受保护路径。 | 2/3 |
| AI-17 | [普通 Human/Test 濒死时合法救援](https://github.com/dmoneyUK/three-kingdoms/pull/159) / [放弃救援后的死亡处理与续接](https://github.com/dmoneyUK/three-kingdoms/pull/159) / [真实胜负与游戏结束](https://github.com/dmoneyUK/three-kingdoms/pull/163) | 嵌套共享救援仍待完成 | 3/3 |
| AI-18 | [普通超限弃牌与下一活座交接](https://github.com/dmoneyUK/three-kingdoms/pull/172) / [普通回合边界技能选择后进入下一活座](https://github.com/dmoneyUK/three-kingdoms/pull/212) | 嵌套回合边界后继仍待完成；[#281](https://github.com/dmoneyUK/three-kingdoms/pull/281) 补乐进普通回合结束的装备选择与伤害来源。 | 2/2 |
| AI-19 | [受保护房间安全闲置关闭](https://github.com/dmoneyUK/three-kingdoms/pull/162) | 授权的全机器人停止 | 1/2 |
| AI-20 | — | 真实机器人工作分配与租约领取 / 工作转换、回收与结算 | 0/2 |
| AI-21 | — | 在线状态权限隔离 / 授权测试权限隔离 / 受保护诊断权限隔离 | 0/3 |
| AI-22 | — | 已支持写入的版本、权限与整链覆盖核对 | 0/1 |
| AI-23 | [限定大厅授权读取与旧协议重验](https://github.com/dmoneyUK/three-kingdoms/pull/88) | 其余实际游戏读取与兼容分流 | 1/2 |
| AI-24 | [已选 Human/Test 已提交检查点自主恢复出牌并跨重启去重](https://github.com/dmoneyUK/three-kingdoms/pull/95) | 其余响应期限及自动摸牌的无客户端续接 / 真实机器人工作与租约续接 | 1/3 |
| AI-25 | — | 已提交检查点的计时续接 / 响应期限的计时续接 / 自动摸牌的计时续接 | 0/3 |
| AI-26 | — | 正式数据与运行版本兼容 / 授权房间的正式准入 | 0/2 |
| AI-27 | — | 按授权环境启用已覆盖能力并可安全回退 | 0/1 |
| UX-05 | [限定大厅同次授权读取](https://github.com/dmoneyUK/three-kingdoms/pull/88) | 实际游戏读取的元数据与画面一致、权限变更后重读 | 1/2 |
| UX-06 | — | 进行中授权画面与原展示一致 / 进行中画面仅在当前权限与版本匹配时复用 | 0/2 |
| UX-07 | — | 其余技能与判定的私牌到达及计时（[#245](https://github.com/dmoneyUK/three-kingdoms/pull/245) 已补选定黄盖自断后的私牌续读）（[#142](https://github.com/dmoneyUK/three-kingdoms/pull/142) 已覆盖限定郭嘉遗计，[#147](https://github.com/dmoneyUK/three-kingdoms/pull/147) 已覆盖限定观星私有排序与续读，[#251](https://github.com/dmoneyUK/three-kingdoms/pull/251) 补潘凤斧非致死摸牌到达） / 救援等后继的私有展示与计时（[#161](https://github.com/dmoneyUK/three-kingdoms/pull/161) 覆盖普通受保护救援，[#247](https://github.com/dmoneyUK/three-kingdoms/pull/247) 补刚烈致濒死后救回；[#253](https://github.com/dmoneyUK/three-kingdoms/pull/253) 补潘凤斧致濒死后救回，[#264](https://github.com/dmoneyUK/three-kingdoms/pull/264) 补同根败亡后续读）；[#268](https://github.com/dmoneyUK/three-kingdoms/pull/268) 补华佗私牌恢复，[#273](https://github.com/dmoneyUK/three-kingdoms/pull/273) 补奸雄取牌或放弃后的私有续读。；[#274](https://github.com/dmoneyUK/three-kingdoms/pull/274) 补仁德私牌续读，[#276](https://github.com/dmoneyUK/three-kingdoms/pull/276) 补结姻私牌续读。；[#279](https://github.com/dmoneyUK/three-kingdoms/pull/279) 补洛神/鬼才私牌续读。 | 0/2 |
| UX-08 | [激将出闪续读](https://github.com/dmoneyUK/three-kingdoms/pull/108) / [激将伤害续读](https://github.com/dmoneyUK/three-kingdoms/pull/116) / [无中生有续读](https://github.com/dmoneyUK/three-kingdoms/pull/111) / [郭嘉判定取牌续读](https://github.com/dmoneyUK/three-kingdoms/pull/118) | 进行中房间的条件刷新、权限与实例隔离 / 其余受支持游戏路径的写后刷新与恢复，其中 [#123](https://github.com/dmoneyUK/three-kingdoms/pull/123) 已覆盖选定闪电、八卦与麒麟弓，[#130](https://github.com/dmoneyUK/three-kingdoms/pull/130) 已覆盖选定寒冰剑，[#134](https://github.com/dmoneyUK/three-kingdoms/pull/134) 已覆盖选定贯石斧，[#138](https://github.com/dmoneyUK/three-kingdoms/pull/138) 已覆盖选定拆迁、偷取手牌及雌雄双股剑，[#139](https://github.com/dmoneyUK/three-kingdoms/pull/139) 已覆盖选定青龙偃月刀，[#242](https://github.com/dmoneyUK/three-kingdoms/pull/242) 补充选定桃园结义回复后的公开结果与同实例续读，[#237](https://github.com/dmoneyUK/three-kingdoms/pull/237)、[#245](https://github.com/dmoneyUK/three-kingdoms/pull/245) 补选定刚烈与黄盖自断续读，[#251](https://github.com/dmoneyUK/three-kingdoms/pull/251) 补潘凤斧非致死后同实例续读，[#264](https://github.com/dmoneyUK/three-kingdoms/pull/264) 补潘凤斧未救败亡后的授权续读，整组尚未完成；[#268](https://github.com/dmoneyUK/three-kingdoms/pull/268) 与 [#273](https://github.com/dmoneyUK/three-kingdoms/pull/273) 补充上述两条写后续读，其他路径仍开放。；[#274](https://github.com/dmoneyUK/three-kingdoms/pull/274) 与 [#276](https://github.com/dmoneyUK/three-kingdoms/pull/276) 补两条写后续读。；[#279](https://github.com/dmoneyUK/three-kingdoms/pull/279)、[#280](https://github.com/dmoneyUK/three-kingdoms/pull/280) 补判定与反间写后续读。；[#285](https://github.com/dmoneyUK/three-kingdoms/pull/285) 补乐进无装备非致死后的授权续读。 | 4/6 |
| UX-09 | [选定无中生有无懈窗口由服务器到期](https://github.com/dmoneyUK/three-kingdoms/pull/106) | 其余共享响应由正确一方结束 / 五谷牌池到期与收尾（[#127](https://github.com/dmoneyUK/three-kingdoms/pull/127) 已覆盖选定最终结果保留与续读，其他到期路径仍待完成） / 其余无懈窗口由正确一方结束 | 1/4 |
| UX-10 | — | 救援计时兼容（[#161](https://github.com/dmoneyUK/three-kingdoms/pull/161) 已覆盖普通受保护救援，[#253](https://github.com/dmoneyUK/three-kingdoms/pull/253) 补潘凤斧致濒死救援，其他路径仍待完成） / 强制选择计时兼容 / 普通摸牌计时兼容 | 0/3 |
| UX-11 | — | 真实浏览器游戏组合与待设备验收范围交付 | 0/1 |

表内分数仅反映固定场景覆盖。整项关闭仍以原行全部范围和独立验收为准。维护、重试和重复证据不新增覆盖分。

## 原技术项映射

每个原技术项只列一次，用于追踪剩余责任。映射到某一行不表示该技术项已整体关闭。限定交付 AI-05、AI-06、AI-07、AI-12 和 UX-07 的剩余技术责任分别归入相关行。AI-08/09 保留技能与响应剩余，AI-13/18 保留判定与回合剩余，UX-07 由 UX-02/03 的剩余范围分出。已计分的大厅限定范围不重复计入其他行。

| 交付项 | 原技术项主归属 |
| --- | --- |
| AI-01 | FND-BASE-01A、FND-BASE-01B、FND-BASE-01C |
| AI-02 | FND-PORT-01A、FND-PORT-01B、FND-PORT-01C |
| AI-03 | FND-PORT-02A、FND-PORT-02B、FND-PORT-02C |
| AI-04 | FND-PORT-02D1 |
| AI-05 | 限定范围，见上方完成条件与证据 |
| AI-06 | 限定范围，见上方完成条件与证据 |
| AI-07 | 限定范围，见上方完成条件与证据 |
| AI-08 | FND-PORT-02D2A、FND-PORT-02D2B |
| AI-09 | FND-PORT-03A、FND-PORT-03B1、FND-PORT-03B2、FND-PORT-03C1、FND-PORT-03C2B |
| AI-10 | FND-PORT-03C2A、FND-PORT-03D2 |
| AI-11 | FND-PORT-03D1 |
| AI-12 | 限定范围，见上方完成条件与证据 |
| AI-13 | FND-PORT-03D3、FND-PORT-03D4A、FND-PORT-03D4B |
| AI-14 | FND-PORT-03E1、FND-PORT-03E2 |
| AI-15 | FND-PORT-03F1、FND-PORT-03F2A |
| AI-16 | FND-PORT-03F2B、FND-PORT-03F2C |
| AI-17 | FND-PORT-04A1、FND-PORT-04A2A、FND-PORT-04A2B |
| AI-18 | FND-PORT-04B1、FND-PORT-04B2 |
| AI-19 | FND-PORT-04C1、FND-PORT-04C2 |
| AI-20 | FND-PORT-05A1、FND-PORT-05A2 |
| AI-21 | FND-PORT-05B |
| AI-22 | FND-PORT-05C1、FND-PORT-05C2、FND-PORT-05C3 |
| AI-23 | FND-READ-01A、FND-READ-01B |
| AI-24 | FND-CONT-01A、FND-CONT-01B1、FND-CONT-01B2 |
| AI-25 | FND-CONT-01C1、FND-CONT-01C2、FND-CONT-01C3 |
| AI-26 | FND-ROLLOUT-01A、FND-ROLLOUT-01B1 |
| AI-27 | FND-ROLLOUT-01B2 |
| UX-01 | WP4-A |
| UX-02 | WP4-D |
| UX-03 | WP4-E |
| UX-04 | WP4-B、WP4-C |
| UX-05 | WP2-A、WP2-B |
| UX-06 | WP3-A、WP3-B |
| UX-07 | 限定范围，见上方完成条件与证据 |
| UX-08 | WP4-F |
| UX-09 | WP5-A、WP5-B1、WP5-B2、WP5-B3 |
| UX-10 | WP5-C1、WP5-C2、WP5-C3 |
| UX-11 | WP6-A、WP6-B |
