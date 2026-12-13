# AI Player — Current Handover

## FND-READ-01A — PENDING_REVIEW

Task authority: APC-000072 and correction APC-000075. Material source SHA: `5737fa9adabf42fdce7b88cfce20ae5573af28ab`, based on Main `5ac38f443a24d6e9ec83c1343b321b5badccbc36`, for non-deploying review ref `review/fnd-read-01a-20261213`.

### Scope delivered

- Added the composable P-only room control SELECT and strict `Control` validator in `app/api/rooms/canonical/read-control.ts`; added exact result types in `app/api/rooms/canonical/types.ts`.
- `prepareReadControl` now requires `{ code: string; expectedRoomId: string | null }`; it binds the supplied value twice without silently defaulting an omitted UUID. The no-UUID test caller passes explicit `null`.
- Preserved the exact SQL, result classification, one-batch composition, and no-write/no-DO boundary. No route integration or UX file changes. The separate TDD Skill candidate is not part of this task diff.

### Validation

- After the test runner identified a stale build artifact, `npm run build` passed.
- Focused Read Control API contract tests on this correction: **3/3 passed** (0 failed, 0 skipped; `/tmp/fnd-read-01a-apc75-tests.log`).
- Targeted ESLint and `git diff --check` passed.
- Original delivery evidence on pre-correction SHA `578b1cdf80c198a3d8f15db35890dd8f7b9176c8`: focused shared-response API 6/6, privacy/Test Mode 5/5, and real Worker/D1 GET regression 1/1. These suites were not rerun for the signature-only APC-000075 correction; the three Read Control contract tests were rerun on `5737fa9`.

No GitHub Actions, Cloudflare, Staging, Production, migration, hosted gameplay, route integration, or shared CI changes. Awaiting independent Manager re-review; not accepted.
