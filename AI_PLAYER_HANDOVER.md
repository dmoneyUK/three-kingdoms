# Smart Bot Player — Coding Agent Handover

Branch: `review/aip-perf-bot-02` (non-deploying)

Design reviewed: **AIP-D53**, from `origin/feature/smart-bot-player` at `e9f6f4f47329c1006c34a0dd412d100470e7fbc7`

Task: **AIP-SYNC-03-COMPLETE-01**

Status: **PENDING_REVIEW** — waiting for independent AI Planner, PM, Reviewer and Owner acceptance; the Coding Agent does not self-accept.

## Delivery

The fixed starting HEAD was `c42e571d93589d382587c0f9f06390fcf72c694c`. The complete corrective implementation was committed and pushed as `ad47e78c7d2a73a2f2331468564873ab60473714`; one evidence-driven CI repair stabilized the readiness-contract assertion and was committed/pushed as the final source SHA `d632740e0cf1a9146bc546fcf7473ec7800875b4`.

All five D52 omissions were completed in that source delivery:

1. Restored mount-only Home `data-client-ready`, preserved the UX3 Gateway owner, blocked Bot lobby mutation controls for mixed Test/Bot rosters, and normalized `botStatus` to `null` for non-Bots.
2. Removed the duplicate `prepareTurnStart` path; initial deal now uses the canonical `turnStartTransition`, preserving atomic first-turn initialization, Turn Epoch, CAS and recovery behavior.
3. Registered all four required safety tests in Fast CI while retaining every existing registration, plus the AI × UX3 integration regression file.
4. Extended the existing strict semantic binding test to the first-party `app/game/worker/ai` runtime set using the same TypeScript project and AST type-only distinction; the observed scan covered 200 runtime files with no unresolved runtime/value bindings.
5. Added focused Gateway/Store/SSR/Home regressions and a real local Worker/D1 Bot terminal/retry/privacy regression. Existing exact proof coverage remains in `tests/api/da-qiao.test.mjs`, `tests/api/borrowed-sword.test.mjs`, `tests/api/stratagems.test.mjs` and `tests/api/presentation-v2-engine.test.mjs`.

## Validation evidence

- Focused non-browser tests: **73/73 passed**, including the 200-file runtime binding scan; the new AI × UX3 integration file is **4/4 passed**.
- Real local Worker/D1 Bot API test: **38 total, 37 passed, 1 intentional hourly-limit opt-out skip, 0 failed**.
- Targeted ESLint: **0 errors** (the initial scoped run retained 8 existing `app/page.tsx` hook warnings; the CI-repair assertion file also passed targeted ESLint). `git diff --check` passed.
- Exact GitHub Actions run **46523846356**, `headSha=d632740e0cf1a9146bc546fcf7473ec7800875b4`, concluded **success**:
  - Lint and fast tests: ESLint and Build passed; Fast **892/892 passed**, 82 files.
  - API tests: **486 total, 484 passed, 0 failed, 2 intentional mutually-exclusive hourly-limit skips** across two shards plus the focused opt-out.
  - Browser smoke: **13/13 passed**.
  - `Deploy isolated AI Staging Worker`: **SKIPPED**.
  - `deploy` (Production): **SKIPPED**.
- The preceding exact source run `46522575532` at `ad47e78c7d2a73a2f2331468564873ab60473714` failed only because the new readiness source assertion did not tolerate its explanatory comments. That evidence-driven test-only repair is the single CI repair used in this unit; no tests were weakened and no unchanged deterministic failure was rerun.

## Boundaries and remaining budget

No UX3 remerge or branch modification, feature-branch promotion, Staging/Hosted/Production operation, Cloudflare resource or migration change, Normal Match Driver repair, S1/S2/S3 work, GET-02, PLAY or SCALE work was performed. Staging and Production remain untouched.

Material SYNC-03 budget used: original merge + one complete corrective commit + one CI repair = **3 of the cumulative maximum 5 submissions**; **2 evidence-driven CI repair submissions remain**. The Handover-only update is not a material source submission.

Stop here at **PENDING_REVIEW**. Await independent Planner/PM/Reviewer review and Owner acceptance; do not merge, deploy, or start another task.
