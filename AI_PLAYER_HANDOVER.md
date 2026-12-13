# AI Player — Current Handover

**Current task:** FND-BASE-01B — bounded W07 snapshot correction
**Status:** PENDING_REVIEW
**Delivery ref:** `review/fnd-base-01b-20261213`

## Authority and scope

- Original release: [APC-000060](https://github.com/dmoneyUK/three-kingdoms/blob/70fbe67d3982e72e964c6468c358dbbf1ecebb23/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000060). Same-task corrections: [APC-000064](https://github.com/dmoneyUK/three-kingdoms/blob/8524d333a21426145d5f02dbe5a727b6e0e81fcd/docs/AI_PLAYER_AUTOMATION_CHANNEL.md#apc-000064), acknowledged by APC-000065.
- Main baseline: `b653cf53cd4499651baf1ce1e4296d5dae6c0f70`.
- This delivery changes only `app/api/rooms/canonical/sql.ts` and `tests/api/concurrency.test.mjs`. No route, schema, migration, workflow, CI/CD, deployment, room operation, or Production changes.

## Candidate and correction

- Original canonical-core implementation: `60ef4883c1523fa9a286c4261d18bf52935c19ef`.
- Correction source SHA: `0d5d74184b9a7c0503d6fde035b48744c1b43fe3` ([commit](https://github.com/dmoneyUK/three-kingdoms/commit/0d5d74184b9a7c0503d6fde035b48744c1b43fe3)).
- W07 mutation and no-effect batches now assert the exact active-window applicable-table count and a deterministic exact-tuple guard for every captured `(room_id, window_id, player_id, submission_json, created_at)` row. Shared Response remains room-scoped; Negation retains its global key and cross-room collision rejection.
- Real Worker/D1 regression covers stale other-seat row deletion and same-count tuple replacement for both Shared Response and Negation. It verifies rollback restores the prior row, leaves the acting seat without a submission, preserves the nonterminal registered receipt, leaves S/P unchanged, preserves the private hand, and removes scratch rows. Existing legal success/no-effect cases remain covered, including the counter-limit no-effect batch.
- Failure assertions report only HTTP status, result kind, counts, or booleans; private projection bodies, submission JSON, hand values, tokens, hashes, and card IDs are not emitted by these diagnostics.

## Validation and delivery

- `npm run build`: PASS for the delivered runtime source.
- Targeted ESLint: PASS for both authorized files. `git show --check`: PASS.
- Real local Worker/D1 canonical and W07 profile: 6/6 PASS, including the stale-row and counter-limit cases. Log: `/tmp/fnd-base-01b-final-source-0d5d7418.log`.
- The earlier full Fast profile on the pre-correction candidate had 1,388/1,389 pass; its sole failure was the unrelated UX3 runtime test exhausting the local Node 26.3 heap. Full Fast and GitHub Actions for this correction SHA were not run. Per APC-000064, Manager will prepare the non-deploying PR-only exact-SHA validation after independent source review.
- No candidate Staging or Production deployment occurred. No hosted game, migration, or Cloudflare write was performed.

## Manager handoff

- Please independently review source SHA `0d5d74184b9a7c0503d6fde035b48744c1b43fe3` and the W07 regression evidence. After source acceptance, use APC-000064's PR-only route for exact-SHA Lint/Fast/API/Browser validation. No successor has started.
