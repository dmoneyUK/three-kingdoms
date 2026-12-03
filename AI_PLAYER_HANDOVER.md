# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`  
Design: **AIP-D74**  
Task: **AIP-BOT-RUNTIME-01 — IN PROGRESS**

## Current delivery

- Latest pushed source: `7fb4e9b2403597abda6524a07f2729675c149f04`; repairs 1–3 of the four allowed repairs are submitted. One material repair remains. The repair 4 candidate is local and not yet committed.
- Repair 4 changes only the headless smoke fixture and its local runtime runner: four real Bot seats receive two standard Attack and two Dodge cards each; the runner disables the hourly add cap only in its disposable local D1. The regular API suite still checks the default cap. A local callback registers the Test Mode room for cleanup.
- Prior exact-SHA run `47005708395` for `7fb4e9b…`: Lint/Fast, API and Browser passed; isolated Staging safety/build/target/dry-run/migration/deploy/health passed; Production was `SKIPPED`. D64 smoke failed at 180s with 2 public turn epochs. A later bounded read-only D1 snapshot showed four selected Bot Heroes and continued game progress; this did not prove the smoke threshold or permanent stall.

## Local validation of repair 4 candidate

- `GAME_TEST_NAME_PATTERN='D64 local headless smoke' npm run test:bot:runtime`: 1/1 passed on the actual local Worker, SQLite D1, SQLite DO and Queue; 8.12s, 11 epochs, 15 committed revisions. Each local scenario is capped at 10s; requests at 10s.
- `npm run test:bot:runtime`: 13/13 passed, 15.89s total; D64 smoke 8.34s with 8 epochs and 15 committed revisions. The isolated local Worker build took 6.72s.
- `npm run test:bot:cards`: 33/33 passed in 8.74s; the isolated local Worker build took 6.88s. Includes DrawTwo MCN6U, Burning Bridges `target_card`, equipment matrix, shared response, and >12-action R28 chain.
- Targeted ESLint for the three changed files and `git diff --check` passed. An earlier pre-fix full shard exposed the default local hourly-cap interference and an insufficient Peach/Dodge fixture; both were corrected without changing product limits or D64 thresholds.
- No browser, full match, manual scheduler wake, remote D1 write or Staging deployment was used for these local checks. Test runner processes exited after each run.

## Remaining gates and limits

- Next: commit/push this complete repair 4 candidate, inspect all jobs on its exact SHA, then verify its automatic isolated Staging deploy/health and one bounded D64 smoke. Production must remain `SKIPPED`; do not retry an unchanged hosted failure.
- The account's effective CPU tier/limit and account-wide Free quotas are still unverified: the Worker config has no explicit CPU limit, and Wrangler subscription lookup previously returned 403 for billing permission. Do not claim CPU or quota safety without new evidence.
- Do not mark `PENDING_REVIEW` unless D74 CI, Staging smoke and resource checks pass. Do not start another task or self-accept.
