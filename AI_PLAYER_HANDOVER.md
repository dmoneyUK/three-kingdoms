# AI Player — Current Handover

Branch: `feature/smart-bot-player`
Latest design read: AIP-D91; Owner's current integration order supersedes the previous S1-only handoff.

Status: **IN_PROGRESS — Production-parity Staging and ordinary Bot Hero-selection recovery.**

## Current task and evidence

1. **Main sync:** fetched both branches and fast-forwarded this isolated AI worktree from `4b8a64379818499299876034556b6ec1e5adb54e` to Main `78ac1be376bf2800bf7eb5ec1972fddacc954e96`. Main checkout was left untouched. Runtime/source paths (`worker/`, `app/api/rooms/route.ts`, `ai/`, `game/`, `db/schema.ts`, `app/page.tsx`) are identical to deployed Production source `4a59320a17c657be1db9117dcfadbf005fdc8ec2`; intervening Main commits are documentation only. The first scoped delivery is now pushed as `da5e667752d7be9342511b53f0ddc7b5f5160c94`.
2. **Staging baseline/reset:** Worker `three-kingdoms-ai-staging`, D1 `three-kingdoms-ai-staging-db` (`62616495-59ea-4a9c-b669-2d3267a83cab`), and isolated Bot Queue exist. Read-only schema comparison found Production and Staging tables/indexes/triggers structurally equivalent. The existing Staging ledger is the 19-file legacy AI chain; Production's canonical `drizzle/production` chain has 16 files. The Owner confirmed no Staging data needs retention and authorized a full Staging schema/data rebuild. Added a fail-closed reset helper pinned to the Staging Worker/D1 IDs: it resets only the exact legacy ledger and refuses partial/unexpected histories; it never targets Production. Reset and canonical migration have not yet run.
3. **Code/config prepared:** Staging uses the canonical Production D1 migration directory, same runtime flags, Worker observability/bindings, Queue delivery settings, and Durable Object class; only its Worker, D1, Queue/DLQ names/IDs and DO migration identity remain environment-specific. The AI workflow's Staging deploy job is restored; production deploy predicate is unchanged. The public lint/build/fast, API and browser commands match Main. Compared `origin/feature/smart-bot-player` with `origin/main`: existing Bot API/runtime/card regression files are unchanged and remain registered. Main's runner keeps the performance benchmark and full-match driver manual-only; neither runs in this delivery. No AI Bot regressions were removed.
4. **Hosted verification prepared:** replaced the all-Bot/Test Mode and timing-capture Hosted path with an ordinary authenticated human plus three genuine Bots. It observes automatic Hero selection, a Bot gameplay action and handoff, and private-view isolation within 180 seconds; no scheduler endpoint, Test Mode, browser, or performance metrics are used. Authenticated idle expiry now also closes stale lobby rooms (with a regression in the existing API suite), so failed setup can be cleaned; the bounded cleanup step verifies `finished`. Room credentials are written only to `$RUNNER_TEMP`, never to uploaded evidence. No runtime Bot selection fix is claimed until a Staging reproduction confirms a defect.

## Validation and next action

- Focused validation: 14/14 Staging config, workflow and sanitized evidence tests passed; targeted ESLint passed; `node --check`, `wrangler.jsonc` JSON parse and `git diff --check` passed. One local API regression attempt stopped before test execution because `dist/server/wrangler.json` was stale; the required CI API job rebuilds first. The new lobby-expiry regression remains for that exact-SHA CI run.
- **Exact-SHA CI checkpoint:** initial SHA `da5e667752d7be9342511b53f0ddc7b5f5160c94`, Actions [#47581467532](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47581467532), failed before creating jobs because `runner.temp` was referenced from job-level `env`. Repair 1 moves that path to the smoke/cleanup step environments and asserts the placement; focused workflow/safety tests are 14/14, targeted ESLint and actionlint pass (the latter ignores the `concurrency.queue` key already present on Main, which actionlint 1.7.7 does not recognize). No Staging or Production mutation occurred.
- Cloudflare: only read-only schema/migration metadata was queried so far. No Staging migration/reset/deployment and no Production write/deployment has occurred.
- Next: push the prepared workflow repair and inspect every exact-SHA job. After public CI passes, follow isolated Staging deployment, ordinary game smoke and room closure. Diagnose/fix only a Bot Hero-selection defect reproduced by that smoke. Final handoff is **PENDING_REVIEW** for AI Manager; GPP follow-up is via GitHub handover only.

## Delivery gates

- Preserve Main/`ux-v2` CI and Production deploy behavior. Feature branch may run identical lint, build, fast, API and browser smoke jobs, plus isolated AI Staging deploy only. Production deploy/migrations must remain skipped on this branch.
- No new test project, performance test, Main CI edit, Production write/deploy, UX3 edit, full-match test or concurrent Main Bot Runtime edit.
- Finalize exact-SHA CI, Staging Worker/version and ordinary-game evidence; close the exact Staging room and verify no further Bot work. Commit/push this handoff and changes. Then stop at **PENDING_REVIEW** for independent AI Manager review; GPP handoff follows only after that review passes.

## Checkpoint

Main's current `INTEGRATION_HANDOVER.md` marks Production Hero progression BLOCKED but root cause unconfirmed. It assigns Main read-only diagnosis; no conflicting Main Bot Runtime code edit is recorded. Do not infer the Staging cause until the ordinary-room reproduction yields evidence.
