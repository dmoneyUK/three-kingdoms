# UX3 Handover

## Authority and pinned source

Reviewed the complete current `docs/UX3_DESIGN.md` (D22.22), `docs/UX3_AGENT_WORKFLOW.md` (AUTO-05), and `docs/UX3_DEBUGGING_SKILL.md` (UX3-DEBUG-02). Owner released the finite W2 batch FE-18D1 → FE-18D2 → FE-18D3 → FE-18D4 → FE-18D5 → FE-18D6. Continue in order only after exact-SHA CI, D17 deployment, and this handoff checkpoint. Stop after D6 for Manager review. Worktree: `/Users/jingedai/.codex/worktrees/ux3-pace-01r-20261202`; local branch `codex/ux3-pace-01r-20261202`, push target `origin/ux3`.

UX2 contract anchor at fork: `136c2788a2589b536d7a8883c7bad8d961690fca` (`docs/UX2-refine.md`); D22.22's post-fork accepted W1 runtime pin: `38a426d814f01759e80943793ff167ead2513f0b`. D1 source is green at `b24ee108b9cadf784b0da5ab12662164d786cbea` plus this documentation checkpoint. Owner iPhone acceptance for W1 remains a separate pending human gate.

## W2 delivery checkpoints

| Unit | Source SHA | Exact CI / deployment |
| --- | --- | --- |
| FE-18D1 | `b24ee108b9cadf784b0da5ab12662164d786cbea` | Run `46935251054`, attempt 2: all five jobs pass; D17 Worker version `57d60f4a-aea8-4563-89ab-4b12dd621d2e` |
| FE-18D2 | `4f721aa93d9a185170bd3de7d134cf9c27eff3eb` | Run `46951610808`: all five jobs pass; D17 Worker version `fcf2280d-7af7-428e-99bf-a3ca7c6bf0cd` |
| FE-18D3 | `746eff2cc892af868a310f7c9f30b31abc44bb09` | Run `46958705603`: all five jobs pass; D17 Worker version `63284c41-ebe6-416c-83cd-771875251746` |

## FE-18D1 — Attack/Dodge and Duel projections

**Result:** complete. One functional commit plus two CI repair commits used (2/4 repair allowance). Commits: `849977e6` feature, `5981a13d` repair 1, `b24ee108` repair 2. The changed production files are `app/page.tsx`, `app/presentation/projection/attack-dodge.ts`, and `app/presentation/projection/duel.ts`; directly affected projection/boundary tests and Fast registration were updated. Existing W1 proof, lifecycle, view, and action-selector owners remain in place. No game rules, server/API, protocol, public renderer, CSS/layout, workflow, or dependency changed.

**Focused checks:** projection, component-boundary, and journey tests 28/28; `npm run build`; targeted ESLint for changed modules/tests; `git diff --check` all passed. No local Browser/UI/device run.

**Exact-SHA CI:** [run 46935251054](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46935251054), attempt 2, source `b24ee108b9cadf784b0da5ab12662164d786cbea`:

- Staging config guard — PASS, job `143663300398`.
- Lint/Build/shared-deploy guards/Fast — PASS, job `143663300874`, Fast 818/818.
- API — PASS, job `143663299493`, 397/397 across two shards.
- Browser Smoke — PASS, job `143663300078`, 17/17.
- D17 shared Worker deployment — PASS, job `143668702049`; checkout and generated-target guard used the exact source SHA. Deployed `https://three-kingdoms.dai-jinge.workers.dev`, Worker Version ID `57d60f4a-aea8-4563-89ab-4b12dd621d2e`. Root and `/api/health` smoke requests passed. The landing page had no `data-build-sha` marker, so live-page source attribution was not independently observed.

**Diagnosis ledger:**

