# UX3 Handover

## Current task: UX3-HAND-01 — IN PROGRESS

- **Authority:** UX3-D22.15. Execute HAND-01, then H4-01 only after HAND-01 five-job exact-SHA CI, D17 deploy/smoke, and this checkpoint. W1 stays paused at FE-18B2; no local Browser/device run.
- **Workspace:** isolated `/Users/jingedai/.codex/worktrees/ux3-hand01-h4-01-20261130`; source branch `codex/ux3-hand01-h4-01-20261130`, push target `ux3`. Main/UX2/AI workspaces untouched.
- **Baseline / source:** docs-only remote tip `957082ad`; runtime baseline `bca73707`. Functional commit `9af24414`; first CI repair `b0b74151` (task IDs in both commit subjects). One of four CI repair commits used. Current second test-only correction is uncommitted.
- **HAND-01 source result:** generic arrival receipt timing is room/viewer/transfer scoped, anchored to admission expiry and actual first-visible + 3s; nearest-deadline cleanup returns the exact authoritative `room.myHand` cards without refresh. Normal Draw keeps its independent H4 proof/visibility path and now releases only until proof/visible-hold deadline. No server, game-rule, CSS/layout, API, dependency, workflow, or protocol change.

### UX3-DEBUG-01 evidence ledger

| Failure/evidence | Classification and source cause | Correction / status |
| --- | --- | --- |
| Initial local Fast failure: null Normal Draw cleanup referenced `reconcileNormalDrawExpiry` before initialization. | Implementation defect; cleanup returned before later `const` initialization. | Initialize callback before cleanup closure. Focused and later full Fast pass. |
| CI `46512316990`, SHA `9af24414`: Browser 10/14; 4 test failures; other three jobs passed; deploy skipped. | Test defects: actor page opened after Draw so refresh baseline correctly prevented replay; DrawTwo/Cao Cao tests required generic stage even when public queue owns it and finite proof expiry returns the hand; TAKER special result is separate from generic receipts and its current Hand card was already present. | Repair `b0b74151` opens actor before real UI Draw, accepts only actual generic stage or exact current Hand return, and asserts one card in the special Retaliation Hand route while retaining privacy checks. |
| CI `46515734676`, SHA `b0b74151`, attempt 1: Wrangler exited code 1 with blank `[ERROR]`; later requests to port 3137 were refused, causing 12 secondary failures. | Transient Browser Worker/environment exit; initiating stderr unavailable. Same SHA attempt 2 completed Browser without Worker exit, confirming the first exit was transient. | One authorized full same-SHA retry used. No source changes for retry. |
| CI `46515734676`, attempt 2: Browser 13/14; one Retaliation test failed at late former-owner proof lookup; other three jobs passed; deploy skipped. | Test timing defect: `privateStealParticipantResultForEvent` accepts proof only through `committedAt + 12,000ms` (`app/api/rooms/route.ts:52, 3348`). New poll/reload checks delayed the test's former-owner lookup beyond that server-owned window. Earlier TAKER, private result, observer privacy and Hand return assertions passed. | Pending correction moves the unchanged former-owner proof assertion immediately after settlement/TAKER proof, inside its eligibility window. All remaining visibility, no-replay, privacy, Hand and poll checks stay. |

### Verification and next step

- Local before-CI verification: focused lifecycle/normal-draw/private-hand **21/21**; journey/semantic suite **34/34**; full Fast **755 pass / 0 fail / 1 skip**; targeted ESLint **0 errors / 8 existing `app/page.tsx` hook warnings**. Browser spec syntax/lint and diff checks passed for repair 1; rerun after repair 2 is pending.
- Exact CI `46512316990`: Guard **17/17**, Fast **757/757**, API **397/397**; Browser failed as above; deploy skipped.
- Exact CI `46515734676` attempt 1: Guard, Lint/Build/Fast and API passed; Browser Worker exited; deploy skipped. Attempt 2: same jobs passed, Browser **13/14**, deploy skipped. [Run 46512316990](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46512316990) · [Run 46515734676](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46515734676).
- **Next:** validate and commit the second focused Browser-test correction, push only to `ux3`, then run new exact-SHA five-job CI and confirm D17 deployment/root/health. Do not start H4-01 before this gate. Stop for Manager review and Owner iPhone acceptance after both tasks.
