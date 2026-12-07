import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { closeRoom, runCleanup } from "../scripts/close-ai-staging-smoke-room.mjs";
import { humanActionForSmoke, isStableHumanUntimedDecision, runNormalBotGameSmoke, writePrivateRoomContext } from "./api/four-bot-headless-integration.mjs";

const baseUrl = "https://three-kingdoms-ai-staging.dai-jinge.workers.dev";
const sourceSha = "a".repeat(40);
const runId = "47667490416";
const versionId = "40decfb5-bdfc-4659-a3bb-f45e749a7073";
const roomCode = "ABCDE";
const hostId = "10000000-0000-4000-8000-000000000001";
const correlationKey = "b".repeat(64);
const roomCorrelation = createHmac("sha256", Buffer.from(correlationKey, "hex")).update(roomCode).digest("hex");

function context(overrides = {}) {
  return {
    code: roomCode, token: "d".repeat(64), hostId,
    roomCorrelationKey: correlationKey, roomCorrelation,
    sourceSha, runId, versionId,
    createdAt: 1_000, idleSince: 1_000, lastActionRevision: "rev-1",
    ...overrides,
  };
}

function http(status, data = {}) {
  return { status, text: async () => JSON.stringify(data) };
}

function state(status = "playing", phase = "play", actionRevision = "rev-1") {
  return { code: roomCode, status, phase, actionRevision };
}

function stagingEvidence(roomCreated = true, failure = null) {
  return {
    sourceSha, runId, workerName: "three-kingdoms-ai-staging", versionId,
    roomCreated, roomCorrelation: roomCreated ? roomCorrelation : null,
    smoke: null, failure, closure: null,
    measurement: "Functional normal-game validation; no performance metrics captured.",
  };
}

function stableTurn(overrides = {}) {
  return {
    status: "playing", phase: "play", isMyAction: true,
    pending: null, publicDiscardHandoff: null, pendingNegation: null,
    sharedResponseWindow: null, responseCountdownVisibleAt: 0,
    currentAction: { kind: "turn", actorId: hostId, deadline: 0, legalActions: ["play_card", "end_turn"] },
    ...overrides,
  };
}

const botPlayers = [
  { id: hostId, isBot: false, role: "Rebel", handCards: [] },
  { id: "bot-lord", isBot: true, role: "Lord", handCards: [], generalReady: true },
  { id: "bot-two", isBot: true, role: null, handCards: [], generalReady: true },
  { id: "bot-three", isBot: true, role: null, handCards: [], generalReady: true },
];

function normalView(overrides = {}) {
  return {
    status: "playing", phase: "play", isTestRoom: false, isMyAction: true,
    actionRevision: "revision-1", currentAction: stableTurn().currentAction,
    responseCountdownVisibleAt: 0, pending: null, pendingNegation: null,
    sharedResponseWindow: null, publicDiscardHandoff: null,
    players: botPlayers, myHand: [],
    ...overrides,
  };
}

function normalRequests(gameplayViews) {
  let gameplayIndex = 0;
  const posts = [];
  const getRequest = async (_code, token) => {
    if (!token) return { status: 200, data: { ...normalView(), myHand: [], players: botPlayers.map((player) => ({
      ...player, role: player.role === "Lord" ? "Lord" : null,
    })) } };
    if (gameplayIndex === 0) {
      gameplayIndex += 1;
      return { status: 200, data: normalView() };
    }
    const index = Math.min(gameplayIndex - 1, gameplayViews.length - 1);
    gameplayIndex += 1;
    return { status: 200, data: gameplayViews[index] };
  };
  const postRequest = async (action, values) => {
    posts.push(action);
    if (action === "create") return { status: 201, data: { token: "host-token", room: { code: roomCode, meId: hostId, isTestRoom: false } } };
    if (action === "add_bot") return { status: 201, data: {} };
    if (action === "start") return { status: 200, data: {} };
    return { status: 200, data: { action, values } };
  };
  const auditRequest = async () => ({ status: 200, data: { audit: [{ actor_id: "bot-two", action: "play_card" }] } });
  return { getRequest, postRequest, auditRequest, posts };
}

