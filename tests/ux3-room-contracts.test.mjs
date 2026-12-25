import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import { loadRoomReadSnapshot, loadVersionedReadMetadata, loadVersionedRoomSnapshot } from "../app/api/rooms/read-snapshot.ts";
import * as readSnapshotModule from "../app/api/rooms/read-snapshot.ts";
import { protectedReadContextMatches, viewerCoreKeyForRead } from "../app/api/rooms/read-version.ts";
import { ViewerCoreCache } from "../app/api/rooms/projection-cache.ts";
import {
  appendUniqueEvents,
  describeEvent,
  eventCards,
  eventImportance,
  isJudgementReveal,
  movesDirectlyToDiscard,
  publicSequenceForEvent,
  retainsAtPlayer,
  settlesInJudgement,
} from "../app/presentation/projection/event-helpers.ts";
import "./room-projection-cache.test.mjs";
import "./ux3-public-game-history.test.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("WP3-A A01 rejects roster and overlay scope mismatches", async () => {
  const projection = await import("../app/api/rooms/read-projection.ts").catch((error) => {
    if (error?.code === "ERR_MODULE_NOT_FOUND") return null;
    throw error;
  });
  assert.ok(projection, "the released WP3-A projection seam exists");

  const freshDto = {
    serverNow: 50_000,
    code: "ABCDE",
    status: "playing",
    actionPlayerId: null, meId: "seat-a", isHost: true, isTestController: true,
    players: [
      { id: "seat-a", name: "A", seat: 0, alive: true, isBot: false, connected: true, botStatus: null },
      { id: "seat-b", name: "B", seat: 1, alive: true, isBot: true, connected: false, botStatus: "waiting_for_human" },
    ],
  };
  const facts = { roomUuid: "room-a", viewerId: "seat-a", hostId: "seat-a",
    isTestController: true, controllerOnly: false, sessionPlayerIds: ["seat-a"] };
  const scope = projection.createViewerProjectionScope(facts);
  const overlay = {
    scope,
    roomStatus: "playing",
    actionPlayerId: null,
    controlledPlayerIds: ["seat-a"],
    roster: [
      { playerId: "seat-a", seat: 0, connectedAt: 0 },
      { playerId: "seat-b", seat: 1, connectedAt: 0 },
    ],
    latestBotWorkStatus: new Map(),
  };
  const split = projection.splitViewerProjection(freshDto, true, scope);
  assert.equal(split.kind, "viewer_core");
  assert.equal(Object.hasOwn(split.viewerCore, "serverNow"), false);
  assert.equal(Object.hasOwn(split.viewerCore.players[0], "connected"), false);
  assert.equal(Object.hasOwn(split.viewerCore.players[1], "botStatus"), false);
  assert.equal(projection.assembleViewerProjection(split, overlay, 50_000).kind, "assembled",
    "the exact current roster remains a valid assembly scope");
  assert.deepEqual(projection.assembleViewerProjection(split, {
    ...overlay,
    roster: [...overlay.roster].reverse(),
  }, 50_000), { kind: "scope_mismatch" }, "reordered current roster cannot attach to this viewer core");
  assert.deepEqual(projection.assembleViewerProjection(split, {
    ...overlay,
    roster: overlay.roster.map((row, index) => index === 1 ? { ...row, playerId: "other-seat" } : row),
  }, 50_000), { kind: "scope_mismatch" }, "a different current player identity cannot attach to this viewer core");
  for (const changed of [
    {},
    { roomUuid: "room-b" },
    { viewerId: "seat-b", sessionPlayerIds: ["seat-a", "seat-b"] },
    { sessionPlayerIds: ["seat-a", "seat-b"] },
  ]) {
    const other = projection.createViewerProjectionScope({ ...facts, ...changed });
    assert.ok(other);
    assert.deepEqual(projection.assembleViewerProjection(split, { ...overlay, scope: other }, 50_000),
      { kind: "scope_mismatch" }, "a distinct invocation or identity cannot attach even with the same roster");
  }
  assert.deepEqual(projection.assembleViewerProjection(split, { ...overlay, controlledPlayerIds: [] }, 50_000),
    { kind: "scope_mismatch" }, "presence must use the exact controlled membership");
  for (const change of [{ roomStatus: "finished" }, { actionPlayerId: "seat-b" }]) {
    assert.deepEqual(projection.assembleViewerProjection(split, { ...overlay, ...change }, 50_000),
      { kind: "scope_mismatch" }, "stable projection facts cannot be replaced by overlay copies");
  }
  const wrongViewer = projection.splitViewerProjection({ ...freshDto, meId: "seat-b" }, true, scope);
  assert.equal(wrongViewer.kind, "viewer_core");
  assert.deepEqual(projection.assembleViewerProjection(wrongViewer, overlay, 50_000), { kind: "scope_mismatch" });
  assert.equal(projection.splitViewerProjection(freshDto, true, null).kind, "bypass");
  assert.ok(Object.isFrozen(scope) && Object.isFrozen(scope.sessionPlayerIds));
});

test("WP3-A A02 rebuilds strict presence boundaries and current bot status precedence", async () => {
  const projection = await import("../app/api/rooms/read-projection.ts");
  const now = 200_000;
  const sourcePlayers = [
    { id: "presence-89999", name: "A", seat: 0, alive: true, connected: false, isBot: false, botStatus: null },
    { id: "presence-90000", name: "B", seat: 1, alive: true, connected: true, isBot: false, botStatus: null },
    { id: "controlled-stale", name: "C", seat: 2, alive: true, connected: false, isBot: false, botStatus: null },
    { id: "bot-unsupported", name: "D", seat: 3, alive: true, connected: true, isBot: true, botStatus: null },
    { id: "bot-failed", name: "E", seat: 4, alive: true, connected: true, isBot: true, botStatus: null },
    { id: "bot-pending", name: "F", seat: 5, alive: true, connected: true, isBot: true, botStatus: null },
    { id: "bot-claimed", name: "G", seat: 6, alive: true, connected: true, isBot: true, botStatus: null },
    { id: "bot-actor", name: "H", seat: 7, alive: true, connected: true, isBot: true, botStatus: null },
    { id: "bot-waiting", name: "I", seat: 8, alive: true, connected: true, isBot: true, botStatus: null },
    { id: "human-current", name: "J", seat: 9, alive: true, connected: true, isBot: false, botStatus: null },
  ];
  const scope = projection.createViewerProjectionScope({ roomUuid: "room", viewerId: "controlled-stale",
    hostId: "host", isTestController: false, controllerOnly: false, sessionPlayerIds: ["controlled-stale"] });
  const dto = { serverNow: now, status: "playing", actionPlayerId: "bot-actor", meId: "controlled-stale",
    isHost: false, isTestController: false, players: sourcePlayers };
  const split = projection.splitViewerProjection(dto, true, scope);
  assert.equal(split.kind, "viewer_core");
  const overlay = {
    scope,
    roomStatus: "playing",
    actionPlayerId: "bot-actor",
    controlledPlayerIds: ["controlled-stale"],
    roster: sourcePlayers.map((player) => ({
      playerId: player.id,
      seat: player.seat,
      connectedAt: player.id === "presence-89999" ? now - 89_999
        : player.id === "presence-90000" ? now - 90_000
          : player.id === "controlled-stale" ? now - 500_000 : now,
    })),
    latestBotWorkStatus: new Map([
      ["bot-unsupported", "unsupported"], ["bot-failed", "failed"],
      ["bot-pending", "pending"], ["bot-claimed", "claimed"], ["bot-actor", "running"],
      ["human-current", "pending"],
    ]),
  };
  const assembled = projection.assembleViewerProjection(split, overlay, now);
  assert.equal(assembled.kind, "assembled");
  assert.deepEqual(assembled.dto.players.map((player) => [player.id, player.connected, player.botStatus]), [
    ["presence-89999", true, null], ["presence-90000", false, null], ["controlled-stale", true, null],
    ["bot-unsupported", true, "unsupported"], ["bot-failed", true, "error"],
    ["bot-pending", true, "thinking"], ["bot-claimed", true, "thinking"],
    ["bot-actor", true, "thinking"], ["bot-waiting", true, "waiting_for_human"],
    ["human-current", true, null],
  ]);
  const failedActor = projection.assembleViewerProjection(projection.splitViewerProjection({
    ...dto, actionPlayerId: "bot-failed",
  }, true, scope), {
    ...overlay,
    actionPlayerId: "bot-failed",
  }, now);
  assert.equal(failedActor.kind, "assembled");
  assert.equal(failedActor.dto.players[4].botStatus, "error", "failed runtime status outranks current actor status");

  for (const roomStatus of ["lobby", "finished"]) {
    const statusOverlay = {
      ...overlay,
      roomStatus,
      latestBotWorkStatus: new Map([["bot-unsupported", "pending"], ["bot-failed", "failed"]]),
      actionPlayerId: "bot-unsupported",
    };
    const statusResult = projection.assembleViewerProjection(projection.splitViewerProjection({
      ...dto, status: roomStatus, actionPlayerId: "bot-unsupported",
    }, true, scope), statusOverlay, now);
    assert.equal(statusResult.kind, "assembled");
    assert.equal(statusResult.dto.players[3].botStatus, null, `${roomStatus} suppresses bot status`);
    assert.equal(statusResult.dto.players[4].botStatus, null, `${roomStatus} suppresses bot status`);
  }
});

