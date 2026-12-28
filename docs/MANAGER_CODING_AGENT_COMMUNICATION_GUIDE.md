# Manager–Coding Agent Communication Guide

This guide defines a reusable communication pattern for a Manager Agent and a Coding Agent. It standardizes how they route task notices, confirm receipt, report delivery, request corrections and resume work. It does **not** grant task authority, expand scope, replace project workflows, or waive review, CI, deployment, privacy or safety gates. The project's existing authority model always controls.

## 1. Keep authority, evidence and communication distinct

- The authorized project owner or delegate controls task scope, approvals and external acceptance.
- The Manager publishes or points to the executable task specification, assigns work, and independently reviews delivery.
- The Coding Agent implements only authorized work, records factual progress in its own handover, and does not accept its own work.
- The task specification defines what may be done. The handover records what has happened. CI, deployment and acceptance records provide evidence. The message channel only routes and acknowledges those records.
- A message, an ACK, a green CI run or a deployment does not by itself authorize a new task, establish acceptance, or permit a merge.

Use one agreed durable channel for the pair. A repository-controlled append-only message ledger is preferred; an existing issue, document or equivalent may be used when both roles can read it and updates are durable. A direct Codex message should point to the ledger entry and task specification, rather than becoming the only copy of task instructions.

## 2. Ledger format and message types

Assign each entry a unique, immutable ID such as `MSG-000001`. Every entry should contain:

| Field | Purpose |
| --- | --- |
| `message_id` | Stable ID for this entry |
| `timestamp_utc` | When it was written |
| `from` / `to` | `MANAGER` or `CODING_AGENT` |
| `kind` | `TASK_AVAILABLE`, `INFO`, `ACK`, `DELIVERED`, `BLOCKED`, `CHANGES_REQUESTED` or `ACCEPTED` |
| `task_id` | Stable task identifier, or `none` for a communication-only probe |
| `spec_ref` | Immutable link or revision of the governing task specification |
| `in_reply_to` | Prior message ID, or `none` |
| `source_sha` / `evidence_ref` | Exact source and CI/deployment evidence when applicable; otherwise `none` |
| `payload` | Brief, factual instruction or result |

Append new entries; do not rewrite, delete or silently reorder an earlier message. Before writing, read the latest ledger revision and check whether the same message already exists. For GitHub contents updates, use the current blob SHA or an equivalent concurrency guard. If another writer wins the race, reread, deduplicate and append once. Never put credentials, tokens, private user data or hidden application state in the ledger.

Route by `to`, `message_id` and `in_reply_to`, not by assuming the physical last line is addressed to the current reader. An ACK or delivery must refer to the exact message it answers.

## 3. Manager dispatch

1. Ensure the task has a current, authorized specification with clear outcome, boundaries, validation and stop conditions. Publish that specification before announcing the task.
2. Append one `TASK_AVAILABLE` entry containing the task ID, immutable specification reference, predecessor or eligibility conditions, and a short instruction. Use `INFO` for non-actionable updates.
3. When the project's communication route permits direct notification, resolve the existing Coding Agent session and verify its identity and state. Send one concise message containing the ledger ID, canonical ledger URL and task-spec link. Do not create a competing session, interrupt active work or repeatedly resend the same notice.
4. Treat a successful send call as an attempted notification only. Record activation only if observed; record receipt only after a matching ACK or other explicit confirmation. The durable ledger remains the source of truth if the session is unavailable or busy.

## 4. Coding Agent receipt and progress

1. At startup or the next safe work boundary, read the latest ledger and identify the newest unanswered actionable entry addressed to the Coding Agent. Check the task specification, required approvals, exact scope and current handover before acting.
2. Append one `ACK` referencing the received message. An ACK means “received and understood”; it is not approval to change scope or evidence that work is complete. If required authorization is missing, acknowledge and report the specific blocker rather than starting implementation.
3. Keep detailed progress, test results and resume instructions in the Agent-owned handover. Use ledger messages for task routing and meaningful handoff points, not as a stream of every command or intermediate thought.
4. Continue only within the authorized task. Routine implementation and validation choices follow the project workflow; a message cannot bypass a required human decision or external safety gate.

