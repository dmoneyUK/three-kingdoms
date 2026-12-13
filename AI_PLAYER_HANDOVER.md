# AI Player — Current Handover

Delivery branch: `review/fnd-base-01b-20261213`

**Status: BLOCKED / MANAGER_REVIEW_REQUIRED — FND-BASE-01B, APC-000060.** Source is committed and pushed for review; the exact CI and candidate Staging evidence are not complete. Do not treat this as `PENDING_REVIEW` or acceptance.

## Current checkpoint — FND-BASE-01B

- Authority: APC-000060, acknowledged by APC-000061; exact task contract F1.10 §§13.1–3/14.1 and F1.12 `FND-BASE-01B — canonical core modules, no live entrypoint`. Baseline: Main `b653cf53cd4499651baf1ce1e4296d5dae6c0f70`, present in task branch history.
- Source commit: `60ef4883c1523fa9a286c4261d18bf52935c19ef`, pushed to non-deploying review ref `review/fnd-base-01b-20261213`. Nine allowed files only: seven inactive canonical core modules, fixed `WTK_TEST_CAPABILITIES` Worker seam, and registered real-D1 concurrency tests. No live writer routing, gameplay route, DO, schema, migration, workflow, room, or Production changes.
- Local validation: `npm run build` PASS; focused real-D1 API profile PASS 34/34 (`/tmp/fnd-base-01b-api-focused.log`); targeted ESLint PASS; `git diff --check` PASS. Full `npm run test:fast` FAIL 1/1389: unchanged `tests/ux3-public-journey-runtime.test.mjs` exhausted Node 26.3 V8 heap (`CALL_AND_RETRY_LAST`, 1,388 pass, 1 fail; `/tmp/fnd-base-01b-fast.log`). Isolated rerun reproduced the OOM (`/tmp/fnd-base-01b-fast-failure-isolated.log`). No UX3 test or workflow file was modified.
- Exact-SHA GitHub Actions: NOT RUN. Pushing `feature/smart-bot-player` would automatically run `staging-ci.yml`'s Shared Staging migration/deploy job, explicitly prohibited by APC-000060; the non-deploying review ref has no push workflow. The repository’s normal PR checks target `main`, but the current phase contract defers the accepted-scope PR until independent Manager acceptance. No workflow or branch trigger was changed to bypass this conflict.
- Shared Staging read-only baseline: `GET /api/health` returned `{"ok":true,"worker":"available"}` and `GET /` returned 17,133 bytes. Candidate was not deployed. The public health payload has no version ID; local Cloudflare read credentials are absent, so current Worker version is UNVERIFIED. No migration, deployment, hosted game, room operation, or Production access was performed.
- Required Manager action: independently review the pushed diff and decide the safe order for exact-SHA PR checks while preserving the no-deploy restriction. If needed, issue a same-task correction for the external workflow/test gate. Keep FND-BASE-01C and all successors on HOLD.

## Authority and boundaries

- Authorized by [APC-000054](https://github.com/dmoneyUK/three-kingdoms/blob/49a70d68d5ff60b823ee3f1846d7bf3355fa4864/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000054); acknowledged as APC-000055.
- Independently accepted by Manager for Main in [APC-000057](https://github.com/dmoneyUK/three-kingdoms/blob/cd2e941bd98aaf20b29aa3e0bc591d53bc123d3e/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000057).
- Exact contract: current AI Design phase authorization, F1.10.1 §17 and F1.12 `FND-BASE-01A — formal additive inactive schema`.
- Allowed material: `db/schema.ts`, `drizzle/production/0016_canonical_write_protocol.sql`, `drizzle/production/meta/_journal.json`, new `drizzle/production/meta/0016_snapshot.json`. This Agent-owned Handover records progress separately.
- Preserve historical DEV SQL 0018 for local compatibility only. Do not add DEV migration/journal/snapshot, down migration, reset, protected admission, manual remote migration/deploy, CI/workflow changes, hosted game/room activity, or unrelated code/tests.
- Owner authorized only normal existing CI/CD migration/release consequences following the required branch delivery and accepted Main PR; no manual Production command.
- The initial Staging attempt failed closed. APC-000057 records that the existing exact-SHA gate was then exercised under Owner's explicit migration/CD authorization, its temporary value was removed, and the existing workflow completed migration/deploy/read-only verification. The Coding Agent did not perform a manual remote migration or deploy.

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

- The accepted material source is `852a0582ae273d5fd2bcaed55e82a3b3cdfb1c68`; feature ref `200a64f1b4b1eff17a2c19c62de46a4cacd84249` was the base immediately before this Handover-only closeout. No material source changed in the closeout. The exact local migration hashes, two-baseline D1 evidence, legacy parity, and focused checks are recorded above.
- Material source commit `852a0582ae273d5fd2bcaed55e82a3b3cdfb1c68` was pushed to `feature/smart-bot-player`; remote ref was verified at that exact SHA. The required existing Actions run is [49087542269](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49087542269), with exact `headSha` matching the pushed material commit. Lint/build/fast, API/Bot Runtime, config/release-safety, and local Browser Smoke all passed.
- Attempt 1 of the release job was blocked at the explicit Staging migration gate. On attempt 2, all five exact-SHA jobs passed, including Shared Staging publish: existing migration 0016 was applied (D1 ledger 17), Worker version `65830519-50bc-4ef2-a86e-7183a808a92a` reached 100% traffic, final version readback passed, and read-only Health and homepage checks passed. Hosted gameplay was not run by policy. Production was not invoked; no Production result is claimed before Main merge.
- Manager marked FND-BASE-01A `ACCEPTED_FOR_MAIN` in APC-000057. PR [#20](https://github.com/dmoneyUK/three-kingdoms/pull/20) contains the four authorized material files. Current observed PR head is `bed53a50d2a5dd81fcc318029ce06f85a33bb8cf` (the accepted material commit `bdb40ab4fe7afaca75b110000a163f46ed76eabc` plus a Main merge), against Main `adf204239ecdf66da4fb1396083f61c8980d039b`. At the latest check, Lint/Fast, API, and Browser startup/room smoke were in progress in run [49091443804](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49091443804). Wait for PR checks and Main merge; do not start FND-BASE-01B before the merge. This Handover update is docs-only; no material source was changed.
