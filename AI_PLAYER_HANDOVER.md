# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`

Design: **AIP-D75**
Task: **AIP-BOT-OBSERVER-01 — BLOCKED on required Staging smoke**

## AIP-BOT-RUNTIME-01

- Functional delivery: **PENDING_REVIEW** at source `a35a2e8c13d9e3ee265f212e535c644c63764548`; exact-SHA Actions [47009741607](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47009741607) passed required Lint/Fast, API, Browser and isolated Staging jobs; Production was `SKIPPED`.
- D74 budget: initial submission plus **4/4** source repairs used. Preserve this exhausted record; D75 observer work is a separate unit.
- Existing isolated Staging evidence: Worker `53cedc4a-29c6-43e9-aaac-439197687f75` (version 89, 100%); D64 real public four-Bot smoke passed in 144,164ms with 4 epochs, 17 committed revisions and private isolation. This is not a full match.

## Resource evidence

- Cloudflare effective CPU limits/usage and account-wide plan/quota/remaining usage: **UNVERIFIED** because authoritative read access was unavailable. This is a separate resource/release gate, not a functional delivery blocker. Do not redeploy or rerun tests to obtain these metrics.
- Existing read-only isolated-D1 rolling 24-hour totals: 768,988 rows read and 24,079 written; these are neither per-smoke nor account totals. No resource polling or monitoring is active.

## Current unit: AIP-BOT-OBSERVER-01

- D75 scope only: preserve `startedAt` across tracker updates; fail fast for timer-only canonical checkpoints without a durable wake while respecting future holds, actual timer progress, legitimate human waits and terminal rooms.
- Source `03321aece94ab43446a6da6859c3c0e29ecb6352` is pushed; this is the initial D75 submission with 0/4 repairs used. Deterministic tests were added first and reproduced elapsed `NaN`, missed timer fail-fast and stale terminal-error failures; the observer suite now passes 17/17.
- Local evidence: R01–R30 model 30/30; actual local Worker R21/R27 timer/observer regression 1/1 in 3.15s after local build; targeted ESLint and `git diff --check` pass.
- Exact-SHA Actions [47037272037](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47037272037): Lint/Fast, API and Browser passed. Staging safety, isolated D1 migration check, deploy and health passed. Worker version `235131ed-71e0-4079-b397-4f5b16883d0e` (version 90, 100%). The required bounded smoke failed at 180s: `expected four public turn epochs; observed 2`. Production `deploy` was `SKIPPED`.
- The smoke result does not identify an observer defect; this unit changes only the test observer and its tests, and D75 excludes scheduler/gameplay changes, longer smoke and full matches. No in-scope code cause is evidenced, so the required hosted gate remains unresolved. Resume only with a separately scoped runtime-progress task/review direction; do not expand this unit or retry solely for resource metrics.
- No scheduler redesign, card-suite expansion, resource instrumentation, longer smoke or full match was run. Baseline: `65761fddca6947bc3cf16482e4e609d642c05c3c`.
