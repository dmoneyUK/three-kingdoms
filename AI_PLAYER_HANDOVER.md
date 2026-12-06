# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design reviewed: D95–D97 / AUTO-9.

**Status: IN_PROGRESS — Owner-authorized server diagnostic storage and in-game download.** Baseline `706e6c76a5e88f659bdfefbcaa1c3a499e64aeaa`; latest Main `ad9ef5466b34de515380b391577e637231b4776c` is an ancestor. Owner directly authorized bounded persistence and an authenticated read-only download action through the existing `/api/rooms` route, superseding D95's earlier prohibition only for this feature. No new D1 schema, Cloudflare resource, Production deployment or gameplay-rule change.

## Scope and progress

- Implemented a seven-day, 512-record ring in each room's existing Bot Durable Object for allowlisted `target_card_lifecycle` stages. A server sanitizer strips unknown fields; records retain opaque game/operation references, public seat indexes, effect/stage, bounded counts and canonical/scheduler outcomes only. A read revalidates and prunes records. No room snapshot, player identity, role, hand/card identity, room code or token is stored or exported.
- Added a room-session-authenticated, read-only export and a “Download server logs” button plus Save fallback in the in-game Settings menu. The capture is gated by `BOT_ISSUE_DIAGNOSTICS_ENABLED`; AI Staging enables it and Production remains disabled. Logging failure is swallowed and does not change canonical game state. The earlier Burning Bridges stall remains OPEN / NOT REPRODUCED; its supplied build predates these diagnostics.
- Focused ESLint: 0 errors, 8 existing React hook warnings. `npm run build`: PASS (exit 0). `git diff --check`: PASS. No local test suite run. Exact-SHA GitHub CI and Staging behavior are pending; no Production action taken.

## Cumulative batch checkpoint

| Unit | Evidence | State |
| --- | --- | --- |
| B1 / S1 | [CI #47630560068](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47630560068) | Engineering pass; promotion review pending |
| B2–B3 / H1 | [CI #47637032363](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47637032363), [CI #47642581637](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47642581637) | Scoped functional evidence pass; promotion review pending |
| B4 / H2a | [CI #47646903994](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47646903994), [smoke/closure #47671894927](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47671894927), [latest smoke #47690636354](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47690636354) | D95 incident remains OPEN / NOT REPRODUCED; latest smoke did not reach target-card; previous test-room closure issue remains unverified |
| D95 server log export | Source pending | Implementation locally built; exact CI/CD pending |

Older D95 execution details remain at [handover 706e6c7](https://github.com/dmoneyUK/three-kingdoms/blob/706e6c76a5e88f659bdfefbcaa1c3a499e64aeaa/AI_PLAYER_HANDOVER.md).

## Next bounded action

Commit and push only task files on `feature/smart-bot-player`; inspect every exact-SHA CI/CD job and actual Staging result. Confirm no Production job ran. Replace this handoff with factual evidence and PENDING_REVIEW when engineering gates pass. Production and unrelated AI/UX work remain out of scope.
