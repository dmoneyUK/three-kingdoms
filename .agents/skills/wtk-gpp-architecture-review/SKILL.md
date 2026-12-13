---
name: wtk-gpp-architecture-review
description: Explicit GPP-only review of one real shared architecture design, interface, dependency or unresolved shared proof question. Never use automatically or for ordinary domain engineering review.
disable-model-invocation: true
metadata:
  version: "0.1.0"
  owner: "GPP"
  allowed-role: "GPP"
  status: "pilot"
---

# WTK GPP architecture review

## 0. Entry gate

Use only when explicitly invoked by the Owner for the current GPP session (including the named WTK GPP Skill Pilot). Establish role from explicit session assignment and current GPP authority, independent of branch/worktree/Git identity. If role or invocation is absent, uncertain or incompatible, stop; do not dispatch or delegate. No implicit chaining. Other roles may inspect this file but must not execute this skill. Follow [repository skill policy](../README.md).

This is a read-first review method, not new authority or approval. Preserve Owner decisions, [GPP Guide](../../../docs/GAME_PRODUCT_PLANNER_GUIDE.md), [ADR-007](../../../docs/GPP_READ_WRITE_ARCHITECTURE.md), [Writer Projection Matrix](../../../docs/GPP_WRITER_PROJECTION_MATRIX.md), exact AI/UX contracts, R7, and Manager-led delivery. Existing role boundaries, finite allowances and STOP gates remain unchanged. Ordinary defects, implementation acceptance and PR promotion belong to Manager; no routine GPP gate. Do not reopen closed proof/tasks or review accepted code again merely to try the skill.

## 1. Scope, baseline, evidence

Name one open shared question and the decision or capability handoff it affects. If no real shared question exists, stop without broadening scope. Check latest Main, AI, UX3, relevant ledger and candidate refs. Pin actual material SHAs, relevant blob SHA/diff, current ownership/authority and exact contract section. Reuse still-valid evidence; inspect only changed interfaces, real consumers, relevant tests and call paths. Read full necessary contract sections if baseline unreliable. Separate design, source, reported evidence, independently observed results, and live deployment. Do not count mocks as real D1/DO/Queue proof.

## 2. Review interface depth, not file count

Use upstream concepts as a lens, not replacement WTK terminology:
- **Module** = implementation plus interface; **interface** includes types, authority, invariants, ordering, error modes and cost/round trips. **Seam** is where callers cross that interface; adapter is a concrete implementation at a seam.
- **Depth/leverage**: can callers safely use capability without knowing implementation details? **Locality**: does one change/fix stay with one owner? Apply deletion test: would deleting the module remove needless indirection or redistribute invariants across callers? A small helper can be valuable; a large implementation can still leak complexity.
- Trace producer -> seam -> actual consumer(s) -> observable behavior/test. Identify who owns each fact/effect and where proof is enforced. Preserve canonical single Writer, Reader, Cache, Transport, Scheduler; no second owner, duplicate SQL/predicate, client legality or shadow state. Check exact grant/UUID/ActionRevision/S/P as relevant, privacy, failure closure, conservation, idempotency, concurrency, atomicity, event order and compatibility. Scope to affected invariant, not a full matrix re-audit.
- Distinguish in-process, local-substitutable, owned remote and external dependencies. Extra ports/adapters need actual variation and benefit, not an arbitrary adapter count. Preserve platform-specific transactional and restart semantics. An interface-level test complements, never automatically deletes, required invariant/guard or real runtime tests.

## 3. Stress-test only unresolved decisions

Use a small dependency tree: facts first (inspect code/contracts), then open decisions whose prerequisites are settled. For each load-bearing branch, ask what happens on denial, stale/reused identity, failure/retry or ownership change as applicable. Compare existing seam with at most one meaningful alternative unless actual architectural trade-off warrants more. Prefer keep/no change when existing contract covers the risk. Record confidence and unknowns. Do not invent a new glossary, ADR series, fixture, rollout or Owner question. Only escalate a genuine unresolved shared conflict, material architecture decision or uncovered authority/risk; supply a recommendation and consequences. Do not ask the Owner to re-approve known decisions or resolve discoverable facts.

## 4. Outcome and stop

Report concise immutable evidence, actual owner, contract disposition (consistent / real conflict / not established), one actionable cross-domain handoff or genuine escalation if needed, and remaining evidence boundaries. Reuse existing Guide/ADR/Matrix/Status/Handover or existing channel only when material change warrants it. Do not write another design, backlog, acceptance ledger, mandatory HTML report or automatic refactor. No implementation, tests, deployment, cloud action, other-agent activation or task dispatch implied; use only separately authorized work. Manager continues eligible work and independently accepts. No new GPP signoff for compatible interfaces.

For a pilot, compare against existing review approach: what concrete question, ownership distinction or evidence gap did the lens reveal; was it already in contract; what unnecessary work was avoided; measured cost if available, otherwise explicitly unknown. A negative result is valid. Stop after the bounded question. See [upstream provenance](SOURCES.md); no upstream skill is invoked as a dependency.
