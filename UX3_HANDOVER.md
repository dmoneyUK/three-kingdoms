# UX3 Handover

## W1 execution checkpoint

- **Authority:** UX3-D22.12 Owner release authorizes FE-18A → FE-18B1 → FE-18B2 → FE-18C1 → FE-18C2 → FE-18C3, sequentially, with one complete initial source commit and up to four evidence-driven CI repair commits per unit. Advance only after exact-SHA five-job CI, D17 shared deploy, and this Handover update. Stop after C3 for independent Manager review; W2 is not released.
- **Latest design update:** remote `ux3` advanced with docs-only D22.13 and D22.14 commits during FE-18A. They retain the released W1 sequence and D17 policy. D22.14 records an Owner-observed public Journey render crash on runtime `04556d24` and proposes a separate hotfix that is still a draft requiring release; this FE-18A unit does not include or claim that behavior fix. Preserve the W1 source and do not mix the draft hotfix or device acceptance into it.
- **Isolation/source:** branch `ux3`, worktree `/Users/jingedai/.codex/worktrees/ux3-env-01a`. Latest docs tip: `b13b963a4a5d488bf965017484ba463bbfd4f311`; pinned runtime start: `04556d24110af902c3663c308e88f04852d9eded`. The runtime page blob matches the pinned baseline (`bdf9cdc2412db063ee7b605bc3d5268ef39cc923`). Only UX3 files in this worktree are being changed. No UX2 or AI workspace, branch, or Handover has been modified.
- **Checkpoint:** FE-18A reached `TECHNICAL_CI_PASS` and `D17_DEPLOY_PASS` at source SHA `f4b1095c3fc54630a4a80e4d67bda7240607f0d4`. One initial source commit; zero CI repair commits and zero transient retries. The exact source SHA's Actions run is [46282747647](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46282747647). Current authorized unit is FE-18B1; it has not started yet. No Manager/Owner acceptance or iPhone acceptance is claimed.

## FE-18A moved-symbol manifest (pre-commit record)

| Previous owner | New owner | Symbols |
| --- | --- | --- |
| `app/page.tsx` | `app/room-session/room-contracts.ts` | `PresentationImportance`, `PresentationEventMeta`, `PrivateHandTransfer`, `CardEvent`, `CardGroupEvent`, `GameEvent`, `PrivateStealParticipantResult`, `PrivateStealResult`, `Room` |
| `app/page.tsx` | `app/presentation/projection/event-helpers.ts` | `publicSequenceForEvent`, `eventCards`, `movesDirectlyToDiscard`, `settlesInJudgement`, `retainsAtPlayer`, `isJudgementReveal`, `appendUniqueEvents`, `eventImportance`, `describeEvent` |

The page imports the types and helpers from those modules. Contracts use only type imports and have no page dependency. The event helper has no private-result input or private-to-public transformation. A TypeScript AST comparison against the pinned page found **18/18 moved declarations exactly unchanged** after removing the new `export` modifier. The exported private result types remain distinct from `GameEvent` and public event facts. No Room selector, storage helper, queue mutation, timing, or UI owner moved.

## FE-18A local validation

- New FE-18A tests plus component-boundary and RoomSession store/gateway/poll tests: **40/40 passed**.
- Full `npm run test:fast`: **730/730 passed** (724 baseline plus six FE-18A regressions; 62 fast-test files).
- Targeted ESLint for both new modules, FE-18A tests and fast runner: passed. `git diff --check`: passed.
- Local full-file ESLint on the large page still overflows `react-hooks/rules-of-hooks` at the existing analysis region (the D22.11 Manager recorded this local analyzer limitation; no rule was changed). Running the page with that single rule disabled for diagnosis reported 0 errors and the same seven existing page hook-dependency warnings. Full unmodified lint rules remain required in GitHub CI.
- No local browser/device/screenshot test, build, API suite, or deployment was run. These remain under required GitHub CI/D17.

## FE-18A exact-SHA CI and D17 deployment

All five required jobs passed on `f4b1095c3fc54630a4a80e4d67bda7240607f0d4` in [run 46282747647](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46282747647):

| Job | Job ID | Result / observed count |
| --- | --- | --- |
| UX3 staging config guard | `141408412082` | Passed; generated staging target guard passed |
| Lint and fast tests | `141408411932` | Passed; full lint 0 errors / 29 warnings; build and shared-target guard passed; fast tests 730/730 (62 files) |
| API tests | `141408412047` | Passed; shard 1 215/215 and shard 2 182/182 (397 total) |
| Browser smoke | `141408411921` | Passed; 4/4 |
| Deploy UX3 to shared Worker | `141409856709` | Passed; generated Worker/D1 target guard and root plus `/api/health` smoke passed |

Deployment observed shared Worker `three-kingdoms`, D1 binding `three-kingdoms-db`, Worker Version ID `62a05697-0b4d-4bba-aa26-ccbbebe606ea`. The landing page had no build marker, so live source-SHA attribution is unverified. No remote D1 migration ran. CI annotations: 29 existing ESLint warnings (0 errors) and GitHub's Node.js 20 deprecation notice for checkout/setup-node actions; no warning was suppressed or changed.

## W1 source / CI / deploy ledger

| Unit | Source SHA | Exact CI (five jobs) | Shared Worker version | Result / retirement evidence |
| --- | --- | --- | --- | --- |
| FE-18A | `f4b1095c3fc54630a4a80e4d67bda7240607f0d4` | [46282747647](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46282747647), 5/5 pass | `62a05697-0b4d-4bba-aa26-ccbbebe606ea` | 18 types/helpers moved with exact AST parity; old page declarations retired; no behavior/owner changes |
| FE-18B1 | Not started | — | — | Current authorized unit; begin after this Handover checkpoint is pushed |
| FE-18B2 | Not started | — | — | Queued within released W1 |
| FE-18C1 | Not started | — | — | Queued within released W1 |
| FE-18C2 | Not started | — | — | Queued within released W1 |
| FE-18C3 | Not started | — | — | Queued within released W1 |

The required code SHA gate is the active `ux3` workflow's five jobs: staging guard, lint/build/fast, API, browser smoke, and shared deploy with root plus `/api/health` smoke. D17 targets the existing Worker `three-kingdoms` and D1 binding `three-kingdoms-db`; no UX3 remote D1 migration, new resource, or workflow/config change is authorized. The deployment job's observed Worker version and marker status will be recorded per source SHA. The W1 CI/deploy gate is not Owner device acceptance; D22.14's UAT-01 remains blocked pending its separate authorized correction and retest.

## Current resume point

Push this green FE-18A Handover checkpoint, then re-read the latest D22.12 W1 contract and start FE-18B1 on top of the exact green source SHA plus verified docs-only commits. For each later unit, record exact-SHA CI, deployment, and symbol-retirement evidence before advancing. Stop for an evidenced blocker or exhausted repair budget; otherwise stop only after FE-18C3 for independent Manager review.
