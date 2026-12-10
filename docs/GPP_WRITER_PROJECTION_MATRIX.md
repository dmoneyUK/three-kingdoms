# GPP-ADR-007 — Joint Writer / Projection Dependency Matrix v0.3

**2026-12-10 | GPP BASELINE / DRAFT_FOR_JOINT_SIGNOFF | NOT WRITER_COMPLETE / NOT IMPLEMENTATION RELEASED.** 本文件是 [ADR-007](GPP_READ_WRITE_ARCHITECTURE.md) §4 唯一共享矩阵。Issue #9 是协调讨论；AI/UX Design 是源证据，不另立规范。UX3 WP1-A/B 已释放，不等待此工作。AI D102 保持 PLAN_FOR_REVIEW，D100/D101/B5 及原额度不变。无代码、测试、migration、部署、资源操作或 Agent 启动。

## 1. 证据与边界

- Main 49ca1372f5fbf9b6cd684a068440ee928c7dba76；UX3 [D22.66 §5](https://github.com/dmoneyUK/three-kingdoms/blob/faeea348fe9fedccd70ae22d9de625aea55d928e/docs/UX3_DESIGN.md) PD01–16；AI [D102.4](https://github.com/dmoneyUK/three-kingdoms/blob/8018c2acf59a02a629da40e1d5c48580d09d4f66/docs/AI_PLAYER_DESIGN.md) 及 D102.3 CWI01–18；[Issue #9](https://github.com/dmoneyUK/three-kingdoms/issues/9) v0.2/A01–09。
- 本轮独立读取 AI 8018c2ac 的 route（blob 9338843b2699f73a70fc38cab687c4bbefa8f402）、private-response-window-store、shared-response-commit、db/schema.ts、bot-driver、bot-progress-do、bot-mutation-guard、worker/index、test-playing-game、bot-test-lifecycle、staging-maintenance，以及正式 migration 0004、0007、0012、0013。下面行号采用此固定 AI ref，WP1 进入 Main 后重新定位。Main/UX 当前 read baseline 等价是 Manager 报告，不当作本轮全部树独立验证。
- 已静态扫描实际 SQL 候选及核查 A01–09 关键片段；不是全调用图或逐语句事务证明。Manager 报告正式 journal 16 entries；本轮未完整重读全部迁移，也未访问 hosted ledger、执行 local D1/DO 测试。
- AI 是共享 typed writer、dual revision、schema/migration、scheduler 唯一实施 owner；UX3 是 read dependency/projection/overlay/HTTP owner；GPP 管理矩阵和 shared contract。后续具体共享契约未批准前不释放 D102。现有独立非重叠工作继续。

## 2. 统一依赖分类（GPP 基准）

S=Scheduling Revision，P=Projection Revision，O=dynamic overlay，A=authorization/scope，X=operational/privileged。1=实际依赖改变必须更新，C=依具体字段和传递依赖判定，0=经证明无依赖才免。S/P 内部 UUID-scoped 单调安全整数，彼此独立，不替代 Action Revision，不暴露到 ETag/DTO。初期对未证明可窄化的 canonical operation 保守 S+P；不得依据 table name 或 SQL matched row count 直接推断。实际 game progress 需要 canonical proof，不由 counter bump 推断。

所有 protected canonical operations 用同一 typed executor。S-relevant/unknown 必须 prearm+permit+seal；P-only 可在证明没有 wake/lifecycle/closure dependency 或 S side effect 后使用同一 executor 的显式 no-scheduler-permit policy，具体批准前默认保守需要 permit。O/X-only 保持独立既有安全边界，不把游戏效果藏在 bookkeeping。失败 CAS/rollback 不增 S/P；真正无影响的重复请求不增。若同值 UPDATE 触发 activity/audit，不能称 pure no-op。动态时间/presence/runtime 不必重建 core，但实际可见变化须影响 ETag；身份权限变更不可作为 overlay 豁免。禁止漏 invalidation、counter wrap/reset、跨 UUID 复用。

## 3. 字段反向依赖矩阵

| ID | 输入/列 | CWI | S | P | 依赖与测试 |
| --- | --- | --- | --- | --- | --- |
| PD01 | rooms.id/code/host_player_id/status/max_players/test_room; players.id/room_id/seat/token_hash/controller_type/is_test_player; roster insert/delete | 01/02/03/12/15/18 | 1 | 1 | A；create/join/host/controlled seats/revoke/UUID；UX T03/04/08，AI T04/12 M03/05 |
| PD02 | rooms.phase/turn_seat/turn_epoch/turn_start_public_sequence/status | 03–06/08–15/18 | 1 | 1 | actor/causal frontier/terminal；UX T01/14/15/16/17，AI T04/10 |
| PD03 | rooms.pending_json（deadline、preview、claim、checkpoint、actor、window、target） | 03–15/18 | 1 conservative | 1 | human display 与 server timer 区别；UX T01/09/15，AI T01–03/11 |
| PD04 | rooms.skill_state_json | 03–06/10/11/13/18 | 1 | 1 | legal options/skill use；UX T01/04，AI T04/10 |
| PD05 | rooms.deck_json/discard_json | 03–06/08–13/18 | 1 | 1 | physical cards；deck order private；UX T01/03，AI T04/06/07 |
| PD06 | rooms.log_json/causal_envelope_json | 03–06/08–13/15/18 | 1 conservative | 1 | proof/settlement/causal IDs/H4；UX T14/17，AI T04/10/11 |
| PD07 | rooms.test_hand_preset_json/test_hand_config_revision | 02/03/18 | 1 conservative | 1 | host-only A；UX T03/08，AI T04/12 |
| PD08 | players.name/ready/hero/hero_options_json/role | 01/02/03/12/18 + W19 | 1 conservative | 1 | A hero/role visibility；name 可待证窄化；UX T03，AI T04/12 |
| PD09 | players.hp/max_hp/alive/hand_json/equipment_json/judgement_json | 02–06/08–13/18 | 1 | 1 | range/cost/legal actor/private hand；UX T03/04，AI T04/06/07/10 |
| PD10 | shared_response_window_submissions room_id/window_id/player_id/submission_json/created_at | 07/08/02 cascade/18 | 1 | 1 | independent row write，own viewer only；UX T03/04，AI T02/04 M05 |
| PD11 | negation_window_submissions same logical columns | 07/08/18 | 1 | 1 | independent PK/no FK；row presence even invalid JSON；UX T03/04，AI T02/04 M05 |
| PD12 | players.connected_at + controlled set + clock | 01/02/03/16/18/20 | C lifecycle | O; grants via PD01 | 60s heartbeat/90s cutoff；不激活 dormant maintenance；UX T09/10 |
| PD13 | bot_work room_id/bot_id/status/updated_at/created_at/decision_id; lease/budget/scheduler | 15/17/18/20 | 0 pure bookkeeping, own fence | O | no fake Bot Work, latest ordering；UX T10，AI T09/10/13 |
| PD14 | serverNow; committedAt/eligibleUntil; settlement proof; legacy revealUntil | clock + 05/06/08–10/14 | 0 clock; source PD03/06 | O/time + source P | inclusive cutoff, legacy Steal/transfer differ；UX T09–11 |
| PD15 | botDemoEnabled, schema/mode, audit/trace/observer/compact | config + 16/17 | C mode, 0 config counter | A partition | human timers independent of Bot flag；UX T07/08/14 |
| PD16a | rooms.last_activity_at/created_at | 01/15/16/18/20/21 | 1 if lifecycle due changes | 0 alone only verified | migration 0007 trigger；expiry fence；AI T04/12 |
| PD16b | rooms.shared_response_commit_id | 08 | 1 if proof/fence | 0 alone only verified | same atomic effects；AI T04/07/10 |
| PD16c | players.controller_request_id | 02/18 | C admission | C roster/grant | idempotent controller request；AI T04/12 |
| PD16d | game_audit/audit_scope | 15/16/21 | C lifecycle proof; otherwise 0 | 0 ordinary; A privileged | migration 0004 triggers rollback；audit not ordinary projection |

PD12: authorized reachable lifecycle predicate determines S relevance, not dormant code alone; until established conservatively classify if actual lifecycle can change. PD16a activity-only is S-only once no core consumer proven; PD06 presentation-only or PD08 name-only may become P-only after transitive proof. PD15 permission writes via PD01 always invalidate auth/cache. Unknown dependency defaults conservative or blocks protected activation, never silent zero. S/P update at atomic effect group, not every SQL text. All-mode includes pure Human, mixed, ordinary Test Game and authorized All-Bot as applicable.

## 4. Canonical Writer 正向矩阵

GPP W01–21 对应 AI CWI01–18，加 W19–21 补漏；source-mapped but not statement-complete. 各项 AI 实施，UX 校验 PD 和 read/privacy，GPP 审定事务合同。除明示 O/X 外使用同一 typed executor。

| W | Actual source anchor | Atomic group / authority | PD / delta | Tests AI / UX |
| --- | --- | --- | --- | --- |
| 01 | route postRoomCore create L10390/join L10417 | UUID room+host+control bootstrap; join current lobby/free seat/capacity | 01/02/08/16a S+P O12 | T04/12 M01–05; UX T03/08 |
| 02 | enable_all_bot_test_mode, add_bot/remove_bot, add_test_players, enable_test_room, configure_test_hands | exact host/lobby/seat/mode/preset/request; roster/cascade; rate reservation separately unless prerequisite | 01/07/08/10/16c S+P O12 | T04/12 M03/05 |
| 03 | beginStandardHeroSelection / commitCanonicalHeroSelection / beginMatch / start / choose_hero | exact selector/status, hero/role/options & initial deal effects; final-deal fence | 01–06/08/09 S+P | T04/12 |
| 04 | claimTurnAction / releaseTurnActionClaim / beginDrawPhaseDecision / resolveNormalDrawPhase / resolveDrawPhaseReplacement / beginTurnStart / resumeTurnStartEvent | durable claim distinct from effect; expected actor/phase/epoch/checkpoint, hand/deck/log same group | 02–06/09 S+P | T04/06/07 |
| 05 | causalRoomStateWrite / turnHistoryAttackWrite / commitSingleTargetAttack / play and skill / stratagem / Lust | legality/actor/revision/target; physical cost, pending, effect/proof and causal event | 02–06/09/14 S+P | T04/10 UX T14/17 |
| 06 | commitCanonicalResponse / respond/decline/trigger / attack/group/Negation outcome / commitAttackDodge | exact pending/window/actor/claim and physical effect; nested Bot same authority | 02–06/09/14 S+P | T02–04/10 |
| 07a | private-response-window-store insertResponseWindowChoice(shared) L15–29 | window/pending/phase/deadline; inserted S+P same transaction; identical/conflict/closed no change | 10/03 S+P | T02/04 M05 UX T03/04 |
| 07b | same helper (negation) | distinct PK, row-presence semantics; no assumption shared FK | 11/03 S+P | same + malformed choice lock |
| 08a | advanceSharedResponseWindow L9381–9450 | coherent eligible players/submissions; expected S or equivalent dependency CAS; claim vs effect durable groups; exact claim+lease+marker+physical effect; cleanup retired window | 03/05/06/09/10/14/16b S+P | T02/04/07/10 |
| 08b | advanceNegation L6779 / settleNegationWindow L6945 | legacy delete+upgrade CAS rollback together; exact early-policy/claim/row eligibility/physical settlement/retirement | 03/05/06/09/11/14 S+P | T02/04/07/10 |
| 08c | startSharedDyingWindow / startJudgementNegation / startNegation / beginGroupTarget / beginHarvestTarget | exact new window, costs/phase/proof; do not erase live submissions before winning CAS | 03/05/06/09–11 S+P | T02/04 |
| 09 | resolveHarvestChoice / choose_harvest / choose_target_card / choose_borrowed_sword_target / settleBorrowedSwordNoAttackTarget / distribution/reorder | actual offered choice and actor; exact movement once; no invented default | 02/03/05/06/09/14 S+P | T03/04/10 |
| 10 | resolveJudgementContinuation / beginCavalryJudgement / resolveTurnStartLuoshen / recoverClaimedHeroSkill / resumeCanonicalTriggerContinuation / post-Judgment | exact judgement/trigger and outcome checkpoint; card destination/effect once; D101-B issue #8 separate | 02–06/09/14 S+P | T11 |
| 11 | resolveSourcedDamage / resolveAttackDamageAboutToApply / applyForcedDamageOutcome / applyPreventDamageOutcome / applyKirinBowOutcome / HP/equipment event advance | damage identity/cost/HP/zones and resulting checkpoint | 02–06/09 S+P | T04/11 |
| 12 | defeatDyingPlayer / advanceDyingRescue / expireDyingRescue / continueDyingResumeEffect / continueAfterDefeat / finishIfWon | defeat/reward/terminal proof; no healthy terminal with unresolved permit | 01–03/05/06/08/09 S+P | T02/11/12 |
| 13 | commitTurnBoundary L4682 / turnEndCheckpointWrite / settleTurnEndCheckpoint / continueTurnEndEvent / advanceDiscardTurnHandoff / discard_cards | room CAS + required hand payment and checkpoint; mandatory row counts inside transaction | 02–06/09 S+P | T04/06/07/10 |
| 14 | getRoomCore legacy four calls / botControllerSnapshot(true) / advance_timers / start_response_timer / start_rescue_timer / expired action | entry paths delegate same resolver W06–13; pure GET after proven WP5 replacement only | 02/03/14 S+P on mutation | T01–03/11/12 M06 UX T15/16 |
| 15 | expireInactiveRoom / stop_all_bot_test / worker/bot-test-lifecycle closeRoom L210–263 | exact lifecycle CAS, audit closure proof, eligible Work/lease cleanup, permit seal; no active claim sweep | 01/02/03/06/16 S+P O13/X | T08/09/12 |
| 16 | heartbeat / recordAuditAction / resetAudit / bot_demo_rate_limits | exact token/60s, operational scope; activity/lifecycle separately classify | 12 O+C(S), 15/16 X/A/C | UX T09–11 AI T04 |
| 17 | bot-driver Work/lease/claim/mark/insert/reconcile; renewBotRuntimeLease; worker/index; DO state/alarm | Work/room/ticket/lease/consumed proof; no canonical effect via runtime-only path | 13 O/X; canonical calls W01–15 | T09/10/11/13 |
| 18 | worker/test-playing-game seedPlayingGame; worker/index local token/pending clock/fault hooks | local capability only; explicit setup then actual typed writes; no production bypass | relevant PD S+P | T05–12 M01–06 |
| 19 | route set_ready L11713–11721 | session and CURRENT lobby predicate inside write; actual readiness change only | 08 S+P | T04/12 UX T03 |
| 20 | worker/staging-maintenance.mjs runStagingMaintenance | dormant/unverified reachability; raw room close and Work/lease, presence omitted in UPDATE; exclude activation unless separately approved/ported | 02/03/06/12/13/16a S+P/O | negative reachability/guard, no execution |
| 21 | formal migrations 0004 audit, 0007 activity, FK cascades | originating SQL transaction; historical SQL immutable; retired scripts/reset/hosted cleanup excluded pending reachability | 10/16a/16d S/C/X | D1 trigger/cascade/rollback |

## 5. GPP 对关键原子边界的决定

| Issue #9 | 独立核查证据 | 决定及必须证明的合同 |
| --- | --- | --- |
| A01 | 0007_idle_room_expiry.sql AFTER UPDATE OF status/turn_seat/phase/deck/discard/log/pending updates last_activity_at if playing and unchanged | preserve semantics, classify actual side effect. Same-value UPDATE not necessarily no-op. Include lifecycle due in S proof. |
| A02 | 0004_loving_firestar.sql audit_scope-gated transition/new-event triggers | same transaction/rollback; X/A unless durable domain proof. No audit raw projection. |
| A03 | 0012 Negation PK(window_id,player_id) no FK; 0013 shared PK(room_id,window_id,player_id), cascade room/player | preserve distinct constraints, scope UUID/window/player. No blind common cleanup or history edit. |
| A04 | private-response-window-store L15–29 fixed-table INSERT OR IGNORE | actual inserted row atomically S/P + wake coverage. Identical/conflict/closed no increment. created_at < deadline, existing priority, own visibility. Prove actual conditional marker mechanism in D1. |
| A05 | route L9381–9450 selects eligible/winner before pending-only CAS; L6779–6820 Negation pre-read | require coherent snapshot and expected S or equivalent exact dependency CAS at claim/effect. Stale re-read/reclassify, never replay physical action or change priority. Independent submission race/boundary tests. |
| A06 | commitTurnBoundary L4682–4716 checks first batch result only; advanceNegation L6779–6799 delete before CAS; sharedResponseDatabase L23+ prepends marker | mandatory effects checked within transaction; failed CAS rolls back prior delete/marker/payment. Flatten shared guard into typed batch, preserve claim/lease and nested continuation; marker not proof of effect alone. |
| A07 | worker/bot-test-lifecycle L210–263 auditMarker WHERE changes()=1 depends on immediately preceding closeRoom | no generic assertion DML between dependent statements. Prefer explicit typed winning-close proof and assertion + marker tied to exact closure; concrete SQL still pending. Zero-row close cannot emit marker or mutate unrelated work. Already-terminal path separate. |
| A08 | staging-maintenance L45–124 raw room close/work/lease; presence only SELECT not UPDATE; historical reset/hosted-cleanup scripts reported in #9 | prove actual config/call graph exclusion or separately approve port. Do not resurrect cron, run maintenance/cleanup/reset. |
| A09 | set_ready prechecks lobby then UPDATE with token; authenticatedBotRoomIdentity skips no-Bot and non-gameplay/create/join | unified writer all modes; exact current auth/lobby inside protected write, bootstrap cannot require FK to nonexistent room. Schema alone doesn't fence old writers. |

### Shared typed operation design direction

Single server-selected operation plan: room UUID, mode/protocol, authorized principal, expected domain/dependency fence, ordered required effects/counts, explicitly harmless independent optional/no-op effects, canonical proof/checkpoint, declared S/P impact, permit policy. No client SQL, regex primary authority, duplicate wrapper or post-commit marker transaction. Required failure rolls back full D1.batch inside transaction, not JS after commit. Preserve statements using changes() as inseparable typed dependencies; exact CHECK/changes()/conditional insert/binding/trigger/cascade/serialization must be proven on local real D1. Exact SQL not approved yet.

Prearm DO intent/Alarm before grant for S-relevant protected writes, D1 exact register, domain CAS/effect/proof+S/P same batch, definitive seal before quiescence (commit-before-seal visible, seal-before-commit rejected). Immutable permit/sequence/floor prevents late registration/commit. DO stores covered S with durable successor or proven wait/terminal, never clears P. No old/mixed writer revision cache or definitive closure claim. New-room activation only after excluding old writer/in-flight bypass and compatible rollback. D102 32-span and bounded 1/2/5 close retries remain proposed not activated. First create room/host/control atomic by UUID; prearm if opening approved server obligation, design first-create proof without preexisting FK. Pure Human/Test Game use same scheduler without Bot Work or Bot budget. No new human default. No persisted read model.

## 6. 首轮逐调用点核查工作清单（not exhaustive）

以下是本轮从固定 AI route blob 实际 SQL 扫描取得的部分重点锚点，用于把 family 展开成具体 atomic operation；不是一个 SQL 对应一个事务的断言。所有实际调用必须有稳定 operation ID、caller、table/column、auth/CAS/mode、required effects/counts、proof、S/P/O/A/X、permit、tests、owner/disposition。链接 [pinned route](https://github.com/dmoneyUK/three-kingdoms/blob/8018c2acf59a02a629da40e1d5c48580d09d4f66/app/api/rooms/route.ts)。

| Candidate lines / function | Initial group | Required next verification |
| --- | --- | --- |
| L406 causalRoomStateWrite, L1259 turnHistoryAttackWrite, L1268/1280 commitSingleTargetAttack | W05 | helper returned statement vs actual caller transaction |
| L677/687/688 beginStandardHeroSelection; L5016/5028/5048 beginMatch; L5131 hero selection | W03 | all player/room writes and final initial deal required counts |
| L3967/3979 claim/releaseTurnActionClaim; L3037/3041 normal draw; L3061/3099/3100 replacement; L3129 draw decision | W04 | durable claim vs cost/effect, exact next stage |
| L4693/4706 commitTurnBoundary; L4616 discard handoff; L4665 checkpoint write | W13 | mandatory hand payment and room CAS rollback together |
| L6281 startJudgementNegation; L6793/6817 advanceNegation; L6979/6990/6992/7044/7046/7048 settleNegationWindow | W08 | delete/claim/effect proof, independent submission row snapshot |
| L9411/9437/9449 advanceSharedResponseWindow; L9490/9520/9521/9522/9528/9537 response | W06/W08 | pending CAS vs marker, effect, retired window |
| L5936/5939/5946/5947/5989/5990/6006/6023 defeat; L6087/6096 dying; L4104 finishIfWon | W12 | every reward/zone/HP/terminal effect and checkpoint |
| L10396/10397 create; L10428 join; L10583/10584 mode; L11631/11638 rate; L11645/11672 roster; L11709/11718 heartbeat/ready | W01/02/16/19 | admission bootstrap, current grant, rate vs canonical group |
| private-response-window-store L15–29; shared-response-commit L23/31 | W07/W08 | both dynamic tables, proxy flattening; actual conditional insert |
| bot-driver L237/256/800/932/952/1177/1761/1778/1798/1813/1826/1884 | W17 | runtime-only vs canonical call; lease/work proof, legacy runBotScheduler reachability |
| worker/index L300/690/693/714/717/755/761/794/800/815/827/840/858/1079/1103 | W17/18 | raw writes, capability gates and actual runtime paths |
| test-playing-game L242/245/248/250; bot-test-lifecycle L217/238/245/256 | W18/W15 | fixture isolation; actual closure/changes dependency |
| staging-maintenance L45–124; 0004/0007 triggers and 0012/0013 constraints | W20/21 | reachability, implicit writes, cascade, rollback |

Scanner found many additional statements inside commitCanonicalResponse and postRoomCore (including 81 room and 57 player candidate lines in postRoomCore under simple regex). These numbers are not coverage evidence, may miss dynamic/CTE/alias/Drizzle/exec or count nonwriters. Do not mark complete until all candidates and actual execution paths classified. DO storage and proxy calls not represented by SQL literal scan. No source changes in this step.

## 7. Next shared design deliverables and acceptance

- AI Manager: refine W01–21 into exact atomic operation records, reconcile Main/AI changes after WP1; cover raw bindings, helpers, CTE/aliases/proxies, migrations/triggers/cascades, lifecycle, local hooks and retired scripts. Propose exact all-mode bootstrap/admission, dual counter storage, conditional inserted marker, changes-safe closure, permit policy, schema/migration/rollout. No new Agent research task; this is Manager design work. No D102 material release from this doc.
- UX Manager: verify PD01–16 against WP1 delivered Snapshot Reader/projector & transitive helpers; supply exact consumers and tests for gaps, lifecycle fields, auth scope, own submissions, Bot ordering and private expiry. WP1 not blocked. No shared writer/schema.
- GPP: reconcile evidence in this single file, approve per-callsite matrix and exact typed operation/SQL/permit/schema/rollout once complete. No unexplained raw protected writers, no invented row count, no old-writer activation, actual shared/Negation/payment/closure groups specified. Avoid duplicate normative copies. Issue #9 remains review thread.
- Tests after separate bounded material release: R01 S/P atomic and stale CAS/rollback/trigger; R02 verified S-only/P-only/no-op; R03 both submission tables insertion/duplicate/race/deadline/cascade; R04 coherent claim fence and stale winner recompute; R05 payment/marker/legacy delete rollback; R06 lifecycle changes()/zero-row CAS audit; R07 seal/commit both orders/lost ACK/floor/ABA/cap/exhaustion; R08 all-mode admission and no-client server continuation vs true human wait; R09 auth/revoke/UUID/cache/overlay expiry; R10 protected old-writer rejection/compatible rollback/retired path reachability. Supplement existing AI T01–13/M01–06 and UX T01–17. Real local D1/DO/Queue proof, not historical incident recreation or full match. No performance benchmark. Existing exact-SHA CI/Stage health+version only, no hosted gameplay/cleanup, Main CI unchanged.
- Disposition: field-level conservative dependency baseline decided; W families, A01–09 and initial source anchors consolidated. NOT writer-complete, NOT final schema/SQL approval. D1 persistent Read Model HOLD. No implementation, migration or activation authorized. 
