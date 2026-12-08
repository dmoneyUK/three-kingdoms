# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

Main baseline: `2bedbc8acbb859cd48eb331800a6110ff1e662ff` (verified ancestor through sync commit `e09d23c7b21db1c360c2d236618fa44609c32cf5`)
Design/Roadmap/Workflow reviewed: D100 / R20 / AUTO-9

**Status: IN_PROGRESS.** D100-A/B/C implementation and focused local validation are complete. Source is not yet committed or pushed; exact-SHA GitHub CI/CD and read-only Staging version/health verification remain. Production, automated Hosted gameplay, and room cleanup have not been run.

## D100 delivery scope

- D100-A keeps one v2 ticket through at most three actual send attempts, distinguishes accepted/rejected/unknown, preserves the issued watchdog across mutation completion/expiry, retains a same-ticket 60-second final claim grace, and then emits typed `queue_claim/claim_timeout` evidence. Queue receipt, claim disposition, ACK/retry, and timeout diagnostics are sanitized and bounded.
- D100-B always sends an owned mandatory Borrowed Sword `choose_target` continuation through the canonical handler. It uses `{}` for an empty target list and stable legal-seat fallback only when role policy excludes every forced target. Normal permitted targets retain latest role-policy revalidation; voluntary role policy is unchanged.
- D100-C exercises real local Worker/D1/DO/Queue flow in 1-human/3-Bot games: Negation pass and timer expiry, held post-Negation ticket, bounded same-ticket republish/final grace, exact ticket claim, canonical target choice, holder Attack and decline, replay/idempotency, source handoff, card conservation, and a normal-paced profile. The broker cause from the historical device trace remains unknown.

## Focused validation

- Durable Object state, diagnostics and runtime-timing tests: **90/90 passed**; includes 59 state cases and D100 typed `claim_timeout` / `queue_send_unknown` reader coverage.
- D100 mixed game, fast profile: **1/1 passed** (9.29 s); normal-paced profile: **1/1 passed** (33.59 s). Both include human Negation pass and expiry; one holder Attack followed by human response, and one holder decline/weapon transfer.
- Existing Borrowed Sword stale/replaced Weapon and no-provider canonical fallback regression: **1/1 passed** (0.73 s). D98 Harvest, D99-L06 Steal, and existing D90/holder Borrowed Sword cases also passed during focused validation.
- Targeted ESLint, `node --check`, and `git diff --check`: passed.

## Remaining task

Commit and push the validated D100 source/tests to `feature/smart-bot-player`; inspect all Jobs for the exact source SHA, let the existing AI Staging workflow deploy if its safety gates pass, and verify only the read-only Staging version/health evidence. Production must remain untouched; do not run Hosted gameplay or cleanup. Record exact CI/deployment evidence here and set **PENDING_REVIEW** for Manager review and Owner device acceptance. B5–B20 order remains unchanged; do not begin B5 before those D100 acceptance gates.
