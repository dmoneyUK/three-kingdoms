import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { loadRoomReadSnapshot, resolveRoomStateViewer, viewerActiveWindowSubmission } from "../../app/api/rooms/read-snapshot.ts";
import { prepareReadControl, validateReadControl } from "../../app/api/rooms/canonical/read-control.ts";
import { baseUrl, databasePath, request, requestAndSettle, requestForViewer, state, sql, query, quote, discardIds } from "./harness.mjs";
const card = (kind, id, suit = "♠") => ({ kind, id, suit, rank: "7" });
async function seed(players, turnSeat = 3) {
  const response = await fetch(`${baseUrl}/__test/seed-playing-game`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ players, turnSeat, phase: "play", deck: Array.from({ length: 15 }, (_, i) => card("Dodge", `deck-${crypto.randomUUID()}-${i}`)) }) });
  assert.ok(response.ok, await response.clone().text());
  return response.json();
}
const player = (name, hero, role, hand, hp = 4) => ({ name, hero, role, hand, hp, maxHp: 4 });
const stored = (game) => JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`) || "null");
function expireSharedWindow(game, window) {
  window.openedAt = Date.now() - 9_000;
  window.deadline = window.openedAt + 8_000;
  sql(`UPDATE shared_response_window_submissions SET created_at=${window.openedAt + 1_000} WHERE window_id=${quote(window.windowId)}`);
  sql(`UPDATE rooms SET pending_json=${quote(JSON.stringify(window))} WHERE code=${quote(game.code)}`);
}
function staleSharedContext(view) {
  return { actionRevision: "old-shared-window-revision", meId: view.meId, phase: view.phase,
    pendingKind: view.currentAction.kind, actorId: view.actionPlayerId, windowId: view.currentAction.sharedWindow.windowId };
}
function localD1ReadAdapter() {
  const database = new DatabaseSync(databasePath());
  return {
    prepare(statementSql) {
      let bindings = [];
      return {
        bind(...nextBindings) { bindings = nextBindings; return this; },
        all() { return { results: database.prepare(statementSql).all(...bindings) }; },
      };
    },
    async batch(statements) {
      database.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.all());
        database.exec("COMMIT");
        return results;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    close() { database.close(); },
  };
}
async function readLocalSnapshot(game, token, staleRequestedViewerId = "stale-requested-viewer") {
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(game.code)}`);
  const credentialHash = query(`SELECT token_hash FROM players WHERE id=${quote(game.players[0].id)}`);
  const database = localD1ReadAdapter();
  try {
    // Deliberately retain the legacy extra field in this JS call: the reader
    // must scope by the hashed credential, then let projection choose `me`.
    return await loadRoomReadSnapshot(database, {
      code: game.code,
      expectedRoomId: roomId,
      credentialHash,
      requestedViewerId: staleRequestedViewerId,
    });
  } finally {
    database.close();
  }
}
async function submit(game, viewer, choice = null) {
  const windowId = stored(game).windowId;
  return request(choice ? "respond" : "decline_response", { code: game.code, token: viewer.token,
    windowId, ...(choice ? { providerId: choice.providerId ?? "card", cardIds: choice.cardIds } : {}) });
}
async function openAttack(game, source, target) {
  const result = await requestAndSettle("play_card", { code: game.code, token: source.token, cardId: "attack", targetId: target.id, preserveResponse: true });
  assert.equal(result.status, 200, JSON.stringify(result.data));
}

test("room GET snapshot scopes current submissions by credential, not a requested viewer hint", async () => {
  let batchCalls = 0;
  let batchedStatements = [];
  const database = {
    prepare(statementSql) {
      return {
        sql: statementSql,
        bindings: [],
        bind(...bindings) { this.bindings = bindings; return this; },
      };
    },
    async batch(statements) {
      batchCalls += 1;
      batchedStatements = statements;
      return [
        { results: [{ id: "room-id", code: "ABCDE" }] },
        { results: [{ id: "host-id", seat: 0 }, { id: "controlled-seat-id", seat: 1 }] },
        { results: [
          { kind: "shared_response_window", player_id: "host-id", submission_json: '{"kind":"intent"}' },
          { kind: "shared_response_window", player_id: "controlled-seat-id", submission_json: '{"kind":"pass"}' },
        ] },
      ];
    },
  };
  const snapshot = await loadRoomReadSnapshot(database, {
    code: "ABCDE", expectedRoomId: "room-id", credentialHash: "hashed-session-credential", requestedViewerId: "stale-viewer-id",
  });
  assert.equal(batchCalls, 1);
  assert.equal(batchedStatements.length, 3, "room, players and current-window submissions use three statements in one round trip");
  assert.match(batchedStatements[2].sql, /json_valid\(rooms\.pending_json\)/);
  assert.deepEqual(batchedStatements[2].bindings, [
    "ABCDE", "room-id", "room-id", "hashed-session-credential",
    "ABCDE", "room-id", "room-id", "hashed-session-credential",
  ]);
  assert.doesNotMatch(batchedStatements[2].sql, /controller\.id\s*=\s*\?/);
  assert.equal(JSON.stringify(batchedStatements).includes("raw-session-token"), false);
  assert.equal(snapshot.room.id, "room-id");
  assert.equal(snapshot.players[0].id, "host-id");
  assert.deepEqual(snapshot.activeWindowSubmissions.map((row) => row.player_id), ["host-id", "controlled-seat-id"]);
});


