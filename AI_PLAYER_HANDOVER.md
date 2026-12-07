# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Source: `d50243e06b4f20d9b11d7e0a4bf7673cfea66457` (pushed) | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design: D98 / delivery: D97.

**Status: IN_PROGRESS.** The Owner-reported mixed-game Bumper Harvest stall remains **OPEN / NOT REPRODUCED**. No production scheduler behavior has been changed.

## Latest evidence

- D98 adds sanitized Harvest/shared-continuation lifecycle records and a real Normal-mode 1-human + 3-Bot Worker/D1/DO/Queue regression. It races the human's legal Negation pass with both timer endpoints, exercises Lu Xun's mandatory choice, injects Queue-send and dispatch failures, verifies four unique picks, exact-once recovery, canonical handoff, card conservation, privacy, and authenticated diagnostics download.
- On `e7ec1fe669b4d378addbf48b0a6003742cb0eba0`, local fast and normal-pacing integration passed (1/1 each; 5.85s and 42.23s); targeted ESLint and diff checks passed. Queue retry republished the same generation and consumed once; Lu Xun's mandatory Harvest dispatch retried and canonically committed once. This proves those injected recovery paths, not the Owner's incident cause.
- Exact-SHA [Actions #47746302376](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47746302376) passed Lint/Fast, API and Browser and deployed isolated Staging version `d9c787a1-2241-434f-a031-d1710aadcf49`; Production was skipped. Hosted normal-game smoke stopped at its 150s internal cutoff with `game_audit_unavailable`. The authenticated export contained 235 records, 0 dropped. At capture, the canonical room was `playing/response`, Bot seat 1 had a claimed action work item and active lease, and the DO was `running` generation 29 with watchdog/alarm and no error. The last Harvest-unrelated record was a Burning Bridges choice `decision_evaluated/selected`. During normal idle-expiry cleanup, the revision changed and the room reached `finished/finished` (313.468s); this is evidence of later progress, not a reproduction of the reported Harvest stall.
- The follow-up test-tooling correction `d50243e` keeps every success/privacy/closure assertion, caches full audit reads by `actionRevision`, increases only the test driver's deadline to 170s under the existing 180s parent watchdog, and reports a deadline abort as a handoff deadline. Focused cleanup/smoke tests: **21/21**; targeted ESLint and `git diff --check` pass.
- Exact-SHA [Actions #47749883277](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47749883277) is in progress for `d50243e`; verify all jobs, the isolated Staging version, smoke evidence and authenticated room closure. Production must remain skipped.

## Current task / next action

Finish exact-SHA CI/CD for `d50243e`, repair any in-scope failures, and record the final Staging evidence. Keep the Owner's Harvest incident open until a Harvest-specific failure is reproduced and explained. Do not start B5 or deploy Production.
