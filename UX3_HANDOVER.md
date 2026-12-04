# UX3 Coding Agent Handover

**Current status:** UX3-LORD-BADGE-01 is delivered at source SHA `0f730edacee7b5279658e4a426dbd56212e22af5`; exact-SHA CI and D17 deployment passed. **STOP for Manager independent review.** Do not start Draw Journey or another task. Owner iPhone visual acceptance remains pending.

**Authority/baseline:** `docs/UX3_DESIGN.md` D22.44; `docs/UX3_AGENT_WORKFLOW.md`; `docs/UX3_DEBUGGING_SKILL.md`. D22.44 release parent `56f1bde160fee7b55425f575d93366424ebaa6e2`; accepted material baseline `455387d0610a7a6c54ed647ee86e2e6953f7027f` / run [47402653399](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47402653399). The independent worktree was at docs-only release `78f1d9cf`; source paths matched the accepted material baseline before edits. Worktree: `/Users/jingedai/.codex/worktrees/ux3-w4-20261203`, branch `codex/ux3-w4-20261203`, pushed only to `origin/ux3`.

## UX3-LORD-BADGE-01 — delivered

**Commit:** [`0f730eda`](https://github.com/dmoneyUK/three-kingdoms/commit/0f730edacee7b5279658e4a426dbd56212e22af5), `[UX3-LORD-BADGE-01] feat: mark the public Lord on opponent seats`.

**Scope:** only `app/components/game/game-room.tsx`, `app/components/game/opponent-player-card.tsx`, `app/sequence-overrides.css`, `tests/room-safety-render.test.mjs`, and `tests/ux3-local-hand-board-view.test.mjs` changed. GameRoom converts the existing public `player.role === "Lord"` into the single typed `isPublicLord` boolean; the seat leaf never receives or reads raw role. The public API already returns Lord identity while concealing other living opponents' roles. The badge renders only for `playerHero && player.isPublicLord`, as one static accessible gold/dark SVG in the existing overlay. No gameplay, API, role authority, board anchor, name strip, or layout owner changed.

**UX3-DEBUG-01 ledger:** the first divergence was the GameRoom seat projection omitting the already-public Lord fact; the leaf type/render path had no Lord indicator. The API proof is `app/api/rooms/route.ts` public player projection; the leaf contract receives a boolean only. Focused privacy tests cover null/other roles, defeated/finished non-Lords, same Hero with different roles, host/nonhost, own-player exclusion, and viewer switch (`myRole`/`meId`/`CurrentAction`). Geometry evidence: the overlay is absolute, z-index 3 and pointer-transparent; the existing switch is z-index 5 at top/left 5px with 48×28px minimum dimensions; mobile seats have a 56px minimum width, 5-player and mobile side seats use 108px height, and mobile top-ring seats use their measured seat height. The new badge stays top/right 3px at 16px by default; when the existing switch is visible at ≤650px it moves to top 35px/right 3px at 14px, below the switch. The existing desktop 10-seat switch remains bottom-left and the bottom name strip is untouched. This is source/CSS geometry review, not device visual proof.

The first focused run was **36/37** because the new tooltip assertion inspected the whole seat and matched the existing player-name `title`. The SVG had no title; this was a test-scope defect. The assertion was narrowed to the SVG element, without production changes. Rerun command `node --import tsx --test --test-concurrency=1 tests/room-safety-render.test.mjs tests/ux3-local-hand-board-view.test.mjs` passed **37/37** (local Node 26.3.0 / npm 12.0.2). Targeted full-rule ESLint command `npx eslint app/components/game/game-room.tsx app/components/game/opponent-player-card.tsx tests/room-safety-render.test.mjs tests/ux3-local-hand-board-view.test.mjs` passed with **0 errors**; it reported seven existing GameRoom React Hook warnings in unchanged locations (ESLint 9.39.4). `git diff --check` passed and the exact five-file source/test allowlist was verified.

**Exact-SHA CI:** run [47425179386](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47425179386), head SHA `0f730edacee7b5279658e4a426dbd56212e22af5`, **SUCCESS; all five Jobs passed** (GitHub Actions Node 22.13.0):

| Job | Job ID | Evidence |
| --- | ---: | --- |
| UX3 staging config guard | `145363683449` | 52/52; generated UX3 config and unsafe-target rejection passed |
| Lint and fast tests | `145363683656` | Both full-rule lint partitions, Build, offline shared-target guard and Fast passed; deploy guard 17/17; Fast 995/995, 0 skipped |
| API tests | `145363683579` | 397/397 across 32 files and 2 shards |
| Browser smoke | `145363683121` | 17/17 |
| Deploy UX3 to shared Worker | `145366884613` | D17 passed; Worker Version ID `7a2a1f6e-0c13-491f-94c0-fcd50a304980` |

Full-rule lint warning comparison against baseline run `47402653399`: **32 warnings in each run; all warning messages identical; delta 0** (7 in the isolated GameRoom partition and 25 in the remainder). No lint errors.

**D17 evidence/limits:** the authorized existing workflow built and verified the shared Worker target offline, deployed automatically to `https://three-kingdoms.dai-jinge.workers.dev`, then its `curl --fail --location` root and `/api/health` smoke step passed. The landing page returned no `data-build-sha` marker, so the live page's content cannot be attributed to this SHA; another eligible branch may deploy later. No remote D1 migration, manual deployment, resource creation, or local browser/device run occurred.

**Review gate:** Manager independently reviews the five-file diff, role privacy and exact-SHA CI. Owner still needs iPhone checks for badge readability and actual non-overlap in 4/5/6 seats, portrait/landscape, TEST switch, target/Inspector touch, and other-role privacy. Neither Manager acceptance nor Owner device PASS is claimed here. Draw Journey remains prepared and unreleased.
