# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Source: `c150dd577a35df9cbea36a4faf28ba5e70536bc0` (pushed) | Main ancestor: `d8c221b15cd800b8b4ab98a9fbd987f3204149d4` | Design: D99–D99.4 / workflow: D97.

**Status: IN_PROGRESS.** D99 shared Bot progression repair is active. This source fixes one proven `/complete` protocol rejection; CI #1834 is queued. No Staging result for this SHA yet. Production was not deployed or modified.

## Latest evidence

- Fetched Main and AI. `origin/main` is an ancestor of the AI tip; no Main sync conflict.
- Before-fix real local Worker/D1/DO/Queue R01: first Hero action committed, prior Work was consumed, exact successor Work was inserted, then `/complete` returned HTTP 400. DO stayed `running` and cleanup found one pending Work with no active lease.
- Safe persisted completion diagnostic isolated `successor_obligation_revision`: canonical Hero action revisions can exceed 256 characters because they join multiple state hashes. The DO parser rejected a valid descriptor before its serialized completion transition. The same limit was narrower than the existing Work-key parser. Fix aligns the internal obligation bound to 512 and records bounded validation codes without raw IDs, revisions, pending JSON or tokens.
- Local after-fix: R01 real automatic Queue successor **1/1**; D99-L06 mixed Steal → Bot Negation pass → timer → `target_card` canonical action **1/1** in 8.54s; D99-L01 Lightning timer race **1/1** in 8.41s; C07 local smoke **1/1**, 6 epochs / 15 revisions in 4.35s; Bot diagnostics **20/20**; targeted ESLint and `git diff --check` passed. D99-L06 checked single card transfer, root Steal discard, exact Work consumption, physical-card conservation, privacy, and authenticated diagnostic evidence.
- Exact-SHA [Actions #1833](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47865246068) on pre-fix `a377c2e` failed API; #1834 on `c150dd5` is queued. Staging and Production for #1833 were skipped; no deployment has been attempted for this fix.

## Current task / next action

Continue D99.1–D99.4 WP1→WP5: validate exact-SHA #1834, diagnose and repair remaining API/runtime failures, complete deterministic completion/intent boundary coverage and shared classifier/work-insertion invariants, then run required local suites and normal isolated Staging smoke/closure. Keep the Owner’s incident and any not-yet-reproduced branch explicitly open. No B5, UX3 edits, new infrastructure/schema, full match, or Production work.