test("a timed response is not a stable human handoff, while an untimed play decision is", () => {
  assert.equal(isStableHumanUntimedDecision({
    ...stableTurn({ phase: "response", currentAction: { kind: "response", actorId: hostId, deadline: Date.now() + 5_000, legalActions: ["decline_response"] },
      pending: { kind: "response" }, responseCountdownVisibleAt: Date.now() }),
  }, hostId), false);
  assert.equal(isStableHumanUntimedDecision(stableTurn(), hostId), true);
  assert.equal(isStableHumanUntimedDecision(stableTurn({ currentAction: { ...stableTurn().currentAction, actorId: "bot-two" } }), hostId), false);
});

test("normal-game smoke chooses an unclaimed revealed Harvest card instead of a prior player's choice", () => {
  const view = normalView({
    phase: "response",
    pendingHarvest: {
      actorId: hostId,
      revealed: [{ id: "harvest-card-already-taken" }, { id: "harvest-card-still-available" }],
      availableIds: ["harvest-card-still-available"],
      choices: [{ cardId: "harvest-card-already-taken", playerId: "bot-source", playerName: "Bot" }],
    },
    currentAction: {
      kind: "harvest_choice", actorId: hostId, deadline: 0,
      legalActions: ["choose_harvest"],
    },
  });
  assert.deepEqual(humanActionForSmoke(view, hostId), {
    action: "choose_harvest", values: { cardId: "harvest-card-still-available" },
  });
});

test("normal smoke continues through a timed response and succeeds only at a stable untimed human turn", async () => {
  const timed = normalView({
    phase: "response", actionRevision: "revision-2", responseCountdownVisibleAt: Date.now() + 4_000,
    pending: { kind: "response" },
    currentAction: { kind: "response", actorId: hostId, deadline: Date.now() + 4_000, legalActions: ["decline_response"] },
  });
  const stable = normalView({ ...stableTurn({}), actionRevision: "revision-3" });
  const requests = normalRequests([timed, stable]);
  const result = await runNormalBotGameSmoke({
    deadlineMs: 3_000,
    postRequest: requests.postRequest,
    getRequest: requests.getRequest,
    auditRequest: requests.auditRequest,
  });
  assert.equal(result.botTurnHandoff, true);
  assert.equal(result.stableHumanDecision, true);
  assert.equal(result.humanActions, 1, "the timed response is answered before the stable human turn is accepted");
  assert.ok(requests.posts.includes("decline_response"));
});

test("normal smoke fails explicitly when it only reaches timed human responses", async () => {
  const timed = normalView({
    phase: "response", actionRevision: "revision-2", responseCountdownVisibleAt: Date.now() + 4_000,
    pending: { kind: "response" },
    currentAction: { kind: "response", actorId: hostId, deadline: Date.now() + 4_000, legalActions: ["decline_response"] },
  });
  const requests = normalRequests([timed]);
  await assert.rejects(runNormalBotGameSmoke({
    deadlineMs: 80,
    postRequest: requests.postRequest,
    getRequest: requests.getRequest,
    auditRequest: requests.auditRequest,
  }), (error) => error.normalSmokeFailure?.code === "stable_human_untimed_handoff_deadline");
});

test("authenticated idle cleanup verifies canonical closure after revision activity during its idle window", async () => {
  let clock = 10_000;
  const sleeps = [];
  const responses = [
    http(200, state("playing", "play", "rev-2")),
    http(200, state("playing", "play", "rev-3")),
    http(200, {}),
    http(200, state("finished", "finished", "rev-4")),
  ];
  const result = await closeRoom(context({ idleSince: 1_000, lastActionRevision: "rev-1" }), {
    baseUrl,
    expectedRoomCorrelation: roomCorrelation, expectedSourceSha: sourceSha,
    expectedRunId: runId, expectedVersionId: versionId,
    now: () => clock,
    sleep: async (ms) => { sleeps.push(ms); clock += ms; },
    fetchImpl: async () => responses.shift(),
  });
  assert.equal(result.closure, "closed");
  assert.equal(result.diagnostics.reason, "authenticated_idle_expiry_verified");
  assert.equal(result.diagnostics.idleReset, true);
  assert.equal(result.diagnostics.revisionChangedDuringWait, true);
  assert.equal(result.diagnostics.attempts, 1);
  assert.deepEqual(sleeps, [5 * 60_000 + 10_000]);
});

