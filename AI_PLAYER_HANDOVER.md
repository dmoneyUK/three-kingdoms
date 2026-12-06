# AI Player — Current Handover

Branch: `feature/smart-bot-player`

Design/workflow: AIP-D93 / D92 / D91, GPP-04 / R6, AUTO-9.
Status: **B4 / H2a / PLAY-06B (Zhen Ji) — IN_PROGRESS. B1–B3 remain delivered PENDING_REVIEW, not accepted.**

## Main synchronization and safety

- Fetched current `origin/main` SHA `ad9ef5466b34de515380b391577e637231b4776c`; current remote AI baseline before B3 was `7b22a44e414c42ae36bbb1c8c5c807b981845a98`. `git merge-base --is-ancestor origin/main HEAD` passed. Main was already an ancestor through merge `508ab3299cca1d845e1b0ecbf99db564448cb0e2`, so no redundant merge commit was needed. After delivery, `origin/feature/smart-bot-player` and HEAD both equal `aa8b48bd8dfad96abfbd3c0f623bbe17d177530d`; `origin/main` remains `ad9ef546…` and is an ancestor.
- Retained Main's public tests and CI definitions, AI runtime/regressions, formal migration chain, AI-only design/workflow documents, and isolated AI Staging deployment configuration. No tests were deleted.
- D93 Staging path remains read-only canonical-prefix check → ordinary formal incremental migrations → exact ledger check → isolated Worker deploy. The retired `--reset-if-legacy` command rejects before Cloudflare access. This task has not invoked it, changed schema, or touched Production.

## Current delivery — B3 / ZY01–ZY02

- Added Zhou Yu to the bounded Bot demo offer pool after canonical skill proof. No gameplay runtime or scheduler implementation changed.
- ZY01 real Queue tests cover optional Yingzi, exactly three draws versus the two-card non-Zhou Yu baseline, privacy, card conservation, and replay safety.
- ZY02 real Queue tests cover Bot source activation, canonical opaque target selection, matching and mismatching suits, exact card transfer/damage, replay safety, and original-turn resumption. A mixed fixture uses a real authenticated human seat plus three `controller_type='bot'` identities; it verifies the runtime waits for the human Fanjian choice, hides source card IDs before reveal, accepts the real human's canonical choice, and resumes the Bot turn.
- Focused local evidence: Bot card scenarios **4/4 PASS**; mixed human-target runtime **1/1 PASS**; `npm run build`, targeted ESLint, Node syntax checks, and `git diff --check` PASS. The mixed fixture is seeded before any action/Queue work; no active runtime state is rewritten.
- Source SHA `aa8b48bd8dfad96abfbd3c0f623bbe17d177530d`; exact [GitHub Actions run 47642581637](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47642581637) completed **success**: API, Lint/Fast, Browser startup smoke, isolated Staging deploy, and Production `skipped`.
- Staging Worker version `d244a39c-ddaa-4abc-bc04-e374c2e4e2aa` (`three-kingdoms-ai-staging`); generated target/Dry-run, read-only migration-prefix guard, ordinary formal migrations, no-pending check and exact ledger check passed. Hosted normal 1-human + 3-Bot smoke passed: all three selected Bot heroes, 2 Bot actions, 7 revisions, human action, handoff and private isolation; the room reached `playing/response`. Functional smoke only; no performance metrics. Authenticated normal-idle-expiry closure and finished-state readback passed. Evidence artifact `15985306894` (`staging-headless-bot-smoke-evidence`). No reset path or Production operation was used.
- B3 initial material submission `1/1`; repairs `0/4`. B3 is delivered, **PENDING_REVIEW**, not accepted. D91 explicitly continues this ordered batch without intermediate acceptance; next bounded unit is B4 / H2a, Zhen Ji (ZJ01 black-card Dodge conversion; ZJ02 Luoshen black-black-red sequence), after refreshing Main and reviewing its canonical providers.

## Current unit — B4 / ZJ01–ZJ02

- D91/D92/D93 and GPP-04/R6 reviewed. Before B4, fetched latest `origin/main` `ad9ef5466b34de515380b391577e637231b4776c` and `origin/feature/smart-bot-player`; current base `3aeb62f4aaf9a48a55006e38e429349bd09bb858`. Main remains an ancestor; no merge was necessary. Worktree is clean.
- Scope: genuine incoming-Attack black-card Dodge conversion and canonical Luoshen black/black/red judgement sequence, including negative/decline controls, exact physical-card conservation, actor ownership, successor/resumption, privacy and replay safety. Add `zhen-ji` to the safe offer pool only after proof. No scheduler/policy/runtime redesign.
- Initial material submission `0/1`; repairs `0/4`. First step: inspect official Hero reference and canonical skill/trigger providers, then add deterministic failing runtime cases in the existing Bot card-scenarios tests.

## Prior engineering gates

- B1 D93 corrective delivery `508ab3299cca1d845e1b0ecbf99db564448cb0e2`: [exact run 47630560068](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47630560068) passed Lint/Fast, API, Browser, and isolated AI Staging; Production skipped. Prefix/apply/exact-ledger checks and authenticated room closure passed. Status remains **PENDING_REVIEW**.
- B2 Xu Zhu/Lü Meng source `c2b7a435a873fa12311326e3622f150389bd38c4`: [exact run 47637032363](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47637032363) passed public CI and isolated AI Staging; Production skipped. Hosted 1-human + 3-Bot smoke passed selection, handoff, and privacy checks; the exact room closed. Status remains **PENDING_REVIEW**.

## Remaining boundary

Continue the D91 ordered batch from B4 after each unit's exact-SHA CI, one bounded Shared Staging smoke and verified cleanup; preserve cumulative evidence and pending review states. Stop at the specified external gate/final batch review. No Production deploy, D1 reset, full match, performance study, UX3 edit, or unrelated Hero/runtime work. Hero-selection stall remains unreproduced; its root cause is unknown.
