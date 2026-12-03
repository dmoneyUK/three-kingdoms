# UX3 Handover

## Authority and worktree

Reviewed D22.26 and the complete UX3 Agent Workflow and Debugging Skill. The released finite batch is FE-18E1 → FE-18E2 → FE-18F1 → FE-18F2 → FE-18F3 → FE-18F4. After each exact-SHA five-job CI, D17 shared Worker deployment, and this handover checkpoint, continue to the next listed unit. Stop after F4 for Manager review; do not start W4. Owner iPhone acceptance may run in parallel and remains a separate human verdict.

Independent worktree `/Users/jingedai/.codex/worktrees/ux3-w3-20261202`, branch `codex/ux3-w3-20261202`, push ref `origin/ux3`. D22.26 release SHA `ea0e1b62838835093188d708b825524b5488882a`; W2 source pin `4346a6987279ebe57d7b283e32420445d3ba0286`. No UX2, AI, or main files or handovers were changed.

## W3 checkpoints

| Unit | Source SHA | Exact CI and D17 deployment |
| --- | --- | --- |
| FE-18E1 | `3c0ac80d905656e0a9db18ec8a3c4c5e7fa18ef3` | Run `47002360682` passed all five jobs; Fast 874/874, API 397/397, Browser 17/17; Worker `9c44d6df-0fba-460a-a8ac-23af5a6b0b93`. |
| FE-18E2 | `57e12142d26991a0ae375a9f23027deb09cd9c91` | Run `47006643030` passed all five jobs; Fast 878/878, API 397/397, Browser 17/17; Worker `0b163452-33ca-4373-8122-ab0dc20af159`. |
| FE-18F1 | `a68acedc9704bbb03dd9f3a806883cd713fbeca1` | Run `47011076044` passed all five jobs; Fast 884/884, API 397/397, Browser 17/17; Worker `557651ab-cf66-46e2-bf8d-c991edb9cd54`. |
| FE-18F2 | `eb2799e4562771ed66d64a574bd66ba478658cc2` | Run `47014859138` passed all five jobs; Fast 889/889, API 397/397, Browser 17/17; Worker `1d2e3a1f-cba4-4180-badb-87a7f6157bb9`. |
| FE-18F3 | `07397cdafb98d411dceb39631eb467f7771586bc` | Run `47019749509` passed all five jobs; Fast 896/896, API 397/397, Browser 17/17; Worker `f7b2e76a-3a11-4275-865f-c438608bdecf`. |
| FE-18F4 | `0a08e7960725988584dc740c0cfa5f8f6969ff98` | Run `47023501041` final attempt passed all five jobs; Fast 902/902, API 397/397, Browser 17/17, guard 52/52; D17 Worker `1ea9e1f2-0e8d-4450-9418-3e26bd7604d1`. |

## FE-18E2 — Console view and action slots

**Result:** complete in one functional commit `57e12142` (0/4 CI repair commits). Extracted the Console guidance, extra controls, and cancel/primary/decline/End slots into `app/components/game/console-view.tsx`. GameRoom retains Console composition, action visibility/disabled facts, each existing callback body, PACE/live-scope checks, state resets, and End confirmation behavior. The existing `turn-controls` wrapper, DOM nesting, attributes, copy, order, CSS hooks, Hand, LocalPlayerDock, skill strip, target picker, Inspector, and confirmation stage remain in place. No game behavior or layout change was intended or introduced.

**Focused verification:** 186/186 tests passed across 15 directly relevant test files, including the new `ux3-console-view` tests and mounted Console, ordinary play, response, target-picker, active-skill, PACE, and End-turn regressions. `git diff --check` passed. Scoped local ESLint with only the previously overflowing `react-hooks/rules-of-hooks` analyzer disabled reported 0 errors and 8 existing hook-dependency warnings. Full CI ESLint with React Compiler coverage passed. No local Browser/device tests were run.

**First-divergence ledger:** (1) The existing PACE source assertion still looked for the diagnostic attribute in `page.tsx` after the authorized view extraction; classified as a stale ownership assertion and retargeted to `console-view.tsx`. (2) `react-test-renderer` does not attach host-element refs, so a `.current` assertion could not prove browser ref behavior; replaced it with an exact direct-ref-forwarding source check while preserving the existing End-turn mounted test. (3) Scoped ESLint flagged the ref nested inside the End control record; moved it to a separate typed `endTurnRef` prop and passed the same GameRoom ref directly. No gameplay or authorization logic changed. These issues were corrected before the sole functional commit; CI had no failures.

