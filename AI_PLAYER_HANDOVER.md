# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`  
Design: **AIP-D74**  
Task: **AIP-BOT-RUNTIME-01 — BLOCKED on required Cloudflare resource evidence**

## Delivered

- Source: `a35a2e8c13d9e3ee265f212e535c644c63764548`, pushed to `origin/feature/smart-bot-player`. Initial submission plus all four allowed source repairs are used; no material repair remains.
- Exact-SHA Actions run [47009741607](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47009741607) passed: Lint/Fast, API, Browser startup/H4, isolated Staging safety/build/target/dry-run/migration/deploy/health and D64 Headless smoke. Production `deploy` was `SKIPPED`.
- Staging deployment tag `aip-staging-47009741607-1-a35a2e8c13d9e3ee265f212e535c644c63764548`; Worker version `53cedc4a-29c6-43e9-aaac-439197687f75` (version 89, 100%). Health returned `{"ok":true,"worker":"available"}`.
- D64 real public four-Bot smoke passed in 144,164ms: `playing`, `heroComplete=true`, 4 turn epochs, 17 committed revisions, `privateIsolation=true`. No browser Bot test, full match, manual scheduler wake, Cron or direct remote D1 mutation was used. CI smoke and local test processes exited.
- Local actual Worker/SQLite D1/SQLite DO/Queue validation: Bot Runtime 13/13 in 15.89s; D64 local case 8.34s (8 epochs, 15 revisions); Bot card scenarios 33/33 in 8.74s. Targeted ESLint and `git diff --check` passed. The previous hosted smoke failure was fixed by correcting four-seat observer counting; the final run uses a deterministic Attack/Dodge initial hand. Local-only rate-limit isolation leaves the ordinary API cap test unchanged.

## Resource evidence and blocker

- Read-only `wrangler d1 info` for the isolated `three-kingdoms-ai-staging-db` reported 14,503,936 bytes, 10 tables, and (database only) 24-hour totals of 44,372 read queries, 7,728 write queries, 768,988 rows read and 24,079 rows written. This is not account-wide or attributable only to run 47009741607. One-hour D1 Insights was read after the smoke; it aggregates query activity and does not isolate the run's total operations.
- The deployed config has no explicit `limits.cpu_ms`. The available Wrangler OAuth scopes include account/Worker/D1 access but no Workers Analytics or billing/plan read scope; the prior subscription lookup returned 403. Therefore the effective Staging CPU limit, invocation CPU usage and account-wide Free quota/remaining usage are **not verified**. The 144-second smoke wall time is not Worker CPU.
- D74 requires actual CPU and Free-quota evidence before PENDING_REVIEW. This is an external Cloudflare read-permission blocker, not a code/test failure. Obtain read-only Workers Analytics and plan/usage access (or authoritative dashboard evidence), then record it before submitting for independent review. Do not spend another source repair, deploy again, or start D72/full-match work.

Staging remains the existing isolated AI Staging target; no background diagnostic process or Cron was started. Production was not modified.
