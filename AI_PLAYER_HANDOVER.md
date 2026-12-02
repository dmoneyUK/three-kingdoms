# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`  
Design reviewed: **AIP-D70** (latest design also contains D71/D72; D72's separate scenario unit was not started) under **AIP-AUTO-8**
Task: **AIP-BOT-PROGRESS-01 — PENDING_REVIEW**

## D70 change and safety boundary

- Removed the automatic `--full-match` invocation from `.github/workflows/deploy.yml`.
- Retained `tests/api/four-bot-headless-integration.mjs --full-match` only as an explicit ad-hoc capability under D71; no full-match run was started in this delivery and no full-match process remains running.
- Required Hosted Smoke remains `timeout 210s ... --run`, with the script's 180-second internal deadline and early exit only after genuine progression checkpoints. No Cron, browser polling, Worker sleep, step-limit increase, direct D1 mutation, or Production deployment was added.

## Source and focused validation

- Current source SHA: `ccc7735bae89b835d1c1a645c701a50a6218665c` (pushed to `origin/feature/smart-bot-player`). Runtime source remains the previously delivered `cf88dab0b908957f0e4e26e8ea1f7df50d9d6c7e`; this D70 change is workflow/test-contract only.
- `node --test tests/ai-staging-workflow.test.mjs`: **2 passed, 0 failed**. The assertions require the bounded `--run` smoke and reject automatic `--full-match`.
- Worktree was clean before this handover update; no local Wrangler, smoke, scheduler, or diagnostic process remains.

## Exact CI/CD evidence

- GitHub Actions run [46927148844](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46927148844), exact head `ccc7735bae89b835d1c1a645c701a50a6218665c`: API `143625012585` **success**, Lint/Fast `143625013221` **success**, Browser `143625013419` **success**, Staging `143630224368` **failure**, Production `143630227583` **SKIPPED**.
- Staging safety checks, build, generated-target verification, dry-run, isolated D1 migration checks, Worker deployment and `/api/health` all passed. Deployment tag: `aip-staging-46927148844-1-ccc7735bae89b835d1c1a645c701a50a6218665c`; Worker version: `16d477bb-db82-4518-a07f-6c1076145487`.
- The bounded Smoke itself failed at its 180-second deadline: it observed only **3** turn epochs and ended in `phase=response`, `currentAction=target_card`; Bot 1 (`simayi`) was `thinking` while the other Bots were `waiting_for_human`. The sanitized log tail records the Burning Bridges negation window resolving for BOT 3, with no subsequent committed Bot handoff. This is a real hosted progression failure, not a full-match acceptance failure.

## Review state

The D70 full-match requirement is cancelled and is not a blocker. The required Hosted Smoke did not reach its genuine checkpoints on this exact run, so the task remains **PENDING_REVIEW** and is not marked accepted. No full-match rerun, D72 scenario implementation, or Production action was started.

Next bounded action: Reviewer/Planner to decide the separate hosted Smoke progression defect follow-up; do not restore a full-match gate.