**Exact-SHA CI:** [run `47006643030`](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47006643030), source `57e12142d26991a0ae375a9f23027deb09cd9c91`, conclusion `success`:

- UX3 staging config guard — job `143913434277` PASS; 52/52 guard tests and generated isolated config/unsafe-target checks passed.
- Lint/Build/shared-deploy guards/Fast — job `143913434141` PASS; full ESLint and build passed, Fast 878/878.
- API — job `143913434341` PASS; 397/397 across two shards.
- Browser Smoke — job `143913433841` PASS; 17/17.
- D17 deployment — job `143916409475` PASS. Deployment checkout and `NEXT_PUBLIC_BUILD_SHA` were the exact E2 source SHA. The generated target guard verified Worker `three-kingdoms` / D1 `three-kingdoms-db`; deployment to `https://three-kingdoms.dai-jinge.workers.dev` and root plus `/api/health` smoke requests succeeded. Worker Version ID `0b163452-33ca-4373-8122-ab0dc20af159`. No D1 migration was run. The live root had no build-SHA marker, so the post-deploy page response cannot independently attribute its content to this SHA.

## FE-18F1 — Group and Harvest settlement lifecycle

**Result:** complete in one functional commit `a68acedc` (0/4 CI repair commits). Extracted the distinct Group and Harvest state/effect owners into `app/presentation/lifecycle/use-group-settlement.ts` and `use-harvest-settlement.ts`. GameRoom retains shared fresh/seen timeline ingress, proof admission, pending Group proof IDs, traces and cross-family admission. Existing hook positions and dependency arrays, timer/reduced-motion behavior, identity guards, cleanup, read/fade timing, and separate Group/Harvest semantics are preserved. No gameplay or layout behavior change was intended.

**Focused verification:** 14/14 lifecycle and D2 projection tests passed; 110/110 mounted GameRoom/lifecycle/journey/boundary regressions passed; `git diff --check` passed. Targeted ESLint had 0 errors and 8 warnings matching the prior baseline. The initial test-harness issues (fake-clock tracking, renderer element reuse, unsupported settlement metadata assertions, and conditional Hook probes) were corrected before commit; they were test defects, not production failures. No local Browser/device tests were run.

**Exact-SHA CI:** [run `47011076044`](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47011076044), exact source `a68acedc9704bbb03dd9f3a806883cd713fbeca1`, conclusion `success`:

- UX3 staging config guard — job `143928784965` PASS.
- Lint/Build/shared-deploy guards/Fast — job `143928784500` PASS; Fast 884/884.
- API — job `143928784902` PASS; 397/397 across two shards.
- Browser Smoke — job `143928784719` PASS; 17/17.
- D17 deployment — job `143931859333` PASS. The exact-source build passed the shared target guard, deployed to `https://three-kingdoms.dai-jinge.workers.dev`, and root plus `/api/health` smoke requests passed. Worker Version ID `557651ab-cf66-46e2-bf8d-c991edb9cd54`. No D1 migration was run. The live root had no build-SHA marker, so the smoke response cannot independently attribute live page content to this SHA.

## FE-18F2 — Target-card settlement lifecycle

**Result:** complete in one functional commit `eb2799e4` (0/4 CI repair commits). Extracted the existing Dismantle and Steal/Retaliation state and lifecycle effects into `app/presentation/lifecycle/use-target-card-settlement.ts`. GameRoom retains the single timeline ingress, W1 proof/private-seen owners, event admission, target-card/H4/PAC projections and composition, and the existing journey callback and update order. The extracted effects retain their prior hook slots, dependency members/order, event/root/revision/viewer checks, private scope/revoke behavior, exact visible H4/owner/copy checks, two-frame readiness, viewport/overlay checks, hidden-tab reset, read-time compensation and independent fade behavior. No public private-face state or second event/seen owner was added.

**Focused verification:** 95/95 tests passed across the new deterministic lifecycle tests and directly affected target-card, private-hand, room-safety, component-boundary and public-journey suites; `git diff --check` passed. The new tests cover mismatched event/outcome, H4 owner/label, blocked placement/overlays, two-frame read timing, hidden reset, stale cleanup/StrictMode, exact Retaliation observer admission, private proof expiry/mismatch/viewer/room, owner replacement/revocation, and root/revision retirement. Existing Browser Smoke remained unchanged. No local Browser/device tests were run.

