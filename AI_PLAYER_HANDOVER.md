# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D87** (`0a2df29134c8fd8dce77592a440a2397dc7bbaac`)
Current unit: **AIP-PLAY-06B — Huang Yueying, HY01–HY03** — **PENDING_REVIEW**.

## Owner direction and boundaries

On 2026-12-04, Owner authorized functional AI Player development to proceed independently from PERF-01 and historical LOG/OBS/RSP monitoring acceptance, using actual source, functional/security tests and exact-SHA CI evidence. Keep those issues open for their independent tracks; this does not accept prior tasks or waive canonical legality, privacy, replay/fencing, Staging isolation/closure, Production prohibition, Owner final acceptance, Track G or physical-device acceptance.

D86 source `4aa7774b754239a01778b945c992278d1567e524` passed Manager engineering review and exact Actions #47428900580; Staging single-smoke/closure evidence is recorded in D87. Owner acceptance remains unrecorded. No CPU/resource certification is inferred.

## Current scoped work

D87 identifies Huang Yueying as a concrete PLAY-06B gap: Cultivation and Wizardry already exist in canonical rules/trigger modules, but the Hero is excluded from genuine Bot offers and lacks current Queue/DO/Worker regression proof. Confirm source behavior and applicable PLAY predecessor evidence; then implement only:

- HY01: genuine Bot uses a legal Stratagem through real Queue progression; verify one physical move, two normal draws plus one Cultivation draw, one consumed Work, no duplicate draw/cards on replay, and private-view isolation.
- HY02: Wizardry permits a distance-two Steal through opaque `target_card` and legal Negation/continuation; ordinary Hero negative control remains out-of-range, with no Attack or Lu Xun restriction bypass.
- HY03: admit Huang Yueying to the ordinary mixed Bot safe offer pool only after HY01/HY02 pass; preserve unique offers and the fixed D83 Hosted roster.

Reuse existing runtime fixtures and canonical handlers. Do not add Hero-specific rules/routes, other Heroes, schema, frontend, UX3, full-match testing, extra performance/monitoring, or Production activity.

## Delivered source and evidence

- Source commit: `0ea3bc58c5021ea734e1be441e93841e485d395a` (`feat(ai): validate Huang Yueying bot play`), pushed to `feature/smart-bot-player`.
- Focused local validation: HY01–HY03 **4/4 passed**; existing Wizardry distance/Attack boundary regression **1/1 passed**; targeted ESLint and `git diff --check` passed. The focused API runner built the local Worker before execution.
- Exact-SHA [GitHub Actions #47445242223](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47445242223): Lint/Build/Fast passed (**1148/1148**); API passed (**570 discovered, 568 passed, 2 skipped, 0 failed**); Browser Smoke passed; AI Staging deploy/smoke passed; Production **SKIPPED**. The earlier local-only “persistent scheduler waits for a human Hero choice” Queue/role-update race did not reproduce in API CI or its Staging opt-out run.
- Isolated Worker `three-kingdoms-ai-staging`, exact source SHA above, deployment version `503e74d8-ec68-4392-9d2f-96f59114022d` (2026-12-04 23:24:57 UTC). One Hosted smoke completed in **97,474 ms**: 166 events, 15 observed revisions, epoch 1→2 with handoff and 7 successor revisions, private isolation true. It reached `playing/resolving`; no full match was run. Timing artifact measurements are Worker/D1/Queue wall time, **not CPU**.
- Smoke room closure verified in artifact `staging-headless-bot-smoke-evidence` (ID `15899897899`): HTTP 200, closed, runtime idle, zero pending/claimed work, inactive lease and cleared alarm. No further test or monitoring process remains active.
- HY03 preserves the prior 14 safe choices, adds only Huang Yueying, asserts disjoint offer slices/reservations and human-candidate exclusion, and keeps the D83 fixed smoke roster. Random selection was not forced to choose Huang; this uses D87's allowed source/membership fallback and is the remaining scoped limitation.

## Open independent gates and budget

- AIP-PERF-01 remains unresolved; CPU/account resource evidence is **UNVERIFIED**.
- AIP-LOG-02 / OBS-02 / RSP-01 retain their prior review statuses and missing historical persisted-log / correlated Hosted response evidence. No reimplementation or evidence claim is implied.
- New PLAY-06B submission round: initial `1/1` used; repairs `0/4` used. D86 round-3 history remains initial `1/1`, repairs `0/4`; do not reset or rewrite it.
- Engineering gates are complete. Await independent review; do not self-accept, start the next PLAY unit, or infer Owner phone/full-match acceptance.
