# UX3 Coding Agent Handover

**Current authority:** UX3_DESIGN.md D22.29 (`4fbe22378251a2519de434b5bac6838a6a798763`), released finite batch FE-18G1 → G2 → G3A → G3B → G3C → G3D. Continue only after each unit's exact-SHA validation, D17 deployment and handover checkpoint. Stop after G3D. G3E and FE-19 are not released. Owner iPhone acceptance remains parallel and pending.

**W4 isolated worktree:** `/Users/jingedai/.codex/worktrees/ux3-w4-20261203`, branch `codex/ux3-w4-20261203`, based on D22.29. W3 accepted runtime: `0a08e7960725988584dc740c0cfa5f8f6969ff98`; D22.29 source baseline has the same runtime page blob. No UX2, AI, main, server, CSS, workflow, Wrangler, schema, dependency-manifest or gameplay-rule changes are in scope.

## FE-18G1 — Room Entry Views

**Status:** functional change prepared; exact-SHA CI and D17 are pending the source commit. No deployment has been attempted.

Extracted Brand/Role, WaitingRoom and its draft editor, HeroSelection, HeroInfoDialog, HeroDetailsPreview and shared hero display helpers to the D22.29 paths. Home still selects the same routes and passes only explicit read-only view fields. The waiting-room revision key, server callbacks, candidate privacy, TEST controller flow, preview focus/measurement lifecycle and page named compatibility exports remain in their existing roles.

**Focused verification before commit:** 73/73 passed across `ux3-room-entry-views`, `room-safety-render`, `test-hand-presets`, `private-choice-dialog-boundaries`, `mobile-seat-ring-layout`, `opponent-public-inspector` and `component-boundaries`. Scoped ESLint: 0 errors, 5 existing `page.tsx` exhaustive-deps warnings; the local `react-hooks/rules-of-hooks` analyzer overflows on this large page, so only that analyzer was disabled for the targeted run. `git diff --check` passed. No local Browser/device run was performed. Full configured lint/build, Fast, API, Browser Smoke and D17 remain exact-SHA CI gates.

**First-divergence ledger:**

- Fresh isolated worktree lacked `tsx`/`eslint`; test and lint processes failed before loading source (`ERR_MODULE_NOT_FOUND`). Installed locked dependencies with `npm ci`; no manifest/lock change. Re-run reached the tests.
- The initial new test file had unmatched closing parentheses; `node --check` identified the test syntax defect. Fixed the test only; syntax check and focused suite pass.
- A helper test expected `heroSkillNames` to use fallback for an explicit empty array. The unchanged source uses nullish fallback, so `[]` correctly remains empty; updated the oracle to test `undefined` fallback and preserve the empty-array case. No product change.
- Two `room-safety-render` assertions still attributed HeroSelection markup and the HeroDetailsPreview observer to `page.tsx` after the authorized extraction. Retargeted them to the extracted modules while retaining rendered role/privacy, details-measurement and Hand-geometry checks. Focused suite passes.
- Initial local lint hit the known `react-hooks/rules-of-hooks` stack overflow at `app/page.tsx`; rerun with only that local analyzer disabled reported 0 errors and 5 existing warnings. The exact CI configured lint has not yet run.

| Unit | Source SHA | Exact-SHA CI | D17 deployment | Repairs |
| --- | --- | --- | --- | --- |
| FE-18G1 | pending source commit | pending | pending | 0/4 |

**Next authorized unit:** FE-18G1 exact-SHA CI and D17 checkpoint; then automatically proceed to FE-18G2 under D22.29.

## Accepted predecessor

W3 final source `0a08e7960725988584dc740c0cfa5f8f6969ff98`; exact CI run [47023501041](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47023501041) passed (Fast 902/902, API 397/397, Browser 17/17). D17 deployment succeeded to the shared Worker; version `1ea9e1f2-0e8d-4450-9418-3e26bd7604d1`. No remote D1 migration was run. Owner iPhone acceptance remains pending.
