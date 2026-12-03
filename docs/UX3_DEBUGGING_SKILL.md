# WTK UX3 — Independent Debugging Skill (UX3-DEBUG-02)

> **Owner-directed autonomous CI repair policy (2026-12-01 14:48 UTC; standing UX3 rule):** An authorized correction budget is advance permission to complete the ordinary implementation/test/CI repair loop, not a per-attempt approval checkpoint. Default one complete initial material commit + at most four material CI repair/diagnostic commits (five total); an explicitly different task budget applies as recorded. Agent independently investigates failures, obtains missing evidence via safe scoped diagnostic changes if necessary, tests, commits, runs exact-SHA CI and continues until green, budget exhausted or a genuine boundary. Incomplete root-cause evidence or a failed run alone is not a STOP condition; First-Divergence is an investigation requirement, not human signoff. No speculative product patch, no cosmetic trigger commit, no weakened test or deployment gate, no deterministic unchanged-SHA rerun; existing one justified transient same-SHA retry remains separate. Escalate only genuine scope/architecture/security/privacy/resource conflicts or no safe meaningful in-scope evidence step after investigation; no routine Manager or Owner approval between repairs. Final Manager review and Owner device acceptance remain. This rule supersedes historical routine per-attempt stop/approval wording, not actual task scope, budget, explicit safety boundaries or batch-end gates. No permission to self-select new work.

**Owner-directed process change · 2026-11-30 07:55 UTC.** Applies to every authorized UX3 implementation, regression and CI correction. The Coding Agent owns first-line diagnosis of its implementation and tests. The Manager independently reviews evidence, designs architecture and resolves genuinely ambiguous decisions; the Manager is not the Agent's routine debugger.

This is a permanent execution method, not a task queue or new permission. Read [UX3_DESIGN.md](UX3_DESIGN.md) for the latest released task and its exact source/scope/budget/STOP gates, [UX3_AGENT_WORKFLOW.md](UX3_AGENT_WORKFLOW.md) for delivery rules, and AGENTS.md plus relevant pinned UX2 contracts for gameplay/privacy. Task-specific scope and budget win over generic examples; the latest Owner automatic repair policy supersedes older routine per-attempt human checkpoints. No extra source paths, CI retries, deployments, server changes, new resources or local browser permission are granted by this skill.

## 1. Non-negotiable principle

A failing assertion is an observation, not a root cause. A passing assertion is not necessarily evidence of the intended behavior. Treat production code, fixture, test oracle, instrumentation, timing and environment as equally capable of being wrong.

Before changing anything, independently answer: **What did the application actually do? What should it have done under the authoritative contract? What is the first divergence? What evidence distinguishes the cause from alternatives?**

Never stop at merely reporting a failed line when its source and caller can be inspected within the released task. Never ask the Manager to choose between obvious, source-proven same-task test corrections. Do not guess a product/architecture decision to avoid asking.

## 2. Mandatory investigation loop (before each correction)

### Step 1 — Pin and read evidence
- Verify current branch, clean/preserved worktree, material source SHA, docs-only changes, exact workflow/run/attempt and failed job. Compare latest source with the previous known result; do not assume a docs commit or a different branch deployed this code.
- Read the full relevant failure log, first failing assertion and its preceding setup/action, expected/actual values, retries and existing sanitized trace/DOM evidence. For batch failures identify the first transport/process failure and subsequent cascade. Capture bounded relevant evidence; never paste credentials, private hands or raw session data.
- Identify which assertions actually executed and which were never reached. Record PASS, FAIL or NOT_REACHED separately.

