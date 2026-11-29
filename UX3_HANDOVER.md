# UX3 Handover

## Current state

- **Authority/status:** UX3-D22.10 releases FE-17R2 only. FE-17R2 is `TECHNICAL_CI_PASS`; stop for the Manager's FE-17 Final review. No Manager acceptance or Owner device acceptance is claimed, and no next coding task is authorized here.
- **Isolation:** worktree `/Users/jingedai/.codex/worktrees/ux3-env-01a`, branch `ux3`. UX2 was read at `origin/ux-v2` `82de25990edc51e957a34ed3303005558ac5cbae`; no UX2 or AI branch/workspace or Handover was changed.
- **Source:** `[FE-17R2] fix: read committed lifecycle for deferred draft cleanup`, `04556d24110af902c3663c308e88f04852d9eded`. Started from D22.10's exact source baseline `fedec83ed4513e7c574d0fe177a14ba41c017a24` plus verified docs-only commits. The only source files changed are `app/interaction/use-ordinary-play-draft.ts` and `tests/ordinary-play-draft.test.mjs`.

## FE-17R2 result

- Added one `committedTargetLifecycleRef`, initialized to `null` and resolved in the existing layout effect on each commit. The same scope-matched value feeds existing scope reconciliation. Scheduling and deferred callbacks read the committed ref; the timer no longer captures or calls the render-local getter. Existing scope/generation, state/field, pending-key and `remainsInvalid` guards, zero-delay timer/key, response-provider ownership and Borrowed Sword/Wusheng/Longdan behavior remain. Commit-phase unmount cleanup clears the ref and timers; the mounted StrictMode replay regression passes.
- Removed the render-captured getter from the deferred timer and moved timer/ref cleanup from passive to layout-effect unmount cleanup. No page, game, server, protocol, schema, AI or workflow changes; no extra state owner.
- Deterministic mounted tests use a render-local getter and fake timers restored in `finally`. They cover same-key provider updates for both Wusheng and Longdan (original callback retained and executed; provider A called 0 times, current provider B once), invalid→valid revalidation in the commit-to-passive gap, same-key invalid→invalid, Borrowed Sword eligibility, A→B→A generation safety, unmount cleanup, StrictMode replay, and existing inspection/stale-target feedback.
- **Red/green evidence:** on the predecessor FE-16 hook, both same-key Wusheng and Longdan regressions failed because the scheduling render's provider was called (actual 1, expected 0). Both pass with FE-17R2. No production test seam was added.

## Validation and exact-SHA CI

- Local focused ordinary/response draft tests: **33/33**. Full `npm run test:fast`: **724/724** (718 baseline plus six regressions). Targeted ESLint and `git diff --check` passed. No Agent-run local browser, screenshot or device test.
- Exact source SHA `04556d24110af902c3663c308e88f04852d9eded`: [GitHub Actions run 46277698939](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46277698939), **5/5 jobs passed**:

| Job | Job ID | Result |
| --- | --- | --- |
| UX3 staging config guard | `141392580047` | Passed; isolated config and target guards passed |
| Lint and fast tests | `141392580402` | Full lint/build/guards passed; fast tests 724/724 |
| API tests | `141392580451` | 397/397 |
| Browser smoke | `141392580466` | 4/4 |
| Deploy UX3 to shared Worker | `141394223299` | Passed; generated shared target verified; root and `/api/health` smoke passed |

- Shared deployment target: Worker `three-kingdoms`, D1 binding `three-kingdoms-db`; Worker Version ID `2661aefc-f303-49b3-a1e0-c17938569b02`. No remote D1 migration ran. The landing page had no build marker, so live source-SHA readback is unverified.
- CI warnings: full lint reported **29 warnings, 0 errors**, matching the prior baseline count; retain all 29 for Manager's D22.10 classification (none suppressed). GitHub also annotated `actions/checkout@v4` and `actions/setup-node@v4` Node.js 20 deprecation / forced Node.js 24, and setup-node post-cleanup emitted Node `punycode` DEP0040 deprecation warnings.

## Prior D22.8 architecture batch evidence

| Unit | Source SHA / exact CI | Extracted or corrected owner; responsibility retained |
| --- | --- | --- |
| FE-17R1 | `69c756cf4344d75418da46e9fa78f73f3adbce52` / [46266391854](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46266391854); deploy `acb2c32b-0273-4bdc-9fd2-5eae5636bca7` | Hook-owned scoped draft reset/generation guard; current task corrects its remaining committed getter lifecycle. |
| FE-15A | `4a801a7ca578c8644d86e94167d822f81ec40daf` / [46268551240](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46268551240); deploy `4e4da621-bf96-48b1-ad86-f71218a5374c` | `TargetCardPicker` and directly owned presentation helpers extracted; GameRoom keeps draft and submission ownership. |
| FE-15B | `17ee104b894960273500556489cc038398437b45` / [46270462642](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46270462642); deploy `90ddb11a-10d4-4a39-8d54-25692f89f77f` | `OpponentPublicInspector` presentation extracted; GameRoom keeps authorization, public projection, dismissal and layout/measurement lifecycle. |
| FE-16 | `fedec83ed4513e7c574d0fe177a14ba41c017a24` / [46273224759](https://github.com/dmoneyUK/three-kingdoms/actions/runs/46273224759); deploy `0638577b-a64b-4fa8-a317-62a36f24c1b0` | `PublicCardAnnouncement` and exclusive pure helpers extracted; router callers and `publicCardJourneyServices` remain the single lifecycle owner. |

PERF-01A remains `CLOSED_UNMEASURED`; FE-14A/B remain `CLOSED_NO_MERGE` with their distinct legitimate lifecycles unimplemented. The D22.10 Manager final gate owns the independent architecture review, prior-owner retirement audit, classification of the 29 lint warnings, closure report and actual device acceptance checklist. Stop here for that review.
