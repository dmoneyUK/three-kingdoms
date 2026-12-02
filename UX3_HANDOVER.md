# UX3 Handover

## Authority and batch

Reviewed `docs/UX3_DESIGN.md` D22.22 and `docs/UX3_AGENT_WORKFLOW.md` AUTO-05. Owner released the finite W2 batch FE-18D1 → FE-18D2 → FE-18D3 → FE-18D4 → FE-18D5 → FE-18D6. Advance sequentially only after each unit's exact-SHA five-job CI, D17 deployment, and Handover checkpoint; stop after D6 for Manager review. W1 runtime baseline is `38a426d814f01759e80943793ff167ead2513f0b`; Owner iPhone acceptance remains a separate pending item. The isolated branch is `codex/ux3-pace-01r-20261202`, tracking `origin/ux3`; source work starts from verified docs-only HEAD `c86445e8f35ae165fbd90fe41284fcd93d77bf13`.

## Current unit — FE-18D1 Attack/Dodge + Duel

**Status:** implementation and focused local checks complete; feature commit and exact-SHA CI/D17 deployment pending. One feature submission plus four CI repair commits remain available (0/4 used). Do not begin D2 until this source's complete CI and D17 deployment pass and this Handover is updated with evidence.

**Moved-symbol manifest:** GameRoom retains `attackDodgePublicActions`, `currentAttackRootIdentity`, lifecycle progress/state, canonical W1 Serpent/Lust proof calls, Diao Chan settlement copy, and all component/action consumers. `projectAttackDodgeResponseCandidates` and `projectAttackDodgeResponseDisplaySelection` now own pure response evaluation/candidate/selection derivation in `app/presentation/projection/attack-dodge.ts`; existing response proof, Entourage, settlement lifecycle, and candidate selector remain canonical. `projectDuelExchangeDisplayCandidate` and `projectLustDuelExchangeDisplayCandidate` now own the pure exchange candidate derivations in `app/presentation/projection/duel.ts`; GameRoom passes narrow public player identities, public effects and already-canonical Serpent/Lust cost evidence. Ordinary Duel continues to bind physical faces through its exact event and does not add a `responseCardIds` comparison; Lust retains its separate exact `responseCardIds` proof. No W1 proof/lifecycle/view module, game behavior, renderer, server, protocol, CSS/layout, workflow, or dependency changed.

**Focused verification:** `tests/ux3-presentation-projections.test.mjs`, `tests/component-boundaries.test.mjs`, and `tests/ux3-public-journey-runtime.test.mjs` pass 27/27, including new Attack/Dodge and Entourage validation, held/new/retired selection, Duel/Lust ordering and physical identity, Serpent frame binding, cost/settlement ambiguity, and no-card notice coverage. Targeted ESLint on both new modules and the changed focused tests/runner passed. `git diff --check` passed. No Browser/UI/device test was run. Full exact-SHA CI and D17 deployment have not started.

**Additional non-gating probe:** `npx tsc --noEmit` emitted broad diagnostics across API, game, page and Worker sources. It is not the workflow's build command; this probe did not establish a common baseline cause and is not treated as D1 acceptance evidence. The required CI Build/Lint and Fast gates remain pending.

## Completed W1 checkpoint

W1 is complete at runtime `38a426d814f01759e80943793ff167ead2513f0b`; D22.21/D22.22 contain the exact-SHA CI and D17 deployment evidence. HAND-01, H4-01R and PACE-01R Owner iPhone acceptance remains pending and is not inferred from CI or deployment.
