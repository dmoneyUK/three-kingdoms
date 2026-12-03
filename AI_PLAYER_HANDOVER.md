# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`  
Design: **AIP-D74**  
Task: **AIP-BOT-RUNTIME-01 — IN PROGRESS**

## Current repair

- Base source: `6ac05cbdb264358325b206c9ab5f914384f605fa`; the current observer fix and regression are locally validated and await source commit. Initial implementation plus repairs 1–2 are submitted; this is repair 3/4, leaving one source repair submission after it.
- `app/api/rooms/route.ts` now counts only seated genuine Bot participants for `seatCount`, `selectedHeroCount`, and `heroComplete`. The Test Mode controller has a `players` row but seat `-1`; it must not make the four-seat completion predicate impossible.
- `tests/api/bot-runtime-integration.test.mjs` adds an unrestricted actual Worker/SQLite DO/Queue case that waits only for the D64 30-second hero-selection ceiling. R01's existing one-message Queue fault fixture is preserved unchanged.

## Hosted failure and evidence

- Exact-SHA run `47001481528`, source `6ac05cb…`: Lint/Fast, API and Browser jobs passed. Staging safety/build/target/dry-run/migration/deploy/health passed; deployed version `0267b80c-80a3-4801-ae0e-4b3e2b7ff374`. Production was `SKIPPED`.
- The 180-second hosted smoke failed only its final `heroComplete` assertion. A bounded read-only D1 query of that test room, taken after the smoke ended, showed `playing` / `play-struck`, 4 genuine Bot seats with 4 selected Heroes, turn epoch 4, 211 audit rows and 37 consumed Bot Work rows. The smoke failure therefore came from observer counting, not proof of a Bot stall. The room had continued progressing after the runner exited; do not describe this as a full-match run.
- The preceding hosted failure on `f9ae493…` was a separate observer false positive: an old-revision pending row was treated as the current action's deadline. Repair 2 fixed it by matching canonical Bot actor and exact action revision.

## Local validation

- New observer regression: actual local Worker/D1/SQLite DO/Queue, 4/4 Bot Heroes and observer completion passed in 0.46s.
- Preserved R01: actual local Worker/D1/SQLite DO/Queue, one canonical Hero action and durable successor passed in 0.43s.
- Full local Bot runtime shard: 12/12 passed in 7.54s; isolated AI Staging build took 6.82s. Targeted ESLint and `git diff --check` passed.
- An intermediate attempt to extend R01 to all four Heroes failed because that test intentionally limits delivery to one Queue message. It was reverted; a separate unrestricted real-runtime regression now covers completion.
- No full match or browser Bot debugging was run. No local runtime process remains.

## Resource and release limits

- No new Cloudflare resource, migration, Cron, Production change or plan change. Existing isolated AI Staging remains the deployment target.
- Worker settings show standard usage with no explicit `limits.cpu_ms`; actual account tier/effective CPU limit is not verified. Wrangler subscription access returned 403 for billing permission. A prior D1 snapshot was 794,498 rows read and 11,844 written in 24 hours for this Staging database only; it is not account-wide usage. Queue daily usage is not available from inspected Wrangler info. Do not claim Free-tier CPU or quota safety from these samples.
- The Cloudflare dashboard OAuth request for additional GitHub `user:email` permission remains unapproved; no new account permission was granted.

## Next action

Commit and push this locally passing repair, then verify all jobs for its exact source SHA, isolated Staging deployment/health and bounded D64 smoke; verify Production remains skipped. Diagnose any new hosted failure from its exact trace before using the final repair slot. Refresh this handover with the source SHA, run, actual smoke evidence and remaining budget. Do not mark `PENDING_REVIEW` until all D74 gates pass; do not self-accept or start another task.
