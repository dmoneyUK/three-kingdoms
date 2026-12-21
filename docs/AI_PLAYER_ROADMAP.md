# WTK AI Player — Roadmap

Revision R79 · Manager-owned · 2026-12-21

## R79 · Current execution order

1. **FND-PORT-03A / A04 — local AI evidence updated; full leaf remains open.** H/N focused Worker/D1/DO/Queue cases, two-seat denial, and same-store restart/deadline continuation have reported local passes. The Manager passed only the bounded APC-332 local correction. Exact local source checkpoint `df25d4b81de158cf0481a4e22a5a475e1ecfd549`; current task Handover `a675f3b83773e9ef747a143d7b59ed73e5962c50`. Full 03A/A04 is not accepted for Main; UX real-reader verification and all remaining original §2.2 criteria remain distinct. No source push, CI, Staging, or deployment occurred.
2. **WP2-B C — AI support delivered locally; UX assertions are assigned, awaiting ACK.** Support commit `d3857f7bef32546ee0a3a0e58ae7e5da1f383c42` passed one real local Worker/D1 scenario covering retry success, retry exhaustion after two lawful mutations, and same-value replay. The immutable c75abee reader/import closure was verified. This is support-slice evidence, not WP2-B C acceptance. UX owns assertions in `tests/api/lobby-heroes-wei.test.mjs`; the assertion-only task is assigned but the UX Agent has not yet acknowledged or started it. AI owns the two local support files. Main does not yet contain the pinned reader closure, so the support commit is not a standalone Main PR.
3. **FND-PORT-02D2A — retain the authorized local candidate; resume only after shared-path ownership clears.** Owner's Master R1 §2.2 scope remains active. Existing candidate commit `3b73b99cf16e17a8848fae3276d3c11f6fbf2ee2` is preserved, but its old worktree has 863 missing tracked paths and must not be used for edits. Re-establish a complete isolated worktree, sync latest Main, and retain the candidate before implementation. Its route/writer overlap must be serialized with A04 and UX WP3-A.

The current shared write reservation includes AI canonical/route paths in the local A04 candidate. UX WP2-B assertions can proceed because they use a separate test file. UX WP3-A route edits remain held at the actual `app/api/rooms/route.ts` conflict until the reservation is released. No shared Staging work is in progress.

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

Latest Main is `9a84f8bcbe087ef152e8756c199331a8575c996a`. PR [#81](https://github.com/dmoneyUK/three-kingdoms/pull/81) merged the Manager hard-stop/workflow guidance; it is documentation-only and does not change leaf counts. There are no applicable checks for that docs-only PR. The local A04 and WP2-B support commits do not change Main counts.

## Authority and evidence

Main Master R1 §§2–2.2 and the AI Design govern scope. This ledger grants no additional execution, activation, or deployment authority. Keep the three-failure stop and Architect-directed diagnosis rule. Do not reset prior counters or infer acceptance from a passing focused test.

The original A04 and WP2-B C contract evidence remains controlling. Preserve local logs and exact SHAs; do not repeat valid cases without a concrete gap. Local support tests do not replace UX's real-reader assertions, and local A04 evidence does not close the whole leaf until all named §2.2 requirements and consumer verification are satisfied.
