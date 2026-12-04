# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`
Design reviewed: **AIP-D87** (`0a2df29134c8fd8dce77592a440a2397dc7bbaac`)
Current unit: **AIP-PLAY-06B — Huang Yueying, HY01–HY03** — Owner-authorized functional progression; **IN_PROGRESS**.

## Owner direction and boundaries

On 2026-12-04, Owner authorized functional AI Player development to proceed independently from PERF-01 and historical LOG/OBS/RSP monitoring acceptance, using actual source, functional/security tests and exact-SHA CI evidence. Keep those issues open for their independent tracks; this does not accept prior tasks or waive canonical legality, privacy, replay/fencing, Staging isolation/closure, Production prohibition, Owner final acceptance, Track G or physical-device acceptance.

D86 source `4aa7774b754239a01778b945c992278d1567e524` passed Manager engineering review and exact Actions #47428900580; Staging single-smoke/closure evidence is recorded in D87. Owner acceptance remains unrecorded. No CPU/resource certification is inferred.

## Current scoped work

D87 identifies Huang Yueying as a concrete PLAY-06B gap: Cultivation and Wizardry already exist in canonical rules/trigger modules, but the Hero is excluded from genuine Bot offers and lacks current Queue/DO/Worker regression proof. Confirm source behavior and applicable PLAY predecessor evidence; then implement only:

- HY01: genuine Bot uses a legal Stratagem through real Queue progression; verify one physical move, two normal draws plus one Cultivation draw, one consumed Work, no duplicate draw/cards on replay, and private-view isolation.
- HY02: Wizardry permits a distance-two Steal through opaque `target_card` and legal Negation/continuation; ordinary Hero negative control remains out-of-range, with no Attack or Lu Xun restriction bypass.
- HY03: admit Huang Yueying to the ordinary mixed Bot safe offer pool only after HY01/HY02 pass; preserve unique offers and the fixed D83 Hosted roster.

Reuse existing runtime fixtures and canonical handlers. Do not add Hero-specific rules/routes, other Heroes, schema, frontend, UX3, full-match testing, extra performance/monitoring, or Production activity. Run focused local regressions and targeted lint/diff checks, then exact-SHA CI and one bounded isolated Staging smoke with verified room closure; Production must be SKIPPED.

## Execution checkpoint

- Implemented the one-Hero safe-pool addition and HY01/HY02 actual Queue-ticket regressions. Local `GAME_TEST_NAME_PATTERN='HY0[123]' npm run test:bot:cards`: **4/4 passed**; existing Wizardry distance/Attack boundary regression: **1/1 passed**. Targeted ESLint (four changed source/test files) and `git diff --check` passed; the focused API runner built the local Worker before execution.
- HY03 asserts the prior 14 safe choices plus Huang Yueying, the source-level disjoint offer slicing/reservation and human exclusion, and the unchanged D83 fixed smoke roster. The random mixed-room fixture is not forced to select Huang; existing genuine-Bot assignment coverage checks candidates stay in the safe pool. This is the D87-allowed source/membership proof; deterministic Huang selection remains a stated limitation.
- Initial feature submission, exact-SHA Actions, Staging smoke and closure are **not yet run**. No Cloudflare resource was activated by local validation; Production remains prohibited.
- A prior targeted local run of the broader existing “persistent scheduler waits for a human Hero choice” scenario hit the known post-write Queue/role-mutation race (`bot_work` appeared before the test's post-start state adjustment). It predates these HY cases and was not altered; exact-SHA API CI will decide whether it reproduces there.

## Open independent gates and budget

- AIP-PERF-01 remains unresolved; CPU/account resource evidence is **UNVERIFIED**.
- AIP-LOG-02 / OBS-02 / RSP-01 retain their prior review statuses and missing historical persisted-log / correlated Hosted response evidence. No reimplementation or evidence claim is implied.
- New PLAY-06B submission round: initial `0/1` used; repairs `0/4` used. D86 round-3 history remains initial `1/1`, repairs `0/4`; do not reset or rewrite it.
- At green gates, report **PENDING_REVIEW** and stop for independent review; do not self-accept.
