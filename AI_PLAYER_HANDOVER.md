# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`

Design: **AIP-D76**
Task: **AIP-BOT-OBSERVER-01 — IN_PROGRESS**

## AIP-BOT-RUNTIME-01

- Functional delivery: **PENDING_REVIEW** at source `a35a2e8c13d9e3ee265f212e535c644c63764548`; exact-SHA Actions [47009741607](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47009741607) passed required Lint/Fast, API, Browser and isolated Staging jobs; Production was `SKIPPED`.
- D74 budget: initial submission plus **4/4** source repairs used. Preserve this exhausted record; D75 observer work is a separate unit.
- Existing isolated Staging evidence: Worker `53cedc4a-29c6-43e9-aaac-439197687f75` (version 89, 100%); D64 real public four-Bot smoke passed in 144,164ms with 4 epochs, 17 committed revisions and private isolation. This is not a full match.

## Resource evidence

- Cloudflare effective CPU limits/usage and account-wide plan/quota/remaining usage: **UNVERIFIED** because authoritative read access was unavailable. This is a separate resource/release gate, not a functional delivery blocker. Do not redeploy or rerun tests to obtain these metrics.
- Existing read-only isolated-D1 rolling 24-hour totals: 768,988 rows read and 24,079 written; these are neither per-smoke nor account totals. No resource polling or monitoring is active.

## Current unit: AIP-BOT-OBSERVER-01

- D76 continues D75's same unit. Latest design-doc base: `c9d8ebeddf839797afaf159aabb2f10fc2aeef95`; source baseline: `03321aece94ab43446a6da6859c3c0e29ecb6352`.
- Budget: D75 initial submission at `03321aec` used. This complete D76 corrective source submission is repair **1/4** once pushed; **3 repair submissions remain**. Do not reset. D74 remains initial + 4/4 repairs used.
- Historical Staging failure is not causally established: Actions [47037272037](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47037272037) logged only `expected four public turn epochs; observed 2`; no final room/revision/work trace. Existing deployment artifact contains only deployment/version/health evidence and no unique room UUID. No D1 query or new Cloudflare run was made.
- Confirmed local defects: a Bot Negation-window candidate wrapper was passed as canonical `Pending` (`Invalid Bot response window`); the nested mutation then recomputed the shared-window actor as null and failed its CAS as stale. The real Queue C09 regression reproduced both and passes after correction. The real API suite also exposed a false DO `invalid_completion` when the four Bot hero-selection flow correctly reached a mixed-room human decision; C05 now verifies that canonical human wait remains idle. These are reproduced runtime defects, not established causes of the historical Staging incident.
- Historical Staging cause remains unknown: the only observed failure was two public epochs at 180s, with no room UUID or final work/revision trace. A local random-deck C07 run once reached 10 epochs/14 revisions at 10s while a persisted discard handoff deadline remained scheduled and automatic progress continued; this was a legal pending timer, not evidence of the historical failure. C07 is now repeatable with a seed enabled only by local `WTK_TEST_CAPABILITIES=1`; no Staging seed or product timing change.
- Local D76 regressions: C01–C07 pass in the real local Worker/D1/DO/Queue harness; C08/C09 additionally cover response-window actor projection/commit; existing runtime total **22/22, 13.17s** (C07 5.16s, 10 epochs/15 committed revisions). Existing Observer/model/diagnostics/progress suite **64/64**; card suite **33/33, 8.03s**; full Fast **943/943, 47.81s** after build-first, matching CI order. Build passed. Focused ESLint and `git diff --check` passed. Full local ESLint under Node 26.3 hit the known `react-hooks/rules-of-hooks` stack overflow in unchanged `app/page.tsx:3143`; CI pins Node 22.13 and remains the authoritative full lint result. The first local Fast attempt used the Staging config artifact left by the API harness; rebuilding the default config before Fast resolved it without source changes.
- No current Staging run or Production action has occurred. D76 A–D implementation and local gates are complete; this repair 1/4 source push, exact-SHA GitHub Actions and required isolated Staging smoke are pending. **3/4 repair submissions remain**; D74 remains **4/4 used**. No full match, architecture redesign, or resource polling.
