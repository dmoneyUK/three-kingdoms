# AI Player — Current Handover

Branch: `feature/smart-bot-player` | Main ancestor: `ad9ef5466b34de515380b391577e637231b4776c` | Design reviewed: D95–D97 / AUTO-9.

**Status: PENDING_REVIEW — server diagnostic storage and in-game download deployed to AI Staging.** Source `dd80a297d4a1f715984cfcccf93955d9b982dc48`; baseline `706e6c76a5e88f659bdfefbcaa1c3a499e64aeaa`; latest Main `ad9ef5466b34de515380b391577e637231b4776c` is an ancestor. Owner directly authorized bounded persistence and an authenticated read-only download action through the existing `/api/rooms` route, superseding D95's earlier prohibition only for this feature. No new D1 schema, Cloudflare resource, Production deployment or gameplay-rule change.

## Scope and progress

- Implemented a seven-day, 512-record ring in each room's existing Bot Durable Object for allowlisted `target_card_lifecycle` stages. A server sanitizer strips unknown fields; records retain opaque game/operation references, public seat indexes, effect/stage, bounded counts and canonical/scheduler outcomes only. A read revalidates and prunes records. No room snapshot, player identity, role, hand/card identity, room code or token is stored or exported.
- Added a room-session-authenticated, read-only export and a “Download server logs” button plus Save fallback in the in-game Settings menu. The capture is gated by `BOT_ISSUE_DIAGNOSTICS_ENABLED`; AI Staging enables it and Production remains disabled. Logging failure is swallowed and does not change canonical game state. The earlier Burning Bridges stall remains OPEN / NOT REPRODUCED; its supplied build predates these diagnostics.
- Source commit was pushed; local `HEAD` and `origin/feature/smart-bot-player` both equal `dd80a297d4a1f715984cfcccf93955d9b982dc48`. Focused ESLint: 0 errors, 8 existing React hook warnings. `npm run build`: PASS (exit 0). `git diff --check`: PASS. No local test suite run.
- Exact-SHA Actions run [#47710774408](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47710774408): Lint/Fast, API tests, and browser startup/room smoke passed. Staging safety checks, isolated schema/migration checks, Worker deployment and public health/build checks passed. AI Staging Worker version `aa10c054-ffa7-4adc-b144-cf82a6cc3c30` runs this source SHA. The bounded normal human + three-Bot Hosted Smoke failed its 180-second ceiling while the game was still progressing (`13` Bot actions, `7` human actions, revision `29`; phase `play`). Automatic room cleanup then failed readback with `canonical_expiry_not_finished` (`playing/response`, revision changed during cleanup); closure is UNVERIFIED and must not be described as closed. Sanitized evidence was uploaded as artifact `staging-headless-bot-smoke-evidence` (ID `16013219104`). Production `deploy` job was `skipped`.
- This Staging Smoke did not reproduce the Burning Bridges/target-card incident and did not exercise the Settings download control. Owner iPhone Safari verification of the new control/download remains outstanding. No Production action taken.

## Cumulative batch checkpoint

| Unit | Evidence | State |
| --- | --- | --- |
| B1 / S1 | [CI #47630560068](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47630560068) | Engineering pass; promotion review pending |
| B2–B3 / H1 | [CI #47637032363](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47637032363), [CI #47642581637](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47642581637) | Scoped functional evidence pass; promotion review pending |
| B4 / H2a | [CI #47646903994](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47646903994), [smoke/closure #47671894927](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47671894927), [latest smoke #47690636354](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47690636354) | D95 incident remains OPEN / NOT REPRODUCED; latest smoke did not reach target-card; previous test-room closure issue remains unverified |
| D95 server log export | [Source `dd80a297`](https://github.com/dmoneyUK/three-kingdoms/commit/dd80a297d4a1f715984cfcccf93955d9b982dc48); [Actions #47710774408](https://github.com/dmoneyUK/three-kingdoms/actions/runs/47710774408) | Code CI pass; exact-SHA Staging deployed; Hosted game Smoke failed at 180 s and room closure unverified; Production skipped |

Older D95 execution details remain at [handover 706e6c7](https://github.com/dmoneyUK/three-kingdoms/blob/706e6c76a5e88f659bdfefbcaa1c3a499e64aeaa/AI_PLAYER_HANDOVER.md).

## Next bounded action

Owner review: use the deployed AI Staging game Settings menu to verify “Download server logs” on iPhone Safari. Treat the unrelated Hosted normal-game timeout and unverified test-room closure as open evidence; do not claim the room is closed or that the Burning Bridges incident is fixed/reproduced. No further test room, Production deployment, or unrelated AI/UX work is authorized by this handoff.
