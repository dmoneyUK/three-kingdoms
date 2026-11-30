# UX3 Handover

## UX3-D22.15 ordered batch — UX3-HAND-01 → UX3-H4-01

| Unit | Material source | Exact-SHA CI | D17 deployment |
| --- | --- | --- | --- |
| HAND-01 | `9c998633c526257b02610a15770abf5fd6be1169` | Run `46518851240`: all five jobs passed (Guard, Lint/Build/Fast, Browser, API 397/397, deploy). | Worker `a3423a48-fef1-42e8-82e9-4342c5bd5a3b`; deployment and `/` + `/api/health` smoke passed. |
| H4-01 | Source implementation complete; exact-SHA pending | Pending push | Pending CI deploy job |

## Current task: UX3-H4-01 — implementation complete / exact CI pending

- **Authority and base:** Owner-released UX3-D22.15; source baseline `0e1b91ec7fa2930b6534789698faad732c72f272`, following HAND-01’s green checkpoint. Independent worktree `/Users/jingedai/.codex/worktrees/ux3-hand01-h4-01-20261130`, branch `codex/ux3-hand01-h4-01-20261130`, explicit push target `origin/ux3`. Remote `ux3` matched the worktree at start. Main, UX2 and AI workspaces were not edited. W1 remains paused at FE-18B2.
- **Implementation:** exact fact/order to public timeline adapter reuses `publicH4CardFaceReference`; validates public visibility, event/action/root/actor/resolution, physical/effective kind, conversion materials and private markers, then fails closed to existing kind-only copy. Direct root uses `action.cardFace` only when event/root identity and kind match. Duel’s specialized response H4 now uses the same fact-scoped proof and verified player segment. H4 compact/accessibility text stays identical to the public sentence.
- **Boundaries:** changed only D22.15 allowed H4 callsites, adapter, focused tests/runner and this Handover. No server/API/protocol/game-rule, renderer ownership, CSS/layout/timing, AI/UX2/main, CI or deployment configuration changes. No private timeline, myHand or hidden-face reads. Existing 13 Browser scenarios are retained and extended. No local Browser/device run.
- **H4 repair budget:** one complete material feature commit; zero of four CI repair commits used. CI failures will be independently diagnosed and corrected only within this task’s budget and scope. No same-SHA deterministic retry planned.

### UX3-DEBUG-01 diagnosis ledger

| Case | Expected / first divergence | Classification and evidence | Correction / verification |
| --- | --- | --- | --- |
| Pre-edit public played H4 | Exact public event already carries its physical card, but opening H4 reduced `CARD_PLAYED` / `CARD_EQUIPPED` to a kind-only reference (`game/public-activity.ts`; direct copy in `public-card-announcement.tsx`). Snapshot facts intentionally omit physical face. | **PRODUCT_DEFECT — high static confidence.** Existing public fact alone cannot establish rank/suit; exact viewer-safe timeline event is the required source. | New exact-fact adapter and scoped callsites; focused proof tests pass. Real gameplay Browser assertions are pending CI. |
| Initial adapter test command | `node --test` failed before collection because extensionless TS imports need the project `tsx` loader. | **ENVIRONMENT_FAILURE — confirmed command mismatch.** No test code ran; project runner uses `--import tsx`. | Reran under `node --import tsx`; focused suite passes. No source change. |
| Direct `type:"cards"` evidence | One material in a group event without conversion proof was initially accepted as a direct face. | **PRODUCT_DEFECT — reproduced by focused test.** Direct physical play must be a single `type:"card"`; group evidence needs explicit conversion proof. | Direct branch now requires `event.type === "card"`; deterministic negative test passes. |
| Adapter TypeScript narrowing | First targeted semantic compile diagnosed unsafe reads of private markers / `action` on the `GameEvent` union. | **PRODUCT_DEFECT — compile-time source error.** Union members do not all expose card-event fields. | Read privacy markers through a safe record and narrow `type` before `action`; permanent semantic binding regression passes in focused and full Fast runs. |
| First direct-copy segment oracle | Initial assertion expected the face token to share a segment with adjacent text; actual verified copy correctly emitted separate text/token/text segments. | **TEST_DEFECT — confirmed by actual `verifiedPlayerCopy` output.** The rendered concatenation was already exact. | Oracle now asserts the actual segment sequence and full message equality; focused suite passes. |
| Specialized Duel response | `duelExchangeAttackNarration` produces a kind-only Attack message, and `motion:"duel"` gives that `publicNotice` precedence over generic card formatting. | **PRODUCT_DEFECT — high static confidence; Browser confirmation pending.** The generic exact-root formatter cannot repair this specialized branch. | At the existing page callsite, require one matching public Attack fact, exact adapter proof and authoritative actor; build message and player segment from the same token. Real Duel-response Browser regression awaits CI. |
| Settlement scope review | Direct exact-root token could otherwise flow into a `GROUP_RESOLVED` settlement sentence when the root ID remains selected. | **Scope risk found in final source review, not an observed user failure.** D22.15 forbids unrelated settlement-copy changes. | Limit direct token to actions without settlement and add a regression asserting the existing kind-only settlement sentence. Passes locally. |

### Local verification

- H4 focused `public-card-announcement` + adapter tests: **44/44 passed**.
- Full Fast: **761 passed / 0 failed / 1 skipped** (762 total); includes the permanent TypeScript semantic binding regression for touched Journey modules/callers.
- Targeted ESLint: **0 errors**, 9 React hook warnings in existing hook locations; no warning suppression or rule change.
- Browser spec `node --check` and `git diff --check`: pass. Agent did not run Browser, UI, screenshot or device checks locally.
- CI exact-SHA and D17 status: **pending**. Do not infer either from the HAND-01 run.

## Next action

Commit and push the complete H4-01 unit to `ux3`; verify every required exact-SHA CI job and the D17 deploy/smoke result. If all pass, record actual source SHA, run/job IDs and Worker version here, push the factual Handover update, then STOP for Manager independent review and Owner iPhone acceptance. Do not resume W1 or start any other task.
