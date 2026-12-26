# WTK AI Player — Roadmap

## R81 · 2026-12-26 · Manager delivery record

- **FND-CONT-01B1** protected v3 transport/ordinal/single-Alarm component: scoped source `55532552b308e83bce479b6325905e31dc72ff5d` and Handover `16f283ed375672e3a4fdfeffcb749cdc54c24d4c` reviewed for the delivered component. Existing build, wire, ordinal and real same-store phase-resume evidence reused. The phase-resume witness uses the retained local 02D2A capability; no full Main promotion or B2/Work activation is claimed. Main `3bffe5844c35faae682daac910c1a32069cebe25` is synchronized. The READ-01B fixture compatibility correction `177f8a2c6cb7c10970ccb09a1d3b3af77d324810` has natural CI `51996881208` in progress at this checkpoint.
- **Shared route ownership** is released to UX for WP4-A GET response representation. AI CONT owns its Worker transport files. FND-CONT-01B2 still requires the actual 05A1/A2 and relevant writer Main capabilities and the applicable formal fence; preserve the existing local candidate and do not promote it as a complete Main leaf.

---

Revision R80 · Manager-owned · 2026-12-21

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
