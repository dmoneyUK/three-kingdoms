# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

Reviewed latest `docs/AI_PLAYER_DESIGN.md` through D102.7, operative D101.2, `docs/AI_PLAYER_AGENT_WORKFLOW.md` AUTO-9, `docs/AI_PLAYER_ROADMAP.md`, `AGENTS.md` and this handover. D102 remains `PLAN_FOR_REVIEW / NOT RELEASED` and was not implemented.

**Status: PENDING_REVIEW — D100 and D101-A/B delivery.** Do not mark accepted or start B5/D102.

## Sync and source

- Safely merged latest `origin/main` `48af25821c1fb89c50e9fe2358c34da64efa7bfd` at merge `ca415d8166dc353778419172c838163dbfaac662`; verified Main is an ancestor of the delivered source.
- Exact delivered source SHA: `23775345b38787b8ddc810cbaa5decaf9004ce26`. `origin/feature/smart-bot-player` matched this SHA at verification.
- D100 persists Queue send attempt ordinal and possible-publish time, reconciles receipts by exact generation/ticket/attempt, bounds sends to three and final claim grace, and retains mandatory Borrowed Sword choice fallback. Deterministic state regressions cover late receipts, final grace, bounded attempts and legacy state normalization.
- D101-A reconciles obsolete room-local Bot Work at human/timer boundaries with room/Work/lease fences and fresh-state checks. Regressions include changed Negation submission under an unchanged room stamp and expired-work handling.
- D101-B uses the approved private typed Judgment checkpoint for choice, committed destination and continuation recovery. API regressions cover Lightning, Overindulgence, Rations Depleted and Eight Trigrams/semantic Dodge, including privacy and card ownership.
- Added a genuine Normal Mode mixed-game regression: one authenticated human plus three real Bots; Guo Jia obtains Lightning's effective Judgment, transfers the missed Lightning once, draws once and returns control to the human. The test verifies physical card conservation and that the human projection exposes no Bot hand/arrival details.

## Validation and release evidence

- Focused local regression: `GAME_TEST_NAME_PATTERN='D101-B a genuine mixed-game Bot obtains Guo Jia' npm run test:bot:runtime` — 1/1 passed (0.82s total); targeted ESLint and `git diff --check` passed.
- Exact-SHA GitHub Actions [run 48651013846](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48651013846), head `23775345b38787b8ddc810cbaa5decaf9004ce26`: lint/build/fast, API and Bot Runtime, existing Browser Smoke, Staging config/release safety, and Publish/verify Shared Staging all succeeded.
- Shared Staging deployed the exact SHA after safety checks and migrations. Worker version `79d5fd41-0156-49e2-a289-d1883c1e83bf`, tag `wtk-staging-48651013846-1-23775345b38787b8ddc810cbaa5decaf9004ce26`, 100% traffic, final version readback true, read-only Health/homepage checks passed. Evidence artifact: `shared-staging-release-48651013846-1` (ID `16459427999`).
- No Production deployment or Production job. Hosted game was `NOT_RUN_BY_POLICY`; no Staging room was created or cleaned up. Historical incident root cause and Cloudflare CPU/account usage remain unverified; this delivery did not claim otherwise.

## Next checkpoint

Manager independently reviews the exact source SHA, test coverage and run evidence above. Keep D102 and B5 held until their separate gates; no further implementation is currently authorized by this handover.
