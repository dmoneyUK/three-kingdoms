# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Runtime candidate: `de7b039b2525e60c4e99710a1db34ddab900bb82` | Main sync: `5ab7d278fe31dc9b602667753f4742543044f224` | Design: D99–D99.4 / workflow: D97.

**Status: IN_PROGRESS.** D99 shared Bot successor fencing, durable completion diagnostics, and deterministic mixed Steal/Negation regressions are present in the runtime candidate. Main's latest shared-Staging policy creates a delivery conflict with the current AI workflow; do not trigger another material push until that conflict is resolved.

## Latest evidence

- Main was not an ancestor of the AI branch at task start. Its current change is documentation-only; the prepared merge adds the shared-Staging contract and GPP guide update while preserving AI runtime/design files. This sync commit must be verified and pushed before claiming current Main ancestry.
- Exact-SHA Actions [#1837](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47877341973) for `de7b039` passed Lint/Fast, API, and Browser. Staging deployed version `dd915a8f-725f-410d-9c57-f659cdb3e149`, but Hosted Smoke timed out at 170001 ms. Diagnostics showed the Bot still active; during cleanup the game advanced to a human action. The required authenticated `finished/finished` closure was not verified. Production was skipped and unchanged.
- D99 runtime regressions locally exercise the real Worker/D1/DO/Queue mixed Steal path through Negation, timer settlement, `target_card`, canonical choice, and later handoff; card conservation, exactly-once consumption, and privacy are asserted. The original uploaded incident's precise losing interleaving remains unproven.
- Latest Main policy `docs/WTK_SHARED_STAGING_CI.md` prohibits automated online Hosted Game Smoke and test-room cleanup, permitting local Browser Smoke and read-only Staging health/version checks. Current `.github/workflows/deploy.yml` still runs the Hosted Smoke and cleanup on AI material pushes. The policy assigns a unified AI/UX3 workflow transition to GPP; no replacement pipeline is released yet.

## Current task / next action

Complete D99 delivery without violating the latest Main deployment policy: first verify and push the documentation-only Main sync; then resume material delivery only after GPP releases the unified safe CI/CD path or the Owner explicitly resolves the workflow conflict. Preserve the failed Hosted result and unverified room disposition; do not rerun hosted game/cleanup or mark D99 accepted. Keep Production untouched and do not start B5 or UX3 work.
