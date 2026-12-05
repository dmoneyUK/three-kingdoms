# Main Integration Handover

## 当前任务：INT-MERGE-01 — RELEASED / 优先解除 Shared Staging 阻塞

2026-12-05 10:51 UTC，GPP 根据 Owner 已授权的 [INTEGRATION_PLAN.md R4](INTEGRATION_PLAN.md) 重新确认执行顺序。不再做 Foundation、不开新分支、不修改 main CI、不等待 UX3 Staging 成功才开始 main 合并。

最新观察：main 46a3f520d41305775d73f020b41b4bfd0429054e，尚无集成源码；UX3 eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f；AI 4b8a64379818499299876034556b6ec1e5adb54e。UX3 210043b426d025a6433d5cd02dfdcd66fd67f8db 的 [Actions 47506601448](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47506601448) 四项验证独立核实成功，部署失败、Smoke skipped。Agent 记录 Cloudflare 10064：Worker 缺失现有 DO class BotProgressAlarm；无新 Worker 版本、无远程 migration apply。AI 已验收源码 worker/index.ts 实际 import/export BotProgressAlarm 且具备 queue handler；这不是仅配置问题。UX3 R6 的 CI 已绿但 Manager 独立源码/设备验收不能由此推定；AI S1 仍 PENDING_REVIEW。首次 R4 pins 不自动改变。

### 执行（Main Integration Agent）

1. 立即在独立 main worktree 拉取最新 main，确认是否已有 INT-MERGE-01 本地工作，保留并继续，不重做。按 R4 合并 AI cbd025c3543439a2b70d2c9028561412ce08ac9b、UX3 0f730edacee7b5279658e4a426dbd56212e22af5；保持真实 merge ancestry。较新 R6/S1 只有独立审核通过及 GPP 更新 pin 后才加入首次 main。不要合并 Foundation PR #3。
2. 保留 AI 的真实 worker/index.ts、worker/bot-progress-do.ts、bot-progress/queue/runtime、canonical server executor、D1 schema、lease/CAS、安全回归；合并 UX3 客户端架构、Lobby、正常 Bot 与 Test Game。生成的 Staging Worker 必须真正导出 BotProgressAlarm，具备实际 queue handler、alarm behavior 和正确隔离的 DO/Queue/D1 绑定，保持原 ai-staging DO migration tag/namespace，不空壳、不删除类、不重建 Staging。验证正常 Bot 和 UX3 功能在同一 runtime。保持 main 原有 CI 文件逐字节不变（deploy.yml blob 0a51c47f3cac5c9d57a9ed804222fa4f0860f8da）；不要带入分支专属部署 workflow。
3. 按 R4 完成实际 D1 ledger/schema 兼容、必要 Production-only Bot 资源核对和本地测试、两环境有效构建；不做额外平台改造或性能测试。若需人工资源操作，立即列出唯一具体 blocker 与操作，不停在空泛调查。满足 R4 后正常 push main（会触发现有 CI 自动 Production 发布），核实精确 SHA CI/版本；记录合并结果和实际未完成事项。不要为了本次 10064 单独改 DO migration 或覆盖现有 AI Staging。
4. Main 集成可用后通知 GPP，两个 Manager 各自 merge 最新 main 到自己的分支，保留后续工作（UX3 R6、AI S1 等）。UX3 Manager 先确认实际 runtime/export/queue/统一 ledger，不仅检查 main 祖先，然后在已存在的 Shared Staging CI 上完成一次真实部署与 smoke。AI Manager 同样同步 main 并使用共用部署锁/测试窗口。未同步完整 runtime 前 UX3 暂停 Staging 写操作（可继续本地开发/CI 验证），不重复尝试失败的部署。不可回退到 Production 直发。两 Manager 自行修改各自 workflow，main Agent 不修改他们分支。

当前只存在一个 Main Integration 任务，不新建任务轮次、不增加审批平台；此交接为 R4 的执行提醒而非已完成结果。无实际环境操作或源码合并由本次文档提交执行。
