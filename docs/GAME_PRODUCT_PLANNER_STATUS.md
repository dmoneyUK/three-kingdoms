# WTK Game Product Planner — 当前项目状态

**2027-01-01 22:44 UTC · Main `48d4a7fd` · 产品清单 R22**

[产品交付清单](WTK_PRODUCT_DELIVERY_SCORECARD.md) 的整项完成为 AI 9/27（33.3%）、UX3 4/11（36.4%）、合计 13/38（34.2%）。固定场景覆盖为 AI 16.1667/27（59.9%）、UX3 5.4167/11（49.2%）、合计 21.5833/38（56.8%）。比例不代表剩余工时。

## 最近交付

- [#281](https://github.com/dmoneyUK/three-kingdoms/pull/281) 乐进装备/伤害来源与 [#285](https://github.com/dmoneyUK/three-kingdoms/pull/285) 无装备非致死续读已合入，[Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53205351348) 成功。固定分不变。
- [#284](https://github.com/dmoneyUK/three-kingdoms/pull/284) 修正 D1 批写保护；[#282](https://github.com/dmoneyUK/three-kingdoms/pull/282)、[#286](https://github.com/dmoneyUK/three-kingdoms/pull/286) 增加失败诊断。#284 Main CI 运行中，#286 排队，C07 根因仍未证实。

- [#279](https://github.com/dmoneyUK/three-kingdoms/pull/279) 洛神/鬼才与 [#280](https://github.com/dmoneyUK/three-kingdoms/pull/280) 反间续读已合入。#279 的 Main 因 C07 和贯石斧测试失败未部署；后继 [#280 Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53177136385) 已成功部署，包含 #279。固定分不变。

- [#272](https://github.com/dmoneyUK/three-kingdoms/pull/272) 离间决斗服务端、[#274](https://github.com/dmoneyUK/three-kingdoms/pull/274) 仁德与 [#276](https://github.com/dmoneyUK/three-kingdoms/pull/276) 结姻客户端续读已合入。#272 的实际投影因果根仍需修复。#274 Main 因 C07 超时未部署，后继 [#276 Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53141726139) 成功。固定分不变。


- [#255](https://github.com/dmoneyUK/three-kingdoms/pull/255) 奸雄取牌、[#257](https://github.com/dmoneyUK/three-kingdoms/pull/257) 仁德给牌回血、[#259](https://github.com/dmoneyUK/three-kingdoms/pull/259) 主动给牌救治、[#263](https://github.com/dmoneyUK/three-kingdoms/pull/263) 结姻恢复和 [#267](https://github.com/dmoneyUK/three-kingdoms/pull/267) 连营私有因果证明已合入。[#267 Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53103663467) 成功，包含前述源码。固定分不变。
- [#268](https://github.com/dmoneyUK/three-kingdoms/pull/268) 华佗私牌恢复与 [#273](https://github.com/dmoneyUK/three-kingdoms/pull/273) 奸雄私牌恢复已合入；[Main #268](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53132489195)、[Main #273](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53134558920) 的自动 CI/CD 均成功。UX 固定场景组未全部完成，分数不变。
- [#269](https://github.com/dmoneyUK/three-kingdoms/pull/269) 八卦阵测试夹具修正的 Main CI/CD 已成功，不计产品分。

- [#264](https://github.com/dmoneyUK/three-kingdoms/pull/264) 合入潘凤斧未救败亡后授权续读，[Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53084409487) 已成功，包含 #256 代码。挂载浏览器及同库重启未验证，固定分不变。

- [#252](https://github.com/dmoneyUK/three-kingdoms/pull/252) 合入桃园结义/无懈可击付款来源的授权读取，Main CI/CD 成功。
- [#256](https://github.com/dmoneyUK/three-kingdoms/pull/256) 合入潘凤斧自损未获救援后的败亡与下一活座；PR CI 通过，Main 的 [API 检查](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53076099013) 既有流离断言失败及 C07/D64 自动推进超时，部署跳过。固定分不变。

- [#251](https://github.com/dmoneyUK/three-kingdoms/pull/251) 合入潘凤斧非致死摸牌的授权私牌到达与恢复出牌，[Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53040387744) 成功。[#253](https://github.com/dmoneyUK/three-kingdoms/pull/253) 已补致濒死救援与恢复，其 Main CI 运行中。其他路径仍开放，固定分不变。

- [#249](https://github.com/dmoneyUK/three-kingdoms/pull/249) 合入潘凤斧的真实摸牌或体力代价及濒死续接，AI-14 其他范围仍开放。[Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52905151688) 成功。#221 与 #247 的 Main CI/CD 也已成功。固定分不变。

- [#247](https://github.com/dmoneyUK/three-kingdoms/pull/247) 补刚烈致濒死后救回的授权续读，Worker/D1 已见证；败亡和挂载浏览器未覆盖。UX 固定场景分不变。其 [Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52902294783) 排队中。
- #213、#240 的 Main CI/CD 已成功。#243 已合入 C07 失败时序诊断，根因尚未证实，计零产品分。

- [#242](https://github.com/dmoneyUK/three-kingdoms/pull/242)、[#237](https://github.com/dmoneyUK/three-kingdoms/pull/237)、[#245](https://github.com/dmoneyUK/three-kingdoms/pull/245) 合入选定桃园结义、刚烈、青龙偃月刀和黄盖自断后的同实例授权续读，包含黄盖私牌到达。其余技能与进行中路径仍开放，固定场景分不变。
- [#241](https://github.com/dmoneyUK/three-kingdoms/pull/241) 将现有 API 测试分作业，保留原断言、20 分钟单作业限制与必需汇总门槛。C07 在该精确头通过，历史偶发超时根因仍待证实。此项计零产品分。
- [#231](https://github.com/dmoneyUK/three-kingdoms/pull/231) 仅补 DrawTwo 展示失败诊断，历史根因未证实，计零产品分。
- #242 的 [Main CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52860613705) 因 Deflection 夹具失败跳过部署。[#241](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52860800041)、[#237](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52862920661)、[#231](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52863987424)、[#245](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52865495977) 的 Main 自动 CI/CD 已成功。功能启用与设备验收仍各自核实。

- [#258](https://github.com/dmoneyUK/three-kingdoms/pull/258) 合入 C07 失败票据阶段诊断，根因尚未证实；[Main CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53078732435) 核对时运行中。

## 后续工作

1. AI 已合入 [#240](https://github.com/dmoneyUK/three-kingdoms/pull/240) 的真实座位夹具修正，Main 自动发布已成功。AI Manager 跟进 [#243](https://github.com/dmoneyUK/three-kingdoms/pull/243) 合入后的 C07 失败时序证据；Architect 与负责人继续定位，未确认根因。
2. UX Manager 已合入青龙偃月刀续读，Cavalry 已合入，继续 Oath 挂载与其他已有服务端证明的客户端行为。双方按精确源码交接，PR 检查与独立开发并行。
3. 继续补齐群体响应、公共牌分配、嵌套救援和回合边界，再扩展进行中画面刷新、后台续接及机器人工作。正式迁移和启用遵循各自授权。

顺序与边界见 [GPP 交接](GPP_SESSION_HANDOVER.md) 和 [Master](WTK_MASTER_ROADMAP.md) §§3–5。领域 Manager 自主推进已授权范围。