## 5. Delivery, blockage and independent review

When the authorized work reaches its delivery boundary, the Coding Agent should:

1. Update its own handover with the current status, exact source SHA/ref, focused validation, exact CI results, deployment evidence if required, limitations and next reviewer action.
2. Append one `DELIVERED` entry referencing the task notice, immutable source, exact CI/deployment evidence and handover. Use a status such as `PENDING_REVIEW` where the project's workflow defines it. Do not claim acceptance.
3. If an actual external, authority, security or safety blocker prevents progress, append `BLOCKED` with the precise reason, evidence, affected action and decision or access needed. A normal fixable coding or CI failure is not automatically an external blocker.
4. Where authorized, notify the verified idle Manager once with the immutable delivery or blocker entry ID and URL, asking for independent review or action. If the Manager is busy, paused or unreachable, leave the ledger as the durable handoff and do not poll or repeatedly send messages.

The Manager reviews the actual immutable source and evidence, then appends either `CHANGES_REQUESTED` with a concrete correction linked to the same task, or `ACCEPTED` with the exact accepted scope and SHA. Acceptance, product-owner acceptance, merge and deployment remain distinct states. Only the role authorized by the project may record each decision or execute each release step.

## 6. Corrections, resume and closure

**Manager rerun gate.** Before authorizing another run of a failed test, require the Agent's previous exact command/profile, source SHA, sanitized failure and count, the identified cause or diagnostic hypothesis, a relevant fix/diagnostic attempt or improved log, and the expected distinguishing result. Reject an unchanged run that adds no evidence. Count setup failures separately. At three failed corrections of the same problem or three failures of the same test, whichever comes first, stop unsupervised edits and reruns for that item and send its preserved evidence to the domain Architect. The Manager and Architect continue directly until the Architect supplies a concrete fix or bounded diagnostic for Manager review. The Manager then directs the next authorized action and verifies that it starts. Keep cumulative counts across renamed cases, seeds and handoffs.

- A correction entry identifies the finding, expected behavior, relevant source/test area, required regression and applicable delivery gates. It links to the previous delivery and keeps the same task ID unless the authorized task owner explicitly changes it.
- The Coding Agent reads the correction, ACKs once, preserves compatible work and continues under the existing task's permissions and repair policy. A correction does not reset budgets or supersede unrelated project rules.
- A pause, cancellation, scope change or resumption must come from the authority designated by the project. A ledger message from an unauthorized sender cannot change that authority.
- At task closure, the Manager records the review decision and any accepted follow-on or remaining limitation. Do not invent a successor task from a delivery message.
- Avoid background polling, permanent watchers and timer-based repeated notifications unless separately authorized and bounded. Recheck the ledger at the project's defined work boundaries instead.

### 6.1 Responsibility during a handoff

- Do not let both parties wait, exit or mark the exchange complete before the issue is resolved or the receiving party has actually started the next action. The sender retains responsibility for the handoff until that point.
- Do not treat a successful send, an ACK, a `STOP` or a report of uncertainty as proof that someone is working. Confirm the named owner and the concrete action underway using the existing channel and evidence.
- Do not leave a repeated failure at “unknown”. The Manager and domain Architect communicate directly to narrow the evidence and produce an actionable fix or bounded diagnostic. The Manager reviews the proposal, directs the authorized next step and confirms its start. GPP is not a technical approval step.
- Do not turn a stop on one test or repair into a domain-wide stop. Preserve the failure count, avoid unchanged reruns and continue independently authorized work.
- A pause for a specific review or reflection applies to that work. A later explicit Owner instruction to resume supersedes it for already authorized work. It does not expand material authority. The Manager confirms the current instruction and starts the next eligible action without waiting for GPP to relay it again.
- Do not invent activity when an external decision or access is genuinely missing. The current owner identifies the exact blocker and decision-maker, escalates through the existing route and keeps other eligible work moving. Once a receiving owner is acting, the other party may wait for that result without polling.

## 7. Minimal message examples

