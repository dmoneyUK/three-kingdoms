# WTK Integration Plan — Main, Shared Staging and Production Foundation

**Plan:** GPP-INTEGRATION-01 / R3, 2026-12-05 03:28 UTC  
**Owner decision:** prepare main and its Staging/Production release foundation FIRST with a separate Integration Agent; afterwards AI Bot and UX3 Managers independently redefine their own Agent workflows against the published common release contract.  
**Status:** foundation preparation APPROVED; actual live changes, source merges and production release remain individually gated.  
**Location:** repository root, main/INTEGRATION_PLAN.md.  
**Owner of this plan:** Game Product Planner (GPP). The Integration Coding Agent is a separate executor, not a new product/architecture manager.  
**Detailed integration reference:** [GPP_INTEGRATION_01.md](docs/GPP_INTEGRATION_01.md) at immutable commit [67d6942d](https://github.com/dmoneyUK/three-kingdoms/blob/67d6942d10b882f6a9b1debfd42ee8e689dfe838/docs/GPP_INTEGRATION_01.md). Retain its product, migration, conflict-resolution, privacy, testing and release invariants. This document, including the latest execution decision below, is the **single current execution-order and foundation task authority**; it supersedes that document's initial freeze-first schedule and proposed cross-branch workflow edit ownership. Its downstream integration tasks are not released by this file. Read [AGENTS.md](AGENTS.md) and [Planner Guide](docs/GAME_PRODUCT_PLANNER_GUIDE.md). Older guides/status snapshots do not supersede this explicit Owner direction.

## Current execution decision — 2026-12-05 03:28 UTC (R3)

Owner directs the Integration Agent to work on **main**, not maintain a separate foundation development branch. INT-FND-01 is independently accepted for offline implementation: PR #3, reviewed head 1902a07604a1c898355bf7b61593e5aaa0c47241, implementation 02dddc7b273248f14f554c063cf7a5f7d86fff49, successful PR validation 47444642306. The temporary integration/foundation branch was only a safety measure for the initial CI/CD change. Its original local/push instructions in §5 and §9 are historical, not a reason to wait for another FND-01 review or to keep working there.

**Next action:** finish promotion of the accepted foundation PR into main. Recheck exact material diff, current base/head and required checks (including this documentation-only plan update if applicable), and confirm the merge itself runs validation only, with no active alternate Cloudflare Git auto-deploy path for main or other unintended cloud mutation. If operator-only confirmation is missing, request that specific check immediately; do not repeat the full offline task or require unrelated D1 schema investigation before a source-only merge. Obtain/record Owner merge approval if not already explicit. Preserve history; no force push or destructive reset. Verify resulting main SHA and exact main push CI, no deploy/migration job. Switch Integration Agent's separate clean worktree to main after promotion; do not touch the AI/UX worktrees. No new foundation branch. Do not delete the old PR branch until promotion and evidence are retained.

**INT-FND-02:** read-only actual GitHub/Cloudflare environment investigation and implementation preparation remain authorized. Report findings in main/INTEGRATION_HANDOVER.md after promotion, with docs-only pushes permitted; mark FND-01 PASS and clear stale waiting-for-review wording. If promotion is blocked, continue authorized read-only inventory and report the specific blocker to GPP/Owner rather than waiting silently or opening another branch. Live resource changes, credentials, migrations, enabling deployment, and production activation remain individually gated. Any later main source change requires GPP scope and independent review; main push is CI-only, not permission to deploy. The earlier owner-approved future integration candidate branch for Shared Staging is a release candidate mechanism, not a fourth Agent workstream; its creation is deferred until actual AI/UX source integration and is not required for FND-02. Do not rewrite either domain workflow until F3.

## 1. Why this project needs a common foundation

WTK currently has one live shared production game, separate AI Bot and UX3 development histories, and one active AI staging deployment path. They do not yet share a single release baseline. A Git branch is NOT a Cloudflare environment; a successful branch CI is NOT a production release. The latest main source is NOT assumed to equal the currently serving Production Worker. UX3 D17 and legacy UX2 have been allowed to deploy the shared production target without main promotion. The new model ends this practice.

AI work provides genuine server-controlled deterministic Bot seats, D1 work/lease/budget fencing, canonical Hero/action execution, Durable Object wake ownership and Queue transport. UX3 provides the new RoomSession/Gateway/Store, presentation and GameRoom component architecture, host-controlled Test Game and the current accepted UX semantics. The eventual integrated product preserves both. We are not redesigning either domain, rewriting game rules or conducting performance work during foundation preparation.

## 2. Source and environment inventory — repository evidence, not live account readback

Observed remote HEADs before this planning commit (refresh at execution):

| Ref | HEAD | Current role and state |
| --- | --- | --- |
| main | 67d6942d10b882f6a9b1debfd42ee8e689dfe838 | Old product source and cross-domain planner documents; last change docs-only. |
| feature/smart-bot-player | 4f46ad9dec655b802a3eef8edb88171a563b17a3 | AI D86 delivery-policy corrective unit, after D85 safety/functional review. |
| ux3 | 4570816920b6df404b39bf0828dc74431acf1f10 | Lord Badge Manager acceptance, public Draw Journey newly released. Do not interrupt it. |
| ux-v2 | f8dbda6f90f33d9ca1b4421a1884447aa2e06c3f | Legacy UX semantics/history; old direct production deploy remains in source. |

Prior exact green material evidence: AI D85 dbaa6c84 / Actions 47413852984, production skipped; UX3 FE-19 455387d0 / 47402653399; Lord Badge 0f730eda / 47425179386, D17 success. These are historical evidence, not current frozen merge pins. AI already contains pinned UX3 W1–W3 ancestor 0a08e7960725988584dc740c0cfa5f8f6969ff98, not latest W4 and later features. Reconcile source before first product merge; no moving HEAD merge.

### 2.1 Main and legacy UX2

Source: [main wrangler.jsonc](https://github.com/dmoneyUK/three-kingdoms/blob/67d6942d10b882f6a9b1debfd42ee8e689dfe838/wrangler.jsonc) and [main deploy.yml](https://github.com/dmoneyUK/three-kingdoms/blob/67d6942d10b882f6a9b1debfd42ee8e689dfe838/.github/workflows/deploy.yml).

- Worker name: three-kingdoms; URL: https://three-kingdoms.dai-jinge.workers.dev.
- D1 binding DB: three-kingdoms-db; ID 3151997a-f69e-4a45-ab51-9e4fd062aeb3; migrations_dir drizzle.
- Root Worker config has no Bot DO/Queue bindings or Bot enable flags.
- Main workflow runs Lint/Fast, API, Browser, then deploy on push to main OR ux-v2; it runs db:generate, remote production migrations and Worker deploy. The ux-v2 workflow has the same direct production authorization in source.
- Main is therefore not yet protected as a sole production release authority. Do not push material main changes until old deployment paths are externally contained. Markdown-only planning commits are excluded by the observed paths-ignore; that is not a general deployment safety boundary.

### 2.2 AI Bot development branch

Source: [AI wrangler.jsonc](https://github.com/dmoneyUK/three-kingdoms/blob/4f46ad9dec655b802a3eef8edb88171a563b17a3/wrangler.jsonc), [.github/workflows/deploy.yml](https://github.com/dmoneyUK/three-kingdoms/blob/4f46ad9dec655b802a3eef8edb88171a563b17a3/.github/workflows/deploy.yml), [AI design](https://github.com/dmoneyUK/three-kingdoms/blob/4f46ad9dec655b802a3eef8edb88171a563b17a3/docs/AI_PLAYER_DESIGN.md).

- Root production config points to same Worker/D1 as main; branch's production job excludes AI branch itself.
- Named environment ai-staging: Worker three-kingdoms-ai-staging, public URL https://three-kingdoms-ai-staging.dai-jinge.workers.dev, preview URLs disabled. D1 three-kingdoms-ai-staging-db, ID 62616495-59ea-4a9c-b669-2d3267a83cab.
- BOT_PROGRESS_DO -> BotProgressAlarm, SQLite class migration tag aip-bot-progress-v1. BOT_CONTINUATIONS -> queue three-kingdoms-ai-staging-bot-progress; consumer batch size 1, timeout 1s, max retries 10, DLQ three-kingdoms-ai-staging-bot-progress-dlq. Preserve actual scheduler contract; no new services or cap changes.
- BOT_AI_ENABLED=false; BOT_DEMO_ENABLED=true; BOT_TEST_MODE_ENABLED=true; BOT_DIAGNOSTICS_ENABLED=true and BOT_DIAGNOSTICS_PRIVATE_STAGING=true. Metadata binding CF_VERSION_METADATA; logs enabled, invocation logging off. These are existing flag names and semantics, not a future UX design. No live model calls.
- AI push runs branch CI then applies isolated Staging D1 migrations, deploys, verifies target/version, performs bounded hosted smoke and exact-room cleanup. D86 restores one hosted smoke per substantive delivery; preserve current task scope until Manager completes or reconciles it.
- AI Staging is the preferred resource set to reuse for Shared Staging after operator confirms actual bindings, ledger and safety. Do not copy production data, rename/delete existing resources or deploy older main code onto this database.

### 2.3 UX3 development branch

Source: [UX3 wrangler.jsonc](https://github.com/dmoneyUK/three-kingdoms/blob/4570816920b6df404b39bf0828dc74431acf1f10/wrangler.jsonc), [UX3 workflow](https://github.com/dmoneyUK/three-kingdoms/blob/4570816920b6df404b39bf0828dc74431acf1f10/.github/workflows/ux3-ci.yml), [UX3 design](https://github.com/dmoneyUK/three-kingdoms/blob/4570816920b6df404b39bf0828dc74431acf1f10/docs/UX3_DESIGN.md).

- Root config points to same production Worker and D1 as main.
- Named ux3-staging config: three-kingdoms-ux3-staging, three-kingdoms-ux3-staging-db, sentinel ID 00000000-0000-0000-0000-000000000000, workers_dev=false, preview_urls=false. Existing guard builds/validates this offline preparation target; do not claim it is a usable provisioned staging environment.
- D17 workflow on ux3 pushes runs staging config guard, full lint partitions/build/Fast, API, Browser then deploys the shared production Worker directly; no remote D1 migration in that D17 job. The latest actual production schema may reflect previous UX2 deployment migrations. D17 health/root smoke without build marker cannot prove the currently serving SHA.
- Current UX3 work continues under its own Manager until safe boundary. Integration Agent must not edit UX3 source, guide, workflow or handover. The Manager will own later workflow transition.

### 2.4 Facts still requiring human operator readback

GitHub config and historical successful CI do not prove today's Cloudflare resources, Worker source/version, GitHub Environment permissions, token scopes, resource limits/cost, actual D1 applied ledger, active rooms or queue/alarm state. Obtain sanitized identifiers and read-only metadata with human present. No secrets, raw production records, private hands or roles in docs, logs or prompts. Do not use production data as test fixtures. Do not silently mark an unknown as PASS.

## 3. Target architecture and mode separation

```
main (protected, released source)
    | sync main at safe boundaries
    +----------------------+----------------------+
    |                                             |
feature/smart-bot-player (CI only)             ux3 (CI only)
    | reviewed domain commits / exact SHA           |
    +----------------------+----------------------+
                           |
                  integration (candidate)
                           |
                  Shared Staging (one reserved SHA)
                           |
                 independent review + Owner acceptance
                           |
                  protected PR to main
                           |
                  explicit Production release
```

| Branch | Normal CI | Remote deploy after transition |
| --- | --- | --- |
| main | PR/push full validation | Production only, separate approved exact-SHA release; never auto-deploy merely on push. |
| integration | full integrated validation | Shared Staging only, after release gate and reservation. |
| feature/smart-bot-player | own domain and common regression CI | none |
| ux3 | own domain and common regression CI | none |
| ux-v2 / review / temporary refs | read-only history or authorized CI | none |

There are two regular live environments, not two separate products and not a third environment for each developer. Use one common release contract but independently isolated resources.

| Resource | Production target | Shared Staging target |
| --- | --- | --- |
| Worker | three-kingdoms (existing) | reuse three-kingdoms-ai-staging if verified; no rename required |
| D1 | three-kingdoms-db, existing ID above | existing AI staging D1, ID above |
| DO | production-only BotProgressAlarm namespace, to verify/provision before Bot activation | existing Staging BotProgressAlarm |
| Queue/DLQ | production-only names and consumers, to verify/provision | existing AI Staging queue/DLQ |
| Credentials | protected production release environment only | separate protected staging release environment only |
| Test mode | retained for authorized testers; fail closed until server authorization is proven | UX3 Test Game + authorized all-Bot fixture |
| Normal Bot | ordinary host Add/Remove Bot enabled after runtime and functional readiness | same normal gameplay behavior |
| Live model | disabled | disabled |

Normal Game and Test Game are product modes, not deployment environments. Normal human-only and human+Bot room use identical canonical server rules; no special AI mode or forced Bot addition. Existing 4–6 Classic seats, ≤3 normal Bots and safety limits retained. Test Player is host-controlled, Bot is server-controlled; never mix these in one roster or switch into real human/Bot identity. Staging supports existing testing features; Production Test Game requires explicit server-enforced tester authority, not host status or hiding controls. Production never exposes local fault injection, fixed hosted fixture or private diagnostics. AI runtime availability must fail closed for new Bot admission if required bindings unavailable, without breaking human-only gameplay. No performance/benchmark/load work; no live OpenAI.

## 4. New execution order (environment first)

| Phase / ID | Responsible | Deliverable / gate |
| --- | --- | --- |
| F0 / INT-FND-00 | GPP + human operator, Agent assists exact preflight | read-only inventory, operator lockout plan, current live version and rollback target. Start now; no feature freeze needed for read-only preparation. |
| F1 / INT-FND-01 | Integration Agent | offline main release foundation PR, no game source changes; CI-only validation and fail-closed deploy contracts. First scoped coding unit below. |
| F2 / INT-FND-02 | human operator + Integration Agent | verify external lockout, protected environments/ref permissions, distinct resource plan and safe staging/production configuration; activate only explicitly approved setup. Main foundation merged only after review; no production game deploy. |
| F3 / INT-FND-03 | GPP | publish common release contract, exact main foundation SHA, environment identifiers, required checks, approved deployment route and known gaps. Independent acceptance. |
| M1 / INT-WORKFLOW-AI | AI Manager + own Agent | redefine AI workflow/guide/task gates, retire AI-owned direct staging/production paths, retain functional regression and smoke evidence requirements through centralized pipeline; no Integration Agent edits. |
| M2 / INT-WORKFLOW-UX | UX3 Manager + own Agent | redefine UX3 workflow/guide/task gates, retire D17 direct Production and sentinel preparation path when safe, preserve full lint/CI/phone gates; no Integration Agent edits. |
| I1 / INT-00/02 | GPP + both Managers + operator | safe boundary, freeze exact reviewed source SHAs, complete migration mapping using actual ledgers, product gap decisions. |
| I2 / INT-03/04/05 | Integration Agent + separately released domain Agents | combined code, migration compatibility, normal Bot + test authorization, unified functional/safety tests and final environment binding configuration. |
| I3 / INT-06 | GPP + operator + Managers | deploy exact combined candidate to Shared Staging only after approved migrations; one reserved version and joint acceptance. |
| I4 / INT-07 | Owner + operator | protected main promotion, production readiness/rollback, explicit production release. |
| I5 / INT-08 | both Managers + Integration Agent coordination | sync both dev branches to released main, CI-only, preserve history; archive UX2 when reconciled. |

F0–F3 do not require completion of all AI/UX features, source merges or database migration implementation. Managers continue existing bounded tasks until the coordinated permission cutover safe boundary; do not interrupt or revoke active task authority mid-write. GPP schedules pause of old deploy workflows with both Managers before F2, after current authorized jobs finish or are safely contained. If additional work is in flight, reconcile it, do not overwrite. F3 is a **release infrastructure readiness** gate, not a claim that the integrated game already runs on either target. Shared Staging can continue serving last verified AI version until the approved combined candidate replaces it. Production must continue serving its last known safe version; do not deploy outdated main to prove foundation readiness. A production Bot-ready runtime needs later approved code/schema/bindings. Preparation of resource definitions does not automatically provision them.

## 5. First Integration Agent task — INT-FND-01 (offline foundation preparation)

**Release:** Owner's preparation direction authorizes this bounded offline preparation only. GPP pins source base below. No cloud writes, merge to main or remote workflow execution from this task.  
**Base:** main commit containing this root plan (resolve and record exact immutable SHA; verify only this Markdown delta from 67d6942d, otherwise stop for GPP re-pin).  
**Worktree:** separate local worktree, proposed branch integration/foundation; do not push until F0 operator readback and GPP explicit PR-push gate. Never use AI/UX worktrees.  
**Allowed paths:** .github/workflows/deploy.yml, new .github/workflows/wtk-release.yml, new scripts/verify-wtk-release-contract.mjs, new tests/wtk-release-contract.test.mjs, new docs/WTK_RELEASE_CONTRACT.md, own INTEGRATION_HANDOVER.md. Changes restricted to release engineering and offline tests. Root wrangler.jsonc, existing migrations, gameplay, package locks, AI/UX files untouched in this first slice. If a required path is outside allowlist, report exact reason, do not expand independently.

Implement these steps:
1. Confirm main pinned source and old workflow branches/triggers; read existing full workflow and tests. Record expected release event/ref/permission matrix from §3. Do not perform an independent architecture audit or select alternate branch model.
2. Convert main-owned deploy.yml to validation-only, preserving existing Lint/Fast, API, Browser, build and artifacts with exact checkout and current dependency versions. Remove old remote db:generate/migrate/deploy steps from this proposed main foundation diff; no change to game tests or test assertions. Define common CI check names and no deploy secrets in PR/push validation.
3. Prepare wtk-release.yml fail-closed release skeleton for two distinct protected environments. Explicit workflow_dispatch with environment/immutable SHA, enforce correct dispatch ref, exact SHA reachable from approved branch tip at release, corresponding required exact-source successful validation, artifact/config provenance and explicit operator approval. Staging entry only integration; Production entry only main. During FND-01 both actual cloud mutation paths must remain disabled; no Cloudflare action, credentials, remote DB or hidden bypass may execute. Do not add repository secret fallback. Document later gated activation conditions; no fake placeholder claiming release. No main push auto-production. Reserve fixed per-environment serialization and document separate human testing reservation (job lock alone does not protect multi-hour human test).
4. Implement offline guard with tests for positive authorized metadata shape (not execution) and negative branch/ref/event, wrong SHA, missing proof, stale run, incorrect environment, forbidden prod/stage target or sentinel ID, unapproved migration and disabled release. Keep all actual mutation disabled even if metadata valid. Verify current main config production target and expected future shared staging identifiers; do not pretend old main has Bot bindings. Use Node built-in tests; no new npm dependency or GitHub API network in local tests.
5. Write docs/WTK_RELEASE_CONTRACT.md with CI job names, event/branch matrix, exact SHA/artifact evidence, environment names (proposed wtk-staging / wtk-production), expected resource allowlists, secret access boundary, lockout/activation requirements, reservation ownership and migration handoff. Mark what is offline prepared versus verified live. This is common interface document, not AI/UX Manager workflow.
6. Run node --test tests/wtk-release-contract.test.mjs, node --check scripts/verify-wtk-release-contract.mjs, offline YAML parse/validation using available tools, git diff --check. Verify no workflow has actual cloud mutation path in foundation patch, no existing test regression weakened. Record commands/results and exact changed paths in local INTEGRATION_HANDOVER.md. One coherent local source patch/commit, no push until GPP gate. After authorized PR push run exact-SHA full CI with deploy skipped; default 1 initial + up to 4 evidence-driven repairs, no self-reset. STOP for GPP review. Do not proceed to F2 or edit feature branches.

No actual Cloudflare operations, production deployment, resource creation, DB migration, secrets, paid plan, full-match, performance testing or optimization. No background promise, no direct main write, no force-push. If operator cannot prove old deployment authority contained, retain local patch and report blocker. This avoids a material main push accidentally invoking old auto-deploy workflow.

## 6. Human-supervised infrastructure preparation — INT-FND-00/02

GPP prepares and independently checks the operator record. Integration Agent can carry out only individually specified authorized operations with operator present, otherwise operator acts directly.

A. Readback: actual Worker names, deployed version IDs and source evidence, Cloudflare Git deployment triggers and manual tokens, D1 IDs/schema/migration ledger, DO bindings/migration tags, Queue/DLQ producer+consumer identities and outstanding work, existing Cron and active rooms, plan limits/cost and access controls. GitHub repo/branch rules, environment protection support, existing Actions running/queued jobs, token exposure through old branches. No raw data or secret values.

B. Lockout before any material foundation merge: coordinate safe current jobs with Managers; externally disable old branch deploy authority and stale queued/rerun access; remove repository-wide deploy-secret fallback or revoke/rotate as appropriate, with explicit operator authorization; restrict new credentials to correct protected release path, not simply an environment name a branch can select. Verify Cloudflare Git auto-deploy is not an alternate bypass. If GitHub plan cannot enforce desired protection, keep manual human restricted release instead. Do not stop live Workers merely to disable old CD. Preserve last safe serving version.

C. Prepare main/integration foundation, required review checks, protected refs, wtk-staging and wtk-production environments (names proposed; GPP records actual names). Separate least-privilege tokens, no sharing prod/staging data or queues/DO. Prefer reuse existing staging. Production Bot runtime resource provisioning is separate explicit operator gate; no assumption of unlimited resources or new paid services. Confirm rollback target and actual database compatibility. FND-02 activation task and allowed files are released only after FND-01 review and operator evidence.

D. Verify branch/credential enforcement, negative tests with no remote mutation, successful CI-only main foundation, deployed version unchanged unless a separately authorized safe action occurred. If a live test is necessary, GPP specifies exact environment, SHA, operation, rollback and time bound. No deploying old main into either live environment as test. Report F3 foundation readiness separately from integrated game readiness, including outstanding items and who approves next.

## 7. Domain workflow redesign (only AFTER GPP publishes F3 common contract)

Each Manager owns their own documents and Coding Agent. Integration Agent supplies common contract and does not rewrite domain workflows. Do not drop existing safety or acceptance checks to accommodate the change.

AI Manager: update AI_PLAYER_DESIGN.md, AI_PLAYER_AGENT_WORKFLOW.md and AI_PLAYER_PLANNER_REVIEWER_GUIDE.md on own branch as appropriate, and assign scoped workflow-source changes to own Agent. New task starts from latest released main at safe boundary; exact-SHA branch CI only; no branch Staging deploy/remote D1, no repo credentials. Preserve AUTO-9, D74/D81/D85 fencing, 1 bounded hosted smoke when centralized release requires it, no automatic full-match, no perf, no loss of AI tests. Hand over exact reviewed source + interface/migration manifest to GPP for integration. Hosted acceptance now tied to reserved combined Staging SHA; distinguish own-source CI and integrated proof.

UX3 Manager: update UX3_DESIGN.md, UX3_AGENT_WORKFLOW.md and UX3_MANAGER_GUIDE.md on own branch as appropriate, assign workflow-source changes to own Agent. Replace D17 direct Production with CI-only and central staging candidate; retire sentinel environment preparation only after common guard equivalent and actual source reconciled. Retain full-rule lint partition, Fast/API/Browser, FE-19 architecture, accepted UX2 semantics, real phone gate, independent Manager review. Hand over exact reviewed SHA and compatibility manifest. Neither Manager merges the other's branch or performs direct deploy. GPP checks actual branch workflow diff and no access to cloud credentials, not just prose.

Manager transition is a bounded safety change after F3, not authority to reopen old accepted tasks, change gameplay or expand performance work. Sync common main release foundation at safe boundary as needed; preserve histories and in-flight work. Further game code sync follows first combined main release.

## 8. Downstream merge / migration / release constraints

Retain detailed contracts in [GPP_INTEGRATION_01.md](docs/GPP_INTEGRATION_01.md), especially sections 7–11. Not released now.

- Main + AI + UX3 initial merge on integration uses pinned exact reviewed SHAs, true merge ancestry, no blanket ours/theirs, no forced reset. GPP and Managers decide semantic conflicts; Integration Agent implements. Main-only changes must survive. Test union by actual registration and assertions, not only counts.
- Known duplicate logical migrations: UX3 0013_fancy_marvel_zombies = AI 0016_ux2_shared_response_window_submissions; UX3 0014_lovely_lily_hollister = AI 0017_confused_marvel_boy. AI 0013 identity, 0014 work, 0015 rate limits, 0018 budget table rebuild are separate. Actual production ledger unknown. Never concatenate or blindly rename/replay/delete already-applied migrations. GPP/operator design canonical lineage and compatibility plan using actual read-only schema/ledger; test empty DB, UX-like, AI-like and partial/unknown states locally. No remote migration until exact approval and rollback point.
- Preserve canonical Human/Bot executor, D85 atomic work/budget and final Hero CAS, DO/Queue ownership, FE-19 client state, accepted UX2 card/H4/PAC/Console, privacy and normal/test separation. Fix missing server authorization through AI Manager; UI through UX Manager; do not duplicate engines or Gateway.
- First combined staging candidate passes exact full CI and isolated migration/bindings, normal human/Bot and test-mode functional/safety, one bounded hosted smoke with exact-room cleanup, phone review. No automatic full match or performance benchmark; D71 requires separate authorization for full-match. Staging candidate locked across human testing window. Main promotion via reviewed PR with verified tree equivalence/CI; only explicit Owner production release triggers mutation.
- Production backup/recovery point, active-room drain or proven compatibility, separate queue/DO, exact migrations and rollback plan approved by operator. No rollback that blindly restores database and discards later writes. Never enable public Bot until runtime and necessary normal game paths verified. Both dev branches sync released main after promotion, via reviewed merge and CI only. Legacy UX2 retired from deploy after history reconciliation.

## 9. Integration Agent startup

Copy the following into a new independent Codex session:

```
You are WTK Integration Coding Agent. Game Product Planner is your manager.
Repository https://github.com/dmoneyUK/three-kingdoms
Read main/AGENTS.md, main/INTEGRATION_PLAN.md, main/docs/GAME_PRODUCT_PLANNER_GUIDE.md and the linked detailed integration plan. R2 environment-first order in root INTEGRATION_PLAN.md controls.
Current authorized task INT-FND-01: offline main release foundation preparation only, follow §5 exact scope and stop conditions. Create a separate local worktree from the pinned main document commit after verifying ancestry. Do not modify existing AI or UX worktrees/branches, their guides or handovers. No remote push until GPP explicitly releases PR-push gate after human operator lockout. No main merge, cloud credentials, resource operation, remote migration, deploy, performance or full-match testing.
Implement offline release/CI guard and common contract only, run prescribed local tests, record local INTEGRATION_HANDOVER.md with exact baseline, paths, evidence, blockers and next required permission. STOP for GPP review. Do not select or start any later phase.
```

**Handover:** GPP owns this root plan and common sequencing. Agent owns its own local handover during FND-01, and later its authorized integration ref handover. Existing AI and UX Managers retain their current task authorities; no automatic task cancellation or remote action from this Markdown commit. Performance project remains separate with human oversight. 
