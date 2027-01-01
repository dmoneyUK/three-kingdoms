# WTK AI Player — Roadmap

Current assignments and recovery ownership are in the [Manager Handover](AI_PLAYER_MANAGER_HANDOVER.md). This roadmap retains durable delivery history.

## R85 · 2027-01-01 · Dauntless delivery and remaining proof

- **Main.** [#288](https://github.com/dmoneyUK/three-kingdoms/pull/288) merged ordinary no-Discard lethal Dauntless as `16fe9999126b739b9e81e54963dcd781ea1b15fe8` after required PR checks passed. [Main run 53214213487](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53214213487) reports pending with no jobs at this checkpoint. Deployment is unverified. The no-Discard history retains 1 setup and 2 actual failures.
- **Scoped PR.** [#291](https://github.com/dmoneyUK/three-kingdoms/pull/291) head `4daecef97324206cb5a00b2fbd6cc5f46e6ca3f1` contains the reviewed paid-Discard material from `627e1b04`. Original local focused 1/1 included same-store restart. [Required CI](https://github.com/dmoneyUK/three-kingdoms/actions/runs/53214730848) failed because the test required the local-only restart control in CI. No merge or deployment. Preserve the local restart proof and required CI checks.
- **Unfinished.** Fankui source `65c7afff98e66e6d9f91bc8114ce3211117c2029` reached the real choice but returned 503. Its focused failed once after the retained 1 setup + 8 actual failures. No product acceptance. [The no-rescue public proof review](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-8293650519) identified a separate missing typed link. The gameplay continuation does not supply that proof. #291's timed handoff does not establish that the next turn has begun.
- **Other limits.** C07 specialist work remains paused until a natural CI failure supplies evidence. No threshold or CI changes. Current ownership, WIP and next steps are in the [Manager Handover](AI_PLAYER_MANAGER_HANDOVER.md) and role-owned handovers.

This record creates no new implementation or release authority.

---

## R84 · 2026-12-28 · Ordinary discard handoff and release boundary

- **FND-PORT-04B1 / AI-18:** Master §2.5 released ordinary Human/Test over-limit discard and the next living turn. Manager accepted the scoped candidate in [#172](https://github.com/dmoneyUK/three-kingdoms/pull/172) at PR head `6ce9b11853389a1ac7e51d73ad77977ca6e24706`. The original Worker/D1/DO/Queue case passed 1/1 for exact physical discard, same-store restart, next living seat, receipt/ACK and card conservation. The required PR Lint, API and Browser checks passed in [run 52336581269](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52336581269). This is scoped acceptance for Main, with no Main merge or deployment claimed.
- **Release decision:** #172 remains open. Its normal merge would create a new Main commit containing [#170](https://github.com/dmoneyUK/three-kingdoms/pull/170), whose [Main run](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52315847110) skipped deployment after the C07/D64 API timeout. Owner and Architect are handling that release decision. Retain the green PR head until the decision is available. Any authorized merge follows R7 and normal Main CI/CD.
- **Next boundary:** UX has independently checked the local Human client against #172 at `a894fbb6027c40c52c68cc81601ea4e86cec455e` and will integrate its scoped changes after the server reaches Main. 04B2 needs the applicable 04B1 and other named Main predecessors plus its own released scope. Nested triggers, Bot/Work, formal migration and activation remain outside §2.5. The shared dying expiry proof and inactive Draw classifier do not establish WP5-C2/C3 retirement.

This record creates no new task or release authority. The R83 record below describes the earlier checkpoint.

---

## Historical R83 · 2026-12-28 · Manager delivery record

- [#159](https://github.com/dmoneyUK/three-kingdoms/pull/159) (`5d15a2c4`) delivers ordinary Human/Test lethal damage, shared DYING_PEACH rescue or decline, and defeat or recovery through protected continuation. [#161](https://github.com/dmoneyUK/three-kingdoms/pull/161) (`d6965102`) consumes the matching server-owned shared-window expiry proof. Nested rescue remains open.
- [#162](https://github.com/dmoneyUK/three-kingdoms/pull/162) (`75138d97`) delivers protected ordinary Human/Test idle expiry through W14. The authorized all-Bot stop is outside this delivery. [#163](https://github.com/dmoneyUK/three-kingdoms/pull/163) (`5b623bea`) adds regression evidence for actual Standard victory after the protected defeat path. It does not add a new gameplay producer.
- The four PR heads passed their required Lint, API and Browser checks. The Main runs for #162 and #163 succeeded ([#162](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52293424614), [#163](https://github.com/dmoneyUK/three-kingdoms/actions/runs/52295723295)). Release observations remain separate from scope acceptance. The [product scorecard](WTK_PRODUCT_DELIVERY_SCORECARD.md) owns coverage.
- **Next boundaries:** ordinary over-limit discard and next-seat handoff need the requested narrow Owner decision. This holds only that behavior. WP5-C2 has no proven positive-deadline non-shared dying owner, and WP5-C3 has no completed CONT-C3 no-client/restart proof. Do not retire their existing client paths from shared-window expiry ownership or the inactive Draw classifier. 05A1/05B and wider Work remain subject to the applicable formal fence and named predecessors.
- The Manager retains the next-action responsibility through handoff. Continue any independently authorized ready unit, and take a true technical blocker directly to the AI Architect. After three same-test failures or three failed repairs of the same problem, stop that item, preserve the counts and evidence, and obtain a concrete fix or discriminating diagnosis before resuming. See [communication §6.1](MANAGER_CODING_AGENT_COMMUNICATION_GUIDE.md#61-responsibility-during-a-handoff).

This record does not grant new implementation or activation authority. Current Master §2.2, direct Owner decisions and the AI Design govern scope. The R82 record below is historical.

---

## R82 · 2026-12-28 · Manager delivery record

- **Main:** [#140](https://github.com/dmoneyUK/three-kingdoms/pull/140) delivers the selected Human/Test Guo Jia Legacy behavior; [#143](https://github.com/dmoneyUK/three-kingdoms/pull/143) delivers the selected Zhuge Liang Stargazing behavior. Their client counterparts are [#142](https://github.com/dmoneyUK/three-kingdoms/pull/142) and [#147](https://github.com/dmoneyUK/three-kingdoms/pull/147). These scoped deliveries do not close the full technical leaves or enable other modes. The [product scorecard](WTK_PRODUCT_DELIVERY_SCORECARD.md) owns current coverage and the [GPP status](GAME_PRODUCT_PLANNER_STATUS.md) records release observations.
- **Current AI work:** the approved ordinary Human/Test lethal, rescue or decline, defeat or recovery behavior is being integrated through the actual shared DYING_PEACH window. The protected W11 → W07/W08/W09 → W12 and continuation must preserve priority, physical cards, private choices, receipts and ACK. The local rescue/defeat planner is an integration input, not a Main capability or a completed acceptance. The Manager reviews the combined behavior before a scoped PR; UX consumes the actual viewer-scoped interface when available.
- **Next:** retain the existing isolated implementation and failure counts, resolve only the concrete integration issues, then review the exact source and focused evidence and use normal R7 PR/CI. Nested rescue, Bot/Work, migrations and activation remain outside this scope. Keep the three-failure/three-repair stop and preserve unrelated work.

This record does not grant implementation or activation authority. Current Master §2.2, direct Owner decisions and the AI Design govern scope. The preceding [R81 feature-branch record](https://github.com/dmoneyUK/three-kingdoms/blob/5f5c90d7f3f696a6f09095204e460bb45d034c7a/docs/AI_PLAYER_ROADMAP.md) retains the earlier local evidence; its pending statuses are historical.

---

## Historical R80 record · 2026-12-21

The following R80 record is historical. Its execution order, reservations, and counts describe that checkpoint only.

## R80 · Current execution order

1. **FND-PORT-03A / A04 — local AI evidence updated; full leaf remains open.** H/N focused Worker/D1/DO/Queue cases, two-seat denial, and same-store restart/deadline continuation have reported local passes. The Manager passed only the bounded APC-332 local correction. Exact local source checkpoint `df25d4b81de158cf0481a4e22a5a475e1ecfd549`; current task Handover `a675f3b83773e9ef747a143d7b59ed73e5962c50`. Full 03A/A04 is not accepted for Main; UX real-reader verification and all remaining original §2.2 criteria remain distinct. No source push, CI, Staging, or deployment occurred.
2. **WP2-B C — AI support delivered locally; UX assertion Agent ACKed, preflight pending.** Support commit `d3857f7bef32546ee0a3a0e58ae7e5da1f383c42` passed one real local Worker/D1 scenario covering retry success, retry exhaustion after two lawful mutations, and same-value replay. UX confirms its Agent ACK; exact worktree preflight and Manager ACTIVE remain pending, and no assertion implementation or C test has started. The immutable c75abee reader/import closure was verified. This is support-slice evidence, not WP2-B C acceptance. UX owns assertions in `tests/api/lobby-heroes-wei.test.mjs`; AI owns the two local support files. Main does not yet contain the pinned reader closure, so the support commit is not a standalone Main PR.
3. **FND-PORT-02D2A — retain the authorized local candidate; resume only after shared-path ownership clears.** Owner's Master R1 §2.2 scope remains active. Existing candidate commit `3b73b99cf16e17a8848fae3276d3c11f6fbf2ee2` is preserved, but its old worktree has 863 missing tracked paths and must not be used for edits. Re-establish a complete isolated worktree, sync latest Main, and retain the candidate before implementation. Its route/writer overlap must be serialized with A04 and UX WP3-A.

The current shared write reservation includes AI canonical/route paths in the local A04 candidate. UX WP2-B assertions use a separate test file. Under the new D22.91 fresh-scope clarification, UX WP3-A D remains stopped only at the actual `app/api/rooms/route.ts` reservation. The UX worktree is frozen at `f093dbadbad2df6985d4f4cee18d417c39358b91` with one unvalidated `app/api/rooms/read-projection.ts` WIP; resume only after an exact route-release SHA. No shared Staging work is in progress.

## Gates

- **Development:** released scope, complete contract, usable dependency seam.
- **Component Acceptance:** independent review of the component and required evidence.
- **Integration:** actual selected producer/consumer, grant, receipt, and continuation evidence.
- **Activation:** separately authorized fleet, rollback, and environment checks.

Future Integration or Activation does not block eligible Development. A local proof or support slice does not imply Component Acceptance, Main integration, or activation.

## Accepted Main baseline

- AI Player: **11/53** accepted leaves.
- UX3: **3/19** accepted leaves.
- Combined: **14/72**. These are task counts, not effort or whole-game completion.

Latest Main is `55e1a73b83808b1261c12b29114297baf573bf6e`. PR [#84](https://github.com/dmoneyUK/three-kingdoms/pull/84) adds only the UX D22.91 WP3-A fresh-scope clarification and Manager frontier; it has no applicable checks and does not change leaf counts. AI Roadmap PRs [#82](https://github.com/dmoneyUK/three-kingdoms/pull/82) and [#83](https://github.com/dmoneyUK/three-kingdoms/pull/83) record the current AI frontier. The local A04 and WP2-B support commits do not change Main counts.

## Authority and evidence

Main Master R1 §§2–2.2, AI Design, and current UX D22.91 govern scope. D22.91's fresh projection clarification does not release AI's route reservation or authorize route integration. This ledger grants no additional execution, activation, or deployment authority. Keep the three-failure stop and Architect-directed diagnosis rule. Do not reset prior counters or infer acceptance from a passing focused test.

The original A04 and WP2-B C contract evidence remains controlling. Preserve local logs and exact SHAs; do not repeat valid cases without a concrete gap. Local support tests do not replace UX's real-reader assertions, and local A04 evidence does not close the whole leaf until all named §2.2 requirements and consumer verification are satisfied.
