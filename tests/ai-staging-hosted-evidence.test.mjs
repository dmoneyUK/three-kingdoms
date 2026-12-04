import assert from "node:assert/strict";
import test from "node:test";
import { runFourBotHeadless } from "./api/four-bot-headless-integration.mjs";
import {
  captureHostedSmokeRecord,
  createHostedSmokeEvidenceCapture,
  createStagingHostedSmokeEvidence,
} from "../scripts/ai-staging-hosted-evidence.mjs";

const roomId = "a3f5cd4f-9542-4a6a-8de1-bfe370c2a24b";
const sourceSha = "a".repeat(40);
const deployment = { workerName: "three-kingdoms-ai-staging", versionId: "40decfb5-bdfc-4659-a3bb-f45e749a7073" };

test("J07 preserves a bounded typed runtime failure and exact cleanup response", () => {
  const capture = createHostedSmokeEvidenceCapture();
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "test_room_created", roomId }));
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "bot_smoke_failure", mode: "hosted-integration", roomId,
    failure: { code: "eligible_bot_past_due", trace: {
      roomId, status: "playing", phase: "draw", publicEpoch: 2, elapsedMs: 94_308, eligibleBot: true,
      canonicalObligationKind: "bot_action", expectedDueAt: 99_000, lastProgressAgeMs: 11_091,
      observedEpochs: [0, 1, 2], transitions: Array.from({ length: 16 }, (_, index) => ({ elapsedMs: index, phase: "play" })),
      runtime: { state: "running", durable: true, generation: 11, ticketId: "a097988a-19b9-459c-a260-41007c19b353", token: "secret" },
      work: { status: "pending", pendingCount: 1, claimedCount: 0 }, hand: ["hidden card"], role: "Lord",
    } } }));
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "bot_smoke_cleanup", closureEvidence: {
    roomId, closure: "unverified", httpStatus: 0, transportTimedOut: true, runtimeIdle: null, pendingWorkCount: null,
    claimedWorkCount: null, leaseActive: null, alarmCleared: null, token: "secret",
  } }));

  const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture, timings: { eventCount: 5 },
    tailCapture: { completeRecordCount: 4, incompleteRecord: false, oversizedRecordCount: 0, token: "secret" } });
  assert.equal(evidence.roomId, roomId);
  assert.equal(evidence.failure.code, "eligible_bot_past_due");
  assert.equal(evidence.failure.trace.elapsedMs, 94_308);
  assert.equal(evidence.failure.trace.transitions.length, 12);
  assert.equal(evidence.failure.trace.runtime.state, "running");
  assert.equal(evidence.closureEvidence.httpStatus, 0);
  assert.equal(evidence.closureEvidence.transportTimedOut, true);
  assert.equal(evidence.closureEvidence.closure, "unverified");
  assert.deepEqual(evidence.tailCapture, { completeRecordCount: 4, incompleteRecord: false, oversizedRecordCount: 0 });
  const serialized = JSON.stringify(evidence);
  assert.equal(serialized.includes("secret"), false);
  assert.equal(serialized.includes("hidden card"), false);
  assert.equal(serialized.includes("Lord"), false);
});

