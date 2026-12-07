# UX3 Coding Agent Handover

**D22.55 / AUTO-08 — Main sync completed; guarded Shared Staging deploy published exact UX3 source, but the Bot game smoke gate failed.** Stop here for Manager review. No new UX3 feature task is released, and this sync made no game-source changes.

## Main sync

- Fetched Main tip: `d8c221b15cd800b8b4ab98a9fbd987f3204149d4` (docs-only update), atop integrated source/release SHA `e983f62f558f8261319d0cd0c0f188f2b71c52c9`. Main exact run [47794143513](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47794143513) passed its required jobs and Production deployment for `e983f62`; its isolated AI Staging job was skipped. No new Main commit appeared during this sync.
- Merged Main into UX3 without conflicts at [`9279f602`](https://github.com/dmoneyUK/three-kingdoms/commit/9279f6026d19fc565cdac4d345aa1b85fba1a400). UX3-specific governance and branch CI were retained, the inherited Main `deploy.yml` is byte-identical to Main, common code/test/config parity was verified, and no direct AI or UX2 branch was modified.
- The first exact-SHA run [47797225989](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47797225989) failed before deployment: three UX3 inline Staging-vars assertions did not include Main's AI-Staging-only `BOT_ISSUE_DIAGNOSTICS_ENABLED=true`. Corrected the allowlists in `.github/workflows/ux3-ci.yml` in [`064730f3`](https://github.com/dmoneyUK/three-kingdoms/commit/064730f3807de7a9cf9d77c64f360b199157f679); the existing full rules and prior bindings remain unchanged. No Main CI/workflow, game source, tests, migrations or package files changed.

## Exact-SHA validation and Shared Staging

- Run [47798732056](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47798732056), exact SHA `064730f3807de7a9cf9d77c64f360b199157f679`: Shared Staging config guard, Lint/Fast, API and Browser Smoke passed. The D17 deployment job failed at `Run bounded ordinary Staging game smoke`, so the complete workflow is **failure**, not a full technical pass.
- The failure was `stable_human_untimed_handoff_deadline` at 170001 ms in phase `play`: the real room had been created, selected three Bot heroes, and recorded 12 Bot game actions. Sanitized server diagnostics showed Bot work `claimed` / `running` with no runtime error. These facts do not establish whether the timeout was transient or a Bot/runtime defect; no game behavior or smoke threshold was changed.
- Deployment itself succeeded before the smoke: existing Worker `three-kingdoms-ai-staging`, exact version `4b6adf8c-1d06-4bc2-8f64-a98ce292d615`, tag `ux3-staging-47798732056-1-064730f3807de7a9cf9d77c64f360b199157f679`, created `2026-12-07T10:26:38.467251Z`, 100% traffic. Health/build marker passed. Normal idle expiry closed the smoke room; final version readback matched the same version/tag at 100%. Sanitized evidence is attached to run 47798732056. No remote migration/reset or Production write occurred.
- The exact deployed source is live despite the failed post-deploy smoke gate. For the next authorized Staging publish, the verified current baseline is:

STAGING_PREDEP_EXPECTED version=4b6adf8c-1d06-4bc2-8f64-a98ce292d615 tag=ux3-staging-47798732056-1-064730f3807de7a9cf9d77c64f360b199157f679

## Current boundary and next action

- Latest authority reviewed: UX3 Design D22.55 and Agent Workflow AUTO-08. D22.55 releases no new feature batch. Do not resume W1, start another UX3 task, modify Bot/game behavior, weaken smoke assertions, or infer Owner device acceptance.
- **Next:** Manager reviews the bounded Staging Bot smoke failure and decides whether a separate authorized follow-up is required. UX3 Agent stops pending that review.
