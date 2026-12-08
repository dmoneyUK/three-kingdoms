# AI Player — Current Handover

Delivery branch: `feature/smart-bot-player`

Main baseline: `2bedbc8acbb859cd48eb331800a6110ff1e662ff` (verified ancestor through sync commit `e09d23c7b21db1c360c2d236618fa44609c32cf5`)
Design/Roadmap/Workflow reviewed: D100 / R20 / AUTO-9

**Status: PENDING_REVIEW.** D100-A/B/C source `39e990b8633487697d6e12fb3a4cc43fef45798a` is pushed to this branch. Exact-SHA Actions run [47976474801](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47976474801) passed lint/build/fast, API/Bot Runtime, browser smoke, and release-safety checks. Its publish job failed at the read-only preflight because one lobby/playing room was active. Per the Owner's subsequent direct Staging authorization, the exact D100 candidate was deployed with Wrangler after the AI-Staging target guard, canonical D1 check, and current-version baseline checks passed. Staging now serves source SHA `39e990b8633487697d6e12fb3a4cc43fef45798a` as Worker Version `1b746577-882e-4959-9dbd-d2599ed1944a` at 100% traffic; `/api/health` returned `ok: true`, the homepage was nonempty, and final version readback matched. The D1 ledger was already canonical 16/16; no migration was applied. This was a Staging-only deployment; Production, automated Hosted gameplay, and room cleanup were not run. GitHub Actions remains overall failed solely at the active-room publish preflight; the deployment was verified outside that failed job.

## D100 delivery scope

- D100-A keeps one v2 ticket through at most three actual send attempts, distinguishes accepted/rejected/unknown, preserves the issued watchdog across mutation completion/expiry, retains a same-ticket 60-second final claim grace, and then emits typed `queue_claim/claim_timeout` evidence. Queue receipt, claim disposition, ACK/retry, and timeout diagnostics are sanitized and bounded.
- D100-B always sends an owned mandatory Borrowed Sword `choose_target` continuation through the canonical handler. It uses `{}` for an empty target list and stable legal-seat fallback only when role policy excludes every forced target. Normal permitted targets retain latest role-policy revalidation; voluntary role policy is unchanged.
- D100-C exercises real local Worker/D1/DO/Queue flow in 1-human/3-Bot games: Negation pass and timer expiry, held post-Negation ticket, bounded same-ticket republish/final grace, exact ticket claim, canonical target choice, holder Attack and decline, replay/idempotency, source handoff, card conservation, and a normal-paced profile. The broker cause from the historical device trace remains unknown.

## Focused validation

- Durable Object state, diagnostics and runtime-timing tests: **90/90 passed**; includes 59 state cases and D100 typed `claim_timeout` / `queue_send_unknown` reader coverage.
- D100 mixed game, fast profile: **1/1 passed** (9.29 s); normal-paced profile: **1/1 passed** (33.59 s). Both include human Negation pass and expiry; one holder Attack followed by human response, and one holder decline/weapon transfer.
- Existing Borrowed Sword stale/replaced Weapon and no-provider canonical fallback regression: **1/1 passed** (0.73 s). D98 Harvest, D99-L06 Steal, and existing D90/holder Borrowed Sword cases also passed during focused validation.
- Targeted ESLint, `node --check`, and `git diff --check`: passed.

## Review / resume point

Manager: review D100-A/B/C and the exact local/CI/Staging evidence above. Owner: perform targeted iPhone acceptance of Borrowed Sword forced target selection through Negation/response and turn handoff on the deployed version. D100 is not accepted until the applicable review and device gate are complete. Do not begin B5 before those gates. B5–B20 order remains unchanged.
