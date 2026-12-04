# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D83** (`20d0f039e4fba8353a2686d450765eceaa87eca4`)
Task: **AIP-TEST-LIFECYCLE-01 + D83/D82 Hero latency correction — IN_PROGRESS**

## Scope

Ship fixed 1,000 ms Hero selection pacing, bounded privacy-safe Worker/D1/Queue wall-time diagnostics, narrowly scoped authenticated same-room nested identity reuse, and a deterministic authenticated four-Bot Hosted Smoke fixture. Preserve the D81 database lease/room/actor/revision fences. Validate J01–J07 and P01–P06, then run exact-SHA CI, isolated AI Staging Hosted Smoke and room-closure proof. Preserve 180/210-second bounds and D80 stop behavior. No Production, migration/resource change, gameplay-rule change, full match or UX3 sync.

## Implementation and local evidence

- Local changes are complete but not yet committed. Latest remote feature branch was fetched and matched base `20d0f039e4fba8353a2686d450765eceaa87eca4`.
- D81 T16/T17 SQL fences remain intact; no lease/actor/status predicate was weakened. The P02 mixed-room regression was reproduced in the real local Worker/D1/DO/Queue: a valid human `choose_hero` write did not reach the existing mutation guard, leaving the remaining Bots waiting. The authenticated `choose_hero` mutation now enters the existing guard and resumes through the regular Durable Object. P02 passes.
- The nested Hero route reuses only the opaque in-process Bot principal's same-room context. The canonical route still reads current room/player state and checks the offered Hero, actor, uniqueness and revision. Diagnostics are allowlisted, bounded and explicitly labelled wall time, not CPU.
- Hosted fixture is enabled only by authenticated `smokeLifecycle:true` for four genuine Bot seats in Test Mode. Roles, offered Hero order, hands and remaining Standard deck/draw prefix are server-owned and deterministic. Normal mode and ordinary randomized Test Mode retain their prior behavior. D81 is not relaxed.
- Focused pure suite: **78/78**. Actual local Worker/D1/DO/Queue runtime: **36/36**, including C07, P02/P03, R21, T16/T17, L01/L11 and lifecycle closure. Card scenarios unchanged: **33/33**, including R28. Test Mode authorization/roster API suite: **3/3**. Targeted ESLint and `git diff --check` pass; isolated AI Staging build succeeds.
- J05/P01 normal-paced fixed Hosted-profile smoke ran twice consecutively against the actual local Worker/D1/DO/Queue. Both runs reached play, each observed 15 revisions and a real epoch handoff plus successor action, and both closed with runtime idle, 0 pending/claimed work, inactive lease and cleared alarm. Elapsed: **22.00s / 26.50s**; setup/start-to-first-play: **4.404s / 4.374s**; handoff: **12.589s / 12.456s**; successor proof: **13.685s / 13.552s**.

### Local timing evidence (Worker/D1/Queue wall ms; not CPU)

Eight canonical Hero selections across the two rooms; each persisted delay was exactly **1,000 ms**. Create-to-canonical Hero write P50/P95/P99/Max: **1,039/1,054/1,054/1,054 ms**. Per-stage P50/P95/P99/Max: dispatch **24/30/31/31** (27 samples); required Hero route reads **2/3/3/3** (8); canonical Hero write **1/2/2/2** (8); beginMatch **4/6/6/6** (2); next schedule **1/2/2/2** (27); D1 claim **2/4/4/4** (30); Queue send **3/5/6/6** (30); Queue transport wait **2/2/2/2** (6); alarm lateness **3/3/3/3** (6); cached nested identity **0/0/0/0** with zero additional identity reads (8). Start request wall times: **17/13 ms**. Observer request wall P50/P95/P99/Max: run 1 **25/29/46/46 ms** (80 samples); run 2 **24/28/55/55 ms** (97). Decision work itself was 0 ms at reported millisecond resolution. These local figures are not Cloudflare CPU or Staging evidence.

## Delivery status and next action

- Local J01–J07/P01–P06 checks are complete. No remote source repair submission has been used; current D83 repair allowance remains **0/4**.
- Next: review final diff and security/workflow boundaries, create the complete source commit, push `feature/smart-bot-player`, and verify every GitHub Actions job against the exact source SHA. Complete only the authorized isolated AI Staging deployment, four-Bot smoke, version-bound timing capture and automatic room-closure proof. Production must be **SKIPPED**.
- After exact-SHA CI/CD evidence, update this handover with source SHA, run/version evidence and Staging timings. Final status: **PENDING_REVIEW**, never ACCEPTED. Do not start a later design task.