**First-divergence ledger:** (1) A direct `node --test` invocation did not load the repository's TSX test imports; the supported `node --import tsx --test` invocation passed. (2) The first new retirement assertion treated the returned ref object as a Set; corrected it to assert `ref.current`, then all tests passed. Both were test/command defects; no production correction was needed. The first local full targeted ESLint invocation hit the known `react-hooks/rules-of-hooks` analyzer stack overflow in the large `page.tsx` (line 2224). With only that analyzer disabled, scoped lint had 0 errors and 5 existing warnings. Exact CI's full React Compiler lint passed. Effect dependency arrays were preserved; the pre-existing accessible-label capture omission is documented and intentionally unchanged per D22.26.

**Exact-SHA CI:** [run `47014859138`](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47014859138), exact source `eb2799e4562771ed66d64a574bd66ba478658cc2`, conclusion `success`:

- UX3 staging config guard — job `143941671251` PASS.
- Lint/Build/shared-deploy guards/Fast — job `143941671473` PASS; Fast 889/889 and full React Compiler lint passed.
- API — job `143941671578` PASS; 397/397 across two shards.
- Browser Smoke — job `143941671638` PASS; 17/17.
- D17 deployment — job `143943759828` PASS. Exact-source build passed the shared target guard; deployment to `https://three-kingdoms.dai-jinge.workers.dev` and root plus `/api/health` smoke requests succeeded. Worker Version ID `1d2e3a1f-cba4-4180-badb-87a7f6157bb9`. No D1 migration was run. No build-SHA marker was present in the live root response, so that response cannot independently attribute live page content to this SHA.

## FE-18F3 — Attack Hit and Attack/Dodge settlement lifecycle

**Result:** complete in one functional commit `07397cdafb98d411dceb39631eb467f7771586bc` (0/4 CI repair commits). Extracted the early Attack Hit state and separate Attack Hit / Attack-Dodge state and late lifecycle effects into `app/presentation/lifecycle/use-attack-hit-settlement.ts` and `use-attack-dodge-settlement.ts`. Shared retirement composition/ref/store/subscription/publisher and Hit proof ingress remain GameRoom-owned. Existing game lifecycle helpers, transition store, public proof/D1 selection, trace, event/card/target identities, timer and RAF behavior, readiness reset, elapsed-time math, reduced motion, fade and retirement semantics remain in force.

**Focused verification:** 99/99 tests passed across nine directly affected files, including seven new mounted lifecycle cases for visible parked Hit identity/two-frame readiness, Dodge capture and duplicate suppression, hidden pause/resume and remaining hold, persisted retirement/remount, trace/report parity and A→B→A stale callback isolation. `git diff --check` passed. Scoped ESLint had 0 errors and 5 existing warnings; exact CI's full React Compiler lint passed. No local Browser/device tests were run.

**First-divergence ledger:** (1) The first mounted-test run exposed a fixture that did not mark the card/result visible and omitted the Dodge composition; classified TEST_DEFECT, corrected fixture only. (2) A red A→B→A runtime test showed a cleared old-room Dodge timer callback could persist/publish its stale composition into the currently displayed room, although state setters guarded the event/phase. Classified PRODUCT_DEFECT: stale callback crossed the shared retirement scope. Added the smallest current-room guard at the shared publication seam; the regression failed before and passed after. (3) Local standalone `tsc --noEmit` reported broad pre-existing project/environment diagnostics (including missing Cloudflare ambient declarations and existing page/route errors); no diagnostics named either new F3 lifecycle module. It is not the project acceptance gate; exact CI Lint/Build both passed. No unrelated type debt was changed.

**Exact-SHA CI:** [run `47019749509`](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47019749509), exact source `07397cdafb98d411dceb39631eb467f7771586bc`, conclusion `success`:

- UX3 staging config guard — job `143958173939` PASS; 52/52 guard tests and offline generated-target safety checks passed.
- Lint/Build/shared-deploy guards/Fast — job `143958174048` PASS; full ESLint and build passed, Fast 896/896.
- API — job `143958174014` PASS; 397/397 across two shards (215 + 182).
- Browser Smoke — job `143958173677` PASS; 17/17.
- D17 deployment — job `143960144544` PASS. Exact-source build passed the shared target guard, deployed to `https://three-kingdoms.dai-jinge.workers.dev`, and root plus `/api/health` smoke requests succeeded. Worker Version ID `f7b2e76a-3a11-4275-865f-c438608bdecf`. No D1 migration was run. The live root had no build-SHA marker, so the smoke response cannot independently attribute page content to this SHA.

