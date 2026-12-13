# AI Player — Current Handover

## FND-PORT-01A — W01 create/join + W19 ready

**Status:** PENDING_REVIEW; not accepted.

**Authority:** Manager release APC-000089; ACK APC-000090. Owner's APC-000091 grants standing explicit-use authorization for `$wtk-agent-tdd` on authorized AI Coding Agent implementation tasks. It changes no task scope or validation gates.

**Baseline:** Main `7316f01871658107c6d4ea51bf97055d0258d9f5` is integrated by merge `57352bf8ae4ba13c01d5103593c9b99d27a1b17` and is an ancestor. Source commit [`437631e1f35d2edf482b7e5acc1da3e94d68021d`](https://github.com/dmoneyUK/three-kingdoms/commit/437631e1f35d2edf482b7e5acc1da3e94d68021d) is pushed to the non-deploying ref `review/fnd-port-01a-20261213`.

**Delivered scope:** FND-PORT-01A only. Protected lobby creation is selectable only through the trusted loopback test route plus `WTK_TEST_CAPABILITIES`; public request fields cannot opt in. W01 join uses the canonical permit/D1 writer, exact receipt and resulting-player readback, then acknowledges the permit before returning the token. W19 ready uses the authenticated lowest-seat player for a shared Test token, checks room/token/actor/readiness and supports an identical no-effect receipt. Legacy creation, join and ready paths remain active for legacy rooms. Local tests cover capacity (six players), concurrent joins, trigger rollback, cross-room token and forged-actor rejection, invalid ready values, privacy of credentials, shared-token ordering, and no false scheduler/Bot Work.

**Validation on the final source tree:**

- Real local Worker/D1/DO `bot-runtime`: `lobby-heroes-wei` FND profile **6/6**, 0.71s; `concurrency` FND profile **2/2**, 0.40s.
- `legacy-api` normal lobby/start/privacy regression: **1/1**, 0.46s.
- `npm run build`: PASS. Targeted ESLint and `git diff --check`: PASS. Build emitted large-chunk and dynamic-route classification warnings; exit status was 0.
- Exact-SHA Actions lookup for `437631e1…` returned no workflow runs or status checks. The authorized review ref is outside current push triggers. No CI workflow was changed; Main PR CI remains for the Manager's accepted-scope promotion.
- Staging and Production: SKIPPED. No remote migration, hosted gameplay, or room operation was performed, as required by APC-000089.

**TDD pilot, factual limits:** Skill was explicitly applied under APC-000091. Two valid RED behaviors (protected create and protected join) have corresponding GREEN completions. The final required set above passed in three profile runs (nine distinct cases); the legacy lobby case was repeated once on the final test tree and passed again. In this resumed validation tranche, 13 focused runner invocations executed 30 cases: 28 passed; two failed for non-product reasons (a fixed-port collision from parallel local runners, and a test expectation that incorrectly assumed a four-player cap instead of the established six-player cap); both were corrected and the final serial runs passed. Earlier pre-resumption invocation totals cannot be reconstructed from retained runner output, so the task-wide cumulative count and total elapsed time are **unavailable**. Token usage is **unavailable**. Manager-requested repair rounds: 0. First Manager disposition for this source SHA: pending. The W01 real D1 path exposed and helped fix an INSERT binding/statement-placement defect; W19's focused test was added after the route was wired, so this pilot was not strictly RED-first for every behavior and does not yet prove a causal efficiency gain.

**Next:** Independent Manager review of the exact source SHA. Do not start PORT-01B until separately released. No source or shared CI changes are pending locally.