test("P-only Read Control composes into one private snapshot batch without writes or DO calls", async () => {
  const expectedSql = `SELECT r.id AS room_uuid,r.write_protocol AS room_protocol,c.protocol AS control_protocol,
 c.lifecycle,c.projection_revision,
 CASE WHEN EXISTS(SELECT 1 FROM canonical_tx_step x WHERE x.room_uuid=r.id) THEN 1 ELSE 0 END AS invalid_scope
FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid=r.id
WHERE r.code=? AND (? IS NULL OR r.id=?);`;
  const prepared = [];
  let batchCalls = 0;
  let writeCalls = 0;
  let durableObjectCalls = 0;
  let batchedStatements = [];
  let control = null;
  const database = {
    prepare(statementSql) {
      const statement = {
        sql: statementSql,
        bindings: [],
        bind(...bindings) { this.bindings = bindings; return this; },
      };
      prepared.push(statement);
      return statement;
    },
    async batch(statements) {
      batchCalls += 1;
      batchedStatements = statements;
      return [
        { results: [{ id: "room-id", code: "ABCDE" }] },
        { results: [{ id: "host-id", seat: 0 }] },
        { results: [{ kind: "shared_response_window", player_id: "host-id", submission_json: '{"kind":"pass"}' }] },
        { results: [{ room_uuid: "room-id", room_protocol: 1, control_protocol: 1,
          lifecycle: "active", projection_revision: 7, invalid_scope: 0 }] },
      ];
    },
    exec() { writeCalls += 1; throw new Error("Read Control must not write"); },
    getDurableObject() { durableObjectCalls += 1; throw new Error("Read Control must not access a DO"); },
  };
  const composedDatabase = {
    prepare: database.prepare.bind(database),
    async batch(statements) {
      const controlStatement = prepareReadControl(database, { code: "ABCDE", expectedRoomId: "room-id" });
      const results = await database.batch([...statements, controlStatement]);
      control = validateReadControl(results[3].results);
      return results.slice(0, 3);
    },
  };
  const snapshot = await loadRoomReadSnapshot(composedDatabase, {
    code: "ABCDE", expectedRoomId: "room-id", credentialHash: "synthetic-hash",
  });

  assert.equal(batchCalls, 1, "the composable helper adds no hidden D1 round trip");
  assert.equal(batchedStatements.length, 4, "room, players, submissions, and P-only control share one batch");
  assert.equal(prepared.length, 4);
  assert.equal(batchedStatements[3].sql, expectedSql);
  assert.deepEqual(prepared[3].bindings, ["ABCDE", "room-id", "room-id"]);
  assert.doesNotMatch(expectedSql, /token_hash|hand_json|deck_json|pending_json|log_json|submission_json|reserved_high|sealed_through|acked_through/);
  assert.equal(batchedStatements.every((statement) => /^SELECT\b/i.test(statement.sql.trim())), true,
    "the composed statements are read-only SELECTs");
  assert.deepEqual(control, { kind: "protected", roomUuid: "room-id", protocol: 1, projectionRevision: 7 });
  assert.equal(snapshot.room.id, "room-id");

  const staleRoomDatabase = {
    prepare(statementSql) {
      return { sql: statementSql, bindings: [], bind(...bindings) { this.bindings = bindings; return this; } };
    },
  };
  const staleRoomStatement = prepareReadControl(staleRoomDatabase, { code: "ABCDE", expectedRoomId: "old-room-id" });
  assert.deepEqual(staleRoomStatement.bindings, ["ABCDE", "old-room-id", "old-room-id"]);
  assert.deepEqual(validateReadControl([]), { kind: "missing" }, "a reused room code with a stale UUID stays missing");
  assert.equal(writeCalls, 0);
  assert.equal(durableObjectCalls, 0);
});

test("Read Control accepts only exact legacy or active P-only shapes and fails closed otherwise", () => {
  const legacy = { room_uuid: "legacy-id", room_protocol: 0, control_protocol: null,
    lifecycle: null, projection_revision: null, invalid_scope: 0 };
  const active = { room_uuid: "protected-id", room_protocol: 1, control_protocol: 1,
    lifecycle: "active", projection_revision: 0, invalid_scope: 0 };
  assert.deepEqual(validateReadControl([]), { kind: "missing" });
  assert.deepEqual(validateReadControl([legacy]), { kind: "legacy", roomUuid: "legacy-id", protocol: 0 });
  assert.deepEqual(validateReadControl([active]), {
    kind: "protected", roomUuid: "protected-id", protocol: 1, projectionRevision: 0,
  });
  assert.deepEqual(validateReadControl([legacy, active]), { kind: "invalid_control" },
    "ambiguous code matches do not bind to either UUID");

  const invalidRows = [
    ["empty room UUID", { ...active, room_uuid: "" }, "invalid_control"],
    ["orphan control on legacy room", { ...legacy, control_protocol: 1, lifecycle: "active", projection_revision: 0 }, "invalid_control"],
    ["legacy scratch row", { ...legacy, invalid_scope: 1 }, "invalid_control"],
    ["unknown room protocol", { ...active, room_protocol: 2 }, "unsupported"],
    ["missing protocol-1 control", { ...active, control_protocol: null, lifecycle: null, projection_revision: null }, "invalid_control"],
    ["mismatched control protocol", { ...active, control_protocol: 0 }, "invalid_control"],
    ["retired control", { ...active, lifecycle: "retired" }, "invalid_control"],
    ["bootstrap control", { ...active, lifecycle: "bootstrap" }, "invalid_control"],
    ["scratch row", { ...active, invalid_scope: 1 }, "invalid_control"],
    ["malformed scratch marker", { ...active, invalid_scope: 2 }, "invalid_control"],
    ["negative projection", { ...active, projection_revision: -1 }, "invalid_control"],
    ["fractional projection", { ...active, projection_revision: 0.5 }, "invalid_control"],
    ["unsafe projection", { ...active, projection_revision: Number.MAX_SAFE_INTEGER + 1 }, "invalid_control"],
    ["non-numeric projection", { ...active, projection_revision: "0" }, "invalid_control"],
    ["null projection", { ...active, projection_revision: null }, "invalid_control"],
  ];
  for (const [label, row, expectedKind] of invalidRows) {
    assert.equal(validateReadControl([row]).kind, expectedKind, label);
  }
});

