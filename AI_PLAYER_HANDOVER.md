# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D79**
Task: **AIP-SYNC-04 — BLOCKED / MANAGER_REVIEW_REQUIRED**
Remote baseline: `c37dd1fcf4c3b0b385af9aa7f971c3fbb83dd3b6`
Local corrective source commit: `b1bcf9de9ccadd030def0f8df108608db1302aa4` (unpushed); current repair submissions: **0/4**.

## Implemented correction

- Added independent `local-sustained`, `hosted-integration`, and `full-match-ad-hoc` profiles. Existing callers and C07 retain the strict local four-epoch / 15-revision gate; full-match remains separate.
- Hosted completion now requires four real Bot seats and selected heroes, canonical play, a monotonic later playing epoch, two distinct successor revisions including play-phase progress, at least 15 observed revision correlations, privacy, no hard runtime/owner/overdue failure, and a durable next obligation (or terminal state after prior full proof). The 180-second smoke limit and bounded final diagnostic read remain enforced.
- Added H01–H09 deterministic cases, profile-selection coverage, phase/request timing, typed deadline evidence, and transition deduplication that excludes `elapsedMs` from identity while retaining the original timestamp.
- Changed files are limited to the four D79-approved test files. No gameplay, API, Worker, AI, Scheduler, Queue, DO, configuration, UX3, or workflow source changed.

## Local validation

- Observer and H01–H09 suite: **33/33 passed**.
- Runtime integration suite: **22/22 passed**, including C01–C09 and C07’s four-epoch / 15-revision checkpoint.
- Card scenario suite: **33/33 passed**, including R28’s >12 canonical actions.
- Staging-workflow contract tests: **2/2 passed**; targeted ESLint, both changed integration-file `node --check` checks, and `git diff --check` passed. Runtime/card runners exercised their required local builds.
- Separate normal-pacing local Hosted Integration Smoke: **PASS in 37,143 ms**; four heroes, private isolation true, playing epoch 1 → handoff epoch 2, 17 distinct observed revisions (13 in play phase), two successor revisions, durable next obligation; 135 observer requests, wall min/median/max **11/24/46 ms**. This is local integration evidence, not Cloudflare CPU evidence.
- An earlier attempt inside the accelerated API harness failed `invalid_completion`; that harness forces fast test pacing. The isolated normal-pacing local Worker/D1/Queue/DO run above passed. No production runtime change was made.

## Staging safety gate and delivery state

Before any new cloud run, the single D79-authorized read-only query inspected exact prior Smoke room `ce0b5a2d-0f0c-4f42-9d30-ce92542e380d` at **2026-12-03 14:34:55 UTC**: `playing`, phase `play`, epoch **21**, last activity **14:34:32 UTC**; aggregate work was **126 consumed / 18 stale**, with no pending or claimed work; action budget **144/400** and lease until **14:35:30.036 UTC**. The result was **291 rows read, 0 written, no database change**. No private payload was selected. This established that the prior room was active at the check; no later state is claimed.

D79 prohibits an overlapping Hosted Smoke while the known room is active and provides no authorized room-cancellation path. The feature-branch push starts the normal deploy/Hosted Smoke workflow, so no corrective push, CI run, or redeployment was started. The previous D78 Actions run **47121106347** remains the old-baseline failure; it is not evidence for this source. Production was not deployed or modified. No further D1 reads, monitoring, wake, or cleanup action was performed. Cloudflare CPU/account usage remains **UNVERIFIED**.

## Resume point

Keep this task and the local correction. Manager must resolve the D79 old-room safety condition before the normal feature-branch CI/CD push can safely run. Then push this correction once, verify exact-SHA Fast/API/Browser and isolated Staging Hosted Smoke, Production `SKIPPED`, and update this handover. Do not start W4, GET-02, AI gameplay, full-match, or another task. Do not mark `PENDING_REVIEW` until the required gates pass.