## FE-18F4 — Negation read lifecycle (complete)

**First-divergence ledger:** (1) The first mounted run had three failures: two fixtures kept a visible candidate after settlement even though production constructs `negationStage`/its proof candidate only at `stage === "NEGATION"`, while settled requires leaving NEGATION; the third marked initial A as mismatched while A was still selected, producing a harness clear/restart loop. TEST_DEFECT. Updated the mounted inputs to follow the actual stage/key transition; no production behavior was changed for these observations. Corrected run passed 115/115 across 11 files (new lifecycle 6/6); those first-run failed assertions are now resolved. (2) Initial scoped ESLint found two unused imports left by extraction; removed them. (3) The React dependency analyzer cannot infer that a passed `useState` setter ref is stable. The hook retains all six original effect dependency arrays exactly and annotates the five intentional stable-ref omissions; the new hook/test/registry targeted lint passes cleanly. Scoped `page.tsx` lint with the known large-file rules-of-hooks analyzer disabled reports 0 errors / 5 existing warnings. Exact CI full React Compiler lint remains the gate. `react-test-renderer` deprecation notices are test-runner output, not failures.

**Exact-CI first failure:** Run `47023014125`, Lint/Fast job `143969110591`, failed test `tests/component-boundaries.test.mjs` (“held-read identity and lifecycle state stay in GameRoom”). That assertion still required the old `useState` declaration in `page.tsx`; D22.26 authorizes moving the state/type into `use-negation-read.ts`. This was a stale ownership assertion (TEST_DEFECT), not a product/runtime failure. Repair commit `0a08e796` updates the boundary to enforce the authorized lifecycle owner, GameRoom composition, and unchanged W2 projection/privacy boundaries; no production change was needed for this CI failure.

**Second exact-CI first divergence:** The initial attempt of repair run `47023501041`, Browser job `143971923652`, failed after the local Wrangler Worker had reported ready and then exited with code 1 after 13,988 ms. Diagnostics reported `knownProxyLogMatch=false`, `networkDisconnectMarker=false`, `restartEligibleUnderExistingPolicy=false`, `messageCategory=UNKNOWN`, fingerprint `cff0940d691ca3ae`; raw `.wrangler/browser-worker.log` was absent from workflow logs and artifacts. The first affected tests then received `ECONNREFUSED 127.0.0.1:3137`, so those browser/game assertions were NOT_REACHED. Classification: ENVIRONMENT_FAILURE (CI-local Worker termination confirmed; underlying cause unresolved). F4 production code was identical to the prior commit whose Browser job passed; the only intervening source change was the boundary-test correction. No product patch was justified. The single authorized same-SHA transient retry passed Browser smoke 17/17.

**Final exact-SHA CI and D17:** [run `47023501041`](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47023501041), final attempt on source `0a08e7960725988584dc740c0cfa5f8f6969ff98`, conclusion `success`:

- Lint/Fast — job `143974816486` PASS; full React Compiler lint/build/config guard passed; fast tests 902/902.
- UX3 staging config guard — job `143974816748` PASS; 52/52 guard tests and generated isolated config/unsafe-target checks passed.
- API — job `143974817949` PASS; 397/397 across two shards.
- Browser Smoke — job `143974814515` PASS; 17/17.
- D17 shared Worker deployment — job `143976882109` PASS; generated shared target verified offline immediately before deployment; deployed to `https://three-kingdoms.dai-jinge.workers.dev`, and root plus `/api/health` smoke requests succeeded. Worker Version ID `1ea9e1f2-0e8d-4450-9418-3e26bd7604d1`. The smoke step reported no landing-page build marker, so it did not independently attribute live page content to this SHA. No remote D1 migration was run.

**W3 completion checkpoint:** The finite E1–F4 batch is complete. Functional source commit `2567fafb` plus one in-scope CI repair commit `0a08e796` are pushed to `origin/ux3` (repair budget used: 1/4). Focused tests passed 115/115 across 11 files; scoped lint completed as recorded above. No local Browser/device validation was run. Stop here for Manager independent source review; do not start W4. Owner iPhone acceptance remains pending and is a separate human verdict.


## Owner-only acceptance

Owner iPhone acceptance remains pending. Engineering CI, deployment, and Manager review do not imply device acceptance.
