# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D74**
Task: **AIP-BOT-RUNTIME-01 — IN PROGRESS**

## Source and repair budget

- Last pushed source SHA: `f9ae4932807692b977fce059cd13326798b5eb55`; initial implementation plus repair 1 are preserved.
- Repair 1/4 removed the legacy manually-woken Track G driver from automatic API CI. Repair 2 is implemented locally and focused checks pass; pushing it will use repair 2/4, leaving two repairs.
- No new Cloudflare resource or D1 migration was added; the existing isolated migration step found no pending migrations. No Cron or Production change was made. Isolated Staging remains the existing AI target; D61 keeps it available. The bounded Wrangler tail has exited and its temporary raw logs were removed.

## Exact-SHA CI and Staging evidence

- GitHub Actions run `46996763924` (#1770), SHA `f9ae493…`: Lint/Fast, API (531 tests: 529 passed, 2 skipped, 0 failed) and Browser smoke passed. Staging safety, build, target verification, dry-run, isolated migrations, deploy and health passed; Production was skipped.
- Staging version `610208d0-4053-4af7-8104-7121079c4860`. The bounded headless smoke failed at `2026-12-02 23:50:51Z` with `eligible_bot_past_due` on a playing Bot action.
- Failure diagnosis from the smoke trace and read-only D1 evidence: the observer used the earliest pending work row for the whole room, even though that row belonged to the previous response revision. That row became `stale`; the current play-revision row was due at `1796255457212` and was later consumed, with the room advancing to epoch 2. This is a confirmed observer false positive; it does not prove the runtime had stalled.
- Repair 2 scopes `nextDueAt`, lease and attempts to the canonical `authoritativeBotActor(snapshot.eligibleBotIds)` plus exact `snapshot.actionRevision`; unrelated rows remain aggregate diagnostics only. The 10-second grace is unchanged. No runtime scheduler state transition was changed.

## Validation and limits

- Before this repair, focused local D74 suites passed: real Worker/DO/Queue runtime 15/15 (~8.0s), card scenarios 33/33 (~7.79s), state/observer/diagnostic models 53/53 (~0.70s); GitHub run #1770 passed complete Fast/API/Browser gates.
- Repair 2 local validation: observer tests 10/10 (~0.10s); targeted ESLint and `git diff --check` passed. Local isolated Worker build 6.6s; actual local Worker/D1/SQLite DO/Queue R01 and R21/R27 passed 2/2 (3.69s; cases 0.41s and 3.12s). R01 confirms observer lookup matches the current Bot/revision; R21/R27 confirms reads do not mutate the timer checkpoint.
- Prior sanitized Workers Trace sample: HTTP GET CPU 17/20ms with wall time 869/880ms; Queue CPU 27ms with wall time 6408ms. These are sparse samples, not a CPU-safety proof; effective account CPU allowance still needs confirmation. Read-only Staging D1 snapshot: 794,498 rows read and 11,844 written in 24h for this database only. Queue daily operation usage is not exposed by the inspected Wrangler info; no account-wide usage is claimed.
- Existing local full `npm run lint` on Node 26.3 overflows React Hooks traversal at unchanged `app/page.tsx:3143`; changed-file lint passes and GitHub Node 22 Lint passed.

## Next action

Commit and push the focused repair 2 with this Handover update. Inspect every job on that exact SHA. If CI passes, verify that exact Staging Worker version and health, then run one bounded D64 Headless smoke (no full match or browser debugging). Keep each post-activation window within the workflow limit, confirm Production is skipped, and update this Handover with the result. Do not set PENDING_REVIEW until all D74 gates pass.