```markdown
### MSG-000041
- `timestamp_utc`: 2026-01-01T12:00:00Z
- `from`: `MANAGER`
- `to`: `CODING_AGENT`
- `kind`: `TASK_AVAILABLE`
- `task_id`: `TASK-123`
- `spec_ref`: https://example.invalid/project/spec/immutable-revision
- `in_reply_to`: `none`
- `source_sha`: `none`
- `evidence_ref`: `none`
- `payload`: This task is authorized under the linked specification. Read it and the current handover, then acknowledge this message before reporting the first milestone.

### MSG-000042
- `timestamp_utc`: 2026-01-01T12:02:00Z
- `from`: `CODING_AGENT`
- `to`: `MANAGER`
- `kind`: `ACK`
- `task_id`: `TASK-123`
- `spec_ref`: https://example.invalid/project/spec/immutable-revision
- `in_reply_to`: `MSG-000041`
- `source_sha`: `none`
- `evidence_ref`: `none`
- `payload`: Received the task and specification. I will follow the stated scope and report delivery or a concrete blocker through this ledger.

### MSG-000043
- `timestamp_utc`: 2026-01-01T14:30:00Z
- `from`: `CODING_AGENT`
- `to`: `MANAGER`
- `kind`: `DELIVERED`
- `task_id`: `TASK-123`
- `spec_ref`: https://example.invalid/project/spec/immutable-revision
- `in_reply_to`: `MSG-000041`
- `source_sha`: `0123456789abcdef0123456789abcdef01234567`
- `evidence_ref`: https://example.invalid/project/ci/run/456
- `payload`: Delivered for independent review. Handover: https://example.invalid/project/handover/immutable-revision . Status: PENDING_REVIEW. The listed CI and deployment evidence is tied to the source SHA above.
```

## 8. Bounded multi-agent pilot extension — candidate

**Reviewed and merged in PR #29; conditional explicit opt-in.** The completed UX CLIENT-ISSUE-01 trial is historical (one writer + read-only analyst, no proven two-writer isolation). The current [Master Roadmap §2.1](WTK_MASTER_ROADMAP.md#21-binding-removal-of-obsolete-execution-restrictions--owner-2026-12-14-2314-utc) removes obsolete whole-domain serial and old phase restrictions, not actual isolation/allowance requirements. No automatic Skill invocation, new Agent allowance or assumption of a safe second writer. One active implementation per Agent; Managers may continue independently across domains even if a same-domain pilot cannot proceed.  [Skill](../.agents/skills/wtk-manager-multi-agent-orchestration/SKILL.md) and [pilot](../.agents/skills/wtk-manager-multi-agent-orchestration/PILOT.md). Sections 1–7 remain the default and are backward compatible. This extension applies only after reviewed Main adoption, explicit Owner selection of a finite pilot and applicable named material/deployment/Agent allowance, with affected domain-owned workflows reconciled (normal single-writer delivery remains the fallback). No task or deployment release by a document change. AI Manager and UX3 Manager each control their own domain; GPP owns shared norms and actual cross-domain conflicts, not routine reviews. No new service, queue, database, ledger platform, long-lived integration branch or CI change.

### 8.1 Identity, single authority and routing

Retain the existing domain communication channel (AI existing APC ledger/ref; UX3 existing agreed durable channel/Manager record; establish exactly one actual channel before pilot). Existing Manager ledger/Design/Roadmap remains authoritative for assignments/acceptance; use a compact active-assignment table/section there, not an additional tracker. Agent handovers remain Agent-owned. Old single-Agent entries retain their IDs and meaning. Do not infer ACK or role from a branch, identity display name, or successful send.

For new parallel entries keep the existing fields and add:

