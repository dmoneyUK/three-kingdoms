# WTK UX3 Handover

## W1 batch — released by UX3 D22.20 / D22.12

FE-18B2 → FE-18C1 → FE-18C2 → FE-18C3; advance only after each unit's exact-source five-job CI, D17 deployment, and handover checkpoint. Stop after FE-18C3 for independent Manager review. W2 remains unreleased. Preserve pending Owner iPhone acceptance for HAND-01, H4-01R and PACE-01R.

| Unit | Source / evidence | Status |
| --- | --- | --- |
| PACE-01R | `bdc71fcbdb7dd496a9237604fd72191737f5bba4`; run `46857671716`; Guard, Lint/Build/Fast 791/791, API 397/397, Browser 17/17, D17 deploy all passed; Worker `726d56b0-fcf8-4a8c-8e70-4cf6e1683d99` | Technically accepted in D22.20; Owner device pending |
| FE-18B2 | `dbd1546a93d3cd11081981482993dfa78a9143fa`; run `46871988038`, all five jobs passed; Fast 796/796, Browser 17/17; D17 Worker `a6800851-fb06-4145-a176-43b916b1cfb3` deployed and `/` + `/api/health` smoke passed | Complete; 1 feature commit, 0/4 repair commits. Deploy log reported no landing-page build SHA marker, so the workflow deployed the exact SHA but the post-deploy page did not independently attest it |
| FE-18C1 | Initial source `1535efc332439ba05bdf6ffb27f509ecc6a0c3d7`; CI repair in progress | Run `46875267221` failed: staging guard and API passed; Lint/Fast failed on one moved type import; Browser Worker exited after 34.8s with an unknown sanitized error; D17 deploy skipped. One evidence-backed repair is in progress (1/4 maximum) |

## Current unit — FE-18C1 zone transition views

**Scope:** extract the original-reveal and judgement-card transition view/types plus their owned observe/measure helpers to `app/components/game/zones/judgement-transition-view.tsx`. Move `TablePoint`, `centerRelativeToTable`, `findAnchor`, and `findEquipmentSlotAnchor` to `app/components/game/zones/zone-view-geometry.ts` only as shared by multiple tail views. Keep route resolution/callbacks in GameRoom, preserve callback/claim placement and keys, DOM read and observer schedules, and do not change CSS or gameplay behavior.

**Required verification:** add direct module tests in `tests/ux3-zone-transition-views.test.mjs` and only the exact relevant path assertions/runner registration authorized by D22.12. Cover rendering and accessibility/classes/data contracts, original/replace routes, identity mismatch rejection, prior reveal skipping, destination claim, one-time animation completion, and observer cleanup. No local Browser/UI/device run. Run targeted tests/lint, full Fast suite, `git diff --check`, then exact-SHA five-job CI and D17 deployment before advancing.

**Moved symbol manifest:** `app/components/game/zones/judgement-transition-view.tsx` now owns `measurePublicJudgementSafeCentre`, `observePublicJudgementSafeCentre`, `JudgementCardFace`, `PublicJudgementOriginalReveal`, and `PublicJudgementCardTransition`; `app/components/game/zones/zone-view-geometry.ts` owns `TablePoint`, `centerRelativeToTable`, `findAnchor`, and `findEquipmentSlotAnchor`. GameRoom imports the two views and shared geometry; its route resolution, callbacks, keys, and mount positions stay in place. AST declaration comparison against source `dbd1546a93d3cd11081981482993dfa78a9143fa` reports all 9 moved declarations identical after normalizing only `export` modifiers. No CSS, gameplay, server, protocol, workflow, or dependency files changed.

**FE-18C1 local verification:** new direct-module render/mount tests plus relevant transition, Room safety, and component-boundary regressions pass 52/52; targeted ESLint exits 0; the full Fast suite passes 802/802 (68 files, no skips); `git diff --check` passes. This preserves B2's 796-test Fast baseline and adds six C1 tests. The new tests exercise original/replacement event/card/claim identity, mismatch hiding, existing transition classes/data/accessibility, exact animation gating and destination claim callback, prior-reveal duplicate suppression/retirement, observer/listener/frame cleanup, and shared geometry helpers. TypeScript semantic binding regression runs in the Fast suite and passes. No local Browser/UI/device test was run.

| Failure / case | Expected | Actual / first divergence | Classification | Smallest correction / proof |
| --- | --- | --- | --- | --- |
| Prior-reveal mounted fixture | A destination Judgement anchor belongs to the routed owner | Initial fixture's destination anchor lacked `[data-player-anchor]` ancestry, so the existing production owner check correctly withheld retirement | TEST_FIXTURE_DEFECT — confirmed | Fixture now models the real owner anchor; exact route claim retires once, while the centre face stays hidden |
| Geometry source assertion | The exported helper has a direct named export | Initial source used a trailing export list while the focused boundary assertion required `export function` | TEST_ASSERTION_SHAPE — confirmed | Use direct named export (identical function body); relevant tests and lint pass |
| Exact-SHA Lint/Fast | Page imports only types used by GameRoom after view extraction | ESLint reports `PublicJudgementRevealRoute` unused at `app/page.tsx:128`; the extracted judgement view now imports this type directly | SOURCE_DEFECT — confirmed | Remove the stale type import only; no runtime behavior changes. Repair 1 CI will verify |
| Exact-SHA Browser Smoke | Wrangler browser Worker stays available through the 17-test smoke | Worker was ready, then exited code 1 after 34.827s at test 2; diagnostic fingerprint `cff0940d691ca3ae`, message category `UNKNOWN`, no signal/restart. One test passed; remaining 16 could not connect to port 3137. The raw `.wrangler/browser-worker.log` was not attached as a GitHub artifact, so the first underlying error is unavailable | CI_WORKER_EXIT — root cause undetermined; no evidence ties it to C1 source | Preserve source/tests and current CI policy; inspect the next exact-SHA run for recurrence. Do not infer a product defect or alter Worker/CI configuration from the sanitized evidence |

