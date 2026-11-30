# Smart Bot Player — Coding Agent Handover

Branch: `review/aip-perf-bot-02` (non-deploying). Latest design reviewed from `origin/feature/smart-bot-player`: **AIP-D51** (D48/G-LOCAL-01 evidence remains historical). Current task: **AIP-SYNC-03**. Status: **PENDING_REVIEW**; the agent does not self-accept.

## AIP-SYNC-03 — PENDING_REVIEW

Created merge commit `5b2d021f7e50cf7875d267e21fb3f554eec1d6a0` with the required two parents:

- AI review base: `cb7ddec112c324725f48aeb41ea2a0551c1e9ea5`
- Pinned UX3 runtime: `bca737073e539dc5cfe42aec2778d973703a8a870`

The merge adopts UX3's RoomSession/Gateway/store, presentation/proof, H4/PAC, interaction, choice, layout and extracted component owners. AI remains authoritative for the canonical API route, Bot principal/scheduler/leases, action revisions, checkpoints/recovery, terminal proofs, private projections, schema/migrations, AI Staging guards and deploy workflow. The UX3 workflow was excluded from the AI tree; `UX3_HANDOVER.md` and UX3 design files are frozen provenance only. No UX3 branch, `HANDOVER.md`, UX2 document, production config or Cloudflare resource was modified.

## Validation evidence

- Local `npm run build`: passed.
- Local `npm run test:fast`: **848/848 passed**.
- Local `npm run test:api`: **484/484 passed** (including the real local Worker/D1 Bot scheduler run: 37 total, 36 passed, 1 skipped).
- Targeted post-fix regressions: Rock Cleaving Axe **2/2**, interrupted Oath recovery **1/1**, Borrowed Sword/Serpent Spear forced Attack **8/8**.
- Exact GitHub Actions run **46498613368**, `headSha=5b2d021f7e50cf7875d267e21fb3f554eec1d6a0`, concluded **success**. Lint/Fast, API, and Browser smoke jobs passed. `Deploy isolated AI Staging Worker` and `deploy` were **SKIPPED**; no Staging, Hosted, or Production operation occurred.
- Local full ESLint hit the known `react-hooks/rules-of-hooks` maximum call-stack overflow at `app/page.tsx:3131`; CI ESLint completed successfully with existing warnings only. Imported UX3 provenance Markdown retains pre-existing trailing whitespace; it was not rewritten.

The previous G-LOCAL-01 source/CI evidence (`82c2fbade4a0467e51950b9f4a87a8765f81a086`, run `46007750258`) remains unchanged and is not reinterpreted; its bounded normal-match result was `NO_PROGRESS`, not a winner or acceptance.

## Stop boundary

Await independent AI Planner/PM/Reviewer inspection and Owner acceptance. Do not merge to `feature/smart-bot-player`, activate Staging, modify UX3, or start GET-02, PLAY, Hosted validation, or another roadmap task.