### Step 2 — Challenge the test first
Read actual test setup, helpers, application contract and implementation together. Before diagnosing production, check all applicable items:
- **Authority:** correct room/viewer/actor/seat/token; valid current phase, legal action and response option at the moment of action; preceding Negation/trigger windows settled as required. Do not confuse a global CurrentAction with each viewer's legal actions.
- **Identity and data:** exact physical card/event/owner/scope/copy identity, authored fixtures, transformations/encoding and storage key construction.
- **Timing:** asynchronous fetch/React commits, trace flush, RAF, animations, timers, DOM lifecycle and legitimate retirement. Compare simultaneous DOM state in one sample; poll a genuine eventual invariant, not an obsolete snapshot. Capture transient first-paint evidence before triggering the action. Never inflate timeout as the sole repair.
- **Instrumentation:** observer and interceptors installed before the event, correct viewer, actual encoded keys, actual computed CSS hiding, proper cleanup; do not assume injected DOM or CSS survives hydration. No reparenting/removal of React-owned nodes; do not manufacture authoritative state.
- **Oracle:** check the externally observable invariant, not a particular internal trace reason unless that exact branch is the subject of a deterministic test. Preserve identity, privacy, real visible delivery, clocks, arrival and legal progression. A trace not present is not itself evidence of a functional failure; a visible DOM node is not proof of real paint or authority.

### Step 3 — Trace the complete relevant production path
Follow actual imports, callers, props, store/projection and renderer/lifecycle contracts to the first rejected predicate. Check defining file and consumer, not only matching strings or the failing test line. For UI failures distinguish server accepted action, projection, event freshness, current generation, measurement/coordinate space, real DOM paint, clock/hold, move/park/retirement. For privacy distinguish participant projection, viewer role, private face, actual visible frame, seen persistence and remount. For missing runtime names inspect the actual AST/value scope and existing definition owner. Record file:line and actual predicate inputs when observable.

### Step 4 — Classify before editing
Use exactly one primary classification for each independent failure, with secondary causes if demonstrated:
- TEST_DEFECT — wrong setup, oracle, identity, timing or instrumentation proven from source/evidence.
- PRODUCT_DEFECT — authoritative behavior or invariant actually violated; pinpoint the first broken contract.
- ENVIRONMENT_FAILURE — actual build/service/transport/resource failure evidence; distinguish likely category from confirmed exact cause.
- UNRESOLVED — evidence cannot distinguish causes; specify missing fact and a minimal safe way to obtain it.

Write a concise diagnosis ledger **before** material correction. For each row state expected/actual, first divergence, source references, alternatives ruled out, classification, smallest proposed correction, regression proof and scope decision. A confirmed test defect does not establish the product passes; assertions after it remain NOT_REACHED. Do not claim certainty from plausible explanations.

### Step 5 — Establish smallest reproduction
Use existing focused Node/TypeScript/production-consumer harnesses and existing CI Browser fixtures. Prefer deterministic actual production code, with controlled inputs/clock and clear before/after evidence. A test that copies the implementation or only checks source text is not a runtime regression.
- Clean real-play browser flows test legal actual actions and actual rendering/continuation; deterministic mounted tests cover identity/visibility/clock/cleanup faults. If a fault must be tested in Browser, isolate it from normal play and prove the corruption remains active.
- A test correction should demonstrate why the old assertion was invalid and the replacement measures the same intended invariant; no need to deliberately break production to get a red result.
- A product correction needs red→green targeted reproduction where feasible; if impossible under current permissions, explain why and collect the narrow missing evidence before changing behavior. Do not submit speculative production patches.
- Existing standing local restriction: focused non-browser tests/lint/syntax/diff allowed; zero Agent-initiated local UI/browser/device tests unless Owner explicitly authorizes an exception. Do not run full local suites by default. CI Browser remains required.

### Step 6 — Minimal source or test correction
Fix the first proven cause, preserve all working behaviors and unrelated tests. For a test defect do not touch production. For a product defect retain the authoritative rule and correct the implementation, not the expected result. Use existing helpers/owners; no dummy variables, broad fallback, forced visibility, suppressed errors, disabled tests, changed tolerances or generic refactoring as fixes.
- Within the released task, directly implement unambiguous test and implementation corrections that the task authorizes; no routine Manager approval for each line.
- If a task restricts production paths or requires a specific reproduction before change, obey that restriction. If evidence reveals a need outside scope, finish independent authorized analysis and report exact first divergence, expected owner/contract, alternatives and proposed minimal correction. Escalate only the actual decision, not generic investigation.
- Preserve all previous valid red/green evidence. For coverage moved from Browser to a mounted production test, provide explicit scenario-to-test mapping and demonstrate equivalent real invariant coverage.