| Failure | First divergence and source evidence | Classification and resolution |
| --- | --- | --- |
| Run `46933222460`: ESLint `react-hooks/rules-of-hooks` overflow at `app/page.tsx:2771` (`countPathsToEnd`) | No Hook rule diagnostic; D1's added GameRoom control-flow composition expanded the analysis graph. The first repair moved the pure projection API together and grouped composition without changing evaluation order; measured GameRoom top-level AST statements fell from 919 to 890. | Bounded lint-analysis/control-flow issue; repair 1. Full CI lint subsequently completed. |
| Run `46935011525`: four unused aliases in GameRoom destructuring | ESLint reported only `attackDodgeResponseSelection`, `activeAttackDodgeSettlementProofKey`, `attackDodgeCandidateWasRetired`, and `attackDodgeCandidateIsSupersededHold` as unused. | Confirmed lint/source defect; repair 2 removed only those unused bindings. |
| Run `46935251054`, attempt 1: API shard 1 `fetch failed` | First failing test was `equipment.test.mjs:608` (failure at line 710), through `harness.mjs:175` `state()` called by `drainEmptyPrivateDecisions`; earlier tests 1–58 had passed, shard 2 passed 182/182, and Wrangler printed an empty `ERROR` marker without its underlying process cause. No game-rule assertion established a product failure. | CI-local Worker transport/process interruption; exact internal cause remains unknown. One justified same-SHA retry (attempt 2) passed all API tests 397/397 with no source change. D17 was skipped on attempt 1 and passed on attempt 2. |

## FE-18D2 — Negation/group/Harvest projections

**Result:** complete. Functional commit `ab86ae2e` and one evidence-driven repair commit `4f721aa9` used (1/4 repair allowance). The feature commit moved the D2 candidate/settlement derivations and action builders into `app/presentation/projection/negation.ts` and `app/presentation/projection/group-harvest.ts`; GameRoom remains the composition root. Existing W1 proof, lifecycle, public view, and action-selector owners remain in place. The repair guards Duel Negation's exit-state input when either the active read or validated candidate is absent. The structural Negation regression now inspects the production projection module after this extraction. No server/API, game rules, protocol, public renderer, CSS/layout, workflow, or dependency changed.

**Focused checks:** Negation/group/Harvest projection, mounted GameRoom, and public card-reference tests 71/71; targeted ESLint 0 errors (8 existing `react-hooks/exhaustive-deps` warnings; the local `react-hooks/rules-of-hooks` analyzer overflow is present on the D1 baseline); `git diff --check` passed. A full local `tsc --noEmit` run still reports broad existing page/type errors outside the new projection modules; D17 CI Build passed. No local Browser/UI/device run.

**Exact-SHA CI:** [run 46951610808](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46951610808), source `4f721aa93d9a185170bd3de7d134cf9c27eff3eb`:

- Staging config guard — PASS, job `143714179595`.
- Lint/Build/shared-deploy guards/Fast — PASS, job `143714179056`.
- API — PASS, job `143714179816`.
- Browser Smoke — PASS, job `143714179649`.
- D17 shared Worker deployment — PASS, job `143717511066`; generated shared target verified offline, deployed `https://three-kingdoms.dai-jinge.workers.dev`, Worker Version ID `fcf2280d-7af7-428e-99bf-a3ca7c6bf0cd`. Root and `/api/health` smoke requests returned successfully. The landing page had no `data-build-sha` marker, so live-page source attribution was not independently observed.

**Diagnosis ledger:**

