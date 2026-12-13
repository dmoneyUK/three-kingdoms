# AI Player — Current Handover

## FND-PORT-01A — APC-000096 corrections

**Status:** PENDING_REVIEW / NOT_ACCEPTED. Stop here for independent Manager review; do not start PORT-01B.

**Authority:** Existing PORT-01A release APC-000089 and same-task review corrections APC-000093 and APC-000096; ACKs APC-000090, APC-000094 and APC-000097. The Owner's standing authorization for explicit use of `$wtk-agent-tdd` was applied. No new task or allowance was created.

**Baseline and delivery:** Review-ref base `f62d7be3d7b5b4da545a198eda22dbee852d9cf0`. Source and tests are in commit [`19f558145b3cc69706c62916620b2f87659d4eb3`](https://github.com/dmoneyUK/three-kingdoms/commit/19f558145b3cc69706c62916620b2f87659d4eb3), intended only for `review/fnd-port-01a-20261213`.

**Changes:**

- Registered all seven protected W01/W19 API cases only in the existing `bot-runtime` test profile, and added them to the existing bot-runtime stage of `npm run test:api`. The legacy profile retains its ordinary regression coverage and has no DO/Queue binding. No workflow, shard, profile binding, or scenario was removed or weakened.
- Join and readiness now use the original legacy path only after a fresh D1 check proves `write_protocol=0` and no canonical control row. Unproven, protected, or failed-probe cases still go through canonical snapshot validation and fail closed. Real oversized legacy-room regressions cover 7/8-player join rejection (409), ready success, and 400/403 error parity.
- W01 normalized intent now binds the private `tokenHash`; a deterministic permit-replay test proves another hash is rejected without printing either hash.

**Validation on source `19f558145b3cc69706c62916620b2f87659d4eb3`:**

- `npm run build`: PASS.
- Focused legacy profile: **4/4** passed. Focused protected profile with actual local Worker, D1, Durable Object and Queue: **7/7** passed.
- Full `npm run test:api`: **660 total, 656 passed, 0 failed, 4 existing skips**, 317.39s. This includes all seven protected API cases in the bot-runtime profile and both real-paced D95 regressions.
- `NODE_OPTIONS=--max-old-space-size=3072 npm run test:fast`: **1395/1395**, 0 failed/skipped, 99.88s. The initial default-heap run hit the existing unrelated `ux3-public-journey-runtime` worker OOM; the complete rerun passed with a 3GB Node heap.
- Targeted ESLint, `node --check tests/run-bot-runtime-tests.mjs`, and `git diff --check`: PASS.
- GitHub Actions were not run for this local proof; APC-000096 requests the complete local API result and the ref is non-deploying. Staging, Production, hosted gameplay and room operations: SKIPPED.

**TDD pilot evidence:** The three observed RED behaviors were oversized legacy join returning 503 instead of 409, oversized legacy ready returning 503 instead of success, and a W01 permit accepting a changed credential hash. The focused legacy and protected profiles and full suites above are the GREEN evidence. During diagnosis, the first full API attempt exposed that protected tests were being run without DO/Queue bindings; the registration/profile correction is included in this delivery. Exact aggregate focused-invocation count and token usage are unavailable from retained evidence; no efficiency gain is claimed. Manager review correction rounds for this task: two (APC-000093 and APC-000096).

**Review request:** Independently review exact source SHA `19f558145b3cc69706c62916620b2f87659d4eb3`, including the full local API evidence and legacy fail-closed routing. No PR, deployment, or successor task is started here.
