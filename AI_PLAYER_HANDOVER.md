# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Remote tip: `deaf14ce67857e54cd6e0cf70ba0476b2d54c60c` (docs-only) | Runtime candidate: `de7b039b2525e60c4e99710a1db34ddab900bb82` | Main baseline: `5ab7d278fe31dc9b602667753f4742543044f224` | Design: D99–D99.4 / workflow: D97.

**Status: IN_PROGRESS.** The latest Main is now an ancestor of the AI branch. D99 successor fencing, durable completion diagnostics, and deterministic mixed Steal/Negation regressions are present in the runtime candidate. Material delivery is held because the current AI workflow would execute online Hosted Game Smoke and cleanup, which Main's newer Owner policy prohibits.

## Latest evidence

- Sync commit `deaf14ce` merges latest Main while preserving AI runtime/design. `git merge-base --is-ancestor origin/main HEAD` passed. Its diff contains only Markdown files; `gh run list --commit deaf14ce...` returned no Actions runs, as expected for `paths-ignore: "**/*.md"`.
- Exact-SHA Actions [#1837](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47877341973) for runtime candidate `de7b039` passed Lint/Fast, API, and Browser. Staging deployed version `dd915a8f-725f-410d-9c57-f659cdb3e149`; Hosted Smoke timed out at 170001 ms and the authenticated `finished/finished` closure was not verified. Diagnostics showed the Bot still active; the game advanced to a human action during cleanup. Production was skipped and unchanged.
- D99 local regressions exercise the real Worker/D1/DO/Queue mixed Steal path through Negation, timer settlement, `target_card`, canonical choice, and later handoff; they assert card conservation, exactly-once consumption, and privacy. The uploaded incident's exact losing interleaving remains unproven.
- Main policy `docs/WTK_SHARED_STAGING_CI.md` prohibits automated online Hosted Smoke and test-room cleanup; only local Browser Smoke and read-only Staging health/version checks remain permitted. Current `.github/workflows/deploy.yml` still runs the prohibited online steps on AI material pushes. GPP must coordinate a unified AI/UX3 workflow transition; no replacement is released.
- This worktree retains uncommitted proposed smoke-harness/closure changes in `scripts/ai-staging-hosted-evidence.mjs`, `scripts/close-ai-staging-smoke-room.mjs`, `tests/ai-staging-cleanup.test.mjs`, `tests/ai-staging-hosted-evidence.test.mjs`, and `tests/api/four-bot-headless-integration.mjs`. Focused cleanup/evidence tests passed (24 and 5); targeted lint and syntax checks passed. These changes are local only and have no exact-SHA CI evidence.

## Current task / next action

Continue D99 delivery after the unified safe CI/CD path is released by GPP or the Owner explicitly resolves the conflict. Then deliver the retained focused fixes, run exact-SHA CI and only the policy-permitted read-only Staging checks. Preserve #1837 as failed; do not rerun Hosted Smoke or room cleanup, claim closure, mark D99 accepted, touch Production, or start B5/UX3 work.
