# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

Main baseline: `2bedbc8acbb859cd48eb331800a6110ff1e662ff` (verified ancestor through sync commit `e09d23c7b21db1c360c2d236618fa44609c32cf5`)
Design/Roadmap/Workflow reviewed: D100 / R20 / AUTO-9

**Status: BLOCKED — Shared Staging safety preflight.** D100-A/B/C source and focused local validation are complete at `39e990b8633487697d6e12fb3a4cc43fef45798a`, pushed to this branch. Exact-SHA Actions run [47976474801](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47976474801): lint/build/fast, API/Bot Runtime, browser smoke, and release-safety checks passed. The publish job stopped before migration/deployment because its read-only preflight found **1 active lobby/playing room**. The check read only the count and did not inspect or alter room data. Staging version/health was not checked for this SHA; no deployment occurred. Production, automated Hosted gameplay, and room cleanup have not been run.

## D100 delivery scope

- D100-A keeps one v2 ticket through at most three actual send attempts, distinguishes accepted/rejected/unknown, preserves the issued watchdog across mutation completion/expiry, retains a same-ticket 60-second final claim grace, and then emits typed `queue_claim/claim_timeout` evidence. Queue receipt, claim disposition, ACK/retry, and timeout diagnostics are sanitized and bounded.
- D100-B always sends an owned mandatory Borrowed Sword `choose_target` continuation through the canonical handler. It uses `{}` for an empty target list and stable legal-seat fallback only when role policy excludes every forced target. Normal permitted targets retain latest role-policy revalidation; voluntary role policy is unchanged.
- D100-C exercises real local Worker/D1/DO/Queue flow in 1-human/3-Bot games: Negation pass and timer expiry, held post-Negation ticket, bounded same-ticket republish/final grace, exact ticket claim, canonical target choice, holder Attack and decline, replay/idempotency, source handoff, card conservation, and a normal-paced profile. The broker cause from the historical device trace remains unknown.

## Focused validation

- Durable Object state, diagnostics and runtime-timing tests: **90/90 passed**; includes 59 state cases and D100 typed `claim_timeout` / `queue_send_unknown` reader coverage.
- D100 mixed game, fast profile: **1/1 passed** (9.29 s); normal-paced profile: **1/1 passed** (33.59 s). Both include human Negation pass and expiry; one holder Attack followed by human response, and one holder decline/weapon transfer.
- Existing Borrowed Sword stale/replaced Weapon and no-provider canonical fallback regression: **1/1 passed** (0.73 s). D98 Harvest, D99-L06 Steal, and existing D90/holder Borrowed Sword cases also passed during focused validation.
- Targeted ESLint, `node --check`, and `git diff --check`: passed.

## Current task / resume point

After the active Shared Staging room is closed through the normal authorized game flow, rerun only the failed publish job for source SHA `39e990b8633487697d6e12fb3a4cc43fef45798a`. If its safety gates pass, verify the read-only deployed version and health. Do not identify, close, or clean rooms from this Agent task; do not run Hosted gameplay or touch Production. Then update this handoff with exact Staging evidence and submit D100 for Manager review and Owner affected-path device acceptance. D100 is not accepted yet. Keep B5–B20 order unchanged and do not begin B5 before those gates.
