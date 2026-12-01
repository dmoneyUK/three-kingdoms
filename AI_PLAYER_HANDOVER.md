# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D61 / AIP-D62 (2026-12-01)** under **AIP-AUTO-8**
Task: **AIP-CD-SIMPLE-01 — BLOCKED (Hosted AI product failure; repair budget 3/4 remaining)**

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
- Repair 1 source SHA `1b2f26efe368dd4858c54d927bcdf6e22f5ad754` was delivered in run `46768762322`. Lint/Fast, API, Browser, Staging safety checks, ai-staging build/config verification, dry-run, no-migration guard, deploy, exact-version capture and public health/page evidence passed; the `deploy` Production job was **SKIPPED**. The deployed Worker version was `0dc1489e-8cec-4f41-a8a7-f753d2789a21` with tag `aip-staging-46768762322-1-1b2f26efe368dd4858c54d927bcdf6e22f5ad754`.
- Hosted Smoke ran against the public Staging URL from `2026-12-01T23:27:48Z` to `23:44:03Z` (975 seconds) and failed the genuine one-human/three-Bot test: `[staging-safe] failed test_1 errors=1`. No Cron endpoint, recovery request, access header, temporary credential, or retry was used. The reporter deliberately emits no raw error, room token, URL, phase or revision, and the failed run produced no sanitized diagnostic attachment; therefore the exact stalled phase/revision is not available from this evidence. Under AIP-D61, the real AI-game failure is a product blocker, not a Cron/CI failure to mask.
- Staging remains online and its cleanup-only `*/15 * * * *` schedule remains configured. No Cron invocation or shutdown was performed. The existing initial plus repair-1 commits consume one repair slot; three task-scoped repair slots remain, but none is spent on this product failure.

## Next bounded action

Stop at **BLOCKED** pending AI Planner/Reviewer direction for the product-level Bot progress failure (the D62 BOT-PROGRESS-01 track is not started here). Do not use Cron to recover this smoke, do not close Staging, do not deploy Production, and do not start GET-02 or PLAY work. The next agent must first obtain a diagnostic that identifies the stalled phase/revision or implement the separately authorized Bot-progress fix before re-running this delivery.
