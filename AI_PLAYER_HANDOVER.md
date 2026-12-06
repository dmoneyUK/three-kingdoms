# AI Player — Current Handover

Branch: `feature/smart-bot-player`

Design/workflow: AIP-D93 / D92 / D91, GPP-04 / R6, AUTO-9.
Status: **B3 / H1b / PLAY-06B (Zhou Yu) — implementation ready; exact CI/CD pending. B1 and B2 remain PENDING_REVIEW, not accepted.**

## Main synchronization and safety

- Fetched current `origin/main` SHA `ad9ef5466b34de515380b391577e637231b4776c`; current remote AI baseline before this change was `7b22a44e414c42ae36bbb1c8c5c807b981845a98`. `git merge-base --is-ancestor origin/main HEAD` passed. Main was already an ancestor through merge `508ab3299cca1d845e1b0ecbf99db564448cb0e2`, so no redundant merge commit was needed.
- Retained Main's public tests and CI definitions, AI runtime/regressions, formal migration chain, AI-only design/workflow documents, and isolated AI Staging deployment configuration. No tests were deleted.
- D93 Staging path remains read-only canonical-prefix check → ordinary formal incremental migrations → exact ledger check → isolated Worker deploy. The retired `--reset-if-legacy` command rejects before Cloudflare access. This task has not invoked it, changed schema, or touched Production.

## Current delivery — B3 / ZY01–ZY02

- Added Zhou Yu to the bounded Bot demo offer pool after canonical skill proof. No gameplay runtime or scheduler implementation changed.
- ZY01 real Queue tests cover optional Yingzi, exactly three draws versus the two-card non-Zhou Yu baseline, privacy, card conservation, and replay safety.
- ZY02 real Queue tests cover Bot source activation, canonical opaque target selection, matching and mismatching suits, exact card transfer/damage, replay safety, and original-turn resumption. A mixed fixture uses a real authenticated human seat plus three `controller_type='bot'` identities; it verifies the runtime waits for the human Fanjian choice, hides source card IDs before reveal, accepts the real human's canonical choice, and resumes the Bot turn.
- Focused local evidence: Bot card scenarios **4/4 PASS**; mixed human-target runtime **1/1 PASS**; `npm run build`, targeted ESLint, Node syntax checks, and `git diff --check` PASS. The mixed fixture is seeded before any action/Queue work; no active runtime state is rewritten.
- Source commit SHA, exact GitHub Actions run, Hosted Staging smoke/closure, and final remote refs are pending this delivery. Initial submission budget: `0/1`; repair commits: `0/4`.

## Prior engineering gates

- B1 D93 corrective delivery `508ab3299cca1d845e1b0ecbf99db564448cb0e2`: [exact run 47630560068](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47630560068) passed Lint/Fast, API, Browser, and isolated AI Staging; Production skipped. Prefix/apply/exact-ledger checks and authenticated room closure passed. Status remains **PENDING_REVIEW**.
- B2 Xu Zhu/Lü Meng source `c2b7a435a873fa12311326e3622f150389bd38c4`: [exact run 47637032363](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47637032363) passed public CI and isolated AI Staging; Production skipped. Hosted 1-human + 3-Bot smoke passed selection, handoff, and privacy checks; the exact room closed. Status remains **PENDING_REVIEW**.

## Remaining boundary

Complete exact-SHA CI and one authorized normal AI Staging smoke with verified room closure, then set B3 to **PENDING_REVIEW** for independent review. No Production deploy, D1 reset, full match, performance study, UX3 edit, or unrelated Hero/runtime work. Hero-selection stall remains unreproduced; its root cause is unknown.