| Field | Contract |
| --- | --- |
| message_id | Existing channel ID format (APC/MSG etc.), immutable unique; allocate next sequence inside append CAS. |
| event_key | Stable UUID generated once per logical event by sender, reused across retry/unknown result. Dedup by event_key AND logical tuple below. |
| from/to | Role and stable agent_id (or designated Manager ID); targeted recipient, not broadcast authority. |
| session_id | Actual host session/thread ID, or explicit unavailable before create; never guessed. For peer routing record both endpoints. |
| assignment_id | Manager-generated opaque UUID per assignment lineage, bound to one Task ID, one domain, one exact scope and one current generation. |
| generation / attempt | Manager monotonic generation for writer lease (start at 1; increment only after previous stopped); attempt counts actual executions/rework per existing Owner rules, never reset by reassignment. |
| manager_epoch | Monotonic coordination epoch in existing Manager record. New Manager session must reconcile prior controller and host before claiming sole dispatch; no concurrent Manager writer. |
| task_id / stage | Existing Architect leaf ID; D/C/I/A is evidence level, not additional task ID. |
| spec_ref / context_refs | Exact Design/authority/contract SHA; accepted predecessor evidence and current expected level; relevant immutable source/test refs. |
| base_sha / task_ref / source_sha | Actual domain base and short-lived task ref; exact delivered/accepted candidate SHA or none. |
| evidence_ref / handover_ref | Immutable source, validation, CI/CD evidence and Agent-owned Handover version, or none; no private payload. |
| in_reply_to / payload | Exact prior entry and concise actionable facts; limitations; actual status only. |

Store runtime-native IDs exactly, stable logical agent_id may be different from host ID. Identity mapping is procedural, not an ACL; tool/auth permissions and actual sandbox still control. Each Assignment may have successive generations but only one live implementation writer. Manager-to-Agent messages may release only that recipient's existing authorized scope. Agent-to-Manager ACK, facts, delivery and blockers only. Peer technical exchange is optional and informational: explicit recipient, assignment IDs, contract/base SHA, minimal immutable evidence and no authority/approval/dispatch. Use direct host messaging only if supported and both endpoints are verified; otherwise send INFO to Manager for one linked relay. No peer-directed task, repair, scope, cancellation or merge authority. Avoid raw credentials, private room state, full chat or sensitive host paths in public ledger; use opaque/redacted resource IDs and locally retained path mapping.

### 8.2 Durable state and exactly-once intent (not exactly-once runtime)

Manager records a reservation in its existing ledger BEFORE any spawn: assignment_id/generation/epoch, scope, base, expected host/slot, resource reservation, spec and allowance. One Manager holds the dispatch right; current incumbent counts in slot cap. Freeze eligible inputs at actual safe boundary. Append one TASK_AVAILABLE for assignment/generation, targeted logical Agent; session_id may be unavailable until actual host returns. No work on reservation alone. Launch with brief requesting identity confirmation and ACK before editing; record actual session_id/agent_id and observed status in INFO linked to notice. Agent validates identity, scope, generation, host-bound worktree and authority, ACKs exact notice; manager verifies mapping and records ACTIVE before writes are permitted (host-supported direct confirmation or durable matching INFO; no routine Owner approval). Resume of existing verified idle Agent is same mechanism, not an extra spawn. If actual host cannot enforce this handoff, do not run parallel writes.

State in existing Manager ledger, with immutable message evidence:

| Transition | Authorized actor and predicate |
| --- | --- |
| READY -> RESERVED | Manager only, actual dependencies and scope; reserve slot/path/resources before create. |
| RESERVED -> STARTING -> ACKED/ACTIVE | Manager launches/observes actual ID; Agent ACK exact notice; Manager matches session/generation and confirms active lease. |
| ACTIVE -> DELIVERED | Agent freezes candidate, records own handover and evidence, stops writes; Manager verifies actual quiescence. |
| DELIVERED -> CHANGES_REQUESTED -> ACTIVE | Manager cites concrete finding and same scope, new generation only when changing writer after stopped, existing remaining attempts; ACK correction before resuming. |
| DELIVERED -> PREPROMOTION_REVIEWED | Manager independent local/source review only, if exact CI/Stage still pending; not final acceptance. |
| PREPROMOTION_REVIEWED -> ACCEPTED | Manager alone, applicable exact integrated domain SHA CI/Stage and independent acceptance satisfied; use domain ACCEPTED_FOR_MAIN only when all its requirements met. |
| ACCEPTED -> MAIN_MERGED / DEPLOYED / A | Actual separately authorized events and immutable receipts; no inference from prior state. |
| ACTIVE/STARTING/DELIVERED -> BLOCKED / PAUSE_REQUESTED / CANCEL_REQUESTED | Agent may report BLOCKED; Manager decides affected pause/cancel within authority. Do not release lease until actual quiescence and state/diff checked. |
| STOP_CONFIRMED -> CANCELLED / FAILED / RESUMABLE | Manager verifies actual stop, preserved artifacts and no outstanding writes/processes; later RESUME requires actual remaining authority/new generation where needed. |
| UNKNOWN | Unknown spawn/send/stop/result/lease: hold reservation; query actual host and Git/ledger, no duplicate create/reassign or assumed completion. |

