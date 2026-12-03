# UX3 Coding Agent Handover

**Current authority:** UX3_DESIGN.md D22.31, release commit `5b49947e8614c8a275558f67f692dfac07af056a` (Design blob `40cc1ada7c3c61f1941ef863fafed2e00777bae7`). Owner-released finite batch: FE-18G3E1 → G3E2 → G3E3 → G3E4 → G3E5 → G3E6. G3E7 and FE-19 remain gated. Owner iPhone acceptance may proceed independently and remains a separate human verdict.

**Isolated worktree:** `/Users/jingedai/.codex/worktrees/ux3-w4-20261203`, branch `codex/ux3-w4-20261203`, push target `origin/ux3`. Before source editing, checked-out branch SHA is `5b49947e8614c8a275558f67f692dfac07af056a`; the runtime/source baseline is accepted G3D `83682f1a11edc952dfbd14157d0388e9de7c45cf`. Comparison from that runtime to the release shows no changes under `app/`, `game/`, `tests/`, `.github/`, or `scripts/`; only `docs/UX3_DESIGN.md` changed. Worktree was clean. No source/test edits or tests have been run for G3E1 yet.

## Delivery gate and completed predecessor

Each unit requires focused checks, four exact-source validation jobs (staging guard; Lint/Build/Fast; API; Browser Smoke), then the released D17 fifth shared Worker deploy job. Current regression floors: Fast 946, Guard 52, API 397, Browser Smoke 17. No local Browser/device tests, remote D1 migration, extra resource, manual deploy, or cross-branch merge. Advance only after all four validation jobs and D17 deployment pass and this handover is updated.

| Unit | Source SHA | Exact-SHA CI | D17 Worker version | Repairs |
| --- | --- | --- | --- | --- |
| G1 | `7e20a4624d201c21b1e3f0ddd560d56b693ca566` | [47110252028](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47110252028), all five jobs passed; Fast 911, Guard 52, API 397, Browser 17 | `d46d2c1f-83f3-4189-8b8a-b6047d62936b` | 0/4 |
| G2 | `ef0e91a57c4ceac4f0fa8e5217073b0017fd4e55` | [47117075961 attempt 2](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47117075961/attempts/2), all five jobs passed; Fast 915, Guard 52, API 397, Browser 17 | `f8614bef-2428-462d-8ae8-b9736826d9d4` | 1/4 |
| G3A | `a2d338142710a7e8117537f9f1b44067ab5e720b` | [47124217585](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47124217585), all five jobs passed; Fast 922, Guard 52, API 397, Browser 17 | `5cc23d58-d05f-4f17-b2c1-bb0fed22c669` | 0/4 |
| G3B | `2ceafd763abdd3c856d2dd760058818dcc7b23dc` | [47128260389](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47128260389), all five jobs passed; Fast 930, Guard 52, API 397, Browser 17 | `cfa457a5-aa56-4040-972a-f8fc5423f511` | 0/4 |
| G3C | `852b814be0d1d56749eac77b06e2b8d2eb7ddb92` | [47136848433](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47136848433), all five jobs passed; Fast 941, Guard 52, API 397, Browser 17 | `f706229c-9d05-405a-8e9a-dbf6187097cc` | 0/4 |
| G3D | `83682f1a11edc952dfbd14157d0388e9de7c45cf` | [47146025312](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47146025312), all five jobs passed; Fast 946, Guard 52, API 397, Browser 17 | `d53ae044-4e63-4afe-bae3-d6434c0a664d` | 1/4 |
| G3E1 | `0efc90e7d8ab0df9d37d5b3a3cd2ea4b45cb53a2`; [run 47171762153](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47171762153), all five jobs passed: Guard 52, Fast 953, API 397, Browser 17 | `24d95ec5-7729-46b2-ba29-770acea88eeb` | 0/4 |

## Completed unit — FE-18G3E1

Moved the automatic normal-draw controller and response/rescue timeout effects into the two D22.31 modules. GameRoom keeps the same mount and props; refs remain at their original hook slots; the root `onActionRef` update effect and both timeout effect orders/dependency values remain. The 100ms initial delay is shared with the turn notice through one constant. No action, authorization, retry, shared-window or timer behavior changed.

Focused checks passed 83/83 across nine directly affected files, including seven new mounted lifecycle tests; `node --check` and `git diff --check` passed. Exact-SHA run [47171762153](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47171762153): staging guard job `144486717930` PASS (52), Lint/Build/Fast `144486717513` PASS (Fast 953), API `144486718112` PASS (397), Browser Smoke `144486717959` PASS (17), D17 deploy `144489397659` PASS. Generated target guard verified Worker `three-kingdoms` and D1 binding `three-kingdoms-db`; no remote migration occurred. Deployed to `https://three-kingdoms.dai-jinge.workers.dev`; root and `/api/health` smokes passed; Worker Version ID `24d95ec5-7729-46b2-ba29-770acea88eeb`. No landing-page build marker was present, so subsequent live content is not independently attributable to this SHA.

**First-divergence notes:** Local page ESLint's known `react-hooks/rules-of-hooks` analyzer overflowed at `app/page.tsx:1052`; rerun with only that local analyzer disabled reported 0 errors and 4 warnings. Initial new-hook lint flagged ref aliases lacking the `Ref` suffix; renamed only those locals, preserving effect order/dependencies. Final targeted lint on new modules/tests reported 0 errors and 2 exhaustive-deps warnings because the original dependency arrays deliberately omit stable refs. The unmodified full GitHub lint passed. No local Browser/device test was run.

## Current unit — FE-18G3E2

**Pre-edit checkpoint:** E1 source/runtime base `0efc90e7d8ab0df9d37d5b3a3cd2ea4b45cb53a2` is the exact checked-out source SHA before this Handover-only checkpoint. The tree through `app/`, `game/`, `tests/`, `.github/`, and `scripts/` matched that green SHA; only this Handover changes afterward. Allowed production files: `app/page.tsx`, new `app/presentation/lifecycle/use-private-draw-presentation.ts`, and new `app/components/game/private-draw-view.tsx`, plus D22.31's named new/direct regression tests and Fast registration. Preserve private scope, proof, seen/arrival and PACE semantics exactly; do not edit `use-private-hand-arrivals.ts`, add private state, or move shared viewer-switch/PACE orchestration. E2 source work has not started.

After pushing this Handover-only checkpoint, verify the source/test/workflow tree still matches E1 SHA `0efc90e7`, then implement E2. Record its focused tests, exact five-job CI and D17 outcome before advancing. After E6, STOP for consolidated Manager review. Do not start G3E7, FE-19, another refactor or a merge.
