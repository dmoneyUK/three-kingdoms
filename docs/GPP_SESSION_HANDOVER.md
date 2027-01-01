# WTK GPP 会话交接

**2027-01-01 23:56 UTC · Main `a13621de` · Owner 暂停**

## 停止与恢复

Owner 要求各单位整理当前 Handover 后停止，等待额度重置再继续。禁止在暂停期间启动开发、测试、诊断、派工或合并后续功能。恢复触发为既有授权渠道的实际额度重置通知或 Owner 新指令。无需额外逐项审批。恢复时先核对各域负责人、工作树、精确 SHA、在途 PR/CI、失败计数和原授权，再继续已授权工作。

## 当前入口

- [GPP Guide](GAME_PRODUCT_PLANNER_GUIDE.md)、[Master §2.6](WTK_MASTER_ROADMAP.md)、[产品计分表](WTK_PRODUCT_DELIVERY_SCORECARD.md) 与[状态](GAME_PRODUCT_PLANNER_STATUS.md)。整项 13/38，固定场景 21.5833/38，计分不因文档整理改变。
- AI [#301](https://github.com/dmoneyUK/three-kingdoms/pull/301) 已整理本域记录；#291 带弃牌致死路径未合，原失败与工作树见 AI 自有 Handover/Manager 记录。
- UX [#300](https://github.com/dmoneyUK/three-kingdoms/pull/300) 已整理 Design；#288 静态 WIP 与恢复 bundle、#221/#252/#272 STOP 和计数见 [UX3 Handover](../UX3_HANDOVER.md)。未救败亡仍缺真实接口，C07 专项暂停。
- UX bundle `/Users/jingedai/Documents/ChatGPT/WTK-UX3-recovery/dauntless-288-985f501f.bundle`，SHA256 `39c674697cd9ea093cbe9cd3d02844ebf42347f3d13d46dc0106a8c6a9df3d3d`，基于 `267298dc`。
- GPP [#299](https://github.com/dmoneyUK/three-kingdoms/pull/299) 已整理公共文档。各域开发分支同步留到恢复边界处理，保留原 WIP。文档整理不授予新范围或生产启用。
