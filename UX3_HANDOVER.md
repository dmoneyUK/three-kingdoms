# UX3 Coding Agent Handover

**INT-UX-STAGING-01: S1/S2/S3 complete; PENDING_MANAGER_REVIEW.** Live Design D22.53 retains the D22.51 finite batch; current workflow is AUTO-08. Stop here. Owner iPhone acceptance and Manager review are separate and pending.

## Sync and source

- Pre-sync UX3 `d4053eede9769e3cd4ae6d75569233838a31cc4b`; pinned Main `43ae8f6ca088048259224d93a37c54373e6f6073`; deployed Main material `80d2aed579f57b498736d2d42d435dcc57dcb834` ([Main CI 47592367985](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47592367985)). UX3 current docs head `5c9b57a15441e9fc0e5ff726fb6ce7e0bc0f27bd` is preserved as merge ancestry. Latest Main `ad9ef5466b34de515380b391577e637231b4776c` and AI head `f59d83cfb7363227d2530858b08edea4fcf1930b` were docs-only descendants at S3.
- Material source `ce3be950fa72a89cd229148c99704e165c3d0d32`; ancestry includes Main sync `7d038128` and UX3-doc ancestry merge `d5adb4b1`. Common app/game/worker/tests/scripts/migrations/package/config match Main exactly; inherited Main workflows are unchanged. Only branch-specific delivery workflow is `.github/workflows/ux3-ci.yml`. R6 was already integrated and not reimplemented.

## Workflow diagnosis

- Pushes `d5adb4b1` / [run 47626823630](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47626823630) and `27920179` / [run 47627304576](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47627304576) failed before jobs, each with zero check runs and no log; neither reached Cloudflare.
- `actionlint v1.7.12` exposed the workflow-definition defect: an artifact `uses:` step also contained `run:`, followed by a stale duplicate D1 read, second deploy and reduced smoke. It was removed. The independent job-level `runner.temp` context was moved to the smoke/cleanup step envs. `actionlint`, YAML parse, exact deploy/read/smoke/cleanup shape checks and targeted `git diff --check` then passed. The duplicate path is gone; the full guarded deploy path remains.

## Exact-SHA CI and Shared Staging

[Run 47627594629](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47627594629), exact source `ce3be950fa72a89cd229148c99704e165c3d0d32`: **all five jobs passed**.

| Job | Result |
| --- | --- |
| Lint / Build / Fast | Full-rule lint partitions and build passed; Fast 1269/1269 |
| API | 581 total, 579 passed, 0 failed, 2 baseline skips; Bot Runtime 93/93 |
| Browser Smoke | 17/17 |
| Shared Staging config | 10/10; generated fixed target and canonical guard passed |
| Deploy UX3 to Shared Staging | Passed, including preflight, deploy, smoke, cleanup and final readback |

- Target `three-kingdoms-ai-staging`; tag `ux3-staging-47627594629-1-ce3be950fa72a89cd229148c99704e165c3d0d32`. Worker version `bcc21f5b-44e8-4c79-a43c-4d00391d27ab` was verified at 100% traffic after deploy and unchanged at 100% after cleanup. Final readback: 2026-12-06 08:40:02 UTC.
- `/` and `/api/health` returned HTTP 200; health was `ok:true`, `worker:available`. Existing Stage D1 `62616495-59ea-4a9c-b669-2d3267a83cab` was read-only verified canonical with 16 migrations and no pending migration. No database reset, remote migration, Production deploy, or resource creation occurred.
- Hosted smoke used the ordinary `normal-human-plus-three-bots` path: one human, three Bot seats, hero selection complete; two Bot actions, turn handoff and private-isolation checks passed. Smoke ended in `playing/response`; the created room closed through normal idle expiry. No full match was run.
- The deploy job used the existing shared lock `cloudflare-deploy-refs/heads/feature/smart-bot-player`, with cancellation disabled. No competing Actions jobs were queued/running before S3. Main CI and AI source were not modified.

**Pending:** Manager's independent review and Owner's iPhone acceptance. The recorded Worker version is verified as of the final readback above; another authorized shared-Stage deployment can change it later. No next task is started.
