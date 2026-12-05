import assert from "node:assert/strict";
import test from "node:test";
import { summarizeSafeError } from "./staging-safe-reporter.mjs";

test("summarizes only fixed-phase Bot progress fields", () => {
  const summary = summarizeSafeError({ message: "staging_bot_progress_failure code=no_revision_progress phase=playing status=playing revision=rev_123 turnSeat=2 actorSeat=3 pending=none elapsedMs=180001 label=opening_bot_turns" });
  assert.equal(summary, "code=no_revision_progress phase=playing status=playing revision=rev_123 turnSeat=2 actorSeat=3 pending=none elapsedMs=180001 label=opening_bot_turns");
  assert.equal(summary.includes("token"), false);
});

test("rejects free-form or credential-bearing reporter errors", () => {
  assert.equal(summarizeSafeError({ message: "staging_bot_progress_failure code=bad phase=playing status=playing revision=opaque token=raw turnSeat=2 actorSeat=3 pending=none elapsedMs=1 label=x" }), null);
  assert.equal(summarizeSafeError({ message: "GET /api/rooms?token=raw" }), null);
});