test("Read Control statement execution errors are not converted into legacy", async () => {
  const failure = new Error("no such table: canonical_room_control");
  const database = {
    prepare(sql) {
      return {
        sql,
        bind() { return this; },
        async all() { throw failure; },
      };
    },
    async batch(statements) { return Promise.all(statements.map((statement) => statement.all())); },
  };
  const statement = prepareReadControl(database, { code: "ABCDE", expectedRoomId: null });
  await assert.rejects(database.batch([statement]), failure);
});

test("stale requested-viewer fallback retains the controller's real shared-window submission", { timeout: 60_000 }, async () => {
  const hostAttack = card("Attack", "r1-shared-host");
  const secondAttack = card("Attack", "r1-shared-second");
  const game = await seed([
    player("HOST HELPER", "guan-yu", "Loyalist", [hostAttack]),
    player("SECOND HELPER", "zhao-yun", "Rebel", [secondAttack]),
    player("LIU BEI", "liu-bei", "Lord", []),
    player("TARGET", "simayi", "Rebel", []),
    player("SOURCE", "sun-quan", "Renegade", []),
  ], 2);
  const [host, second, liu, target] = game.players;
  assert.equal(query(`SELECT host_player_id FROM rooms WHERE code=${quote(game.code)}`), host.id);
  const credentialHash = query(`SELECT token_hash FROM players WHERE id=${quote(host.id)}`);
  sql(`UPDATE players SET token_hash=${quote(credentialHash)} WHERE id=${quote(second.id)}`);

  const opened = await requestAndSettle("trigger", {
    code: game.code, token: liu.token, providerId: "liu_bei_jijiang", targetId: target.id, preserveResponse: true,
  });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  assert.equal(stored(game).kind, "shared_response_window");
  const submitted = await requestForViewer("respond", {
    code: game.code, token: host.token, providerId: "card", cardIds: [hostAttack.id],
  }, host.id);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.data));

  const snapshot = await readLocalSnapshot(game, host.token);
  assert.deepEqual(snapshot.activeWindowSubmissions.map((row) => row.player_id), [host.id]);
  const fallback = resolveRoomStateViewer({
    allPlayers: snapshot.players,
    projectionPlayers: snapshot.players,
    credentialHash,
    hostPlayerId: snapshot.room.host_player_id,
    controllerOnly: false,
    requestedViewerId: "stale-requested-viewer",
    projectedActionPlayerId: null,
  });
  assert.equal(fallback.isTestController, true);
  assert.equal(fallback.me?.id, host.id, "the legacy stale-viewer fallback is the actual controller host");
  assert.equal(viewerActiveWindowSubmission(snapshot, "shared_response_window", fallback.me?.id)?.player_id, host.id);
  assert.equal(viewerActiveWindowSubmission(snapshot, "shared_response_window", second.id), null);

  const hostView = (await state(game.code, host.token, false, host.id)).data;
  const secondView = (await state(game.code, host.token, false, second.id)).data;
  assert.equal(hostView.currentAction.sharedWindow.locked, true);
  assert.equal(secondView.currentAction.sharedWindow.locked, false);
  assert.ok(hostView.myHand.some((held) => held.id === hostAttack.id));
  assert.equal(JSON.stringify(secondView).includes(hostAttack.id), false, "the other controlled seat's uncommitted card stays private");
});

test("stale requested-viewer fallback selects only its own real Negation row", { timeout: 60_000 }, async () => {
  const hostNegation = card("Negation", "r1-negation-host", "♣");
  const secondNegation = card("Negation", "r1-negation-second", "♠");
  const drawTwo = card("DrawTwo", "r1-negation-root");
  const game = await seed([
    player("HOST", "guan-yu", "Loyalist", [hostNegation]),
    player("SECOND", "zhao-yun", "Rebel", [secondNegation]),
    player("LORD", "cao-cao", "Lord", []),
    player("OTHER", "simayi", "Rebel", []),
    player("SOURCE", "sun-quan", "Renegade", [drawTwo]),
  ], 4);
  const [host, second, , , source] = game.players;
  assert.equal(query(`SELECT host_player_id FROM rooms WHERE code=${quote(game.code)}`), host.id);
  const credentialHash = query(`SELECT token_hash FROM players WHERE id=${quote(host.id)}`);
  sql(`UPDATE players SET token_hash=${quote(credentialHash)} WHERE id=${quote(second.id)}`);

  const opened = await request("play_card", { code: game.code, token: source.token, cardId: drawTwo.id, preserveResponse: true });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  assert.equal(stored(game).kind, "negation_window");
  const hostIntent = await requestForViewer("respond", {
    code: game.code, token: host.token, providerId: "negation_card", cardIds: [hostNegation.id],
  }, host.id);
  assert.equal(hostIntent.status, 200, JSON.stringify(hostIntent.data));
  const secondPass = await requestForViewer("decline_response", { code: game.code, token: host.token }, second.id);
  assert.equal(secondPass.status, 200, JSON.stringify(secondPass.data));

  const snapshot = await readLocalSnapshot(game, host.token);
  const controlledRows = snapshot.activeWindowSubmissions.map((row) => row.player_id).sort();
  assert.deepEqual(controlledRows, [host.id, second.id].sort());
  const fallback = resolveRoomStateViewer({
    allPlayers: snapshot.players,
    projectionPlayers: snapshot.players,
    credentialHash,
    hostPlayerId: snapshot.room.host_player_id,
    controllerOnly: false,
    requestedViewerId: "stale-requested-viewer",
    projectedActionPlayerId: null,
  });
  assert.equal(fallback.me?.id, host.id);
  assert.equal(viewerActiveWindowSubmission(snapshot, "negation_window", fallback.me?.id)?.player_id, host.id);
  assert.equal(viewerActiveWindowSubmission(snapshot, "negation_window", second.id)?.player_id, second.id);

  const hostView = (await state(game.code, host.token, false, host.id)).data;
  const secondView = (await state(game.code, host.token, false, second.id)).data;
  assert.equal(hostView.pendingNegation.submitted, true);
  assert.equal(secondView.pendingNegation.submitted, true);
  assert.ok(hostView.myHand.some((held) => held.id === hostNegation.id));
  assert.ok(secondView.myHand.some((held) => held.id === secondNegation.id));
  assert.equal(JSON.stringify(hostView).includes(secondNegation.id), false);
  assert.equal(JSON.stringify(secondView).includes(hostNegation.id), false);
});

