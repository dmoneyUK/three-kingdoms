import assert from "node:assert/strict";

const baseUrl = process.env.GAME_TEST_URL ?? process.env.STAGING_URL ?? "http://localhost:3137";
const OPERATION_TIMEOUT_MS = 10_000;
const SMOKE_DEADLINE_MS = 180_000;
// A complete canonical match is a separate acceptance from the short smoke.
// Keep a bounded no-progress window long enough for the real D62 pacing pool
// to reach a winner after the 200-action historical budget boundary.
const FULL_MATCH_DEADLINE_MS = 780_000;
const MIN_SMOKE_REVISIONS = 15;

function safeError(status, data) {
  if (status === 0 || status >= 500) return `transport-${status || "error"}`;
  const message = data && typeof data.error === "string" ? data.error : `http-${status}`;
  return message.replace(/[A-Z0-9]{5}/g, "<room>").slice(0, 160);
}

async function jsonFetch(url, init = {}, timeoutMs = OPERATION_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* safe diagnostic below */ }
    return { status: response.status, data };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function post(action, values = {}) {
  return jsonFetch(`${baseUrl}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...values }),
  });
}

function read(code, token) {
  const query = new URLSearchParams({ code, token });
  return jsonFetch(`${baseUrl}/api/rooms?${query.toString()}`);
}

function genuineBotRoster(view) {
  const players = Array.isArray(view?.players) ? view.players : [];
  return players.length === 4 && players.every((player) => player?.isBot === true && player?.isTestPlayer !== true);
}

function privateIsolation(view) {
  const players = Array.isArray(view?.players) ? view.players : [];
  return Array.isArray(view?.myHand) && view.myHand.length === 0
    && !players.some((player) => Object.hasOwn(player, "hand") || Object.hasOwn(player, "roleCards")
      || Array.isArray(player.handCards) && player.handCards.length > 0);
}

function publicTransitionIntegrity(view) {
  const events = Array.isArray(view?.timeline) ? view.timeline : [];
  return events.every((event) => {
    const transitions = Array.isArray(event?.publicZoneTransitions) ? event.publicZoneTransitions : [];
    const ids = transitions.map((transition) => transition?.physicalCardId).filter((id) => typeof id === "string");
    return new Set(ids).size === ids.length;
  });
}

function terminalOutcome(view) {
  const messages = Array.isArray(view?.log) ? view.log.join("\n") : "";
  if (messages.includes("Lord and Loyalist victory! The match is over.")) return "Lord and Loyalist";
  if (messages.includes("Rebel victory! The match is over.")) return "Rebel";
  if (messages.includes("Traitor victory! The match is over.")) return "Traitor";
  return null;
}

function evidence(view, snapshot) {
  const epoch = Number(view?.publicPresentationTurn?.epoch);
  const revision = typeof view?.actionRevision === "string" ? view.actionRevision : null;
  if (Number.isSafeInteger(epoch)) snapshot.epochs.add(epoch);
  if (revision) snapshot.revisions.add(revision);
  if (view?.players?.length === 4 && view.players.every((player) => player.generalReady === true)) snapshot.heroComplete = true;
  if (view?.status === "playing") snapshot.playingSeen = true;
  snapshot.privateIsolation = snapshot.privateIsolation && privateIsolation(view);
  snapshot.publicIntegrity = snapshot.publicIntegrity && publicTransitionIntegrity(view);
  if (view?.status === "finished") snapshot.outcome = terminalOutcome(view);
}

export async function runFourBotHeadless({ fullMatch = false, deadlineMs = fullMatch ? FULL_MATCH_DEADLINE_MS : SMOKE_DEADLINE_MS } = {}) {
  const startedAt = Date.now();
  const snapshot = {
    roomCode: null,
    heroComplete: false,
    playingSeen: false,
    epochs: new Set(),
    revisions: new Set(),
    privateIsolation: true,
    publicIntegrity: true,
    outcome: null,
    lastStatus: null,
    lastPhase: null,
    lastView: null,
  };
  const created = await post("create", { name: "Headless Test Controller" });
  assert.equal(created.status, 201, `all-Bot Test Mode create failed: ${safeError(created.status, created.data)}`);
  const code = created.data?.room?.code;
  const token = created.data?.token;
  assert.match(String(code), /^[A-Z0-9]{5}$/, "Test Mode must return an opaque room code");
  assert.equal(typeof token, "string", "Test Mode must return the controller token");
  snapshot.roomCode = code;
  const enabled = await post("enable_all_bot_test_mode", { code, token });
  assert.equal(enabled.status, 200, `all-Bot Test Mode enable failed: ${safeError(enabled.status, enabled.data)}`);
  assert.equal(enabled.data.room.isTestController, true, "the authenticated controller is authorized without becoming a seat");
  assert.equal(enabled.data.room.players.length, 0, "the controller is not projected as a player seat");

  for (let index = 0; index < 4; index += 1) {
    const added = await post("add_bot", { code, token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, `Bot ${index + 1} admission failed: ${safeError(added.status, added.data)}`);
  }
  const fifth = await post("add_bot", { code, token, requestId: crypto.randomUUID() });
  assert.equal(fifth.status, 409, "Test Mode must reject a fifth Bot seat");
  const roster = await read(code, token);
  assert.equal(roster.status, 200, `headless roster read failed: ${safeError(roster.status, roster.data)}`);
  assert.equal(genuineBotRoster(roster.data), true, "all four seats must be genuine server Bot identities");

  const started = await post("start", { code, token });
  assert.equal(started.status, 200, `all-Bot Test Mode start failed: ${safeError(started.status, started.data)}`);
  assert.equal(started.data?.room?.players?.length, 4, "canonical start must contain four seated Bots");
  assert.equal(started.data?.room?.isTestController, true, "controller remains an observer after start");
  assert.equal(started.data?.room?.myHand?.length, 0, "observer cannot receive a private hand");

  let lastSignature = "";
  while (Date.now() - startedAt < deadlineMs) {
    const current = await read(code, token);
    assert.equal(current.status, 200, `headless observation failed: ${safeError(current.status, current.data)}`);
    const view = current.data;
    snapshot.lastStatus = view.status ?? null;
    snapshot.lastPhase = view.phase ?? null;
    snapshot.lastView = {
      status: view.status ?? null,
      phase: view.phase ?? null,
      players: Array.isArray(view.players) ? view.players.map((player) => ({ id: player.id, seat: player.seat, hero: player.hero, generalReady: player.generalReady, botStatus: player.botStatus })) : [],
      actionPlayerId: view.actionPlayerId ?? null,
      currentAction: view.currentAction?.kind ?? null,
      pending: view.pending ?? null,
      pendingHarvest: view.pendingHarvest ? { actorId: view.pendingHarvest.actorId, complete: view.pendingHarvest.complete, availableIds: view.pendingHarvest.availableIds } : null,
      logTail: Array.isArray(view.log) ? view.log.slice(-4) : [],
    };
    assert.equal(genuineBotRoster(view), true, "only four genuine Bot seats may appear in Test Mode");
    evidence(view, snapshot);
    const signature = JSON.stringify([view.status, view.phase, view.actionRevision, view.turnSeat, view.publicPresentationTurn?.epoch]);
    if (signature !== lastSignature) lastSignature = signature;
    if (!fullMatch && snapshot.playingSeen && snapshot.epochs.size >= 4 && snapshot.revisions.size >= MIN_SMOKE_REVISIONS) break;
    if (fullMatch && view.status === "finished") break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  assert.equal(snapshot.heroComplete, true, `the real Bot scheduler must complete all four Hero selections: ${JSON.stringify(snapshot.lastView)}`);
  assert.equal(snapshot.playingSeen, true, "the canonical engine must enter playing with four Bots");
  assert.ok(snapshot.epochs.size >= 4, `expected consecutive Bot turn handoffs, observed ${snapshot.epochs.size} epochs: ${JSON.stringify(snapshot.lastView)}`);
  assert.ok(snapshot.revisions.size >= (fullMatch ? 5 : MIN_SMOKE_REVISIONS), `expected committed Bot actions, observed ${snapshot.revisions.size} revisions`);
  assert.equal(snapshot.privateIsolation, true, "controller observations must not include private Bot hands or roles");
  assert.equal(snapshot.publicIntegrity, true, "public physical-card transitions must remain unique");
  if (fullMatch) {
    assert.equal(snapshot.lastStatus, "finished", `four-Bot match did not reach a canonical terminal state (last=${snapshot.lastStatus}, phase=${snapshot.lastPhase})`);
    assert.ok(snapshot.outcome, "finished four-Bot match must contain a canonical winner message");
  }
  return {
    mode: fullMatch ? "full-match" : "hosted-smoke",
    elapsedMs: Date.now() - startedAt,
    status: snapshot.lastStatus,
    phase: snapshot.lastPhase,
    heroComplete: snapshot.heroComplete,
    turnEpochs: snapshot.epochs.size,
    committedRevisions: snapshot.revisions.size,
    winner: snapshot.outcome,
    privateIsolation: snapshot.privateIsolation,
    publicIntegrity: snapshot.publicIntegrity,
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv.includes("--run")) {
  const fullMatch = process.argv.includes("--full-match");
  runFourBotHeadless({ fullMatch })
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : "four-Bot headless integration failed");
      process.exitCode = 1;
    });
}
