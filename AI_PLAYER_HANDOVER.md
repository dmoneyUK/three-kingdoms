# AI Player — Current Handover

Branch: `feature/smart-bot-player`
Latest design read: AIP-D91
Status: **PENDING_REVIEW — Main sync and isolated Production-parity Staging delivery verified.**

## Delivered

- AI source branch includes latest `origin/main` `78ac1be376bf2800bf7eb5ec1972fddacc954e96` as an ancestor. Main worktree and Main CI were not modified. AI branch remains the source of truth for its Bot behavior and Bot regressions.
- Retained the AI branch's Bot and hero tests. `tests/api/bot-runtime-integration.test.mjs` and `tests/api/heroes-wu-shu.test.mjs` are registered in the API suite; the four-Bot headless helper is exercised by the runtime integration tests. No Bot tests were deleted.
- Production-parity Staging uses the canonical Production migration chain and runtime configuration, with isolated Worker/D1/Queue/DO resource identities and data. The isolated D1 was rebuilt from the approved no-data-retention baseline; canonical migration ledger has 16 entries. Cloudflare's reserved `_cf_KV` table is excluded from reset checks.
- Reported Hero-selection stall was **not reproduced** in the bounded ordinary game smoke. This is not proof the issue cannot recur, and no Bot policy/runtime fix is claimed. Three Bot heroes were selected and play advanced normally.

## Exact-SHA evidence

- Source SHA: `ff5f1645acbf0c3bfdcefe356f3e289952a29541`.
- GitHub Actions [run #47587084647](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47587084647): Lint/Build/Fast, API, Browser Smoke and isolated AI Staging deployment all **SUCCESS**; Production deploy **SKIPPED**.
- Staging Worker `three-kingdoms-ai-staging`; deployed version `21819c1d-8840-46fb-b871-aa5c0746bdd4`; D1 `62616495-59ea-4a9c-b669-2d3267a83cab`; canonical migration count 16.
- Ordinary authenticated 1-human + 3-Bot smoke completed in 55.4 seconds: all three Bot heroes selected, 4 Bot game actions, 11 revisions, one human action, handoff observed, private-view isolation passed, and game status advanced to `playing` / `response`. No failure or performance metrics recorded.
- The test room closed as `finished`; closure was verified by the workflow. Production was not modified.

## Review handoff

AI Manager: independently review the delivered sync, Staging parity and bounded gameplay evidence. The Hero-selection stall remains unconfirmed because this run did not reproduce it. After review, GPP may update `INTEGRATION_HANDOVER.md` for Main-side follow-up. Do not treat this evidence as Owner product acceptance or a Production deployment approval.
