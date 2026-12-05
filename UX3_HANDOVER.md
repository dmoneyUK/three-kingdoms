# UX3 Coding Agent Handover

**Status: `UX3-DRAW-JOURNEY-01-R6` and existing-Shared-Staging workflow prepared locally; exact CI/deploy pending.** Owner's latest direction is to sync current Main only; do not integrate or modify the AI Bot branch. Main deploys directly to Production. UX3 Staging uses the existing `three-kingdoms-ai-staging` Worker and D1, with no new resource and no remote migration. The staging job waits for all four validation jobs and checks that the current Main tip is an ancestor of the pushed source. Main-sync merge `0befb9ffe29da21f7cc61921405866be9531f651` is local and unpushed. No exact-SHA hosted CI, Production deployment, Shared Staging deployment, or remote D1 migration has run.

## Baseline and gate

- Current remote tips checked 2026-12-05: `origin/ux3` `f7d34e1ce0b2d15d8a5da88d3b6ccc47e08f2370`; `origin/main` `46a3f520d41305775d73f020b41b4bfd0429054e`. Local merge commit `0befb9ffe29da21f7cc61921405866be9531f651` has parents UX3 `f7d34e1c` and Main `46a3f520`. Since their common base `93f51e60`, Main contributes five integration/planning docs and no game-source changes. No AI branch content was merged or edited. The R6 source ancestor remains failed R5 source `0b32dfef74edf66ff9bb46e0ea117ce5181ff9a8`.
- R5 exact-SHA CI: [run 47452307971](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47452307971), Browser 16/17; deploy skipped. Its real DrawTwo failure was first rejected by the separate root-actor requirement.
- Before the new push, stale queued run [46885083081](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46885083081), source `38a426d814f01759e80943793ff167ead2513f0b`, was confirmed to contain the old Production deploy job and no started jobs; it was cancelled. No Cloudflare write occurred in that run.
- Local `.github/workflows/ux3-ci.yml` removes UX3's former Production job and has an enabled `deploy-staging` job requiring staging-config, full-rule lint/Fast, API, and Browser Smoke. It targets only the generated `ai-staging` config, fixed Worker URL/name and D1 UUID; it runs a read-only remote migration listing and contains no remote `migrations apply` command.
- The UX3 deploy job uses `wtk-shared-staging-deploy`. The Owner instructed that the AI Bot branch is not a prerequisite; its workflow was not changed. Therefore this lock only serializes UX3 jobs and does not serialize an AI job against this deployment.

## R6 local changes preserved

Only the four R6 draw paths plus the Owner-approved narrow GameRoom metadata pass-through were edited:

- `app/presentation/projection/public-draw-journey.ts`: attribute a real DrawTwo from its exact validated committed result bound to a unique preceding public DrawTwo root, order, and resolution; retain rejection of any present conflicting root evidence. Removed `validatedRootProvesActor` / `projectedRootProvesActor` and the duplicate symmetric identity equality.
- `app/components/game/game-room.tsx`: preserve a present raw `actorId` value in the narrow Draw metadata, including malformed values, so the projection can fail closed. This one-path addition was explicitly approved by Owner after D22.49's required scope-correction request.
- `app/presentation/journeys/public-draw-journey-view.tsx`: check the painted root rectangle on existing animation RAFs; keep the full recipient seat protected while stationary; during movement allow recipient-seat intersection only within its portrait. H4/PAC remain their existing foreground owners; 800/380ms timing and geometry lifetime are unchanged.
- `tests/ux3-public-draw-journey.test.mjs`: production-shaped no-root-actor positive, missing-linked-proof and conflicting/malformed actor negatives, replaced-logic retirement assertion, moving blocker/portrait arrival/H4-PAC foreground cases, and stationary recipient-seat overlap negative.
- `tests/browser/public-outcome-h4-render-real-gameplay.spec.mjs`: assert the real successful DrawTwo root is unique and precedes the result, and that the committed result carries the exact root, actor, resolution, order, and count. No mocked root actor.

## UX3-DEBUG-02 diagnosis ledger

| Case | First divergence and classification | Correction | Evidence / remaining |
| --- | --- | --- | --- |
| R5 real DrawTwo | `public-draw-journey.ts` required separate root actor proof. The actual route writes the DrawTwo root without `actorId` (`app/api/rooms/route.ts:11612`); its committed result binds authenticated actor and exact root (`:5155–5229`). Product/proof-contract mismatch. | Use the canonical linked committed outcome; no name or resolution-only inference. Preserve any present root actor/fact consistency. | Focused projection regression passes. Browser assertions are updated but have not run in hosted CI. |
| Malformed present root actor | GameRoom previously discarded non-string `event.actorId` at the draw metadata ingress (`game-room.tsx:2466`) before projector validation. The unit projector already rejected `42`; ingress was the first divergence. | Owner-approved pass-through of any non-`undefined` value; projector fails closed against the linked actor. | Unit malformed-actor regression passes. No gameplay or API/server behavior changed. |
| Move collision | `checkDuringJourney` rechecked stationary geometry instead of the actual painted moving root; recipient anchor was excluded in both phases. Product defect. | Test actual root rect each existing RAF; protect other controls/seats and full recipient seat, with portrait-only arrival exception. | Mounted collision, safe-arrival, stationary-seat, and H4/PAC foreground cases pass. Actual Browser capture remains NOT_REACHED. |

## Local validation

- Focused Fast file: `node --import tsx --test tests/ux3-public-draw-journey.test.mjs` — **25/25 passed**.
- Focused Staging-config file: `node --test tests/ux3-staging-config.test.mjs` — **53/53 passed**, including exact-target, all-CI dependency, Main-ancestry, Staging-only URL/name, and no remote migration-apply assertions.
- `CLOUDFLARE_ENV=ai-staging npm run build` — passed; generated config verified offline as Worker `three-kingdoms-ai-staging`, D1 `three-kingdoms-ai-staging-db` / `62616495-59ea-4a9c-b669-2d3267a83cab`, `workers_dev:true`, `preview_urls:false`, with only `ai-staging` defined.
- Targeted full-rule ESLint on changed TS/TSX and test files — **0 errors**, 7 existing unrelated GameRoom hook warnings.
- Browser spec `node --check` and `git diff --check` — passed.
- No local Browser/device run, per standing restriction.
- Exact-SHA CI, deployment, root + `/api/health` smoke, remote D1 history listing, and Owner iPhone verification — not run. No Cloudflare write or remote migration was attempted.

## Current stop / resume point

Preserve all source, Main-sync, workflow, guard, and test changes. Next: commit the complete R6 + Shared-Staging delivery under the task ID, push to `origin/ux3`, verify exact-SHA CI and its Staging job, then record the actual Worker version and smoke result here. Never deploy UX3 to Production or apply a remote D1 migration. No local Browser/device run or Owner iPhone PASS claim. After successful deployment, stop for Manager review.
