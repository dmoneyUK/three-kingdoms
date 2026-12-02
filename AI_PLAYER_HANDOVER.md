# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D61 / AIP-D62 (2026-12-01)** under **AIP-AUTO-8**
Task: **AIP-CD-SIMPLE-01 — IN_PROGRESS (repair 4/4)**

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
- Staging remains online and its cleanup-only `*/15 * * * *` schedule remains configured. No Cron invocation or shutdown was performed. The initial delivery plus repairs 1–3 are already material submissions; this is the final (repair 4/4) slot.
- Owner-directed repair 2 addresses the concrete Hosted stall: the prior one-step post-write wake could consume the first Bot action but could not wake consecutive Bot actions because internal Bot writes bypass the Worker POST hook and the new Cron is cleanup-only. The room-scoped wake now uses the existing bounded `BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP` cap (4), retaining the canonical executor, lease/CAS, action budget and no-Cron recovery. Focused post-write scheduler assertions were updated to prove the bounded four-step continuation.
- Repair 2 CI run `46773555957` exact SHA `c3fe1b52ccfd972f24a2278db56aff080c10821a` passed Lint/Fast, API, Browser, Staging safety/config/build/deploy/version/health checks and kept Production **SKIPPED**, but Hosted Smoke still failed after 555 seconds with the reporter's generic `errors=1`. Repair 3 adds the required fixed-phase safe failure fields (code, phase, status, opaque action revision, seats, pending kind, elapsed time and label) and a regression test; it does not expose room codes, tokens, URLs, headers or private state.
- Direct public Staging evidence after repair 3 (no Cron or recovery request) reproduced the product failure. Room `UFE6H` ended at `status=playing`, `phase=play`, `turn_seat=3`, `pending=NULL`; its five `bot_work` rows were all `consumed`, `actions_reserved=5`, and the latest committed event was an equipment play while the Bot still owned the turn. The same shape was observed in `AYMJX`; only read-only D1 queries were used. This is a lost consecutive post-write wake, not an unsupported decision or a human response.
- Final repair 4 adds a fixed three-pass room-scoped post-write continuation. Each pass reuses the existing four-step scheduler cap, room lease/CAS, action budget and canonical executor; it stops immediately on a zero-step wake and never invokes Cron, sleeps, adds a public route or changes Production. Focused scheduler tests prove the 12-step hard cap and zero-step stop.

## Next bounded action

Run the focused post-write scheduler tests and targeted lint/diff checks, commit and push repair 4, then inspect exact-SHA CI and the bounded public Hosted Smoke. Do not invoke Cron recovery or deploy Production. Repair budget is exhausted after this source change; if Hosted remains red, record the exact safe failure and submit `BLOCKED — product/runtime evidence` for independent review rather than masking it or changing tests.
