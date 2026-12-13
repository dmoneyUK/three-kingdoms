# AI Player — Current Handover

## FND-PORT-01A — APC-000096 privacy correction

**Status:** PENDING_REVIEW / NOT_ACCEPTED. Stop for independent Manager review; do not start PORT-01B.

**Authority:** Existing PORT-01A release APC-000089; review corrections APC-000093 and APC-000096; privacy finding following APC-000098 ACKed as APC-000099. Owner's standing explicit-use authorization for `$wtk-agent-tdd` applies. No new task or allowance was created.

**Baseline and delivery:** Review-ref baseline `f62d7be3d7b5b4da545a198eda22dbee852d9cf0`. Runtime and APC-000096 corrections: [`19f558145b3cc69706c62916620b2f87659d4eb3`](https://github.com/dmoneyUK/three-kingdoms/commit/19f558145b3cc69706c62916620b2f87659d4eb3). Final privacy-safe test correction: [`512322cfa5605196fe9f1867c3c781c09a7c44e0`](https://github.com/dmoneyUK/three-kingdoms/commit/512322cfa5605196fe9f1867c3c781c09a7c44e0). Both are intended only for `review/fnd-port-01a-20261213`.

**Delivered scope:**

- All seven protected W01/W19 API cases run in the existing `bot-runtime` profile during normal `npm run test:api`; legacy regressions remain in the binding-free `legacy-api` profile. No workflow, shard, profile binding, or scenario was changed or removed.
- Join and readiness use the existing legacy path only after a fresh D1 query confirms `write_protocol=0` and no canonical control row. Otherwise they retain canonical snapshot validation and fail closed. Regressions cover oversized 7/8-player legacy join rejection (409), readiness success, and 400/403 parity.
- The W01 normalized permit intent binds the private `tokenHash`; a same-permit/different-hash replay is rejected.
- Protected API failure diagnostics in both in-scope test files now contain HTTP status values only. Tests prove bearer-token, token-hash, intent-digest and card-ID markers cannot enter those diagnostics. Credential-field projection checks are structural and do not serialize response bodies. Assertions and scenario coverage remain intact.

**Validation:**

- On runtime source SHA `19f558145b3cc69706c62916620b2f87659d4eb3`: `npm run build` passed; focused real local Worker/D1/DO/Queue tests passed legacy **4/4** and protected **7/7**; full `npm run test:api` passed **660 total / 656 pass / 0 fail / 4 existing skips** in 317.39s; `NODE_OPTIONS=--max-old-space-size=3072 npm run test:fast` passed **1395/1395** in 99.88s; targeted ESLint, syntax and diff checks passed.
- On final test-only source SHA `512322cfa5605196fe9f1867c3c781c09a7c44e0`: the focused real local bot-runtime Worker/D1/DO/Queue profile passed **9/9**, including both privacy regressions and all seven protected API scenarios. Targeted ESLint, both `node --check` calls, `git diff --check`, and a source scan found **0** raw response serializations in protected assertion diagnostics.
- TDD RED evidence for the privacy finding: one focused test failed because its diagnostic serialized the synthetic response; failure output was only `true !== false` and did not print marker values. GREEN evidence: two subsequent focused runs passed 9/9 each (one behavior-preserving structural-check cleanup between them). Focused runner wall times were approximately 4.6s RED, 5.4s and 5.5s GREEN. GitHub Actions were not run for this local-only review-ref correction. Staging, Production, hosted gameplay and room operations were skipped.

**TDD pilot measures:** This privacy correction had **1 valid RED cycle**, **2 GREEN runs**, **3 focused invocations**, and **19 test-case executions** (18 pass, 1 fail, 0 skipped). The prior full API/Fast/build results are from runtime source SHA `19f558...`; those suites were not rerun after the final test-only commit. Total task time and token usage are unavailable. Manager review dispositions: APC-000093 and APC-000096 requested same-task corrections; the first disposition for `19f558...` was CHANGES_REQUESTED for unsafe diagnostics. The final source SHA remains pending review; no efficiency gain is claimed.

**Review request:** Independently review final source SHA `512322cfa5605196fe9f1867c3c781c09a7c44e0` and its focused privacy proof. No CI/workflow changes, promotion-PR edits, deployment, or successor work occurred.
