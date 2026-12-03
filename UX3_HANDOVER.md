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
| G3E1 | In progress; source commit, exact-SHA CI and D17 evidence pending | — | — | 0/4 |

## Current unit — FE-18G3E1

**Pre-edit checkpoint:** D22.31 release and source lineage verified as above. No source/test changes have been made. The allowed production files are `app/page.tsx`, `app/interaction/automatic-normal-draw-controller.tsx`, and `app/interaction/use-automatic-response-timeouts.ts`. The exact implementation, hook order, existing payload/identity semantics and allowed focused regressions are defined in D22.31. Commit subject must include `FE-18G3E1`.

After exact-SHA CI and D17 deployment pass, record focused checks, source SHA, all five job results, Worker target/version/smoke evidence and any diagnosis ledger; then advance to G3E2. After G3E6, STOP for consolidated Manager review. Do not start G3E7, FE-19, another refactor or a merge.
