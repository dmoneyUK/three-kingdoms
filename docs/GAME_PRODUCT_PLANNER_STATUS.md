# WTK Game Product Planner — 当前项目状态

**2026-12-30 19:59 UTC · Main `03666e9f` · 产品清单 R10**

[产品交付清单](WTK_PRODUCT_DELIVERY_SCORECARD.md) 的整项完成为 AI 9/27、UX3 4/11、合计 13/38（34.2%）。固定场景覆盖为 AI 16.1667/27、UX3 5.4167/11、合计 21.5833/38（56.8%）。相对 R4 增加 1.1667 分、约 3.1 个百分点，整项数未变。比例不代表剩余工时。

## 最近交付

- AI [#205](https://github.com/dmoneyUK/three-kingdoms/pull/205) 完成普通反间转移及神智、谨慎的限定续接；反间固定场景增加 1/3。 [#212](https://github.com/dmoneyUK/three-kingdoms/pull/212) 完成普通回合边界选择后交接，增加 1/2。
- AI [#209](https://github.com/dmoneyUK/three-kingdoms/pull/209)、[#210](https://github.com/dmoneyUK/three-kingdoms/pull/210)、[#214](https://github.com/dmoneyUK/three-kingdoms/pull/214)、[#216](https://github.com/dmoneyUK/three-kingdoms/pull/216) 补武器与借刀致命救援，[#217](https://github.com/dmoneyUK/three-kingdoms/pull/217)、[#218](https://github.com/dmoneyUK/three-kingdoms/pull/218)、[#219](https://github.com/dmoneyUK/three-kingdoms/pull/219)、[#220](https://github.com/dmoneyUK/three-kingdoms/pull/220) 补铁骑、洛神、华雄恃勇与刚烈普通后继。这些是其他固定组内的增量，尚未关闭其剩余范围。
- UX [#208](https://github.com/dmoneyUK/three-kingdoms/pull/208)、[#223](https://github.com/dmoneyUK/three-kingdoms/pull/223)、[#224](https://github.com/dmoneyUK/three-kingdoms/pull/224) 补技能来源续读、克己时钟、流离装备支付后的授权画面。其他进行中场景仍开放。
- #224 的 PR 检查全绿，[Main 自动流程](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52776079204) 已成功。#220 的 [Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52772144315) 成功。自动部署成功不等于完整功能启用或设备验收。

- [#221](https://github.com/dmoneyUK/three-kingdoms/pull/221) 合入桃园结义回复后的技能选择，AI-16 的回合开始与回复后技能组新增 1/3。[Main CI/CD](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52805167176) 已成功并自动发布。

- #227 的 PR 检查全绿，[Main 自动流程](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52811763993) 已成功并自动发布。DrawTwo 展示诊断 [#231](https://github.com/dmoneyUK/three-kingdoms/pull/231) 的 Browser/Lint 通过，API 因 C07 超时取消，已交 AI Manager 核查。

- [#233](https://github.com/dmoneyUK/three-kingdoms/pull/233) 合入克己选择后的授权时钟续读。其 [Main CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52815919264) API 在 C07 超时后取消，部署跳过。该次失败已由 [#235](https://github.com/dmoneyUK/three-kingdoms/pull/235) 的观察读与测试竞态修正处理，PR 检查全绿，Main 自动流程待结果。

- [#232](https://github.com/dmoneyUK/three-kingdoms/pull/232) 补陆逊打出桃园结义或无懈可击后的连营接续。 [#237](https://github.com/dmoneyUK/three-kingdoms/pull/237) 刚烈客户端续读仍等必需 CI，未合入。

## 后续工作

1. AI 已交付 #221，UX 已合入 [#227](https://github.com/dmoneyUK/three-kingdoms/pull/227) 华雄伤害来源的授权回血或摸牌续读。UX 已合 #233 克己时钟续读，双方继续剩余技能和嵌套后继。
2. 后续补群体响应、选牌与公共牌分配、嵌套伤害/救援、回合边界等仍未完成的玩家行为。已交付普通路径可独立使用，嵌套仍按原合同。
3. 无客户端续接、计时、写入版本与授权覆盖到位后，扩展进行中画面的条件刷新和缓存。机器人工作与正式迁移、启用依各自前置及授权推进。
4. 双域按 R7 集成，核对真实浏览器组合、自动发布和回退边界。Owner 设备验收另行确认。

具体顺序及等待关系见 [GPP 交接](GPP_SESSION_HANDOVER.md) 与 [Master](WTK_MASTER_ROADMAP.md) §§3–5。领域 Manager 自主安排已授权工作，局部阻塞不暂停其他独立任务。
