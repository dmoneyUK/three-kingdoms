# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D61 / AIP-D62 (2026-12-01)** under **AIP-AUTO-8**
Task: **AIP-CD-SIMPLE-01 — IN_PROGRESS**

## Current implementation

- Replaced the run-bound Staging ingress lease, access headers, paused/containment lifecycle and per-run GitHub environment gate with the fixed public AI Staging target.
- Staging remains `BOT_AI_ENABLED=false`, uses the normal Bot-add hourly limit, stays on the isolated D1 `62616495-59ea-4a9c-b669-2d3267a83cab`, and has no Production binding or migrations.
- Changed the AI Staging Cron to `*/15 * * * *`. `worker/index.ts` now performs bounded stale-room/expired-work cleanup only; it never dispatches, resumes or advances gameplay.
- Hosted mobile smoke uses the public Staging URL with ordinary room authentication/privacy checks and fails on a real Bot no-progress timeout; it does not invoke Cron recovery or test-only access probes.

## Local evidence before delivery

- Targeted Staging config/workflow/diagnostic/logic tests: **31/31 passed**.
- Targeted ESLint, `CLOUDFLARE_ENV=ai-staging npm run build`, generated-config verification, deployment-evidence fixture, maintenance fixture, and `git diff --check` passed.
- No Staging or Production deployment has been run from this worktree yet.

## Next bounded action

Commit and push this complete AIP-CD-SIMPLE-01 implementation, inspect exact-SHA GitHub Actions, then use the same delivery run for the isolated public Staging deploy and bounded Hosted smoke. Keep Staging online after the run; if the genuine AI room stalls, record the product failure and stop without Cron recovery. Production must remain skipped. Repair only task-scoped CI/CD failures, up to four material repairs, then hand off as `PENDING_REVIEW` or `BLOCKED` with exact evidence.
