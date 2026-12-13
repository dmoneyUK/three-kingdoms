# AI Player — Current Handover

## FND-BASE-01C — ACCEPTED_FOR_MAIN

**Authority:** APC-000080, acknowledged in APC-000081. Implemented against AI Design F1.12 / F1.10.1 §17 and the `FND-BASE-01C` leaf in `docs/AI_PLAYER_FND_ROLLING_BASE_PORTS_01_02.md`.

**Baseline and delivery:** latest Main `a294c60369b8b43c8a2fb365b6b64f2a3a70a2bf` is an ancestor through safe merge `9df5009fb63a038cf827fdf81ba61f32d6f1fdec`. Reviewed TDD candidate `5f9fe0187c59e56b55549b21ab5bdcffba0e47b9` is integrated by `8e1276f4ce06a5b50d9abb88630bc206bc9e0405`. Material source commit `c2b2310df877dfe35b07bfb59db566d41d195d87` is pushed to `feature/smart-bot-player` and was accepted for Main by Manager in APC-000086. Exact-SHA Actions are green. Accepted-scope PR creation and Main integration remain pending.

**Implementation and boundary:** the existing `BotProgressAlarm` DO owns the strict typed `canonical-f1-v1` record and coalesced single Alarm. The private init/latch, allocate/prearm/register/readback, reconcile/seal, narrow lobby coverage/ACK/reclaim, bounded recovery and generation-fence paths are integrated. The only added HTTP test seam is gated by `WTK_TEST_CAPABILITIES=1`. No second DO/namespace, Queue continuation, protected activation, schema or migration file, public route, shared CI/CD edit, hosted game or room operation was added. Existing D01–D06 proof is reused, not repeated.

**Local validation:**

- FND-BASE-01C real Worker/D1/DO/Queue: 7/7; API profile 0.50 s. The test runner built the current Worker successfully (6.385 s).
- D100-C real Worker/D1/DO/Queue: 1/1 in 9.70 s; build passed (6.307 s).
- D101-A real Worker/D1 regressions: 3/3 in 1.70 s.
- D100-A / D102-A1 unit regressions: 20/20 in 0.39 s.
- Targeted ESLint and `git diff --check`: pass.
- Full local Fast profile: 1,388/1,389 passed; the unrelated `tests/ux3-public-journey-runtime.test.mjs` process exhausted Node 26.3.0's ~1.65 GB heap. Its isolated rerun passed 10/11 before the same OOM. No UX3 files were changed. Exact-SHA GitHub Fast passed in full.

**Exact-SHA Actions:** [Run 49139953533, attempt 1](https://github.com/dmoneyUK/three-kingdoms/actions/runs/49139953533), head `c2b2310df877dfe35b07bfb59db566d41d195d87`, completed SUCCESS. API/Bot Runtime: 650 total, 646 pass, 4 skipped, 0 failed. Fast: 1,395/1,395. Local Browser Smoke, Staging target/config/dry-run safety, and Publish/Verify Shared Staging jobs all passed.

**Shared Staging:** formal migration ledger readback was canonical 17/17; migration result `NOOP`. The exact source was deployed once as Worker version `2f2d8592-a334-4453-8cfa-b8fe0ef4c723`; exact-version/100% traffic checks, read-only Health and homepage checks passed, and the version remained active afterward. Hosted game testing was `NOT_RUN_BY_POLICY`. Production was not deployed or changed.

**TDD pilot and test invocation accounting:** `$wtk-agent-tdd` was explicitly invoked once; the five reviewed skill files remain local to `.agents/skills/wtk-agent-tdd/`, with no global installation. Session records recover **21 task-focused test-runner invocations**: 18 FND-BASE-01C Worker/D1/DO/Queue invocations and three scoped regression invocations (D100-A/D102-A1 once, D100-C once, D101-A once). Within the 18 FND invocations, the pilot recorded seven RED observations and seven corresponding GREEN runs (14 invocations), one additional passing focused case run, a final passing seven-case suite (7/7), and two earlier test-runner failures caused by the local test route returning 404/HTML; those two are not counted as valid RED/GREEN cycles. The three scoped regressions passed 20/20, 1/1 and 3/3 respectively. One separate initial `npm run test:bot:runtime` command failed before the test runner started because the local build tool `vinext` was unavailable; this setup/tool failure is excluded from the 21 runner invocations. The prior Handover wording that one run result was unavailable and two setup/tool failures occurred is superseded by this transcript reconstruction; no result among the 21 counted runner invocations is marked unavailable. Broad local Fast and unrelated UX3 heap-test evidence remain separately described above and are not part of the focused count. Implementation and validation took about 74 minutes through the completed run; token usage is unavailable. Manager repair rounds: 0. First Manager disposition: **CHANGES_REQUESTED — APC-000083**, requiring only the invocation-accounting correction now completed; Manager accepted source `c2b2310df877dfe35b07bfb59db566d41d195d87` and the corrected Handover for Main under APC-000086.

**Successor gate:** PORT-01A is waiting until FND-BASE-01C is merged to Main and the Manager issues its release. PORT-01A has not started.

**Next:** Manager to prepare the accepted-scope PR and complete Main integration; no further Coding Agent implementation is authorized by this handover update.
