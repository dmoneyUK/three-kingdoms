# UX3 Handover

## Current priority task: UX3-HOTFIX-01 — D22.14-R3 / combined R2 + R2A

- **Authority/status:** Owner released continuous same-task correction in D22.14-R3 at `a958f7e7f0cca9506adccdd1c72087dea56fb124`. W1 remains paused at FE-18B2. The first combined R2/R2A source correction is pushed as `1eed9e111506f65ae68335a5974f67261b21e1cb` (`[UX3-HOTFIX-01]`); no follow-up repair commit has been made. Functional acceptance is **BLOCKED** on Browser smoke and a Manager technical checkpoint; do not resume W1.
- **Production correction:** restored the existing `fixedPublicH4Band` import, bound both retained PAC geometry reads to `activityClient`, and removed the provably dead `previousFrameAt` write while preserving the first-visible private-result guard. No layout/provider, server, game-rule, CI, deployment configuration or other branch was changed.
- **Static/local validation:** the permanent semantic regression passes 6/6; focused announcement/runtime tests pass 44/44; both changed test modules pass `node --check`; focused ESLint reports 0 errors and 8 existing hook-dependency warnings; `git diff --check` passes. TS 5.9.3 reachable-app inventory decreased from 48 to 44 comparable name/module diagnostics (four corrected runtime references, zero new diagnostics, zero unresolved first-party runtime value bindings). No local browser/device test was run.
- **Exact-SHA CI:** [run 46307997438](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46307997438), `headSha=1eed9e111506f65ae68335a5974f67261b21e1cb`: staging guard PASS; Lint/Build/Fast PASS; API PASS; Browser smoke FAIL (6 passed, 4 failed); D17 shared deploy SKIPPED by its existing dependency gate. No Cloudflare deployment or remote migration occurred.
- **Manager checkpoint — Attack/H4 placement:** the accepted real `play_card` POST reached the actor assertion at `tests/browser/public-outcome-h4-render-real-gameplay.spec.mjs:452`. On both Playwright attempts, the physical journey was `phase=parked`, `layoutPending=false`, with no reveal-start timestamp. Its one H4 had `owner=PublicCardDisplay`, `delivery=PENDING_PLACEMENT`, no positioned/placement value, `stability=awaiting-current-shared-stage-layout`, and `visible=false`; the trace summary had no reveal-failure entry and the page-error list was empty. The same first predicate failed twice, before PAC reflow assertions. The run has no uploaded Playwright artifact (`artifacts.total_count=0`), so provider scope/status/generation and full H4/PAC client rectangles were not captured. This requires Manager to diagnose the placement/shared-generation contract and publish the exact permitted correction before any layout/geometry source change; do not retry unchanged CI or guess a layout fix.
- **Other Browser failures requiring evidence-led test corrections:** Retaliation coverage assumes a `test-view-switch` control absent from the target page (no gameplay assertion reached); the duplicate-H4 fixture expected a DOM clone to persist, but React reconciliation left one copy during the hold; Green Dragon coverage required a specific internal trace reason that was not emitted. Their external privacy/duplicate rejection/frame-hold-and-recovery invariants remain required; no production defect is established by these assertion failures. DrawTwo/Negation and Equipment cases passed in this run. PAC scaled/nonzero geometry checks were not reached after the Attack/H4 failure.
- **Next:** preserve source `1eed9e1` and the failed-run evidence. Await Manager's exact Attack/H4 geometry decision, then continue the same authorized hotfix with evidence-based test corrections, full exact-SHA five-job CI and the unchanged D17 deploy gate. No same-SHA retry, manual deploy, remote migration, self-acceptance, Owner device acceptance, or W1 resume is claimed.

## Preserved prior R2 blocker record (superseded by R3)

