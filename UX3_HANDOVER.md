# UX3 Coding Agent Handover

**Batch:** `INT-UX-STAGING-01` (live D22.53 retains D22.51 S1→S2→S3; AUTO-08). S1/S2 are locally prepared; S3 exact-SHA CI and Shared Staging deployment are pending. No deployment has been attempted by this batch.

## S1 — Main synchronization

- UX3 pre-sync `UX_PRE=d4053eede9769e3cd4ae6d75569233838a31cc4b`; task-pinned Main `M=43ae8f6ca088048259224d93a37c54373e6f6073`; deployed Main material `P=80d2aed579f57b498736d2d42d435dcc57dcb834` ([CI 47592367985](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47592367985)). Current `origin/main=ad9ef5466b34de515380b391577e637231b4776c` is a docs-only descendant; changed paths are AGENTS, Integration Plan and GPP guide/status. Current `origin/ux3=5c9b57a15441e9fc0e5ff726fb6ce7e0bc0f27bd` adds docs-only UX3 governance/design commits. Both diffs were inspected; no new shared runtime material.
- A real no-commit Main merge into UX_PRE is prepared. Latest UX3 Design, Workflow, Manager Guide, Bootstrap and Debugging Skill are preserved. AGENTS combines current Main's shared body with the latest UX3-only routing section. The workflow and factual Handover are UX3-owned. Current UX3 docs ancestry will be included before push; no force push.
- Shared `app`, `game`, `worker`, `tests`, `scripts`, `drizzle`, package/lock, root config and migration paths are byte-identical to current Main. Inherited `.github/workflows/*` are unchanged; only branch-specific `.github/workflows/ux3-ci.yml` differs. Its Main deployment workflow blob is `0a51c47f3cac5c9d57a9ed804222fa4f0860f8da`.
- The integrated Worker exports the existing `BotProgressAlarm` class and queue handler. `drizzle/production` contains the existing 16 migration files. R6 is already in Main and was not reimplemented.

## S2 — Shared Staging workflow

- Only the UX3 workflow adds material code/configuration. It keeps the four full validation gates, adds canonical Staging config validation and the gated fifth Shared Staging job. No Main CI, game code, tests, dependency, AI branch or remote database was changed.
- The deploy job uses the AI workflow's current shared lock key `cloudflare-deploy-refs/heads/feature/smart-bot-player` with cancellation disabled. It checks exact source, Main ancestry and workflow identity; validates the generated fixed target; reads the existing canonical D1 ledger and Worker version; deploys only the existing integrated Worker; performs health plus the existing bounded human+3-Bot smoke and normal room expiry; then reads back the same version/tag at 100% traffic.
- Local checks passed: `npm ci` (36 existing audit findings reported); canonical Staging config/deployment tests 10/10; Staging build and canonical guard; both embedded exact-target guards; Wrangler dry-run with `BotProgressAlarm`, existing Queue and D1; workflow YAML parse, eight embedded Node syntax checks, and targeted `git diff --check`. No local Browser/device test, Cloudflare write, migration or database reset occurred.

## S3 — exact CI and deployment

- Immediately before push, no queued or running Actions jobs were observed. The latest AI source movement after deployed material `ff5f1645acbf0c3bfdcefe356f3e289952a29541` is docs-only; its deployment workflow still uses the lock key above. Latest observed Staging baseline is Worker version `21819c1d-8840-46fb-b871-aa5c0746bdd4`, tag `aip-staging-47587084647-1-ff5f1645acbf0c3bfdcefe356f3e289952a29541`; the hosted job rechecks the actual version and canonical 16-entry ledger under the shared lock before publishing.
- **Current result:** not yet pushed; exact-SHA CI and this batch's Worker version/smoke/cleanup do not exist. After deployment, record exact source/run/jobs/counts, Worker version/tag/traffic, health, bounded smoke and room closure. Stop at batch end for Manager review. Owner iPhone acceptance, Main integration/Production and independent Manager acceptance remain separate.
