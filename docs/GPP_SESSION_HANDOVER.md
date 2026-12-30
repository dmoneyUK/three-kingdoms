# WTK GPP 会话交接

**2026-12-30 19:59 UTC · Main `03666e9f` · 计分表 R10**

GPP 自己维护本文件。恢复时先读 [GPP Guide](GAME_PRODUCT_PLANNER_GUIDE.md)、[状态](GAME_PRODUCT_PLANNER_STATUS.md)、[产品计分表](WTK_PRODUCT_DELIVERY_SCORECARD.md) 和 [Master](WTK_MASTER_ROADMAP.md)。跨域集成按 [R7](../INTEGRATION_PLAN.md)。领域 Manager 维护各自的设计、交接和验收，GPP 不接管其写入权。

## 已核实

- Main 已合入普通反间与神智接续、借刀致命救援、回合边界选择、武器反应、判定与伤害技能，以及对应客户端续读。最近 [#224](https://github.com/dmoneyUK/three-kingdoms/pull/224) 合入装备支付后的流离续读。精确头 PR 的 Lint/API/Browser 已通过；[Main 自动流程](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52776079204) 已成功。
- AI 9/27 整项、16.1667/27 固定场景；UX3 4/11 整项、5.4167/11 固定场景；合计 13/38 整项、21.5833/38 固定场景。相对 R4 增加普通反间、回合边界和回复后技能三个场景。其余已合行为的边界和未完成范围见计分表。
- [#226](https://github.com/dmoneyUK/three-kingdoms/pull/226) 已合入夏侯惇刚烈造成濒死后的普通救援或败亡接续。PR 检查全绿。其 [Main 流水线](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52780669808) 的 API/Lint 成功，Browser 在无中生有双人私牌展示用例失败，部署跳过。失败归属和修复由 AI/UX Manager 直接核对，尚未确认根因。
- AI [#221](https://github.com/dmoneyUK/three-kingdoms/pull/221) 已合入桃园结义后的回复及谨慎选择，PR 检查全绿，AI-16 的回合开始与回复后技能组现已覆盖。其 [Main 流水线](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52805167176) 已成功并自动发布。UX [#227](https://github.com/dmoneyUK/three-kingdoms/pull/227) 已合入华雄受红色杀伤害后，来源者回血或摸牌的授权续读，PR 检查全绿。[Main 流水线](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52811763993) 已成功并自动发布。
- UX [#233](https://github.com/dmoneyUK/three-kingdoms/pull/233) 已合入吕蒙克己选择后的时钟续读与下一活座验证。其 [Main 流水线](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52815919264) 的 API 在 C07 超时后取消，部署跳过。
- AI [#232](https://github.com/dmoneyUK/three-kingdoms/pull/232) 已合入陆逊打出桃园结义或无懈可击后触发连营并恢复原窗口；嵌套来源给 UX 的凭据仍待后续。 [#235](https://github.com/dmoneyUK/three-kingdoms/pull/235) 合入 C07 观察读及 02C 竞态修正，PR 检查全绿，[Main 流水线](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52828605802) 核对时运行中。
- [#237](https://github.com/dmoneyUK/three-kingdoms/pull/237) 刚烈客户端续读和后续候选保留在独立树，API 检查因 C07 取消，尚未合入。
- [#231](https://github.com/dmoneyUK/three-kingdoms/pull/231) 是 DrawTwo 展示失败的诊断候选，Browser/Lint 通过，API 因 C07 超时取消。AI/UX Manager 直接处理相关证据，未确认根因。
- [#213](https://github.com/dmoneyUK/three-kingdoms/pull/213)、[#215](https://github.com/dmoneyUK/three-kingdoms/pull/215) 尚有 CI 失败或取消，领域 Manager 应核对是否被后续范围取代，未合范围不计分。

## 后续路线与结合点

| 顺序 | 玩家结果与负责人 | 依赖和并行 |
| --- | --- | --- |
| 1 | AI 完成剩余普通武器、判定、恢复与回合边界后继；UX 接入真实授权结果、私牌与时钟 | AI 已合 #221/#226，UX 已合 #224/#227/#233；#237 待正常检查，继续独立后继；按精确源与接口逐项交接，独立路径可并行 |
| 2 | AI 补齐群体响应、选牌、公共牌池分配、其余主动支付与嵌套伤害/救援；UX 复用对应私牌、响应和恢复 | 先取已合的生产能力，未获证的嵌套保留原安全路径；共享 route/写入文件由单一负责人串行 |
| 3 | AI 补齐回合结束与下一活座、计时和无客户端续接；UX 替换已有真实服务端接管的计时，保持其他路径可用 | 真正的回执、重启、重放与期限证据到位后才替换；独立已授权行为可先交付 |
| 4 | AI 完成进行中房间授权读取、写入覆盖和读后恢复；UX 完成进行中画面、权限与版本匹配后的缓存 | 使用真实授权、版本及实例证据；缺失路径继续新读。两域只在共享接口冲突时等待 |
| 5 | AI 完成机器人工作分配、租约、结算及权限隔离；UX 接入实际机器人/自动续接后的画面 | 按正式数据准入与已授权迁移的适用前置推进；机器人未获准时不影响独立 Human/Test 工作 |
| 6 | 双方完成真实浏览器组合、发布兼容与回退准备 | 正常 R7 PR/CI/CD；正式迁移、环境启用和 Owner 设备验收各自单独核实 |

此表是现有授权范围的顺序视图，细节以 Master §§3–5、领域合同和实际 Main 证据为准。Manager 自行安排本域任务与验收，跨域交接带精确 SHA、接口、限制及证据。局部故障不停止独立工作。

## 维护与恢复

- GPP 在实际合并、范围/依赖改变、真实跨域阻塞解除或 Owner 要求复核时更新本文件、状态及计分表。逐项核对合并与适用 PR CI，Main 自动发布另查，不把绿灯或本地候选当作产品完成。
- 分数只按固定场景和独立验收变动。新证据未关闭完整场景时记录范围，保留未完成项与分母；不把测试修正算作功能。
- 各 Manager 直接处理本域修复与 Architect 协作。GPP 仅协调真实共享冲突或授权问题。无事件时保留当前记录，额度重置后核对已有责任人与执行状态并推进下一项合适工作。