**FE-18C1 first exact-SHA CI:** run `46875267221` for `1535efc332439ba05bdf6ffb27f509ecc6a0c3d7`; staging guard `143439668786` and API `143439668262` passed, Fast `802/802` passed, Lint/Fast job `143439668783` failed only at ESLint, Browser job `143439668492` failed after the Worker exit, and D17 deploy job `143442259684` was skipped. The confirmed lint defect is removed in the first repair commit. Browser logs show no classified cause and only an opaque fingerprint; investigation remains open pending another exact-SHA observation.

FE-18B2 delivery used its one feature commit and no repair commits. The corrected Serpent Spear copy oracle and local Node 26 page-ESLint recursion remain recorded below as validation evidence; no gameplay code changed.

**FE-18B2 moved symbol manifest:** all entries now live in `app/presentation/proofs/equipment-proofs.ts`.

| Symbols | Original page range at `bdc71fcb` |
| --- | --- |
| `VerifiedSerpentSpearAttackFrameProof`, `verifiedSerpentSpearAttackFrameForEvent`, `publicSerpentSpearAttackFrame` | 408–529 |
| `VerifiedRockCleavingAxeCostFrameProof`, `verifiedRockCleavingAxeCostFrameForEvent` | 646–721 |
| `VerifiedKirinBowEffectFrameProof`, `verifiedKirinBowEffectFrameForEvent` | 722–793 |
| `VerifiedFrostSwordEffectFrameProof`, `verifiedFrostSwordEffectFrameForEvent` | 853–932 |
| `VerifiedYinYangSwordsEffectFrameProof`, `verifiedYinYangSwordsEffectFrameForEvent` | 933–1003 |
| `VerifiedGreenDragonBladeEffectFrameProof`, `verifiedGreenDragonBladeEffectFrameForEvent` | 1004–1078 |

TypeScript AST comparison confirms all 13 declaration texts are byte-identical between B1 source `a4eb0132de9172ccc45360a5488ce410bae5a54d` and PACE green source `bdc71fcbdb7dd496a9237604fd72191737f5bba4`, then again between PACE source and the extracted module after normalizing only `export` modifiers. Imports now belong to the leaf module; production callers and call arguments remain in GameRoom.

| Failure / case | Expected | Actual / first divergence | Classification | Smallest correction / proof |
| --- | --- | --- | --- | --- |
| Serpent Spear frame-copy regression oracle | Assert authentic shared copy with physical Peach and Dodge faces | Runtime returns `Spear Owner used [Serpent Spear] to play [Attack] against Spear Target with [7♥ Peach] and [9♣ Dodge].`; first divergence was the new test expecting uppercase `SERPENT SPEAR` although the existing H4 copy contract uses title-case bracketed references | TEST_DEFECT — confirmed | Assertion now matches the exact accessible copy; focused tests 64/64 and final Fast 796/796 pass. No production change. |
| Local page ESLint | Analyze GameRoom on supported validation runtime | Local Node 26.3 / `react-hooks/rules-of-hooks` exits with `RangeError: Maximum call stack size exceeded` at `app/page.tsx:2802`, without a lint diagnostic; no new GameRoom branch/control-flow logic was introduced | ENVIRONMENT_FAILURE — local tool/runtime only | Local lint passed for moved module/tests; exact-SHA CI's pinned Node 22.13 full lint passed. D22.20 records this local analyzer overflow on the prior baseline. |

**FE-18B2 focused checks:** proof/component/compatibility tests 64/64 passed after correcting the oracle; targeted ESLint passed on the moved module and both changed test files; full Fast 796/796 passed after all ambiguity assertions (67 files, 0 skipped). `git diff --check` passed. React test-renderer deprecation notices remain in the suite. Local page ESLint under Node 26.3 overflowed inside `react-hooks/rules-of-hooks` without a lint finding; exact-SHA CI's pinned Node 22.13 full ESLint passed. GitHub also reported existing React Hook/deprecation warnings; no warning was converted into a behavior or scope change. The required CI Browser Smoke passed 17/17, which is not Owner device acceptance.

**FE-18B2 exact-SHA evidence:** run `46871988038`, workflow checked out `dbd1546a93d3cd11081981482993dfa78a9143fa`; staging guard `143428260131`, API `143428260586`, Browser `143428260636`, Lint and fast `143428260692`, Deploy `143430956345` all concluded success. Deploy log recorded Worker Version ID `a6800851-fb06-4145-a176-43b916b1cfb3`, URL `https://three-kingdoms.dai-jinge.workers.dev`, and successful root/health requests. Smoke observed no build SHA marker on `/`; therefore exact SHA is proven as deploy job input, while live-page SHA could not be independently verified from that marker. No remote database migration was run. Owner device acceptance remains pending.

**Next:** push the minimal FE-18C1 lint repair with this evidence update, then inspect the exact-SHA CI and D17 result. If the Browser Worker failure recurs, continue evidence gathering before any Browser, Worker, or CI change. After all five jobs and deployment pass, update the handover and automatically continue FE-18C2. Do not start W2.
