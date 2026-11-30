# UX3 Handover

## Current task: UX3-HOTFIX-01 — D22.14-R5

- **Status:** INCOMPLETE. The single R5 source correction is committed as [`da9259b5`](https://github.com/dmoneyUK/three-kingdoms/commit/da9259b5467dd227676ffc0f0311410c80d4fe0f) on `ux3`. Stop at this Manager checkpoint; no additional source correction or CI run is authorized by this task.
- **Exact-SHA CI:** [run 46342047444](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46342047444), SHA `da9259b5467dd227676ffc0f0311410c80d4fe0f`, completed **failure**. UX3 staging config guard, Lint/Build/Fast, and API passed. Browser Smoke failed (6 passed, 7 failed, including the configured Playwright retries). D17 deploy was **skipped**. No manual Cloudflare deployment or database migration occurred.
- **Focused local validation:** `tests/ux3-public-journey-runtime.test.mjs` 11/11 passed, including TypeScript semantic binding scan and mounted paint-fault hold/recovery. Browser spec `node --check` and `git diff --check` passed. Targeted ESLint passed with 0 errors and 6 React Hook dependency warnings. No local browser run was performed.

## R5 changes

- Shared layout retention now requires the unique live primary to match room, scope, interaction, viewer, event, card and phase; PAC does not keep stale shared identity across a generation change and can reflow independently only while the actual scene remains safe.
- Ordinary single-face full-size reveal retains authored 90×135 CSS dimensions while its position uses table-local coordinates. H4 and Effect Frame paint gates now require current-generation proof; ordinary diagnostics distinguish generation, shared-anchor, local-size and paint failures and record bounded client/local geometry, scale and target.
- Normal game flows are separate from the mounted H4 paint/identity fault matrix. Browser coverage maps 12 logical scenarios to their exact Browser or runtime test. Attack/Dodge gameplay assertions remain present; the positive PAC checks now compare the stable parked table, primary and PAC identities.

## Browser Smoke failures — first observed predicates

1. **Duel/PAC reflow** (`public-outcome-h4-render-real-gameplay.spec.mjs:570`): server response had `currentAction.kind=response`, but its `actorId` differed from the fixture's expected `room.players[1].id`; failed twice before UI/reflow assertions. Source versus seed/player-order assumption is unresolved.
2. **Attack/Dodge PAC coherence** (`:373`): after the real Attack reached PARKED, the table and primary shared identity attributes disagreed (`generation 20` versus `25`); failed twice. This is a live DOM generation mismatch; its cause is unresolved.
3. **DrawTwo/Negation** (`:427`): in the normal DrawTwo flow the primary was PARKED, table and primary shared generation 2, and no page error was recorded, but its H4 remained hidden at `PENDING_PLACEMENT` instead of `VISIBLE`; failed twice. The Negation continuation assertions were not reached.
4. **Scaled Equipment** (`:926`): 0.96 table scale, local/CSS 90×135 size checks and reveal-clock start passed; the trace assertion then found `firstPaint.target` undefined. Equipment slot arrival was not checked.
5. **Retaliation privacy/anonymity** (`:1049`): the target private result was visible and its persistent seen flag was `1`, but the test write interceptor recorded 0 matching writes and stopped before observer anonymity checks. This indicates an instrumentation mismatch; no privacy leak was observed.
6. **Retaliation hidden-first-paint fixture** (`:1119`): expected computed opacity `0`, received `1`; the injected CSS did not establish the hidden precondition, so this test did not verify withholding or recovery.
7. **Green Dragon Effect Frame** (`:1156`): before any action, server `currentAction.actorId` differed from the fixture's expected owner; failed twice before the gameplay/Frame assertions. Source versus fixture setup cause is unresolved.

## Boundaries and next handoff

- R5 stop condition met: do not rerun CI, start another correction, or infer a common root cause from these failures. Manager review is required before any further HOTFIX-01 work.
- W1 remains paused at **FE-18B2**. Do not resume it automatically.
- Technical/Manager acceptance and Owner iPhone recheck remain pending. The R5 CI result does not establish browser, device, deployment or product acceptance.
