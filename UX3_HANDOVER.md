# UX3 Handover

## Active priority task: UX3-HOTFIX-01

- **Authority/status:** D22.14 and D22.14-R1 Owner releases authorize the same HOTFIX-01, the enumerated binding repairs, required semantic/runtime regressions, full exact-SHA CI and unchanged D17 shared deployment. Latest design `b2491276a70b543ed2c4484612e2c63cc9079120` was re-read against `origin/ux3`. Source commit `6e53d94220ee6a41982204bfaf80ce3bac1c09ab` plus browser correction commits `885c3065eba0f3dadbaad39dfd7e27243d5210b4` and `c47d130de554daa5d1d1adad66549f559da3ec11` are pushed; the latter is current `HEAD`/`origin/ux3`. Exact-SHA runs [46297756048](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46297756048) and [46299315437](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46299315437) each passed staging guard, lint/fast and API, failed Browser Smoke, and skipped D17 deploy. Run [46300323482](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46300323482) on `c47d130d` passed staging guard (job `141463504459`), lint/fast (job `141463504643`) and API (job `141463504660`), failed Browser Smoke (job `141463504726`; 5/9 tests passed, 4 failed) and skipped deploy (job `141465198652`). Two of four permitted CI correction commits are used; two remain, with no justified same-SHA transient retry used. Current correction 3 is a local, test-only diagnostic/assertion patch, not yet committed. W1 remains paused at FE-18B2 (not started); do not resume it.
- **Safe W1 pause and baseline:** isolated `ux3` worktree `/Users/jingedai/.codex/worktrees/ux3-env-01a`, runtime pinned at FE-18B1 `a4eb0132de9172ccc45360a5488ce410bae5a54d`. Comparison with latest remote confirms only docs changed after that runtime. The worktree was clean before the hotfix; no W1 unit was in flight and no uncommitted W1 work needed saving. FE-18A/FE-18B1 source, tests, exact-SHA CI and D17 evidence remain preserved below. The saved next W1 unit remains FE-18B2 and requires Manager clearance after hotfix review and Owner device recheck.
- **Hotfix implementation scope:** production changes remain limited to the released R1 contract: claim binding and exact optional `zoneTransition` prop / `PublicH4Segment` type, three `roomId: roomCode` bindings, export of only the existing `visibleForMeasure` / `roundedRect`, one module-private exact ancestor-paint predicate and existing `fixedPublicActivityBand` import. Mounted renderer, Kirin PAC, negative claim/target identity and TypeScript semantic regressions pass locally; real Attack, DrawTwo/Negation, Equipment and Green Dragon Blade Effect Frame browser cases remain under CI. The latest run no longer had the Wrangler exit seen on the first run; all eight H4 matrix mutations were reached, but the `duplicate` case timed out without recording the expected fail-closed trace. Attack remained `PENDING_PLACEMENT` with no first-paint trace; DrawTwo/Negation recorded one browser `pageerror`, with its message not captured by the test; Effect Frame hidden-ancestor assertion expected `frame-or-h4-public-identity-mismatch`, while the production readiness path returns `matching-h4-not-paint-enabled` for that exact hidden-paint condition. Correction 3 now records up to three sanitized pageerror names/messages and emits bounded DOM/trace diagnostics for the duplicate case, and aligns the hidden-ancestor expectation with the actual validator branch. Local `node --check`, focused 45/45 tests, targeted ESLint and `git diff --check` pass. No local browser/device run was performed. This correction is evidence collection plus the proven assertion mismatch; it does not change production runtime behavior or relax the H4 safety checks.
- **Baseline evidence boundary:** D22.14 records Owner's failing client trace on build `04556d24110af902c3663c308e88f04852d9eded` and the Manager's source diagnosis at `a4eb0132`; an exact red baseline CI was not run because historical exact-SHA CI was green and the Agent does not run a local browser/device reproduction. New exact-source browser CI and Owner device recheck remain required; green CI alone is not device acceptance.
- **Pre-R1 diagnostic ledger (all 17 original targeted diagnostics):** compared against the same TypeScript 5.9.3 compiler/options at pinned FE-18B1. Eight unresolved binding diagnostics are corrected; the other nine type diagnostics are retained unchanged from baseline and are unrelated to these call contracts. After R1, the six-file diagnostic comparison is baseline 70 / current 55 / **0 new** / 15 baseline diagnostics resolved (seven original D22.14 binding defects plus these eight R1 occurrences). No unresolved runtime/name binding remains in the six checked modules; this is scoped evidence, not a claim that the repository-wide TypeScript program is clean.

