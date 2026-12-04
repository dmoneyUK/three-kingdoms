# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D83 / D82** (`20d0f039e4fba8353a2686d450765eceaa87eca4`)
Task: **AIP-TEST-LIFECYCLE-01 + Hero latency correction — IN_PROGRESS**

## Delivery state

- Initial complete source submission: `01852e86d44076e1b4809c28a90681ed019511c4`. Exact-SHA Actions [47343781631](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47343781631): Lint/Fast, API and Browser passed; isolated Staging build/deploy/health passed; Hosted Smoke failed; Production `deploy` skipped.
- Repair 1/4: `08afe6a8393c1d2728b0c57edcd53da45ed806aa`, Actions [47349694017](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47349694017). Lint/Build passed; Fast failed only L13 because its exact cleanup assertion omitted the new `httpStatus:503` and `transportTimedOut:false` fields (1139/1140 Fast tests passed). API and Browser passed. Staging and Production were `skipped`. **Three repairs remained after this SHA**.
- Repair 2/4: `b8888a2e80a40d478ac2e7946b7ae4473b076031`, Actions [47350445507](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47350445507): Lint/Fast, API and Browser passed; Staging failed only because its exact-version timing tail captured 0 events instead of four Hero selections; Production `deploy` was `skipped`. Focused L13 harness tests passed 2/2. **Two repairs remained at this failure; repair 3 is now in progress**.
- Staging version: `f6fc2b81-5cdb-453d-b3ea-8ca3fc66de75`, exact source `b8888a2e80a40d478ac2e7946b7ae4473b076031`; smoke room `67980afb-e687-4417-8b3a-f3fdca8d6527`. The real smoke completed four Hero choices, epoch 1→2 handoff, successor proof and 15 observed revisions; it closed at 120.031s. Closure HTTP 200, `runtimeIdle=true`, pending/claimed work 0, lease inactive, alarm cleared. This was a successful progression/closure run but the required stage-timing gate failed.
- Actual Staging wall timing: setup/start **13,456 ms**, start request **2,959 ms**, first play **41,880 ms**, first handoff **75,367 ms**, successor proof **84,044 ms**. Observer request n=74: P50/P95/P99/Max **1,182/1,282/1,439/1,439 ms**. No Staging per-Hero or Worker/D1/Queue stage distribution was captured (`eventCount=0`), so those remain unavailable; none of these wall measurements are CPU.
- Repair 3/4: `da7bb8ed5c239fe5a3d9ded9394f09d0091c1ec5`; exact-SHA Actions [47354528590](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47354528590) is running. It routes only bounded timing records through `console.log`, preserving diagnostic sink level, allowlisting, deduplication and caps. Focused diagnostics tests passed **11/11**; targeted ESLint and `git diff --check` passed. **One repair remains**.

## Verified work and evidence

- D81 T16/T17 late-writer fences remain unchanged. No game rules, normal pacing, Worker scheduler, Queue, Durable Object, migration, binding or production path changed in D83.
- Deterministic server-owned four-Bot Hosted fixture, fixed 1,000 ms Hero delay, privacy-safe wall-time stage events and narrow same-room nested identity reuse are in the initial source commit.
- Local J01–J07/P01–P06 evidence from the initial source: focused **78/78**, actual Worker/D1/DO/Queue runtime **36/36**, unchanged Card Scenarios **33/33**, Test Mode API **3/3**, targeted lint/build/diff passed. The current correction reran the real local Worker/D1/DO/Queue D83 smoke twice: **25.505s / 25.434s**, both 15 revisions with real handoff/successor proof and verified HTTP-200 automatic closure, runtime idle, zero work/lease. Start-to-play **4.390s / 4.373s**, handoff **10.602s / 12.466s**, successor proof **11.695s / 13.551s**.
- Local Hero selection measurements from the latest two runs (Worker/D1/Queue wall ms, not CPU): exactly **1,000 ms** intentional delay; create-to-canonical write P50/P95/P99/Max **1,040/1,057/1,057/1,057**. Route reads **2/2/2/2**, canonical write **1/2/2/2**, dispatch **24/28/31/31**, beginMatch **3/6/6/6**, next schedule **1/2/10/10**, D1 claim **2/4/4/4**, Queue send **3/5/6/6**, send-to-receive wait **2/3/3/3**, alarm lateness **3/4/4/4**. Cached nested identity **0/0/0/0 ms**, zero extra identity reads. These are local wall times, not Staging/CPU evidence.

## Staging failure and room containment

- Hosted Smoke failed at **94.3s** after a genuine first turn handoff. At failure: room still `playing` in `draw`, public epoch 2, 11 revisions, successor play not observed; an eligible Bot had matching `pending` work due about 11.1s earlier, runtime `running`/durable with no `lastError`. This establishes a real missed progression checkpoint, but not its cause.
- Hosted observer request wall time: **1,150/1,277/1,456/1,456 ms** P50/P95/P99/Max (58 samples); start request **2,740 ms**; setup/start **12,719 ms**; first play **47,311 ms**; first handoff **81,828 ms**. The deployed failure artifact lacked the Worker/D1/Queue per-stage timing summary, so that Staging breakdown is **unavailable**, not inferred as CPU or database latency.
- Smoke cleanup initially returned `unverified`. A bounded, read-only query against the generated AI Staging binding (`three-kingdoms-ai-staging-db`, ID `62616495-59ea-4a9c-b669-2d3267a83cab`) later confirmed this exact room `finished`, one lifecycle-stop audit marker, 8 `consumed` + 1 `stale` work rows, no pending/claimed work, scheduler lease `0`. Query reported 0 rows written. This does **not** independently expose the DO alarm bit; no claim is made that the original HTTP cleanup response verified `runtimeIdle/alarmCleared`.

## Current repair and next action

- Repair 1 preserves the allowlisted timing summary on pass/failure, emits a bounded typed observer failure trace, records exact cleanup HTTP/timeout status, and stores only sanitized room/phase/timing/closure data. Fixed 180/210-second bounds and cleanup behavior are unchanged.
- Focused evidence before repair 1 push: hosted-evidence + timing tests **7/7**; runtime **36/36**; two-run normal-paced smoke **1/1 test (both rooms passed)**; targeted ESLint, `node --check` and diff check passed. Repair 2's lifecycle harness tests pass **2/2**, targeted ESLint and diff check pass.
- Next: inspect every required job on exact SHA `da7bb8ed5c239fe5a3d9ded9394f09d0091c1ec5`. If Staging completes, verify four measured real Hero selections, per-stage wall distributions, and automatic closure; if timing remains absent, use that run's evidence for repair 4. D83 PENDING_REVIEW remains blocked until the Staging timing gate passes. Production must remain **SKIPPED**; no later task starts.
