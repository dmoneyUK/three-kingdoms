# UX3 Coding Agent Handover

**INT-UX-STAGING-01 / R1 — DELIVERED; all five exact-SHA jobs and Shared Staging deployment passed. STOP for Manager independent review.** D22.54 is the task authority, with the Owner's clarification that UX3 and AI Bot independently test on the shared Worker without agent-to-agent coordination. Latest workflow is AUTO-08. Do not repeat S1–S3. Owner iPhone acceptance remains separate.

## Main sync and prior delivery

- R1 started from UX3 review head `d343d341fcdc031454e4a97f88a86816076d0ad4`; latest checked Main `ad9ef5466b34de515380b391577e637231b4776c`. A safe local merge of Main’s docs-only descendants is `2ac40ec419274bc8c5a2d106a9b1148c008cac7f`; Main is now an ancestor. The Main `AGENTS.md` shared body and UX3-only routing are preserved. No common source, test, package, migration, config or inherited workflow was changed by this sync.
- Previously verified S1/S3 remain source `ce3be950fa72a89cd229148c99704e165c3d0d32`, exact run [47627594629](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47627594629), Worker `bcc21f5b-44e8-4c79-a43c-4d00391d27ab`. R1 does not repeat that delivery.

## Shared Staging baseline and final publication

- R1's exact predeployment baseline was AI run [47646903994](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47646903994), source `2058f3021f1146b995d609a659ba3a60c5ddcea4`, Worker `5e3646d3-611d-47f8-b111-8b2b489f38d2`, tag `aip-staging-47646903994-1-2058f3021f1146b995d609a659ba3a60c5ddcea4`, created `2026-12-06T12:11:15.847221Z`, 100% traffic. AI deploy/version/health/smoke steps passed; that run was red only because its normal-idle room-closure step timed out. After its job ended, direct read-only Wrangler deployments/versions reads passed R1 `verifyBaseline` and confirmed the exact tuple at 100% traffic.
- The single factual expected-tuple line below is the predeployment baseline used by the R1 material commit; it is retained as evidence, not as a claim about the current live Worker:

STAGING_PREDEP_EXPECTED version=5e3646d3-611d-47f8-b111-8b2b489f38d2 tag=aip-staging-47646903994-1-2058f3021f1146b995d609a659ba3a60c5ddcea4

- UX3 source `4e0516791c9eed801ccf4e5eb1af7d270efb4a99` deployed Worker `67414cb2-ac2c-4975-867b-0a8dfc56b224`, tag `ux3-staging-47648909832-1-4e0516791c9eed801ccf4e5eb1af7d270efb4a99`, created `2026-12-06T12:31:09.063018Z`, 100% traffic. Final post-cleanup readback matched the same version/tag/timestamp; health returned `ok: true` and `worker: available`.
- Staging smoke passed: one human plus three Bots, hero selection completed, Bot turn handoff, human action and private isolation passed. Normal idle room closure succeeded. CI artifacts contain sanitized summaries only.
- AI's `cloudflare-deploy-${{ github.ref }}` group resolves on `feature/smart-bot-player` to `cloudflare-deploy-refs/heads/feature/smart-bot-player`; UX3 uses that same group with cancellation disabled. This serializes GitHub Actions deploy jobs for the shared Worker. It does not lock manual/external Cloudflare writes, so the UX3 workflow reads Staging twice and fails before publish if the exact version/tag/timestamp changes from the recorded baseline. Per the Owner's instruction, no AI Manager/GPP communication or human reservation is required for this independent UX3 test submission.

## R1 change and focused verification

- Material commit [`4e05167`](https://github.com/dmoneyUK/three-kingdoms/commit/4e0516791c9eed801ccf4e5eb1af7d270efb4a99) is the single R1 code submission. Changed paths are `.github/workflows/ux3-ci.yml`, `.github/ux3/staging-preflight.mjs`, `.github/ux3/staging-preflight.test.mjs`, and this Handover. The workflow uses a strict checkout-local factual baseline, read-only capture, canonical D1 verification, latest Main/UX3 freshness check, second exact version/tag/timestamp comparison, then one guarded publish. Existing fixed target, shared lock, full CI gates, smoke, cleanup and final source-bound proof remain.
- Exact CI run [47648909832](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47648909832) tested SHA `4e0516791c9eed801ccf4e5eb1af7d270efb4a99`; all five jobs passed: Shared Staging config guard (50/50), Lint and Fast (Fast 1269/1269), API (579/581 passed; 2 pre-existing baseline skips, Bot runtime 93/93), Browser smoke (17/17), and Deploy UX3 to Shared Staging (all preflight, publish, health, bounded smoke, normal closure and final-readback steps successful).
- The helper rejects missing/duplicate/malformed Handover lines, unknown/conflicting Wrangler shapes, invalid or ambiguous timestamps, malformed/duplicate IDs, invalid traffic splits, non-exact metadata/tag matches and any baseline change. It writes sanitized receipts only after validation; failures create no receipt. The actual sanitized AI D93 Wrangler artifacts passed both CLI reads. No Main workflow or common verifier/test is edited.
- Focused local Node validation: **50/50 passed** across the new R1 tests and unchanged common AI Staging config/deployment tests. Syntax, explicit ESLint, Actionlint, YAML unique-key/order assertions, `git diff --check`, integrated Stage build, generated Worker/D1 target verification and common-source parity against current Main passed. No Main workflow, shared game/source/test, package, migration or common verifier was changed.
- The final workflow retains the exact existing shared concurrency group with `cancel-in-progress: false`. No remote D1 mutation or migration, reset, Production access, resource creation, Main CI edit, or AI branch write occurred.

**Next:** STOP for UX3 Manager independent review of R1. No additional source commit or deployment is pending in this task. Do not infer Owner iPhone acceptance from CI or deployment.