test("shared Entourage waits for all helpers and chooses forward tie, with zero cost for the losing intent", async () => {
  const a = card("Dodge", "near-dodge"), b = card("Dodge", "other-dodge");
  const game = await seed([player("CAO", "cao-cao", "Lord", []), player("NEAR", "simayi", "Loyalist", [a]),
    player("OTHER", "zhen-ji", "Rebel", [b]), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [cao, near, other, source] = game.players;
  await openAttack(game, source, cao);
  const invoked = await requestAndSettle("respond", { code: game.code, token: cao.token, providerId: "cao_cao_hujia", preserveResponse: true });
  assert.equal(invoked.status, 200, JSON.stringify(invoked.data));
  const window = stored(game);
  assert.equal(window.kind, "shared_response_window");
  assert.equal(window.deadline - window.openedAt, 8000);
  const before = await state(game.code, source.token);
  assert.equal(before.data.presentationSnapshot.sharedResponseWindow.mode, "ENTOURAGE_DODGE");
  assert.equal(before.data.presentationSnapshot.interaction.decisionActorId, null);
  assert.equal(before.data.currentAction.options?.length ?? 0, 0);
  const offered = await submit(game, other, { cardIds: [b.id] });
  assert.equal(offered.status, 200, JSON.stringify(offered.data));
  assert.equal(stored(game).windowId, window.windowId, "one fast intent cannot settle");
  assert.ok((await state(game.code, other.token)).data.myHand.some((held) => held.id === b.id));
  assert.equal((await state(game.code, other.token)).data.currentAction.sharedWindow.locked, true);
  assert.deepEqual((await state(game.code, source.token)).data.presentationSnapshot.sharedResponseWindow,
    before.data.presentationSnapshot.sharedResponseWindow, "private intent never alters public window");
  const result = await submit(game, near, { cardIds: [a.id] });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal((await state(game.code, near.token)).data.myHand.some((held) => held.id === a.id), false);
  assert.equal((await state(game.code, other.token)).data.myHand.some((held) => held.id === b.id), true);
  assert.equal(discardIds(game.code).filter((id) => id === a.id).length, 1);
  const proofs = result.data.room.presentationSnapshot.attackDodgeResponses;
  assert.equal(proofs.length, 1, JSON.stringify(result.data.room.presentationSnapshot));
  assert.equal(proofs[0].responseActorId, near.id);
  assert.equal(proofs[0].targetId, cao.id);
  assert.equal(result.data.room.players.find((p) => p.id === cao.id).hp, 4);
});

test("shared Influencing Play consumes one forward Shu Attack and preserves Liu Bei as attacker", async () => {
  const game = await seed([player("LIU", "liu-bei", "Lord", []), player("FIRST", "guan-yu", "Loyalist", [card("Attack", "first")]),
    player("SECOND", "zhao-yun", "Rebel", [card("Attack", "second")]), player("TARGET", "simayi", "Renegade", [card("Dodge", "target-dodge")])], 0);
  const [liu, first, second, target] = game.players;
  const invoked = await requestAndSettle("trigger", { code: game.code, token: liu.token, providerId: "liu_bei_jijiang", targetId: target.id, preserveResponse: true });
  assert.equal(invoked.status, 200, JSON.stringify(invoked.data));
  assert.equal(stored(game).continuation.mode, "INFLUENCING_ATTACK");
  assert.equal((await submit(game, second, { cardIds: ["second"] })).status, 200);
  const resolved = await submit(game, first, { cardIds: ["first"] });
  assert.equal(resolved.status, 200, JSON.stringify(resolved.data));
  assert.equal((await state(game.code, first.token)).data.myHand.length, 0);
  assert.ok((await state(game.code, second.token)).data.myHand.some((c) => c.id === "second"));
  assert.equal(stored(game).continuation.sourceId, liu.id);
  assert.equal(stored(game).continuation.targetId, target.id);
  const snapshot = resolved.data.room.presentationSnapshot;
  assert.equal(snapshot.rootAction?.sourceId, liu.id, JSON.stringify(snapshot.rootAction));
  assert.equal(snapshot.rootAction?.physicalActorId, first.id);
});

test("Dying accepts one Peach per round and never carries losing intents to a fresh window", async () => {
  const game = await seed([player("DYING", "liu-bei", "Lord", [], 1), player("FIRST", "guan-yu", "Loyalist", [card("Peach", "p1"), card("Peach", "p2"), card("Peach", "p3")]),
    player("SECOND", "zhao-yun", "Rebel", [card("Peach", "loser")]), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [target, first, second, source] = game.players;
  sql(`UPDATE players SET hp=-1 WHERE id=${quote(target.id)}`);
  await openAttack(game, source, target);
  const damaged = await requestAndSettle("decline_response", { code: game.code, token: target.token, preserveResponse: true });
  assert.equal(damaged.status, 200, JSON.stringify(damaged.data));
  const seen = new Set();
  for (let index = 0; index < 3; index++) {
    const window = stored(game);
    assert.equal(window.continuation.mode, "DYING_PEACH");
    assert.equal(window.round, index + 1);
    assert.equal(window.deadline - window.openedAt, 8000);
    assert.equal(seen.has(window.windowId), false); seen.add(window.windowId);
    for (const viewer of [target, first, second, source]) {
      const view = (await state(game.code, viewer.token)).data;
      assert.equal(view.currentAction.sharedWindow.locked, false, "fresh window has no inherited choice");
    }
    assert.equal((await submit(game, first, { cardIds: [`p${index + 1}`] })).status, 200);
    if (index === 0) assert.equal((await submit(game, second, { cardIds: ["loser"] })).status, 200);
    else assert.equal((await submit(game, second)).status, 200);
    assert.equal((await submit(game, target)).status, 200);
    const closed = await submit(game, source);
    assert.equal(closed.status, 200, JSON.stringify(closed.data));
    const after = (await state(game.code, source.token)).data;
    assert.equal(after.players.find((p) => p.id === target.id).hp, -1 + index);
    assert.ok((await state(game.code, second.token)).data.myHand.some((c) => c.id === "loser"));
  }
  assert.notEqual(stored(game)?.kind, "shared_response_window");
  assert.equal(discardIds(game.code).includes("loser"), false);
});

test("shared Dying Peach is a private respond intent and rescues once at the fixed deadline", async () => {
  const peach = card("Peach", "huang-gai-rescue-peach", "♥");
  const game = await seed([player("HUANG GAI", "huang-gai", "Lord", [], 1), player("SIMA YI", "simayi", "Loyalist", [peach]),
    player("CAO CAO", "cao-cao", "Rebel", [card("Peach", "other-rescue-peach", "♦")]), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])], 3);
  const [target, rescuer, silent, source] = game.players;
  await openAttack(game, source, target);
  const damaged = await requestAndSettle("decline_response", { code: game.code, token: target.token, preserveResponse: true });
  assert.equal(damaged.status, 200, JSON.stringify(damaged.data));
  assert.equal(damaged.data.room.phase, "dying");
  assert.equal(damaged.data.room.players.find((p) => p.id === target.id).hp, 0);
  const window = stored(game);
  assert.equal(window.continuation.mode, "DYING_PEACH");

  const rescuerView = (await state(game.code, rescuer.token)).data;
  assert.equal(rescuerView.currentAction.kind, "dying");
  assert.equal(rescuerView.currentAction.actorId, rescuer.id);
  assert.ok(rescuerView.currentAction.legalActions.includes("respond"));
  const option = rescuerView.currentAction.options.find((candidate) => candidate.activation === "implicit"
    && candidate.satisfies === "peach" && candidate.selection?.type === "cards"
    && candidate.selection.min === 1 && candidate.selection.max === 1
    && candidate.selection.eligibleCardIds.includes(peach.id));
  assert.ok(option, "the current viewer receives an implicit legal physical Peach option");
  assert.ok(rescuerView.currentAction.legalActions.includes("skip_rescue"));
  assert.ok(rescuerView.myHand.some((held) => held.id === peach.id));

  const intent = await request("respond", { code: game.code, token: rescuer.token, windowId: window.windowId, providerId: option.providerId, cardId: peach.id });
  assert.equal(intent.status, 200, JSON.stringify(intent.data));
  const locked = (await state(game.code, rescuer.token)).data;
  assert.equal(locked.currentAction.sharedWindow.locked, true);
  assert.equal(locked.currentAction.sharedWindow.choice, "intent");
  assert.ok(locked.myHand.some((held) => held.id === peach.id), "intent submission does not consume the card");
  const silentView = (await state(game.code, silent.token)).data;
  assert.deepEqual(silentView.presentationSnapshot.sharedResponseWindow, locked.presentationSnapshot.sharedResponseWindow);
  assert.equal(silentView.currentAction.sharedWindow.locked, false);
  assert.equal(silentView.timeline.some((event) => event.card?.id === peach.id || event.cards?.some((entry) => entry.id === peach.id)), false,
    "an uncommitted private intent is not a public card play");

  expireSharedWindow(game, stored(game));
  const resolved = await request("advance_timers", { code: game.code, token: source.token });
  assert.equal(resolved.status, 200, JSON.stringify(resolved.data));
  assert.equal(resolved.data.room.players.find((p) => p.id === target.id).hp, 1);
  assert.notEqual(resolved.data.room.status, "finished");
  assert.equal((await state(game.code, rescuer.token)).data.myHand.some((held) => held.id === peach.id), false);
  assert.equal(discardIds(game.code).filter((id) => id === peach.id).length, 1);
  assert.equal(resolved.data.room.presentationSnapshot.sharedResponseContributions.at(-1).actorId, rescuer.id);
});

test("window auth, one lock, immutable timer, refresh privacy and invalid intents", async () => {
  const game = await seed([player("CAO", "cao-cao", "Lord", []), player("ONE", "simayi", "Loyalist", [card("Dodge", "one")]),
    player("TWO", "zhen-ji", "Rebel", [card("Dodge", "two")]), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [cao, one, two, source] = game.players;
  await openAttack(game, source, cao);
  await requestAndSettle("respond", { code: game.code, token: cao.token, providerId: "cao_cao_hujia", preserveResponse: true });
  const window = stored(game);
  for (const bad of [{ token: source.token, windowId: window.windowId, cardIds: ["one"], providerId: "card" },
    { token: one.token, windowId: "old", cardIds: ["one"], providerId: "card" },
    { token: one.token, windowId: window.windowId, cardIds: ["two"], providerId: "card" },
    { token: one.token, windowId: window.windowId, cardIds: ["one"], providerId: "forged" },
    { token: one.token, windowId: window.windowId, cardIds: ["one"], providerId: "card", rootEventId: "forged" }]) {
    assert.ok([403, 409].includes((await request("respond", { code: game.code, ...bad })).status));
  }
  const offered = await submit(game, one, { cardIds: ["one"] });
  assert.equal(offered.status, 200);
  assert.equal((await submit(game, one, { cardIds: ["one"] })).status, 200, "identical retry is idempotent");
  assert.equal((await submit(game, one)).status, 409, "a different retry cannot replace a locked choice");
  const fingerprint = () => query(`SELECT json_object('pending',pending_json,'log',log_json,'commit',shared_response_commit_id) FROM rooms WHERE code=${quote(game.code)}`);
  const saved = fingerprint();
  const publicViews = [];
  for (const viewer of game.players) {
    const view = (await state(game.code, viewer.token)).data;
    publicViews.push(view.presentationSnapshot.sharedResponseWindow);
    assert.equal(view.responseCountdownVisibleAt, window.openedAt);
    assert.equal(view.currentAction.deadline, window.deadline);
    if (viewer.id !== one.id) assert.equal(view.currentAction.sharedWindow.locked, false);
    assert.doesNotMatch(JSON.stringify(view.presentationSnapshot.sharedResponseWindow), /cardIds|providerId|eligible|submission/);
  }
  assert.equal(fingerprint(), saved, "GET/refresh never mutates the window");
  assert.ok(publicViews.every((view) => JSON.stringify(view) === JSON.stringify(publicViews[0])));
  assert.equal((await submit(game, two)).status, 200);
  assert.equal(discardIds(game.code).filter((id) => id === "one").length, 1);
  await Promise.all([request("advance_timers", { code: game.code, token: source.token }), request("advance_timers", { code: game.code, token: source.token })]);
  assert.equal(discardIds(game.code).filter((id) => id === "one").length, 1);
});

test("a stale nearer intent is ignored, and a genuine farther physical Dodge wins", async () => {
  const game = await seed([player("CAO", "cao-cao", "Lord", []), player("NEAR", "simayi", "Loyalist", [card("Dodge", "near")]),
    player("FAR", "zhen-ji", "Rebel", [card("Dodge", "far")]), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [cao, near, far, source] = game.players;
  await openAttack(game, source, cao);
  await requestAndSettle("respond", { code: game.code, token: cao.token, providerId: "cao_cao_hujia", preserveResponse: true });
  assert.equal((await submit(game, near, { cardIds: ["near"] })).status, 200);
  sql(`UPDATE players SET hand_json='[]' WHERE id=${quote(near.id)}`);
  assert.equal((await submit(game, far, { cardIds: ["far"] })).status, 200);
  assert.equal(discardIds(game.code).includes("near"), false);
  assert.equal(discardIds(game.code).filter((id) => id === "far").length, 1);
});

test("all Pass returns Cao Cao without damage and disables repeated Entourage in that decision", async () => {
  const game = await seed([player("CAO", "cao-cao", "Lord", [card("Dodge", "own")]), player("ONE", "simayi", "Loyalist", []),
    player("TWO", "zhen-ji", "Rebel", []), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [cao, one, two, source] = game.players;
  await openAttack(game, source, cao);
  await requestAndSettle("respond", { code: game.code, token: cao.token, providerId: "cao_cao_hujia", preserveResponse: true });
  assert.equal((await submit(game, one)).status, 200);
  assert.equal((await submit(game, two)).status, 200);
  const own = (await state(game.code, cao.token)).data;
  assert.equal(own.currentAction.actorId, cao.id);
  assert.equal(own.players.find((p) => p.id === cao.id).hp, 4);
  assert.equal(own.currentAction.options.some((option) => option.providerId === "cao_cao_hujia"), false);
  assert.ok(own.currentAction.options.some((option) => option.selection?.eligibleCardIds.includes("own")));
});

test("GET reads only the active response window and safely ignores malformed pending JSON", async () => {
  const game = await seed([player("CAO", "cao-cao", "Lord", []), player("ONE", "simayi", "Loyalist", [card("Dodge", "stale-one")]),
    player("TWO", "zhen-ji", "Rebel", [card("Dodge", "stale-two")]), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [cao, one, two, source] = game.players;
  await openAttack(game, source, cao);
  await requestAndSettle("respond", { code: game.code, token: cao.token, providerId: "cao_cao_hujia", preserveResponse: true });
  const originalWindow = stored(game);
  assert.equal((await submit(game, one, { cardIds: ["stale-one"] })).status, 200);
  assert.equal((await state(game.code, one.token)).data.currentAction.sharedWindow.locked, true);

  const nextWindow = { ...originalWindow, windowId: `next-${originalWindow.windowId}` };
  sql(`UPDATE rooms SET pending_json=${quote(JSON.stringify(nextWindow))} WHERE code=${quote(game.code)}`);
  const nextViewer = (await state(game.code, one.token)).data;
  assert.equal(nextViewer.currentAction.sharedWindow.windowId, nextWindow.windowId);
  assert.equal(nextViewer.currentAction.sharedWindow.locked, false, "a historical row cannot lock a new window");
  assert.ok(nextViewer.myHand.some((held) => held.id === "stale-one"), "reading a stale intent does not consume its card");
  assert.equal((await state(game.code, two.token)).data.currentAction.sharedWindow.locked, false, "another viewer cannot see the stale private row");

  sql(`UPDATE rooms SET pending_json='not-json' WHERE code=${quote(game.code)}`);
  const malformed = await state(game.code, source.token);
  assert.equal(malformed.status, 200);
  assert.equal(malformed.data.pending, null);
  assert.equal(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`), "not-json", "GET remains read-only for malformed legacy state");
});

test("a selected Peach completes Prudence and hand-loss triggers before any fresh dying round", async () => {
  const game = await seed([player("TARGET", "lady-gan", "Lord", [], 1), player("DONOR", "lu-xun", "Loyalist", [card("Peach", "p")]),
    player("OTHER", "zhao-yun", "Rebel", [card("Peach", "loser")]), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [target, donor, other, source] = game.players;
  sql(`UPDATE players SET hp=-1 WHERE id=${quote(target.id)}`);
  await openAttack(game, source, target);
  await requestAndSettle("decline_response", { code: game.code, token: target.token, preserveResponse: true });
  const firstWindow = stored(game).windowId;
  for (const viewer of [source, target, other]) assert.equal((await submit(game, viewer)).status, 200);
  const healed = await submit(game, donor, { cardIds: ["p"] });
  assert.equal(healed.status, 200, JSON.stringify(healed.data));
  assert.equal(stored(game).kind, "trigger");
  assert.equal(stored(game).event, "hp_recovered");
  const receipt = healed.data.room.presentationSnapshot.sharedResponseContributions;
  assert.equal(receipt.at(-1).actorId, donor.id);
  assert.equal(receipt.at(-1).effectiveKind, "Peach");
  assert.equal(stored(game).continuation.resume.pending.sharedRescue.round, 1);
  const skipped = await requestAndSettle("decline_trigger", { code: game.code, token: target.token, preserveResponse: true });
  assert.equal(skipped.status, 200, JSON.stringify(skipped.data));
  assert.equal(stored(game).kind, "trigger"); assert.equal(stored(game).event, "hand_lost");
  const wind = await requestAndSettle("decline_trigger", { code: game.code, token: donor.token, preserveResponse: true });
  assert.equal(wind.status, 200, JSON.stringify(wind.data));
  assert.equal(stored(game).kind, "shared_response_window");
  assert.equal(stored(game).round, 2); assert.notEqual(stored(game).windowId, firstWindow);
  assert.ok((await state(game.code, other.token)).data.myHand.some((c) => c.id === "loser"));
});

test("Sun Quan Wu Peach bonus uses one card, while a losing Hua Tuo intent stays private", async () => {
  const game = await seed([player("SUN", "sun-quan", "Lord", [], 1), player("WU", "zhou-yu", "Loyalist", [card("Peach", "wu")]),
    player("DOCTOR", "hua-tuo", "Rebel", [card("Dodge", "first-aid", "♥")]), player("SOURCE", "liu-bei", "Renegade", [card("Attack", "attack")])]);
  const [target, wu, doctor, source] = game.players;
  await openAttack(game, source, target);
  await requestAndSettle("decline_response", { code: game.code, token: target.token, preserveResponse: true });
  assert.equal((await submit(game, doctor, { providerId: "hua_tuo_first_aid", cardIds: ["first-aid"] })).status, 200);
  for (const viewer of [source, target]) assert.equal((await submit(game, viewer)).status, 200);
  const saved = await submit(game, wu, { cardIds: ["wu"] });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.room.players.find((p) => p.id === target.id).hp, 2);
  assert.ok((await state(game.code, doctor.token)).data.myHand.some((c) => c.id === "first-aid"));
  assert.equal(saved.data.room.timeline.some((event) => event.sharedResponseContribution?.actorId === doctor.id), false);
});

test("a Peach round with no valid winner defeats exactly once, without an infinite new round", async () => {
  const game = await seed([player("TARGET", "liu-bei", "Lord", [], 1), player("ONE", "guan-yu", "Loyalist", []),
    player("TWO", "zhao-yun", "Rebel", []), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [target, one, two, source] = game.players;
  await openAttack(game, source, target);
  await requestAndSettle("decline_response", { code: game.code, token: target.token, preserveResponse: true });
  for (const viewer of [target, one, two]) assert.equal((await submit(game, viewer)).status, 200);
  const defeated = await submit(game, source);
  assert.equal(defeated.status, 200, JSON.stringify(defeated.data));
  assert.equal(defeated.data.room.players.find((p) => p.id === target.id).alive, false);
  assert.notEqual(stored(game)?.kind, "shared_response_window");
  const log = query(`SELECT log_json FROM rooms WHERE code=${quote(game.code)}`);
  await request("advance_timers", { code: game.code, token: source.token });
  assert.equal(query(`SELECT log_json FROM rooms WHERE code=${quote(game.code)}`), log);
});

test("expired interrupted shared lease recovers once and rejects late intents", async () => {
  const game = await seed([player("CAO", "cao-cao", "Lord", []), player("ONE", "simayi", "Loyalist", [card("Dodge", "one")]),
    player("TWO", "zhen-ji", "Rebel", [card("Dodge", "two")]), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
  const [cao, one, two, source] = game.players;
  await openAttack(game, source, cao);
  await requestAndSettle("respond", { code: game.code, token: cao.token, providerId: "cao_cao_hujia", preserveResponse: true });
  assert.equal((await submit(game, one, {cardIds:["one"]})).status,200);
  const window=stored(game);
  const { sharedResponseForPlayer }=await import('../../game/shared-response-strategies.ts');
  const original=sharedResponseForPlayer(window,{...one,hero:'simayi',alive:true});
  // Model an interrupted Worker after the durable one-winner claim but before any domain cost.
  window.openedAt=Date.now()-9000; window.deadline=window.openedAt+8000;
  sql(`UPDATE shared_response_window_submissions SET created_at=${window.openedAt+1000} WHERE window_id=${quote(window.windowId)}`);
  window.settlement={state:'CLAIMED',claimId:'interrupted',leaseUntil:Date.now()-1,
    winner:{playerId:one.id,providerId:'card',cardIds:['one'],pending:original}};
  sql(`UPDATE rooms SET phase='resolving',pending_json=${quote(JSON.stringify(window))} WHERE code=${quote(game.code)}`);
  const late=await submit(game,two,{cardIds:['two']});
  assert.equal(late.status,409);
  await Promise.all([request('advance_timers',{code:game.code,token:source.token}),request('advance_timers',{code:game.code,token:source.token})]);
  assert.equal(discardIds(game.code).filter(id=>id==='one').length,1);
  assert.equal((await state(game.code,two.token)).data.myHand.some(c=>c.id==='two'),true);
  assert.notEqual(stored(game)?.kind,'shared_response_window');
});

test("expired shared windows recover before stale legacy timers or Passes, without accepting late intent", async () => {
  {
    const game = await seed([player("SIMAYI", "simayi", "Renegade", []), player("CAO", "cao-cao", "Lord", []),
      player("XIAHOU", "xiahou-dun", "Rebel", [card("Attack", "attack")]),
      player("ZHANG", "zhang-liao", "Loyalist", [card("Dodge", "entourage-dodge")])], 2);
    const [silent, cao, source, winner] = game.players;
    await openAttack(game, source, cao);
    await requestAndSettle("respond", { code: game.code, token: cao.token, providerId: "cao_cao_hujia", preserveResponse: true });
    await submit(game, winner, { cardIds: ["entourage-dodge"] });
    const window = stored(game);
    const before = (await state(game.code, silent.token)).data;
    const wrongWindow = await request("decline_response", { code: game.code, token: silent.token,
      context: { ...staleSharedContext(before), windowId: "older-window" } });
    assert.equal(wrongWindow.status, 409);
    assert.equal(stored(game).windowId, window.windowId, "a stale window identity cannot advance the current window");
    expireSharedWindow(game, window);
    const recovered = await request("decline_response", { code: game.code, token: silent.token, context: staleSharedContext(before) });
    assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
    assert.notEqual(stored(game)?.kind, "shared_response_window");
    assert.equal(discardIds(game.code).filter((id) => id === "entourage-dodge").length, 1);
    assert.equal((await state(game.code, silent.token)).data.myHand.length, 0, "expired Pass did not spend a card or create a new choice");
    assert.equal(recovered.data.room.presentationSnapshot.sharedResponseContributions.at(-1).actorId, winner.id);
  }

  {
    const game = await seed([player("LIU", "liu-bei", "Lord", []), player("FIRST SHU", "guan-yu", "Loyalist", [card("Attack", "influence-attack")]),
      player("SECOND SHU", "zhao-yun", "Rebel", []), player("TARGET", "simayi", "Renegade", [])], 0);
    const [liu, winner, silent, target] = game.players;
    const invoked = await requestAndSettle("trigger", { code: game.code, token: liu.token, providerId: "liu_bei_jijiang", targetId: target.id, preserveResponse: true });
    assert.equal(invoked.status, 200, JSON.stringify(invoked.data));
    await submit(game, winner, { cardIds: ["influence-attack"] });
    const window = stored(game);
    const view = (await state(game.code, silent.token)).data;
    expireSharedWindow(game, window);
    const resumed = await request("start_response_timer", { code: game.code, token: silent.token,
      context: staleSharedContext(view) });
    assert.equal(resumed.status, 200, JSON.stringify(resumed.data));
    assert.notEqual(stored(game)?.kind, "shared_response_window");
    assert.equal(discardIds(game.code).filter((id) => id === "influence-attack").length, 1);
    assert.equal((await state(game.code, silent.token)).data.myHand.length, 0);
  }

  {
    const game = await seed([player("TARGET", "liu-bei", "Lord", [], 1), player("DONOR", "guan-yu", "Loyalist", [card("Peach", "dying-peach")]),
      player("SILENT", "zhao-yun", "Rebel", []), player("SOURCE", "sun-quan", "Renegade", [card("Attack", "attack")])]);
    const [target, donor, silent, source] = game.players;
    await openAttack(game, source, target);
    await requestAndSettle("decline_response", { code: game.code, token: target.token, preserveResponse: true });
    await submit(game, donor, { cardIds: ["dying-peach"] });
    const window = stored(game);
    assert.equal(window.continuation.mode, "DYING_PEACH");
    const view = (await state(game.code, silent.token)).data;
    expireSharedWindow(game, window);
    const resumed = await request("skip_rescue", { code: game.code, token: silent.token, context: staleSharedContext(view) });
    assert.equal(resumed.status, 200, JSON.stringify(resumed.data));
    assert.notEqual(stored(game)?.kind, "shared_response_window");
    assert.equal(discardIds(game.code).filter((id) => id === "dying-peach").length, 1);
    assert.equal(resumed.data.room.players.find((entry) => entry.id === target.id).hp, 1);
    assert.equal((await state(game.code, silent.token)).data.myHand.length, 0);
  }
});

test("one Entourage winner satisfies only one of Lu Bu's two required Dodges",async()=>{
  const game=await seed([player('CAO','cao-cao','Lord',[card('Dodge','own')]),player('HELPER','simayi','Loyalist',[card('Dodge','converted')]),
    player('OTHER','zhen-ji','Rebel',[]),player('SOURCE','lü-bu','Renegade',[card('Attack','attack')])]);
  const [cao,helper,other,source]=game.players;
  await openAttack(game,source,cao);
  await requestAndSettle('respond',{code:game.code,token:cao.token,providerId:'cao_cao_hujia',preserveResponse:true});
  await submit(game,other);
  const partial=await submit(game,helper,{cardIds:['converted']});
  assert.equal(partial.status,200,JSON.stringify(partial.data));
  assert.equal(stored(game).kind,'response');
  assert.equal(stored(game).actorId,cao.id);
  assert.equal(stored(game).requirement.count,1);
  assert.equal(partial.data.room.players.find(p=>p.id===cao.id).hp,4);
  assert.equal(partial.data.room.presentationSnapshot.attackDodgeResponses?.length??0,0,'no premature full-block proof');
  assert.equal(partial.data.room.presentationSnapshot.sharedResponseContributions.at(-1).effectiveKind,'Dodge');
  const finished=await requestAndSettle('respond',{code:game.code,token:cao.token,providerId:'card',cardId:'own',preserveResponse:true});
  assert.equal(finished.status,200,JSON.stringify(finished.data));
  assert.equal(finished.data.room.players.find(p=>p.id===cao.id).hp,4);
});

test("winning Hua Tuo First Aid invokes the original one-Peach resolver",async()=>{
  const game=await seed([player('TARGET','liu-bei','Lord',[],1),player('DOCTOR','hua-tuo','Loyalist',[card('Dodge','red','♥')]),
    player('OTHER','zhao-yun','Rebel',[]),player('SOURCE','sun-quan','Renegade',[card('Attack','attack')])]);
  const [target,doctor,other,source]=game.players;
  await openAttack(game,source,target);
  await requestAndSettle('decline_response',{code:game.code,token:target.token,preserveResponse:true});
  for(const viewer of [target,other,source]) await submit(game,viewer);
  const saved=await submit(game,doctor,{providerId:'hua_tuo_first_aid',cardIds:['red']});
  assert.equal(saved.status,200,JSON.stringify(saved.data));
  assert.equal(saved.data.room.players.find(p=>p.id===target.id).hp,1);
  assert.equal(discardIds(game.code).filter(id=>id==='red').length,1);
  assert.equal(saved.data.room.presentationSnapshot.sharedResponseContributions.at(-1).actorId,doctor.id);
});