test("WP3-A A03 keeps raw private-proof candidates out of viewer-core admission", async () => {
  const projection = await import("../app/api/rooms/read-projection.ts");
  const route = read("../app/api/rooms/route.ts");
  assert.equal(typeof projection.hasPrivateProofCandidate, "function");
  const candidateCheck = route.indexOf("const privateProofCandidatePresent = hasPrivateProofCandidate(rawLog)");
  const splitCall = route.indexOf("const split = splitViewerProjection(freshDto, eligible, projectionScope)");
  assert.ok(candidateCheck >= 0 && candidateCheck < splitCall,
    "the route derives candidate eligibility locally before creating a viewer core");
  assert.match(route, /if\s*\(!eligible\s*\|\|\s*includeAttackDodgeDiagnostics\)\s*return\s+freshDto/,
    "a candidate returns the complete current fresh DTO without passing private proof values into the split helper");
  assert.match(route, /const\s+eligible\s*=\s*!privateProofCandidatePresent[\s\S]{0,200}privateStealParticipantResult\s*==\s*null/,
    "only a request-local boolean reaches the split helper when both private result fields are absent");
  const now = 10_000;
  const candidates = [
    ["lower boundary", `@card:${JSON.stringify({ privateStealParticipantResult: { committedAt: now, eligibleUntil: now + 10_000 } })}`],
    ["upper boundary", `@card:${JSON.stringify({ privateStealParticipantResult: { committedAt: now - 10_000, eligibleUntil: now } })}`],
    ["future", `@card:${JSON.stringify({ privateStealParticipantResult: { committedAt: now + 1, eligibleUntil: now + 10_001 } })}`],
    ["expired", `@card:${JSON.stringify({ privateStealParticipantResult: { committedAt: now - 10_001, eligibleUntil: now - 1 } })}`],
    ["malformed", "@card:{\"privateStealParticipantResult\":{\"committedAt\":"],
    ["other viewer", `@card:${JSON.stringify({ privateToPlayerId: "other-viewer", privateStealParticipantResult: { viewerId: "other-viewer" } })}`],
    ["hidden", `@card:${JSON.stringify({ presentation: false, privateStealResult: { semantics: "PRIVATE_PROVEN" } })}`],
  ];
  const freshDto = { serverNow: 10_000, status: "playing", privateStealResult: null,
    privateStealParticipantResult: null, players: [] };
  for (const [label, entry] of candidates) {
    const eligible = !projection.hasPrivateProofCandidate([entry]);
    assert.equal(eligible, false, `${label} candidate conservatively disables viewer-core split`);
    const split = projection.splitViewerProjection(freshDto, eligible);
    assert.equal(split.kind, "bypass", `${label} candidate returns the complete current DTO`);
    assert.equal(split.dto, freshDto, `${label} candidate preserves the original current projection object`);
  }
  assert.equal(projection.hasPrivateProofCandidate(["@card:{malformed unrelated record"]), true,
    "an unparseable candidate line fails closed because its private fields cannot be classified");
  assert.equal(projection.hasPrivateProofCandidate(["ordinary public log", "@card:{\"id\":\"public-only\"}"]), false);
});

test("WP3-A A04 preserves the full serialized fresh projection and fails closed on unclassified fields", async () => {
  const projection = await import("../app/api/rooms/read-projection.ts");
  const freshDto = {
    serverNow: 12_000,
    code: "ABCDE",
    status: "playing",
    meId: "viewer", isHost: true, isTestController: false, actionPlayerId: null,
    currentAction: { kind: "response", options: [{ providerId: "card", cardId: "physical-card" }] },
    presentationSnapshot: { rootAction: { eventId: "root-event", resolutionId: "root-resolution" } },
    presentationV2: { stableBoundary: { kind: "CHOICE", eventId: "choice-event" } },
    causalEnvelope: { interactionId: "interaction-1", activeFrameId: "frame-1" },
    timeline: [{ id: "physical-event-1", card: { id: "physical-card" } }],
    publicPresentationTurn: { epoch: 2, startPublicSequence: 17 },
    myHand: [{ id: "private-card-1", kind: "Dodge" }],
    privateStealResult: null,
    privateStealParticipantResult: null,
    myRole: undefined,
    players: [
      { id: "viewer", name: "VIEWER", seat: 0, hp: undefined, maxHp: null, alive: true,
        connected: true, isBot: false, botStatus: null },
      { id: "bot", name: "BOT", seat: 1, hp: 3, maxHp: 4, alive: true,
        connected: true, isBot: true, botStatus: "error" },
    ],
  };
  const scope = projection.createViewerProjectionScope({ roomUuid: "room", viewerId: "viewer", hostId: "viewer",
    isTestController: false, controllerOnly: false, sessionPlayerIds: ["viewer"] });
  const split = projection.splitViewerProjection(freshDto, true, scope);
  assert.equal(split.kind, "viewer_core");
  const overlay = {
    scope,
    roomStatus: "playing",
    actionPlayerId: null,
    controlledPlayerIds: ["viewer"],
    roster: [
      { playerId: "viewer", seat: 0, connectedAt: 0 },
      { playerId: "bot", seat: 1, connectedAt: 11_000 },
    ],
    latestBotWorkStatus: new Map([["bot", "failed"]]),
  };
  const assembled = projection.assembleViewerProjection(split, overlay, freshDto.serverNow);
  assert.equal(assembled.kind, "assembled");
  assert.equal(JSON.stringify(assembled.dto), JSON.stringify(freshDto),
    "all stable/private/current fields and array order serialize exactly at the same time sample");
  assert.equal(Object.hasOwn(assembled.dto, "myRole"), true, "undefined own properties remain distinct from null in memory");
  assert.equal(JSON.stringify(assembled.dto).includes("myRole"), false, "JSON retains the existing omission behavior");

  const addedTimeField = { ...freshDto, projectedAt: freshDto.serverNow };
  const unknownSplit = projection.splitViewerProjection(addedTimeField, true);
  assert.equal(unknownSplit.kind, "bypass", "an unclassified changing field disables split admission");
  assert.equal(unknownSplit.dto, addedTimeField);
  const route = read("../app/api/rooms/route.ts");
  assert.match(route, /JSON\.stringify\(assembled\.dto\)\s*===\s*JSON\.stringify\(freshDto\)/,
    "the live route compares the complete assembled DTO against its direct fresh result before publication");
});

