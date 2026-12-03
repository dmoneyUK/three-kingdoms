# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`

Design: **AIP-D75**
Task: **AIP-BOT-OBSERVER-01 — IN_PROGRESS**

## AIP-BOT-RUNTIME-01

- Functional delivery: **PENDING_REVIEW** at source `a35a2e8c13d9e3ee265f212e535c644c63764548`; exact-SHA Actions [47009741607](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47009741607) passed required Lint/Fast, API, Browser and isolated Staging jobs; Production was `SKIPPED`.
- D74 budget: initial submission plus **4/4** source repairs used. Preserve this exhausted record; D75 observer work is a separate unit.
- Existing isolated Staging evidence: Worker `53cedc4a-29c6-43e9-aaac-439197687f75` (version 89, 100%); D64 real public four-Bot smoke passed in 144,164ms with 4 epochs, 17 committed revisions and private isolation. This is not a full match.

## Resource evidence

- Cloudflare effective CPU limits/usage and account-wide plan/quota/remaining usage: **UNVERIFIED** because authoritative read access was unavailable. This is a separate resource/release gate, not a functional delivery blocker. Do not redeploy or rerun tests to obtain these metrics.
- Existing read-only isolated-D1 rolling 24-hour totals: 768,988 rows read and 24,079 written; these are neither per-smoke nor account totals. No resource polling or monitoring is active.

## Current unit: AIP-BOT-OBSERVER-01

- D75 scope only: preserve `startedAt` across tracker updates; fail fast for timer-only canonical checkpoints without a durable wake while respecting future holds, actual timer progress, legitimate human waits and terminal rooms.
- Deterministic tests were added first and reproduced the elapsed `NaN`, missing timer fail-fast, and terminal stale-error failures; the focused observer suite now passes 17/17.
- Focused model validation: R01–R30 30/30 passed (`node --import tsx --test tests/bot-orchestrator-state.test.mjs`). Local isolated Worker R21/R27 timer/observer regression passed 1/1 in 3.15s after a local build; no remote deployment was used for that check. Targeted ESLint and `git diff --check` pass.
- Exact-SHA Actions and the normal isolated Staging smoke are pending the feature-branch source push; this workflow deploys Staging as CI, not to obtain resource metrics. Production is expected to be skipped and must be verified from the run.
- Baseline: `65761fddca6947bc3cf16482e4e609d642c05c3c`. No scheduler redesign, card-suite expansion, resource instrumentation, longer smoke or full match was run.
