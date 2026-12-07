# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Source: `de7b039b2525e60c4e99710a1db34ddab900bb82` (pushed) | Main ancestor: `d8c221b15cd800b8b4ab98a9fbd987f3204149d4` | Design: D99–D99.4 / workflow: D97.

**Status: IN_PROGRESS.** Shared Bot successor reconciliation, completion diagnostics and mixed Negation-to-choice regressions are implemented. Exact-SHA Actions #1837 is queued; Staging has not run for this SHA. Production was not deployed or modified.

## Latest evidence

- Fetched `main` and `feature/smart-bot-player`; latest Main is already an ancestor of the AI branch, so no merge was needed.
- Real local Worker/D1/DO/Queue R01 proved the earlier `/complete` rejection: a canonical Hero revision exceeded the DO parser's 256-character limit although the prior Bot action and successor Work were valid. The parser now accepts the existing 512-character Work-key bound and persists a bounded validation reason.
- D99-L06 locally runs the real human + three-Bot Steal path through human Negation pass, Bot pass, timer settlement, exact `target_card` Work, canonical choice and following turn handoff. It checks Work consumed once, physical-card conservation, no private-data leak and distinct `opened` / `work_created` / DO completion diagnostics. D99-L01 and D99-L07–L12 cover timer races, Steal/Harvest/Burning Bridges successors, mutation expiry and lost finish acknowledgement.
- Local `test:bot:runtime`: **55 passed, 2 skipped, 0 failed**; `test:fast`: **1,332 passed, 0 failed**; `test:bot:cards`: **63 passed, 0 failed**. Full local lint: 0 errors, 32 warnings; changed-file ESLint and `git diff --check` passed.
- Exact-SHA Actions #1835 (`a5db015`) failed API on two incorrect expectations: the Luoshen fixture sampled ownership before Work insertion, and late final-Hero takeover correctly returns a fenced reconcile. Both assertions are corrected. Exact-SHA #1836 (`5621a732`) has Lint/Fast and Browser smoke passed; API remains in progress. Exact-SHA #1837 targets this source. Staging and Production have not run for these candidates.
- The Owner's uploaded Steal trace shows the same orphaned legal successor class, but its exact losing branch was not captured in the old server export. Keep incident-specific root-cause confidence and Owner retest open; the deterministic D99-L06 race is the current regression proof, not retrospective proof of that exact room.

## Current task / next action

Finish D99 WP1–WP5 delivery: inspect exact-SHA #1837 through API and isolated Staging deployment/Hosted smoke/room closure; repair any in-scope failure and rerun against the new SHA. Record actual version, smoke and closure evidence, then mark `PENDING_REVIEW` for independent review. Keep Production untouched; no B5, UX3 edits, schema/infrastructure changes, or full-match test.