Add message kinds only where necessary: PAUSE_REQUESTED, CANCEL_REQUESTED, STOP_CONFIRMED, RESUME, plus existing TASK_AVAILABLE/INFO/ACK/DELIVERED/BLOCKED/CHANGES_REQUESTED/ACCEPTED (and domain ACCEPTED_FOR_MAIN). PREPROMOTION_REVIEWED is a Manager ledger disposition reported via INFO. Agent cannot transition another assignment or accept itself. Duplicate terminal/delivery messages have no new effect. A cancelled/stale generation cannot authorize writes or acceptance; late evidence preserved as historical only. A successful stop request is not STOP_CONFIRMED. Timeout or process crash does not establish cancellation, failure or clean worktree. Confirm host state/processes, exact task ref, dirty/untracked files, owned runner state; quarantine if uncertain. No automatic retry on unknown spawn, no high-frequency poll; use actual host event/wait when available, otherwise safe manual checkpoint and no promise of async monitoring.

### 8.3 Concurrent ledger writes and recovery

Append only to existing channel; read current full blob, check event_key and logical tuple (assignment_id, generation, sender, kind, in_reply_to, source_sha where applicable). Allocate next sequential ID after reading; compare-and-swap latest blob SHA (or equivalent atomic append). On conflict reread/deduplicate, retry bounded by current allowance; same event_key, never overwrite old content. If exact same logical event and same payload already present, use existing message ID; conflicting payload for same identity is an integrity conflict, no overwrite or duplicate dispatch. On unknown commit outcome reread first. Verify readback. Do not mark cursor processed until durable state transition/action intent is recorded and actual required effect reconciled; a cursor is per recipient/session or recovered logical agent, not shared last-line position. Process unmatched relevant messages including out-of-order deliveries; persist last examined and unresolved IDs in existing Manager/Agent records, no assumption all older messages processed. Cross-file updates are not transactional: reservation -> message -> host identity -> ACK -> activation; on recovery reconcile missing step by same assignment/event ID, no auto spawn from TASK_AVAILABLE. Separate role-owned ledger writes serialized by Manager; no multi-writer update of domain Design/Roadmap/Handover. On competing controller epoch stop affected dispatch, verify actual prior controller cessation/handoff; no lease expiry alone. Repo Blob SHA protects content, not remote process fencing.

### 8.4 Worktree, file ownership and runtime isolation

One live implementation per private worktree and short-lived task branch (e.g. task/ai/<task>/<assignment-short> or task/ux3/...; no long-lived integration branch). Verify exact authorized base and Main ancestry, current domain accepted dependency material; use native isolated workspace if verified, else actual git worktree from pinned clean base. Manager verifies realpath/worktree list/git common-dir/branch/HEAD and local changes; distinct paths, no aliases/symlink escape. No reset/force-push, shared cwd fallback, dirty worktree overwrite or arbitrary git config changes. Short-lived refs are nondeploying only after checking actual workflow triggers, never use a deployable branch or Main PR as a task mailbox. Local-only candidates must remain local. Push a review ref only if existing authority permits. Protect public history/private test artifacts.

Manager stores write ownership matrix per assignment in existing ledger: exact code paths, test paths, generated/lockfile/build paths, shared interface and semantic invariants, read-only inputs; one writable owner per normalized file/path including parent-child, casefold, alias and shared generated outputs. Same file means conflict even if line ranges look separate (pilot); same protocol/table/transaction/selector may conflict despite disjoint files. Serialize affected tasks or operation, don't arbitrarily split an Architect atomic leaf. Architect owns semantic boundary changes; GPP only cross-domain actual conflict. Freeze versioned shared interfaces; changes invalidate only affected evidence, pause/stop impacted old writers before reassigning; no duplicate implementation. Each branch can maintain its own existing domain Handover file, referenced at immutable task SHA in Channel; do not merge competing Handover snapshots into canonical domain record. Incumbent/assigned Agent owning domain Handover refreshes canonical at safe handoff under existing workflow, never Manager or another Agent overwriting it. No new permanent per-Agent handover files or tracker.

