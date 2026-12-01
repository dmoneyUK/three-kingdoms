# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D61 / AIP-D62 (2026-12-01)** under **AIP-AUTO-8**
Task: **AIP-CD-SIMPLE-01 — IN_PROGRESS (repair 1/4)**

## Current implementation

- Replaced the run-bound Staging ingress lease, access headers, paused/containment lifecycle and per-run GitHub environment gate with the fixed public AI Staging target.
- Staging remains `BOT_AI_ENABLED=false`, uses the normal Bot-add hourly limit, stays on the isolated D1 `62616495-59ea-4a9c-b669-2d3267a83cab`, and has no Production binding or migrations.
- Changed the AI Staging Cron to `*/15 * * * *`. `worker/index.ts` now performs bounded stale-room/expired-work cleanup only; it never dispatches, resumes or advances gameplay.
- Hosted mobile smoke uses the public Staging URL with ordinary room authentication/privacy checks and fails on a real Bot no-progress timeout; it does not invoke Cron recovery or test-only access probes.

## Local evidence before delivery

- Targeted Staging config/workflow/diagnostic/logic tests: **31/31 passed**.
- Targeted ESLint, `CLOUDFLARE_ENV=ai-staging npm run build`, generated-config verification, deployment-evidence fixture, maintenance fixture, and `git diff --check` passed.
- Initial source SHA `f69a5accc70bc692d054f44812701e3dfc4d33ca` was pushed and run `46767071345` reached the isolated Staging deployment. Lint/Fast, API, Browser, safety checks, target/D1 verification, dry-run, no-migration guard, deploy and exact version capture all passed; Production was **SKIPPED**. Captured Worker version: `ea805e31-8e78-475e-aced-2ad055cdd2a8`.
- The first Hosted gate failed before smoke because the added root-page build-SHA grep was not present in the SSR shell, although `/api/health` returned 200 and the exact deployment evidence already bound the Worker to the source tag. Staging was not closed or contained. Repair 1 removes that false-negative assertion and retains non-empty public-page evidence.

## Next bounded action

Push the repair, inspect exact-SHA GitHub Actions, then complete the public Staging health/version check and bounded Hosted smoke. Keep Staging online after the run; if the genuine AI room stalls, record the product failure and stop without Cron recovery. Production must remain skipped. Repair only task-scoped CI/CD failures, up to four material repairs, then hand off as `PENDING_REVIEW` or `BLOCKED` with exact evidence.
