# WTK UX3 Handover

## W1 batch — released by UX3 D22.20 / D22.12

FE-18B2 → FE-18C1 → FE-18C2 → FE-18C3; advance only after each unit's exact-source five-job CI, D17 deployment, and handover checkpoint. Stop after FE-18C3 for independent Manager review. W2 remains unreleased. Preserve pending Owner iPhone acceptance for HAND-01, H4-01R and PACE-01R.

| Unit | Source / evidence | Status |
| --- | --- | --- |
| PACE-01R | `bdc71fcbdb7dd496a9237604fd72191737f5bba4`; run `46857671716`; Guard, Lint/Build/Fast 791/791, API 397/397, Browser 17/17, D17 deploy all passed; Worker `726d56b0-fcf8-4a8c-8e70-4cf6e1683d99` | Technically accepted in D22.20; Owner device pending |
| FE-18B2 | Base source `bdc71fcbdb7dd496a9237604fd72191737f5bba4`; current remote docs head `779a232c043ab38349c6bf9358948718e2137c48` | In progress; 1 initial material commit + up to 4 evidence-driven CI repair commits; 0 repair commits used |

## Current unit — FE-18B2 Equipment proofs

**Scope:** move only the seven equipment/Serpent Spear proof and frame-builder functions plus their six proof types from `app/page.tsx` to `app/presentation/proofs/equipment-proofs.ts`; update GameRoom imports; preserve the Axe proof compatibility export. Keep Kirin Bow candidate/action assembly in the page. No gameplay, copy, lifecycle, layout, CI or dependency changes.

**Moved symbol manifest:** all entries now live in `app/presentation/proofs/equipment-proofs.ts`.

| Symbols | Original page range at `bdc71fcb` |
| --- | --- |
| `VerifiedSerpentSpearAttackFrameProof`, `verifiedSerpentSpearAttackFrameForEvent`, `publicSerpentSpearAttackFrame` | 408–529 |
| `VerifiedRockCleavingAxeCostFrameProof`, `verifiedRockCleavingAxeCostFrameForEvent` | 646–721 |
| `VerifiedKirinBowEffectFrameProof`, `verifiedKirinBowEffectFrameForEvent` | 722–793 |
| `VerifiedFrostSwordEffectFrameProof`, `verifiedFrostSwordEffectFrameForEvent` | 853–932 |
| `VerifiedYinYangSwordsEffectFrameProof`, `verifiedYinYangSwordsEffectFrameForEvent` | 933–1003 |
| `VerifiedGreenDragonBladeEffectFrameProof`, `verifiedGreenDragonBladeEffectFrameForEvent` | 1004–1078 |

TypeScript AST comparison confirms all 13 declaration texts are byte-identical between B1 source `a4eb0132de9172ccc45360a5488ce410bae5a54d` and PACE green source `bdc71fcbdb7dd496a9237604fd72191737f5bba4`, then again between PACE source and the extracted module after normalizing only `export` modifiers. Imports now belong to the leaf module; production callers and call arguments remain in GameRoom.

| Failure / case | Expected | Actual / first divergence | Classification | Smallest correction / proof |
| --- | --- | --- | --- | --- |
| Serpent Spear frame-copy regression oracle | Assert authentic shared copy with physical Peach and Dodge faces | Runtime returns `Spear Owner used [Serpent Spear] to play [Attack] against Spear Target with [7♥ Peach] and [9♣ Dodge].`; first divergence was the new test expecting uppercase `SERPENT SPEAR` although the existing H4 copy contract uses title-case bracketed references | TEST_DEFECT — confirmed | Assertion now matches the exact accessible copy; initial rerun passed all 64 focused tests. Additional ambiguity assertions were then added and are pending final rerun; no production change. |
| Local page ESLint | Analyze GameRoom on supported validation runtime | Local Node 26.3 / `react-hooks/rules-of-hooks` exits with `RangeError: Maximum call stack size exceeded` at `app/page.tsx:2802`, without a lint diagnostic; no new GameRoom branch/control-flow logic was introduced | ENVIRONMENT_FAILURE — local tool/runtime only; CI result pending | Lint the moved module and tests locally; use exact-SHA CI's pinned Node 22.13 full lint as the gate. D22.20 records this local analyzer overflow on the prior baseline. |

**Focused checks:** proof/component/compatibility tests 64/64 passed after correcting the oracle; targeted ESLint passed on the moved module and both changed test files; full Fast 796/796 passed after all ambiguity assertions (67 files, 0 skipped). `git diff --check` passed. React test-renderer deprecation notices remain in the suite. The attempted page ESLint is pending exact CI due the documented local Node 26 analyzer overflow. No local Browser/UI/device tests.

**Delivery gate:** exact-SHA run and all five required jobs pending: staging guard, Lint/Build/Fast, API, Browser smoke, D17 shared Worker deploy/root+health. Do not infer deployment SHA or device acceptance. Next authorized unit after green CI/deploy and this Handover checkpoint: FE-18C1.
