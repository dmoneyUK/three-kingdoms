# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`

Design: **AIP-D76**
Task: **AIP-BOT-OBSERVER-01 — PENDING_REVIEW**

## AIP-BOT-RUNTIME-01

- Functional delivery: **PENDING_REVIEW** at source `a35a2e8c13d9e3ee265f212e535c644c63764548`; exact-SHA Actions [47009741607](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47009741607) passed required Lint/Fast, API, Browser and isolated Staging jobs; Production was `SKIPPED`.
- D74 budget: initial submission plus **4/4** source repairs used. Preserve this exhausted record; D75 observer work is a separate unit.
- Existing isolated Staging evidence: Worker `53cedc4a-29c6-43e9-aaac-439197687f75` (version 89, 100%); D64 real public four-Bot smoke passed in 144,164ms with 4 epochs, 17 committed revisions and private isolation. This is not a full match.

## Resource evidence

- Cloudflare effective CPU limits/usage and account-wide plan/quota/remaining usage: **UNVERIFIED** because authoritative read access was unavailable. This is a separate resource/release gate, not a functional delivery blocker. Do not redeploy or rerun tests to obtain these metrics.
- Existing read-only isolated-D1 rolling 24-hour totals: 768,988 rows read and 24,079 written; these are neither per-smoke nor account totals. No resource polling or monitoring is active.

## Current unit: AIP-BOT-OBSERVER-01

- D76 continues D75's same unit. Design base `c9d8ebeddf839797afaf159aabb2f10fc2aeef95`; starting source `03321aece94ab43446a6da6859c3c0e29ecb6352`; delivered source `80fd9922207db9b612c0f1b065696e0d3f3fd734` (repair **1/4**, **3 remain**). D74 remains **4/4 used**.
- Exact-SHA Actions [47084245717](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47084245717) succeeded: Lint/Fast, API (**542/542**), Browser startup (**2/2**), isolated Staging; Production `deploy` **SKIPPED**. Staging safety checks, generated Worker/D1 verification, dry-run, isolated migration, no-pending-migration check, deploy and health all passed.
- Hosted D64 four-Bot smoke passed in **175,375ms**: four Heroes selected, entered `playing`/`draw`, **4 epochs**, **25 committed revisions**, private isolation true. Staging Worker version **91**, ID `663b2079-3d18-438d-b00d-8688bde91ea7`, 100%. No Cron or separate monitor was started; local diagnostic/test processes have exited. No Production operation occurred.
- Local D76 C01–C07 and extra C08/C09 passed in the real Worker/D1/DO/Queue runtime suite (**22/22**, 13.17s; C07 5.16s, 10 epochs/15 revisions). Observer/model/diagnostics/progress **64/64**; cards **33/33**, 8.03s; full Fast **943/943**, 47.81s after Build; Build and focused ESLint passed. Full local ESLint under Node 26.3 overflowed in unchanged `app/page.tsx:3143`; exact-SHA CI's full lint under pinned Node 22.13 passed. An initial Fast attempt followed the local Staging-fixture build; rerunning in CI's build-first order passed without source changes.
- Confirmed local defects: wrong Negation-window response wrapper caused `Invalid Bot response window`; nested mutation recomputed a shared-window Bot actor as null and lost CAS; mixed Test Mode hero selection falsely rejected a valid human wait. C05/C08/C09 reproduce and cover these paths. These defects are **not proven causes** of historical Staging Actions [47037272037](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47037272037), whose only diagnostic was “expected four public turn epochs; observed 2” and whose artifact lacked final room/revision/work trace. Historical cause remains unknown. Random C07 once showed a legal persisted discard timer during 10s; local-only test seed now makes C07 repeatable without changing Staging behavior or timing.
- D76 A–D complete; waiting for independent review. Cloudflare CPU/account usage remains **UNVERIFIED** as a separate resource gate; no resource polling, full match, Queue/DO/Scheduler redesign, or follow-up task started.