test("the canonical endpoint keeps an active room open when revision activity is too recent", async () => {
  let clock = 10_000;
  const calls = [];
  const responses = [
    http(200, state("playing", "play", "rev-1")),
    http(200, state("playing", "play", "rev-2")),
    ...Array.from({ length: 3 }, () => [http(200, { room: state("playing", "play", "rev-2") }), http(200, state("playing", "play", "rev-2"))]).flat(),
  ];
  await assert.rejects(closeRoom(context({ idleSince: 1_000 }), {
    baseUrl,
    now: () => clock,
    sleep: async (ms) => { calls.push(`sleep:${ms}`); clock += ms; },
    fetchImpl: async (_url, init) => { calls.push(init.method ?? "GET"); return responses.shift(); },
  }), (error) => error.cleanupReason === "canonical_expiry_not_finished"
    && error.cleanupDiagnostics.revisionChangedDuringWait === true);
  assert.deepEqual(calls, ["GET", "sleep:301000", "GET", "POST", "GET", "sleep:10000", "POST", "GET", "sleep:10000", "POST", "GET"],
    "canonical expiry is attempted but an active room cannot pass readback");
});

test("HTTP failure, an unclosed CAS result, and a transport timeout remain bounded and diagnostic", async (t) => {
  await t.test("HTTP failure", async () => {
    const responses = [http(200, state()), http(200, state()), http(409, { error: "private details" })];
    await assert.rejects(closeRoom(context({ idleSince: 1_000 }), {
      baseUrl, now: () => 400_000, sleep: async () => {}, fetchImpl: async () => responses.shift(),
    }), (error) => error.cleanupReason === "expiry_http_failure"
      && error.cleanupDiagnostics.httpStatuses.at(-1) === 409
      && !error.message.includes("private details"));
  });

  await t.test("canonical expiry does not claim a CAS closure if the room remains live", async () => {
    let calls = 0;
    const result = await assert.rejects(closeRoom(context({ idleSince: 1_000 }), {
      baseUrl, now: () => 400_000, sleep: async () => {},
      fetchImpl: async (_url, init) => {
        if (init.method === "POST") return http(200, {});
        calls += 1;
        return http(200, state("playing", "play", "rev-1"));
      },
    }), (error) => error.cleanupReason === "canonical_expiry_not_finished"
      && error.cleanupDiagnostics.attempts === 3);
    assert.equal(result, undefined);
    assert.equal(calls, 5, "initial read, pre-expiry read and three post-expiry readbacks are bounded");
  });

  await t.test("transport timeout", async () => {
    const timeout = new Error("transport detail");
    timeout.name = "TimeoutError";
    await assert.rejects(closeRoom(context(), {
      baseUrl, fetchImpl: async () => { throw timeout; },
    }), (error) => error.cleanupReason === "initial_read_timeout" && !error.message.includes("transport detail"));
  });
});

