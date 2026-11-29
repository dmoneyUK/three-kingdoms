# UX3 Handover

## W1 execution checkpoint

- **Authority:** UX3-D22.12 Owner release authorizes FE-18A → FE-18B1 → FE-18B2 → FE-18C1 → FE-18C2 → FE-18C3, sequentially, with one complete initial source commit and up to four evidence-driven CI repair commits per unit. Advance only after exact-SHA five-job CI, D17 shared deploy, and this Handover update. Stop after C3 for independent Manager review; W2 is not released.
- **Latest design update:** remote `ux3` advanced with docs-only D22.13 and D22.14 commits during FE-18A. They retain the released W1 sequence and D17 policy. D22.14 records an Owner-observed public Journey render crash on runtime `04556d24` and proposes a separate hotfix that is still a draft requiring release; this FE-18A unit does not include or claim that behavior fix. Preserve the W1 source and do not mix the draft hotfix or device acceptance into it.
- **Isolation/source:** branch `ux3`, worktree `/Users/jingedai/.codex/worktrees/ux3-env-01a`. Latest docs tip: `b13b963a4a5d488bf965017484ba463bbfd4f311`; pinned runtime start: `04556d24110af902c3663c308e88f04852d9eded`. The runtime page blob matches the pinned baseline (`bdf9cdc2412db063ee7b605bc3d5268ef39cc923`). Only UX3 files in this worktree are being changed. No UX2 or AI workspace, branch, or Handover has been modified.
- **Checkpoint:** FE-18A reached `TECHNICAL_CI_PASS` and `D17_DEPLOY_PASS` at source SHA `f4b1095c3fc54630a4a80e4d67bda7240607f0d4`. One initial source commit; zero CI repair commits and zero transient retries. The exact source SHA's Actions run is [46282747647](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46282747647). FE-18B1 implementation and local validation are prepared on top of this source; its required CI and deployment have not run. No Manager/Owner acceptance or iPhone acceptance is claimed.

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
| FE-18B2 | Not started | — | — | Queued within released W1 |
| FE-18C1 | Not started | — | — | Queued within released W1 |
| FE-18C2 | Not started | — | — | Queued within released W1 |
| FE-18C3 | Not started | — | — | Queued within released W1 |

The required code SHA gate is the active `ux3` workflow's five jobs: staging guard, lint/build/fast, API, browser smoke, and shared deploy with root plus `/api/health` smoke. D17 targets the existing Worker `three-kingdoms` and D1 binding `three-kingdoms-db`; no UX3 remote D1 migration, new resource, or workflow/config change is authorized. The deployment job's observed Worker version and marker status will be recorded per source SHA. The W1 CI/deploy gate is not Owner device acceptance; D22.14's UAT-01 remains blocked pending its separate authorized correction and retest.

## Current resume point

Push this FE-18B1 CI/deployment Handover checkpoint, then re-read the latest D22.12 W1 contract together with any newer design addenda and start FE-18B2 on top of exact green SHA `a4eb0132de9172ccc45360a5488ce410bae5a54d`. For each later unit, record exact-SHA CI, deployment, and symbol-retirement evidence before advancing. Stop for an evidenced blocker or exhausted repair budget; otherwise stop only after FE-18C3 for independent Manager review.