| # | Pre-R1 diagnostic | FE-18B1 baseline | After R1 |
| --- | --- | --- | --- |
| 1 | TS18004 `roomId` shorthand, `single-target-card-journey.tsx:686` | Present (`:695`) | Corrected to `roomId: roomCode` |
| 2 | TS18004 `roomId` shorthand, `single-target-card-journey.tsx:983` | Present (`:992`) | Corrected to `roomId: roomCode` |
| 3 | TS18004 `roomId` shorthand, `single-target-card-journey.tsx:1205` | Present (`:1214`) | Corrected to `roomId: roomCode` |
| 4 | TS2304 `roundedRect`, `single-target-card-journey.tsx:1010` | Present (`:1019`) | Imported from existing layout-context owner |
| 5 | TS2304 `roundedRect`, `single-target-card-journey.tsx:1016` | Present (`:1025`) | Imported from existing layout-context owner |
| 6 | TS2304 `visibleForMeasure`, `single-target-card-journey.tsx:1012` | Present (`:1021`) | Imported from existing layout-context owner |
| 7 | TS2304 `paintEnabledThroughAncestors`, `public-card-display.tsx:899` | Present (`:893`) | Exact predicate moved to one module-private owner |
| 8 | TS2304 `fixedPublicActivityBand`, `public-card-display.tsx:1269` | Present (`:1263`) | Imported from existing upper-anchor owner |
| 9 | TS2345 reveal/parked phase union, `single-target-card-journey.tsx:592` | Same diagnostic | Retained unchanged; unrelated phase typing |
| 10 | TS2322 reveal/parked phase union, `single-target-card-journey.tsx:598` | Same diagnostic | Retained unchanged; unrelated phase typing |
| 11 | TS18047 nullable `inspector`, `single-target-card-journey.tsx:1380` | Same diagnostic | Retained unchanged; unrelated inspector narrowing |
| 12 | TS2339 missing `PublicNegationNarration.publicSequence`, `single-target-card-journey.tsx:1687` | Same diagnostic | Retained unchanged; unrelated narration contract |
| 13 | TS2339 missing `PublicNegationNarration.actorId`, `single-target-card-journey.tsx:1696` | Same diagnostic | Retained unchanged; unrelated narration contract |
| 14 | TS2322 `CardRect | null | undefined`, `single-target-card-journey.tsx:1718` | Same diagnostic | Retained unchanged; unrelated rectangle typing |
| 15 | TS7053 card-suit index, `public-card-display.tsx:150` | Same diagnostic | Retained unchanged; unrelated suit-map typing |
| 16 | TS18048 optional `requireVisibleH4`, `public-card-display.tsx:896` | Same diagnostic | Retained unchanged; current line `:897`, unrelated narrowing |
| 17 | TS2322 `resultReadRemainingMs` prop shape, `public-card-display.tsx:2137` | Same diagnostic | Retained unchanged; current line `:2138`, unrelated existing call |

- **Local validation:** `node --import tsx --test tests/ux3-public-journey-runtime.test.mjs tests/public-equipment-transition.test.mjs tests/public-card-announcement.test.mjs` passed **45/45**. Targeted ESLint passed with **0 errors / 6 existing hook-dependency warnings**. Browser spec `node --check` and `git diff --check` passed. The six-file TypeScript Compiler API baseline/current comparison remains baseline **70**, current **55**, **0 new**, 15 baseline diagnostics resolved; no unresolved runtime/name bindings in the three Journey modules, shared layout context and two direct callers, and the `zoneTransition` JSX prop shape is checked. This is scoped semantic evidence, not repository-wide clean TypeScript. No local browser/device run, full local suite, remote migration or manual Cloudflare action was run. Exact-SHA GitHub CI and D17 automatic deploy remain required.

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

## FE-18B1 moved-symbol manifest (pre-commit record)

| Previous owner | New owner | Symbols |
| --- | --- | --- |
| `app/page.tsx` | `app/presentation/proofs/hero-skill-proofs.ts` | `LustActivationNotice`, `VerifiedLustCostFrameProof`, `VerifiedProdigalHealerCostFrameProof`, `VerifiedDivineWisdomCostFrameProof`, `VerifiedDauntlessCostFrameProof`, `VerifiedDauntlessEquipmentEffectFrameProof`, `VerifiedBetrothmentCostFrameProof`, `VerifiedEquilibriumCostFrameProof`, `VerifiedFirstAidConversionFrameProof`, `AttackConversionFrameSpec`, `VerifiedAttackConversionFrameProof`, `VerifiedBraveheartDodgeResponseFrameProof`, `VerifiedEmpressDowagerDodgeResponseFrameProof`, `VerifiedAmbushmentConversionFrameProof`, `VerifiedCaptivatingConversionFrameProof`, `VerifiedNecromancyJudgementFrameProof`, `VerifiedStauchnessCostFrameProof` |
| `app/page.tsx` | `app/presentation/proofs/hero-skill-proofs.ts` | `diaoChanNoticeMatchesEvent`, `verifiedProdigalHealerCostFrameForEvent`, `verifiedDivineWisdomCostFrameForEvent`, `verifiedDauntlessCostFrameForEvent`, `verifiedDauntlessEquipmentEffectFrameForEvent`, `verifiedBetrothmentCostFrameForEvent`, `verifiedEquilibriumCostFrameForEvent`, `verifiedBraveheartDodgeResponseFrameForEvent`, `verifiedEmpressDowagerDodgeResponseFrameForEvent`, `verifiedAttackConversionFrameForEvent`, `verifiedAmbushmentConversionFrameForEvent`, `verifiedCaptivatingConversionFrameForEvent`, `verifiedFirstAidConversionFrameForEvent`, `verifiedNecromancyJudgementFrameForEvent`, `verifiedStauchnessCostFrameForEvent`, `verifiedLustCostFrameForEvent`, `lustPublicCardEffectFrame` |

