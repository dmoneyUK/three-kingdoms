# Main Integration Handover — INT-MERGE-02 / Production Bot follow-up

**2026-12-05 20:42 UTC GPP review: 公共测试实现和 exact SHA CI / Production deploy PASS；Production Bot 功能 BLOCKED（Hero successor 未推进），三分支测试 parity 尚未交付。继续当前 INT-MERGE-02，不重做合并，不另建分支或测试项目。**

## 已完成且不得重复执行

- 两最新分支 AI `4b8a64379818499299876034556b6ec1e5adb54e` / UX3 `eb2b327d18abc0f3df626ca2f0d57c7f8184ae3f` 已合入本轮 main；AI merge `70aa769b94c63d4f20bb611f11bc0f73493bffb3`。已部署源码 `4a59320a17c657be1db9117dcfadbf005fdc8ec2`。
- [CI 47561221972](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47561221972) GPP 独立读取实际 jobs/logs：Fast 1270/1270、API 578 pass/2 skip/0 fail（含真实 Bot Runtime 93/93）、Browser 17/17；无真实性能 Benchmark JSON；deploy 145804712356 success、D1 No migrations to apply、Worker version 118ba829-6b0b-4b26-b990-873214e813a9。原 workflow 未改。
- 公共配置 helper tests/local-worker-config.mjs + 5 runner 文件修复合理，保留 local-only profiles、正式 drizzle/production、真实 DO/Queue capabilities、安全/功能断言。仅 runner/helper 变化，无新增测试用例。旧 Legacy API 409 已解决；不要回退该修复。
- 两项真实性能 benchmark manual-only；不恢复自动执行。旧报告 36 个不同失败为普通 scheduler 34 + benchmark 1 + lobby 功能 1；另同一 scheduler opt-out 34 个重复失败。与 S1 merge 无因果证据。
- 原 Agent 交付及全部实施合同历史：[dc7d8476](https://github.com/dmoneyUK/three-kingdoms/blob/dc7d8476d4e97296dc62636521880d011dedac6f/INTEGRATION_HANDOVER.md)。原公共测试任务的纯可移植 deployment/script 单测整理（Step 3A.3）尚未完成；不重新设计公共测试体系。三分支同步（原 Step 6）待 Production Bot 恢复后执行。

## 当前唯一优先工作：定位并恢复 Production Hero 自动续接

Agent 证据：普通真人+3 Bot 房间，Human 和一个 Bot 已选将，下一 Bot 未推进；一条 consumed work、attempts=1、actions_reserved=1、lease_until=0；heartbeat 200 未恢复。尚无精确房间 UUID/时间与 DO/Queue 证据，不能宣称根因。GPP 对比上一部署 03c59e98：worker/index.ts、worker/bot-progress-do.ts、wrangler.jsonc 与现部署逐字节相同；S1 改动集中在 role-target-policy、target-pressure 与 route 的游戏内目标排序，不能据此断言 S1 导致或排除回归。Production BOT_DIAGNOSTICS_ENABLED=false，未出现某条诊断日志并非没有错误的证据。

### Step 1 — Main Agent 保存原房间并做只读排查，AI Manager 协助源码诊断

1. 在当前已部署版本确认原 smoke 的准确 immutable room UUID、code、创建/人选将/首 Bot commit/最后观察 UTC；仅内部保存凭证，不在 handover 泄露 token、手牌、角色或完整私有日志。先核实房间现在仍卡住还是已自行推进，不再创建更多房间，不反复手动 wake。
2. 用现有已授权 Cloudflare access 核实真实 Production Worker/version、Queue producer/consumer/DLQ 配置、consumer 绑定目标、实际消息/失败/retry/DLQ/积压及 DO alarm/异常证据（只读现有 dashboard/CLI/tail；不得消费或清空队列、修改资源或冒用测试 endpoint）。核对当前版本而非 Staging。若某项无法获取，记录具体可用证据和权限限制。
3. 只读 D1 按该 room UUID 查询 rooms status/phase/turn_epoch/last_activity_at、players seat/controller_type/是否已选将、bot_work status/attempt/available_at/lease_until/decision correlation、bot_room_scheduler budget/lease。核实当前合法选择者究竟是未选 Bot 还是 Human、当前 canonical revision 与上一 consumed work、后续 pending/claimed 行。不要查询/输出私有手牌/身份/token。不能仅凭 consumed+lease=0 判定 DO idle。
4. AI Manager 与 Main Agent 依据实际 source 检查 start/choose_hero、authenticatedBotRoomIdentity/withBotMutationGuard、executeBotProgressOne result.next、Worker queue claim→execute→complete→ack/retry、BotProgressAlarm.complete/applyNext/persist/alarm/issueQueue 及 watchdog。沿原 room 的同一 generation/ticket/decision 找首个缺失的 durable obligation：是否计算 successor、DO 状态/next due/alarm 是否持久化、是否发出/收到 ticket、claim 是否成功、D1 是否有后续 work。若没有可安全取得普通房间 DO 状态的既有接口，明确不可见，不调用 Test Mode observer 或暴露 production test endpoint。
5. Production 正常诊断默认关闭，不能把无 bot_mutation_finish_deferred 日志解释为没有异常。优先现有平台元数据、日志、只读事实；若必要的诊断不足，先提出具体最小的 sanitized operational evidence 和安全边界，由 GPP/Owner 确认，不开启 private diagnostics、WTK_TEST_CAPABILITIES 或 live OpenAI，不为排查建立新基础设施。

### Step 2 — 用已有测试复现，不增加测试

1. 当前真实 Runtime P02 已覆盖混合真人+3 Bot、Human CAS 后自动完成三个 Bot Hero 决策；正常 CI 强制 fast pacing 与 deterministic seed。先在同一 main 源码默认 build 下用现有 runner 的正常速度入口运行必要的 P02（核对其固定 deadline 是否适用于正常 pacing；若不足，仅记录局限并使用已存在的适用正常速度入口，不放宽游戏断言、不改超时以伪造 PASS）：
   `npm run build`
   `GAME_TEST_NAME_PATTERN='P02' node tests/run-bot-runtime-tests.mjs --hero-normal-paced`
   只作有界功能验证，不运行性能 benchmark、不测容量或完整对局。实际正常速度入口如仍依赖短 deadline，报告证据，不据失败直接定根因。
2. 对比原已通过生产版本 03c59e98 与当前 4a59320a 的相关源码差异，结合真实证据确定故障是业务决策、durable successor、queue delivery、DO alarm 或环境资源问题；不要盲回滚 S1，不引入第二调度器/轮询补偿、关闭 lease 或改游戏规则来掩盖。
3. 根因明确后只修实际最小缺陷：Production 资源缺项直接修必要配置（原 CI 部署），代码缺陷由 AI Manager 给出确切文件/符号及最小修法，Main Agent 在 main 执行；保留公共配置、原测试与 CI。若无法确定，交具体断点、证据和所需权限，不猜测、不重复部署。禁止额外测试项目、性能/容量测试和跨环境兼容项目。
4. 若需要 material 修复，正常 push main，原 CI 全绿及实际 Production version/health 成功。然后只做一个必要真人+3 Bot bounded functional smoke（优先在既有 smoke 能安全恢复的情况下利用该房间）：自动完成全部 Hero，进入 Playing，至少一次合法 Bot 回合推进，私有投影隔离；记录实际进展。不得启用生产测试后门。若又卡住立即停止、保留证据，不创建房间循环。

### Step 3 — 原 smoke 房间安全清理

源码 expireInactiveRoom 仅允许 playing、非 resolving、空闲超过阈值且 CAS 一致；heroes 房间不能通过该接口关闭。保持原房间作为只读故障证据。若根因修复后自然进入 playing，可用现有受授权的正常关闭路径并核实终态、pending/claimed=0、lease inactive、无继续推进。若仍为 heroes，先向 Owner 提供准确 UUID、status、work/lease/DO 状态及最小安全清理方案，取得明确授权后再操作；不直接 UPDATE/DELETE Production D1、不借用 Test Mode closure 或清空 DO/Queue、不扩大到其他房间。不得声称已清理，若 Owner 暂不授权则记录此遗留项。

### Step 4 — 交付与后续 Manager 同步

记录：根因证据（或明确未知及具体阻塞）、实际改动、精确 CI/deploy SHA/version、真人+3 Bot functional smoke、原/新房间 cleanup 结果。GPP 独立审核后再关闭功能阻塞。
Production Bot 恢复后，AI/UX3 Manager 按原 INT-MERGE-02 Step 6（历史 dc7d8476）同步最终 main 公共 tests/helper/runner/依赖/正式 Migration；补齐已存在可移植脚本/版本单测的公共注册、真实目标 guard 留 CD，禁止新增测试项目；三分支用相同本地测试，完整 runtime Shared Staging 向 Production 对齐，数据/资源独立。先同步代码，再用现有 CI 和同一 Staging 发布锁验证。此阶段由两个 Manager 执行，Main 不部署 Staging。

**本次 GPP 仅通过 GitHub 审核源码及 CI；没有云端房间权限/DO 状态证据，未重演生产对局、未更改任何源码、CI 或 Cloudflare。以上为继续执行现有任务的纠正步骤，不是生产功能已通过。**
