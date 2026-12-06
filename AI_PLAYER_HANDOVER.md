# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Verified Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D96–D97 / AUTO-9.

**Status: PENDING_REVIEW — B4 stability repair, round 1; AUTO-9 checkpoint 2/4.** D97 makes the four-repair count a review/escalation checkpoint, not a publishing cap. The D95 Owner-reported Lu Bu Dismantle `target_card` stall remains **OPEN / NOT REPRODUCED**; this candidate changes regression tests and Staging evidence/cleanup tooling only, and claims no gameplay runtime fix. The old B4 room remains **FAILED / historical room UNVERIFIED** and is non-blocking under D96. Production was not deployed or modified.

## Delivered source and local evidence

- Source commit `7e48b39643a1ce7a5adb735c6d7e05ce7e030517` is pushed to this branch and is the exact SHA used by CI/CD. D95's deterministic human + genuine three-Bot Worker/D1/DO/Queue regression ran at normal pacing **1/1 PASS twice** (26.13s, 24.15s); it checks exact response-window revision binding, durable successor, real 1–4s pacing, automatic opaque target selection, card conservation, privacy and turn handoff. D94 focused smoke/cleanup/workflow tests: **22/22 PASS**. Targeted syntax checks, ESLint and `git diff --check`: **PASS**.
- The previous exact-SHA API failure on `d5a32b2` (#47667490416, attempt 1) was the fast-pacing profile running the normal-pacing assertion; this candidate isolates the D95 profile. AUTO-9 round 1 has used two submissions/repairs (2/4); do not reset the count.

## Exact-SHA CI/CD and Staging evidence

- [GitHub Actions #47671894927, attempt 1](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47671894927), exact head `7e48b39643a1ce7a5adb735c6d7e05ce7e030517`, completed **success** in 17m40s. Lint/Fast (including build), API, Browser startup smoke, isolated AI Staging deployment and Staging room closure all **success**. Production deploy **SKIPPED**.
- Isolated Worker `three-kingdoms-ai-staging` deployed at 2026-12-06 16:24:57 UTC, version `621b08b8-9fd7-48e1-9807-74800a196fe9`; Staging URL: https://three-kingdoms-ai-staging.dai-jinge.workers.dev. Generated Worker/D1 target, dry-run, canonical migration prefix, isolated migration application, no-pending-migrations and exact ledger checks passed.
- Hosted ordinary human + three genuine Bot smoke passed in **160.883s**: hero selection completed for all three Bots; 14 Bot actions, 29 revisions, 6 human actions; turn handoff, stable human-owned decision and private-information isolation all true. This was a bounded normal-game smoke, not a full match and not the targeted Dismantle incident reproduction.
- The newly created test room closed after its normal idle window. Authenticated expiry/readback succeeded on the first attempt after **312.266s**; `status=finished`, `phase=finished`, four HTTP 200 responses, no revision change during the wait. Sanitized correlation: `91f57dfbbec7630987bcefe244c801aba3151f90f328fe7e9a7223d530a1e081`. Evidence artifact: [staging-headless-bot-smoke-evidence](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47671894927/artifacts/15996864460).

## Next bounded action

Manager: independently review the exact source diff and Actions evidence. Then arrange Owner iPhone retest against the exact Staging Worker version above using the original mixed-game sequence: Lu Bu uses Dismantle, `target_card` opens, and verify automatic legal selection, settlement and subsequent turn handoff at normal timing without refresh/polling. Keep the incident open until that targeted result is recorded; if it fails, use the observed evidence for an in-scope repair. Do not start B5 or claim product acceptance.