test("WP3-A A05 projection decomposition stays pure and does not mount a runtime cache or HTTP path", () => {
  const projection = read("../app/api/rooms/read-projection.ts");
  const route = read("../app/api/rooms/route.ts");
  assert.doesNotMatch(projection, /^\s*import\s/m, "the projection module has no module dependencies");
  assert.doesNotMatch(projection, /\b(?:D1Database|prepare\s*\(|batch\s*\(|fetch\s*\(|Request|Response|Headers|Date\.now|caches\.|ViewerCoreCache)\b/,
    "the projection module has no storage, clock authority, network, or cache access");
  assert.match(route, /loadRoomReadSnapshot<RoomRow,\s*PlayerRow>\(env\.DB/,
    "the existing full room snapshot remains the route's canonical producer");
  assert.doesNotMatch(route, /readVersionedRoom|ViewerCoreCache|projection-cache\.ts/,
    "WP3-A does not mount WP2-B versioning or a runtime cache");
});

const wp2aScope = (overrides = {}) => ({
  code: "ABCDE",
  expectedRoomId: "room-1",
  credentialHash: "member-hash",
  requestedViewerId: "member-1",
  variant: {
    kind: "ordinary",
    schemaCapability: "protocol_aware",
    projectionSchemaVersion: "projection-v1",
    configVariant: "standard",
  },
  ...overrides,
});

const wp2aControl = (overrides = {}) => ({
  room_uuid: "room-1",
  room_protocol: 1,
  control_protocol: 1,
  lifecycle: "active",
  projection_revision: 7,
  invalid_scope: 0,
  ...overrides,
});

const wp2aRoom = (overrides = {}) => ({
  id: "room-1",
  code: "ABCDE",
  host_player_id: "host-1",
  status: "playing",
  test_room: 0,
  test_hand_config_revision: 0,
  ...overrides,
});

const wp2aResult = (results) => ({ success: true, results });

function wp2aDatabase(resultsOrHandler) {
  const batches = [];
  const database = {
    prepare(sql) {
      return {
        sql,
        bindings: [],
        bind(...bindings) {
          this.bindings = bindings;
          return this;
        },
      };
    },
    async batch(statements) {
      batches.push(statements);
      return typeof resultsOrHandler === "function" ? resultsOrHandler(statements) : resultsOrHandler;
    },
  };
  return { database, batches };
}

function wp3bFixture(overrides = {}) {
  const state = {
    roomId: "room-1", hostId: "member-1", viewerId: "member-1", revision: 7,
    connectedAt: 10_000, work: "pending", bot: true, denied: false, log: "[]", now: 100_000,
    metadataReads: 0, fullReads: 0, builds: 0, gets: 0, clockReads: 0,
    reserves: 0, publications: 0, published: false, eligible: false, ...overrides,
  };
  const cache = new ViewerCoreCache();
  const access = {
    get(key) { state.gets++; return cache.get(key); },
    reserve(key) { state.reserves++; return cache.reserve(key); },
    publish(ticket, value) { state.publications++; state.published = cache.publish(ticket, value); return state.published; },
    abort: (ticket) => cache.abort(ticket),
  };
  const { database, batches } = wp2aDatabase(async (statements) => {
    const metadata = statements.length === 4;
    if (metadata) state.metadataReads++;
    else state.fullReads++;
    const revision = state.revisionForBatch?.(metadata, state) ?? state.revision;
    const room = wp2aRoom({
      id: state.roomId, host_player_id: state.hostId, phase: "play", pending_json: null, log_json: state.log,
    });
    const control = wp2aControl({ room_uuid: state.roomId, projection_revision: revision });
    const roster = [
      { id: "member-1", room_id: state.roomId, seat: 0, connected_at: 0, controller_type: "human", is_test_player: 0 },
      { id: "member-2", room_id: state.roomId, seat: 1, connected_at: 0, controller_type: "human", is_test_player: 0 },
      { id: "bot-1", room_id: state.roomId, seat: 2, connected_at: state.connectedAt,
        controller_type: state.bot ? "bot" : "human", is_test_player: 0 },
    ];
    const work = state.bot && state.work ? [{ bot_id: "bot-1", status: state.work }] : [];
    const isMember = (player) => !state.denied && player.id === state.viewerId;
    if (metadata) return [
      wp2aResult([control]), wp2aResult([room]),
      wp2aResult(roster.map((player) => ({ ...player, credential_match: Number(isMember(player)) }))),
      wp2aResult(work),
    ];
    return [wp2aResult([room]),
      wp2aResult(roster.map((player) => ({ ...player, token_hash: isMember(player) ? "member-hash" : "other-hash" }))),
      wp2aResult([]), wp2aResult([control]), wp2aResult(work)];
  });
  async function read(inputOverrides = {}) {
    const input = { ...wp2aScope({
      expectedRoomId: state.roomId, requestedViewerId: state.viewerId,
    }), selection: "explicit", ...inputOverrides };
    return readSnapshotModule.readVersionedViewerProjection(database, input, {
      cache: access,
      now() { state.clockReads++; return state.now; },
      async project(full, serverNow) {
        const build = ++state.builds;
        state.eligible = full.eligible;
        await state.beforeProject?.(full, build);
        const grant = full.currentGrant;
        return {
          serverNow, code: full.snapshot.room.code, status: full.snapshot.room.status,
          isTestController: false, isHost: grant.viewerId === grant.hostId, meId: grant.viewerId,
          actionPlayerId: null, privateStealResult: null, privateStealParticipantResult: null,
          players: full.snapshot.players.map((player) => {
            const isBot = player.controller_type === "bot";
            const status = full.overlay.latestBotWorkStatus.get(player.id);
            const botStatus = !isBot || full.snapshot.room.status === "lobby" || full.snapshot.room.status === "finished" ? null
              : status === "unsupported" ? "unsupported" : status === "failed" ? "error"
                : status === "pending" || status === "claimed" ? "thinking" : "waiting_for_human";
            return {
              id: player.id, seat: player.seat, alive: true,
              connected: grant.controlledSeatIds.includes(player.id) || serverNow - player.connected_at < 90_000,
              isBot, botStatus,
            };
          }),
        };
      },
    });
  }
  return { state, cache, database, batches, read };
}

test("WP3-B B01/B04 authorizes before an exact hit and rebuilds only current overlay", async () => {
  const fixture = wp3bFixture();
  const first = await fixture.read();
  assert.equal(first.kind, "projected");
  assert.deepEqual(fixture.batches.map((batch) => batch.length), [4, 5]);
  assert.equal(fixture.state.builds, 1);
  assert.deepEqual({ eligible: fixture.state.eligible, reserves: fixture.state.reserves,
    publications: fixture.state.publications, published: fixture.state.published },
  { eligible: true, reserves: 1, publications: 1, published: true }, "the first eligible build is admitted");
  assert.equal(first.dto.players[2].connected, false);
  assert.equal(first.dto.players[2].botStatus, "thinking");

  fixture.state.connectedAt = 10_001;
  fixture.state.work = "failed";
  const hit = await fixture.read();
  assert.equal(hit.kind, "projected");
  assert.deepEqual(fixture.batches.map((batch) => batch.length), [4, 5, 4]);
  assert.equal(fixture.state.builds, 1, "an exact hit never reads or rebuilds the full snapshot");
  assert.equal(hit.dto.players[2].connected, true, "presence uses the current metadata at the strict boundary");
  assert.equal(hit.dto.players[2].botStatus, "error", "current work status is overlaid");
  fixture.state.denied = true;
  const gets = fixture.state.gets;
  assert.deepEqual(await fixture.read(), { kind: "denied" });
  assert.equal(fixture.state.gets, gets, "revocation is checked before any cache lookup");
  assert.equal(fixture.state.clockReads, 2);
});

test("WP3-B B02 current revision, viewer, grant, UUID and variants isolate cached values", async () => {
  const fixture = wp3bFixture();
  assert.equal((await fixture.read()).kind, "projected");
  for (const change of [
    { revision: 8 },
    { hostId: "member-2" },
    { viewerId: "member-2" },
    { roomId: "room-2" },
    { bot: false },
  ]) {
    Object.assign(fixture.state, change);
    const builds = fixture.state.builds;
    assert.equal((await fixture.read()).kind, "projected");
    assert.equal(fixture.state.builds, builds + 1, "a changed current identity cannot reuse the previous core");
  }
  for (const variant of [
    { kind: "ordinary", schemaCapability: "protocol_aware", projectionSchemaVersion: "projection-v2", configVariant: "standard" },
    { kind: "ordinary", schemaCapability: "protocol_aware", projectionSchemaVersion: "projection-v2", configVariant: "other" },
  ]) {
    const builds = fixture.state.builds;
    assert.equal((await fixture.read({ variant })).kind, "projected");
    assert.equal(fixture.state.builds, builds + 1, "schema and configuration partition the core");
  }
  const gets = fixture.state.gets;
  const audit = { ...wp2aScope().variant, kind: "audit" };
  assert.equal((await fixture.read({ variant: audit })).kind, "projected");
  assert.equal(fixture.state.gets, gets, "nonordinary projections bypass the cache");
});

test("WP3-B B03 late publication cannot replace a newer accepted fence", async () => {
  const fixture = wp3bFixture();
  let release;
  let started;
  const entered = new Promise((resolve) => { started = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  fixture.state.beforeProject = async (_full, build) => {
    if (build === 1) { started(); await gate; }
  };
  const older = fixture.read();
  await entered;
  fixture.state.revision = 8;
  const newer = await fixture.read();
  assert.equal(newer.kind, "projected");
  release();
  assert.equal((await older).kind, "projected", "the older request may finish at its own read fence");
  const builds = fixture.state.builds;
  assert.equal((await fixture.read()).kind, "projected");
  assert.equal(fixture.state.builds, builds, "the late older ticket did not replace the newer core");
  assert.equal(fixture.cache.stats().reservations, 0);
});

test("WP3-B B03 invalid cached scope falls back and failed projection aborts its reservation", async () => {
  const fixture = wp3bFixture();
  let key;
  fixture.state.beforeProject = (full) => { key = viewerCoreKeyForRead(full); };
  assert.equal((await fixture.read()).kind, "projected");
  const invalid = wp3bFixture();
  const ticket = invalid.cache.reserve(key);
  assert.ok(ticket, "the controlled invalid entry can be reserved");
  assert.equal(invalid.cache.publish(ticket, { status: "playing", actionPlayerId: null, players: [] }), true);
  const result = await invalid.read();
  assert.equal(result.kind, "projected");
  assert.equal(result.dto.players.length, 3, "a mismatched cached roster is never returned");
  assert.deepEqual(invalid.batches.map((batch) => batch.length), [4, 5]);

  const failure = wp3bFixture({ beforeProject() { throw new Error("projection failed"); } });
  assert.deepEqual(await failure.read(), { kind: "unavailable", reason: "error" });
  assert.equal(failure.cache.stats().reservations, 0, "a failed build releases its exact reservation");
  assert.equal(failure.cache.stats().slots, 0);
});

test("WP3-B B04 proof candidates bypass admission at every time boundary", async () => {
  const fixture = wp3bFixture({ log: '@invalid' });
  for (const log of [
    JSON.stringify(['@card:{"privateStealResult":{"committedAt":100000}}']),
    JSON.stringify(['@card:{"privateStealParticipantResult":{"eligibleUntil":100000}}']),
    JSON.stringify(['@card:{malformed']),
    "{malformed",
  ]) {
    fixture.state.log = log;
    for (const now of [99_999, 100_000, 110_000]) {
      fixture.state.now = now;
      const builds = fixture.state.builds;
      assert.equal((await fixture.read()).kind, "projected");
      assert.equal(fixture.state.builds, builds + 1);
      assert.equal(fixture.cache.stats().slots, 0, "proof candidates are never retained");
    }
  }
});

test("WP3-B B05 concurrent calls do not share in-flight work", async () => {
  const fixture = wp3bFixture();
  let release;
  let started;
  const entered = new Promise((resolve) => { started = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  fixture.state.beforeProject = async (_full, build) => {
    if (build === 1) { started(); await gate; }
  };
  const first = fixture.read();
  await entered;
  const second = await fixture.read();
  assert.equal(second.kind, "projected", "the second request completes without waiting on the first");
  assert.equal(fixture.state.builds, 2);
  release();
  const completed = await first;
  assert.ok(JSON.stringify(completed.dto) === JSON.stringify(second.dto), "independent requests return the same wire projection");
  assert.equal((await fixture.read()).kind, "projected");
  assert.deepEqual(fixture.batches.map((batch) => batch.length), [4, 5, 4, 5, 4]);
});

test("WP3-B B06 bounded reader retry reuses the first metadata and publishes only the accepted fence", async () => {
  const fixture = wp3bFixture({
    revisionForBatch(metadata, state) {
      if (state.metadataReads === 1) return metadata ? 7 : 8;
      return 9;
    },
  });
  assert.equal((await fixture.read()).kind, "projected");
  assert.deepEqual(fixture.batches.map((batch) => batch.length), [4, 5, 4, 5]);
  assert.equal(fixture.state.builds, 1);
  fixture.state.revision = 9;
  assert.equal((await fixture.read()).kind, "projected");
  assert.deepEqual(fixture.batches.map((batch) => batch.length), [4, 5, 4, 5, 4]);
  assert.equal(fixture.state.builds, 1);
  assert.ok(fixture.cache.stats().bytes > 0, "the bounded U2 cache contains serialized derived bytes");
});

test("WP2-A protected metadata comparison matches exact fence, grant and projection scope", () => {
  const metadata = {
    kind: "protected",
    selection: "resolved",
    fence: { roomUuid: "room-1", protocol: 1, projectionRevision: 7 },
    currentGrant: {
      kind: "test_controller", hostId: "host-1", controlledSeatIds: ["seat-a", "seat-b"],
      viewerId: "seat-a", visibilityClass: "seated_private",
    },
    effectiveViewerId: "seat-a",
    projectionSchemaVersion: "projection-v1",
    projectionMode: "ordinary:test-controller",
    configVariant: "standard",
    eligible: false,
    overlay: {
      roster: [
        { playerId: "seat-a", seat: 0, connectedAt: 100 },
        { playerId: "seat-b", seat: 1, connectedAt: 200 },
      ],
      latestBotWorkStatus: new Map(),
    },
  };
  const fullSnapshot = { ...metadata, snapshot: { room: {}, players: [], activeWindowSubmissions: [] } };
  const scope = wp2aScope({
    credentialHash: "secret-scope-token-hash",
    requestedViewerId: "seat-a",
    variant: { kind: "ordinary", schemaCapability: "protocol_aware", projectionSchemaVersion: "projection-v1", configVariant: "standard" },
  });

  assert.equal(protectedReadContextMatches(metadata, fullSnapshot, scope, { ...scope }), true);
  for (const changed of [
    { ...metadata, fence: { ...metadata.fence, roomUuid: "room-2" } },
    { ...metadata, fence: { ...metadata.fence, protocol: 0 } },
    { ...metadata, fence: { ...metadata.fence, projectionRevision: 8 } },
    { ...metadata, currentGrant: { ...metadata.currentGrant, kind: "member" } },
    { ...metadata, currentGrant: { ...metadata.currentGrant, hostId: "host-2" } },
    { ...metadata, currentGrant: { ...metadata.currentGrant, controlledSeatIds: ["seat-a"] } },
    { ...metadata, currentGrant: { ...metadata.currentGrant, viewerId: "seat-b" } },
    { ...metadata, currentGrant: { ...metadata.currentGrant, controlledSeatIds: ["seat-b", "seat-a"] } },
    { ...metadata, currentGrant: { ...metadata.currentGrant, visibilityClass: "controller_public" } },
    { ...metadata, effectiveViewerId: "seat-b" },
    { ...metadata, projectionSchemaVersion: "projection-v2" },
    { ...metadata, projectionMode: "audit" },
    { ...metadata, configVariant: "alternate" },
    { ...metadata, eligible: true },
  ]) {
    assert.equal(protectedReadContextMatches(metadata, changed, scope, { ...scope }), false);
  }
  for (const scopeChange of [
    { ...scope, code: "FGHIJ" },
    { ...scope, expectedRoomId: "room-2" },
    { ...scope, credentialHash: "other-secret-scope-token-hash" },
    { ...scope, requestedViewerId: "seat-b" },
    { ...scope, variant: { ...scope.variant, kind: "audit" } },
    { ...scope, variant: { ...scope.variant, schemaCapability: "legacy_only" } },
    { ...scope, variant: { ...scope.variant, projectionSchemaVersion: "projection-v2" } },
    { ...scope, variant: { ...scope.variant, configVariant: "alternate" } },
  ]) {
    assert.equal(protectedReadContextMatches(metadata, fullSnapshot, scope, scopeChange), false);
  }
  const duplicateSeatIds = {
    ...metadata,
    currentGrant: { ...metadata.currentGrant, controlledSeatIds: ["seat-a", "seat-a"] },
  };
  assert.equal(protectedReadContextMatches(duplicateSeatIds, duplicateSeatIds, scope, { ...scope }), false);
  const changedRoster = {
    ...metadata,
    overlay: { ...metadata.overlay, roster: [...metadata.overlay.roster, { playerId: "seat-c", seat: 2, connectedAt: 300 }] },
  };
  assert.equal(protectedReadContextMatches(metadata, changedRoster, scope, { ...scope }), false,
    "ordered roster identity changes invalidate a metadata/full comparison");
  const changedPresence = {
    ...metadata,
    overlay: { ...metadata.overlay, roster: metadata.overlay.roster.map((row) => ({ ...row, connectedAt: row.connectedAt + 1000 })) },
  };
  assert.equal(protectedReadContextMatches(metadata, changedPresence, scope, { ...scope }), true,
    "dynamic presence does not invalidate an otherwise coherent comparison");

  const deferred = {
    kind: "protected",
    selection: "deferred_auto",
    fence: metadata.fence,
    grant: {
      kind: "test_controller", hostId: "host-1", controlledSeatIds: ["seat-a", "seat-b"],
      visibilityClass: "seated_private",
    },
    projectionSchemaVersion: "projection-v1",
    projectionMode: "ordinary:test-controller",
    configVariant: "standard",
    overlay: metadata.overlay,
  };
  const implicitScope = { ...scope, requestedViewerId: null };
  assert.equal(protectedReadContextMatches(deferred, deferred, implicitScope, { ...implicitScope }), true);
  assert.equal(protectedReadContextMatches(deferred,
    { ...deferred, grant: { ...deferred.grant, controlledSeatIds: ["seat-a"] } },
    implicitScope, { ...implicitScope }), false);
  assert.equal(protectedReadContextMatches(metadata, deferred, scope, implicitScope), false);

  const readVersion = read("../app/api/rooms/read-version.ts");
  assert.doesNotMatch(readVersion, /D1Database|\.prepare\(|\.batch\(|\bSELECT\b/);
  assert.match(readVersion, /reason:\s*"invalid_control"\s*\|\s*"unsupported"\s*\|\s*"error"\s*\|\s*"retry_exhausted"/,
    "the pure result contract includes bounded retry exhaustion");
  assert.doesNotMatch(readVersion, /\breadVersionedRoom\b/,
    "read-version owns types/comparison only; the snapshot module owns orchestration");
});

test("WP2-A metadata uses one four-statement batch and returns only a boolean current grant", async () => {
  const playerRows = [
    { id: "member-1", room_id: "room-1", seat: 0, connected_at: 100, controller_type: "human", is_test_player: 0, credential_match: 1 },
    { id: "bot-1", room_id: "room-1", seat: 1, connected_at: 120, controller_type: "bot", is_test_player: 0, credential_match: 0 },
  ];
  const { database, batches } = wp2aDatabase([
    wp2aResult([wp2aControl()]),
    wp2aResult([wp2aRoom()]),
    wp2aResult(playerRows),
    wp2aResult([{ bot_id: "bot-1", status: "pending" }]),
  ]);

  const result = await loadVersionedReadMetadata(database, wp2aScope());

  assert.equal(result.kind, "protected");
  assert.deepEqual(result.fence, { roomUuid: "room-1", protocol: 1, projectionRevision: 7 });
  assert.deepEqual(result.currentGrant, {
    kind: "member", hostId: "host-1", controlledSeatIds: ["member-1"],
    viewerId: "member-1", visibilityClass: "seated_private",
  }, "an ordinary valid member remains authorized when the host is not in this credential scope");
  assert.equal(result.effectiveViewerId, "member-1");
  assert.equal(result.eligible, true);
  assert.deepEqual(result.overlay.roster, [
    { playerId: "member-1", seat: 0, connectedAt: 100 },
    { playerId: "bot-1", seat: 1, connectedAt: 120 },
  ]);
  assert.deepEqual([...result.overlay.latestBotWorkStatus], [["bot-1", "pending"]]);
  assert.equal(JSON.stringify(result).includes("member-hash"), false);
  assert.equal(Object.hasOwn(result, "token_hash"), false);

  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 4);
  assert.deepEqual(batches[0][0].bindings, ["ABCDE", "room-1", "room-1"]);
  assert.match(batches[0][0].sql, /canonical_room_control/);
  assert.doesNotMatch(batches[0][1].sql, /pending_json|hand_json|hero_options_json|log_json/);
  assert.match(batches[0][2].sql, /token_hash <> '' AND token_hash = \? THEN 1 ELSE 0 END AS credential_match/);
  assert.doesNotMatch(batches[0][2].sql, /SELECT\s+token_hash/);
  assert.deepEqual(batches[0][2].bindings.slice(0, 1), ["member-hash"]);
  assert.match(batches[0][3].sql, /ORDER BY work\.updated_at DESC, work\.created_at DESC, work\.decision_id DESC/);
});

test("WP2-A full snapshot revalidates a Test grant and returns submissions for only the effective viewer", async () => {
  const room = wp2aRoom({
    host_player_id: "test-seat-host",
    test_room: 1,
  });
  const players = [
    { id: "test-seat-host", room_id: "room-1", seat: 0, connected_at: 10, controller_type: "test", is_test_player: 1, token_hash: "controller-hash" },
    { id: "test-seat-a", room_id: "room-1", seat: 1, connected_at: 11, controller_type: "test", is_test_player: 1, token_hash: "controller-hash" },
    { id: "test-seat-b", room_id: "room-1", seat: 2, connected_at: 12, controller_type: "test", is_test_player: 1, token_hash: "controller-hash" },
  ];
  const submissions = [
    { kind: "shared_response_window", player_id: "test-seat-host", submission_json: "{\"choice\":\"pass\"}" },
    { kind: "shared_response_window", player_id: "test-seat-a", submission_json: "{\"choice\":\"respond\"}" },
    { kind: "negation_window", player_id: "test-seat-b", submission_json: "{\"choice\":\"negate\"}" },
  ];
  const { database, batches } = wp2aDatabase([
    wp2aResult([room]),
    wp2aResult(players),
    wp2aResult(submissions),
    wp2aResult([wp2aControl()]),
    wp2aResult([]),
  ]);

  const result = await loadVersionedRoomSnapshot(database, wp2aScope({
    credentialHash: "controller-hash",
    requestedViewerId: "test-seat-a",
  }));

  assert.equal(result.kind, "protected");
  assert.equal(result.currentGrant.kind, "test_controller");
  assert.deepEqual(result.currentGrant.controlledSeatIds, ["test-seat-a", "test-seat-b", "test-seat-host"]);
  assert.equal(result.effectiveViewerId, "test-seat-a");
  assert.deepEqual(result.snapshot.activeWindowSubmissions, [submissions[1]],
    "same-token Test seats must not receive each other's private submissions");
  assert.equal(result.snapshot.room, room);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 5);
  assert.match(batches[0][2].sql, /json_valid\(rooms\.pending_json\)/);
  assert.match(batches[0][2].sql, /shared_response_window_submissions/);
  assert.match(batches[0][2].sql, /negation_window_submissions/);
  assert.match(batches[0][3].sql, /canonical_room_control/);
});

test("WP2-A preserves same-token Test-seat selection in an ordinary room", async () => {
  const playerRows = [
    { id: "host-seat", room_id: "room-1", seat: 0, connected_at: 100, controller_type: "human", is_test_player: 0, credential_match: 1 },
    { id: "test-seat", room_id: "room-1", seat: 1, connected_at: 101, controller_type: "test", is_test_player: 1, credential_match: 1 },
    { id: "foreign-seat", room_id: "room-1", seat: 2, connected_at: 102, controller_type: "human", is_test_player: 0, credential_match: 0 },
  ];
  const rows = [
    wp2aResult([wp2aControl()]),
    wp2aResult([wp2aRoom({ host_player_id: "host-seat", test_room: 0 })]),
    wp2aResult(playerRows),
    wp2aResult([]),
  ];
  const { database } = wp2aDatabase(rows);

  const selected = await loadVersionedReadMetadata(database, wp2aScope({ requestedViewerId: "test-seat" }));
  assert.equal(selected.kind, "protected");
  assert.deepEqual(selected.currentGrant, {
    kind: "test_controller", hostId: "host-seat", controlledSeatIds: ["host-seat", "test-seat"],
    viewerId: "test-seat", visibilityClass: "seated_private",
  });
  assert.equal(selected.effectiveViewerId, "test-seat");

  const { database: foreignDatabase } = wp2aDatabase(rows);
  assert.deepEqual(
    await loadVersionedReadMetadata(foreignDatabase, wp2aScope({ requestedViewerId: "foreign-seat" })),
    { kind: "denied" },
  );
});

test("WP2-B implicit multi-seat metadata defers auto selection without viewer fields", async () => {
  const playerRows = [
    { id: "test-seat-host", room_id: "room-1", seat: 0, connected_at: 10, controller_type: "test", is_test_player: 1, credential_match: 1 },
    { id: "test-seat-a", room_id: "room-1", seat: 1, connected_at: 11, controller_type: "test", is_test_player: 1, credential_match: 1 },
    { id: "test-seat-b", room_id: "room-1", seat: 2, connected_at: 12, controller_type: "test", is_test_player: 1, credential_match: 1 },
  ];
  const { database } = wp2aDatabase([
    wp2aResult([wp2aControl()]),
    wp2aResult([wp2aRoom({ host_player_id: "test-seat-host", test_room: 1 })]),
    wp2aResult(playerRows),
    wp2aResult([]),
  ]);

  const result = await loadVersionedReadMetadata(database, wp2aScope({
    credentialHash: "controller-hash",
    requestedViewerId: null,
  }));

  assert.equal(result.kind, "protected");
  assert.equal(result.selection, "deferred_auto");
  assert.deepEqual(result.grant, {
    kind: "test_controller",
    hostId: "test-seat-host",
    controlledSeatIds: ["test-seat-a", "test-seat-b", "test-seat-host"],
    visibilityClass: "seated_private",
  });
  assert.equal(Object.hasOwn(result, "currentGrant"), false);
  assert.equal(Object.hasOwn(result, "effectiveViewerId"), false);
  assert.equal(Object.hasOwn(result, "eligible"), false);
  assert.equal(Object.hasOwn(result, "snapshot"), false);
});

test("WP2-B deferred full snapshot retains only controlled-seat H/N submissions", async () => {
  const room = wp2aRoom({ host_player_id: "test-seat-host", test_room: 1 });
  const players = [
    { id: "test-seat-host", room_id: "room-1", seat: 0, connected_at: 10, controller_type: "test", is_test_player: 1, token_hash: "controller-hash" },
    { id: "test-seat-a", room_id: "room-1", seat: 1, connected_at: 11, controller_type: "test", is_test_player: 1, token_hash: "controller-hash" },
    { id: "test-seat-b", room_id: "room-1", seat: 2, connected_at: 12, controller_type: "test", is_test_player: 1, token_hash: "controller-hash" },
    { id: "bot-1", room_id: "room-1", seat: 3, connected_at: 13, controller_type: "bot", is_test_player: 0, token_hash: "other-hash" },
  ];
  const submissions = [
    { kind: "shared_response_window", player_id: "test-seat-a", submission_json: "{\"choice\":\"pass\"}" },
    { kind: "negation_window", player_id: "test-seat-b", submission_json: "{\"choice\":\"negate\"}" },
    { kind: "shared_response_window", player_id: "test-seat-host", submission_json: "{\"choice\":\"respond\"}" },
  ];
  const { database } = wp2aDatabase([
    wp2aResult([room]),
    wp2aResult(players),
    wp2aResult(submissions),
    wp2aResult([wp2aControl()]),
    wp2aResult([]),
  ]);

  const result = await loadVersionedRoomSnapshot(database, wp2aScope({
    credentialHash: "controller-hash",
    requestedViewerId: null,
  }));

  assert.equal(result.kind, "protected");
  assert.equal(result.selection, "deferred_auto");
  assert.deepEqual(result.grant.controlledSeatIds, ["test-seat-a", "test-seat-b", "test-seat-host"]);
  assert.deepEqual(result.snapshot.activeWindowSubmissions, submissions);
  assert.equal(Object.hasOwn(result, "effectiveViewerId"), false);
});

test("WP2-B pure selector preserves action-owner ordering and hero selection", () => {
  const createSelector = readSnapshotModule.createProjectionActionSelector;
  assert.equal(typeof createSelector, "function");

  const calls = [];
  const room = { status: "heroes", phase: "heroes", pending_json: null };
  const projectionPlayers = [{ id: "seat-a" }, { id: "seat-b" }];
  const selector = createSelector({
    parseDiscardTurnHandoff(value) { calls.push(["discard", value]); return null; },
    parseTurnEndCheckpoint() { calls.push(["turn-end"]); return null; },
    parseRecoveryCheckpoint() { calls.push(["recovery"]); return null; },
    parseDefeatHandoffCheckpoint() { calls.push(["defeat"]); return null; },
    parseJudgementEffectiveCheckpoint() { calls.push(["judgement"]); return null; },
    parseBotActionCheckpoint() { calls.push(["bot-action"]); return null; },
    parsePersistedPending(value) { calls.push(["pending", value]); return null; },
    actionPlayerIdForPending(actualRoom, pending, players) {
      calls.push(["action", actualRoom, pending, players]);
      return null;
    },
    nextGeneralSelector(players) {
      calls.push(["hero", players]);
      return players.find((player) => player.id === "seat-b");
    },
  });

  const result = selector({ room, projectionPlayers, mode: "protected" });

  assert.deepEqual(result, {
    kind: "selected",
    facts: { actualActionPlayerId: null, heroSelectionPlayerId: "seat-b", projectedActionPlayerId: "seat-b" },
  });
  assert.deepEqual(calls.map(([name]) => name), ["discard", "pending", "action", "hero"]);
  assert.notEqual(calls[2][3], projectionPlayers, "route helpers receive a copy of the projection roster");
  assert.notEqual(calls[3][1], projectionPlayers, "hero selection receives a copy of the projection roster");
  assert.deepEqual(projectionPlayers.map((player) => player.id), ["seat-a", "seat-b"]);
});

test("WP2-B protected selector rejects unknown pending and foreign owners but legacy stays permissive", () => {
  const parseKind = (json, kind) => {
    try {
      const value = json ? JSON.parse(json) : null;
      return value && value.kind === kind ? value : null;
    } catch {
      return null;
    }
  };
  const selector = readSnapshotModule.createProjectionActionSelector({
    parseDiscardTurnHandoff(json) { return parseKind(json, "discard_turn_handoff"); },
    parseTurnEndCheckpoint(json) { return parseKind(json, "turn_end_checkpoint"); },
    parseRecoveryCheckpoint(json) { return parseKind(json, "recovery_checkpoint"); },
    parseDefeatHandoffCheckpoint(json) { return parseKind(json, "defeat_handoff"); },
    parseJudgementEffectiveCheckpoint(json) { return parseKind(json, "judgement_effective_checkpoint"); },
    parseBotActionCheckpoint(json) { return parseKind(json, "bot_action_checkpoint"); },
    parsePersistedPending(json) {
      try {
        const value = json ? JSON.parse(json) : null;
        return value && ["turn_end_checkpoint", "recovery_checkpoint", "defeat_handoff",
          "judgement_effective_checkpoint", "bot_action_checkpoint", "discard_turn_handoff"].includes(value.kind)
          ? null : value;
      } catch {
        return null;
      }
    },
    actionPlayerIdForPending(_room, pending) { return pending?.actorId ?? "seat-a"; },
    nextGeneralSelector() { return null; },
  });
  const projectionPlayers = [{ id: "seat-a" }, { id: "seat-b" }];
  const baseRoom = { status: "playing", phase: "response", pending_json: "{\"kind\":\"response\",\"actorId\":\"seat-a\"}" };

  const unknownProtected = selector({ room: { ...baseRoom, pending_json: "{\"kind\":\"future_kind\"}" }, projectionPlayers, mode: "protected" });
  assert.deepEqual(unknownProtected, { kind: "invalid" });
  const foreignOwner = selector({ room: { ...baseRoom, pending_json: "{\"kind\":\"response\",\"actorId\":\"outside\"}" }, projectionPlayers, mode: "protected" });
  assert.deepEqual(foreignOwner, { kind: "invalid" });
  const legacyUnknown = selector({ room: { ...baseRoom, pending_json: "{\"kind\":\"future_kind\"}" }, projectionPlayers, mode: "legacy" });
  assert.deepEqual(legacyUnknown, {
    kind: "selected",
    facts: { actualActionPlayerId: "seat-a", heroSelectionPlayerId: null, projectedActionPlayerId: "seat-a" },
  });
});

test("WP2-B explicit read returns the coherent full snapshot from one metadata/full pair", async () => {
  const room = wp2aRoom();
  const metadataPlayers = [
    { id: "member-1", room_id: "room-1", seat: 0, connected_at: 100, controller_type: "human", is_test_player: 0, credential_match: 1 },
    { id: "bot-1", room_id: "room-1", seat: 1, connected_at: 120, controller_type: "bot", is_test_player: 0, credential_match: 0 },
  ];
  const players = [
    { ...metadataPlayers[0], token_hash: "member-hash" },
    { ...metadataPlayers[1], token_hash: "other-hash" },
  ];
  const { database, batches } = wp2aDatabase(async (statements) => statements.length === 4 ? [
    wp2aResult([wp2aControl()]), wp2aResult([room]), wp2aResult(metadataPlayers), wp2aResult([]),
  ] : [
    wp2aResult([room]), wp2aResult(players), wp2aResult([]), wp2aResult([wp2aControl()]), wp2aResult([]),
  ]);
  const readVersionedRoom = readSnapshotModule.readVersionedRoom;
  assert.equal(typeof readVersionedRoom, "function");

  const result = await readVersionedRoom(database, {
    ...wp2aScope(),
    requestedViewerId: "member-1",
    selection: "explicit",
  });

  assert.equal(result.kind, "protected");
  assert.equal(result.selection, "resolved");
  assert.equal(result.currentGrant.viewerId, "member-1");
  assert.equal(result.effectiveViewerId, "member-1");
  assert.equal(result.snapshot.room, room);
  assert.equal(batches.length, 2);
  assert.deepEqual(batches.map((batch) => batch.length), [4, 5]);
});

test("WP2-B selects deferred viewer once after coherence and filters private submissions", async () => {
  const room = wp2aRoom({ host_player_id: "test-seat-host", test_room: 1, phase: "play", pending_json: null });
  const metadataPlayers = [
    { id: "test-seat-host", room_id: "room-1", seat: 0, connected_at: 10, controller_type: "test", is_test_player: 1, credential_match: 1 },
    { id: "test-seat-a", room_id: "room-1", seat: 1, connected_at: 11, controller_type: "test", is_test_player: 1, credential_match: 1 },
    { id: "test-seat-b", room_id: "room-1", seat: 2, connected_at: 12, controller_type: "test", is_test_player: 1, credential_match: 1 },
    { id: "bot-1", room_id: "room-1", seat: 3, connected_at: 13, controller_type: "bot", is_test_player: 0, credential_match: 0 },
  ];
  const players = metadataPlayers.map((player) => ({ ...player, connected_at: player.connected_at + 100,
    token_hash: player.id === "bot-1" ? "other-hash" : "controller-hash" }));
  const submissions = [
    { kind: "shared_response_window", player_id: "test-seat-a", submission_json: "{\"choice\":\"pass\"}" },
    { kind: "negation_window", player_id: "test-seat-b", submission_json: "{\"choice\":\"negate\"}" },
    { kind: "shared_response_window", player_id: "test-seat-host", submission_json: "{\"choice\":\"respond\"}" },
  ];
  const { database, batches } = wp2aDatabase(async (statements) => statements.length === 4 ? [
    wp2aResult([wp2aControl()]), wp2aResult([room]), wp2aResult(metadataPlayers),
    wp2aResult([{ bot_id: "bot-1", status: "pending" }]),
  ] : [
    wp2aResult([room]), wp2aResult(players), wp2aResult(submissions), wp2aResult([wp2aControl()]),
    wp2aResult([{ bot_id: "bot-1", status: "consumed" }]),
  ]);
  let selectorCalls = 0;
  const input = {
    ...wp2aScope({ credentialHash: "controller-hash", requestedViewerId: null }),
    selection: "implicit",
    selectActionOwner({ room: selectedRoom, projectionPlayers, mode }) {
      selectorCalls += 1;
      assert.equal(batches.length, 2, "selection follows both coherent reads");
      assert.equal(selectedRoom, room);
      assert.equal(mode, "protected");
      assert.deepEqual(projectionPlayers.map((player) => player.id), ["test-seat-host", "test-seat-a", "test-seat-b", "bot-1"]);
      return { kind: "selected", facts: {
        actualActionPlayerId: "test-seat-a", heroSelectionPlayerId: null, projectedActionPlayerId: "test-seat-a",
      } };
    },
  };

  const result = await readSnapshotModule.readVersionedRoom(database, input);

  assert.equal(result.kind, "protected");
  assert.equal(selectorCalls, 1);
  assert.equal(result.selection, "deferred_auto");
  assert.equal(result.effectiveViewerId, "test-seat-a");
  assert.deepEqual(result.currentGrant, {
    kind: "test_controller", hostId: "test-seat-host",
    controlledSeatIds: ["test-seat-a", "test-seat-b", "test-seat-host"],
    visibilityClass: "seated_private", viewerId: "test-seat-a",
  });
  assert.equal(result.eligible, false);
  assert.deepEqual(result.actionOwner, {
    actualActionPlayerId: "test-seat-a", heroSelectionPlayerId: null, projectedActionPlayerId: "test-seat-a",
  });
  assert.deepEqual(result.snapshot.activeWindowSubmissions, [submissions[0]]);
  assert.deepEqual(result.overlay.roster.map((row) => row.connectedAt), [110, 111, 112, 113],
    "the accepted full batch supplies current presence rather than metadata overlay");
  assert.deepEqual([...result.overlay.latestBotWorkStatus], [["bot-1", "consumed"]],
    "the accepted full batch supplies current Work status rather than metadata overlay");
  assert.equal(Object.hasOwn(result, "grant"), false);
  assert.deepEqual(batches.map((batch) => batch.length), [4, 5]);
});

test("WP2-B deferred selection falls back only to an authorized seated Host", async () => {
  async function readWithHostSeat(hostSeat) {
    const room = wp2aRoom({ host_player_id: "test-seat-host", test_room: 1, phase: "play", pending_json: null });
    const metadataPlayers = [
      { id: "test-seat-host", room_id: "room-1", seat: hostSeat, connected_at: 10, controller_type: "test", is_test_player: 1, credential_match: 1 },
      { id: "test-seat-a", room_id: "room-1", seat: Math.max(1, hostSeat + 1), connected_at: 11, controller_type: "test", is_test_player: 1, credential_match: 1 },
      { id: "test-seat-b", room_id: "room-1", seat: Math.max(2, hostSeat + 2), connected_at: 12, controller_type: "test", is_test_player: 1, credential_match: 1 },
      { id: "bot-1", room_id: "room-1", seat: 3, connected_at: 13, controller_type: "bot", is_test_player: 0, credential_match: 0 },
    ];
    const players = metadataPlayers.map((player) => ({ ...player,
      token_hash: player.id === "bot-1" ? "other-hash" : "controller-hash" }));
    const submissions = [
      { kind: "shared_response_window", player_id: "test-seat-host", submission_json: "{\"choice\":\"host\"}" },
      { kind: "shared_response_window", player_id: "test-seat-a", submission_json: "{\"choice\":\"seat-a\"}" },
      { kind: "negation_window", player_id: "test-seat-b", submission_json: "{\"choice\":\"seat-b\"}" },
    ];
    const { database, batches } = wp2aDatabase(async (statements) => statements.length === 4 ? [
      wp2aResult([wp2aControl()]), wp2aResult([room]), wp2aResult(metadataPlayers), wp2aResult([]),
    ] : [
      wp2aResult([room]), wp2aResult(players), wp2aResult(submissions), wp2aResult([wp2aControl()]), wp2aResult([]),
    ]);
    let selectorCalls = 0;
    const result = await readSnapshotModule.readVersionedRoom(database, {
      ...wp2aScope({ credentialHash: "controller-hash", requestedViewerId: null }),
      selection: "implicit",
      selectActionOwner({ projectionPlayers, mode }) {
        selectorCalls += 1;
        assert.equal(mode, "protected");
        assert.ok(projectionPlayers.some((player) => player.id === "bot-1"),
          "the action owner is a current roster player even though this credential does not control it");
        return { kind: "selected", facts: {
          actualActionPlayerId: "bot-1", heroSelectionPlayerId: null, projectedActionPlayerId: "bot-1",
        } };
      },
    });
    return { result, batches, selectorCalls };
  }

  const seatedHost = await readWithHostSeat(0);
  assert.equal(seatedHost.result.kind, "protected");
  assert.equal(seatedHost.result.effectiveViewerId, "test-seat-host",
    "an uncontrolled legal action owner uses the original resolver's authorized Host fallback");
  assert.ok(seatedHost.result.currentGrant.controlledSeatIds.includes("test-seat-host"));
  assert.deepEqual(seatedHost.result.snapshot.activeWindowSubmissions,
    [{ kind: "shared_response_window", player_id: "test-seat-host", submission_json: "{\"choice\":\"host\"}" }],
    "private H/N submissions are filtered to the fallback viewer");
  assert.equal(seatedHost.selectorCalls, 1);
  assert.deepEqual(seatedHost.batches.map((batch) => batch.length), [4, 5]);

  const unseatedHost = await readWithHostSeat(-1);
  assert.deepEqual(unseatedHost.result, { kind: "unavailable", reason: "invalid_control" },
    "the Host cannot be returned when its identity is not a controlled seated grant");
  assert.equal(Object.hasOwn(unseatedHost.result, "snapshot"), false);
  assert.equal(unseatedHost.selectorCalls, 1);
  assert.deepEqual(unseatedHost.batches.map((batch) => batch.length), [4, 5]);
});

test("WP2-B retries the entire 4/5 sequence once while pinning the first room UUID", async () => {
  const room = wp2aRoom();
  const metadataPlayers = [
    { id: "member-1", room_id: "room-1", seat: 0, connected_at: 100, controller_type: "human", is_test_player: 0, credential_match: 1 },
  ];
  const players = [{ ...metadataPlayers[0], token_hash: "member-hash" }];
  let metadataReads = 0;
  let snapshotReads = 0;
  const { database, batches } = wp2aDatabase(async (statements) => {
    if (statements.length === 4) {
      metadataReads += 1;
      const revision = metadataReads === 1 ? 7 : 9;
      return [wp2aResult([wp2aControl({ projection_revision: revision })]), wp2aResult([room]),
        wp2aResult(metadataPlayers), wp2aResult([])];
    }
    snapshotReads += 1;
    const revision = snapshotReads === 1 ? 8 : 9;
    return [wp2aResult([room]), wp2aResult(players), wp2aResult([]),
      wp2aResult([wp2aControl({ projection_revision: revision })]), wp2aResult([])];
  });

  const result = await readSnapshotModule.readVersionedRoom(database, {
    ...wp2aScope({ expectedRoomId: null }),
    selection: "explicit",
  });

  assert.equal(result.kind, "protected");
  assert.equal(result.effectiveViewerId, "member-1");
  assert.equal(metadataReads, 2);
  assert.equal(snapshotReads, 2);
  assert.deepEqual(batches.map((batch) => batch.length), [4, 5, 4, 5]);
  assert.ok(batches.slice(1).flat().every((statement) => statement.bindings.includes("room-1")),
    "every statement after the initial positive fence remains bound to the original UUID");
});

test("WP2-B stops after two incoherent sequences without selecting or returning a snapshot", async () => {
  const room = wp2aRoom({ host_player_id: "test-seat-host", test_room: 1, phase: "play", pending_json: null });
  const metadataPlayers = [
    { id: "test-seat-host", room_id: "room-1", seat: 0, connected_at: 10, controller_type: "test", is_test_player: 1, credential_match: 1 },
    { id: "test-seat-a", room_id: "room-1", seat: 1, connected_at: 11, controller_type: "test", is_test_player: 1, credential_match: 1 },
    { id: "test-seat-b", room_id: "room-1", seat: 2, connected_at: 12, controller_type: "test", is_test_player: 1, credential_match: 1 },
  ];
  const players = metadataPlayers.map((player) => ({ ...player, token_hash: "controller-hash" }));
  let metadataReads = 0;
  let snapshotReads = 0;
  let selectorCalls = 0;
  const { database, batches } = wp2aDatabase(async (statements) => {
    if (statements.length === 4) {
      metadataReads += 1;
      return [wp2aResult([wp2aControl({ projection_revision: metadataReads === 1 ? 7 : 9 })]),
        wp2aResult([room]), wp2aResult(metadataPlayers), wp2aResult([])];
    }
    snapshotReads += 1;
    return [wp2aResult([room]), wp2aResult(players), wp2aResult([]),
      wp2aResult([wp2aControl({ projection_revision: snapshotReads === 1 ? 8 : 10 })]), wp2aResult([])];
  });

  const result = await readSnapshotModule.readVersionedRoom(database, {
    ...wp2aScope({ credentialHash: "controller-hash", requestedViewerId: null }),
    selection: "implicit",
    selectActionOwner() {
      selectorCalls += 1;
      return { kind: "selected", facts: {
        actualActionPlayerId: "test-seat-a", heroSelectionPlayerId: null, projectedActionPlayerId: "test-seat-a",
      } };
    },
  });

  assert.deepEqual(result, { kind: "unavailable", reason: "retry_exhausted" });
  assert.equal(selectorCalls, 0);
  assert.deepEqual(batches.map((batch) => batch.length), [4, 5, 4, 5]);
  assert.equal(metadataReads, 2);
  assert.equal(snapshotReads, 2);
  assert.equal(Object.hasOwn(result, "snapshot"), false);
});

test("WP2-B current full-read grant revocation denies immediately without retry", async () => {
  const metadataPlayers = [
    { id: "member-1", room_id: "room-1", seat: 0, connected_at: 100, controller_type: "human", is_test_player: 0, credential_match: 1 },
  ];
  const revokedPlayers = [{ ...metadataPlayers[0], token_hash: "revoked-hash" }];
  const { database, batches } = wp2aDatabase(async (statements) => statements.length === 4 ? [
    wp2aResult([wp2aControl()]), wp2aResult([wp2aRoom()]), wp2aResult(metadataPlayers), wp2aResult([]),
  ] : [
    wp2aResult([wp2aRoom()]), wp2aResult(revokedPlayers), wp2aResult([]), wp2aResult([wp2aControl()]), wp2aResult([]),
  ]);

  const result = await readSnapshotModule.readVersionedRoom(database, {
    ...wp2aScope(),
    selection: "explicit",
  });

  assert.deepEqual(result, { kind: "denied" });
  assert.deepEqual(batches.map((batch) => batch.length), [4, 5]);
  assert.equal(Object.hasOwn(result, "snapshot"), false);
});

test("WP2-B protected-to-legacy transition is unavailable without a legacy fallback read", async () => {
  const metadataPlayers = [
    { id: "member-1", room_id: "room-1", seat: 0, connected_at: 100, controller_type: "human", is_test_player: 0, credential_match: 1 },
  ];
  const legacyControl = wp2aControl({ room_protocol: 0, control_protocol: null, lifecycle: null, projection_revision: null });
  const { database, batches } = wp2aDatabase(async (statements) => statements.length === 4 ? [
    wp2aResult([wp2aControl()]), wp2aResult([wp2aRoom()]), wp2aResult(metadataPlayers), wp2aResult([]),
  ] : [
    wp2aResult([wp2aRoom()]), wp2aResult([{ ...metadataPlayers[0], token_hash: "member-hash" }]),
    wp2aResult([]), wp2aResult([legacyControl]), wp2aResult([]),
  ]);

  const result = await readSnapshotModule.readVersionedRoom(database, {
    ...wp2aScope(),
    selection: "explicit",
  });

  assert.deepEqual(result, { kind: "unavailable", reason: "invalid_control" });
  assert.deepEqual(batches.map((batch) => batch.length), [4, 5]);
  assert.equal(Object.hasOwn(result, "snapshot"), false);
});

test("WP2-B returns an initially validated legacy UUID without a full snapshot read", async () => {
  const legacyControl = wp2aControl({ room_protocol: 0, control_protocol: null, lifecycle: null, projection_revision: null });
  const { database, batches } = wp2aDatabase([
    wp2aResult([legacyControl]), wp2aResult([wp2aRoom()]), wp2aResult([]), wp2aResult([]),
  ]);

  const result = await readSnapshotModule.readVersionedRoom(database, {
    ...wp2aScope(),
    selection: "explicit",
  });

  assert.deepEqual(result, { kind: "legacy", roomUuid: "room-1", protocol: 0 });
  assert.deepEqual(batches.map((batch) => batch.length), [4]);
});

test("WP2-B rejects code reuse when the pinned full batch returns a replacement UUID", async () => {
  const metadataPlayers = [
    { id: "member-1", room_id: "room-1", seat: 0, connected_at: 100, controller_type: "human", is_test_player: 0, credential_match: 1 },
  ];
  const replacementRoom = wp2aRoom({ id: "room-2", host_player_id: "replacement-host" });
  const { database, batches } = wp2aDatabase(async (statements) => statements.length === 4 ? [
    wp2aResult([wp2aControl()]), wp2aResult([wp2aRoom()]), wp2aResult(metadataPlayers), wp2aResult([]),
  ] : [
    wp2aResult([replacementRoom]),
    wp2aResult([{ ...metadataPlayers[0], id: "replacement-seat", room_id: "room-2", token_hash: "member-hash" }]),
    wp2aResult([]), wp2aResult([wp2aControl({ room_uuid: "room-2" })]), wp2aResult([]),
  ]);

  const result = await readSnapshotModule.readVersionedRoom(database, {
    ...wp2aScope({ expectedRoomId: null }),
    selection: "explicit",
  });

  assert.deepEqual(result, { kind: "unavailable", reason: "invalid_control" });
  assert.deepEqual(batches.map((batch) => batch.length), [4, 5]);
  assert.equal(Object.hasOwn(result, "snapshot"), false);
});

test("WP2-B D1 errors map to unavailable without retry", async () => {
  const failure = new Error("protected D1 detail must stay internal");
  const { database, batches } = wp2aDatabase(() => { throw failure; });

  const result = await readSnapshotModule.readVersionedRoom(database, {
    ...wp2aScope(),
    selection: "explicit",
  });

  assert.deepEqual(result, { kind: "unavailable", reason: "error" });
  assert.equal(batches.length, 1);
  assert.equal(JSON.stringify(result).includes(failure.message), false);
});

test("WP2-A controller-public reads expose no private submissions or controller roster entry", async () => {
  const room = wp2aRoom({ host_player_id: "controller", test_room: 1 });
  const players = [
    { id: "controller", room_id: "room-1", seat: -1, connected_at: 10, controller_type: "test", is_test_player: 1, token_hash: "controller-hash" },
    { id: "bot-1", room_id: "room-1", seat: 0, connected_at: 11, controller_type: "bot", is_test_player: 0, token_hash: "other-hash" },
  ];
  const { database } = wp2aDatabase([
    wp2aResult([room]),
    wp2aResult(players),
    wp2aResult([{ kind: "shared_response_window", player_id: "controller", submission_json: "{\"private\":true}" }]),
    wp2aResult([wp2aControl()]),
    wp2aResult([]),
  ]);

  const result = await loadVersionedRoomSnapshot(database, wp2aScope({
    credentialHash: "controller-hash",
    requestedViewerId: null,
    variant: { ...wp2aScope().variant, kind: "observer" },
  }));

  assert.equal(result.kind, "protected");
  assert.deepEqual(result.currentGrant, {
    kind: "test_controller", hostId: "controller", controlledSeatIds: [],
    viewerId: "controller", visibilityClass: "controller_public",
  });
  assert.equal(result.effectiveViewerId, "controller");
  assert.deepEqual(result.snapshot.activeWindowSubmissions, []);
  assert.deepEqual(result.overlay.roster, [{ playerId: "bot-1", seat: 0, connectedAt: 11 }]);
  assert.equal(result.eligible, false);
});

test("WP2-A classifies legacy, missing, unsupported, malformed and mismatched control without fallback", async () => {
  const cases = [
    { name: "missing room and control", control: [], rooms: [], expected: "missing" },
    { name: "positive protocol-zero legacy", control: [wp2aControl({ room_protocol: 0, control_protocol: null, lifecycle: null, projection_revision: null })], rooms: [wp2aRoom()], expected: "legacy" },
    { name: "unsupported protocol", control: [wp2aControl({ room_protocol: 2 })], rooms: [wp2aRoom()], expected: "unsupported" },
    { name: "unsupported control for another room", control: [wp2aControl({ room_uuid: "other-room", room_protocol: 2 })], rooms: [wp2aRoom()], expected: "invalid_control" },
    { name: "invalid scratch scope", control: [wp2aControl({ invalid_scope: 1 })], rooms: [wp2aRoom()], expected: "invalid_control" },
    { name: "control missing while room exists", control: [], rooms: [wp2aRoom()], expected: "invalid_control" },
    { name: "active control UUID mismatch", control: [wp2aControl({ room_uuid: "other-room" })], rooms: [wp2aRoom()], expected: "invalid_control" },
  ];

  for (const item of cases) {
    const { database } = wp2aDatabase([
      wp2aResult(item.control),
      wp2aResult(item.rooms),
      wp2aResult([]),
      wp2aResult([]),
    ]);
    const result = await loadVersionedReadMetadata(database, wp2aScope());
    assert.equal(result.kind, item.expected, item.name);
    if (result.kind !== "protected") {
      assert.equal(Object.hasOwn(result, "overlay"), false, `${item.name} has no protected overlay`);
      assert.equal(Object.hasOwn(result, "snapshot"), false, `${item.name} has no snapshot`);
    }
  }
});

test("WP2-A legacy-only capability performs one schema-compatible UUID lookup", async () => {
  const { database, batches } = wp2aDatabase([wp2aResult([{ id: "room-1" }])]);
  const result = await loadVersionedReadMetadata(database, wp2aScope({
    variant: { ...wp2aScope().variant, schemaCapability: "legacy_only" },
  }));

  assert.deepEqual(result, { kind: "legacy", roomUuid: "room-1", protocol: 0 });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 1);
  assert.match(batches[0][0].sql, /SELECT id FROM rooms/);
  assert.doesNotMatch(batches[0][0].sql, /write_protocol|canonical_room_control|bot_work/);
});

test("WP2-A denies empty credentials and invalid viewers while preserving single-seat membership", async () => {
  const playerRows = [{ id: "member-1", room_id: "room-1", seat: 0, connected_at: 100, controller_type: "human", is_test_player: 0, credential_match: 1 }];
  const rows = [
    wp2aResult([wp2aControl()]), wp2aResult([wp2aRoom()]), wp2aResult(playerRows), wp2aResult([]),
  ];
  for (const [name, scope] of [
    ["empty credential", wp2aScope({ credentialHash: "" })],
    ["unknown explicit viewer", wp2aScope({ requestedViewerId: "foreign-seat" })],
    ["empty explicit viewer", wp2aScope({ requestedViewerId: "" })],
  ]) {
    const { database } = wp2aDatabase(rows);
    const result = await loadVersionedReadMetadata(database, scope);
    assert.deepEqual(result, { kind: "denied" }, name);
  }

  const { database: invalidScopeDb, batches } = wp2aDatabase(rows);
  assert.deepEqual(await loadVersionedReadMetadata(invalidScopeDb, wp2aScope({ code: "" })), { kind: "invalid_control" });
  assert.equal(batches.length, 0, "invalid internal scope is rejected before D1 access");
});

test("WP2-A propagates D1 errors and leaves the versioned adapter disconnected from live routes", async () => {
  const failure = new Error("D1 read failed");
  const { database } = wp2aDatabase(() => { throw failure; });
  await assert.rejects(loadVersionedReadMetadata(database, wp2aScope()), failure);

  const route = read("../app/api/rooms/route.ts");
  assert.doesNotMatch(route, /loadVersionedReadMetadata|loadVersionedRoomSnapshot|readVersionedRoom/);
  assert.match(route, /loadRoomReadSnapshot/);
});

test("WP2-A empty credential cannot match an empty stored token hash for active submissions", async () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE rooms (id TEXT, code TEXT, pending_json TEXT);
    CREATE TABLE players (id TEXT, room_id TEXT, seat INTEGER, token_hash TEXT);
    CREATE TABLE shared_response_window_submissions (room_id TEXT, window_id TEXT, player_id TEXT, submission_json TEXT);
    CREATE TABLE negation_window_submissions (room_id TEXT, window_id TEXT, player_id TEXT, submission_json TEXT);
    INSERT INTO rooms VALUES ('room-1', 'ABCDE', '{"kind":"shared_response_window","windowId":"window-1"}');
    INSERT INTO players VALUES ('empty-token-player', 'room-1', 0, '');
    INSERT INTO shared_response_window_submissions VALUES ('room-1', 'window-1', 'empty-token-player', '{"choice":"pass"}');
  `);
  const database = {
    prepare(sql) {
      let bindings = [];
      return {
        bind(...nextBindings) { bindings = nextBindings; return this; },
        all() { return { results: sqlite.prepare(sql).all(...bindings) }; },
      };
    },
    async batch(statements) { return statements.map((statement) => statement.all()); },
  };

  try {
    const snapshot = await loadRoomReadSnapshot(database, { code: "ABCDE", credentialHash: "" });
    assert.deepEqual(snapshot.activeWindowSubmissions, []);
  } finally {
    sqlite.close();
  }
});

test("FE-18A GameRoom imports the extracted contracts and event helpers", () => {
  const gameRoom = read("../app/components/game/game-room.tsx");
  const contracts = read("../app/room-session/room-contracts.ts");
  const helpers = read("../app/presentation/projection/event-helpers.ts");

  for (const name of [
    "PresentationImportance",
    "PresentationEventMeta",
    "PrivateHandTransfer",
    "CardEvent",
    "CardGroupEvent",
    "GameEvent",
    "PrivateStealParticipantResult",
    "PrivateStealResult",
    "Room",
  ]) assert.match(contracts, new RegExp(`export type ${name}\\b`));
  assert.match(gameRoom, /import type \{[^}]*\bGameEvent\b[^}]*\bRoom\b[^}]*\} from "\.\.\/\.\.\/room-session\/room-contracts"/);
  assert.match(read("../app/room-session/public-game-history.ts"), /import \{ describeEvent \} from "\.\.\/presentation\/projection\/event-helpers";[\s\S]*describeEvent\(safeEvent\)/);
  for (const name of [
    "publicSequenceForEvent", "eventCards", "movesDirectlyToDiscard", "settlesInJudgement",
    "retainsAtPlayer", "isJudgementReveal", "appendUniqueEvents", "eventImportance", "describeEvent",
  ]) assert.match(helpers, new RegExp(`export function ${name}\\b`));
});

test("FE-18A retires page-owned definitions without creating a page dependency", () => {
  const page = read("../app/page.tsx");
  const contracts = read("../app/room-session/room-contracts.ts");
  const helpers = read("../app/presentation/projection/event-helpers.ts");

  for (const name of [
    "PresentationImportance", "PresentationEventMeta", "PrivateHandTransfer", "CardEvent",
    "CardGroupEvent", "GameEvent", "PrivateStealParticipantResult", "PrivateStealResult", "Room",
  ]) assert.doesNotMatch(page, new RegExp(`^type ${name}\\b`, "m"));
  for (const name of [
    "publicSequenceForEvent", "eventCards", "movesDirectlyToDiscard", "settlesInJudgement",
    "retainsAtPlayer", "isJudgementReveal", "appendUniqueEvents", "eventImportance", "describeEvent",
  ]) assert.doesNotMatch(page, new RegExp(`^function ${name}\\b`, "m"));
  assert.match(contracts, /^import type \{/m);
  assert.doesNotMatch(contracts, /^import \{(?!\s*type\b)/m);
  assert.doesNotMatch(contracts, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.doesNotMatch(helpers, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.doesNotMatch(helpers, /PrivateStealParticipantResult|privateStealParticipantResult|PrivateStealResult/,
    "private participant results remain outside public event projection helpers");
});

test("FE-18A event-card, card-group, message and copy behavior remains unchanged", () => {
  const dodge = { id: "dodge-1", kind: "Dodge", rank: "7", suit: "♥" };
  const response = {
    type: "card", id: "response-1", player: "A", target: "B", action: "play",
    playedAs: "dodge", publicSequence: 5, importance: "essential", card: dodge,
  };
  const group = {
    type: "cards", id: "group-1", player: "A", target: "B", action: "play",
    cards: [dodge, { id: "peach-1", kind: "Peach", rank: "2", suit: "♣" }],
  };
  const message = { type: "message", id: "message-1", message: "Server-provided public message." };

  assert.deepEqual(eventCards(response), [dodge]);
  assert.deepEqual(eventCards(group), group.cards);
  assert.deepEqual(eventCards(message), []);
  assert.equal(describeEvent(response), "A uses 7♥ Dodge as Dodge against B.");
  assert.equal(describeEvent(group), "A discards 7♥ Dodge, 2♣ Peach with Serpent Spear to form an Attack on B.");
  assert.equal(describeEvent({ ...group, message: "Existing group copy." }), "Existing group copy.");
  assert.equal(describeEvent(message), "Server-provided public message.");
  assert.equal(eventImportance(response), "essential");
  assert.equal(eventImportance(message), "informational");
});

test("FE-18A discard and Judgement classifications retain their existing fallbacks", () => {
  const discarded = { type: "card", id: "discard-1", player: "A", target: "A", action: "discard", card: { id: "slash-1", kind: "Attack", rank: "9", suit: "♠" } };
  const groupDiscard = { type: "cards", id: "discard-group", player: "A", target: "A", action: "discard", cards: [discarded.card] };
  const judgementReveal = { type: "card", id: "judgement-reveal", player: "A", target: "A", action: "reveal", judgement: true, card: { id: "judgement-1", kind: "Overindulgence", rank: "A", suit: "♦" } };
  const judgementSettlement = { type: "card", id: "judgement-settle", player: "A", target: "A", action: "play", card: { id: "overindulgence-1", kind: "Overindulgence", rank: "A", suit: "♦" } };
  const ordinaryReveal = { ...judgementReveal, id: "ordinary-reveal", judgement: false };

  assert.equal(movesDirectlyToDiscard(discarded), true);
  assert.equal(movesDirectlyToDiscard(groupDiscard), true);
  assert.equal(movesDirectlyToDiscard(judgementReveal), true);
  assert.equal(movesDirectlyToDiscard(ordinaryReveal), false);
  assert.equal(isJudgementReveal(judgementReveal), true);
  assert.equal(isJudgementReveal(ordinaryReveal), false);
  assert.equal(isJudgementReveal(null), false);
  assert.equal(settlesInJudgement(judgementSettlement), true);
  assert.equal(settlesInJudgement({ ...judgementSettlement, playedAs: "attack" }), false);
  assert.equal(settlesInJudgement(undefined), false);
  assert.equal(retainsAtPlayer(discarded), false);
  assert.equal(retainsAtPlayer(judgementReveal), false);
  assert.equal(retainsAtPlayer(judgementSettlement), true);
  assert.equal(describeEvent(discarded), "A reveals and discards 9♠ Attack.");
  assert.equal(describeEvent(judgementReveal), "A reveals for judgement: A♦ Overindulgence.");
});

test("FE-18A duplicate event merging preserves existing-first order and object identity", () => {
  const original = { type: "message", id: "same", message: "first" };
  const ignoredDuplicate = { type: "message", id: "same", message: "later copy" };
  const next = { type: "message", id: "next", message: "next" };
  const ignoredRepeatedIncoming = { type: "message", id: "next", message: "later next copy" };
  const current = [original];

  const merged = appendUniqueEvents(current, [ignoredDuplicate, next, ignoredRepeatedIncoming]);
  assert.deepEqual(merged, [original, next]);
  assert.equal(merged[0], original);
  assert.equal(merged[1], next);
  assert.equal(appendUniqueEvents(current, [ignoredDuplicate]), current);
});

test("FE-18A public sequence lookup retains safe-integer and missing-value behavior", () => {
  const timeline = [
    { type: "message", id: "safe", message: "safe", publicSequence: 12 },
    { type: "message", id: "fraction", message: "fraction", publicSequence: 1.5 },
    { type: "message", id: "unsafe", message: "unsafe", publicSequence: Number.MAX_SAFE_INTEGER + 1 },
  ];

  assert.equal(publicSequenceForEvent(timeline, "safe"), 12);
  assert.equal(publicSequenceForEvent(timeline, "fraction"), undefined);
  assert.equal(publicSequenceForEvent(timeline, "unsafe"), undefined);
  assert.equal(publicSequenceForEvent(timeline, "missing"), undefined);
});
