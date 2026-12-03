# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D80**
Task: **AIP-TEST-LIFECYCLE-01 — IN_PROGRESS**
Base SHA: `a019ee5303f9377d6cc40391b0163fdfbb6733e8`

## Scope

Authenticated Test Mode room shutdown, durable DO stop/deadline recovery, quiescent canonical D1 close, resource-release verification, and L01–L15. Preserve Queue/DO architecture and normal human+3 behavior. No migration, Cron, UX3 sync, wider Hero pool, full match, Production, or remote SQL cleanup.

## Progress and evidence

- Implemented the authenticated `stop_all_bot_test` API, immutable 210-second DO fallback, persistent stop latch/drain, CAS D1 close and readback, no-successor fences, and headless `try/finally` cleanup. No new resource, binding, or schema migration.
- Lifecycle model/Harness tests **17/17** (L01–L15 plus explicit setup-failure and bounded-cleanup-failure contracts); real local Worker/D1/DO/Queue lifecycle subset **10/10**. Full local runtime suite **32/32**; C07 was rerun after the final Harness changes and reached 9 epochs/15 revisions in **4.10s**. Card matrix **33/33**; transport/progress unit tests **8/8**. Final targeted ESLint and `git diff --check` pass.
- One initial L06 fixture attempt failed because a cross-request in-memory Promise was cancelled by workerd. Replaced that test-only gate with a persisted DO running grant and admitted mutation intent; L06 and the complete runtime suite then passed. R05 now completes its intentionally held grant before fixture cleanup.
- Initial source commit `36409f1ed07952ed3b73730010e1a24f7973141a` and repair commit `513c7ea19020fa761585598aaa12ee1689f45198` are pushed. Exact-SHA run `47190419088` exposed two unbound names in dead local test-control branches; the focused semantic scan failed, so those branches were removed. Run `47191440331` then passed Lint/Build/Fast, API and Browser Smoke, and safely deployed Staging with the expected target/migrations and public health. Its Hosted smoke stopped before making any request: plain Node rejected the `.ts` lifecycle helper import (`ERR_UNKNOWN_FILE_EXTENSION`). No room was created, so there was nothing to close. Production was skipped.
- Prepared the second repair: invoke the headless runner with `node --import tsx`, declare the already-locked `tsx` version as a direct dev dependency, and update the workflow regression assertion. Targeted workflow/Harness tests pass **4/4**; standalone loader import, `npm ls tsx --depth=0`, and `git diff --check` pass. This repair is not yet committed.

## Resume point

Commit and push the loader correction, then verify all exact-SHA CI jobs, Staging deployment/health and the bounded Hosted Integration Smoke. Confirm the same-run Test Mode room is automatically closed with zero pending/claimed work, no active lease, idle DO and no alarm. Production must be skipped. Record exact evidence and any unresolved limitation here, then set `PENDING_REVIEW` for Manager review. Cloudflare CPU/account metrics remain **UNVERIFIED**.

AUTO-9 budget: **initial submission used; 1/4 repair commits used; second evidence-driven fix is staged.**
