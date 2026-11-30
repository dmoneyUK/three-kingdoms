# UX3 Handover

## Current task: UX3-HOTFIX-01 — D22.14-R6

- **Status:** One material correction commit pushed: `0fca0ce1baa4d34d1b0e5ee2e2c246db9ebaffed` (`[D22.14-R6] fix: align PAC with Console seam`). Its one full exact-SHA CI completed **FAILURE**; see the diagnosis ledger. STOP at the Manager checkpoint. W1 remains paused at FE-18B2.
- **Authority reviewed:** D22.14-R6 in `docs/UX3_DESIGN.md`, `docs/UX3_AGENT_WORKFLOW.md`, and `docs/UX3_DEBUGGING_SKILL.md` at `6327052a2d9b2bec8b013d725525646241b2aaad`.
- **Boundary:** no further correction, CI rerun, manual deployment or W1 work in this checkpoint. No local Browser run. Owner device check and Manager review remain pending.
- **Prior CI:** [run 46342047444](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46342047444), source `da9259b5467dd227676ffc0f0311410c80d4fe0f`: staging guard, Lint/Fast and API PASS; Browser Smoke 6 passed / 7 failed; deploy SKIPPED.

## R6 implementation and focused checks

The proven source inconsistency was in the PAC/Console seam: the provider bounded non-REVEAL layout at `table.bottom` while supplying the actual `console.top`; the solver clamped to its viewport and the shared consumer required the Console seam. The one production correction extends only that non-REVEAL viewport lower bound to `max(table.bottom, console.top)` and updates retained PAC validation for the measured positive gap. Solver, CSS, server, game behavior, workflow and W1 were not changed.

A mounted production provider→solver→consumer regression demonstrated red on the old source and green after the patch at scales 1/.96/1.08 and positive/zero/negative gap. Protected overlap and invalid Console/current-scene cases fail closed. Local mounted tests 5/5 PASS; TypeScript semantic binding scan 1/1 PASS; targeted ESLint, Browser spec `node --check`, and `git diff --check` PASS. These local checks do not establish real Browser recovery.

## UX3-DEBUG-01: exact-SHA CI diagnosis

Exact source SHA `0fca0ce1baa4d34d1b0e5ee2e2c246db9ebaffed`; [CI run 46385000335](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46385000335), workflow **UX3 CI only**, conclusion **failure**. Staging config guard PASS; Lint/Build/Fast PASS; API PASS; Browser Smoke **7 passed / 6 failed** after its configured retry; D17 `Deploy UX3 to shared Worker` **SKIPPED**. No deployment occurred. The six failures and their first divergence follow; fixture names, room IDs and private card identifiers are omitted.

| Case and first failed predicate | Classification and evidence | Not reached / recommended review |
| --- | --- | --- |
| Duel scaled reflow: spec:449 expected no PAC generation identity after safe reflow; observed a populated opaque identity. | **UNDETERMINED.** The test awaited `shared-safe-reflow`, then read identity after trace/geometry operations without atomically sampling the layout label, identity and geometry. Production's safe-reflow branch clears identity (`app/public-activity-chip.tsx:699-704`), while a committed shared generation sets it (`:642-650`); CI does not show which state owned the later read. | Observer reflow, target Attack, decline and End were NOT_REACHED. Manager should review a simultaneous PAC layout/identity, table status/phase/identity, primary identity/phase and table/Console/PAC geometry sample before deciding whether this is test timing or a product transition defect. |
| Attack/Dodge PAC generation: Browser-side `ReferenceError: phase is not defined` at spec:508. | **TEST_DEFECT.** `page.evaluate` receives only `{ eventId, cardId }` (spec:461-498) but reads free `phase` (spec:492-495). The coherent identity predicate never ran. Committed Attack rendering before the helper passed. | Later Dodge submission and settlement assertions were NOT_REACHED. Pass phase into the callback; retain the generation/privacy assertions. |
| DrawTwo/Negation PAC generation: same `ReferenceError` at spec:508. | **TEST_DEFECT**, same missing callback argument in the shared helper. | PAC predicate and subsequent pass/Negation-window resolution were NOT_REACHED. Fix the common test helper before drawing product conclusions about DrawTwo. |
| Retaliation observer H4: spec:1199 expected generic wording that named the taker as the card source; CI showed public narration describing the taker using Retaliation to obtain a Hand card from the actual source. | **TEST_DEFECT.** Expected text has mismatched wording and actor/source roles. Observed H4 contained no acquired card identity; this does not establish a privacy leak. | Observer private-projection/no-card-ID and reload checks were NOT_REACHED. Align the assertion with approved public narration and preserve all privacy assertions; no production copy change is indicated. |
| Retaliation first-paint release: spec:1266 synchronously read opacity immediately after removing test CSS; CI returned `0`. | **TEST_DEFECT (observation timing).** Production marks the result seen only from a visible animation-frame sample (`app/page.tsx:12073-12089`); the assertion ran before a post-release frame. | Visible recovery and exactly-once write assertions were NOT_REACHED. Poll an actually visible post-release frame, then retain the one-write check. No production lifecycle defect is established by this run. |
| Green Dragon Effect Frame: spec:1298 expected `CurrentAction.kind="play"`; actual was `"turn"`. | **TEST_DEFECT.** Ordinary play uses `turn` in `game/protocol.d.ts:18`; an existing real gameplay spec asserts `turn` at `tests/browser/hero-optional-triggers-real-gameplay.spec.mjs:97`. | Equipment, Attack/Dodge, Effect Frame, H4/clock and End were NOT_REACHED. Correct the discriminant expectation while keeping the `play_card` legality assertion. |

The real DrawTwo/PAC Browser gate was not evaluated because the shared test helper threw before checking its predicate. The run proves the local seam regression only, not real-browser DrawTwo recovery. Other seven Browser Smoke cases passed, including normal/scaled Equipment and the existing first-paint CSS recovery case.

## Stop point

The R6 allowance of one correction commit and one full CI is used. Manager independent source/CI review is required before any further work. No D17 deployment happened. Do not resume W1 without a separate Manager instruction. The required Handover-only update is a Markdown path, ignored by `ux3-ci.yml`; it will not trigger another CI run.
