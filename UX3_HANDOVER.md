# UX3 Coding Agent Handover

**Status:** `UX3-DRAW-JOURNEY-01` is technically delivered at source SHA `8aec10611de039829227dc6d4bc4ba1f239b7ff6`. Exact-SHA CI and D17 shared Worker deployment passed. **STOP for Manager independent review.** Do not start another task. Owner iPhone acceptance remains pending.

**Authority/baseline:** `docs/UX3_DESIGN.md` D22.45; `docs/UX3_AGENT_WORKFLOW.md` AUTO-05; `docs/UX3_DEBUGGING_SKILL.md` UX3-DEBUG-02. Material baseline `0f730edacee7b5279658e4a426dbd56212e22af5`, prior CI `47425179386`. Isolated worktree `/Users/jingedai/.codex/worktrees/ux3-w4-20261203`, branch `codex/ux3-w4-20261203`, source pushed only to `origin/ux3`.

## Delivery

One initial feature commit plus all four authorized evidence-driven repair commits were used:

| Commit | Purpose |
| --- | --- |
| `5c3df6b3` | Initial projection, observer journey, focused tests and browser coverage |
| `7adf1507` | Bounded Browser first-divergence capture |
| `48fabfd9` | Correct hidden-root ref read rejected by full-rule lint |
| `c8549f50` | Expose finite layout rejection status to identify the Browser first divergence |
| `8aec1061` | Measure the actual table when the shared provider has no scoped coordinates |

Only D22.45 allowlisted paths changed: `app/presentation/projection/public-draw-journey.ts`, `app/presentation/journeys/public-draw-journey-view.tsx`, `app/components/game/game-room.tsx`, `app/components/game/public-stage-view.tsx`, `app/sequence-overrides.css`, `tests/ux3-public-draw-journey.test.mjs`, `tests/run-fast-tests.mjs`, and the existing `tests/browser/public-outcome-h4-render-real-gameplay.spec.mjs`.

The projection accepts only validated public, committed DECK→HAND draw results for normal Draw Phase or successful DrawTwo. It emits bounded scope/event/root/recipient/order/count/kind fields. GameRoom admits it through the existing fresh-event seam and selects it only while its exact result owns the active H4. The optional PublicStage view renders anonymous backs, measures the actual recipient portrait and safe stationary lane, then removes the visual after reveal and move. If provider coordinates exist it uses them; otherwise it measures the current `.play-table` with the existing `publicStageCoordinateSpaceForTable` helper. No gameplay, API, protocol, private Hand, H4/PAC ownership, PACE, physical journey, or rules behavior changed. Observer markup carries no card identity or face.

## UX3-DEBUG-01 diagnosis ledger

| Case | First divergence and evidence | Classification / correction | Verification |
| --- | --- | --- | --- |
| Normal draw and successful DrawTwo Browser scenarios | On source `c8549f50`, both real observer flows mounted the exact pending candidate and visible H4, but never revealed. First-divergence status was `coordinate-space-unavailable`; document was visible, reduced motion was false, one H4 and one recipient portrait existed, table measured 440×602, and no physical journey was active. Source path: GameRoom scopes `PublicStageLayoutProvider` with `publicCardDisplayAction?.rootEventId`; provider publishes coordinates only for its current scope; pure draw has no physical CardFace scope. The draw view had treated the empty context as terminal before trying a table measurement. | **PRODUCT_DEFECT.** Use the existing table-coordinate helper when provider coordinates are absent; preserve all existing geometry and overlap guards. | New mounted regression exercises the real view with a null provider context and measured table. Focused draw suite **17/17**; final hosted Browser Smoke **17/17**, including both real draw flows. |
| Initial focused privacy assertion | The original `/PACE/i` source assertion matched the identifier `coordinateSpace`, not a PACE behavior. | **TEST_DEFECT.** Narrowed to word-boundary matching; no production edit for this finding. | Corrected focused tests passed before initial feature commit. |
| First full lint after diagnostic instrumentation | Full-rule CI identified a render-time `cancelledRef.current` read in the hidden-root probe. | **IMPLEMENTATION/LINT DEFECT.** Removed the render-time ref read while preserving the bounded probe. | Subsequent exact-SHA full-rule lint passed; final lint warning comparison below. |

The recurring Browser failure was not caused by actor action, event proof, H4 visibility, reduced motion, or an active physical journey. The first concrete failing gate was the missing provider coordinate. Final Browser evidence establishes the supported normal and DrawTwo scenarios now reach reveal/move/removal. Owner device acceptance remains separate.

## Exact-SHA CI and D17

Run [`47443801036`](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47443801036), head SHA `8aec10611de039829227dc6d4bc4ba1f239b7ff6`, **SUCCESS; all five jobs passed**:

| Job | Job ID | Evidence |
| --- | ---: | --- |
| UX3 staging config guard | `145427993149` | 52/52; generated isolated target passed sentinel and unsafe-target checks |
| Lint and fast tests | `145427993336` | Both full-rule lint partitions, Build and offline shared-target guard passed; Fast **1012/1012**, 0 skipped |
| API tests | `145427993255` | **397/397**, 32 files, 2 shards |
| Browser smoke | `145427993337` | **17/17**; real normal draw, successful DrawTwo and existing cancelled Negation checks included |
| Deploy UX3 to shared Worker | `145429896669` | D17 passed; Worker Version ID `c2977548-0b10-498f-bcc6-2415053f948a` |

Full-rule lint reported **32 warnings, 0 errors** (7 in GameRoom partition, 25 in the remainder). Compared with accepted baseline run `47425179386`, all 32 warning messages and ordering are identical; only source line numbers moved. Local checks after the final correction: `node --import tsx --test --test-concurrency=1 tests/ux3-public-draw-journey.test.mjs` **17/17**; targeted ESLint over the view and both changed test files passed; Browser spec `node --check` and `git diff --check` passed. Local tests ran on Node 26.3.0; hosted CI used the pinned workflow runtime.

The authorized workflow deployed the exact source SHA to the shared `three-kingdoms` Worker bound to `three-kingdoms-db`; its target guard, deploy, root request and `/api/health` smoke steps passed. Wrangler reported Worker Version ID above. The root response had no build-SHA marker, so live content cannot be independently attributed beyond the successful exact-SHA deployment job; another eligible branch may deploy later. No remote D1 migration, manual deployment, or resource creation occurred.

**Review gate:** Manager independently reviews the D22.45 source and evidence. Owner still needs actual iPhone review of normal draw/DrawTwo count and arrival, interruption, 4–6 and legacy layouts, rotation, touch, privacy and no replay. Neither Manager acceptance nor Owner device PASS is claimed here.
