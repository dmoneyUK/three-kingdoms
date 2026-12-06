import assert from "node:assert/strict";
import test from "node:test";
import {
  captureHostedSmokeRecord,
  createHostedSmokeEvidenceCapture,
  createStagingHostedSmokeEvidence,
  recordStagingRoomClosure,
} from "../scripts/ai-staging-hosted-evidence.mjs";

const sourceSha = "a".repeat(40);
const roomCorrelation = "c".repeat(64);
const deployment = { workerName: "three-kingdoms-ai-staging", versionId: "40decfb5-bdfc-4659-a3bb-f45e749a7073" };

test("Hosted evidence records normal mixed-game progression without room credentials or private cards", () => {
  const capture = createHostedSmokeEvidenceCapture();
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "normal_bot_room_created", roomCreated: true,
    roomCorrelation, sourceSha, runId: "12345", versionId: deployment.versionId, roomCode: "ABCDE", token: "secret" }));
  captureHostedSmokeRecord(capture, JSON.stringify({
    mode: "normal-human-plus-three-bots", elapsedMs: 48_000, status: "playing", phase: "draw",
    humanSeatCount: 1, botSeatCount: 3, selectedBotHeroes: 3, heroSelectionCompleted: true,
    botGameActions: 8, botTurnHandoff: true, stableHumanDecision: true, privateIsolation: true, revisionCount: 19, humanActions: 2,
    myHand: [{ id: "hidden-card" }], role: "Rebel", token: "secret", roomCode: "ABCDE",
  }));
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "normal_bot_room_closed", closed: true, token: "secret" }));
  capture.runId = "12345";

  const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture });
  assert.equal(evidence.sourceSha, sourceSha);
  assert.equal(evidence.runId, "12345");
  assert.equal(evidence.workerName, deployment.workerName);
  assert.equal(evidence.versionId, deployment.versionId);
  assert.equal(evidence.roomCreated, true);
  assert.equal(evidence.roomCorrelation, roomCorrelation);
  assert.equal(evidence.smoke.mode, "normal-human-plus-three-bots");
  assert.equal(evidence.smoke.selectedBotHeroes, 3);
  assert.equal(evidence.smoke.botGameActions, 8);
  assert.equal(evidence.smoke.botTurnHandoff, true);
  assert.equal(evidence.smoke.stableHumanDecision, true);
  assert.equal(evidence.smoke.privateIsolation, true);
  assert.equal(evidence.closure, "closed");
  const serialized = JSON.stringify(evidence);
  assert.equal(serialized.includes("secret"), false);
  assert.equal(serialized.includes("ABCDE"), false);
  assert.equal(serialized.includes("hidden-card"), false);
  assert.equal(serialized.includes("Rebel"), false);
  assert.equal(serialized.includes("timing"), false);
  assert.equal(serialized.includes("CPU"), false);
});

test("room cleanup can only be recorded as closed after its authenticated expiry verifies", () => {
  assert.equal(recordStagingRoomClosure({ smoke: { mode: "normal-human-plus-three-bots", status: "playing" }, roomCreated: true },
    { closure: "closed", roomCorrelation, diagnostics: { reason: "authenticated_idle_expiry_verified", attempts: 1, httpStatuses: [200, 200] } }).closure, "closed");
  assert.equal(recordStagingRoomClosure({ roomCreated: false }, { closure: "not_created", diagnostics: { reason: "no_room_created" } }).closure, "not_created");
  const unverified = recordStagingRoomClosure({ roomCreated: true, roomCode: "ABCDE", token: "secret", nested: { hand: ["hidden"] } },
    { closure: "unverified", roomCorrelation, diagnostics: { reason: "created_context_missing", status: "unknown" } });
  assert.equal(unverified.closure, "unverified");
  assert.equal(JSON.stringify(unverified).includes("secret"), false);
  assert.equal(JSON.stringify(unverified).includes("ABCDE"), false);
  assert.equal(JSON.stringify(unverified).includes("hidden"), false);
});

test("Hosted evidence preserves bounded failure classification without payload details", () => {
  const capture = createHostedSmokeEvidenceCapture();
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "normal_bot_game_created", roomCreated: true }));
  captureHostedSmokeRecord(capture, JSON.stringify({ event: "normal_bot_game_failure", failure: {
    code: "hero_selection_deadline", status: "heroes", phase: "none", elapsedMs: 180_000,
    selectedBotHeroes: 2, botGameActions: 0, revisionCount: 7, token: "secret", hand: ["hidden"],
  } }));
  const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture });
  assert.equal(evidence.failure.code, "hero_selection_deadline");
  assert.equal(evidence.failure.selectedBotHeroes, 2);
  assert.equal(evidence.failure.elapsedMs, 180_000);
  assert.equal(JSON.stringify(evidence).includes("secret"), false);
  assert.equal(JSON.stringify(evidence).includes("hidden"), false);
});

test("malformed smoke records do not create false success evidence", () => {
  const capture = createHostedSmokeEvidenceCapture();
  captureHostedSmokeRecord(capture, JSON.stringify({ mode: "hosted-integration", status: "playing" }));
  captureHostedSmokeRecord(capture, JSON.stringify({ mode: "normal-human-plus-three-bots", elapsedMs: -1, token: "secret" }));
  const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture });
  assert.equal(evidence.smoke.elapsedMs, undefined);
  assert.equal(evidence.smoke.botSeatCount, undefined);
  assert.equal(JSON.stringify(evidence).includes("secret"), false);
});
