# AI Player — Current Handover

## FND-READ-01A — PENDING_REVIEW

Task authority: APC-000072. Implementation is isolated on a non-deploying review branch based on `origin/main` SHA `5ac38f443a24d6e9ec83c1343b321b5badccbc36`. At task start, `feature/smart-bot-player` was at `d5fbe853d969e17eef090e645eba434aa73db8c5`; it was not modified.

### Delivered scope

- Added `app/api/rooms/canonical/read-control.ts` with the exact P-only read query and composable prepared-statement helper. It adds no separate D1 round trip, write, or Durable Object call.
- Added the exact `Control` discriminated union and row type in `app/api/rooms/canonical/types.ts`.
- Added deterministic checks in `tests/api/shared-response-window.test.mjs` for the exact SQL and bindings, same-batch composition, UUID fencing, exact legacy/protected classification, malformed/unsupported states, and fail-closed query errors.
- The helper remains unintegrated with the route, as required by the task boundary.

### Validation

- Focused shared-response API profile: **6/6 passed** (3 new checks plus 3 existing privacy/window checks).
- Privacy and Test Mode regressions: **5/5 passed**.
- Real Worker/D1 authenticated GET, same-grant viewer, unauthorized viewer and shared-window transition regression: **1/1 passed**.
- `npm run build`: passed.
- Targeted ESLint and `git diff --check`: passed.
- Logs: `/tmp/fnd-read-01a-focused.log`, `/tmp/fnd-read-01a-privacy.log`, `/tmp/fnd-read-01a-get.log`.

No GitHub Actions, Cloudflare, Staging, Production, migration, hosted room, route integration, UX3, or shared CI changes were performed. This review ref is not a deployment ref. Awaiting independent Manager review; not accepted.
