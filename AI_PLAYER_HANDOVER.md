# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`

Design authority: **AIP-D86** (`4f46ad9dec655b802a3eef8edb88171a563b17a3`)
Current unit: **AIP-HERO-FASTPATH-01 — D86 round 3 IN_PROGRESS**. Do not self-accept.

## Resume point

D85 safety/function implementation remains intact at source `dbaa6c84b93836efad065a455c0d6c561fa48b73`; its final Agent handover is `cf580d304df635c10debd7da180bc9dc3725f472`. D86 Manager correction was fetched from remote `4f46ad9dec655b802a3eef8edb88171a563b17a3`. This round changes delivery policy only: exactly one Hosted smoke per material delivery, stable room-scoped evidence path, and matching workflow regression. Preserve D84's canonical Hero fast path, D85 fencing, one-second pacing, same-origin timing metric and all prior runtime evidence. Do not rerun the two local game fixtures or make runtime/gameplay changes.

## Prior delivery retained

D84 exact source `3d33c5d32340907d6ff2486e1c75270e912f7623` passed [Actions #47384143643](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47384143643): Lint/Fast, API, Browser, isolated Staging deployment/Smoke green; Production skipped. Worker version `7c4a8839-5fba-4a23-b73c-7e4b11794b41`; room-specific auto-close was verified HTTP 200, idle, zero pending/claimed work, no active lease, alarm cleared. D84 Staging Hero create-to-canonical-write n=4 P50/P95 3322/3952ms; D83 historical 5186/5486ms. This is wall time, not CPU; D84 whole start/Smoke was slower in its sample (37292/108520ms vs D83 39860/88758ms). D84 local/API, smoke and D1 count evidence is preserved in the D84 design review and prior Handover commit, not repeated here.

## D85 implementation

- `worker/bot-driver.ts`: atomically claim unreserved Work and increment the room action budget in one D1 batch, with exact actor/work/revision/attempt/due/lease/room/cap predicates. A previously reserved retry uses the fenced claim path without another increment. Rejections are reread and classified; partial batch changes fail closed.
- `app/api/rooms/route.ts`: fence the actual initial-deal CAS by the fresh complete roster and, for runtime Bot actions, the exact current Work and room leases. Preserve the canonical human/no-runtime path. Bot selection starts the match only for the final Hero; intermediate successful Hero choices now return canonical commit proof instead of being incorrectly marked stale.
- CI exposed that the legacy non-compact Bot API path has a trusted principal without a `BotExecutionContext` or runtime lease fence. D85 had accidentally required context even for that no-runtime compatibility path, returning 409 at final Hero selection. `dbaa6c84` now validates context correlation when context exists and requires it whenever a runtime fence is present; the initial-deal SQL fence remains mandatory for leased runtime actions. The existing one-human/three-Bot API setup test failed before and passed after this correction.
- P02/P03 initially exposed that `not_ready` after an intermediate Bot Hero CAS was classified as stale. The fix retains the selection and marks its Work consumed; no Hero policy, card rule, pacing or D84 optimization changed.
- `worker/index.ts` adds fault boundaries only behind local `WTK_TEST_CAPABILITIES`; timing evidence carries the same-origin `postSetupStartToPlayingMs`. At D85 delivery, Staging Hosted ran twice sequentially with separate room-filtered artifacts; D86 corrects this to one run per material delivery.
- Before the atomic change, local fault injection reproduced the split-write window: after increment but before marker, `actions_reserved=1`, pending `budget_reserved=0`, `attempts=0`. This proves the source window only; it does not attribute a past Staging incident to it.

## D86 implementation

- This submission collapses the two sequential Staging Hosted invocations to one, removes the run-number environment selector and restores `bot-runtime-timing-summary.json`. It preserves exact-SHA deployment binding, all deploy prerequisites, the 180/210-second smoke and closure bounds, exact room filtering, sanitized failure evidence, `postSetupStartToPlayingMs`, and the Production skip.
- Round 3 initial submission is based on fetched D86 design commit `4f46ad9`; no runtime code or gameplay behavior changed. Focused workflow/evidence/timing/deployment tests passed (18/18), targeted ESLint passed, the smoke script syntax check passed, and `git diff --check` passed.

## D85 local evidence

- Q01–Q07 passed against the actual local Worker/D1/DO/Queue: atomic batch rollback and exactly-once successor reservation; takeover fence; reserved-vs-unreserved cap behavior; close-before-claim immutability; late final-Hero owner blocked with one safe recovery deal and 108 unique physical cards; close-before-deal; one concurrent deal plus four-human compatibility.
- Focused runtime regressions: 16/16 passed (Q01–Q07, F01/F04, P02/P03, R12, T16/T17, L06/L12). Strict C07 local sustained profile: 1/1 passed with 10 epochs and 15 revisions. Bot card/runtime scenarios: 33/33 passed, including R28. D85 timing/observer/lifecycle/evidence/workflow tests: 65/65 passed, including F06 and L07. Targeted ESLint passed; `git diff --check` passed.
- The fixed normal-paced four-Bot Worker/D1/DO/Queue profile ran twice locally. Rooms `811141fc-345d-4859-8396-36212552611f` and `3c750bcf-28e4-4c9b-a887-d7ceab890c0f` each completed four Hero choices, reached 15 revisions, and closed with idle runtime, zero pending/claimed Work and no active lease. Setup→first Playing was 4,487/4,419ms; post-setup start-response→Playing was 4,366/4,360ms. These are local wall times, not Cloudflare CPU or Hosted evidence.
- First exact-SHA CI for `3e8d36c` was Actions [#47410552617](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47410552617), attempt 1: Lint/Fast and Browser passed; API failed because the trusted no-runtime principal above was rejected. Staging and Production were skipped. After the correction, local `bot-scheduler.test.mjs` passed 37 tests with 1 configured opt-out test skipped; the `FREE-BUDGET-01R` Worker/D1 request regression passed 1/1, the existing server-owned Bot Hero selection regression passed 1/1, `npm run build`, targeted ESLint and `git diff --check` passed.

## Delivery gate and budget

- D85 exact source SHA `dbaa6c84b93836efad065a455c0d6c561fa48b73` passed GitHub Actions [#47413852984](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47413852984), run 1790: Lint/Fast, API, Browser startup smoke, and isolated AI Staging deployment/verification. Production `deploy` was **SKIPPED**. Staging version `0a1e7f32-4489-47e1-9afa-2bb232866712` matches source SHA and deployment tag `aip-staging-47413852984-1-dbaa6c84b93836efad065a455c0d6c561fa48b73`.
- Both normal-paced Hosted four-Bot runs passed on that Worker. Room `dcd02593-4e49-44d3-a02f-8dc1ceeb5d02`: 15 revisions, first-playing epoch 1, handoff and successor epoch 2, private isolation true, `postSetupStartToPlayingMs=22376`, total 101,842ms. Room `58a0ddf0-3e1d-41df-bf15-821c6c4ddaf0`: 15 revisions, first-playing epoch 1, handoff and successor epoch 2, private isolation true, `postSetupStartToPlayingMs=18639`, total 95,606ms. Each auto-closed with HTTP 200, runtime idle, zero pending/claimed Work, no active lease and cleared alarm. Sanitized evidence artifact: `staging-headless-bot-smoke-evidence` (ID `15882708825`). Hero selection wall-time P50/P95 was 2,849/3,548ms and 2,794/3,443ms respectively; these are not CPU measurements.
- D86 round 3 initial submission is this scoped source commit; exact-SHA CI and one-room Staging run are pending. Round 3 initial `1/1` used, repairs `0/4` used; preserve cumulative history: rounds 1 and 2 each used initial `1/1` plus repair `1/4`.
- No schema/resource change, Production action, full-match test, extra performance investigation or unrelated task has been performed. Resource/CPU certification remains UNVERIFIED.
