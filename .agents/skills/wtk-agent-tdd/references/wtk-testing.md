# WTK test design and boundary fakes

Adapted from Matt Pocock's TDD skill's `tests.md` and `mocking.md`; see [UPSTREAM.md](../UPSTREAM.md) and [LICENSE](../LICENSE).

## Choose a behavior seam

A useful test states the capability or safety outcome a caller observes and should survive an internal refactor. Prefer the authorized public API, normal Worker entry point, or established integration harness. Expected values must come from the task contract, rule reference, recorded protocol, or known literal, not from recomputing the implementation's algorithm.

Do not make a private helper's call count, internal collaborator order, or current source structure the behavior under test. Use an internal seam only if the task contract explicitly names it or the behavior cannot be observed through the agreed public seam, and keep that proof separate from public behavior coverage.

## WTK persistence and runtime evidence

For real game/runtime obligations, use the local Worker/D1/DO/Queue harness already approved by the contract. If the requirement is atomicity or recovery, assert the user-visible action/result and the exact storage/runtime invariants required by the contract. Direct D1 reads are justified for those invariants, but must not become a substitute for exercising the real action path. Seed only through the established legal fixture helpers unless the contract explicitly permits a narrower low-level state setup.

Preserve existing assertions for authorization, privacy, actor/revision fencing, retries, physical-card conservation, and terminal or continuation state. Never remove an assertion merely because it complicates the TDD cycle.

## Boundary fakes

Prefer real test services for WTK modules and storage. Do not mock application-owned modules, the canonical executor, a WTK scheduler, or another internal collaborator. If a boundary fake is necessary, keep it at an external boundary (for example, time or a remote provider), and make its responses/errors match the documented or observed contract. Avoid conditional, over-permissive fakes that can only make the test pass.
