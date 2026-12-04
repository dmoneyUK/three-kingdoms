# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`
Current design revision: **AIP-D84** (`1489ee3b56719a68c08633de6c2b43d73c0eaf06`)
Current executable unit: **AIP-HERO-FASTPATH-01 — APPROVED; implementation not started (session environment access blocker)**.

## Previous delivery / dependency evidence

- AIP-TEST-LIFECYCLE-01 + D83/D82 Hero latency correction remains PENDING_REVIEW; D84 records engineering PASS and explicitly releases the sole next unit without reopening the prior round. No Agent acceptance.
- Final material source `c5380d0edcd29f28bff350ce0d62e13da8180458`, exact [Actions run 47358379674](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47358379674). This session verified Lint/Fast, API, Browser and isolated Staging jobs succeeded; Production skipped. Prior round used 4/4 repairs and is closed.
- Actual [Staging job 145133817618](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47358379674/job/145133817618) log: source and Worker version `996fb56d-94f7-43b1-9a6a-db54a45dcc83`; smoke elapsed 88,758 ms, 16 observed revisions, 2 playing epochs, 5 successor revisions, private isolation true; HTTP 200 closure, runtime idle, zero pending/claimed work, inactive lease, alarm cleared. This is the prior bounded smoke, not a full match or current live-environment check.
- Baseline: hosted four Hero create-to-write samples P50/P95/P99/max 5,186/5,486/5,486/5,486 ms; start-response to first-playing 28,099 ms. Prior Agent reported local fixture 25.505/25.434 s and focused 78/78, runtime 36/36, card 33/33, Test Mode API 3/3. These are historical, not rerun this session; wall time is not CPU. Prior issued-ticket/no-matching-work observation remains unexplained; D84 F06 governs its bounded distinction. See [previous handover](https://github.com/dmoneyUK/three-kingdoms/blob/1489ee3b56719a68c08633de6c2b43d73c0eaf06/AI_PLAYER_HANDOVER.md) for complete baseline details.

## Current unit / exact resume

- D84 is the sole next authorized unit, not a new Agent-authored requirement. Read complete latest design and startup documents before implementation. D84 sections 1 A–E and 2 F01–F08 are authoritative.
- Initial submission **0/1**, repairs **0/4**; no material source change, local test, CI/CD submission or new Staging activation occurred in this session.
- Startup confirmed remote HEAD and previous exact-SHA CI/job logs via GitHub API. Read AGENTS.md, Agent workflow, Planner/Reviewer guide, prior Handover and current D84 contract. Full historical design (~539 KB) was not read end-to-end in this session; no implementation was attempted.
- Execution environment has Node/npm but no repository checkout/dependencies and direct GitHub clone/ls-remote fails DNS resolution. GitHub API access is available for reading and documentation, not a verified real local Worker/D1/DO/Queue runtime. Do not substitute untested API edits for the mandatory pre-push runtime tests. This is a session/environment blocker, not a project-wide design or code failure; D84 authorization remains APPROVED.
- Resume in a network-enabled coding workspace with Git access and project dependencies. Inspect local changes non-destructively, fetch latest AI ref, read all startup documents, and implement D84's shared canonical Hero helper / fenced direct Bot path and room-scoped timing with specified focused regressions, then complete actual normal-paced runtime runs before first material push. Keep playing dispatch, D80/D81 safeguards and deterministic fixture intact. Follow AUTO-9 exact-SHA CI/CD, closure and 0–4 repair loop. No production, paid services, full match or self-acceptance.