| Failure | First divergence and source evidence | Classification and resolution |
| --- | --- | --- |
| Run `46949547075`: Fast 58/827 failures and Browser Smoke 17/17 failures | Mounted GameRoom threw `TypeError: Cannot read properties of null (reading 'phase')` at the Duel Negation `counterReadExiting` expression in `app/page.tsx`. The refactor now called the pure action builder when no candidate existed, while the old inline branch had only evaluated this expression after candidate/stage guards. A separate structural test still searched the old inline implementation in `app/page.tsx` after its logic moved to the D2 module. | Confirmed D2 composition regression plus stale test ownership. Guarded the input on both the active read and candidate; retargeted the structural regression to `projection/negation.ts`. The existing mounted test and all 71 focused regressions pass; exact-SHA Fast and Browser Smoke pass. |
| Run `46949547075`: API shard 1 reported 77 `fetch failed` errors | First failure was `tests/api/judgement.test.mjs:261`, where two stale/concurrent submissions call `tests/api/harness.mjs:67` against the local Worker. The earlier shard tests passed; Wrangler emitted a generic empty `ERROR` marker, and its underlying process diagnostic was not included in the job log. | CI-local Worker transport/process interruption; exact internal cause remains unconfirmed and no API/game failure was demonstrated. No API/server/test harness change was made. API passed on repair SHA `4f721aa9` (run `46951610808`), so the symptom did not reproduce. |

## FE-18D3 — settlement and acquisition projections

**Result:** complete. One functional commit `746eff2c` used (0/4 repair commits). It extracts the D3 settlement/action candidates to `app/presentation/projection/settlement-candidates.ts`, public acquisition derivation to `app/presentation/projection/acquisition.ts`, and viewer-scoped participant selection/narration to `app/presentation/projection/private-acquisition.ts`; shared acquisition types have one owner in `acquisition-types.ts`. GameRoom retains state, lifecycle, storage, reveal, retirement and composition. Public acquisition candidates contain public player fields only; participant card faces remain in a scoped private overlay. No rules, server/API, protocol, renderer, CSS/layout, workflow or dependency changed.

**Focused checks:** D3 projection and boundary tests 16/16; `git diff --check` and local build passed. Targeted local ESLint reported 0 errors and 8 existing hook warnings with the large-page Hook analyzer rule disabled; the normal local analyzer still overflows on the large GameRoom. Full remote ESLint passed. No local Browser/UI/device run.

**Diagnosis ledger:** focused test iteration exposed fixture defects, not a demonstrated product defect: the synthetic CardFace lacked canonical suit/rank types; announcement selection requires the selected event in the public timeline; and the Steal fixture passed a stale live root. The fresh-settlement helper also intentionally preserves repeated fresh timeline entries, while duplicate candidate timeline IDs are rejected. The fixtures/assertion were aligned with those existing contracts; production behavior and existing assertions were preserved. Final focused suite passed 16/16.

**Exact-SHA CI:** [run 46958705603](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46958705603), source `746eff2cc892af868a310f7c9f30b31abc44bb09`:

- UX3 staging config guard — PASS, job `143740254421`; generated isolated target and unsafe-target checks passed.
- Lint/Build/shared-deploy guards/Fast — PASS, job `143740253624`, Fast 835/835.
- API — PASS, job `143740254047`, 397/397 across two shards.
- Browser Smoke — PASS, job `143740254559`, 17/17.
- D17 shared Worker deployment — PASS, job `143744138182`; deployment checkout and generated-target guard used the exact source SHA. Deployed `https://three-kingdoms.dai-jinge.workers.dev`, Worker Version ID `63284c41-ebe6-416c-83cd-771875251746`. Root and `/api/health` smoke requests returned successfully. The landing page had no `data-build-sha` marker, so live-page source attribution was not independently observed.

**Next authorized unit:** FE-18D4, effect-frame projections. Start from D3's green source plus this verified documentation-only checkpoint. Re-pin the D4 named symbols and canonical W1 proof/candidate dependencies against the immediate predecessor; keep GameRoom as the only composition root and preserve exact frame identity, canonical discard routing, same-event rejection and announcement overrides. Run D4-focused regressions, then the exact-SHA five-job CI and D17 gate before advancing to D5.

## W1 status

W1 is technically accepted at runtime `38a426d814f01759e80943793ff167ead2513f0b`. HAND-01, H4-01R, and PACE-01R Owner iPhone acceptance remains pending and is not inferred from W2 CI or deployment.
