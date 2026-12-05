# UX3 Coding Agent Handover

**Status:** `UX3-DRAW-JOURNEY-01-R5` implemented locally; targeted checks pass. Exact-SHA GitHub CI and D17 are pending. Owner authorized starting R5 and up to three evidence-driven correction commits with CI/D17. Do not start another task. After R5 delivery, STOP for Manager review; Owner iPhone acceptance remains separate.

**Authority/baseline:** Latest reviewed design `docs/UX3_DESIGN.md` D22.46, R5 contract; workflow `docs/UX3_AGENT_WORKFLOW.md` AUTO-05; debugging process `docs/UX3_DEBUGGING_SKILL.md` UX3-DEBUG-01. Clean starting SHA `dbc62b49a16fc89260a6aca429b14c5343405492` (design-only advance from material source `8aec10611de039829227dc6d4bc4ba1f239b7ff6`). Isolated worktree `/Users/jingedai/.codex/worktrees/ux3-w4-20261203`, branch `codex/ux3-w4-20261203`, authorized push target `origin/ux3`.

## R5 changes

Only these released paths changed: `app/presentation/journeys/public-draw-journey-view.tsx`, `app/presentation/projection/public-draw-journey.ts`, the draw-admission gate in `app/components/game/game-room.tsx`, `tests/ux3-public-draw-journey.test.mjs`, and existing draw scenarios/helpers in `tests/browser/public-outcome-h4-render-real-gameplay.spec.mjs`.

- The draw adapter now passes client-pixel dimensions to the existing stationary-lane helper, then uses its paired table-local/client rectangles. Tests mount the real helper path with H4, PAC/Console, dock, table, seat, and portrait geometry at 1×, 0.5×, 2×, and nonuniform scales; assertions cover amounts 1–3 and the portrait endpoint. Shared layout/provider code is untouched.
- The view consumes a candidate on any interrupted mount, including before its first paint. It verifies live H4, portrait, foreground, Details and geometry through the 800 ms reveal plus 380 ms move with one bounded pending animation frame; cleanup removes timers, frames and listeners. Equivalent coordinate values do not restart the attempt. GameRoom's existing admission gate now includes locally opened card/Hero Details.
- DrawTwo now requires root actor proof from the public root actor or an exact validated root fact. Raw event/outcome bindings are compared to the canonical fact when supplied. No private-card identity or server/game behavior was added.

## UX3-DEBUG-01 root-cause ledger

| Finding | First divergence / evidence | Classification and correction | Verification |
| --- | --- | --- | --- |
| Scaled stationary geometry | `publicStationaryCardPlacement` divides client-pixel sizes by `scaleX/scaleY`; the caller passed CSS-local dimensions, then rejected the resulting smaller local rectangle. At 2×, a 56×39 local group was placed using 56×39 client pixels, yielding 28×19.5 local. | Product defect. Pass `width * scaleX` and `height * scaleY`, and preserve the helper's paired local/client placement. | Real helper mounted matrix covers four scale pairs × amounts 1–3, client/local size, placement and movement center. |
| Pre-paint replay and mid-flight interruption | Cleanup only consumed after `startedRef` was set at the first-paint callback; a mounted attempt removed earlier could be admitted again. There were no geometry checks during the 380 ms move, and the GameRoom gate omitted external Details surfaces. | Lifecycle defect. Consume on mounted-node detach; recheck during reveal/move; cancel for removed H4/portrait, foreground or Details; include local Details in the existing gate. | Mounted regressions exercise pre-paint unmount, same-scope next candidate, equivalent coordinate update and each DOM interruption in both phases; timer/frame/listener cleanup asserted. |
| DrawTwo actor proof fail-open | `samePublicRootFact` returned true when neither a raw actor nor a projected root fact existed; `root.actorId` was optional. Optional raw outcome bindings were not all compared with the canonical committed outcome. | Projection defect. Require public root actor or exact validated root event; reject contradictions for optional raw identity, order, resolution, frame, actor, affected set, source and change fields. | Positive legacy path with validated root fact plus negative missing/wrong actor and raw mismatch matrix. |
| Raw fixture alias | Initial targeted run showed a “raw outcome change” mutation also changed the canonical fact because both test fixtures shared one object. This made that negative test ineffective. | Test defect. Clone the raw outcome change so the two evidence inputs are independent. | The corrected contradictory-binding test now fails closed; targeted suite passes. |

## Local validation

- `node --import tsx --test tests/ux3-public-draw-journey.test.mjs`: **23/23 pass**.
- Targeted ESLint on all five changed code/test paths: **0 errors**; seven existing exhaustive-deps warnings in GameRoom's unrelated hooks. No rules were disabled.
- Browser spec `node --check` and `git diff --check`: **pass**.
- No local Browser, device or screenshot test was run. Browser Smoke remains a hosted gate.

## Exact-SHA CI and D17

**Pending source commit and hosted run.** Required exact source-SHA checks remain staging Guard 52, full-rule lint + Build + Fast (floor 1012 plus R5 regressions), API 397, Browser Smoke 17 including the scaled real observer draw, then the existing D17 shared Worker deployment. No manual deployment, remote D1 migration, production/AI database, resource creation or workflow change.

**Budget:** One complete R5 material commit is prepared; up to three additional evidence-driven correction commits remain available under the current Owner authorization. No correction has been committed yet.

**Review gate:** Once exact-SHA CI and D17 finish, record their actual run/job IDs, counts, Worker Version ID and smoke evidence here, then STOP. Manager independent review and Owner iPhone acceptance are both pending; neither is inferred from CI or deployment. W1 remains paused.