test("J07 keeps actual hosted success and verified room closure evidence", () => {
  const capture = createHostedSmokeEvidenceCapture();
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "test_room_created", roomId }));
  captureHostedSmokeRecord(capture, JSON.stringify({ mode: "hosted-integration", roomId, elapsedMs: 22_000,
    status: "playing", phase: "play", heroComplete: true, privateIsolation: true,
    observedRevisions: 15, successorRevisions: 2,
    phaseTiming: { setupAndStartMs: 1_200, postSetupStartToPlayingMs: 3_200,
      firstPlayingMs: 4_400, firstHandoffMs: 12_500, successorProofMs: 13_600,
      observerRequestWallMs: { samples: 80, p50Ms: 25, p95Ms: 29, p99Ms: 46, max: 46 } },
    closureEvidence: { roomId, closure: "closed", httpStatus: 200, transportTimedOut: false, runtimeIdle: true,
      pendingWorkCount: 0, claimedWorkCount: 0, leaseActive: false, alarmCleared: true },
    hand: ["private"], token: "secret",
  }));
  const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture, timings: {} });
  assert.equal(evidence.smoke.elapsedMs, 22_000);
  assert.equal(evidence.smoke.phaseTiming.postSetupStartToPlayingMs, 3_200);
  assert.equal(evidence.smoke.phaseTiming.observerRequestWallMs.p95Ms, 29);
  assert.deepEqual(evidence.closureEvidence, {
    roomId, closure: "closed", httpStatus: 200, transportTimedOut: false, runtimeIdle: true, pendingWorkCount: 0,
    claimedWorkCount: 0, leaseActive: false, alarmCleared: true,
  });
  assert.equal(JSON.stringify(evidence).includes('["private"]'), false);
  assert.equal(JSON.stringify(evidence).includes("secret"), false);
});

test("J07 rejects malformed or cross-room cleanup records", () => {
  const capture = createHostedSmokeEvidenceCapture();
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "test_room_created", roomId }));
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "bot_smoke_cleanup", closureEvidence: {
    roomId: "b3f5cd4f-9542-4a6a-8de1-bfe370c2a24b", closure: "closed", httpStatus: 200, transportTimedOut: false,
    runtimeIdle: true, pendingWorkCount: 0, claimedWorkCount: 0, leaseActive: false, alarmCleared: true,
  } }));
  const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture, timings: {} });
  assert.deepEqual(evidence.closureEvidence, {
    roomId: null, closure: "unverified", httpStatus: 200, transportTimedOut: null, runtimeIdle: null, pendingWorkCount: null,
    claimedWorkCount: null, leaseActive: null, alarmCleared: null,
  });
});

test("J07 logs bounded failure and cleanup status when an authenticated Hosted run fails", async () => {
  const logs = [];
  const priorError = console.error;
  console.error = (value) => logs.push(String(value));
  const controllerRoom = { isTestController: true, players: [] };
  let addedBots = 0;
  const postRequest = async (action) => {
    if (action === "create") return { status: 201, data: { room: { code: "ABCDE" }, token: "controller-secret" } };
    if (action === "enable_all_bot_test_mode") return { status: 200, data: { roomId, room: controllerRoom } };
    if (action === "add_bot") return { status: ++addedBots <= 4 ? 201 : 409, data: {} };
    if (action === "configure_test_hands") return { status: 200, data: {} };
    if (action === "start") return { status: 503, timedOut: false, data: {} };
    if (action === "stop_all_bot_test") return { status: 200, timedOut: false, data: {
      roomId, closure: "closed", runtimeIdle: true, pendingWorkCount: 0, claimedWorkCount: 0,
      leaseActive: false, alarmCleared: true,
    } };
    return { status: 200, timedOut: false, data: {} };
  };
  try {
    await assert.rejects(runFourBotHeadless({ profile: "hosted-integration", postRequest,
      onRoomCreated: ({ roomId: createdRoomId }) => logs.push(JSON.stringify({ event: "test_room_created", roomId: createdRoomId })) }),
    { name: "AssertionError" });
  } finally {
    console.error = priorError;
  }
  const capture = createHostedSmokeEvidenceCapture();
  for (const line of logs) captureHostedSmokeRecord(capture, line);
  assert.equal(capture.failure.code, "hosted_assertion_failed");
  assert.equal(capture.failure.roomId, roomId);
  assert.equal(capture.closureEvidence.closure, "closed");
  assert.equal(capture.closureEvidence.httpStatus, 200);
  assert.equal(capture.closureEvidence.transportTimedOut, false);
  assert.equal(logs.join("\n").includes("controller-secret"), false);
});