- **Authority/status:** D22.14-R2 was released by Owner at `910aba741b0e2072d9e11df70a6ed872339cc21d` (docs-only design authorization, fast-forwarded safely from the prior Agent Handover). Execution is **BLOCKED before R2 source edits** by the required expanded semantic scan: it surfaced two additional unresolved runtime values in production files outside the R2 allowlist. Source remains `368dc8edbd363fa14453f60eb811aad19ed53876`; no R2 material/source correction commit was created, so the final one-of-four CI correction commit remains unused. Prior exact-SHA CI [46301261539](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46301261539) remains the latest source validation: staging guard and lint/build/fast passed (740/740 fast), API failed (325/397; shard 2 had 72 `fetch failed` results and a Wrangler error), Browser Smoke failed (5/9), and D17 deploy was skipped. No Cloudflare deployment or remote migration occurred. The one justified transient same-SHA retry remains unused; no retry was run because Browser Smoke had deterministic failures. W1 remains paused at FE-18B2 (not started); no automatic resume.
- **Safe W1 pause and baseline:** isolated `ux3` worktree `/Users/jingedai/.codex/worktrees/ux3-env-01a`, runtime pinned at FE-18B1 `a4eb0132de9172ccc45360a5488ce410bae5a54d`. Comparison with latest remote confirms only docs changed after that runtime. The worktree was clean before the hotfix; no W1 unit was in flight and no uncommitted W1 work needed saving. FE-18A/FE-18B1 source, tests, exact-SHA CI and D17 evidence remain preserved below. The saved next W1 unit remains FE-18B2 and requires Manager clearance after hotfix review and Owner device recheck.
- **Hotfix implementation scope:** all committed D22.14/R1 source and tests remain preserved at `368dc8ed`; no R2 source file has been edited. The R2-authorized `fixedPublicH4Band` missing import remains confirmed at `app/presentation/announcement/public-card-announcement.tsx:1207`. The expanded read-only scan additionally found unresolved runtime value `activity` at `app/public-activity-chip.tsx:716,725` and `previousFrameAt` at `app/page.tsx:12081`. Both files are outside R2 source scope. For `activity`, the local retained reflow branch has `activityLocal` and `activityClient`, but the correct coordinate-space owner for the missing `activity.top` / trace rectangle cannot be established without a separate Manager decision. `previousFrameAt` occurs in `PublicSettlementCardResult`'s visibility-tracking effect; its intended local state or removal also requires Manager decision. These names are unchanged from the pinned baseline. Per R2, stop before any source edit/commit and refer these precise findings to Manager; no broad repair was attempted. No local browser/device run occurred.
- **D22.14-R2 expanded semantic scan (read-only, pre-fix):** TypeScript **5.9.3**, actual project `tsconfig.json` options, baseline detached worktree `368dc8ed` versus current docs-only tip `910aba74`. The compiler project has 191 root files, 70 `app/**` roots and 178 reachable first-party TS/TSX files from the app roots. Across those reachable files the scan found **48** unresolved name/module diagnostics (42 TS2304, 5 TS2552, 1 TS2307): `D1Database` — `app/api/private-response-window-store.ts:5,10,15`, `app/api/shared-response-commit.ts:14` (two occurrences); `cloudflare:workers` — `app/api/rooms/route.ts:8`; `D1PreparedStatement` — `app/api/rooms/route.ts:706,2418,2478,2537,2597,2895,3204,4868,5101,6187,6218,6463,6802,6943,7130,7208,7939,10293` and `app/api/shared-response-commit.ts:25,46,59`; `RecordLike` — `app/api/rooms/route.ts:1959,1963,1964,1974,1975,1976,1980,2072`; `PresentationBumperHarvestSettlementParticipant` — `app/api/rooms/route.ts:7188`; `PresentationCardAcquisitionSettlement` — `app/page.tsx:1388,1398,1420,1429`; `AttackConversionFrameSpec` — `app/page.tsx:8806`; `previousFrameAt` — `app/page.tsx:12081`; `fixedPublicH4Band` — `app/presentation/announcement/public-card-announcement.tsx:1207`; `activity` — `app/public-activity-chip.tsx:716,725`; `PublicPresentationEventFactProjection` — `app/public-discard-settlement.ts:203,261,279`. Baseline and current inventories are identical: **0 added / 0 removed** before an R2 code edit. All type/module diagnostics are recorded as baseline and left untouched; the `activity` and `previousFrameAt` value references are two additional out-of-scope runtime binding classes surfaced by the broader scan. The R2-authorized H4 import is one of the listed baseline diagnostics. No diagnostic allowlist or suppression was used.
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

D22.14-R2 STOP condition reached before any source edit: the required expanded TypeScript scan surfaced `activity` (`app/public-activity-chip.tsx:716,725`) and `previousFrameAt` (`app/page.tsx:12081`) as additional unresolved runtime values outside the approved R2 file list. Preserve all committed R1 source/tests at `368dc8ed`; do not edit layout/provider/solver/page or public activity chip and do not spend the final CI correction commit. R2 source changes and exact-SHA CI were therefore not attempted; last source run `46301261539` is failed and D17 deploy skipped. Handover-only updates are path-ignored by the workflow. STOP for Manager to review these exact symbols/owners and decide whether a new bounded authorization is needed, plus Owner actual-device recheck. W1 remains paused at FE-18B2 with no automatic resume. No acceptance, deployment or migration is claimed.
