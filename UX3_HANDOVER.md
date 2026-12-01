# UX3 Handover

## UX3-D22.15 — HAND-01 → H4-01

| Unit | Source / exact-SHA evidence | D17 deployment | Status |
| --- | --- | --- | --- |
| HAND-01 | `9c998633c526257b02610a15770abf5fd6be1169`; run [46518851240](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46518851240), all five jobs passed. | Worker `a3423a48-fef1-42e8-82e9-4342c5bd5a3b`; deployment and `/` + `/api/health` smoke passed. | Complete; no further HAND-01 work. |
| H4-01 | Feature `464f2c66`; corrections `2b10f8b1`, `369b7d26`, `8fbfd58a`, final allowed correction `c1ade94214e5e8a16c256cb2c41bed5d60239d01`. Exact-SHA run [46545629508](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46545629508) failed Browser. | Deploy job `142298698890` skipped because Browser failed. No H4 source was deployed. | **STOP — Browser acceptance failed and the correction budget is exhausted.** |

## H4-01 final checkpoint

- Exact SHA: `c1ade94214e5e8a16c256cb2c41bed5d60239d01` (remote `ux3` source tip at the final CI run).
- Exact-SHA jobs: Guard `142295489347` PASS; Lint/Build/Fast `142295488925` PASS; API `142295489387` PASS; Browser `142295489313` FAIL; D17 deploy `142298698890` SKIPPED. Browser ran 14 scenarios: 12 passed, 2 failed; both failures reproduced on Playwright retry. The one permitted same-SHA retry had already been consumed.
- Real Browser actions reached accepted server responses and selected the committed physical card events. The visible H4 assertion still failed:
  - Attack/Dodge: expected `[8♥ Dodge]`; received `HOTFIX DEFENDER played [Dodge] against HOTFIX ATTACKER's [Attack].`
  - DrawTwo/Negation: expected the root actor and exact `[2♣ Negation]`; received only `HOTFIX NEGATOR played [2♣ Negation] to counter [Something Out of Nothing]`.
  These are **PRODUCT acceptance failures**, not evidence of a failed game action or private-face exposure. The Browser test checks the rendered H4 `<b>` text and aria-label against the accepted public physical card.
- **Independent diagnosis and limit:** `page.tsx` selects the public Attack/Dodge response and exact response CardFace; the existing Attack/Dodge Journey passes the active event, actor and notice into `publicCardAnnouncementCopy` and `publicCardCommittedFactCopy`. The final Browser output is still the canonical kind-only fallback. For Negation, the public action carries the exact response and the single-target Journey selects its response H4, but the browser output remains response-only. The correction added exact response formatting and a root-plus-response composition path; local deterministic tests passed, while the real Browser result did not change. The CI output does not expose which runtime proof/ownership predicate rejects or bypasses those formatter branches. Therefore the proposed repair-4 gate explanations are **not confirmed root causes**; determining the first runtime divergence needs Manager review and new bounded instrumentation/contract.
- Repair budget: one material feature commit plus all four permitted evidence-based correction commits are used. No further source edit or unchanged-SHA rerun is authorized by D22.15. Do not proceed to another unit.
- Local checks on the final source: focused H4 tests **48/48**; permanent TypeScript semantic bindings **12/12**; Fast **765 passed / 0 failed / 1 skipped** (766 total); targeted ESLint **0 errors, 1 existing `phase` dependency warning**; `git diff --check` passed. No local Browser, UI, screenshot or device check was run.
- Scope/privacy: only the authorized H4 presentation adapter, existing H4 copy callsites, focused regressions and this Handover changed. No server/API/protocol/gameplay, H4 owner/layout/timing, CSS, CI/deploy configuration, UX2/AI/main or private-hand logic was changed. No private card identity appeared in the failed output.
- Isolation: worktree `/Users/jingedai/.codex/worktrees/ux3-hand01-h4-01-20261130`, branch `codex/ux3-hand01-h4-01-20261130`, explicit push target `origin/ux3`. W1 remains paused at FE-18B2. No other branch/workspace was modified.

## Next checkpoint

STOP for independent Manager review of the exact Browser failures and the unresolved runtime H4 owner/proof path. H4-01 is not technically accepted or deployed; Owner iPhone acceptance is pending and cannot validate this source until a later authorized change passes its required gates and deployment. Do not resume W1 or start another task without the required review/authorization.
