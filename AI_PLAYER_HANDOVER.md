# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D83 / D82** (`20d0f039e4fba8353a2686d450765eceaa87eca4`)
Task: **AIP-TEST-LIFECYCLE-01 + Hero latency correction — PENDING_REVIEW**

## Delivery

- Final source SHA: `c5380d0edcd29f28bff350ce0d62e13da8180458`.
- Exact-SHA [GitHub Actions run 47358379674](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47358379674): Lint/Fast, API, Browser, isolated Staging build/deploy/health and Hosted Smoke all passed. Production deploy was **SKIPPED**.
- Staging Worker version `996fb56d-94f7-43b1-9a6a-db54a45dcc83`; isolated smoke room `a02c324f-947a-4a8c-8eb5-5302bfe3bde1`. Four real Bots, private isolation passed, 16 revisions, two playing epochs, handoff and five successor revisions. This is the bounded smoke, not a full game.
- Automatic room closure verified: HTTP 200, no transport timeout, runtime idle, zero pending/claimed work, inactive lease, alarm cleared.
- Repairs: **4/4 used**. No repair budget remains. D81 late-writer SQL/database fences were retained.

## Validation and measured latency

- J01–J07 and P01–P06 focused tests: **78/78**; actual Worker/D1/DO/Queue runtime tests **36/36**; Card Scenarios **33/33**; Test Mode API **3/3**. After the final bounded tail-parser correction, timing/evidence tests **9/9**, targeted ESLint, script syntax checks and `git diff --check` passed.
- Two local real Worker/D1/DO/Queue fixed-fixture runs passed: **25.505s** and **25.434s**, each with 15 revisions, genuine handoff/successor proof and verified automatic closure. Intentional Hero delay was exactly **1,000 ms** in both runs.
- Staging Hero choice create-to-canonical-write, n=4: P50/P95/P99/Max **5,186/5,486/5,486/5,486 ms**. The separately measured start-to-first-play interval was **28,099 ms**, versus prior D82 runs of **35,171 / 43,360 / 41,424 ms**.
- Per-Hero stages, Staging wall time in ms (n=4 unless specified):

  | Stage | P50 | P95 | P99 | Max | Notes |
  |---|---:|---:|---:|---:|---|
  | Bot dispatch | 2,160 | 2,671 | 2,671 | 2,671 | |
  | Hero route reads | 281 | 308 | 308 | 308 | 2 reads per selection |
  | Canonical write | 136 | 140 | 140 | 140 | |
  | Nested auth cache | 0 | 0 | 0 | 0 | No extra identity reads |
  | Queue send | 201 | 210 | 210 | 210 | n=3 correlated samples |
  | Queue transport wait | 593 | 885 | 885 | 885 | n=3; one initial schedule lacked Hero correlation |
  | Observer requests | 835 | 885 | 1,031 | 1,031 | n=71 |

- Additional Staging stage distributions (wall ms): claim n=11 **78/175/175/175**; dispatch-end n=10 **3,391/3,901/3,901/3,901**; next-schedule n=10 **400/416/416/416**; queue-send-end n=11 **196/411/411/411**. Tail contained 103 timing events; 25 complete records, no incomplete or oversized records.
- These are elapsed wall-time measurements across Worker, D1 and Queue waits, **not Worker CPU**. CPU limit attribution and Cloudflare account resource certification remain **UNVERIFIED**.

## Residual risk and reviewer handoff

- Repair 3 previously observed a due `issued` runtime ticket without matching `bot_work`; its cause remains unproven. The final exact-SHA Staging run passed progression and closure, but does not explain that earlier intermittent stall. Review the captured evidence and decide whether additional targeted follow-up is needed.
- No production deployment, migration, normal game rule, scheduler, Queue/DO architecture or smoke timeout change was made in this task.
- **Next action:** independent Manager/Reviewer review of D83/D82 implementation and evidence. Do not mark ACCEPTED or start another task before review.
