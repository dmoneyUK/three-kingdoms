# UX3 Coding Agent Handover

**Status:** `UX3-DRAW-JOURNEY-01-R5` is blocked at the DrawTwo actor-proof contract. Exact-SHA CI failed only in Browser Smoke; D17 was skipped. No more source edits until Manager resolves the bounded proof-contract/scope conflict. STOP for Manager review. Do not restart another task or resume W1. Owner iPhone acceptance remains separate.

**Authority/baseline:** `docs/UX3_DESIGN.md` D22.46 R5, `docs/UX3_AGENT_WORKFLOW.md` AUTO-05, and `docs/UX3_DEBUGGING_SKILL.md` UX3-DEBUG-01. R5 source commit: `0b32dfef74edf66ff9bb46e0ea117ce5181ff9a8`; pushed to `origin/ux3`. Exact source-SHA workflow: [run 47452307971](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47452307971).

## Delivered R5 changes

The sole source commit updates only the authorized paths: draw view, draw projection, draw-only GameRoom admission, focused Fast tests, existing real-gameplay Browser cases, and this handover. It fixes the scaled stationary footprint, interrupted-attempt consumption and live geometry checks, and fail-closed DrawTwo proof comparisons. No gameplay/API/server, shared layout/provider, CSS, workflow, or dependency files changed.

Local focused checks before push: draw Fast **23/23**, full-rule targeted ESLint **0 errors** (7 existing unrelated GameRoom hook warnings), Browser spec syntax and `git diff --check` passed. No local Browser/device run was performed.

## Exact-SHA CI evidence

Run `47452307971`, head SHA `0b32dfef74edf66ff9bb46e0ea117ce5181ff9a8`, completed with failure:

| Job | Job ID | Result |
| --- | ---: | --- |
| UX3 staging config guard | `145456937946` | PASS, 52/52 |
| Lint and fast tests | `145456937746` | PASS; both full-rule lint partitions, Build, Fast 1018/1018 |
| API tests | `145456937823` | PASS, 397/397 |
| Browser smoke | `145456937455` | FAIL, 16/17; real DrawTwo gain journey assertion failed on both attempts |
| Deploy UX3 to shared Worker | `145460290732` | SKIPPED; no deployment occurred |

First-divergence evidence from the failing DrawTwo case: the exact visible H4 existed, the table was visible (440×602), recipient portraits existed, no active physical journey was present, but there were no draw-journey markers or observer samples. Thus rendering geometry was not reached; this is a projection/admission failure, not evidence of a browser layout failure.

## UX3-DEBUG-01 root-cause analysis and decision needed

The test creates a real successful DrawTwo and verifies the server-persisted `CARD_DRAWN` outcome. In the production route, the DrawTwo root is appended at `app/api/rooms/route.ts:11612` via `addCardEvent(log, me.name, card)` with no `actorId` or root `publicFact`. `gameTimeline`/`timelineRecordFields` preserve the event fields and do not enrich an actor ID. The committed result at `app/api/rooms/route.ts:5220–5228` does carry the server-known actor and exact `rootEventId`/resolution binding.

At GameRoom ingress, `app/components/game/game-room.tsx:2447–2478` passes that root event and narrows only the existing public facts; it does not fabricate a root fact. `app/presentation/projection/public-draw-journey.ts:187–199` then correctly rejects this case under D22.46 because neither `root.actorId`, a raw validated root fact, nor a projected root fact exists. The H4 remains visible and truthful.

**Classification:** the Browser assertion is testing an explicitly required successful DrawTwo journey. The production event contract lacks the root actor proof required by the new fail-closed projection. This is a real public-proof contract gap; no evidence supports weakening the test or inferring an actor from a display name or resolution ID.

**Manager decision:** choose one bounded resolution before further R5 source work:

1. Expand the R5 allowlist to the DrawTwo root event construction in `app/api/rooms/route.ts`, persist its already-known public `actorId`, and add a focused API regression; or
2. Clarify that the exact validated committed result fact's actor plus its explicit `rootEventId` binding is sufficient proof of the root actor, and authorize the narrowly scoped projection/test change.

Either option requires an explicit proof-contract decision because route/API files are excluded from current R5 scope and D22.46 rejects name/resolution inference. The three authorized evidence-driven correction commits remain unused. No further correction CI run was started.

## Handoff

Remote `origin/ux3` was fetched after CI and still points to source SHA `0b32dfef74edf66ff9bb46e0ea117ce5181ff9a8`. After Manager resolves the proof-contract/scope issue, continue only within the resulting explicit R5 boundary, then run full exact-SHA CI and existing D17 deployment if all jobs pass. Do not manually deploy, migrate D1, create resources, or start another task. W1 remains paused.
