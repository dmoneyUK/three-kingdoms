# UX3 Coding Agent Handover

**Status: `UX3-DRAW-JOURNEY-01-R6` locally preserved; hosted validation gated.** Current binding authority is D22.50 / AUTO-06, which supersedes D22.49's UX3 D17 Production deployment rule. No material source commit/push, exact-SHA hosted CI, Production deployment, Shared Staging deployment, or D1 migration was started. Preserve the local R6 source changes below. Do not publish them until the INT-UX-STAGING-01 U1/U2 predecessor gates are met and the workflow is CI-only.

## Baseline and gate

- UX3 documentation/Handover tip: `fdb78d3186559d67db32b2bf4d46324dcd815629` (Handover-only; no workflow run); latest source ancestor remains the failed R5 source `0b32dfef74edf66ff9bb46e0ea117ce5181ff9a8`.
- R5 exact-SHA CI: [run 47452307971](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47452307971), Browser 16/17; deploy skipped. Its real DrawTwo failure was first rejected by the separate root-actor requirement.
- The live D22.50 gate is not satisfied: `origin/main` is `46a3f520d41305775d73f020b41b4bfd0429054e`, `INTEGRATION_PLAN.md` releases INT-MERGE-01, and no `INTEGRATION_HANDOVER.md` exists on main. No GPP-reviewed integrated main SHA, green main CI/migration/deploy/health, or drained old deployment evidence was present at inspection.
- The existing ux3 workflow still deploys to Production after CI. D22.50 forbids a material push under that workflow and retires D17 for UX3. No CI or deployment claim is made for these local, uncommitted changes.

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
- Targeted full-rule ESLint on changed TS/TSX and test files — **0 errors**, 7 existing unrelated GameRoom hook warnings.
- Browser spec `node --check` — passed.
- `git diff --check` — passed.
- No local Browser/device run, per standing restriction.
- Exact-SHA CI, deployment, root + `/api/health` smoke, and Owner iPhone verification — not run. D22.50 blocks the former Production-capable push; exact integrated CI belongs to INT-UX-STAGING-01 U2, with the remote mutation gate only in U3.

## Current stop / resume point

Preserve these local source edits without reset, discard, or source push. Wait for the GPP-owned INT-MERGE-01 main integration handover and exact gates recorded in D22.50. Then follow INT-UX-STAGING-01: U1 synchronized local checkpoint and CI-only fence; U2 combined first exact-SHA CI including R6; U3 Shared Staging only after actual AI lock, ledger/resource, and acceptance-window gates. No UX3 Production deploy, no W1/W5 work, no Owner device PASS claim. Manager independent review remains pending.