### Step 7 — Verify, deliver and decide
Before push: read the final diff as a reviewer; verify every changed line belongs to diagnosed causes; run affected focused tests, semantic binding checks when relevant, targeted lint/syntax and git diff --check. Record counts and any unchanged baseline diagnostics. Verify no weakened assertion or missing case. Commit coherent material correction within active task limits; exact-SHA CI all required jobs. No cosmetic push to trigger CI; no deterministic unchanged retry. One justified transient retry only if current task permits it. Do not deploy outside released D17 or bypass a failed gate.
After CI, update the ledger with actual evidence and NOT_REACHED items. Follow current task STOP/batch rules. If further repairs are authorized, repeat the loop only with new evidence and a new supported hypothesis; otherwise stop for Manager review. If the same deterministic failure recurs without new evidence, independently seek a different safe in-scope diagnostic/reproduction step; use remaining repair budget to acquire meaningful evidence when available. Stop only if no such step remains, a genuine boundary is reached, or the budget is exhausted. Do not cycle or require human signoff on ordinary repairs. Never mark technical or Owner acceptance yourself.

## 3. Examples from HOTFIX-01 (historical, not new task authority)

| Observation | First check | Correct interpretation |
| --- | --- | --- |
| Retaliation persistent key = 1, interceptor count = 0 | Compare encoded scope construction with raw-prefix interceptor | Test instrumentation defect; observer privacy not yet verified. |
| Green Dragon response actor incorrect before first Attack | Inspect CurrentAction and when response authority actually exists | Test precondition defect; assert defender response only after Attack. |
| Table generation 20, later primary generation 25 | Read both plus PAC in same DOM sample | Sequential values do not prove simultaneous mismatch; still require actual convergence. |
| Scaled Equipment clock started, trace target undefined | Inspect trace flush and capture exact event's geometry | Test may read before persistence; real arrival remains unverified until tested. |
| DrawTwo PARKED with matching primary/table identity, H4 pending | Inspect first consumer guard and live Console/board/target rects | Real visible-delivery failure; source seam inconsistency is a hypothesis until matching runtime/reproduction evidence. |
| 72 consecutive fetch failures after a previously successful API test | Locate first transport error and process logs | Likely service interruption, not 72 separate rule defects; exact process cause may remain unknown. |

## 4. Required Handover format (short, evidence-focused)

Use Agent-owned UX3_HANDOVER.md. Maintain one current unit; archive older evidence via Git history or compact references. Include:

- Task ID / authorized correction / baseline + new material SHA / scope & remaining budget / exact workflow run and jobs.
- Diagnosis ledger: one row per failure: **case | expected | actual/first failed predicate | source references | classification + confidence | minimal correction | before/after verification | remaining NOT_REACHED**.
- What is independently confirmed versus suspected; unresolved facts and actual Manager decision needed (if any).
- Focused checks and full CI counts, warnings, regression mapping if coverage changed, deployment outcome and exact source attribution. Distinguish code fixed, CI green, deployed and Owner accepted.
- Explicit STOP or next action under the current Design contract. No invented results, no requests to approve already-authorized work.

## 5. Responsibility boundary

Agent owns implementation-level analysis, test correctness, evidence collection, ordinary authorized bug fixes and honest CI reports. Manager owns architecture and behavior/authority decisions, scope release, independent review and final technical acceptance. Owner owns task and resource authorization and final physical-device acceptance. This skill does not grant the Agent architecture redesign, other branches, game-rule changes, privacy weakening, local browser permissions, or permission to proceed past a genuine safety/scope or final review checkpoint; ordinary per-attempt signoff is not required.

**Definition of good debugging:** fewer unsupported hypotheses and repeated CI runs, exact first-cause evidence, smallest validated fix, preserved tests, and actual playable behavior — not merely a green pipeline.
