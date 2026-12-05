# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`

Latest design reviewed: **AIP-D91** (`751b2921611ab33a700dd2a03648091cab3b4021`).

Status: **PENDING_REVIEW** — D91 B1 / AIP-STRAT-01A, Roadmap S1 (D90 ST01–ST04).

| Unit | Source / focused evidence | Exact CI and Staging | AUTO-9 round | Review boundary |
| --- | --- | --- | --- | --- |
| B1 / S1 | `0f574054adcca39b280868873214ac5f16e0efc5`; pure policy 11/11, genuine local Worker/D1/DO/Queue ST01–ST02 3/3, existing role API regressions 6/6; targeted ESLint, `git diff --check`, default build passed. | [Actions #47478804973](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47478804973), exact SHA; Lint/Fast 1152/1152, API 579 pass / 2 skipped / 0 fail, Browser 2/2, isolated Staging success, Production `deploy` skipped. Worker version `56ea0090-acef-4614-b424-6efb14b0624b`, source SHA matched. One Hosted room `528d8d98-7783-41ec-b06b-7e7737d7f4ff`: 81.6s, 15 observed revisions, epoch 1→2, 5 successor revisions, private isolation true; closed HTTP 200, runtime idle, pending/claimed Work 0, Lease inactive, alarm cleared. No D1 migration applied/pending. | Round 1: initial 1/1; repairs 0/4. | Awaiting independent Manager review. H1/B2 was not started under the current explicit task boundary; no acceptance is claimed. |

## Implemented scope

- Added public tactical priority only inside existing comparable hostile-target groups: vulnerable 1-HP targets for Attack/Duel, and equipped weapon threat for Dismantle/Steal. ROLE-01 remains first; equal scores retain pressure and stable tie ordering. Missing or malformed public facts neutralize the entire bucket.
- Facts are typed and derived from already-loaded living players; there are no extra database reads or viewer DTO fields. Effective Attack kind covers converted Attack, Serpent Spear and Borrowed Sword victim choice. Canonical legal candidates/execution, forced responses, privacy, physical-card conservation and runtime fences remain unchanged.
- Changed only `ai/role-target-policy.ts`, `ai/target-pressure.ts`, existing wiring in `app/api/rooms/route.ts`, focused regressions, and this Handover. No Roadmap, rules, UI, schema, scheduler, model, Hero pool, UX3 or performance changes.
- Lu Xun remains the independently reviewed D90 engineering PASS (`cbd025c3543439a2b70d2c9028561412ce08ac9b`, Actions #47453613672); not reimplemented.

## Evidence details and limits

- Pure tests retain 120-seed seat/controller rotation and add vulnerability, multi-target, equal-score fallback, weapon-range, unknown-fact, ROLE-01 and hidden-identity invariance cases.
- Genuine local Queue scenarios prove converted Attack chooses the 1-HP target despite higher pressure; Dismantle and Steal prefer public weapon threat; Borrowed Sword chooses a vulnerable legal victim while forced holder response remains canonical. They check target-card progression, physical conservation, privacy, pressure-marker behavior and replay.
- Hosted evidence is the one normal bounded smoke for this material SHA; no second smoke, performance benchmark, full match or phone acceptance was run. Smoke artifact: `15914539267`.
- Current explicit task boundary requires stopping at S1/PENDING_REVIEW and not starting H1. D91 otherwise orders B2/H1 after B1 is green; no H1 implementation is included here.
