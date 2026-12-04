# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`

Design authority: **AIP-D85** (`4e991facf28f2d2eb167dedf4ca47c425bf405a1`)
Current unit: **AIP-HERO-FASTPATH-01 — D85 round 2 IN_PROGRESS**. Do not self-accept.

## Resume point

Round 2 starts from source `3d33c5d32340907d6ff2486e1c75270e912f7623` (previous handover `72b5eafb7a38fb0d082abc91f22150c261dca5da`). Preserve D84's canonical Hero fast path, shared helper, batched reads, one-second pacing and 1s visible Gateway refresh. Implement only D85's atomic runtime claim/budget reservation and trusted runtime fencing of the initial-deal CAS. Add actual local D1/Worker Q01–Q07 fault-injection regressions; retain F01–F08, T16/T17, P02/P03, L06/L07/L12 and applicable runtime/card cases. Then run exact-SHA CI and isolated AI Staging Smoke/room closure, Production skipped.

## Prior delivery retained

D84 exact source `3d33c5d32340907d6ff2486e1c75270e912f7623` passed [Actions #47384143643](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47384143643): Lint/Fast, API, Browser, isolated Staging deployment/Smoke green; Production skipped. Worker version `7c4a8839-5fba-4a23-b73c-7e4b11794b41`; room-specific auto-close was verified HTTP 200, idle, zero pending/claimed work, no active lease, alarm cleared. D84 Staging Hero create-to-canonical-write n=4 P50/P95 3322/3952ms; D83 historical 5186/5486ms. This is wall time, not CPU; D84 whole start/Smoke was slower in its sample (37292/108520ms vs D83 39860/88758ms). D84 local/API, smoke and D1 count evidence is preserved in the D84 design review and prior Handover commit, not repeated here.

## D85 implementation

- `worker/bot-driver.ts`: atomically claim unreserved Work and increment the room action budget in one D1 batch, with exact actor/work/revision/attempt/due/lease/room/cap predicates. A previously reserved retry uses the fenced claim path without another increment. Rejections are reread and classified; partial batch changes fail closed.
- `app/api/rooms/route.ts`: fence the actual initial-deal CAS by the fresh complete roster and, for runtime Bot actions, the exact current Work and room leases. Preserve the canonical human/no-runtime path. Bot selection starts the match only for the final Hero; intermediate successful Hero choices now return canonical commit proof instead of being incorrectly marked stale.
- P02/P03 initially exposed that `not_ready` after an intermediate Bot Hero CAS was classified as stale. The fix retains the selection and marks its Work consumed; no Hero policy, card rule, pacing or D84 optimization changed.
- `worker/index.ts` adds fault boundaries only behind local `WTK_TEST_CAPABILITIES`; timing evidence now carries the same-origin `postSetupStartToPlayingMs`. Staging Hosted workflow runs twice sequentially and stores separate room-filtered artifacts.
- Before the atomic change, local fault injection reproduced the split-write window: after increment but before marker, `actions_reserved=1`, pending `budget_reserved=0`, `attempts=0`. This proves the source window only; it does not attribute a past Staging incident to it.

## D85 local evidence

- Q01–Q07 passed against the actual local Worker/D1/DO/Queue: atomic batch rollback and exactly-once successor reservation; takeover fence; reserved-vs-unreserved cap behavior; close-before-claim immutability; late final-Hero owner blocked with one safe recovery deal and 108 unique physical cards; close-before-deal; one concurrent deal plus four-human compatibility.
- Focused runtime regressions: 16/16 passed (Q01–Q07, F01/F04, P02/P03, R12, T16/T17, L06/L12). Strict C07 local sustained profile: 1/1 passed with 10 epochs and 15 revisions. Bot card/runtime scenarios: 33/33 passed, including R28. D85 timing/observer/lifecycle/evidence/workflow tests: 65/65 passed, including F06 and L07. Targeted ESLint passed; `git diff --check` passed.
- The fixed normal-paced four-Bot Worker/D1/DO/Queue profile ran twice locally. Rooms `811141fc-345d-4859-8396-36212552611f` and `3c750bcf-28e4-4c9b-a887-d7ceab890c0f` each completed four Hero choices, reached 15 revisions, and closed with idle runtime, zero pending/claimed Work and no active lease. Setup→first Playing was 4,487/4,419ms; post-setup start-response→Playing was 4,366/4,360ms. These are local wall times, not Cloudflare CPU or Hosted evidence.

## Delivery gate and budget

- D85 round 2 source commit, exact-SHA CI, two Staging Hosted runs and room closure are pending. The Staging workflow now requires both smoke runs; Production remains on its existing skipped predicate for this branch.
- Round 2 budget for this complete corrective submission: initial `1/1`, autonomous repairs `0/4` used (`4/4` remain). Cumulative task history: round 1 initial `1/1`, repairs `1/4`; round 2 initial `1/1`, repairs `0/4`.
- No schema/resource change, Production action, full-match test, extra performance investigation or unrelated task has been performed. Resource/CPU certification remains UNVERIFIED.
