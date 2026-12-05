# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`

Design reviewed: **AIP-D91**, remote baseline `751b2921611ab33a700dd2a03648091cab3b4021`.

Active delivery: **D91 B1 / AIP-STRAT-01A — Roadmap S1, ST01–ST04**. Status: **IN_PROGRESS**.

## Scope and implementation

- Implemented public tactical ranking only within existing comparable hostile target groups: 1-HP vulnerability for Attack/Duel and public equipped-weapon range for Dismantle/Steal. ROLE-01 stays first; equal tactical score falls through to recent pressure and stable tie ordering. Missing or malformed public facts neutralize the whole bucket.
- The route derives typed HP/weapon-range facts from already-loaded living player rows; no extra reads or viewer DTO fields. Effective Attack kind is used for converted Attack, Serpent Spear and Borrowed Sword victim choice. Canonical candidate generation/execution, forced responses, privacy, card conservation and runtime fences remain in force.
- Changed only `ai/role-target-policy.ts`, `ai/target-pressure.ts`, existing intent/projection wiring in `app/api/rooms/route.ts`, and focused policy/API regressions. No rules, UI, database/schema, scheduler, model, Hero pool, UX3 or Roadmap changes.
- Preserved reviewed Lu Xun delivery (`cbd025c3543439a2b70d2c9028561412ce08ac9b`, Actions #47453613672); no reimplementation.

## Local evidence

- `tests/ai-role-target-policy.test.mjs`: **11/11** passed, including the retained 120-seed seat/controller rotation and ST01–ST04 ranking/fallback checks.
- Genuine local Worker/D1/DO/Queue Bot scenarios (`AIP-D90 ST01 ST0[12]`): **3/3** passed: converted Attack vulnerability, Dismantle/Steal public weapon priority and Borrowed Sword discretionary victim choice with forced response unchanged, conservation/privacy/replay assertions.
- Existing targeted role-policy API regressions in `tests/api/bot-scheduler.test.mjs`: **6/6** passed (Loyalist, Rebel/Renegade, converted/Serpent/multi-target, pressure and converted Dodge).
- Targeted ESLint and `git diff --check` passed. `env -u CLOUDFLARE_ENV npm run build` passed. No performance benchmark or full-game run.
- Complete CI, Staging Hosted Smoke and room-closure evidence are **pending**; no deployment has been performed in this delivery yet.

## Submission and next checkpoint

- Starting code baseline after D91 document sync: `751b2921611ab33a700dd2a03648091cab3b4021`.
- D90 material round: initial submission pending (**0/1**), repairs **0/4**. No budget reset.
- Next: commit/push this complete S1 implementation, inspect exact-SHA normal CI and one isolated Staging Smoke, verify exact room closure and Production skipped, then record final evidence and set **PENDING_REVIEW**.
- This turn's explicit Owner instruction limits the delivery to S1 and says not to start H1. Although D91's batch manifest otherwise orders B2/H1 after a green B1, no H1 work is included in this delivery.
