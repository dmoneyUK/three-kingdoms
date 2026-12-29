# WTK Game Product Planner — 当前项目状态

**2026-12-29 · Main 9e12b8cc · 产品清单 R4**

[产品交付清单](WTK_PRODUCT_DELIVERY_SCORECARD.md) 的整项完成为 AI 9/27、UX3 4/11、合计 13/38（34.2%）。固定场景覆盖为 AI 15/27、UX3 5.4167/11、合计 20.4167/38（53.7%）。这两项分别衡量完整结果和固定场景覆盖，不代表剩余工时。Main 合入、自动发布、环境启用和设备验收分别核验。

## 最近合入

- [#200](https://github.com/dmoneyUK/three-kingdoms/pull/200) 普通护驾响应与结算，使 AI-09 覆盖增至 1/3。[#199](https://github.com/dmoneyUK/three-kingdoms/pull/199) 合入铁骑、洛神、刚烈的判定生产入口，技能后继仍待完成。
- [#202](https://github.com/dmoneyUK/three-kingdoms/pull/202) 补损失来源凭据，[#203](https://github.com/dmoneyUK/three-kingdoms/pull/203) 补借刀出杀因果凭据，均未独立关闭固定场景。#199 的 [Main 流水线](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52603846064) 核对时 API 仍在运行；[#205](https://github.com/dmoneyUK/three-kingdoms/pull/205) 的反间、神智及慎思接续尚在 PR 检查中，不计分。

- [#172](https://github.com/dmoneyUK/three-kingdoms/pull/172) 普通超限弃牌与下一活座交接，AI-18 增至 1/2。[#181](https://github.com/dmoneyUK/three-kingdoms/pull/181) 补普通出杀后的回合结束，回合结束触发仍待完成。
- [#176](https://github.com/dmoneyUK/three-kingdoms/pull/176) 公开装备与判定区选牌，连同 #129 和 [#184](https://github.com/dmoneyUK/three-kingdoms/pull/184) 普通借刀，AI-10 固定普通场景增至 3/3。装备离手触发与额外嵌套组合仍开放。
- [#180](https://github.com/dmoneyUK/three-kingdoms/pull/180) 交付普通枭姬、集智、反馈，连同 [#140](https://github.com/dmoneyUK/three-kingdoms/pull/140) 遗计完成 AI-15 的既定普通技能范围。
- [#175](https://github.com/dmoneyUK/three-kingdoms/pull/175) 超限弃牌后授权续读，[#179](https://github.com/dmoneyUK/three-kingdoms/pull/179) 跨房迟到读隔离，[#190](https://github.com/dmoneyUK/three-kingdoms/pull/190) 受保护支付后读取与胜负画面，[#192](https://github.com/dmoneyUK/three-kingdoms/pull/192) 反馈私牌转移续读。UX 的剩余固定场景仍需覆盖，分数不按 PR 数增加。
- [#189](https://github.com/dmoneyUK/three-kingdoms/pull/189) 修正并发摸牌冲突状态传递，[#185](https://github.com/dmoneyUK/three-kingdoms/pull/185) 仅补 C07 失败诊断。质量修复不另计产品分。#184 [Main 自动流程](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52494242101) 核对时排队，#192 [自动流程](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52494084545) 当时运行中；#190 [自动流程](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52457363035) 成功。

## 后续顺序

1. AI 继续 #205 的反间、神智接续，以及独立的嵌套救援、武器反应和回合结束触发。三败的具体路径由 Manager 与 Architect 直接分析并执行修法。UX 可并行接入已合 #202/#203 的真实来源凭据，保持尚无证据的旧路径。
2. 依实际交付继续延时判定后继、共享响应、伤害与回合结束触发、嵌套救援和弃牌。对应 UX 接入真实私牌、时钟、强制选择及下一回合。已交付普通路径保持可用。
3. 在真实生产者具备后，完成无客户端续接、计时、读取与写入覆盖，以及 UX 的条件刷新、窗口所有权、浏览器组合。机器人租约和正式数据准入依各自前置与授权推进。
4. 上线前兼容与激活、设备验收按各自授权处理。正式迁移、环境开关和设备验收不由普通 PR 代替。

具体单项范围与固定场景见清单，依赖见 [Master](WTK_MASTER_ROADMAP.md) §§3–4。上述顺序为依赖排序，两个领域可独立推进已授权且无冲突的工作。
