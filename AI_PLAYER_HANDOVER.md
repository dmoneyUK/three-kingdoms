# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D74**
Task: **AIP-BOT-RUNTIME-01 — IN PROGRESS**

## Source and repair budget

- Current source SHA: `6ac05cbdb264358325b206c9ab5f914384f605fa`, pushed to `origin/feature/smart-bot-player`.
- Initial implementation plus repairs 1 and 2 are submitted; **2/4 repair submissions remain**. Repair 2 scopes the read-only observer to the canonical eligible Bot and exact action revision.
- No new Cloudflare resource or D1 migration was added; the existing isolated migration step found no pending migrations. No Cron or Production change was made. Existing AI Staging remains the D61 open target. The bounded Wrangler tail exited and its temporary logs were removed.

## Exact-SHA CI and Staging evidence

- Current GitHub Actions run `47001481528` targets exactly `6ac05cb…`. Lint/Fast and Browser smoke passed; API tests are still running. Staging has not started on this run; verify Production is skipped after completion.
- Previous run `46996763924` (#1770), SHA `f9ae493…`: API passed (531 tests: 529 passed, 2 skipped, 0 failed); Staging safety, build, target verification, dry-run, isolated migration check, deploy and health passed; Production was skipped.
- Previous Staging version: `610208d0-4053-4af7-8104-7121079c4860`. Its bounded Headless smoke failed at `2026-12-02 23:50:51Z` with `eligible_bot_past_due` on a playing Bot action.
- Diagnosis from that trace and read-only D1 evidence: the observer used the earliest pending work row for the whole room, although it belonged to the previous response revision. It became `stale`; the current play-revision row was due at `1796255457212` and was later consumed as the room advanced to epoch 2. This confirms an observer false positive, not a runtime stall.

## Validation and limits

- Before repair 2, focused local D74 suites passed: real Worker/DO/Queue runtime 15/15 (~8.0s), card scenarios 33/33 (~7.79s), state/observer/diagnostic models 53/53 (~0.70s).
- Repair 2 local validation: observer tests 10/10 (~0.10s); targeted ESLint and `git diff --check` passed. Local isolated Worker build 6.6s; actual local Worker/D1/SQLite DO/Queue R01 and R21/R27 passed 2/2 (3.69s; cases 0.41s and 3.12s). R01 confirmed current actor/revision matching; R21/R27 confirmed observer reads do not mutate the timer checkpoint.
- Prior sanitized Workers Trace sample: HTTP GET CPU 17/20ms with wall time 869/880ms; Queue CPU 27ms with wall time 6408ms. These sparse samples do not prove CPU safety. Effective account tier is unverified: Wrangler's OAuth can deploy/read Staging but the subscription API returned 403 for billing access. Cloudflare dashboard sign-in is awaiting a decision on a new GitHub `user:email` authorization; no such permission has been granted.
- Read-only Staging D1 snapshot: 794,498 rows read and 11,844 written in 24h for this database only. Queue daily operation usage is not exposed by the inspected Wrangler info; no account-wide usage is claimed.
- Existing local full `npm run lint` on Node 26.3 overflows React Hooks traversal at unchanged `app/page.tsx:3143`; changed-file lint passes and GitHub Node 22 Lint passed.

## Next action

Inspect the API job on run `47001481528`. Complete account-tier/CPU verification before claiming Cloudflare Free safety. If all CI/CD safety conditions pass, verify the exact Staging Worker version and health, then run one bounded D64 Headless smoke (no full match or browser Bot debugging). Keep the post-activation window within the workflow limit, verify Production is skipped, and update this Handover with evidence. Do not set PENDING_REVIEW until every D74 gate is satisfied.
