# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Main sync commit: `b7099522912442b3042e2f1a1c039ac92795197a` (docs-only) | D99 material SHA: `9bc05dae06f2c5f1d415205857c8848a25dcf25d` (runtime implementation rooted at `de7b039b`) | Main baseline: `1226923a3f751387f32e48a586fda8fed4b5e038` | Design: D99–D99.4 / workflow: D97 + STG-CI-01 R3.

**Status: PENDING_REVIEW.** D99 successor fencing, durable completion diagnostics, protected Work reconciliation, mutation-intent lifetime handling, and deterministic mixed-game concurrency regressions are delivered. Do not self-accept or start B5 before the independent stability review.

## Evidence

- Latest Main is an ancestor of the AI branch. Merge commit `b7099522` contains only Main documentation updates; shared AI/UX3 staging caller/template remains intact.
- Exact-SHA [Actions #47908788372](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47908788372), source `9bc05dae`, attempt 2: Lint/build/Fast, API/Bot Runtime, local Browser Smoke, Staging config/safety, and Shared Staging publish/read-only health/version all passed. API log confirms D99-L06 through L12 passed, including the real Steal→Negation→`target_card` race, timer-only supersession, Burning Bridges, Harvest, expiry fencing and lost-finish recovery.
- Earlier material attempts under the retired workflow remain failures: `a377c2eb` / [#478652](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47865246068), `c150dd57` / [#478720](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47872046928), `a5db0153` / [#478745](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47874543558), `5621a732` / [#478759](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47875931049), and `de7b039b` / #1837. They are not relabeled as passes. AUTO-9 history is retained; D97 has no submission cap, and this successful delivery is now handed to independent review.
- Sanitized release evidence: template `d881bddd3d4f0ee10babc055ffa8b43a20630fcc`; migration `NOOP` (canonical ledger); active-room preflight `CLEAR` (0); deployment/health `PASS`; Worker version `40765f24-8618-4444-ab3e-c584a9199d9e`, 100% traffic, final readback verified. `HOSTED_GAME_TEST=NOT_RUN_BY_POLICY`, not PASS. No Production operation.
- Historical [Actions #1837](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47877341973) remains failed: the old Hosted Smoke timed out and authenticated closure was not verified. R3 removes that online test/cleanup from the current gate; the historical result is preserved, not relabeled. The original uploaded incident's exact losing interleaving remains unproven; D99-L06 deterministically verifies the same successor-loss class.
- Residual risk from D99.3: process death after a late canonical commit and before the authenticated recovery callback is not made absolutely live without an atomic continuation/outbox marker; that schema change was explicitly excluded. Existing tests cover late-writer expiry and lost finish acknowledgement, not process death at that boundary.
- Five local-only, uncommitted edits remain in legacy Hosted smoke/evidence/cleanup helpers and `tests/api/four-bot-headless-integration.mjs`; they are excluded from the delivered SHA and current R3 pipeline. Do not use them as D99 runtime evidence.

## Current checkpoint

Independent Manager review of D99 source, tests and exact CI/Staging evidence. Owner device/product acceptance remains separate. Keep Production untouched; no Hosted game or room cleanup under R3; do not start B5 until stability review clears the checkpoint.