Reserve per-assignment local worktree, build/dist/cache if mutable, local config, unique fresh persist root, D1/DO/Queue local state, API port and inspector port, Browser server/port/profile/output/tmp paths, process IDs/lease; if resource cannot be isolated serialize tests while independent coding continues, or hold affected assignment. Existing runner/profile, required tests and Node/lockfile rules unchanged. Actual Main tests/run-tests.mjs default API 3137/inspector port+6000, honors GAME_TEST_PORT/GAME_TEST_INSPECTOR_PORT/GAME_TEST_URL; tests/local-worker-config.mjs derives local-only config and fresh state. Validate generated config/realpath, --local and unique persist root, no remote:true/remote URL/credentials or inherited shared service state; same logical local D1/Queue/DO IDs safe ONLY when underlying persistence/process isolated, not proof by name/port alone. Check available ports before start and ownership after bind (race failure hold/reallocate, not kill foreign process). Browser verify actual supported override and unique user-data/output; if fixed port/shared build or unsupported override serialize Browser runs. Same worktree's own API shard stays existing serial. No new runner/CI/Cloudflare binding or resource; no hosted gameplay, cleanup, reset, live model, performance or deploy capability. Stop/join owned subprocesses, verify port release, no pending writes, retain needed evidence, remove only owned clean ephemeral worktree/state with applicable authority; never delete dirty/unknown or another worktree.

### 8.5 Single integration lane and exact evidence

Manager is single domain integration owner and sole deployable-domain-ref writer during approved pilot; workers deliver immutable candidates on task refs/local commits, not domain/Main. A current Agent executing old workflow must finish or explicitly transition at safe boundary before pilot starts; no racing direct domain push. This narrow exception to existing single-Agent Agent-push workflow needs explicit Owner adoption and corresponding domain workflow/Design scope reconciliation by its owner. Normal delivery continues otherwise.

On individual delivery, Manager verifies frozen candidate actual diff vs pinned base, full spec/standards, actual focused tests and required predecessor/contract versions. Record PREPROMOTION_REVIEWED (not ACCEPTED if exact CI/Stage required). Select only candidate's scoped reviewed change and necessary previously accepted dependencies; never combine unreviewed siblings. Fetch latest Main/domain, check actual ancestry/diff, preserve active work; integrate candidate in Manager-owned domain worktree under serial integration reservation via normal merge or accepted-scope commit mapping, resolving mechanical conflicts without altering semantics; re-review substantive changed patch or return to responsible Agent. Do not promote local-only candidate. One authorized push to existing feature/smart-bot-player or ux3, exact new SHA recorded; no worker deploy. Existing Staging workflow/lock/exact-SHA/ancestry/migration guards and reserved device window unchanged. Do not move domain material while that candidate needs exact-source Stage completion/readback; independent local coding continues. Verify actual run and required receipts, then Manager independently records final engineering acceptance or same-task repair. If failed, keep failed candidate quarantined from other promotions; no force reset, no unrelated combined push or fake acceptance; follow normal in-scope repair or authorized revert. Release dependents only when exact required level (including actual Main merge if specified) exists. Record mapping from task SHA -> integrated domain SHA -> PR candidate -> merge -> actual CI/CD, revalidate affected checks at each changed candidate. Reuse still-valid evidence; no new gates or duplicated routine review. R7 accepted-scope PRs to Main only, normal Main required CI and automatic CD under applicable authority; no direct Main push/automatic merge. For shared Staging both Managers retain fixed common lock, no second lane. Local tests/accepted code/CI/Stage/device/activation remain distinct.

Rollback pilot: stop new reservations, settle/quarantine active writers, preserve task artifacts/authority/receipts and remaining budgets, return to one Agent and original workflow; close only verified-owned clean task refs/worktrees after needed evidence preserved and permitted. No retroactive rewriting ledger, no automatic merge, migration or deployment, no change to old accepted work.
