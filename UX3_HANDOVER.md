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
| G3E1 | Source implemented locally; feature commit, exact-SHA CI and D17 evidence pending | — | — | 0/4 |

## Current unit — FE-18G3E1

**Implementation:** Moved the automatic normal-draw decision/controller to `app/interaction/automatic-normal-draw-controller.tsx`; the unchanged 100ms initial delay now has one exported constant also used by the page's turn notice. Moved response/rescue timeout effects and `delayUntil` into `use-automatic-response-timeouts.ts`; the two native refs are called at their original hook slots, `onActionRef` and its update effect stay in GameRoom, and both timeout effects retain their original order and dependency values. GameRoom keeps the same `AutomaticNormalDrawController` mount and five props. No gameplay rule, action payload, shared-window choice, retry authority, timer cadence or presentation gate changed.

**Focused validation before feature commit:** 9 directly affected test files passed 83/83, including seven new mounted lifecycle tests. Coverage includes 100ms initial draw, one accepted request, fresh same-authorization bounded retry, changed authorization, new revision, busy deferral, stale timer after unmount, response start/decline and mandatory trigger payload, shared-window exclusion, rescue start/expiry and cleanup. `node --check` and `git diff --check` passed. Scoped ESLint on new modules/tests/registry: 0 errors, 2 exhaustive-deps warnings because the exact original dependency arrays intentionally omit stable refs. Page lint with only the known local hooks analyzer disabled: 0 errors, 4 existing exhaustive-deps warnings. No local Browser/device test was run.

**First-divergence ledger:**

- Local page ESLint — expected targeted lint to complete; actual `react-hooks/rules-of-hooks` overflowed with `RangeError: Maximum call stack size exceeded` at `app/page.tsx:1052`. This is the known local analyzer failure recorded at G3D; the same local invocation with only that analyzer disabled reported 0 errors and four warnings. Full unmodified GitHub lint remains required and pending.
- New timeout hook lint — initial `react-hooks/immutability` treated the passed native refs as mutable hook arguments because the local aliases lacked a `Ref` suffix. Renamed only those aliases to `automaticResponseTimeoutRef` / `automaticRescueSkipRef`; no effect order, dependency array or runtime behavior changed. Re-run reports 0 errors; two exhaustive-deps warnings document the deliberate exact-array preservation.

**Delivery status:** Current source changes are within D22.31's FE-18G3E1 production/test allowlist and are not yet committed. Feature commit SHA, exact Actions run, all five job results, shared Worker version/smokes and deployment evidence remain pending. Do not start G3E2 until those gates pass and this Handover records them.

After exact-SHA CI and D17 deployment pass, record focused checks, source SHA, all five job results, Worker target/version/smoke evidence and any diagnosis ledger; then advance to G3E2. After G3E6, STOP for consolidated Manager review. Do not start G3E7, FE-19, another refactor or a merge.