The page imports the implementation and directly re-exports `verifiedStauchnessCostFrameForEvent` for existing callers. The new module has explicit game/projection/view imports and no page dependency. A TypeScript AST source comparison against FE-18A SHA `f4b1095c` found **34/34 moved declarations exactly equal** after normalizing only the added `export` modifier; all old page declarations are retired. The Serpent Spear proof/type/frame and `publicNecromancyJudgementFrameForRoom` candidate arbitration remain in the page as required for B2 and the existing runtime owner.

## FE-18B1 local validation (pre-commit)

- New module direct-import proofs, component-boundary checks and existing discard proof tests: **17/17 passed**.
- Full `npm run test:fast`: **736/736 passed** across 63 files.
- Focused ESLint for the new module, changed tests and runner: passed. Full page lint still overflows in the existing `react-hooks/rules-of-hooks` analysis at line 3125; diagnostic lint with only that rule disabled reports 0 errors and the same seven hook-dependency warnings. No lint rule was changed. `git diff --check`: passed.
- FE-18B1 source commit `a4eb0132de9172ccc45360a5488ce410bae5a54d` is the one complete initial commit; **0 CI repair commits** and 0 transient retries were used. Its exact-SHA CI and D17 deployment passed. The separate D22.14 P0 Journey correction remains outside this W1 unit.

## FE-18B1 exact-SHA CI and D17 deployment

All five required jobs passed on `a4eb0132de9172ccc45360a5488ce410bae5a54d` in [run 46284886840](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46284886840):

| Job | Job ID | Result / observed count |
| --- | --- | --- |
| UX3 staging config guard | `141415156332` | Passed; generated isolated config and unsafe-target guard passed |
| Lint and fast tests | `141415156291` | Passed; full lint 0 errors / 29 warnings, build and shared-target guard passed; fast tests 736/736 (63 files) |
| API tests | `141415155999` | Passed; shard 1 215/215 and shard 2 182/182 (397 total) |
| Browser smoke | `141415156329` | Passed; 4/4 |
| Deploy UX3 to shared Worker | `141416859991` | Passed; Worker/D1 target guard and root plus `/api/health` smoke passed |

Deployment observed Worker `three-kingdoms`, D1 binding `three-kingdoms-db`, Worker Version ID `ba4f75ec-06fc-40ed-a555-7480f194c534`. The landing page had no build marker, so live page source-SHA attribution is unverified. No remote D1 migration step ran. CI warnings included 29 ESLint warnings (0 errors), GitHub Actions' Node.js 20 deprecation notice, and existing Node/toolchain and `react-test-renderer` deprecation/build notices; none failed a gate or were suppressed.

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
| FE-18B1 | `a4eb0132de9172ccc45360a5488ce410bae5a54d` | [46284886840](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46284886840), 5/5 pass | `ba4f75ec-06fc-40ed-a555-7480f194c534` | 34 proof/helper declarations relocated with exact normalized source parity; old page definitions retired; no behavior changes |
| FE-18B2 | Not started | — | — | Paused W1 next unit; requires Manager resume clearance |
| FE-18C1 | Not started | — | — | Queued within released W1 |
| FE-18C2 | Not started | — | — | Queued within released W1 |
| FE-18C3 | Not started | — | — | Queued within released W1 |

The required code SHA gate is the active `ux3` workflow's five jobs: staging guard, lint/build/fast, API, browser smoke, and shared deploy with root plus `/api/health` smoke. D17 targets the existing Worker `three-kingdoms` and D1 binding `three-kingdoms-db`; no UX3 remote D1 migration, new resource, or workflow/config change is authorized. The deployment job's observed Worker version and marker status will be recorded per source SHA. The W1 CI/deploy gate is not Owner device acceptance; D22.14 UAT-01 remains blocked until this approved hotfix is independently reviewed and Owner-retested.

## Current stop / resume boundary

The initial source commit and two evidence-driven CI correction commits are pushed. Correction 3 is currently local and includes only browser test diagnostics plus the source-confirmed hidden-ancestor reason expectation; focused local non-browser gates pass. Before spending the final correction commit, capture the safe pageerror message and duplicate-case state from exact-SHA CI, then fix only an in-scope cause or stop/escalate if it reveals an out-of-scope runtime reference. Two of four CI repair commits remain. After the browser regression passes, verify all five exact-SHA jobs and D17 automatic shared deployment, record job IDs/counts/Worker version, then STOP for independent Manager review and Owner actual-device recheck. No manual deployment/migration. Do not resume FE-18B2 regardless of CI/deploy result; Manager must provide explicit resume clearance after both review gates. No technical/visual Owner acceptance is claimed.