test("cleanup after a failed smoke persists failure and closure before deleting the private context", async () => {
  const contextPath = "/runner-temp/private-room.json";
  const evidencePath = "/evidence/normal-bot-game-smoke.json";
  const deploymentEvidencePath = "/evidence/deployment-evidence.json";
  const files = new Map([
    [contextPath, JSON.stringify(context({ idleSince: 1_000 }))],
    [evidencePath, JSON.stringify(stagingEvidence(true, { code: "stable_human_untimed_handoff_deadline" }))],
    [deploymentEvidencePath, JSON.stringify({ sourceSha, versionId, workerName: "three-kingdoms-ai-staging" })],
  ]);
  const responses = [http(200, state()), http(200, state()), http(200), http(200, state("finished", "finished", "rev-2"))];
  const sequence = [];
  await runCleanup({
    baseUrl, contextPath, evidencePath, deploymentEvidencePath,
    sourceSha, runId, now: () => 400_000, sleep: async () => {},
    readFileImpl: async (path) => {
      if (!files.has(path)) { const error = new Error("missing"); error.code = "ENOENT"; throw error; }
      return files.get(path);
    },
    writeFileImpl: async (path, content) => { sequence.push("persist"); files.set(path, content); },
    mkdirImpl: async () => {},
    rmImpl: async (path) => { sequence.push("delete"); files.delete(path); },
    fetchImpl: async () => responses.shift(),
    log: () => {}, logError: () => {},
  });
  const evidence = JSON.parse(files.get(evidencePath));
  assert.equal(evidence.failure.code, "stable_human_untimed_handoff_deadline");
  assert.equal(evidence.closure, "closed");
  assert.equal(evidence.cleanup.reason, "authenticated_idle_expiry_verified");
  assert.deepEqual(sequence, ["persist", "delete"]);
  const serialized = JSON.stringify(evidence);
  assert.equal(serialized.includes(roomCode), false);
  assert.equal(serialized.includes("d".repeat(64)), false);
  assert.equal(serialized.includes(hostId), false);
  assert.equal(serialized.includes(correlationKey), false);
  assert.equal(files.has(contextPath), false);
});

test("no-room evidence is distinct from a known-created room with missing private context", async (t) => {
  await t.test("no room created", async () => {
    const contextPath = "/runner-temp/private-room.json";
    const evidencePath = "/evidence/normal-bot-game-smoke.json";
    let saved;
    const result = await runCleanup({
      contextPath, evidencePath, readFileImpl: async (path) => {
        if (path === evidencePath) return JSON.stringify(stagingEvidence(false));
        const error = new Error("missing"); error.code = "ENOENT"; throw error;
      },
      writeFileImpl: async (_path, content) => { saved = content; }, mkdirImpl: async () => {},
      fetchImpl: async () => { throw new Error("network must not be used"); }, log: () => {},
    });
    assert.equal(result.closure, "not_created");
    assert.equal(JSON.parse(saved).closure, "not_created");
  });

  await t.test("known-created room missing context", async () => {
    const contextPath = "/runner-temp/private-room.json";
    const evidencePath = "/evidence/normal-bot-game-smoke.json";
    let saved;
    await assert.rejects(runCleanup({
      contextPath, evidencePath, readFileImpl: async (path) => {
        if (path === evidencePath) return JSON.stringify(stagingEvidence(true));
        const error = new Error("missing"); error.code = "ENOENT"; throw error;
      },
      writeFileImpl: async (_path, content) => { saved = content; }, mkdirImpl: async () => {},
      fetchImpl: async () => { throw new Error("network must not be used"); }, logError: () => {},
    }), (error) => error.cleanupReason === "created_context_missing");
    const evidence = JSON.parse(saved);
    assert.equal(evidence.closure, "unverified");
    assert.equal(evidence.cleanup.reason, "created_context_missing");
    assert.equal(evidence.roomCorrelation, roomCorrelation);
  });

  await t.test("known-created room with unreadable context persists failure before removing the private file", async () => {
    const contextPath = "/runner-temp/private-room.json";
    const evidencePath = "/evidence/normal-bot-game-smoke.json";
    let saved;
    const sequence = [];
    await assert.rejects(runCleanup({
      contextPath, evidencePath, readFileImpl: async (path) => {
        if (path === evidencePath) return JSON.stringify(stagingEvidence(true));
        return "not-json";
      },
      writeFileImpl: async (_path, content) => { sequence.push("persist"); saved = content; },
      mkdirImpl: async () => {},
      rmImpl: async () => sequence.push("delete"),
      fetchImpl: async () => { throw new Error("network must not be used"); }, logError: () => {},
    }), (error) => error.cleanupReason === "private_context_unreadable");
    const evidence = JSON.parse(saved);
    assert.equal(evidence.closure, "unverified");
    assert.equal(evidence.failure.code, "private_context_unreadable");
    assert.deepEqual(sequence, ["persist", "delete"]);
  });
});

test("private room context is mode 0600", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ai-staging-context-"));
  const path = join(dir, "room.json");
  try {
    await writePrivateRoomContext(context(), path);
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), context());
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
