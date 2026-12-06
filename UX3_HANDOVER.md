# UX3 Coding Agent Handover

**INT-UX-STAGING-01 / R1 — local correction prepared; exact live Shared Staging baseline verified, ready for the one material push.** D22.54 is the task authority, with the Owner's clarification that UX3 and AI Bot may independently test on the shared Worker without agent-to-agent coordination. Latest workflow is AUTO-08 (supersedes the requested AUTO-07 label). Do not repeat S1–S3. No R1 material push or Cloudflare write has occurred.

## Main sync and prior delivery

- R1 started from UX3 review head `d343d341fcdc031454e4a97f88a86816076d0ad4`; latest checked Main `ad9ef5466b34de515380b391577e637231b4776c`. A safe local merge of Main’s docs-only descendants is `2ac40ec419274bc8c5a2d106a9b1148c008cac7f`; Main is now an ancestor. The Main `AGENTS.md` shared body and UX3-only routing are preserved. No common source, test, package, migration, config or inherited workflow was changed by this sync.
- Previously verified S1/S3 remain source `ce3be950fa72a89cd229148c99704e165c3d0d32`, exact run [47627594629](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47627594629), Worker `bcc21f5b-44e8-4c79-a43c-4d00391d27ab`. R1 does not repeat that delivery.

## Current observed Staging baseline

- Latest Shared Staging publication is from AI run [47646903994](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47646903994), source `2058f3021f1146b995d609a659ba3a60c5ddcea4`, Worker `5e3646d3-611d-47f8-b111-8b2b489f38d2`, tag `aip-staging-47646903994-1-2058f3021f1146b995d609a659ba3a60c5ddcea4`, created `2026-12-06T12:11:15.847221Z`, 100% traffic. Lint/Fast, Browser, API, Worker deployment, exact-version, health and ordinary 1-human/3-Bot smoke passed. The run concluded failure only because the normal-idle room-closure step timed out.
- After that deploy job ended, direct read-only Wrangler deployments/versions reads were validated with the R1 `verifyBaseline` helper and matched the exact AI run version/tag/timestamp with 100% traffic. No UX3 or AI deploy job was queued or in progress at the read. The following exact tuple is therefore the factual baseline expected by this R1 material submission:
- The following is the one exact factual predeployment expectation line for this prepared material. It is not deployment authorization and will be checked against live Cloudflare reads under the existing shared lock before any write:

STAGING_PREDEP_EXPECTED version=5e3646d3-611d-47f8-b111-8b2b489f38d2 tag=aip-staging-47646903994-1-2058f3021f1146b995d609a659ba3a60c5ddcea4

- AI's `cloudflare-deploy-${{ github.ref }}` group resolves on `feature/smart-bot-player` to `cloudflare-deploy-refs/heads/feature/smart-bot-player`; UX3 uses the same group with cancellation disabled. This serializes GitHub Actions deploy jobs for the shared Worker. It does not lock manual/external Cloudflare writes, so the UX3 workflow also reads Staging twice and fails before publish if the exact version/tag/timestamp changes from the recorded baseline. Per the Owner's instruction, no AI Manager/GPP communication or human reservation is required for this independent UX3 test submission.

## R1 change and focused verification

- Allowed material scope only: `.github/workflows/ux3-ci.yml`, `.github/ux3/staging-preflight.mjs`, `.github/ux3/staging-preflight.test.mjs`, and this Handover. The workflow now uses a strict checkout-local factual baseline, read-only capture, canonical D1 verification, latest Main/UX3 freshness check, second exact version/tag/timestamp comparison, then one existing guarded publish. Existing target, shared lock, full CI jobs, smoke, cleanup and final source-bound proof remain.
- The helper rejects missing/duplicate/malformed Handover lines, unknown/conflicting Wrangler shapes, invalid or ambiguous timestamps, malformed/duplicate IDs, invalid traffic splits, non-exact metadata/tag matches and any baseline change. It writes sanitized receipts only after validation; failures create no receipt. The actual sanitized AI D93 Wrangler artifacts passed both CLI reads. No Main workflow or common verifier/test is edited.
- Focused Node validation: **50/50 passed** across the new R1 tests and unchanged common AI Staging config/deployment tests. Syntax, explicit ESLint on both new MJS files, `actionlint`, PyYAML unique-key/workflow-order checks, `git diff --check` for R1 files, Stage build and canonical generated Worker/D1 target verification passed. Shared app/game/worker/tests/scripts/migrations/package/config remain identical to current Main.
- A trial `queue: max` addition was rejected by `actionlint` as an unsupported concurrency key and removed; the final workflow retains the exact existing shared group with `cancel-in-progress: false`. An extra invocation of the UX3 pre-integration-only config guard against the integrated Worker rejected expected Bot flags/DO/Queue; the canonical integrated AI Staging config guard passed, so no code change was warranted.
- No R1 exact-SHA CI, deployment, live read under the workflow lock, D1 mutation, reset, Production access or resource creation has occurred.

**Next:** re-fetch latest Main/ux3, verify no conflicting head movement, then make the one R1 material push. The existing shared Actions lock, prepublish exact-baseline recheck and final source-bound verification guard its deployment. After the exact-SHA CI and Shared Staging deployment, record actual version, health, smoke, closure and final readback. Then stop for independent Manager review; Owner device acceptance remains separate.
