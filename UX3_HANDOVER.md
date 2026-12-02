# UX3 Handover

## Authority and pinned source

Reviewed the complete current `docs/UX3_DESIGN.md` (D22.22), `docs/UX3_AGENT_WORKFLOW.md` (AUTO-05), and `docs/UX3_DEBUGGING_SKILL.md` (UX3-DEBUG-02). Owner released the finite W2 batch FE-18D1 → FE-18D2 → FE-18D3 → FE-18D4 → FE-18D5 → FE-18D6. Continue in order only after exact-SHA CI, D17 deployment, and this handoff checkpoint. Stop after D6 for Manager review. Worktree: `/Users/jingedai/.codex/worktrees/ux3-pace-01r-20261202`; local branch `codex/ux3-pace-01r-20261202`, push target `origin/ux3`.

UX2 contract anchor at fork: `136c2788a2589b536d7a8883c7bad8d961690fca` (`docs/UX2-refine.md`); D22.22's post-fork accepted W1 runtime pin: `38a426d814f01759e80943793ff167ead2513f0b`. D1 source is green at `b24ee108b9cadf784b0da5ab12662164d786cbea` plus this documentation checkpoint. Owner iPhone acceptance for W1 remains a separate pending human gate.

## W2 delivery checkpoints

| Unit | Source SHA | Exact CI / deployment |
| --- | --- | --- |
| FE-18D1 | `b24ee108b9cadf784b0da5ab12662164d786cbea` | Run `46935251054`, attempt 2: all five jobs pass; D17 Worker version `57d60f4a-aea8-4563-89ab-4b12dd621d2e` |
| FE-18D2 | Current next unit | Start from D1's green source plus verified documentation-only commits; follow D22.22/D22.21 scope |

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

**Next authorized unit:** FE-18D2, Negation/group/Harvest projections only. Re-pin the named symbols/dependencies against the immediate D1 predecessor before editing. Keep GameRoom as composition root, preserve lazy selection/proof/privacy semantics, run D2 focused regressions, then exact-SHA five-job CI and D17. No D3 work has started.

## W1 status

W1 is technically accepted at runtime `38a426d814f01759e80943793ff167ead2513f0b`. HAND-01, H4-01R, and PACE-01R Owner iPhone acceptance remains pending and is not inferred from W2 CI or deployment.
