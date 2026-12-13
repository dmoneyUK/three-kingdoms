# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

**Status: BLOCKED / MANAGER_REVIEW_REQUIRED — FND-BASE-01A, APC-000054.**

## Authority and boundaries

- Authorized by [APC-000054](https://github.com/dmoneyUK/three-kingdoms/blob/49a70d68d5ff60b823ee3f1846d7bf3355fa4864/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000054); acknowledged as APC-000055.
- Exact contract: current AI Design phase authorization, F1.10.1 §17 and F1.12 `FND-BASE-01A — formal additive inactive schema`.
- Allowed material: `db/schema.ts`, `drizzle/production/0016_canonical_write_protocol.sql`, `drizzle/production/meta/_journal.json`, new `drizzle/production/meta/0016_snapshot.json`. This Agent-owned Handover records progress separately.
- Preserve historical DEV SQL 0018 for local compatibility only. Do not add DEV migration/journal/snapshot, down migration, reset, protected admission, manual remote migration/deploy, CI/workflow changes, hosted game/room activity, or unrelated code/tests.
- Owner authorized only normal existing CI/CD migration/release consequences following the required branch delivery and accepted Main PR; no manual Production command.
- No permission was granted to bypass or satisfy the workflow's protected per-SHA Staging migration gate by changing repository variables or running a remote command.

## Baseline and progress

- AI branch tip at start: `e5aeb1cd900640bc602292ce46ae1d749f4e324b`.
- Latest Main `cd190b7595110bcde6a2f0077e64eee49870aee0` was merged into the task worktree as `8843022932e6dbed9fa22cbf84cda005387f4a86`; Main is now an ancestor. AI-owned Design, Workflow, Roadmap, Reviewer Guide and Handover content were preserved.
- Re-anchored formal Production baseline: Drizzle journal has 16 entries, idx 0–15 ending `0015_production_bot_runtime`; production SQL contains migrations 0000–0015 and snapshot `0015_snapshot.json`. `drizzle.config.ts` targets `drizzle/production`.
- FND-PROOF-01 is accepted for GPP Shared Proof review. Reuse its accepted evidence; do not rerun the proof matrix or same-DO restart cases.
- Task worktree: `/private/tmp/WTK-fnd-base-01a-20261213`; working branch: `codex/fnd-base-01a-20261213`.
- Implemented `rooms.write_protocol` and Drizzle models for `canonical_room_control`, `canonical_write_permit`, and `canonical_tx_step`. Generated the single formal Production migration `0016_canonical_write_protocol.sql`, appended journal idx16, and added `0016_snapshot.json`. The migration has the contract's exact 4 views and 12 guard triggers; the room change is additive `ALTER TABLE`, not a table rebuild. No DEV migration or history changed.
- Candidate migration SHA-256: `f1b19b029259bc0679d5a9afd2e24318e37121a1cedc207ef4c0d0ce95ac2bd0`.

## Focused validation checkpoint

- Actual local Wrangler 4.129.1 D1 replay used two fresh, isolated stores. Production replayed 16 tracked migrations and applied candidate 0016 as ledger entry 17. DEV replayed its 19 top-level tracked SQL files including historical 0018, then applied the exact candidate bytes as temporary `9999_canonical_write_protocol_local.sql` as entry 20. Temporary manifest SHA-256: Production `acb13354cde2605beafd6a8a414b07959c2f93bb80fc34e73f5daaa8a419c302`; DEV `d08ac3784fc0b9484a73996043020efa62ddeede8d3fc55b9daaa491782c2c36`. Evidence and command logs: `/var/folders/p2/tb3xc47j6gsdgmyjgcxd37g80000gn/T/wtk-fnd-base-01a-final-rmtvpk95/summary.json` and per-profile `*.log` files.
- Both stores preserved seeded legacy room/player/scheduler/submission rows and physical `last_activity_at`; `write_protocol` defaults to 0; 4 views and 12 guards exist; the permit FK is NO ACTION; the scope partial unique index exists. Invalid protocol/control, duplicate mutation and missing-control FK probes were rejected. Legacy unprotected room/player insert and updates remained usable. No control rows or protected rooms remain in either fixture.
- D1 SQL rejects `PRAGMA integrity_check` with `SQLITE_AUTH`; read-only inspection of the same local D1 SQLite backing files reported integrity `ok` and zero foreign-key violations. This was not a remote database check.
- `npm run build`, `eslint db/schema.ts`, `drizzle-kit check`, post-generation `npm run db:generate` (no further schema delta), contract SQL suffix comparison, and `git diff --check` passed.
- An attempted `npm run test:api` expanded beyond the requested files into the repository's automatic API shards, full Bot Runtime shard, then D95 normal-paced profile. It was stopped before the aggregate result and the local Worker/processes were confirmed closed. Do not count it as a complete suite; exact-SHA GitHub Actions remains required.

## Required validation and next step

- Implement only the accepted additive inactive schema and formal Production migration 0016; preserve original journal/snapshot history and do not model missing historical `last_activity_at` as a new change.
- Run the exact local actual migration/schema and legacy parity checks against both Production and historical DEV baselines, plus the task's focused validation. Record exact SQL/file hashes, migration ledgers, no-data-loss / no-protected-admission evidence, and any mismatch. Staging/Production verification must come only from existing normal CI/CD after authorized branch push and accepted Main PR.
- Material source commit `852a0582ae273d5fd2bcaed55e82a3b3cdfb1c68` was pushed to `feature/smart-bot-player`; remote ref was verified at that exact SHA. The required existing Actions run is [49087542269](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49087542269), with exact `headSha` matching the pushed material commit. Lint/build/fast, API/Bot Runtime, config/release-safety, and local Browser Smoke all passed.
- `Publish and verify Shared Staging` failed closed before migration or deployment. Its read-only ledger check found a canonical prefix of 16 migrations while this source adds migration 17; the workflow variable `WTK_STAGING_MIGRATION_AUTHORIZATION_SHA` was empty, so the job reported `pending-migration-not-authorized`. `wrangler d1 migrations apply` and Worker deploy steps did not run; no Staging health/version verification exists for this source. Production was not invoked and no hosted game/room was created.
- This is an external protected-activation gate, not a failed code/test job. The task forbids manual remote migration/deploy and protected activation, so the Agent did not change repository variables or bypass the existing workflow. Next action: Manager review and resolution of the existing per-SHA Staging migration gate through the authorized channel. Resume only the same FND-BASE-01A after a valid release path is available; do not start FND-BASE-01B.
- Handover-only closeout is committed separately; it changes no material source. No Production operation is manual or permitted outside the normal accepted-Main-PR workflow.
