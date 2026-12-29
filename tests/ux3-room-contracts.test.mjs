import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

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

test("WP4-A canonical visible representation and validator scope", async () => {
  const { createRoomReadRepresentation } = await import("../app/api/rooms/read-representation.ts");
  const metadata = {
    fence: { roomUuid: "room-a", protocol: 1, projectionRevision: 2 },
    currentGrant: { kind: "member", hostId: "host", controlledSeatIds: ["viewer"], viewerId: "viewer", visibilityClass: "seated_private" },
    effectiveViewerId: "viewer", projectionSchemaVersion: "v1", projectionMode: "lobby", configVariant: "default",
  };
  const dto = { serverNow: 100, z: 1, a: { present: true, omitted: undefined }, list: [undefined, 2] };
  const request = (tag = "") => new Request("http://localhost/api/rooms", {
    headers: { "X-WTK-Read-Mode": "v1", "If-None-Match": tag },
  });
  const first = await createRoomReadRepresentation(request(), dto, metadata, false);
  const tag = first.headers.get("ETag");
  assert.match(tag, /^W\/"wtk1-[0-9a-f]{64}"$/);
  assert.match(first.headers.get("X-WTK-Room-Instance"), /^[0-9a-f]{64}$/);
  assert.equal(first.headers.get("X-WTK-Server-Now"), "100");
  assert.equal(first.headers.get("Cache-Control"), "private, no-store");
  assert.equal(first.headers.get("Vary"), "X-WTK-Read-Mode");
  assert.equal(await first.text(), '{"a":{"present":true},"list":[null,2],"z":1}');
  const reordered = { list: [null, 2], a: { present: true }, z: 1, serverNow: 200 };
  const same = await createRoomReadRepresentation(request(tag), reordered, {
    ...metadata, fence: { ...metadata.fence, projectionRevision: 3 },
  }, false);
  assert.equal(same.status, 304);
  assert.equal(same.headers.get("X-WTK-Server-Now"), "200");
  assert.equal(await same.text(), "");
  for (const changed of [
    { ...metadata, fence: { ...metadata.fence, roomUuid: "room-b" } },
    { ...metadata, effectiveViewerId: "other" },
    { ...metadata, configVariant: "other" },
  ]) {
    assert.equal((await createRoomReadRepresentation(request(tag), reordered, changed, false)).status, 200);
  }
  assert.equal((await createRoomReadRepresentation(request(tag), { ...reordered, z: 2 }, metadata, false)).status, 200);
  assert.equal((await createRoomReadRepresentation(request("*"), reordered, metadata, false)).status, 200);
  assert.equal((await createRoomReadRepresentation(request(tag), reordered, metadata, true)).status, 200);
  await assert.rejects(createRoomReadRepresentation(request(tag), { ...dto, z: Infinity }, metadata, false));
});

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
  const unknownSplit = projection.splitViewerProjection(addedTimeField, true, scope);
  assert.equal(unknownSplit.kind, "bypass", "an unclassified changing field disables split admission");
  assert.equal(unknownSplit.dto, addedTimeField);
  const route = read("../app/api/rooms/route.ts");
  assert.match(route, /JSON\.stringify\(assembled\.dto\)\s*===\s*JSON\.stringify\(freshDto\)/,
    "the live route compares the complete assembled DTO against its direct fresh result before publication");
});

test("WP3-A A05 projection decomposition stays pure", () => {
  const projection = read("../app/api/rooms/read-projection.ts");
  const route = read("../app/api/rooms/route.ts");
  assert.doesNotMatch(projection, /^\s*import\s/m, "the projection module has no module dependencies");
  assert.doesNotMatch(projection, /\b(?:D1Database|prepare\s*\(|batch\s*\(|fetch\s*\(|Request|Response|Headers|Date\.now|caches\.|ViewerCoreCache)\b/,
    "the projection module has no storage, clock authority, network, or cache access");
  assert.match(route, /loadRoomReadSnapshot<RoomRow,\s*PlayerRow>\(env\.DB/,
    "the existing full room snapshot remains the route's canonical producer");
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

test("Protected paid checkpoints have no projected action owner only in their exact room and turn scope", async () => {
  const { createProjectionActionSelector } = await import("../app/api/rooms/read-snapshot.ts");
  const { readPaidCheckpoint } = await import("../app/api/rooms/canonical/paid-checkpoint.ts");
  const checkpoint = {
    kind: "canonical_paid_checkpoint", version: 1,
    id: "042d2000-0000-4000-8000-000000000011", roomUuid: "042d2000-0000-4000-8000-000000000010",
    turnEpoch: 7, turnSeat: 2, rootEventId: null, paidEventId: null,
    stage: "dying_resume",
    task: { pending: { kind: "dying", sourceId: null, targetId: "target", actorId: "target",
      remainingIds: [], deadline: 0, resumePlayerId: "actor", reason: "Peach" } },
  };
  const room = { id: checkpoint.roomUuid, write_protocol: 1, status: "playing", phase: "resolving",
    turn_epoch: 7, turn_seat: 2, pending_json: JSON.stringify(checkpoint) };
  const players = [{ id: "actor" }, { id: "target" }];
  const none = () => null;
  let publicParserCalls = 0;
  let ownerCalls = 0;
  const select = createProjectionActionSelector({
    parseDiscardTurnHandoff: none, parseTurnEndCheckpoint: none, parseRecoveryCheckpoint: none,
    readPaidCheckpoint, parseDefeatHandoffCheckpoint: none, parseJudgementEffectiveCheckpoint: none,
    parseBotActionCheckpoint: none,
    parsePersistedPending: () => { publicParserCalls += 1; return null; },
    actionPlayerIdForPending: () => { ownerCalls += 1; return "actor"; },
    nextGeneralSelector: () => players[0],
  });
  const selected = (patch = {}) => select({ room: { ...room, ...patch }, projectionPlayers: players, mode: "protected" });
  assert.equal(Boolean(readPaidCheckpoint(room)), true, "the existing validator accepts the scoped fixture");
  assert.deepEqual(selected(), { kind: "selected", facts: {
    actualActionPlayerId: null, heroSelectionPlayerId: null, projectedActionPlayerId: null,
  } }, "a valid internal checkpoint has no public action owner");
  for (const patch of [
    { write_protocol: 0 }, { phase: "play" }, { turn_epoch: 8 }, { turn_seat: 3 },
    { id: "042d2000-0000-4000-8000-000000000012" },
    { pending_json: "{" },
    { pending_json: JSON.stringify({ ...checkpoint, version: 2 }) },
    { pending_json: JSON.stringify({ ...checkpoint, task: { pending: { kind: "dying" } } }) },
  ]) {
    assert.equal(selected(patch).kind, "invalid", "a mismatched or malformed checkpoint fails closed");
  }
  assert.equal(publicParserCalls, 0, "private checkpoint data never enters the public pending parser");
  assert.equal(ownerCalls, 0, "internal or invalid checkpoints never select a public actor");
  assert.equal(selected({ pending_json: null }).facts?.actualActionPlayerId, "actor",
    "an ordinary turn still selects its existing owner");
});
