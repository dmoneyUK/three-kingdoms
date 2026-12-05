# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`

Design reviewed: **AIP-D89** (`7e0ad3fd60c26133bf98fc0cea72601af55edbff`); D89 is planning-only and leaves D88 as the sole executable unit.

Current unit: **AIP-PLAY-06B — Lu Xun, LX01–LX04** — **IN_PROGRESS**.

## Authority and prior delivery

D88 authorizes functional AIP-PLAY progression independently of PERF-01 and historical LOG/OBS/RSP monitoring acceptance. Those issues remain open for separate tracks. Canonical legality, privacy, replay/fencing, isolated Staging, Production prohibition, full-match/device gates and Owner final acceptance remain binding. D89 adds no broader execution permission or task change.

Huang Yueying HY01–HY03 is complete and independently reviewed **engineering PASS**. Source `0ea3bc58c5021ea734e1be441e93841e485d395a`, Actions #47445242223, isolated Staging deployment and room closure are recorded in the prior Handover commit `d176bb844d9688dfd6efb660b2ab4b5b42c95e62` and D88. Preserve this evidence; do not rerun or reimplement HY.

## LX progress

- Latest `origin/feature/smart-bot-player` was fetched and safely fast-forwarded from `75fe7679` to `7e0ad3fd`; new D89 content is planning-only. Unrelated main-checkout work remains untouched.
- Implemented LX01–LX03 genuine Bot runtime scenarios in `tests/api/bot-card-scenarios.test.mjs`; targeted local run passed **8/8** (LX01 blocked Steal/Overindulgence, equivalent legal target, Huang Wizardry boundary, legal Attack/Dismantle; LX02 single-Dodge Second Wind plus two-card negative; LX03 Negation/Dismantle continuation plus empty-hand negative). The physical-card assertion helper now includes cards held by canonical Pending. The resumed turn correctly remains `play-struck` after its Attack was used.
- Only after those cases passed, added `lu-xun` to the existing safe offer pool and updated the LX04 pool membership and dependent selection assertions in the three D88-permitted test files. LX04 source/membership regression passed **1/1**. This uses D87's permitted source/membership fallback plus existing mixed-selection assertions; random Lu Xun assignment is not forced. The fixed D83 Hosted roster is unchanged.
- Targeted ESLint on the route and three affected test files, three `node --check` commands, and `git diff --check` all passed.
- No runtime rule/skill/adapter changes, deployment, CI run, or Staging activation. No benchmark or full-game test run.

## Current scope and order

Implement only D88 LX01–LX04 using the existing canonical skills, Worker/D1/DO/Queue runtime, and test fixtures:

- LX01: genuine Bot target legality for Steal and Overindulgence against Lu Xun; prove allowed other-target controls and allowed Attack/Dismantle against Lu Xun; include Wizardry not bypassing Modesty.
- LX02: genuine Bot Attack against Lu Xun's single Dodge; verify private Second Wind, one new Work revision, exact draw/continuation/replay safety and a two-card no-trigger control.
- LX03: genuine Bot target-card Dismantle against Lu Xun's last hand card through legitimate Negation/pass and Second Wind continuation; verify exact zones, no duplicate replay and no phantom trigger on empty hand. A Bot must wait for any human action.
- LX04: only after LX01–LX03 pass, add `lu-xun` to the safe Bot offer pool; preserve the 15 prior entries including Huang Yueying, unique/disjoint offers, and the fixed D83 Hosted roster.

Allowed code/test changes are limited to `tests/api/bot-card-scenarios.test.mjs`, the existing safe-pool assertions in `tests/api/bot-scheduler.test.mjs` and `tests/api/free-budget-runtime-benchmark.test.mjs` (membership only), and the single `BOT_DEMO_SAFE_GENERAL_IDS` addition/comment in `app/api/rooms/route.ts` after LX01–LX03 pass. A narrowly necessary Bot-only adapter change in the existing route or `ai/trigger-selection.ts` is allowed only if a concrete focused test proves missing handling of canonical authority. Do not change shared rules/skills, hand-loss semantics, schema, UI, scheduler, lease, pacing, other Heroes or D83 roster.

Execution order: focused LX01–LX03 positive/negative runtime proof; minimum safe-pool product delta; relevant regression assertions; targeted lint and diff check; one material source commit/push; exact-SHA full Lint/Fast/API/Browser CI; one bounded normal-paced isolated Staging smoke and exact room closure. No extra performance/monitoring, UX3 sync, full match, live model or Production activity.

## Starting checkpoint and budget

- Current implementation base: `7e0ad3fd60c26133bf98fc0cea72601af55edbff`.
- LX submission round: initial material submission `0/1`; repairs `0/4`. Do not reset. No LX commit/push, CI, or Staging activation yet.
- AIP-PERF-01 CPU/resource evidence remains **UNVERIFIED**; historical LOG-02/OBS-02/RSP-01 evidence remains open for independent work. Finish this unit at **PENDING_REVIEW** for Manager and do not self-accept or start another Hero.
