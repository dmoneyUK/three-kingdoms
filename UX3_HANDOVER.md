# UX3 Coding Agent Handover

**Current authority:** UX3_DESIGN.md D22.29 (`4fbe22378251a2519de434b5bac6838a6a798763`). Owner-released finite batch: FE-18G1 → FE-18G2 → FE-18G3A → FE-18G3B → FE-18G3C → FE-18G3D, advancing only after each exact-source validation, D17 deployment and handover checkpoint. Stop after G3D. G3E and FE-19 are not released. Owner iPhone acceptance may run in parallel and remains pending.

**Isolated W4 worktree:** `/Users/jingedai/.codex/worktrees/ux3-w4-20261203`, branch `codex/ux3-w4-20261203`. Started from D22.29 commit `4fbe22378251a2519de434b5bac6838a6a798763`; accepted W3 runtime `0a08e7960725988584dc740c0cfa5f8f6969ff98`. UX2, AI, main, server, CSS, workflow, Wrangler, schema and dependency manifests were not changed.

## W4 delivery checkpoints

| Unit | Source SHA | Exact-SHA CI | D17 shared Worker | Repairs |
| --- | --- | --- | --- | --- |
| FE-18G1 | `7e20a4624d201c21b1e3f0ddd560d56b693ca566` | [run 47110252028](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47110252028): staging job `144266806276` PASS (52/52); Lint/Build/Fast `144266806077` PASS (Fast 911/911); API `144266806286` PASS (397/397, 215 + 182); Browser Smoke `144266805650` PASS (17/17). | Deploy job `144270293165` PASS to `https://three-kingdoms.dai-jinge.workers.dev`; root and `/api/health` smoke requests passed; Worker Version ID `d46d2c1f-83f3-4189-8b8a-b6047d62936b`. The workflow built with this SHA and the deployed version ID was returned. The live landing page had no build marker, so smoke cannot independently attribute subsequent live page content to this SHA. No remote D1 migration. | 0/4 |

## FE-18G1 — Room Entry Views (complete)

Extracted Brand/Role, WaitingRoom and its draft editor, HeroSelection, HeroInfoDialog, HeroDetailsPreview and shared hero display helpers to D22.29's paths. Home retains route selection and callbacks, passing only explicit read-only view fields. The waiting-room revision key, preset draft/revision save, host-only TEST controls, legacy seat display/start disable, server-owned candidate permissions, private normal candidates and TEST controller flow remain intact. Existing page named compatibility exports remain direct re-exports. Hero details remain at their current GameRoom render site with seat/dock measurement, focus, outside-dismissal and cleanup lifecycle.

**Focused verification:** 73/73 passed across `ux3-room-entry-views`, `room-safety-render`, `test-hand-presets`, `private-choice-dialog-boundaries`, `mobile-seat-ring-layout`, `opponent-public-inspector` and `component-boundaries`. Scoped ESLint: 0 errors and 5 existing `page.tsx` exhaustive-deps warnings; the local `react-hooks/rules-of-hooks` analyzer overflows on this large page, so only that analyzer was disabled for the targeted run. CI's full configured lint and build passed. `git diff --check` passed. No local Browser/device test was run.

**First-divergence ledger:**

- Fresh isolated worktree lacked `tsx`/`eslint`; test/lint failed before loading source (`ERR_MODULE_NOT_FOUND`). Installed locked dependencies using `npm ci`; no manifest/lock change. Re-run reached source and tests.
- Initial new test file had unmatched closing parentheses; `node --check` identified a test syntax defect. Corrected only the test; syntax check and suite pass.
- A helper test expected fallback skills for an explicit empty array. The preserved implementation uses nullish fallback, so `[]` stays empty; adjusted the oracle to test `undefined` fallback and explicit-empty behavior. No product change.
- Existing `room-safety-render` assertions still assigned extracted HeroSelection markup and HeroDetailsPreview ResizeObserver to `page.tsx`. Retargeted source ownership assertions to the extracted modules and retained rendered privacy, details measurement and Hand geometry checks. Focused suite passes.
- Initial local ESLint reached the known `react-hooks/rules-of-hooks` stack overflow in `app/page.tsx`; targeted rerun with only that local analyzer disabled reported 0 errors and 5 warnings. Exact CI's unmodified full lint passed.

**Next authorized unit:** FE-18G2. Its starting runtime is G1 source SHA `7e20a4624d201c21b1e3f0ddd560d56b693ca566` plus the following documentation-only Handover checkpoint. No G2 source edits have started.

## Accepted predecessor

W3 final source `0a08e7960725988584dc740c0cfa5f8f6969ff98`; exact CI [run 47023501041](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47023501041) passed (Fast 902/902, API 397/397, Browser 17/17). D17 deployment succeeded to the shared Worker; version `1ea9e1f2-0e8d-4450-9418-3e26bd7604d1`. No remote D1 migration was run. Owner iPhone acceptance remains pending.
