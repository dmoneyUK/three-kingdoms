# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D79**
Task: **AIP-SYNC-04 — IN_PROGRESS**
Pinned UX3 W1–W3 merge: `749ce4ab30b126bbdc430541393b40c07eca3529`
Latest remote design/source baseline: `c37dd1fcf4c3b0b385af9aa7f971c3fbb83dd3b6`
Local corrective source commits: `b1bcf9de9ccadd030def0f8df108608db1302aa4`, `9e2f7d044d6724ab198962ae68e560c3607136ca`; not yet pushed. Current correction round: **0/4 repair submissions used**.

## Sync and implementation

- The pinned UX3 W3 commit `0a08e7960725988584dc740c0cfa5f8f6969ff98` is an ancestor of the branch. Merge `749ce4a` has parents AI `7fbf9a3303c958003fa47f2b47e416d307c35306` and the pinned UX3 W3 source. W1–W3 are integrated; no W4 or UX3 branch changes.
- D79 adds independent `local-sustained`, `hosted-integration`, and `full-match-ad-hoc` profiles. C07 keeps the local four-epoch / 15-revision gate. Hosted requires four genuine Bots/heroes, canonical play, monotonic turn handoff, two changed successor revisions including play progress, 15 observed revision correlations, a durable next obligation, privacy and hard-failure checks. Deadline remains 180 seconds.
- H01–H09, timing diagnostics and Transition dedup regression are implemented. Smoke output now reports its exact `roomCode` at creation and exact `roomId` on completion, so the specific Test Mode room can be closed after each run without guessing.
- Source changes are limited to D79 test files. No gameplay, API, Worker, AI, Scheduler, Queue, DO, UX3, workflow or Production code changed.

## Validation

- Observer/H01–H09: **33/33 passed**; Runtime: **22/22 passed**; Card scenarios: **33/33 passed**; Staging-workflow contract: **2/2 passed**.
- After adding exact room identity to smoke output, focused C07 passed **1/1** with a local Staging build. Targeted ESLint, changed-file syntax checks, and `git diff --check` passed.
- Separate normal-pacing local Hosted Integration Smoke: **PASS in 37,143 ms**; epoch 1 → 2 handoff, 17 distinct observed revisions, two successor revisions, private isolation true and a durable next obligation. Observer request wall min/median/max: **11/24/46 ms**. This is local evidence, not Cloudflare CPU evidence.
- The earlier exact Actions run `47121106347` is the pre-correction D78 run and its Hosted Smoke failed at the fixed deadline. No Actions run or Staging deployment exists yet for the corrective source SHA.

## Staging room and next delivery

- D79’s first read-only check at 14:34:55 UTC found old room `ce0b5a2d-0f0c-4f42-9d30-ce92542e380d` playing. After the Owner authorized closing test rooms, a targeted recheck around 17:39 UTC found the exact room already `finished` (`test_room=1`, 4 Bots, 1 controller, 0 human players), with no pending/claimed work and scheduler lease 0. It had 177 consumed / 27 stale work rows and 204/400 reserved actions. That query read 5,869 rows and wrote 0; no mutation was needed. No later state is claimed.
- Owner directed that each Staging test room be closed after its run. After each Hosted Smoke, use its emitted exact identity; if still active, close only that verified all-Bot Test Mode room, preserve history, fabricate no winner, then verify terminal status, no pending/claimed work and lease 0. Do not touch Production.
- Next: push the complete local correction once to `feature/smart-bot-player` and inspect exact-SHA Lint/Fast, API, Browser, Staging deploy/health/Hosted Smoke and Production `SKIPPED`. On failures, diagnose and repair in scope; use up to four repair submissions in this round, checking each exact SHA. Close and verify each created Staging room after its run. Mark `PENDING_REVIEW` only when all D79 gates pass. Do not start W4 or another task.
