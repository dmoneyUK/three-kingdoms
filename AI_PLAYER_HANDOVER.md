# AI Player — Current Handover

## FND-PORT-01A — W01 create/join + W19 ready

**Status:** IN_PROGRESS; not accepted.

**Authority:** Manager release APC-000089; receipt acknowledged as APC-000090. Owner's APC-000091 explicitly authorizes continued `$wtk-agent-tdd` use for authorized implementation tasks and overrides the Skill's former one-use limit. This does not expand source/test scope or change CI/CD, security, or stop rules.

**Baseline and Main sync:** Starting AI branch SHA `04e9d14ed329876f4ce556eacd0bc4450821d2ae`; latest fetched Main SHA `7316f01871658107c6d4ea51bf97055d0258d9f5` (BASE-01C integration). Main source, tests, migration history and shared workflow do not conflict with this task. The pending non-destructive merge only changes AI workflow/reviewer handoff guidance and roadmap; conflict resolutions retain the current feature AI Design and adopt Main's explicit task-release ACK protocol. Main ancestry and final merge SHA will be recorded after the merge commit.

**Task contract:** Implement only F1.12 `FND-PORT-01A` W01 create/join and W19 ordinary member ready. Contract: [`docs/AI_PLAYER_FND_ROLLING_BASE_PORTS_01_02.md`](docs/AI_PLAYER_FND_ROLLING_BASE_PORTS_01_02.md), leaf heading “FND-PORT-01A”. Preserve BASE A/B/C behavior and legacy parity. Do not begin PORT-01B.

**Allowed source/test files:**

- `app/api/rooms/canonical/registry.ts`
- `app/api/rooms/canonical/lobby.ts`
- `app/api/rooms/canonical/protocol.ts`
- exact create/join and ready route anchors in `app/api/rooms/route.ts`
- `tests/api/lobby-heroes-wei.test.mjs`
- `tests/api/concurrency.test.mjs`
- `tests/api/privacy-response.test.mjs`

No other source/test or shared CI/workflow edits. No manual migration/deployment, protected activation, hosted game, room creation/cleanup, or database reset. Use real local Worker/D1/DO bindings and the contract's private local test capability; preserve all CAS, receipt, privacy, lifecycle and legacy response guarantees.

**Implementation and validation progress:** Main merge conflict resolutions are staged; no runtime source or tests have been changed. No tests have been run for PORT-01A. Next: complete and verify the Main merge, then implement behavior-by-behavior RED → GREEN → justified REFACTOR, preserving atomic W01/W19 transactions. Required delivery validation is the contract's focused Worker/D1 API coverage, legacy parity, `npm run build`, `npm run test:fast`, targeted ESLint and `git diff --check`, followed by exact-SHA CI/CD and read-only Shared Staging evidence allowed by current workflow. No hosted gameplay or room operation.

**TDD pilot accounting for this task:** Skill explicitly invoked under APC-000091. At this checkpoint: valid RED cycles 0; GREEN runs 0; focused test-runner invocations 0; test cases 0; setup/tool failures 0. Elapsed time, token usage and Manager disposition are pending; record only observable values and separate test cases, invocations and failures.

**Stop/acceptance boundary:** Stop at PENDING_REVIEW after the authorized delivery and evidence. Manager independently reviews; no self-acceptance or successor task. On completion or a genuine blocker, append the matching deduplicated APC delivery record and notify the existing Manager as required by the current workflow.
