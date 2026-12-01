# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`  
Design reviewed: **AIP-D55 / 2026-12-01**  
Task: **AIP-CD-STAGING-01 — IN_PROGRESS**

## Integrated delivery

The pinned `review/aip-perf-bot-02` candidate (`9e372edd71a52127849ff1939a6dff7fe8dd39a4`) is being merged normally into the D55 feature head (`5f794a77d66f40e4e5b8b925f4ff66545c3f8b78`) with both histories retained. Latest feature-owned AI design, workflow and planner/reviewer documents remain authoritative; UX3 source is not changed on its branch.

Before the first material push, this delivery applies the D54 safety corrections in the same functional merge:

- S1 binds D1 room evidence to the exact paused preflight target/run/attempt, checks the old version before activation, checks the owned version after capture, and separates stable opaque room identity from mutable state fingerprints. The supervised smoke monitor terminates its process tree on a guard failure.
- S2 enforces categorical artifact schemas, dynamic credential/canary redaction, and temporary-directory plus atomic publication; partial output is not published.
- S3 removes the caller-controlled authorization clock and requires the exact source SHA, GitHub run ID, run attempt, finite unexpired external grant, S1/S2, credential disposition and controlled access. The existing protected environment remains required.
- Review-branch push triggers are removed from normal CI routing; `main`, `ux-v2` and `feature/smart-bot-player` behavior is preserved. Production predicates are unchanged and Production is not authorized.

Focused local validation before commit: 36 lifecycle/S1/S2/reconnect tests passed; targeted ESLint passed; syntax checks and `git diff --check` passed. Full lint/build/fast/API/browser suites belong to GitHub Actions at the exact first-push SHA.

## Release boundary

No Cloudflare mutation has been performed by this delivery. The Staging job may perform only read-only preflight/build/dry-run until the protected exact-SHA/run/attempt grant and D54 operational evidence are present; a missing grant must fail closed/skip Hosted. Production remains **SKIPPED / forbidden**. No UX3 branch change, GET-02, PLAY, BOT-02 follow-up or unrelated feature work is authorized.

After the first push, record the exact merge SHA and Actions run/attempt here. If full CI is green and the protected grant is externally present, one bounded Hosted smoke may run (active <=14 minutes, total <=20 minutes) and must finish with owned-version containment/readback; otherwise record the precise blocked gate. Final state is `PENDING_REVIEW`; only Reviewer/Owner may accept.
