# Smart Bot Player — Coding Agent Handover

Branch: `feature/smart-bot-player`
Design: **AIP-D78**
Current task: **AIP-SYNC-04 — WIP; local validation complete, exact-SHA CI/Staging pending**

## Sync inputs and boundaries

- AI code baseline: `80fd9922207db9b612c0f1b065696e0d3f3fd734`; target before merge: `7fbf9a3303c958003fa47f2b47e416d307c35306`.
- UX3 input pinned to W3: `0a08e7960725988584dc740c0cfa5f8f6969ff98`; common ancestor: `bca737073e539dc5cfe42aec2778d9737038a870`. Moving UX3/W4 tip was not used.
- Two-parent merge is prepared, not yet committed. Seven overlap paths reconciled per D78: `app/page.tsx`, `app/presentation/announcement/public-card-announcement.tsx`, `app/presentation/journeys/attack-dodge-card-journey.tsx`, `tests/room-safety-render.test.mjs`, `tests/run-fast-tests.mjs`, `tests/ux3-public-journey-runtime.test.mjs`, `tests/wrangler-worker-supervisor.test.mjs`.
- UX3 W1–W3 lifecycle, projections, PACE gate, private-hand/receipt proofs, transition views and diagnostics are included. AI lobby/runtime ownership, RoomSessionStore/sessionEpoch, exact H4 evidence and retry limits are preserved.
- No changes against the AI baseline in `app/api/**`, `worker/**`, `ai/**`, `drizzle/**`, `wrangler.jsonc` or `.github/workflows/deploy.yml`; only D78's two allowed game helper files changed. No migration or deploy has run.

## Validation before submission

- Focused W1–W3/AI integration, SSR room safety, binding scan, normal-draw/copy and supervisor tests: **180/180 passed**.
- Bot runtime + card suites on local isolated AI Staging Worker/D1/Queue/DO: **55/55 passed**; real four-Bot smoke: **4 epochs, 15 committed revisions, 3.95s**.
- Incoming UX3 Browser smoke selection against local AI Worker with fresh local D1 and explicit local Bot Demo override: **17/17 passed**. No remote Worker/browser test was run.
- Default build passed; `tests/api/lobby-heroes-wei.test.mjs` passed **30/30** after rebuilding the default local Worker (production-named config, local D1 only). Targeted ESLint: **0 errors**, 12 existing React-hook warnings. `git diff --check` passed.
- Local Node is 26.3.0; GitHub Actions is pinned to 22.13.0. Full CI, exact Staging deployment/health/headless smoke and Production skip are pending the merge push.

## Preserved prior AI review state

- AIP-BOT-RUNTIME-01 at `a35a2e8c13d9e3ee265f212e535c644c63764548`, Actions [47009741607](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47009741607), isolated Staging smoke passed; functional status remains **PENDING_REVIEW**. D74 repair use remains **4/4**.
- AIP-BOT-OBSERVER-01 at `80fd9922207db9b612c0f1b065696e0d3f3fd734`, Actions [47084245717](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47084245717) passed required jobs, Production skipped; status remains **PENDING_REVIEW**. D76 repair use remains **1/4 (3 remain)**.
- Confirmed D76 local defects: Negation-window response wrapper mismatch; nested shared-window Bot actor recomputation lost CAS; mixed Test Mode hero selection misclassified a valid human wait. Historical run [47037272037](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47037272037) only observed two of four public epochs; its artifact lacked final room/revision/work trace, so its cause remains **unknown**.
- Cloudflare CPU limits/usage and account-wide resource/quota evidence remain **UNVERIFIED** and outside this functional sync gate. Do not call W3 phone acceptance or a full AI match verified.
