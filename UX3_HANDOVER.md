# UX3 Coding Agent Handover

## UX3-WP2B-C:g2 — PENDING_MANAGER_REVIEW

- Base `1e8924391c68fa023d4af7613a3ec509c2f2d1f0`. Source correction `a486b7d0e3d9d049d8a2e236b4cbb03553e26aa1` explicitly skips the existing WP2-B reader test unless both bot-runtime and `GAME_TEST_WP2B_READER=1` are set. All original assertions remain active with the flag.
- One focused local Worker/D1 run with the same profile, flag, port and name pattern recorded below passed 1/1 in 311 ms. Log `/private/tmp/wp2b-g2-focused.log`. Targeted ESLint, build and diff-check passed. No CI, push or other task. STOP for independent review.

### Prior g1 disposition — C_ACCEPTED_LOCAL_ONLY

- Task base `d3d13ae0f153c41e06e631a47d252bb9a0b7a1ad`, normally merged docs-only Main `e0e544bc90fccdeb7e9e8938644449673f81def1` as `1a0204e470622848138b0ecbeb595267bb8234f6`. Source candidate `12c179935c342ac6f75d180a1f6587ec0ee61742` on `codex/ux3-wp2b-c-assertions-20261221`.
- Only `tests/api/lobby-heroes-wei.test.mjs` changed in the source commit. Uses the pinned `d3857f7b` support API and separate protected non-host fixtures. Asserts UUID pinning, metadata/full batches, one-change retry success, two-change exhaustion without snapshot, unchanged projection revision on same-value replay, writer receipts and zero reader writes, unbatched queries or unknown operations. Diagnostics omit credentials and private payloads.
- Local proof ran once with `GAME_TEST_PROFILE=bot-runtime GAME_TEST_WP2B_READER=1 GAME_TEST_PORT=3189 GAME_TEST_INSPECTOR_PORT=9189 GAME_TEST_URL=http://127.0.0.1:3189 GAME_TEST_FILES=tests/api/lobby-heroes-wei.test.mjs GAME_TEST_NAME_PATTERN='^FND-PORT-01A PROTECTED: proves WP2-B reader retry and side effects on D1$' node tests/run-tests.mjs`. Real local Worker/D1, 1/1 passed, test 302 ms, runner test duration 0.64 s. Log `/private/tmp/ux3-wp2b-c-focused.log`.
- `npm run build`, targeted ESLint for the test file and `git diff --check` passed. No support, route or reader changes in this task. The pinned development dependencies remain local inputs.
- Manager independent review accepted Component C locally with Standards 0 / Spec 0. The Manager verified the exact assertion diff, pinned reader `c75abee0` and support `d3857f7b` blobs, focused Worker/D1 log (1/1), and diff-check without an additional run.
- Reviewed Handover `74fe8c9c98526dd54369163d278ce481c783d389`; source remains `12c179935c342ac6f75d180a1f6587ec0ee61742`. No Main promotion, CI, Stage, activation or product acceptance is claimed. STOP for Manager direction.
