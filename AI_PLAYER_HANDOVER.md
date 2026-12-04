# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`

Design: **AIP-D81**

Task: **AIP-TEST-LIFECYCLE-01 — IN_PROGRESS (late-writer correction)**

Base source SHA: `22e421333a7213775f627d0ec808d199b772a683`

## Current bounded scope

Close D81's specific late-writer gap in `executeBotProgressOne`: fence new Bot Work insertion, lease validation, claim and budget writes against current active room state and a fresh owned room lease. Re-read state on a rejected guarded insert. Add deterministic actual-D1 T16/T17 regressions proving a closed-room late writer cannot recreate work and an expired/taken-over lease cannot write, while a valid owner progresses once. Preserve stale completion, natural terminal, D80 lifecycle and existing runtime behavior. No Scheduler/Queue/DO redesign, schema/resource/Cron change, broad engine edits, browser or direct remote SQL.

## Execution record

- D80 normal delivery was Manager-reviewed at base SHA `22e421333a7213775f627d0ec808d199b772a683`; exact Actions run `47193911793` and Staging Smoke passed. Manager identified this one source-supported unguarded `bot_work` insert; successful D80 smoke did **not** exercise or prove the race.
- D81 corrective submission round starts from the base above. The prior D80 round's initial commit and two repairs are preserved in history; Owner has reset this corrective round to **0/4 repairs used**. Complete one D81 implementation submission, then follow AUTO-9 exact-SHA CI/CD and in-scope repairs.
- D81 source and T16/T17 regressions are implemented. T16 first ran against a temporary reproduction of the old unconditional INSERT and failed as predicted: one pending `bot_work` row was recreated after the authenticated stop reached `finished`. Restored guarded code passes T16/T17 on actual local Worker/D1/DO/Queue bindings (**2/2, 0.85s**); D1 lease expiry and takeover/watchdog advancement are explicitly synthetic local boundary injections, while lifecycle closure uses the authenticated route and valid successor action uses the real DO/Queue runtime. Closure leaves zero work/active lease/Alarm or post-close game/audit revision; old owner cannot reserve/claim and the successor acts once.
- Implementation fences the initial room lease, missing-work insert, attempts-exhausted update, stale-work cleanup, budget reservation/marker, and claim with exact room id/code, genuine Bot id/seat, owned token and fresh pre-write clock values. When the insert loses its fence, the runtime rereads room/lease state and returns terminal/missing idle or a bounded room-lease deferral. Scheduler, Queue, DO, schema, card strategy and UX3 remain unchanged.
- Final local evidence: `npm run build` PASS; `npm run test:fast` **1125/1125** (38.84s); `npm run test:bot:runtime` **34/34** (15.81s; C07 local sustained smoke 4.12s / 15 committed revisions); `npm run test:bot:cards` **33/33** (9.81s); targeted ESLint and `git diff --check` PASS. The first Fast run observed an `ai-staging` `dist` artifact left by the runtime runner; rebuilding the default local artifact and rerunning Fast passed. No remote CI or deployment has run for D81 yet.
- Latest design tip reviewed: `4a346fdb` (AIP-D82). It confirms D81 remains the sole active task and queues hero latency for later, but says not to deploy while the Owner's manual AI Staging test is active. A feature-branch push automatically starts isolated Staging, so the completed local change is held from push/deployment until that test is finished. Production remains untouched. Current D81 round: initial material submission not yet pushed; autonomous repairs **0/4**.
- Locally committed complete D81 implementation: `5e20dcac28335808bed92d23fb400f23b9ddf31f`. It is not yet the remote submission SHA; no GitHub Actions run or deployment has started.

## Exit evidence

After the Owner's active Staging test ends, push complete source and Handover together; inspect all exact-SHA CI jobs, isolated Staging deployment/Hosted Smoke and automatic room closure, with Production skipped. Local lifecycle/model, 34 runtime, 33 card, Fast observer/model and sustained-smoke validations are complete. Keep D64 180/210-second bounds and AUTO-9 repair count. Set `PENDING_REVIEW` only after all delivery gates pass; do not self-accept or start hero expansion/UX3 sync.
