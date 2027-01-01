import { lustFixtureHeroes } from "./diao-chan-fixture.mjs";
/* eslint-disable @typescript-eslint/no-unused-vars */
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { derivePublicInteractionNarration } from "../../game/public-activity.ts";
import { parseCausalEnvelope } from "../../game/presentation-causality.ts";
import { canonicalIntentDigest, compileCanonicalPlan } from "../../app/api/rooms/canonical/registry.ts";
import * as canonicalRegistry from "../../app/api/rooms/canonical/registry.ts";
import { isPaidCheckpointRecord } from "../../app/api/rooms/canonical/paid-checkpoint.ts";
import { CanonicalPermitStore } from "../../app/api/rooms/canonical/permit-store.ts";
import { canonicalOperationStatements } from "../../app/api/rooms/canonical/sql.ts";
import { parseCanonicalOperationInput } from "../../worker/canonical-permits.ts";
import { hasCanonicalW05Snapshot } from "../../worker/bot-progress-do.ts";
import { assertPublicOutcomeHasH4Owner } from "./public-outcome-h4-assertions.mjs";
import { baseUrl } from "./harness.mjs";
import {
  restoreSequentialDyingFixture, advanceNegationWindow, assert, card, createHumanGame, createHumanSetupGame, createTestGame, createTestLobby, discardIds, distributeLegacy, drainEmptyPrivateDecisions, markReady, normalizeRoomData, openBorrowedSwordScenario, openFankuiAttack, openGanglieAttack, openGanglieGroup, openGuoDamage, openHujiaScenario, passNegationWindows, prepareGuoJudgement, query, quote, request, requestAndSettle, requestForViewer, roomCardCount, runBotScheduler, seedPlayingGame, setDeck, setEquipment, setHand, setJudgement, setTurn, sql, state, takeDamageIfPending, waitForState,
} from "./test-support.mjs";

test("FND-PORT-02D2A binds the private phase checkpoint to exact room and turn identity", () => {
  assert.equal(typeof canonicalRegistry.readPaidCheckpoint, "function");
  const checkpoint = {
    kind: "canonical_paid_checkpoint", version: 1,
    id: "042d2000-0000-4000-8000-000000000001", roomUuid: "042d2000-0000-4000-8000-000000000002",
    turnEpoch: 5, turnSeat: 2, rootEventId: null, paidEventId: null,
    stage: "phase_resume", task: { phase: "play-struck", playerId: null },
  };
  const room = {
    id: checkpoint.roomUuid, write_protocol: 1, phase: "resolving", turn_epoch: 5, turn_seat: 2,
    pending_json: JSON.stringify(checkpoint, null, 2),
  };
  const decoded = canonicalRegistry.readPaidCheckpoint(room);
  assert.deepEqual(decoded?.checkpoint, checkpoint);
  assert.equal(decoded?.pendingJson, room.pending_json, "the CAS fence uses the original persisted bytes");
  for (const patch of [{ write_protocol: 0 }, { phase: "play" }, { turn_epoch: 6 }, { turn_seat: 3 },
    { id: "042d2000-0000-4000-8000-000000000003" }]) {
    assert.equal(canonicalRegistry.readPaidCheckpoint({ ...room, ...patch }), null);
  }
  for (const patch of [{ version: 2 }, { stage: "unknown" }, { permit: {} },
    { task: { phase: "draw-invented", playerId: null } }]) {
    const pending_json = JSON.stringify({ ...checkpoint, ...patch });
    assert.equal(canonicalRegistry.readPaidCheckpoint({ ...room, pending_json }), null);
  }
});

test("FND-PORT-02D2A round-trips the private stage union and rejects malformed continuations", () => {
  const actor = "test-actor";
  const target = "test-target";
  const cardValue = card("Attack", "test-material");
  const attack = { sourceId: actor, targetId: target, origin: "card", physicalCards: [cardValue],
    sequenceStartCardId: cardValue.id, resumePhase: "play" };
  const targeted = { kind: "attack_targeted_event", declaration: attack };
  const targetedDraft = { sourceId: actor, targetId: target, sequenceStartCardId: cardValue.id, resumePhase: "play" };
  const damage = { kind: "damage_suffered_event", ...targetedDraft, amount: 1, stage: "reaction" };
  const group = { kind: "response", actorId: target, reason: "Dodge", requirement: { kind: "dodge" },
    continuation: { kind: "group", cardKind: "RainingArrows", sourceId: actor,
      remainingIds: [], requiredKind: "Dodge", resumePhase: "play" } };
  const dying = { kind: "dying", sourceId: actor, targetId: target, actorId: target,
    remainingIds: [], deadline: 0, resumePlayerId: actor, reason: "Peach" };
  const stages = {
    equipment_loss: { losses: [{ playerId: actor, lostCards: [cardValue] }], resume: { kind: "phase", phase: "play" } },
    recovery: { records: [{ playerId: actor, amountRecovered: 1 }], resolvedEffectIds: [], resume: { kind: "dying", pending: dying } },
    damage_suffered: { continuation: damage, mode: "next" },
    attack_targeted: { continuation: targeted },
    attack_dodged: { continuation: { kind: "attack_dodged_event", ...targetedDraft } },
    damage_about_to_apply: { continuation: { kind: "damage_about_to_apply_event", ...targetedDraft } },
    stratagem_use: { continuation: { kind: "stratagem_used_event", sourceId: actor, physicalCardId: cardValue.id,
      effectiveCard: cardValue, targetName: "", effectTargetId: actor, effect: { kind: "draw_two", cardId: cardValue.id },
      resume: "negation", resumePhase: "play" } },
    dying_resume: { pending: dying },
    dying_draw: { effect: { kind: "draw_cards", playerId: actor, amount: 2, label: "Skill" } },
    judgement_final: { judgement: { targetId: actor, purpose: "luoshen", revealedCard: cardValue,
      resume: { kind: "luoshen", playerId: actor } }, finalCard: cardValue, finalEventId: "test-reveal",
      decision: "not_required", result: "satisfied", originalDestination: "held", finalDestination: "held" },
    turn_start: { continuation: { kind: "turn_start_event", playerId: actor } },
    turn_end: { continuation: { kind: "turn_end_event", endingPlayerId: actor, endingSeat: 2, stage: "equipment" } },
    group_step: { pending: group, mode: "advance" },
    forced_damage: { resume: { kind: "forced_damage", ...targetedDraft, amount: 1, label: "Skill" } },
  };
  const room = { id: "042d2000-0000-4000-8000-000000000010", write_protocol: 1,
    phase: "resolving", turn_epoch: 7, turn_seat: 2 };
  const checkpoint = (stage, task) => ({ kind: "canonical_paid_checkpoint", version: 1,
    id: "042d2000-0000-4000-8000-000000000011", roomUuid: room.id, turnEpoch: 7, turnSeat: 2,
    rootEventId: "test-root", paidEventId: "test-payment", stage, task });
  const read = (value) => canonicalRegistry.readPaidCheckpoint({ ...room, pending_json: JSON.stringify(value) });
  for (const [stage, task] of Object.entries(stages)) {
    const value = checkpoint(stage, task);
    assert.deepEqual(read(value)?.checkpoint, value, stage);
    assert.equal(read(checkpoint(stage, { ...task, unchecked: true })), null, stage);
  }
  assert.equal(read(checkpoint("attack_targeted", { continuation: { ...targeted,
    declaration: { ...attack, physicalCards: [cardValue, cardValue] } } })), null);
  assert.equal(read(checkpoint("dying_resume", { pending: { ...dying, resumeEffect: { kind: "invented" } } })), null);
  const heldGroup = { ...group, continuation: { ...group.continuation, heldCards: [cardValue] } };
  const heldDamage = { ...damage, resumeGroup: heldGroup };
  assert.ok(read(checkpoint("damage_suffered", { continuation: { ...heldDamage, damageCards: [cardValue] }, mode: "next" })),
    "damageCards are references to the group's held zone");
  assert.equal(read(checkpoint("damage_suffered", { continuation: { ...heldDamage, resumeDamageSuffered: heldDamage },
    mode: "next" })), null, "two suspended groups cannot own the same physical card");
  assert.equal(read(checkpoint("judgement_final", { ...stages.judgement_final, finalCard: { ...cardValue, suit: "♥" } })), null,
    "the original and final card cannot disagree while representing the same physical card");

  const nested = Array.from({ length: 32 }).reduce((previous) => ({ ...damage, resumeDamageSuffered: previous }), damage);
  assert.equal(read(checkpoint("damage_suffered", { continuation: nested, mode: "next" })), null);
  const paidStratagem = checkpoint("stratagem_use", stages.stratagem_use);
  for (const patch of [{ rootEventId: null }, { paidEventId: null }, { rootEventId: null, paidEventId: null }]) {
    assert.equal(read({ ...paidStratagem, ...patch }), null, "a paid stratagem requires both event identities");
  }
  const structural = checkpoint("phase_resume", { phase: "play", playerId: actor });
  assert.ok(read({ ...structural, rootEventId: null, paidEventId: null }), "structural identities may be absent");
  assert.ok(isPaidCheckpointRecord({ kind: "canonical_paid_checkpoint", version: -1 }),
    "a malformed reserved checkpoint remains private");
  assert.equal(read(checkpoint("stratagem_use", { continuation: { ...stages.stratagem_use.continuation,
    targetName: "中".repeat(40_000) } })), null, "the capacity fence is measured in UTF-8 bytes");
});

function port02d2aSecondWindSnapshot(options = {}) {
  const { snapshot } = port02bDrawSnapshot(options);
  const host = { ...snapshot.players[0], hero: "lu-xun" };
  const others = ["Loyalist", "Rebel", "Renegade"].map((role, index) => ({
    ...port01cPlayer(`30000000-0000-4000-8000-00000000000${index + 2}`, PORT01C_ROOM_ID, {
      name: `Test ${index + 2}`, tokenHash: PORT01C_HOST_HASH, seat: index + 1, controllerType: "test",
    }), role, is_test_player: 1, hand_json: "[]",
  }));
  return { ...snapshot, room: { ...snapshot.room, test_room: 1 }, players: [host, ...others] };
}

test("FND-PORT-02D2A binds a suspended checkpoint to the live Second Wind actor and exact old bytes", () => {
  assert.equal(typeof canonicalRegistry.bindPaidHandLossRestore, "function");
  const snapshot = port02d2aSecondWindSnapshot();
  const actor = snapshot.players[0];
  const checkpoint = { kind: "canonical_paid_checkpoint", version: 1, id: "042d2000-0000-4000-8000-000000000020",
    roomUuid: snapshot.room.id, turnEpoch: snapshot.room.turn_epoch, turnSeat: snapshot.room.turn_seat,
    rootEventId: null, paidEventId: null, stage: "phase_resume", task: { phase: "play", playerId: actor.id } };
  const visibleTrigger = { kind: "trigger", actorId: actor.id, event: "hand_lost", reason: "Second Wind",
    continuation: { kind: "hand_loss_event", playerId: actor.id, lostCards: [card("Dodge", "paid-before-resume")],
      resumePhase: "resolving", resumeTurnSeat: checkpoint.turnSeat } };
  assert.equal(typeof canonicalRegistry.suspendPaidCheckpoint, "function");
  const resolved = { ...snapshot.room, phase: "resolving", pending_json: JSON.stringify(checkpoint) };
  const suspended = canonicalRegistry.suspendPaidCheckpoint(visibleTrigger, resolved);
  const trigger = JSON.parse(suspended);
  assert.deepEqual(trigger, { ...visibleTrigger, continuation: { ...visibleTrigger.continuation, canonicalResume: checkpoint } });
  assert.equal(Object.hasOwn(visibleTrigger.continuation, "canonicalResume"), false);
  assert.equal(canonicalRegistry.suspendPaidCheckpoint({ ...visibleTrigger, actorId: "another-actor" }, resolved), null);
  assert.equal(canonicalRegistry.suspendPaidCheckpoint({ ...visibleTrigger, continuation: { ...visibleTrigger.continuation,
    resumeRecovery: { records: [], resume: { kind: "phase", phase: "play" } } } }, resolved), null);
  const room = { ...snapshot.room, phase: "response", pending_json: JSON.stringify(trigger, null, 2) };
  const observed = { ...snapshot, room };
  const withActor = (patch) => [ { ...actor, ...patch }, ...snapshot.players.slice(1) ];
  const authority = { actorId: actor.id, tokenHash: actor.token_hash, expectedPendingJson: room.pending_json,
    expectedSchedulingRevision: snapshot.protocol.control.scheduling_revision };
  const bind = (current = observed, fence = authority) => canonicalRegistry.bindPaidHandLossRestore(current, fence);
  assert.deepEqual(bind(), { actorId: actor.id, expectedPendingJson: room.pending_json,
    expectedSchedulingRevision: authority.expectedSchedulingRevision, nextPhase: "resolving", nextPendingJson: JSON.stringify(checkpoint) });
  assert.equal(bind(observed, { ...authority, actorId: "another-actor" }), null);
  assert.equal(bind(observed, { ...authority, tokenHash: "f".repeat(64) }), null);
  assert.equal(bind(observed, { ...authority, expectedPendingJson: JSON.stringify(trigger) }), null);
  assert.equal(bind(observed, { ...authority, expectedSchedulingRevision: authority.expectedSchedulingRevision + 1 }), null);
  assert.equal(bind({ ...observed, players: withActor({ hand_json: JSON.stringify([card("Peach", "already-drew")]) }) }), null);
  assert.equal(bind({ ...observed, players: withActor({ hero: "cao-cao" }) }), null);
  assert.equal(bind({ ...observed, room: { ...room, phase: "resolving", pending_json: JSON.stringify(checkpoint) } }), null,
    "after restore the old trigger cannot bind again");
  const heldCard = card("RainingArrows", "paid-group-root");
  const heldCheckpoint = { ...checkpoint, rootEventId: "held-root", paidEventId: "held-payment",
    stage: "group_step", task: { mode: "advance", pending: {
    kind: "response", actorId: actor.id, reason: "Dodge", requirement: { kind: "dodge" },
    continuation: { kind: "group", cardKind: "RainingArrows", sourceId: "other-source", remainingIds: [],
      requiredKind: "Dodge", resumePhase: "play", heldCards: [heldCard] },
  } } };
  const heldPending = canonicalRegistry.suspendPaidCheckpoint(visibleTrigger, { ...resolved, pending_json: JSON.stringify(heldCheckpoint) });
  const heldRoom = { ...room, pending_json: heldPending };
  const heldAuthority = { ...authority, expectedPendingJson: heldPending };
  assert.ok(bind({ ...observed, room: heldRoom }, heldAuthority));
  assert.equal(bind({ ...observed, room: { ...heldRoom, discard_json: JSON.stringify([heldCard]) } }, heldAuthority), null,
    "one root cannot be both held and discarded");
  const inconsistent = { ...trigger, continuation: { ...trigger.continuation,
    resumeRecovery: { records: [], resume: { kind: "phase", phase: "play" } } } };
  const pending_json = JSON.stringify(inconsistent);
  assert.equal(bind({ ...observed, room: { ...room, pending_json } }, { ...authority, expectedPendingJson: pending_json }), null);
});

test("FND-PORT-02D2A compiles one exact atomic Second Wind restore", async () => {
  const drawnCard = card("Peach", "second-wind-draw");
  const snapshot = port02d2aSecondWindSnapshot({ oldDeck: [drawnCard] });
  const actor = snapshot.players[0];
  const checkpoint = { kind: "canonical_paid_checkpoint", version: 1, id: "042d2000-0000-4000-8000-000000000021",
    roomUuid: snapshot.room.id, turnEpoch: snapshot.room.turn_epoch, turnSeat: snapshot.room.turn_seat,
    rootEventId: null, paidEventId: null, stage: "phase_resume", task: { phase: "play", playerId: actor.id } };
  const stored = { kind: "trigger", actorId: actor.id, event: "hand_lost", reason: "Second Wind", deadline: 100,
    continuation: { kind: "hand_loss_event", playerId: actor.id, lostCards: [card("Dodge", "paid-loss")],
      resumePhase: "resolving", resumeTurnSeat: checkpoint.turnSeat, canonicalResume: checkpoint } };
  const { deadline: _displayDeadline, ...semanticPending } = stored;
  const room = { ...snapshot.room, phase: "response", pending_json: JSON.stringify(stored, null, 2) };
  const observed = { ...snapshot, room };
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const actionRevision = ["playing", "response", room.turn_epoch, actor.id, hash(JSON.stringify(semanticPending)),
    hash(room.skill_state_json), hash(snapshot.players.map((player) => `${player.id}:${player.hand_json ?? "[]"}`).join("|"))].join("|");
  const apply = { kind: "w06_paid_hand_loss_restore", choice: "apply", actorId: actor.id, tokenHash: actor.token_hash,
    actionRevision, expectedPendingJson: room.pending_json, expectedSchedulingRevision: snapshot.protocol.control.scheduling_revision,
    expectedLogJson: room.log_json, handJson: JSON.stringify([drawnCard]), deckJson: "[]", discardJson: room.discard_json,
    logJson: JSON.stringify(["Second Wind draws one card."]) };
  const decline = { ...apply, choice: "decline", handJson: null, deckJson: room.deck_json,
    logJson: JSON.stringify(["Second Wind declined."]) };
  const compile = async (input, current = observed) => {
    const permit = { roomUuid: room.id, sequence: 2, mutationId: `2:${"a".repeat(32)}`,
      intentDigest: "0".repeat(64), operationKind: "f1.w06.paid_hand_loss_restore" };
    permit.intentDigest = await canonicalIntentDigest(current, permit, input);
    return compileCanonicalPlan(current, permit, input);
  };
  assert.equal(JSON.stringify(parseCanonicalOperationInput(apply)) === JSON.stringify(apply), true);
  assert.equal(parseCanonicalOperationInput({ ...apply, nextPendingJson: JSON.stringify(checkpoint) }), null);
  for (const input of [apply, decline]) {
    const { kind, plan } = await compile(input);
    assert.equal(kind, "plan");
    assert.equal(plan.noEffectReason, undefined);
    const statements = canonicalOperationStatements(plan.snapshot, plan.permit, plan.input, plan.presetJson);
    const roomWrites = statements.filter(({ sql }) => /^UPDATE rooms\b/.test(sql));
    const playerWrites = statements.filter(({ sql }) => /^UPDATE players\b/.test(sql));
    assert.equal(roomWrites.length, 1);
    assert.equal(playerWrites.length, input.choice === "apply" ? 1 : 0);
    assert.ok(roomWrites[0].values.includes(JSON.stringify(checkpoint)));
    assert.ok(statements.some(({ sql, values }) => sql.includes("pending_json") && values.includes(room.pending_json)));
    assert.ok(statements.some(({ sql }) => sql.includes("scheduling_revision = scheduling_revision + 1")));
    assert.ok(statements.some(({ sql }) => sql.includes("SET state = 'committed'")));
    if (input.choice === "decline") assert.doesNotMatch(roomWrites[0].sql.split("WHERE")[0], /deck_json|discard_json/);
  }
  for (const invalid of [{ ...apply, actionRevision: "stale" }, { ...apply, expectedPendingJson: JSON.stringify(stored) },
    { ...apply, handJson: JSON.stringify([card("Peach", "forged")]) }, { ...decline, handJson: apply.handJson }]) {
    assert.equal((await compile(invalid)).kind, "blocked");
  }
  const empty = { ...observed, room: { ...room, deck_json: "[]" } };
  const emptyApply = { ...apply, handJson: null };
  const exhausted = await compile(emptyApply, empty);
  assert.equal(exhausted.kind, "plan");
  const exhaustedWrites = canonicalOperationStatements(exhausted.plan.snapshot, exhausted.plan.permit,
    exhausted.plan.input, exhausted.plan.presetJson);
  assert.equal(exhaustedWrites.some(({ sql }) => /^UPDATE players\b/.test(sql)), false);
  const refillCard = card("Dodge", "second-wind-refill");
  const refill = { ...empty, room: { ...empty.room, discard_json: JSON.stringify([refillCard, drawnCard]) } };
  assert.equal((await compile({ ...apply, deckJson: JSON.stringify([refillCard]) }, refill)).kind, "plan");
  assert.equal((await compile(apply, refill)).kind, "blocked", "a frozen reshuffle cannot drop the other physical card");
  assert.equal((await compile(apply, { ...observed, room: { ...room, pending_json: JSON.stringify(checkpoint) } })).kind, "blocked");
});

test("FND-PORT-02D2A permit readback accepts only the exact restore kind", async () => {
  const permit = { roomUuid: "042d2000-0000-4000-8000-000000000024", sequence: 2,
    mutationId: `2:${"4".repeat(32)}`, intentDigest: "1".repeat(64), operationKind: "f1.w06.paid_hand_loss_restore" };
  const control = { room_uuid: permit.roomUuid, protocol: 1, lifecycle: "active", scheduler_initialized: 1,
    scheduling_revision: 2, projection_revision: 2, reserved_high: 2, sealed_through: 1, acked_through: 1 };
  const registered = { room_uuid: permit.roomUuid, sequence: permit.sequence, mutation_id: permit.mutationId,
    intent_digest: permit.intentDigest, operation_kind: permit.operationKind, state: "registered", effect_id: null,
    reason: null, committed_s: null, committed_p: null };
  const schema = readFileSync(new URL("../../drizzle/production/0016_canonical_write_protocol.sql", import.meta.url), "utf8")
    .split("--> statement-breakpoint").flatMap((sql) => {
      const match = /^CREATE (?:UNIQUE )?(TABLE|INDEX|VIEW|TRIGGER) `?(\w+)/i.exec(sql.trim());
      return match ? [{ type: match[1].toLowerCase(), name: match[2], sql }] : [];
    });
  let row = null;
  // Model D1's boundary responses only. The production adapter still checks
  // schema, operation kind and exact permit tuple, including on retry.
  const database = {
    prepare(sql) { return { sql, bind(...values) { return { sql, values }; } }; },
    async batch(statements) {
      const first = statements[0];
      if (first.sql.includes("sqlite_master")) {
        return [{ results: schema.filter(({ name }) => first.values.includes(name)) }, { results: [] }];
      }
      if (first.sql.trimStart().startsWith("SELECT")) {
        return [{ results: [{ ...control, id: permit.roomUuid, write_protocol: 1 }] },
          { results: row ? [row] : [] }, { results: [{ count: 0 }] }];
      }
      if (row) throw new Error("fixed registration already exists");
      row = registered;
      return [{ results: [{ ...control, ...row, scratch_count: 0 }] }];
    },
  };
  const store = new CanonicalPermitStore(database);
  assert.equal(await store.checkSchema(), true);
  const registration = await store.register(permit);
  assert.equal(registration.kind === "blocked" ? registration.code : registration.kind, "ok");
  assert.equal((await store.lookup(permit.roomUuid, permit.sequence)).permit?.state, "registered");
  row = { ...registered, state: "committed", effect_id: `f1:${permit.mutationId}`, committed_s: 3, committed_p: 3 };
  control.scheduling_revision = 3;
  control.projection_revision = 3;
  const reopened = new CanonicalPermitStore(database);
  assert.equal((await reopened.lookup(permit.roomUuid, permit.sequence)).permit?.state, "committed");
  assert.deepEqual(await reopened.register(permit), { kind: "outcome", outcome: {
    kind: "committed", permit, effectId: `f1:${permit.mutationId}`, s: 3, p: 3,
  } });
  row = { ...row, operation_kind: "f1.w06.unregistered_restore" };
  assert.deepEqual(await reopened.lookup(permit.roomUuid, permit.sequence), { kind: "blocked", code: "receipt_mismatch" });
  assert.deepEqual(await reopened.register({ ...permit, operationKind: row.operation_kind }), { kind: "blocked", code: "receipt_mismatch" });
});

// This concurrent protected API case is registered only in bot-runtime, which has real DO/Queue bindings.
async function restartLocalWorker() {
  const controlUrl = process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL;
  const controlToken = process.env.GAME_TEST_WORKER_RESTART_CONTROL_TOKEN;
  assert.ok(controlUrl && controlToken, "the opt-in runner exposes an authenticated loopback restart control");
  const response = await fetch(controlUrl, { method: "POST", headers: { authorization: `Bearer ${controlToken}` } });
  const data = await response.json().catch(() => null);
  assert.equal(response.status, 200, `the local Worker restart completes; state=${data?.state ?? "unavailable"}`);
  return data;
}

const registerProtectedRuntimeTest = process.env.GAME_TEST_PROFILE === "bot-runtime" ? test : () => {};

function protectedApiStatusDiagnostic(label, ...responses) {
  const statuses = responses.map((response) => Number.isInteger(response?.status) ? response.status : "unavailable");
  return `${label}: httpStatuses=${statuses.join(",")}`;
}

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: concurrency diagnostics never emit response credentials", () => {
  const response = { status: 503, data: { token: "PORT01A_BEARER_MARKER", tokenHash: "PORT01A_HASH_MARKER",
    intent_digest: "PORT01A_DIGEST_MARKER", cardId: "PORT01A_CARD_MARKER" } };
  const diagnostic = protectedApiStatusDiagnostic("protected concurrent join", response);
  assert.equal(diagnostic === "protected concurrent join: httpStatuses=503", true,
    "the concurrency failure diagnostic contains only the HTTP status");
  for (const marker of Object.values(response.data)) {
    assert.equal(diagnostic.includes(marker), false, "protected concurrency diagnostics must not contain response secrets");
  }
});

async function canonicalTestCall(action, values = {}) {
  const response = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...values }),
  });
  return { status: response.status, data: await response.json() };
}

const PORT01C_ROOM_ID = "30000000-0000-4000-8000-000000000010";
const PORT01C_HOST_ID = "30000000-0000-4000-8000-000000000001";
const PORT01C_BOT_ID = "30000000-0000-4000-8000-000000000002";
const PORT01C_HOST_HASH = "a".repeat(64);
const PORT01C_REQUEST_ID = "30000000-0000-4000-8000-000000000003";

function port01cPlayer(id, roomId, { name, tokenHash, seat, controllerType, requestId = null }) {
  return { id, room_id: roomId, name, token_hash: tokenHash, seat, role: null, ready: 0, hero: null,
    hp: null, max_hp: null, hero_options_json: null, hand_json: null, judgement_json: null,
    equipment_json: null, alive: 1, is_test_player: 0, controller_type: controllerType,
    controller_request_id: requestId, connected_at: 100 };
}

function port01cSnapshot({ room = {}, control = {}, players, submissions = [], retiredNegationSubmissions = [], work = [], scheduler = null } = {}) {
  const baseRoom = { id: PORT01C_ROOM_ID, code: "P01C1", host_player_id: PORT01C_HOST_ID, status: "lobby",
    max_players: 6, created_at: 1, turn_seat: null, turn_epoch: 0, turn_start_public_sequence: null,
    phase: null, deck_json: null, discard_json: null, log_json: null, pending_json: null,
    shared_response_commit_id: null, skill_state_json: null, causal_envelope_json: null, test_room: 0,
    test_hand_preset_json: null, test_hand_config_revision: 0, write_protocol: 1 };
  const baseControl = { room_uuid: PORT01C_ROOM_ID, protocol: 1, lifecycle: "active", scheduler_initialized: 1,
    scheduling_revision: 2, projection_revision: 2, reserved_high: 1, sealed_through: 1, acked_through: 1 };
  const host = port01cPlayer(PORT01C_HOST_ID, PORT01C_ROOM_ID, { name: "Host", tokenHash: PORT01C_HOST_HASH,
    seat: 0, controllerType: "human" });
  const bot = port01cPlayer(PORT01C_BOT_ID, PORT01C_ROOM_ID, { name: "BOT 2",
    tokenHash: `bot:no-login:${PORT01C_BOT_ID}`, seat: 1, controllerType: "bot", requestId: PORT01C_REQUEST_ID });
  return { protocol: { kind: "protected", control: { ...baseControl, ...control } },
    room: { ...baseRoom, ...room }, players: players ?? [host, bot], submissions,
    retiredNegationSubmissions, work, scheduler, scratchCount: 0 };
}

function port01cAddSnapshot(overrides = {}) {
  return port01cSnapshot({ ...overrides, players: overrides.players ?? [port01cPlayer(PORT01C_HOST_ID, PORT01C_ROOM_ID,
    { name: "Host", tokenHash: PORT01C_HOST_HASH, seat: 0, controllerType: "human" })] });
}

function port01cRemoveInput() {
  return { kind: "w02_remove_bot", actorId: PORT01C_HOST_ID, tokenHash: PORT01C_HOST_HASH, botId: PORT01C_BOT_ID };
}

function port01cAddInput(snapshot, overrides = {}) {
  const occupied = new Set(snapshot.players.filter((player) => player.seat >= 0).map((player) => player.seat));
  let seat = 0;
  while (occupied.has(seat)) seat += 1;
  const botId = "30000000-0000-4000-8000-000000000004";
  return { kind: "w02_add_bot", actorId: PORT01C_HOST_ID, hostTokenHash: PORT01C_HOST_HASH,
    requestId: PORT01C_REQUEST_ID, botId, botName: `BOT ${seat + 1}`, botTokenHash: `bot:no-login:${botId}`,
    seat, connectedAt: 200, ...overrides };
}

async function port01cPermit(snapshot, input, sequence = 2) {
  const operationKind = input.kind === "w02_add_bot" ? "f1.w02.add_bot" : "f1.w02.remove_bot";
  const permit = { roomUuid: snapshot.room.id, sequence, mutationId: `${sequence}:${"b".repeat(32)}`,
    intentDigest: "0".repeat(64), operationKind };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
  return permit;
}

function port02bDrawSnapshot({ oldDeck = [], oldDiscard = [], resumePhase = "draw", phase = resumePhase } = {}) {
  const room = { status: "playing", turn_seat: 0, turn_epoch: 1, phase, pending_json: null,
    deck_json: JSON.stringify(oldDeck), discard_json: JSON.stringify(oldDiscard), log_json: "[]",
    turn_start_public_sequence: null, skill_state_json: "{}", causal_envelope_json: null };
  const actor = { ...port01cPlayer(PORT01C_HOST_ID, PORT01C_ROOM_ID, { name: "Lord", tokenHash: PORT01C_HOST_HASH,
    seat: 0, controllerType: "human" }), role: "Lord", hero: "cao-cao", hp: 4, max_hp: 4, hand_json: "[]" };
  const snapshot = port01cSnapshot({ room, players: [actor] });
  return { snapshot, resumePhase };
}

async function port02bDrawFixture({ oldDeck = [], oldDiscard = [], deck = oldDeck, discard = oldDiscard,
  drawnCards = [], playerChanges = [], resumePhase = "draw", expectedTurnEpoch = 1 } = {}) {
  const { snapshot } = port02bDrawSnapshot({ oldDeck: [...oldDeck], oldDiscard: [...oldDiscard], resumePhase });
  const input = { kind: "w04_transition", transition: "draw_settle", actorId: PORT01C_HOST_ID,
    tokenHash: PORT01C_HOST_HASH, expectedTurnSeat: 0, expectedTurnEpoch, expectedPhase: resumePhase,
    expectedPendingJson: null, expectedDeckJson: JSON.stringify(oldDeck), expectedDiscardJson: JSON.stringify(oldDiscard),
    expectedLogJson: "[]", expectedSkillStateJson: "{}", expectedCausalEnvelopeJson: null, resumePhase,
    additionalCards: 0, drawModifier: null, turnSeat: 0, turnEpochIncrement: 0,
    turnStartPublicSequence: null, phase: "play", pendingJson: null, deck, discard, log: ["Draw Phase settled."],
    skillStateJson: "{}", playerChanges, drawnCards, transfers: [], runtimeFence: null };
  const permit = { roomUuid: snapshot.room.id, sequence: 2, mutationId: `2:${"e".repeat(32)}`,
    intentDigest: "0".repeat(64), operationKind: "f1.w04.transition" };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
  return { snapshot, permit, input };
}

async function port02bDrawPlan(options = {}) {
  const { snapshot, permit, input } = await port02bDrawFixture(options);
  return compileCanonicalPlan(snapshot, permit, input);
}

async function port02d1StratagemRootPlan({ effectKind = "steal", targetSeat = 2, targetHasCards = true,
  retiredNegationRows = [], suppliedRetiredNegationRows = retiredNegationRows,
  pendingWindowId = "30000000-0000-4000-8000-000000000020" } = {}) {
  const root = { ...card(effectKind === "dismantle" ? "Dismantle" : "Steal", "fnd-port-02d1-target-root"),
    id: "30000000-0000-4000-8000-000000000099" };
  const targetId = `30000000-0000-4000-8000-00000000000${targetSeat + 1}`;
  const room = { status: "playing", turn_seat: 0, turn_epoch: 1, phase: "play", pending_json: null,
    deck_json: "[]", discard_json: "[]", log_json: "[]", skill_state_json: "{}", causal_envelope_json: null };
  const players = [0, 1, 2, 3].map((seat) => {
    const id = `30000000-0000-4000-8000-00000000000${seat + 1}`;
    const base = port01cPlayer(id, PORT01C_ROOM_ID, { name: `Player ${seat + 1}`,
      tokenHash: seat === 0 ? PORT01C_HOST_HASH : String(seat).repeat(64), seat, controllerType: "human" });
    const hand = seat === 0 ? [root] : seat === targetSeat && targetHasCards
      ? [card("Peach", "fnd-port-02d1-targetable-card")] : [];
    return { ...base, role: seat === 0 ? "Lord" : "Rebel", hero: "cao-cao", hp: 4, max_hp: 4,
      hand_json: JSON.stringify(hand), judgement_json: "[]", equipment_json: "{}" };
  });
  const snapshot = port01cSnapshot({ room: { ...room, host_player_id: players[0].id }, players,
    retiredNegationSubmissions: retiredNegationRows });
  const effect = { kind: effectKind, targetId, cardId: root.id };
  const pendingJson = JSON.stringify({ kind: "negation_window", windowId: pendingWindowId, openedAt: 100,
    deadline: 30_100, startSeat: targetSeat, seatOrderPlayerIds: players.slice(1).map((player) => player.id),
    continuation: { kind: "negation", sourceId: players[0].id, remainingIds: [], negated: false,
      cardName: root.kind, effectTargetId: targetId, resumePhase: "play", effect,
      rootCardId: root.id, rootCardKind: root.kind, heldCards: [root] } });
  const input = { kind: "w05_stratagem_root", effectKind, destination: "held", actorId: players[0].id,
    tokenHash: PORT01C_HOST_HASH, actionRevision: "fnd-port-02d1-target-legality", expectedTurnSeat: 0,
    expectedTurnEpoch: 1, expectedPhase: "play", expectedPendingJson: null, physicalCard: root,
    effectiveCard: root, targetId, observedAtMs: 100, phase: "response", pendingJson,
    deckJson: "[]", discardJson: "[]", logJson: JSON.stringify([`Player 1 played ${root.id}`]),
    skillStateJson: "{}", causalEnvelopeJson: null, handJson: "[]", judgementJson: "[]", runtimeFence: null };
  input.retiredNegationRows = suppliedRetiredNegationRows;
  const permit = { roomUuid: snapshot.room.id, sequence: 2, mutationId: `2:${"d".repeat(32)}`,
    intentDigest: "0".repeat(64), operationKind: "f1.w05.play" };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
  return { snapshot, permit, input };
}

async function port02d1CanonicalRootPlan({ effectKind, physicalKind, physicalSuit = "♠", physicalRank = "A", effectiveKind = physicalKind,
  targetSeat = 1, targetHasCards = true, targetHasWeapon = false, actorHero = "cao-cao", destination,
  zeroHarvest = false } = {}) {
  const rootId = "30000000-0000-4000-8000-000000000099";
  const physicalCard = { ...card(physicalKind, "fnd-port-02d1-canonical-root", physicalSuit), rank: physicalRank, id: rootId };
  const effectiveCard = { ...physicalCard, kind: effectiveKind };
  const actorId = PORT01C_HOST_ID;
  const ids = [PORT01C_HOST_ID, "30000000-0000-4000-8000-000000000004",
    "30000000-0000-4000-8000-000000000005", "30000000-0000-4000-8000-000000000006"];
  const targetId = ["draw_two", "oath", "harvest", "lightning"].includes(effectKind) ? actorId : ids[targetSeat];
  const fixedCard = (kind, id, suit = "♠", rank = "A") => ({ ...card(kind, `fnd-port-02d1-${id}`, suit), rank,
    id: `30000000-0000-4000-8000-${id.padStart(12, "0")}` });
  const harvestCards = !zeroHarvest && effectKind === "harvest"
    ? [fixedCard("Attack", "81", "♠", "7"), fixedCard("Peach", "82", "♥", "3")] : [];
  const oldDeck = effectKind === "harvest" && zeroHarvest ? []
    : [...harvestCards, fixedCard("Dodge", "83", "♥", "2")];
  const nextDeck = effectKind === "harvest" ? oldDeck.slice(harvestCards.length) : oldDeck;
  const baseEffect = effectKind === "harvest"
    ? { kind: "harvest_target", pending: zeroHarvest ? null : { kind: "harvest", sourceId: actorId,
      actorId, remainingIds: [], revealed: harvestCards, revealEventId: "30000000-0000-4000-8000-000000000021",
      availableIds: harvestCards.map((candidate) => candidate.id), choices: [], resumePhase: "play",
      reason: "Choose a revealed card", heldCards: [effectiveCard] } }
    : { kind: effectKind, targetId, cardId: effectiveCard.id };
  const expectedDestination = destination ?? (effectKind === "lightning" ? "judgement"
    : effectKind === "harvest" && !zeroHarvest ? "held" : ["dismantle", "steal", "borrowed_sword"].includes(effectKind) ? "held" : "discard");
  const pendingJson = zeroHarvest || effectKind === "lightning" ? null : JSON.stringify({
    kind: "negation_window", windowId: "30000000-0000-4000-8000-000000000020", openedAt: 100,
    deadline: 30_100, startSeat: targetSeat,
    seatOrderPlayerIds: ids.slice(1),
    continuation: { kind: "negation", sourceId: actorId, remainingIds: [], negated: false,
      cardName: effectiveKind, effectTargetId: targetId, resumePhase: "play", effect: baseEffect,
      rootCardId: rootId, rootCardKind: effectiveKind,
      ...(["harvest", "dismantle", "steal", "borrowed_sword"].includes(effectKind) && !zeroHarvest ? { heldCards: [effectiveCard] } : {}) },
  });
  const actorEquipment = JSON.stringify({});
  const weapon = targetHasWeapon ? { weapon: fixedCard("BlueSteelSword", "85", "♠", "6") } : {};
  const players = ids.map((id, seat) => {
    const row = port01cPlayer(id, PORT01C_ROOM_ID, { name: `Player ${seat + 1}`,
      tokenHash: seat === 0 ? PORT01C_HOST_HASH : String(seat + 1).repeat(64), seat, controllerType: "human" });
    return { ...row, role: seat === 0 ? "Lord" : "Rebel", hero: seat === 0 ? actorHero : "xiahou-dun",
      hp: 4, max_hp: 4, hand_json: JSON.stringify(seat === 0 ? [physicalCard]
        : seat === targetSeat && targetHasCards ? [fixedCard("Peach", "84", "♥", "3")] : []),
      judgement_json: "[]", equipment_json: seat === targetSeat && targetHasWeapon ? JSON.stringify(weapon) : actorEquipment };
  });
  const room = { status: "playing", turn_seat: 0, turn_epoch: 1, phase: "play", pending_json: null,
    deck_json: JSON.stringify(oldDeck), discard_json: "[]", log_json: "[]", skill_state_json: "{}", causal_envelope_json: null };
  const snapshot = port01cSnapshot({ room: { ...room, host_player_id: actorId }, players });
  const nextDiscard = expectedDestination === "discard" ? [effectiveCard] : [];
  const nextJudgement = expectedDestination === "judgement" ? [effectiveCard] : [];
  const input = { kind: "w05_stratagem_root", effectKind, destination: expectedDestination,
    actorId, tokenHash: PORT01C_HOST_HASH, actionRevision: "fnd-port-02d1-fixed-root-plan",
    expectedTurnSeat: 0, expectedTurnEpoch: 1, expectedPhase: "play", expectedPendingJson: null,
    physicalCard, effectiveCard, targetId, observedAtMs: 100, phase: pendingJson ? "response" : "play",
    pendingJson, deckJson: JSON.stringify(nextDeck), discardJson: JSON.stringify(nextDiscard),
    logJson: JSON.stringify([`Player 1 played ${rootId}`]), skillStateJson: "{}", causalEnvelopeJson: null,
    handJson: "[]", judgementJson: JSON.stringify(nextJudgement), runtimeFence: null, retiredNegationRows: [] };
  const permit = { roomUuid: snapshot.room.id, sequence: 2, mutationId: `2:${"e".repeat(32)}`,
    intentDigest: "0".repeat(64), operationKind: "f1.w05.play" };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
  return { snapshot, permit, input };
}

test("FND-PORT-02D1 compiler rejects an out-of-range Steal target from the exact current roster", async () => {
  const { snapshot, permit, input } = await port02d1StratagemRootPlan();
  assert.equal(snapshot.room.phase, input.expectedPhase, "the root phase remains current");
  assert.equal(snapshot.room.turn_epoch, input.expectedTurnEpoch, "the turn epoch remains current");
  assert.equal(snapshot.players[input.expectedTurnSeat].id, input.actorId, "the actual current actor remains current");
  const result = await compileCanonicalPlan(snapshot, permit, input);
  assert.deepEqual(result, { kind: "blocked", reason: "stale_snapshot" },
    "a live but illegal out-of-range Steal target cannot produce a canonical write plan");
});

test("FND-PORT-02D1 compiler rejects a Dismantle target with no targetable cards", async () => {
  const { snapshot, permit, input } = await port02d1StratagemRootPlan({ effectKind: "dismantle", targetHasCards: false });
  assert.equal(snapshot.players.find((player) => player.id === input.targetId)?.alive, 1,
    "the Dismantle target remains alive and belongs to the exact room roster");
  assert.deepEqual(await compileCanonicalPlan(snapshot, permit, input),
    { kind: "blocked", reason: "stale_snapshot" },
    "a living target with no hand, equipment, or Judgement card cannot produce a Dismantle plan");
});

test("FND-PORT-02D1 compiler accepts fixed Oath, Duel, Borrowed Sword, Rations, converted, and Harvest roots", async () => {
  const scenarios = [
    { effectKind: "oath", physicalKind: "Oath", physicalSuit: "♥" },
    { effectKind: "duel", physicalKind: "Duel" },
    { effectKind: "borrowed_sword", physicalKind: "BorrowedSword", physicalSuit: "♣", physicalRank: "Q", targetHasWeapon: true },
    { effectKind: "rations_depleted", physicalKind: "RationsDepleted" },
    { effectKind: "overindulgence", physicalKind: "Overindulgence", physicalSuit: "♠", physicalRank: "6" },
    { effectKind: "overindulgence", physicalKind: "Attack", physicalSuit: "♦", physicalRank: "7", effectiveKind: "Overindulgence", actorHero: "daqiao" },
    { effectKind: "harvest", physicalKind: "BumperHarvest", physicalSuit: "♥", physicalRank: "3", zeroHarvest: true },
    { effectKind: "harvest", physicalKind: "BumperHarvest", physicalSuit: "♥", physicalRank: "3", zeroHarvest: false, destination: "held" },
    { effectKind: "lightning", physicalKind: "Lightning", destination: "judgement" },
  ];
  for (const scenario of scenarios) {
    const { snapshot, permit, input } = await port02d1CanonicalRootPlan(scenario);
    assert.ok(parseCanonicalOperationInput(input), `${scenario.effectKind}: the strict Worker parser accepts the fixed typed operation`);
    const compiled = await compileCanonicalPlan(snapshot, permit, input);
    assert.equal(compiled.kind, "plan", `${scenario.effectKind}${scenario.zeroHarvest ? " zero-card" : ""}${scenario.destination ? ` ${scenario.destination}` : ""}: the production compiler accepts the legal root and exact continuation${compiled.kind === "blocked" ? ` (${compiled.reason})` : ""}`);
    const statements = canonicalOperationStatements(compiled.plan.snapshot, compiled.plan.permit,
      compiled.plan.input, compiled.plan.presetJson);
    assert.equal(statements.filter((statement) => statement.sql.startsWith("UPDATE rooms SET phase")).length, 1,
      `${scenario.effectKind}: the typed root has one exact room-state CAS`);
    assert.equal(statements.filter((statement) => statement.sql.startsWith("UPDATE players SET hand_json")).length, 1,
      `${scenario.effectKind}: the physical payment is paired with one exact player-zone CAS`);
    const expectedDestination = scenario.destination ?? (scenario.effectKind === "lightning" ? "judgement"
      : scenario.effectKind === "harvest" && !scenario.zeroHarvest
        || ["dismantle", "steal", "borrowed_sword"].includes(scenario.effectKind) ? "held" : "discard");
    assert.equal(compiled.plan.input.destination, expectedDestination,
      `${scenario.effectKind}: the exact physical root destination is frozen in the compiled plan`);
  }
});

test("FND-PORT-02D1 compiler binds each root destination to its typed effect continuation", async () => {
  const observed = [];
  const lightning = await port02d1CanonicalRootPlan({
    effectKind: "lightning", physicalKind: "Lightning", destination: "discard",
  });
  lightning.input.phase = "response";
  lightning.input.pendingJson = JSON.stringify({ kind: "negation_window", windowId: "30000000-0000-4000-8000-000000000020",
    openedAt: 100, deadline: 30_100, startSeat: 1,
    seatOrderPlayerIds: lightning.snapshot.players.slice(1).map((player) => player.id),
    continuation: { kind: "negation", sourceId: lightning.input.actorId, remainingIds: [], negated: false,
      cardName: "Lightning", effectTargetId: lightning.input.targetId, resumePhase: "play",
      effect: { kind: "lightning", targetId: lightning.input.targetId, cardId: lightning.input.effectiveCard.id },
      rootCardId: lightning.input.effectiveCard.id, rootCardKind: "Lightning" },
  });
  lightning.permit.intentDigest = await canonicalIntentDigest(lightning.snapshot, lightning.permit, lightning.input);
  const lightningResult = await compileCanonicalPlan(lightning.snapshot, lightning.permit, lightning.input);
  observed.push(["lightning-negation-to-discard", lightningResult.kind]);

  const drawTwo = await port02d1CanonicalRootPlan({ effectKind: "draw_two", physicalKind: "DrawTwo", destination: "held" });
  const drawTwoPending = JSON.parse(drawTwo.input.pendingJson);
  drawTwoPending.continuation.heldCards = [drawTwo.input.effectiveCard];
  drawTwo.input.phase = "response";
  drawTwo.input.pendingJson = JSON.stringify(drawTwoPending);
  drawTwo.permit.intentDigest = await canonicalIntentDigest(drawTwo.snapshot, drawTwo.permit, drawTwo.input);
  const drawTwoResult = await compileCanonicalPlan(drawTwo.snapshot, drawTwo.permit, drawTwo.input);
  observed.push(["draw-two-held", drawTwoResult.kind]);

  const harvest = await port02d1CanonicalRootPlan({
    effectKind: "harvest", physicalKind: "BumperHarvest", physicalSuit: "♥", physicalRank: "3",
    actorHero: "huang-yueying", zeroHarvest: false, destination: "held",
  });
  const chooserIds = harvest.snapshot.players.map((player) => player.id);
  const installHarvestCultivationTrigger = async (scenario) => {
    const rootEventId = "30000000-0000-4000-8000-000000000021";
    const rootResolutionId = "30000000-0000-4000-8000-000000000022";
    scenario.input.phase = "response";
    scenario.input.deckJson = scenario.snapshot.room.deck_json;
    scenario.input.logJson = JSON.stringify([`@card:${JSON.stringify({
      id: rootEventId,
      player: scenario.snapshot.players[0].name,
      target: "All living players",
      card: scenario.input.effectiveCard,
      action: "play",
      presentation: true,
      resolutionId: rootResolutionId,
      bumperHarvestRoot: { semantics: "PROVEN", sourceId: scenario.input.actorId,
        cardId: scenario.input.effectiveCard.id },
    })}`]);
    scenario.input.pendingJson = JSON.stringify({ kind: "trigger", actorId: scenario.input.actorId,
      event: "stratagem_used", reason: "The actor may use Cultivation.", deadline: 30_100,
      continuation: { kind: "stratagem_used_event", sourceId: scenario.input.actorId,
        physicalCardId: scenario.input.physicalCard.id, physicalCardWasDiscarded: false,
        effectiveCard: scenario.input.effectiveCard, targetName: "all living players", effectTargetId: scenario.input.actorId,
        effect: { kind: "harvest", chooserIds, rootEventId, rootResolutionId,
          rootCardId: scenario.input.effectiveCard.id },
        resume: "direct", resumePhase: "play" },
    });
    scenario.permit.intentDigest = await canonicalIntentDigest(scenario.snapshot, scenario.permit, scenario.input);
  };
  await installHarvestCultivationTrigger(harvest);
  const triggerHeld = await compileCanonicalPlan(harvest.snapshot, harvest.permit, harvest.input);
  observed.push(["harvest-trigger-held", triggerHeld.kind]);

  const nonCultivationHarvest = await port02d1CanonicalRootPlan({
    effectKind: "harvest", physicalKind: "BumperHarvest", physicalSuit: "♥", physicalRank: "3",
    actorHero: "cao-cao", zeroHarvest: false, destination: "held",
  });
  await installHarvestCultivationTrigger(nonCultivationHarvest);
  const nonCultivationTriggerHeld = await compileCanonicalPlan(nonCultivationHarvest.snapshot,
    nonCultivationHarvest.permit, nonCultivationHarvest.input);
  observed.push(["non-cultivation-harvest-trigger-held", nonCultivationTriggerHeld.kind]);

  const mismatchedHarvest = await port02d1CanonicalRootPlan({
    effectKind: "harvest", physicalKind: "BumperHarvest", physicalSuit: "♥", physicalRank: "3",
    actorHero: "huang-yueying", zeroHarvest: false, destination: "held",
  });
  await installHarvestCultivationTrigger(mismatchedHarvest);
  const mismatchedHarvestPending = JSON.parse(mismatchedHarvest.input.pendingJson);
  mismatchedHarvestPending.continuation.effect.rootCardId = "30000000-0000-4000-8000-000000000098";
  mismatchedHarvest.input.pendingJson = JSON.stringify(mismatchedHarvestPending);
  mismatchedHarvest.permit.intentDigest = await canonicalIntentDigest(mismatchedHarvest.snapshot,
    mismatchedHarvest.permit, mismatchedHarvest.input);
  const mismatchedHarvestTriggerHeld = await compileCanonicalPlan(mismatchedHarvest.snapshot,
    mismatchedHarvest.permit, mismatchedHarvest.input);
  observed.push(["harvest-mismatched-root-trigger-held", mismatchedHarvestTriggerHeld.kind]);

  const missingHarvestRootEvent = await port02d1CanonicalRootPlan({
    effectKind: "harvest", physicalKind: "BumperHarvest", physicalSuit: "♥", physicalRank: "3",
    actorHero: "huang-yueying", zeroHarvest: false, destination: "held",
  });
  await installHarvestCultivationTrigger(missingHarvestRootEvent);
  const missingHarvestRootPending = JSON.parse(missingHarvestRootEvent.input.pendingJson);
  missingHarvestRootPending.continuation.effect.rootEventId = "30000000-0000-4000-8000-000000000097";
  missingHarvestRootEvent.input.pendingJson = JSON.stringify(missingHarvestRootPending);
  missingHarvestRootEvent.permit.intentDigest = await canonicalIntentDigest(missingHarvestRootEvent.snapshot,
    missingHarvestRootEvent.permit, missingHarvestRootEvent.input);
  const missingHarvestRootResult = await compileCanonicalPlan(missingHarvestRootEvent.snapshot,
    missingHarvestRootEvent.permit, missingHarvestRootEvent.input);
  observed.push(["harvest-trigger-with-unmatched-root-event", missingHarvestRootResult.kind]);

  const lightningTrigger = await port02d1CanonicalRootPlan({
    effectKind: "lightning", physicalKind: "Lightning", actorHero: "huang-yueying", destination: "held",
  });
  const installCultivationTrigger = (scenario) => {
    scenario.input.phase = "response";
    scenario.input.pendingJson = JSON.stringify({ kind: "trigger", actorId: scenario.input.actorId,
      event: "stratagem_used", reason: "The actor may use Cultivation.", deadline: 30_100,
      continuation: { kind: "stratagem_used_event", sourceId: scenario.input.actorId,
        physicalCardId: scenario.input.physicalCard.id, physicalCardWasDiscarded: false,
        effectiveCard: scenario.input.effectiveCard, targetName: "Player 1", effectTargetId: scenario.input.targetId,
        effect: { kind: "lightning", targetId: scenario.input.targetId, cardId: scenario.input.effectiveCard.id },
        resume: "direct", resumePhase: "play" },
    });
  };
  installCultivationTrigger(lightningTrigger);
  lightningTrigger.permit.intentDigest = await canonicalIntentDigest(lightningTrigger.snapshot, lightningTrigger.permit, lightningTrigger.input);
  const lightningCultivation = await compileCanonicalPlan(lightningTrigger.snapshot, lightningTrigger.permit, lightningTrigger.input);
  observed.push(["lightning-cultivation-trigger", lightningCultivation.kind]);

  const mismatchedTrigger = await port02d1CanonicalRootPlan({
    effectKind: "lightning", physicalKind: "Lightning", actorHero: "huang-yueying", destination: "held",
  });
  installCultivationTrigger(mismatchedTrigger);
  const mismatched = JSON.parse(mismatchedTrigger.input.pendingJson);
  mismatched.continuation.physicalCardId = "30000000-0000-4000-8000-000000000098";
  mismatchedTrigger.input.pendingJson = JSON.stringify(mismatched);
  mismatchedTrigger.permit.intentDigest = await canonicalIntentDigest(mismatchedTrigger.snapshot, mismatchedTrigger.permit, mismatchedTrigger.input);
  const mismatchedResult = await compileCanonicalPlan(mismatchedTrigger.snapshot, mismatchedTrigger.permit, mismatchedTrigger.input);
  observed.push(["lightning-mismatched-trigger", mismatchedResult.kind]);

  const discardedLightningTrigger = await port02d1CanonicalRootPlan({
    effectKind: "lightning", physicalKind: "Lightning", actorHero: "huang-yueying", destination: "discard",
  });
  installCultivationTrigger(discardedLightningTrigger);
  const discardedPending = JSON.parse(discardedLightningTrigger.input.pendingJson);
  discardedPending.continuation.physicalCardWasDiscarded = true;
  discardedLightningTrigger.input.pendingJson = JSON.stringify(discardedPending);
  discardedLightningTrigger.permit.intentDigest = await canonicalIntentDigest(discardedLightningTrigger.snapshot,
    discardedLightningTrigger.permit, discardedLightningTrigger.input);
  const discardedResult = await compileCanonicalPlan(discardedLightningTrigger.snapshot,
    discardedLightningTrigger.permit, discardedLightningTrigger.input);
  observed.push(["lightning-trigger-duplicates-held-root-in-discard", discardedResult.kind]);

  const existingLightning = await port02d1CanonicalRootPlan({
    effectKind: "lightning", physicalKind: "Lightning", actorHero: "huang-yueying", destination: "held",
  });
  installCultivationTrigger(existingLightning);
  const previousJudgement = JSON.stringify([{ id: "30000000-0000-4000-8000-000000000096",
    kind: "Lightning", suit: "♥", rank: "Q" }]);
  existingLightning.snapshot.players[0].judgement_json = previousJudgement;
  existingLightning.input.judgementJson = previousJudgement;
  existingLightning.permit.intentDigest = await canonicalIntentDigest(existingLightning.snapshot,
    existingLightning.permit, existingLightning.input);
  observed.push(["lightning-trigger-with-existing-judgement-root", (await compileCanonicalPlan(existingLightning.snapshot,
    existingLightning.permit, existingLightning.input)).kind]);

  const harvestWithoutChoice = await port02d1CanonicalRootPlan({
    effectKind: "harvest", physicalKind: "BumperHarvest", physicalSuit: "♥", physicalRank: "3",
    zeroHarvest: true, destination: "discard",
  });
  const availableCard = { id: "30000000-0000-4000-8000-000000000097", kind: "Dodge", suit: "♦", rank: "6" };
  harvestWithoutChoice.snapshot.room.deck_json = JSON.stringify([availableCard]);
  harvestWithoutChoice.input.deckJson = JSON.stringify([availableCard]);
  harvestWithoutChoice.permit.intentDigest = await canonicalIntentDigest(harvestWithoutChoice.snapshot,
    harvestWithoutChoice.permit, harvestWithoutChoice.input);
  const falseNoChoice = await compileCanonicalPlan(harvestWithoutChoice.snapshot, harvestWithoutChoice.permit, harvestWithoutChoice.input);
  observed.push(["harvest-discard-with-drawable-card", falseNoChoice.kind]);

  assert.deepEqual(observed, [["lightning-negation-to-discard", "blocked"], ["draw-two-held", "blocked"],
    ["harvest-trigger-held", "plan"], ["non-cultivation-harvest-trigger-held", "blocked"],
    ["harvest-mismatched-root-trigger-held", "blocked"], ["harvest-trigger-with-unmatched-root-event", "blocked"],
    ["lightning-cultivation-trigger", "plan"], ["lightning-mismatched-trigger", "blocked"],
    ["lightning-trigger-duplicates-held-root-in-discard", "blocked"],
    ["lightning-trigger-with-existing-judgement-root", "blocked"],
    ["harvest-discard-with-drawable-card", "blocked"]],
  "the compiler binds each root destination to its effect and preserves only the exact typed Cultivation exception");
});

test("FND-PORT-02D1 compiler rejects malformed per-kind Cultivation effects", async () => {
  const scenarios = [
    { label: "DrawTwo card identity", root: { effectKind: "draw_two", physicalKind: "DrawTwo", actorHero: "huang-yueying", destination: "discard" },
      effect: (input) => ({ kind: "draw_two", cardId: "30000000-0000-4000-8000-000000000098" }) },
    { label: "Borrowed Sword target", root: { effectKind: "borrowed_sword", physicalKind: "BorrowedSword", actorHero: "huang-yueying", targetHasWeapon: true, destination: "discard" },
      effect: (input) => ({ kind: "borrowed_sword", targetId: input.actorId }) },
    { label: "Duel nested actor and target", root: { effectKind: "duel", physicalKind: "Duel", actorHero: "huang-yueying", destination: "discard" },
      effect: (input) => ({ kind: "duel", pending: { kind: "response", actorId: input.actorId,
        requirement: { kind: "attack", sourceId: input.actorId, actorId: input.actorId, context: "duel" },
        reason: "Respond to Duel", deadline: 30_100,
        continuation: { kind: "duel", sourceId: input.actorId, targetId: input.actorId,
          opponentId: input.actorId, resumePhase: "play", attackResponseCount: 0,
          requiredAttackCount: 1, damageCards: [input.effectiveCard] } } }) },
    { label: "Group nested actor and target", root: { effectKind: "group", physicalKind: "BarbarianInvasion", actorHero: "huang-yueying", destination: "held" },
      effect: (input) => ({ kind: "group", pending: { kind: "response", actorId: input.actorId,
        requirement: { kind: "attack", sourceId: input.actorId, actorId: input.actorId, context: "barbarian_invasion" },
        reason: "Respond to Barbarian Invasion", deadline: 30_100,
        continuation: { kind: "group", cardKind: "BarbarianInvasion", sourceId: input.actorId,
          remainingIds: [], requiredKind: "Attack", resumePhase: "play",
          heldCards: [input.effectiveCard], damageCards: [input.effectiveCard],
          sequenceStartCardId: input.effectiveCard.id } } }) },
  ];
  const observed = [];
  for (const scenario of scenarios) {
    const { snapshot, permit, input } = await port02d1CanonicalRootPlan(scenario.root);
    const resume = ["group", "harvest", "lightning"].includes(input.effectKind) ? "direct" : "negation";
    input.phase = "response";
    input.pendingJson = JSON.stringify({ kind: "trigger", actorId: input.actorId, event: "stratagem_used",
      reason: "The actor may use Cultivation.", deadline: 30_100,
      continuation: { kind: "stratagem_used_event", sourceId: input.actorId,
        physicalCardId: input.physicalCard.id, physicalCardWasDiscarded: false,
        effectiveCard: input.effectiveCard, targetName: "Player 1", effectTargetId: input.targetId,
        effect: scenario.effect(input), resume, resumePhase: "play" } });
    permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
    observed.push([scenario.label, (await compileCanonicalPlan(snapshot, permit, input)).kind]);
  }
  assert.deepEqual(observed, scenarios.map(({ label }) => [label, "blocked"]),
    "the paid trigger must bind card identity, selected target, and nested Duel/Group decisions to the real root and current players");

  for (const nested of [
    { effectKind: "duel", physicalKind: "Duel", destination: "discard" },
    { effectKind: "group", physicalKind: "BarbarianInvasion", destination: "held" },
  ]) {
    const { snapshot, permit, input } = await port02d1CanonicalRootPlan({ ...nested, actorHero: "huang-yueying" });
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    const targets = snapshot.players.filter((player) => player.id !== input.actorId).sort((left, right) => left.seat - right.seat);
    const target = targets.find((player) => player.id === input.targetId);
    const rootEventId = "30000000-0000-4000-8000-000000000031";
    const rootResolutionId = "30000000-0000-4000-8000-000000000032";
    const interactionId = "30000000-0000-4000-8000-000000000033";
    const frameId = "30000000-0000-4000-8000-000000000034";
    const stage = nested.effectKind === "duel" ? "DUEL_EXCHANGE" : "GROUP_RESOLUTION";
    const effectName = nested.effectKind === "duel" ? "duel" : input.effectiveCard.kind;
    const originalTargetIds = nested.effectKind === "duel" ? [input.targetId, actor.id] : targets.map((player) => player.id);
    const currentTargetIds = nested.effectKind === "duel" ? [input.targetId, actor.id] : [input.targetId];
    const causal = { interactionId, frameId };
    input.causalEnvelopeJson = JSON.stringify({ version: 1, interactionId, frames: [{ frameId, parentFrameId: null,
      stage, origin: { originSourceId: actor.id, originEffect: effectName, originalTargetIds },
      current: { currentSourceId: actor.id, currentEffect: effectName, currentTargetIds,
        resolvingPlayerId: input.targetId } }], activeFrameId: frameId,
      checkpoint: { checkpointId: "30000000-0000-4000-8000-000000000035", frameId, stage }, presentationRevision: 0 });
    input.logJson = JSON.stringify([`@card:${JSON.stringify({ id: rootEventId, player: actor.name,
      target: nested.effectKind === "duel" ? target.name : "All other players", card: input.effectiveCard,
      action: "play", presentation: true, resolutionId: rootResolutionId })}`]);
    let effect;
    if (nested.effectKind === "duel") {
      effect = { kind: "duel", pending: { kind: "response", actorId: input.targetId, causal,
        requirement: { kind: "attack", sourceId: actor.id, actorId: input.targetId, count: 1, context: "duel" },
        reason: "Respond to Duel: select Attack or take 1 damage", deadline: 30_100, readyAfterEventId: rootEventId,
        continuation: { kind: "duel", sourceId: actor.id, targetId: input.targetId, opponentId: actor.id,
          resumePhase: "play", causal, attackResponseCount: 0, rootEventId, requiredAttackCount: 1,
          damageCards: [input.effectiveCard] } } };
    } else {
      const requiredKind = "Attack";
      const participantProgress = { version: 1, interactionId, groupFrameId: frameId, resolutionSemantics: "GROUP",
        participants: targets.map((player, index) => ({ playerId: player.id, status: index === 0 ? "CURRENT" : "PENDING" })) };
      effect = { kind: "group", pending: { kind: "response", actorId: input.targetId, causal,
        requirement: { kind: "attack", sourceId: actor.id, actorId: input.targetId, context: "barbarian_invasion" },
        reason: "Respond to Barbarian Invasion: select Attack or take 1 damage", deadline: 30_100,
        resolutionId: rootResolutionId, readyAfterEventId: rootEventId,
        continuation: { kind: "group", cardKind: "BarbarianInvasion", sourceId: actor.id,
          remainingIds: targets.slice(1).map((player) => player.id), requiredKind, resumePhase: "play",
          heldCards: [input.effectiveCard], damageCards: [input.effectiveCard], causal,
          sequenceStartCardId: input.effectiveCard.id, rootEventId, resolutionId: rootResolutionId, participantProgress } } };
    }
    input.phase = "response";
    input.pendingJson = JSON.stringify({ kind: "trigger", actorId: input.actorId, event: "stratagem_used",
      reason: "The actor may use Cultivation.", deadline: 30_100,
      continuation: { kind: "stratagem_used_event", sourceId: input.actorId,
        physicalCardId: input.physicalCard.id, physicalCardWasDiscarded: nested.effectKind !== "group",
        effectiveCard: input.effectiveCard, targetName: nested.effectKind === "duel" ? target.name : "all other players",
        effectTargetId: input.targetId, effect, resume: nested.effectKind === "group" ? "direct" : "negation",
        resumePhase: "play" } });
    permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
    assert.equal((await compileCanonicalPlan(snapshot, permit, input)).kind, "plan",
      `${nested.effectKind}: the exact nested continuation generated for the current snapshot remains valid`);
    const forged = JSON.parse(input.pendingJson);
    if (nested.effectKind === "duel") forged.continuation.effect.pending.continuation.targetId = actor.id;
    else forged.continuation.effect.pending.continuation.remainingIds[0] = actor.id;
    input.pendingJson = JSON.stringify(forged);
    permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
    assert.equal((await compileCanonicalPlan(snapshot, permit, input)).kind, "blocked",
      `${nested.effectKind}: a nested target/order detached from the exact current player set is rejected`);
  }
});

test("FND-PORT-02D1 compiler rejects a phantom held Harvest root when no cards are drawable", async () => {
  const { snapshot, permit, input } = await port02d1CanonicalRootPlan({
    effectKind: "harvest", physicalKind: "BumperHarvest", physicalSuit: "♥", physicalRank: "3",
    zeroHarvest: true, destination: "held",
  });
  input.phase = "response";
  input.pendingJson = JSON.stringify({ kind: "negation_window", windowId: "30000000-0000-4000-8000-000000000020",
    openedAt: 100, deadline: 30_100, startSeat: 0,
    seatOrderPlayerIds: snapshot.players.slice(1).map((player) => player.id),
    continuation: { kind: "negation", sourceId: input.actorId, remainingIds: [], negated: false,
      cardName: "BumperHarvest", effectTargetId: input.actorId, resumePhase: "play",
      effect: { kind: "harvest_target", pending: { kind: "harvest", sourceId: input.actorId,
        actorId: input.actorId, remainingIds: [], revealed: [], availableIds: [], choices: [],
        resumePhase: "play", reason: "Choose a revealed card", heldCards: [input.effectiveCard] } },
      rootCardId: input.effectiveCard.id, rootCardKind: input.effectiveCard.kind, heldCards: [input.effectiveCard] },
  });
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, input);
  assert.ok(parseCanonicalOperationInput(input), "the empty Harvest continuation remains syntactically typed");
  assert.deepEqual(await compileCanonicalPlan(snapshot, permit, input), { kind: "blocked", reason: "stale_snapshot" },
    "without a drawable card, the paid Harvest root must be discarded rather than held for a phantom choice");
});

test("FND-PORT-02D1 DO recognizes the existing Harvest participant-progress root identity", () => {
  const actorId = PORT01C_HOST_ID;
  const root = { ...card("BumperHarvest", "fnd-port-02d1-do-harvest", "♥"), id: "30000000-0000-4000-8000-000000000091", rank: "3" };
  const rootEventId = "30000000-0000-4000-8000-000000000092";
  const rootResolutionId = "30000000-0000-4000-8000-000000000093";
  const pending = { kind: "negation_window", continuation: { kind: "negation", sourceId: actorId,
    effectTargetId: actorId, rootCardId: root.id, rootCardKind: root.kind, rootEventId, rootResolutionId,
    heldCards: [root], effect: { kind: "harvest_target", pending: { kind: "harvest", sourceId: actorId,
      actorId, remainingIds: [], revealed: [card("Attack", "fnd-port-02d1-do-revealed")], availableIds: [], choices: [],
      resumePhase: "play", reason: "Choose a revealed card", heldCards: [root],
      participantProgress: { version: 2, interactionId: "30000000-0000-4000-8000-000000000095",
        rootFrameId: "30000000-0000-4000-8000-000000000096", rootEventId, rootResolutionId, rootCardId: root.id,
        currentParticipantId: actorId, participants: [{ playerId: actorId, status: "CURRENT" }] },
    } } } };
  const snapshot = port01cSnapshot({ room: { status: "playing", turn_seat: 0, turn_epoch: 1,
    phase: "response", pending_json: JSON.stringify(pending) } });
  assert.equal(hasCanonicalW05Snapshot(snapshot), true,
    "the DO accepts the actual Harvest shape, where root identity is carried by participantProgress rather than a top-level Harvest field");
  const mismatchedProgress = structuredClone(snapshot);
  const decoded = JSON.parse(mismatchedProgress.room.pending_json);
  decoded.continuation.effect.pending.participantProgress.rootCardId = "30000000-0000-4000-8000-000000000094";
  mismatchedProgress.room.pending_json = JSON.stringify(decoded);
  assert.equal(hasCanonicalW05Snapshot(mismatchedProgress), false,
    "the DO rejects a Harvest continuation whose existing progress root differs from the paid held card");
});

test("FND-PORT-02D1 compiles only the exact retired Negation tuples before opening a fresh window", async () => {
  const oldWindowId = "30000000-0000-4000-8000-000000000019";
  const retiredNegationRows = [{ table_kind: "negation", room_id: PORT01C_ROOM_ID,
    window_id: oldWindowId, player_id: PORT01C_HOST_ID, submission_json: '{"kind":"pass"}', created_at: 123 }];
  const baseline = await port02d1StratagemRootPlan({ targetSeat: 1 });
  assert.equal((await compileCanonicalPlan(baseline.snapshot, baseline.permit, baseline.input)).kind, "plan",
    "the compiler fixture represents an otherwise legal protected root before adding retired N rows");
  assert.ok(parseCanonicalOperationInput(baseline.input), "the Worker accepts the fixed root with an empty retired-row list");
  const { snapshot, permit, input } = await port02d1StratagemRootPlan({ targetSeat: 1, retiredNegationRows });
  assert.ok(parseCanonicalOperationInput(input), "the Worker accepts the fixed typed exact retired-row payload");
  assert.equal(parseCanonicalOperationInput({ ...input, retiredNegationRows: [{ ...retiredNegationRows[0], extra: true }] }), null,
    "the Worker rejects retired-row tuples with extra caller-controlled fields");
  assert.equal(parseCanonicalOperationInput({ ...input,
    retiredNegationRows: Array.from({ length: 7 }, (_, index) => ({ ...retiredNegationRows[0],
      player_id: `30000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}` })) }), null,
  "the Worker rejects more than one legal room roster of retired private rows");
  const result = await compileCanonicalPlan(snapshot, permit, input);
  assert.equal(result.kind, "plan", `a coherent exact stale N row can be retired as the new root opens (${result.kind}${result.kind === "blocked" ? `:${result.reason}` : ""})`);
  const statements = canonicalOperationStatements(result.plan.snapshot, result.plan.permit, result.plan.input, result.plan.presetJson);
  const deletes = statements.filter((statement) => statement.sql.includes("DELETE FROM negation_window_submissions"));
  assert.equal(deletes.length, 1, "one exact stale tuple produces one N delete");
  assert.deepEqual(deletes[0].values.slice(0, 5),
    [PORT01C_ROOM_ID, oldWindowId, PORT01C_HOST_ID, '{"kind":"pass"}', 123],
    "the delete binds the exact room, retired window, participant, private submission bytes, and timestamp");
  assert.equal(input.pendingJson.includes(oldWindowId), false, "the replacement Negation window has a fresh identity");
  assert.match(deletes[0].sql, /submission_json IS \?4 AND created_at IS \?5/,
    "the delete compares every persisted private tuple field, including exact bytes and time");
  assert.match(deletes[0].sql, /canonical_game_scope/,
    "the trigger-authorized delete is fenced by the winning canonical room scope");
  const roomWrite = statements.findIndex((statement) => statement.sql.startsWith("UPDATE rooms SET phase"));
  const exactDelete = statements.indexOf(deletes[0]);
  const playerWrite = statements.findIndex((statement) => statement.sql.startsWith("UPDATE players SET hand_json"));
  assert.ok(roomWrite >= 0 && roomWrite < exactDelete && exactDelete < playerWrite,
    "the exact row is deleted only after the room CAS and before the paired player patch");

  const reusedWindow = await port02d1StratagemRootPlan({ targetSeat: 1, retiredNegationRows, pendingWindowId: oldWindowId });
  assert.deepEqual(await compileCanonicalPlan(reusedWindow.snapshot, reusedWindow.permit, reusedWindow.input),
    { kind: "blocked", reason: "stale_snapshot" }, "a retired Negation window ID cannot be reused");
  const changedTuple = await port02d1StratagemRootPlan({ targetSeat: 1,
    retiredNegationRows, suppliedRetiredNegationRows: [{ ...retiredNegationRows[0], created_at: 124 }],
  });
  assert.deepEqual(await compileCanonicalPlan(changedTuple.snapshot, changedTuple.permit, changedTuple.input),
    { kind: "blocked", reason: "stale_snapshot" }, "a tuple not matching the coherent retired-row snapshot is rejected");
});

test("FND-PORT-02B compiler accepts zero, partial, skipped, and reshuffled draw outcomes", async () => {
  const handWriteCount = (result) => canonicalOperationStatements(result.plan.snapshot, result.plan.permit,
    result.plan.input, result.plan.presetJson).filter((statement) => statement.sql.startsWith("UPDATE players SET hand_json")).length;

  const empty = await port02bDrawPlan();
  assert.equal(empty.kind, "plan", "an exhausted deck and discard still commit the Draw Phase transition");
  assert.equal(handWriteCount(empty), 0, "a zero-card draw commits no redundant private-hand write");

  const remaining = card("Dodge", "w04-shortage-remaining");
  const partial = await port02bDrawPlan({ oldDeck: [remaining], deck: [], drawnCards: [remaining],
    playerChanges: [{ playerId: PORT01C_HOST_ID, handJson: JSON.stringify([remaining]) }] });
  assert.equal(partial.kind, "plan", "a short physical pool transfers only the one card that exists");
  assert.equal(handWriteCount(partial), 1, "a partial result has exactly one required private-hand write");

  const skipped = await port02bDrawPlan({ resumePhase: "draw-skip-draw" });
  assert.equal(skipped.kind, "plan", "a Draw Phase skipped by the established rule advances without a player write");
  assert.equal(handWriteCount(skipped), 0, "a skipped draw has no private-hand mutation");

  const recycled = [card("Dodge", "w04-reshuffle-a"), card("Peach", "w04-reshuffle-b")];
  const reshuffle = await port02bDrawPlan({ oldDiscard: recycled, discard: [], drawnCards: recycled,
    playerChanges: [{ playerId: PORT01C_HOST_ID, handJson: JSON.stringify(recycled) }] });
  assert.equal(reshuffle.kind, "plan", "a reshuffle can draw physical cards from discard with exact zone conservation");
  assert.equal(handWriteCount(reshuffle), 1, "the physical reshuffle result is written to the private hand once");

  const { snapshot } = port02bDrawSnapshot({ phase: "resolving" });
  const turnStart = { kind: "w04_transition", transition: "turn_start", actorId: PORT01C_HOST_ID,
    tokenHash: PORT01C_HOST_HASH, expectedTurnSeat: 0, expectedTurnEpoch: 1, expectedPhase: "resolving",
    expectedPendingJson: null, expectedDeckJson: "[]", expectedDiscardJson: "[]", expectedLogJson: "[]",
    expectedSkillStateJson: "{}", expectedCausalEnvelopeJson: null, resumePhase: "draw", additionalCards: 0,
    drawModifier: null, turnSeat: 0, turnEpochIncrement: 1, turnStartPublicSequence: 1, phase: "draw",
    pendingJson: null, deck: [], discard: [], log: ["Turn begins."], skillStateJson: "{}",
    playerChanges: [], drawnCards: [], transfers: [], runtimeFence: null };
  const permit = { roomUuid: snapshot.room.id, sequence: 2, mutationId: `2:${"f".repeat(32)}`,
    intentDigest: "0".repeat(64), operationKind: "f1.w04.transition" };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, turnStart);
  const turnStartPlan = await compileCanonicalPlan(snapshot, permit, turnStart);
  assert.equal(turnStartPlan.kind, "plan", "the fenced turn-start transition is accepted by the canonical compiler");
  const turnStartStatements = canonicalOperationStatements(turnStartPlan.plan.snapshot, turnStartPlan.plan.permit,
    turnStartPlan.plan.input, turnStartPlan.plan.presetJson);
  const turnStartRoomUpdate = turnStartStatements.find((statement) => statement.sql.includes("turn_epoch = turn_epoch + ?8"));
  assert.equal(turnStartRoomUpdate?.values[7], 1, "the canonical room write advances exactly one turn epoch");
});

test("FND-PORT-02B compiler rejects a stale expected turn epoch while Draw remains current without mutation", async () => {
  const { snapshot, permit, input } = await port02bDrawFixture({ expectedTurnEpoch: 0 });
  assert.equal(snapshot.room.phase, "draw", "the current room is still in Draw Phase");
  assert.equal(snapshot.room.turn_epoch, 1, "the current room keeps its live turn epoch");
  assert.equal(input.expectedPhase, snapshot.room.phase, "the expected phase still matches the live Draw Phase");
  assert.equal(input.expectedTurnEpoch, snapshot.room.turn_epoch - 1, "only the expected turn epoch is stale");
  assert.equal(input.expectedTurnSeat, snapshot.room.turn_seat, "the expected actor seat remains current");
  assert.equal(input.expectedPendingJson, snapshot.room.pending_json, "the pending fence remains current");
  assert.equal(input.expectedDeckJson, snapshot.room.deck_json, "the physical draw pile fence remains current");
  assert.equal(input.expectedDiscardJson, snapshot.room.discard_json, "the discard pile fence remains current");

  const before = {
    deck: snapshot.room.deck_json,
    discard: snapshot.room.discard_json,
    hand: snapshot.players[0].hand_json,
    control: structuredClone(snapshot.protocol.control),
    permit: structuredClone(permit),
  };
  const result = await compileCanonicalPlan(snapshot, permit, input);

  assert.deepEqual(result, { kind: "blocked", reason: "stale_snapshot" },
    "a stale turn epoch is rejected before a canonical W04 plan can be emitted");
  assert.equal("plan" in result, false, "rejection emits no card, permit, or control-write statements");
  assert.equal(snapshot.room.deck_json, before.deck, "rejection does not move a physical card from the deck");
  assert.equal(snapshot.room.discard_json, before.discard, "rejection does not move a physical card from discard");
  assert.equal(snapshot.players[0].hand_json, before.hand, "rejection does not change the actor's private hand");
  assert.deepEqual(snapshot.protocol.control, before.control,
    "rejection does not change scheduling/projection revisions, reservation, seal, or ACK watermarks");
  assert.deepEqual(permit, before.permit, "rejection does not change the permit receipt or state");
});

test("FND-PORT-01C compiler rejects Bot add when a non-Bot owns the requestId", async () => {
  const host = port01cPlayer(PORT01C_HOST_ID, PORT01C_ROOM_ID, { name: "Host", tokenHash: PORT01C_HOST_HASH,
    seat: 0, controllerType: "human" });
  const collisionOwner = port01cPlayer("30000000-0000-4000-8000-000000000005", PORT01C_ROOM_ID, {
    name: "Human", tokenHash: "c".repeat(64), seat: 1, controllerType: "human", requestId: PORT01C_REQUEST_ID });
  const snapshot = port01cSnapshot({ players: [host, collisionOwner] });
  const input = port01cAddInput(snapshot);
  const permit = await port01cPermit(snapshot, input);
  const result = await compileCanonicalPlan(snapshot, permit, input);
  assert.deepEqual(result, { kind: "blocked", reason: "stale_snapshot" },
    "a non-Bot requestId collision is rejected before a Bot permit can compile");

  const cleanSnapshot = port01cAddSnapshot();
  const cleanInput = port01cAddInput(cleanSnapshot);
  const cleanPermit = await port01cPermit(cleanSnapshot, cleanInput);
  const add = canonicalOperationStatements(cleanSnapshot, cleanPermit, cleanInput, "null")
    .find((statement) => statement.sql.includes("INSERT INTO players(id, room_id, name, token_hash, seat, ready, connected_at"));
  assert.ok(add, "the fixed add compiler emits its guarded player insert");
  assert.match(add.sql, /NOT EXISTS\(SELECT 1 FROM players WHERE room_id = r\.id AND controller_request_id = \?6\)/,
    "the D1 insert rechecks requestId uniqueness in the mutation batch");
  assert.equal(add.values[5], cleanInput.requestId, "the insert guard binds the requested identifier");
});

test("FND-PORT-01C compiler refuses Bot removal for H/N references and current Work or scheduler leases", async () => {
  const submissionCases = [
    { table_kind: "shared", room_id: PORT01C_ROOM_ID, window_id: "window-shared", player_id: PORT01C_BOT_ID,
      submission_json: "{}", created_at: 1 },
    { table_kind: "shared", room_id: "30000000-0000-4000-8000-000000000011", window_id: "window-shared-cross",
      player_id: PORT01C_BOT_ID, submission_json: "{}", created_at: 1 },
    { table_kind: "negation", room_id: PORT01C_ROOM_ID, window_id: "window-negation", player_id: PORT01C_BOT_ID,
      submission_json: "{}", created_at: 1 },
    { table_kind: "negation", room_id: "30000000-0000-4000-8000-000000000011", window_id: "window-negation-cross",
      player_id: PORT01C_BOT_ID, submission_json: "{}", created_at: 1 },
  ];
  const blockers = [
    ...submissionCases.map((submission) => ({ submissions: [submission] })),
    { work: [{ decision_id: "decision", room_id: PORT01C_ROOM_ID, bot_id: PORT01C_BOT_ID,
      action_revision: "revision", status: "running", attempts: 1, available_at: 1, lease_token: "lease",
      lease_until: 500, budget_reserved: 1, error_code: null, created_at: 1, updated_at: 1 }] },
    { scheduler: { room_id: PORT01C_ROOM_ID, lease_token: "scheduler-lease", lease_until: 500,
      actions_reserved: 1, created_at: 1, updated_at: 1 } },
  ];
  for (const blocker of blockers) {
    const snapshot = port01cSnapshot(blocker);
    const input = port01cRemoveInput();
    const permit = await port01cPermit(snapshot, input);
    const result = await compileCanonicalPlan(snapshot, permit, input);
    assert.deepEqual(result, { kind: "blocked", reason: "stale_snapshot" },
      "a referenced target or room with existing Bot work/lease is refused");
  }

  const snapshot = port01cSnapshot();
  const input = port01cRemoveInput();
  const permit = await port01cPermit(snapshot, input);
  const statements = canonicalOperationStatements(snapshot, permit, input, "null");
  const deleteStatement = statements.find((statement) => statement.sql.startsWith("DELETE FROM players WHERE id = ?1"));
  assert.ok(deleteStatement, "the fixed removal compiler emits its guarded delete");
  assert.equal(deleteStatement.values[0], PORT01C_BOT_ID, "both submission checks target the removed Bot ID");
  assert.match(deleteStatement.sql, /NOT EXISTS\(SELECT 1 FROM shared_response_window_submissions WHERE player_id = \?1\)/,
    "shared-response references are checked globally by player ID, including cross-room references");
  assert.match(deleteStatement.sql, /NOT EXISTS\(SELECT 1 FROM negation_window_submissions WHERE player_id = \?1\)/,
    "negation references are checked globally by player ID, including cross-room references");
  const scopeGuard = statements.find((statement) => statement.sql.includes("NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)"));
  assert.ok(scopeGuard?.sql.includes("NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)"),
    "the remove scope fences any room Work and scheduler row, including active leases");
});

test("FND-PORT-01C compiler fences stale host, room, control and permit data captured before mutation", async () => {
  const snapshot = port01cAddSnapshot();
  const input = port01cAddInput(snapshot);
  const permit = await port01cPermit(snapshot, input);
  const valid = await compileCanonicalPlan(snapshot, permit, input);
  assert.equal(valid.kind, "plan", "a matching frozen host, room, control and permit compiles");

  const staleHost = port01cAddSnapshot({ players: snapshot.players.map((player) => player.id === PORT01C_HOST_ID
    ? { ...player, token_hash: "d".repeat(64) } : player) });
  const staleRoom = port01cAddSnapshot({ room: { status: "heroes" } });
  const staleControl = port01cAddSnapshot({ control: { projection_revision: 3 } });
  for (const staleSnapshot of [staleHost, staleRoom, staleControl]) {
    const result = await compileCanonicalPlan(staleSnapshot, permit, input);
    assert.equal(result.kind, "blocked", "a stale host, room or control snapshot cannot reuse the old permit");
  }
  const stalePermit = { ...permit, mutationId: `2:${"c".repeat(32)}` };
  assert.deepEqual(await compileCanonicalPlan(snapshot, stalePermit, input),
    { kind: "blocked", reason: "receipt_mismatch" }, "a replaced permit mutation ID cannot authorize the frozen plan");

  const plan = valid.plan;
  const statements = canonicalOperationStatements(plan.snapshot, plan.permit, plan.input, plan.presetJson);
  const roomFence = statements.find((statement) => statement.sql.includes("r.code IS ?")
    && statement.sql.includes("r.host_player_id IS ?"));
  assert.ok(roomFence, "the batch binds the exact pre-read room identity, code, host and state");
  assert.ok(roomFence.values.includes(snapshot.room.code) && roomFence.values.includes(snapshot.room.host_player_id),
    "the exact room fence carries the captured code and host values");
  const hostFence = statements.find((statement) => statement.sql.includes("p.token_hash IS ?"));
  assert.ok(hostFence?.values.includes(PORT01C_HOST_ID) && hostFence.values.includes(PORT01C_HOST_HASH),
    "the batch binds the exact pre-read host identity and credential row");
  const controlFence = statements.find((statement) => statement.sql.includes("UPDATE canonical_room_control SET scheduling_revision = scheduling_revision + 1"));
  assert.ok(controlFence, "the final room-control CAS is part of the same compiled mutation");
  assert.match(controlFence.sql, /mutation_id = \?5 AND intent_digest = \?6 AND operation_kind = \?7 AND state = 'registered'/,
    "the control fence requires the exact still-registered permit tuple");
  assert.deepEqual(controlFence.values.slice(0, 7), [snapshot.room.id,
    snapshot.protocol.control.scheduling_revision, snapshot.protocol.control.projection_revision,
    permit.sequence, permit.mutationId, permit.intentDigest, permit.operationKind],
  "the final CAS binds captured S/P and exact permit identity, digest, kind and registered state");
});

registerProtectedRuntimeTest("FND-PORT-01A PROTECTED: concurrent joins never allocate the same seat", { timeout: 30_000 }, async () => {
  const createdResponse = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: "Concurrent Join Host" }),
  });
  const created = await createdResponse.json();
  assert.equal(createdResponse.status, 201, protectedApiStatusDiagnostic("concurrent-join fixture create", createdResponse));

  const attempts = await Promise.all([
    request("join", { code: created.room.code, name: "Concurrent Join A" }),
    request("join", { code: created.room.code, name: "Concurrent Join B" }),
  ]);
  assert.ok(attempts.every((result) => result.status === 201 || result.status === 409),
    protectedApiStatusDiagnostic("concurrent protected joins", ...attempts));
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(created.room.code)}`);
  const seats = query(`SELECT seat FROM players WHERE room_id=${quote(roomId)} ORDER BY seat`).split("\n").map(Number);
  assert.equal(new Set(seats).size, seats.length, "both concurrent permits cannot commit one seat twice");
  assert.equal(seats.length, 1 + attempts.filter((result) => result.status === 201).length,
    "only successful Worker responses produce a new player row");
  assert.equal(seats[0], 0, "the original host retains seat zero");
  assert.equal(seats[1], 1, "the first available seat is assigned once");
});

// The protected DO bootstrap intentionally admits a single initial Host. Use
// the production planner against this exact shared-session snapshot to cover
// the contract's existing Test-token actor ordering without weakening that gate.
test("FND-PORT-01A orders a shared Test token by its lowest seated player", async () => {
  const roomId = "d499a2ee-e379-4d20-85ea-a713b0d93142";
  const tokenHash = "a".repeat(64);
  const room = {
    id: roomId, code: "TST01", host_player_id: "10000000-0000-4000-8000-000000000001",
    status: "lobby", max_players: 6, created_at: 1, turn_seat: null, turn_epoch: 0,
    turn_start_public_sequence: null, phase: null, deck_json: null, discard_json: null, log_json: null,
    pending_json: null, shared_response_commit_id: null, skill_state_json: null, causal_envelope_json: null,
    test_room: 0, test_hand_preset_json: null, test_hand_config_revision: 0, write_protocol: 1,
  };
  const player = (id, seat, name) => ({
    id, room_id: roomId, name, token_hash: tokenHash, seat, role: null, ready: 0, hero: null, hp: null,
    max_hp: null, hero_options_json: null, hand_json: null, judgement_json: null, equipment_json: null,
    alive: 1, is_test_player: seat === 0 ? 0 : 1, controller_type: seat === 0 ? "human" : "test",
    controller_request_id: null, connected_at: 1,
  });
  const snapshot = {
    protocol: { kind: "protected", control: { room_uuid: roomId, protocol: 1, lifecycle: "active",
      scheduler_initialized: 1, scheduling_revision: 1, projection_revision: 1, reserved_high: 0,
      sealed_through: 0, acked_through: 0 } },
    room, players: [player(room.host_player_id, 0, "Host"), player("10000000-0000-4000-8000-000000000002", 1, "Test Player 2")],
    submissions: [], work: [], scheduler: null, scratchCount: 0,
  };
  const permit = { roomUuid: roomId, sequence: 1, mutationId: `1:${"b".repeat(32)}`,
    intentDigest: "0".repeat(64), operationKind: "f1.test.w19.ready" };
  const firstInput = { kind: "w19_ready", actorId: room.host_player_id, tokenHash, ready: true };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, firstInput);
  const first = await compileCanonicalPlan(snapshot, permit, firstInput);
  assert.equal(first.kind, "plan", "the lowest controlled seat remains the canonical Test-token actor");

  const secondInput = { ...firstInput, actorId: snapshot.players[1].id };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, secondInput);
  const second = await compileCanonicalPlan(snapshot, permit, secondInput);
  assert.deepEqual(second, { kind: "blocked", reason: "stale_snapshot" },
    "a later Test-token seat cannot submit a separate ready mutation");

  const transitionedSnapshot = { ...snapshot, room: { ...room, status: "heroes" } };
  const stalePermit = { ...permit, intentDigest: "0".repeat(64) };
  stalePermit.intentDigest = await canonicalIntentDigest(transitionedSnapshot, stalePermit, firstInput);
  const afterLobbyClose = await compileCanonicalPlan(transitionedSnapshot, stalePermit, firstInput);
  assert.deepEqual(afterLobbyClose, { kind: "blocked", reason: "stale_snapshot" },
    "a room that has left the lobby cannot accept a stale readiness intent");
});

test("FND-PORT-01A binds the W01 join credential hash to its permit intent", async () => {
  const roomId = "20000000-0000-4000-8000-000000000001";
  const hostId = "20000000-0000-4000-8000-000000000002";
  const snapshot = {
    protocol: { kind: "protected", control: { room_uuid: roomId, protocol: 1, lifecycle: "active",
      scheduler_initialized: 1, scheduling_revision: 1, projection_revision: 1, reserved_high: 0,
      sealed_through: 0, acked_through: 0 } },
    room: { id: roomId, code: "W01AB", host_player_id: hostId, status: "lobby", max_players: 6, created_at: 1,
      turn_seat: null, turn_epoch: 0, turn_start_public_sequence: null, phase: null, deck_json: null,
      discard_json: null, log_json: null, pending_json: null, shared_response_commit_id: null,
      skill_state_json: null, causal_envelope_json: null, test_room: 0, test_hand_preset_json: null,
      test_hand_config_revision: 0, write_protocol: 1 },
    players: [{ id: hostId, room_id: roomId, name: "Host", token_hash: "a".repeat(64), seat: 0, role: null,
      ready: 0, hero: null, hp: null, max_hp: null, hero_options_json: null, hand_json: null,
      judgement_json: null, equipment_json: null, alive: 1, is_test_player: 0, controller_type: "human",
      controller_request_id: null, connected_at: 1 }],
    submissions: [], work: [], scheduler: null, scratchCount: 0,
  };
  const permit = { roomUuid: roomId, sequence: 1, mutationId: `1:${"c".repeat(32)}`, intentDigest: "0".repeat(64),
    operationKind: "f1.w01.join" };
  const acceptedInput = { kind: "w01_join", playerId: "20000000-0000-4000-8000-000000000003",
    playerName: "Guest", tokenHash: "b".repeat(64), seat: 1, connectedAt: 2 };
  permit.intentDigest = await canonicalIntentDigest(snapshot, permit, acceptedInput);
  assert.equal((await compileCanonicalPlan(snapshot, permit, acceptedInput)).kind, "plan");

  const replayWithAnotherCredential = { ...acceptedInput, tokenHash: "d".repeat(64) };
  const replay = await compileCanonicalPlan(snapshot, permit, replayWithAnotherCredential);
  assert.equal(replay.kind, "blocked", "a W01 permit cannot be reused for another credential hash");
  if (replay.kind === "blocked") {
    assert.equal(replay.reason, "receipt_mismatch", "the mismatched private write value rejects the original intent receipt");
  }
});

function assertCanonicalResponse(response, status, expectedData, label) {
  assert.equal(response.status, status, `${label}: HTTP status`);
  const actualData = response.data;
  const actualKeys = actualData && typeof actualData === "object" ? Object.keys(actualData).sort() : [];
  const expectedKeys = Object.keys(expectedData).sort();
  assert.equal(JSON.stringify(actualKeys) === JSON.stringify(expectedKeys), true, `${label}: exact response keys`);
  assert.equal(actualData?.kind === expectedData.kind, true, `${label}: result kind`);
  for (const key of expectedKeys) {
    if (key === "kind") continue;
    assert.equal(actualData?.[key] === expectedData[key], true, `${label}: ${key}`);
  }
}

const canonicalMigration = readFileSync(new URL("../../drizzle/production/0016_canonical_write_protocol.sql", import.meta.url), "utf8");
const canonicalMigrationStatements = canonicalMigration.split("--> statement-breakpoint").map((statement) => statement.trim());
function canonicalTriggerSql(name) {
  const statement = canonicalMigrationStatements.find((candidate) => candidate.startsWith(`CREATE TRIGGER ${name} `));
  assert.ok(statement, `the pinned migration contains ${name}`);
  return statement;
}

function activateCanonicalFixture(code) {
  const roomUuid = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  assert.ok(roomUuid, "the real Worker fixture room exists before it is protected");
  sql("DROP TRIGGER canonical_rooms_update_guard");
  try {
    sql(`UPDATE rooms SET write_protocol=1 WHERE id=${quote(roomUuid)} AND code=${quote(code)} AND write_protocol=0`);
    sql(`INSERT INTO canonical_room_control(room_uuid,protocol,lifecycle,scheduler_initialized,scheduling_revision,projection_revision,
      reserved_high,sealed_through,acked_through) VALUES(${quote(roomUuid)},1,'active',1,1,1,0,0,0)`);
  } finally {
    sql(canonicalTriggerSql("canonical_rooms_update_guard"));
  }
  return roomUuid;
}

async function openCanonicalLegalResponseWindow(kind) {
  let game;
  let firstActor;
  let secondActor;
  if (kind === "shared") {
    game = await seedPlayingGame({
      players: [
        { name: "LIU BEI", hero: "liu-bei", role: "Lord", hand: [] },
        { name: "SHU FIRST", hero: "guan-yu", role: "Loyalist", hand: [card("Attack", `canonical-shared-first-${randomUUID()}`)] },
        { name: "SHU SECOND", hero: "zhao-yun", role: "Rebel", hand: [card("Attack", `canonical-shared-second-${randomUUID()}`)] },
        { name: "TARGET", hero: "sun-quan", role: "Renegade", hand: [] },
      ],
      turnSeat: 0, phase: "play",
    });
    const [liu, firstShu, secondShu, target] = game.fixture.players;
    const opened = await requestAndSettle("trigger", { code: game.code, token: liu.token,
      providerId: "liu_bei_jijiang", targetId: target.id, preserveResponse: true });
    assert.equal(opened.status, 200, "the shared-window action returns successfully");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
    assert.equal(pending.kind, "shared_response_window", "the actual Liu Bei Jijiang action opened the shared response window");
    assert.equal(JSON.stringify(pending.eligiblePlayerIds) === JSON.stringify([firstShu.id, secondShu.id]), true,
      "the expected eligible seats are captured");
    firstActor = firstShu;
    secondActor = secondShu;
  } else {
    const drawTwo = card("DrawTwo", `canonical-negation-root-${randomUUID()}`);
    game = await seedPlayingGame({
      players: [
        { name: "SOURCE", hero: "sun-quan", role: "Rebel", hand: [drawTwo] },
        { name: "FIRST NEGATION", hero: "guan-yu", role: "Loyalist", hand: [card("Negation", `canonical-negation-first-${randomUUID()}`, "♣")] },
        { name: "SECOND NEGATION", hero: "cao-cao", role: "Lord", hand: [card("Negation", `canonical-negation-second-${randomUUID()}`, "♠")] },
        { name: "OTHER", hero: "zhao-yun", role: "Renegade", hand: [] },
      ],
      turnSeat: 0, phase: "play",
    });
    const [source, firstNegation, secondNegation] = game.fixture.players;
    const opened = await request("play_card", { code: game.code, token: source.token, cardId: drawTwo.id });
    assert.equal(opened.status, 200, "the Negation-window action returns successfully");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
    assert.equal(pending.kind, "negation_window", "the actual DrawTwo action opened the Negation window");
    firstActor = firstNegation;
    secondActor = secondNegation;
  }

  const currentPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal((currentPending.settlement ?? null) === null, true, "the captured response window has not entered settlement");
  const captureIntent = async (player) => {
    assert.equal(Boolean(currentPending.eligiblePlayerIds?.includes(player.id) || currentPending.seatOrderPlayerIds?.includes(player.id)), true,
      "the actual engine listed the player as eligible for this window");
    const view = await state(game.code, player.token);
    assert.equal(view.status, 200, "the private projection request returns successfully");
    assert.equal(view.data.currentAction?.kind, "response");
    if (kind === "shared") {
      assert.equal(view.data.currentAction.sharedWindow?.windowId === currentPending.windowId, true,
        "the private shared-window projection matches the active window");
    } else {
      assert.equal(view.data.currentAction.negationWindowId === currentPending.windowId, true,
        "the private Negation projection matches the active window");
    }
    assert.ok(view.data.currentAction.legalActions.includes("decline_response"), "passing is a current legal response action");
    const option = view.data.currentAction.options.find((candidate) => candidate.selection?.eligibleCardIds?.some((id) =>
      view.data.myHand.some((held) => held.id === id)));
    assert.equal(Boolean(option), true, "the real private projection offered a legal response option");
    const cardId = option.selection.eligibleCardIds.find((id) => view.data.myHand.some((held) => held.id === id));
    assert.equal(typeof cardId === "string" && cardId.length > 0, true, "the response option identifies an owned card");
    return { actorId: player.id, token: player.token, choice: { kind: "intent", providerId: option.providerId, cardIds: [cardId] } };
  };
  const first = await captureIntent(firstActor);
  const second = await captureIntent(secondActor);
  const roomUuid = activateCanonicalFixture(game.code);
  const protectedSnapshot = await canonicalTestCall("snapshot", { roomUuid, code: game.code });
  assert.equal(protectedSnapshot.status, 200, "the protected snapshot request returns successfully");
  assert.equal(protectedSnapshot.data.kind, "protected");
  assert.equal(protectedSnapshot.data.status, "playing");
  return {
    roomUuid, code: game.code, windowId: currentPending.windowId,
    openedAt: currentPending.openedAt, deadline: currentPending.deadline, first, second,
  };
}

async function createCanonicalTestLobby() {
  const schema = await canonicalTestCall("schema");
  assertCanonicalResponse(schema, 200, { kind: "valid" }, "canonical schema check");
  const created = await canonicalTestCall("bootstrap", { hostName: "Canonical fixture", maxPlayers: 4 });
  assert.equal(created.status, 201, "canonical test lobby creation returns HTTP 201");
  assert.equal(created.data.kind, "created", "canonical bootstrap result kind");
  const fixture = created.data;
  const before = await canonicalTestCall("snapshot", { roomUuid: fixture.roomUuid, code: fixture.code });
  assert.equal(before.status, 200, "canonical bootstrap readback returns HTTP 200");
  assert.equal(before.data.kind, "protected");
  assert.equal(before.data.schedulerInitialized === 0, true, "bootstrap leaves the scheduler latch off");
  const latch = await canonicalTestCall("latch", { roomUuid: fixture.roomUuid, code: fixture.code });
  assert.equal(latch.status, 200, "canonical test latch returns HTTP 200");
  assert.equal(latch.data.kind, "ok");
  return fixture;
}

test("inactive canonical bootstrap, fixed W19/W02 effects, no-effect receipt, seal and exact ACK use real D1", {
  timeout: 30_000,
}, async () => {
  const readyRoom = await createCanonicalTestLobby();
  const ready = await canonicalTestCall("execute", { roomUuid: readyRoom.roomUuid, code: readyRoom.code,
    token: readyRoom.token, actorId: readyRoom.hostId, kind: "w19_ready", ready: true });
  assertCanonicalResponse(ready, 200, { kind: "committed" }, "canonical ready operation");
  assert.equal(Number(query(`SELECT ready FROM players WHERE id=${quote(readyRoom.hostId)}`)), 1);
  assert.equal(/^1:[0-9a-f]{32}$/.test(query(`SELECT mutation_id FROM canonical_write_permit WHERE room_uuid=${quote(readyRoom.roomUuid)} AND sequence=1`)), true,
    "the fixed local allocator binds the canonical decimal sequence to one lowercase nonce");
  assert.equal(Number(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(readyRoom.roomUuid)}`)), 2);
  assert.equal(Number(query(`SELECT projection_revision FROM canonical_room_control WHERE room_uuid=${quote(readyRoom.roomUuid)}`)), 2);

  const noOp = await canonicalTestCall("execute", { roomUuid: readyRoom.roomUuid, code: readyRoom.code,
    token: readyRoom.token, actorId: readyRoom.hostId, kind: "w19_ready", ready: true });
  assertCanonicalResponse(noOp, 200, { kind: "no_effect" }, "canonical identical ready operation");
  assert.equal(Number(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(readyRoom.roomUuid)}`)), 2,
    "an identical ready request does not advance revisions");
  assert.equal(query(`SELECT reason FROM canonical_write_permit WHERE room_uuid=${quote(readyRoom.roomUuid)} AND sequence=2`), "identical");
  assert.equal(Number(query(`SELECT committed_s FROM canonical_write_permit WHERE room_uuid=${quote(readyRoom.roomUuid)} AND sequence=2`)), 2);

  const sealed = await canonicalTestCall("seal", { roomUuid: readyRoom.roomUuid, code: readyRoom.code });
  assert.equal(sealed.status, 200, "canonical test seal returns HTTP 200");
  assert.equal(sealed.data.sealedThrough, 2);
  const ack = await canonicalTestCall("ack", { roomUuid: readyRoom.roomUuid, code: readyRoom.code, through: 2 });
  assert.equal(ack.status, 200, "canonical test ACK returns HTTP 200");
  assert.equal(ack.data.ackedThrough, 2);
  assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(readyRoom.roomUuid)}`)), 0);
  const retired = await canonicalTestCall("lookup", { roomUuid: readyRoom.roomUuid, code: readyRoom.code, sequence: 1 });
  assertCanonicalResponse(retired, 200, { kind: "retired_unknown" }, "canonical retired lookup");
  assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(readyRoom.roomUuid)}`)), 0);

  const botRoom = await createCanonicalTestLobby();
  const enabled = await canonicalTestCall("execute", { roomUuid: botRoom.roomUuid, code: botRoom.code,
    token: botRoom.token, actorId: botRoom.hostId, kind: "w02_enable_all_bot" });
  assertCanonicalResponse(enabled, 200, { kind: "committed" }, "canonical test-room operation");
  assert.equal(Number(query(`SELECT test_room FROM rooms WHERE id=${quote(botRoom.roomUuid)}`)), 1);
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(botRoom.hostId)}`) === "test", true,
    "the canonical test player uses the test controller");
  assert.equal(Number(query(`SELECT seat FROM players WHERE id=${quote(botRoom.hostId)}`)), -1);
  assert.equal(Number(query(`SELECT ready FROM players WHERE id=${quote(botRoom.hostId)}`)), 1);
  assert.equal(Number(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(botRoom.roomUuid)}`)), 2);
});

test("canonical register, lookup and sealed-uncommitted ACK retire the exact local permit", {
  timeout: 30_000,
}, async () => {
  const fixture = await createCanonicalTestLobby();
  const registered = await canonicalTestCall("register", { roomUuid: fixture.roomUuid, code: fixture.code,
    token: fixture.token, actorId: fixture.hostId, kind: "w19_ready", ready: false });
  assertCanonicalResponse(registered, 200, { kind: "registered", sequence: 1 }, "canonical permit registration");
  const lookup = await canonicalTestCall("lookup", { roomUuid: fixture.roomUuid, code: fixture.code, sequence: 1 });
  assertCanonicalResponse(lookup, 200, { kind: "registered" }, "canonical permit lookup");
  const invalidSeal = await canonicalTestCall("seal", { roomUuid: fixture.roomUuid, code: fixture.code, revokeRegistered: false });
  assert.equal(invalidSeal.status, 409, "a still-registered permit cannot be sealed without revocation proof");
  assert.equal(Number(query(`SELECT sealed_through FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0,
    "the failed seal transaction rolls every scratch row and control write back");
  const sealed = await canonicalTestCall("seal", { roomUuid: fixture.roomUuid, code: fixture.code, revokeRegistered: true });
  assert.equal(sealed.status, 200, "canonical test seal returns HTTP 200");
  assertCanonicalResponse(await canonicalTestCall("lookup", { roomUuid: fixture.roomUuid, code: fixture.code, sequence: 1 }),
    200, { kind: "sealed_uncommitted" }, "canonical sealed permit lookup");
  const ack = await canonicalTestCall("ack", { roomUuid: fixture.roomUuid, code: fixture.code, through: 1 });
  assert.equal(ack.status, 200, "canonical test ACK returns HTTP 200");
  assert.equal(ack.data.ackedThrough, 1);
  assert.equal(query(`SELECT state FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)} AND sequence=1`), "");
  assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0);
});

test("canonical failed player effect rolls back D1 domain state, revision, receipt and scratch", {
  timeout: 30_000,
}, async () => {
  const fixture = await createCanonicalTestLobby();
  const triggerName = `canonical_fail_ready_${fixture.code.toLowerCase()}`;
  sql(`CREATE TRIGGER ${triggerName} BEFORE UPDATE OF ready ON players WHEN OLD.room_id=${quote(fixture.roomUuid)}
    BEGIN SELECT RAISE(ABORT, 'canonical_test_injected_effect_failure'); END`);
  try {
    const result = await canonicalTestCall("execute", { roomUuid: fixture.roomUuid, code: fixture.code,
      token: fixture.token, actorId: fixture.hostId, kind: "w19_ready", ready: true });
    assertCanonicalResponse(result, 200, { kind: "unknown" }, "canonical failed player effect");
    assert.equal(Number(query(`SELECT ready FROM players WHERE id=${quote(fixture.hostId)}`)), 0);
    assert.equal(Number(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)), 1);
    assert.equal(Number(query(`SELECT projection_revision FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)), 1);
    assert.equal(query(`SELECT state FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)} AND sequence=1`), "registered");
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0);
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${triggerName}`);
  }
});

test("fixed W07 shared and Negation submissions use real D1 keys, receipts and deadline fences", {
  timeout: 30_000,
}, async () => {
  assert.equal(query("SELECT name||':'||pk FROM pragma_table_info('shared_response_window_submissions') WHERE pk>0 ORDER BY pk"),
    "room_id:1\nwindow_id:2\nplayer_id:3");
  assert.equal(query("SELECT name||':'||pk FROM pragma_table_info('negation_window_submissions') WHERE pk>0 ORDER BY pk"),
    "window_id:1\nplayer_id:2");
  assertCanonicalResponse(await canonicalTestCall("schema"), 200, { kind: "valid" }, "canonical W07 schema check");

  for (const scenario of [
    { name: "shared", operation: "w07_shared_submission", table: "shared_response_window_submissions" },
    { name: "negation", operation: "w07_negation_submission", table: "negation_window_submissions" },
  ]) {
    const fixture = await openCanonicalLegalResponseWindow(scenario.name);
    assertCanonicalResponse(await canonicalTestCall("schema"), 200, { kind: "valid" },
      "protection triggers are restored before a canonical write");
    const firstHandBefore = query(`SELECT hand_json FROM players WHERE id=${quote(fixture.first.actorId)}`);
    const secondHandBefore = query(`SELECT hand_json FROM players WHERE id=${quote(fixture.second.actorId)}`);
    const write = async (participant, choice, now = fixture.deadline - 1, authorizedAt = now) => canonicalTestCall("execute", {
      roomUuid: fixture.roomUuid, code: fixture.code, token: participant.token, actorId: participant.actorId, kind: scenario.operation,
      windowId: fixture.windowId, choice, authorizedAt, now,
    });

    const first = await write(fixture.first, fixture.first.choice);
    assertCanonicalResponse(first, 200, { kind: "committed" }, "first W07 submission");
    const firstSubmissionMatches = query(`SELECT submission_json FROM ${scenario.table} WHERE room_id=${quote(fixture.roomUuid)}
      AND window_id=${quote(fixture.windowId)} AND player_id=${quote(fixture.first.actorId)}`) === JSON.stringify(fixture.first.choice);
    assert.equal(firstSubmissionMatches, true, "the authorized submission was stored");
    assert.equal(JSON.stringify(first).includes(fixture.first.choice.cardIds[0]), false, "the Worker response keeps the private submission hidden");

    const second = await write(fixture.second, { kind: "pass" });
    assertCanonicalResponse(second, 200, { kind: "committed" }, "second W07 submission");
    assert.equal(Number(query(`SELECT COUNT(*) FROM ${scenario.table} WHERE room_id=${quote(fixture.roomUuid)}
      AND window_id=${quote(fixture.windowId)}`)), 2, "both legal eligible seats can submit once");

    const identical = await write(fixture.first, fixture.first.choice);
    assertCanonicalResponse(identical, 200, { kind: "no_effect" }, "identical W07 submission");
    assert.equal(query(`SELECT reason FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)} AND sequence=3`), "identical");

    const conflict = await write(fixture.second, fixture.second.choice);
    assertCanonicalResponse(conflict, 200, { kind: "no_effect" }, "conflicting W07 submission");
    assert.equal(query(`SELECT reason FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)} AND sequence=4`), "conflict");
    assert.equal(query(`SELECT hand_json FROM players WHERE id=${quote(fixture.first.actorId)}`) === firstHandBefore, true,
      "W07 leaves the first player's hand unchanged");
    assert.equal(query(`SELECT hand_json FROM players WHERE id=${quote(fixture.second.actorId)}`) === secondHandBefore, true,
      "a conflicting W07 choice leaves the second player's hand unchanged");
    assert.equal(Number(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)), 3);
    assert.equal(Number(query(`SELECT projection_revision FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)), 3);

    const atDeadline = await write(fixture.first, fixture.first.choice, fixture.deadline, fixture.deadline);
    assertCanonicalResponse(atDeadline, 409, { kind: "blocked", errorCode: "stale_snapshot" },
      "W07 request first authorized at cutoff");
    assert.equal(Number(query(`SELECT reserved_high FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)), 4,
      "the rejected late request does not create a sequence gap");
    assert.equal(Number(query(`SELECT COUNT(*) FROM ${scenario.table} WHERE room_id=${quote(fixture.roomUuid)}
      AND window_id=${quote(fixture.windowId)}`)), 2);

    const maxRevision = Number.MAX_SAFE_INTEGER;
    sql(`UPDATE canonical_room_control SET scheduling_revision=${maxRevision}, projection_revision=${maxRevision}
      WHERE room_uuid=${quote(fixture.roomUuid)}`);
    const identicalAtCounterLimit = await write(fixture.first, fixture.first.choice);
    assertCanonicalResponse(identicalAtCounterLimit, 200, { kind: "no_effect" },
      "counter-limit no-effect batch validates the active-window snapshot");
    assert.equal(query(`SELECT state || ':' || reason FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)}
      AND sequence=5`), "no_effect:identical");
    assert.equal(Number(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)),
      maxRevision, "a no-effect receipt at the counter limit does not advance scheduling revision");
    assert.equal(Number(query(`SELECT projection_revision FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)),
      maxRevision, "a no-effect receipt at the counter limit does not advance projection revision");

    const sealed = await canonicalTestCall("seal", { roomUuid: fixture.roomUuid, code: fixture.code, revokeRegistered: true });
    assert.equal(sealed.status, 200, "canonical test seal returns HTTP 200");
    assert.equal(sealed.data.sealedThrough, 5);
    const ack = await canonicalTestCall("ack", { roomUuid: fixture.roomUuid, code: fixture.code, through: 5 });
    assert.equal(ack.status, 200, "canonical test ACK returns HTTP 200");
    assert.equal(ack.data.ackedThrough, 5);
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0);
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0);

    const closedRoom = await openCanonicalLegalResponseWindow(scenario.name);
    const closed = await canonicalTestCall("execute", { roomUuid: closedRoom.roomUuid, code: closedRoom.code,
      token: closedRoom.first.token, actorId: closedRoom.first.actorId, kind: scenario.operation,
      windowId: closedRoom.windowId, choice: closedRoom.first.choice,
      authorizedAt: closedRoom.deadline - 1, now: closedRoom.deadline });
    assertCanonicalResponse(closed, 200, { kind: "no_effect" }, "W07 request reaching D1 at cutoff");
    assert.equal(query(`SELECT state || ':' || reason || ':' || committed_s || ':' || committed_p
      FROM canonical_write_permit WHERE room_uuid=${quote(closedRoom.roomUuid)} AND sequence=1`), "no_effect:closed:1:1");
    assert.equal(Number(query(`SELECT COUNT(*) FROM ${scenario.table} WHERE room_id=${quote(closedRoom.roomUuid)}
      AND window_id=${quote(closedRoom.windowId)}`)), 0, "closed never inserts a submission");
    assert.equal(Number(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(closedRoom.roomUuid)}`)), 1);
    assert.equal(Number(query(`SELECT projection_revision FROM canonical_room_control WHERE room_uuid=${quote(closedRoom.roomUuid)}`)), 1);
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(closedRoom.roomUuid)}`)), 0);

    const tooLate = await canonicalTestCall("execute", { roomUuid: closedRoom.roomUuid, code: closedRoom.code,
      token: closedRoom.first.token, actorId: closedRoom.first.actorId, kind: scenario.operation,
      windowId: closedRoom.windowId, choice: closedRoom.first.choice,
      authorizedAt: closedRoom.deadline, now: closedRoom.deadline });
    assertCanonicalResponse(tooLate, 409, { kind: "blocked", errorCode: "stale_snapshot" },
      "W07 request authorized after cutoff");
    assert.equal(Number(query(`SELECT reserved_high FROM canonical_room_control WHERE room_uuid=${quote(closedRoom.roomUuid)}`)), 1,
      "an outer request after the deadline does not allocate a second permit");
    const closedSeal = await canonicalTestCall("seal", { roomUuid: closedRoom.roomUuid, code: closedRoom.code });
    assert.equal(closedSeal.status, 200, "closed-window canonical test seal returns HTTP 200");
    const closedAck = await canonicalTestCall("ack", { roomUuid: closedRoom.roomUuid, code: closedRoom.code, through: 1 });
    assert.equal(closedAck.status, 200, "closed-window canonical test ACK returns HTTP 200");
  }
});

async function rejectStaleW07SubmissionSnapshot(scenario, changeKind) {
  const fixture = await openCanonicalLegalResponseWindow(scenario.name);
  const first = await canonicalTestCall("execute", { roomUuid: fixture.roomUuid, code: fixture.code,
    token: fixture.first.token, actorId: fixture.first.actorId, kind: scenario.operation,
    windowId: fixture.windowId, choice: fixture.first.choice,
    authorizedAt: fixture.deadline - 1, now: fixture.deadline - 1 });
  assert.equal(first.status, 200, "the first eligible response returns HTTP 200");
  assert.equal(first.data.kind, "committed", "the first eligible response commits");

  const shared = scenario.operation === "w07_shared_submission";
  const table = scenario.table;
  const rowWhere = `room_id=${quote(fixture.roomUuid)} AND window_id=${quote(fixture.windowId)}
    AND player_id=${quote(fixture.first.actorId)}`;
  const beforeSubmission = query(`SELECT submission_json FROM ${table} WHERE ${rowWhere}`);
  const beforeCreatedAt = Number(query(`SELECT created_at FROM ${table} WHERE ${rowWhere}`));
  const beforeSecondHand = query(`SELECT hand_json FROM players WHERE id=${quote(fixture.second.actorId)}`);
  const beforeSchedulingRevision = Number(query(`SELECT scheduling_revision FROM canonical_room_control
    WHERE room_uuid=${quote(fixture.roomUuid)}`));
  const beforeProjectionRevision = Number(query(`SELECT projection_revision FROM canonical_room_control
    WHERE room_uuid=${quote(fixture.roomUuid)}`));
  assert.equal(Number(query(`SELECT COUNT(*) FROM ${table} WHERE window_id=${quote(fixture.windowId)}
    ${shared ? `AND room_id=${quote(fixture.roomUuid)}` : `AND player_id IN
      (SELECT id FROM players WHERE room_id=${quote(fixture.roomUuid)})`}`)), 1,
  "the real D1 snapshot contains exactly the first eligible seat");

  const triggerName = `canonical_stale_w07_${randomUUID().replaceAll("-", "")}`;
  const racedSubmission = JSON.stringify({ kind: "pass" });
  const injectedChange = changeKind === "delete"
    ? `DELETE FROM ${table} WHERE ${rowWhere};`
    : `DELETE FROM ${table} WHERE ${rowWhere};
       INSERT INTO ${table}(room_id, window_id, player_id, submission_json, created_at)
       VALUES(${quote(fixture.roomUuid)}, ${quote(fixture.windowId)}, ${quote(fixture.first.actorId)},
         ${quote(racedSubmission)}, ${beforeCreatedAt + 1});`;
  sql(`CREATE TRIGGER ${triggerName} AFTER INSERT ON canonical_tx_step
    WHEN NEW.room_uuid=${quote(fixture.roomUuid)} AND NEW.sequence=2 AND NEW.step_id=0
    BEGIN ${injectedChange} END;`);

  let stale;
  try {
    stale = await canonicalTestCall("execute", { roomUuid: fixture.roomUuid, code: fixture.code,
      token: fixture.second.token, actorId: fixture.second.actorId, kind: scenario.operation,
      windowId: fixture.windowId, choice: fixture.second.choice,
      authorizedAt: fixture.deadline - 1, now: fixture.deadline - 1 });
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${triggerName}`);
  }

  assert.equal(stale.status, 200, "the stale Worker request returns an HTTP response");
  assert.equal(stale.data.kind, "unknown", "the stale request does not report a terminal success");
  const originalSubmissionRestored = query(`SELECT submission_json FROM ${table} WHERE ${rowWhere}`) === beforeSubmission;
  const originalTimestampRestored = Number(query(`SELECT created_at FROM ${table} WHERE ${rowWhere}`)) === beforeCreatedAt;
  assert.equal(originalSubmissionRestored, true, "the transaction rollback restores the previous submission value");
  assert.equal(originalTimestampRestored, true, "the transaction rollback restores the previous submission timestamp");
  const applicableRowCount = Number(query(`SELECT COUNT(*) FROM ${table} WHERE window_id=${quote(fixture.windowId)}
    ${shared ? `AND room_id=${quote(fixture.roomUuid)}` : `AND player_id IN
      (SELECT id FROM players WHERE room_id=${quote(fixture.roomUuid)})`}`));
  assert.equal(applicableRowCount, 1, "the stale attempt leaves the active-window submission count unchanged");
  assert.equal(Number(query(`SELECT COUNT(*) FROM ${table} WHERE window_id=${quote(fixture.windowId)}
    AND player_id=${quote(fixture.second.actorId)}`)), 0, "the stale actor has no committed submission");
  assert.equal(query(`SELECT hand_json FROM players WHERE id=${quote(fixture.second.actorId)}`) === beforeSecondHand, true,
    "the stale response leaves the acting player's private hand unchanged");
  assert.equal(Number(query(`SELECT CASE WHEN state='registered' AND effect_id IS NULL AND reason IS NULL
    AND committed_s IS NULL AND committed_p IS NULL THEN 1 ELSE 0 END FROM canonical_write_permit
    WHERE room_uuid=${quote(fixture.roomUuid)} AND sequence=2`)), 1,
  "the stale attempt leaves only its nonterminal registered receipt");
  assert.equal(Number(query(`SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)),
    beforeSchedulingRevision, "the stale attempt does not advance the scheduling revision");
  assert.equal(Number(query(`SELECT projection_revision FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)),
    beforeProjectionRevision, "the stale attempt does not advance the projection revision");
  assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0,
    "the failed batch leaves no transaction scratch rows");
}

test("W07 mutation batches reject stale other-seat row count and tuple snapshots in real Worker/D1", {
  timeout: 30_000,
}, async () => {
  for (const scenario of [
    { name: "shared", operation: "w07_shared_submission", table: "shared_response_window_submissions" },
    { name: "negation", operation: "w07_negation_submission", table: "negation_window_submissions" },
  ]) {
    await rejectStaleW07SubmissionSnapshot(scenario, "delete");
    await rejectStaleW07SubmissionSnapshot(scenario, "replace");
  }
});

async function getRoomWithLocalReadEvidence(code, token, viewerId, { optIn = true, extraQuery = {} } = {}) {
  const query = new URLSearchParams({ code, token });
  if (viewerId) query.set("testViewerId", viewerId);
  for (const [key, value] of Object.entries(extraQuery)) query.set(key, value);
  const startedAt = Date.now();
  const response = await fetch(`${baseUrl}/api/rooms?${query}`, {
    headers: optIn ? { "x-wtk-test-room-read-evidence": "1" } : undefined,
  });
  const data = await response.json();
  const evidenceHeader = response.headers.get("x-wtk-local-read-evidence");
  return { status: response.status, data, startedAt, finishedAt: Date.now(), readEvidence: evidenceHeader ? JSON.parse(evidenceHeader) : null };
}

function shareHostTokenWith(game, controlledPlayer) {
  const host = (game.fixture?.players ?? game.players)[0];
  const hostTokenHash = query(`SELECT token_hash FROM players WHERE id=${quote(host.id)}`);
  sql(`UPDATE players SET token_hash=${quote(hostTokenHash)} WHERE id=${quote(controlledPlayer.id)}`);
  return { host, hostTokenHash };
}

async function reachGuoDestinationCheckpoint(prefix) {
  const finalJudgement = { ...card("Dodge", `${prefix}-final`, "♣"), rank: "7" };
  const drawCards = [card("Peach", `${prefix}-draw-a`, "♥"), card("Dodge", `${prefix}-draw-b`, "♦")];
  const prepared = await prepareGuoJudgement({
    original: finalJudgement,
    purposeCard: card("Overindulgence", `${prefix}-overindulgence`, "♠"),
  });
  const { game, guoMember, guo } = prepared;
  setDeck(game.code, [finalJudgement, ...drawCards]);
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(game.code)}`);
  const handBefore = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`));
  const originalCardIds = JSON.parse(query(`SELECT json_group_array(card_id) FROM (
    SELECT json_extract(value,'$.id') AS card_id FROM rooms,json_each(deck_json) WHERE rooms.id=${quote(roomId)}
    UNION ALL SELECT json_extract(value,'$.id') FROM rooms,json_each(discard_json) WHERE rooms.id=${quote(roomId)}
    UNION ALL SELECT json_extract(value,'$.id') FROM players,json_each(hand_json) WHERE players.room_id=${quote(roomId)}
    UNION ALL SELECT json_extract(value,'$.id') FROM players,json_each(judgement_json) WHERE players.room_id=${quote(roomId)}
    UNION ALL SELECT json_extract(value,'$.id') FROM players,json_each(equipment_json) WHERE players.room_id=${quote(roomId)}
  )`)).sort();
  const draw = await request("draw", { code: game.code, token: guoMember.token, preserveResponse: true });
  assert.equal(draw.status, 200, JSON.stringify(draw.data));
  await passNegationWindows(game.code, game.members);
  const choice = await waitForState(game.code, guoMember.token,
    (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  assert.ok(choice.currentAction.triggerOptions.some((option) => option.effectId === "guo_jia_jealousy_of_god"));

  const interruptName = `${prefix.replaceAll(/[^a-z0-9_]/gi, "_")}_prepare_resume_draw`;
  sql(`CREATE TRIGGER ${interruptName} BEFORE UPDATE OF discard_json ON rooms
    WHEN OLD.id=${quote(roomId)} AND json_extract(NEW.pending_json,'$.stage')='resume_draw'
    BEGIN SELECT RAISE(ABORT, 'd101b_injected_before_resume_draw_checkpoint'); END`);
  try {
    const interrupted = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "trigger", code: game.code, token: guoMember.token,
        providerId: "guo_jia_jealousy_of_god" }),
    });
    assert.equal(interrupted.status, 500, await interrupted.text());
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${interruptName}`);
  }
  const destination = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(roomId)}`));
  assert.equal(destination.stage, "destination_committed");
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)), handBefore + 1,
    "the effective card is committed before the ordinary draw checkpoint");
  return { game, guoMember, guo, roomId, finalJudgement, drawCards, handBefore, originalCardIds };
}

test("real GET reads use two bounded D1 round trips and observe an atomic shared-window transition", { timeout: 60_000 }, async () => {
  const hostAttack = card("Attack", "r1-get-count-host");
  const secondAttack = card("Attack", "r1-get-count-second");
  const game = await seedPlayingGame({
    phase: "play",
    turnSeat: 2,
    players: [
      { name: "HOST HELPER", role: "Loyalist", hero: "guan-yu", hp: 4, maxHp: 4, hand: [hostAttack] },
      { name: "SECOND HELPER", role: "Rebel", hero: "zhao-yun", hp: 4, maxHp: 4, hand: [secondAttack] },
      { name: "LIU BEI", role: "Lord", hero: "liu-bei", hp: 4, maxHp: 4, hand: [] },
      { name: "TARGET", role: "Rebel", hero: "simayi", hp: 4, maxHp: 4, hand: [] },
      { name: "SOURCE", role: "Renegade", hero: "sun-quan", hp: 4, maxHp: 4, hand: [] },
    ],
  });
  const [host, second, liu, target] = game.fixture.players;
  const { hostTokenHash } = shareHostTokenWith(game, second);
  assert.equal(query(`SELECT host_player_id FROM rooms WHERE code=${quote(game.code)}`), host.id);

  const opened = await requestAndSettle("trigger", {
    code: game.code, token: liu.token, providerId: "liu_bei_jijiang", targetId: target.id, preserveResponse: true,
  });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const windowId = opened.data.room.currentAction.sharedWindow.windowId;
  const firstIntent = await requestForViewer("respond", {
    code: game.code, token: host.token, providerId: "card", cardIds: [hostAttack.id],
  }, host.id);
  assert.equal(firstIntent.status, 200, JSON.stringify(firstIntent.data));

  const measured = await getRoomWithLocalReadEvidence(game.code, host.token, host.id);
  assert.equal(measured.status, 200, JSON.stringify(measured.data));
  assert.deepEqual(measured.readEvidence, {
    version: 1,
    roundTrips: 2,
    statements: 6,
    operations: {
      identity: { roundTrips: 1, statements: 3 },
      membership: { roundTrips: 0, statements: 0 },
      snapshot: { roundTrips: 1, statements: 3 },
      botWork: { roundTrips: 0, statements: 0 },
    },
  }, "the real Worker GET records its identity batch and canonical snapshot batch separately");
  assert.equal(measured.data.currentAction.sharedWindow.windowId, windowId);
  assert.equal(measured.data.currentAction.sharedWindow.locked, true);
  assert.ok(measured.data.myHand.some((held) => held.id === hostAttack.id));

  const ordinary = await getRoomWithLocalReadEvidence(game.code, host.token, host.id, { optIn: false });
  assert.equal(ordinary.status, measured.status);
  assert.equal(ordinary.readEvidence, null, "ordinary GETs omit the test-only count header without explicit opt-in");
  assert.deepEqual(Object.keys(ordinary.data).sort(), Object.keys(measured.data).sort(), "the opt-in header does not change the ordinary GET DTO");

  const deniedViewer = await getRoomWithLocalReadEvidence(game.code, host.token, target.id);
  assert.equal(deniedViewer.status, 403);
  assert.deepEqual(deniedViewer.data, { error: "That test viewer is not controlled by this session." });
  assert.equal(deniedViewer.readEvidence, null, "an unauthorized viewer selector never receives partial counts");

  const missingToken = await getRoomWithLocalReadEvidence(game.code, "", host.id);
  assert.equal(missingToken.status, 403);
  assert.deepEqual(missingToken.data, { error: "That test viewer is not controlled by this session." });
  assert.equal(missingToken.readEvidence, null, "a missing credential never receives the count header");

  const invalidTokenValue = "invalid-wp1-r2-evidence-token";
  const invalidTokenExpected = await state(game.code, invalidTokenValue);
  const invalidToken = await getRoomWithLocalReadEvidence(game.code, invalidTokenValue, null);
  const withoutServerNow = ({ serverNow: _serverNow, ...dto }) => dto;
  assert.equal(invalidToken.status, invalidTokenExpected.status);
  assert.deepEqual(withoutServerNow(invalidToken.data), withoutServerNow(invalidTokenExpected.data), "invalid-token GET preserves its prior status and DTO");
  assert.equal(invalidToken.readEvidence, null, "an invalid credential does not qualify as an authenticated measured GET");

  const audit = await getRoomWithLocalReadEvidence(game.code, host.token, null, { extraQuery: { audit: "1" } });
  assert.equal(audit.status, 200);
  assert.equal(audit.data.code, game.code);
  assert.ok(Array.isArray(audit.data.audit));
  assert.equal(audit.readEvidence, null, "audit reads are outside the ordinary GET count contract");

  const secondView = await state(game.code, host.token, false, second.id);
  assert.equal(secondView.data.currentAction.sharedWindow.windowId, windowId);
  const context = {
    actionRevision: secondView.data.actionRevision,
    meId: second.id,
    phase: secondView.data.phase,
    pendingKind: secondView.data.pending?.kind ?? null,
    actorId: secondView.data.actionPlayerId,
    windowId,
  };
  const [concurrentGet, completedPass] = await Promise.all([
    getRoomWithLocalReadEvidence(game.code, host.token, host.id),
    (async () => {
      const startedAt = Date.now();
      const response = await fetch(`${baseUrl}/api/rooms`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "decline_response", code: game.code, token: host.token, windowId, context }),
      });
      return { status: response.status, data: await response.json(), startedAt, finishedAt: Date.now() };
    })(),
  ]);
  assert.equal(completedPass.status, 200, JSON.stringify(completedPass.data));
  assert.ok(concurrentGet.startedAt <= completedPass.finishedAt && completedPass.startedAt <= concurrentGet.finishedAt,
    "the GET and real POST transition overlapped in the Worker API harness");
  assert.equal(concurrentGet.status, 200, JSON.stringify(concurrentGet.data));
  assert.equal(concurrentGet.readEvidence?.roundTrips, 2);
  assert.equal(concurrentGet.readEvidence?.statements, 6);

  const observed = {
    windowId: concurrentGet.data.currentAction.sharedWindow?.windowId ?? null,
    locked: concurrentGet.data.currentAction.sharedWindow?.locked ?? null,
    hasHostAttack: concurrentGet.data.myHand.some((held) => held.id === hostAttack.id),
  };
  const allowedSnapshots = [
    { windowId, locked: true, hasHostAttack: true },
    { windowId: null, locked: null, hasHostAttack: false },
  ];
  assert.ok(allowedSnapshots.some((snapshot) => JSON.stringify(snapshot) === JSON.stringify(observed)),
    `concurrent D1 GET must be wholly pre-commit or post-commit, got ${JSON.stringify(observed)}`);
  const settled = (await state(game.code, host.token, false, host.id)).data;
  assert.equal(settled.currentAction.sharedWindow, undefined);
  assert.equal(settled.myHand.some((held) => held.id === hostAttack.id), false);
  assert.equal(query(`SELECT token_hash FROM players WHERE id=${quote(second.id)}`), hostTokenHash);
});

test("unknown semantic Dodge and Negate providers cross the real API and D1 boundary", { timeout: 30_000 }, async () => {
  const game = await createHumanGame(); const [host, alice] = game.members; const [hostPlayer, alicePlayer] = game.room.players;
  sql(`UPDATE players SET hero='test-hero' WHERE id=${quote(alicePlayer.id)}`);
  setHand(hostPlayer.id, [card("Attack", "semantic-dodge")], 4, 4); setHand(alicePlayer.id, [], 4, 4); setTurn(game.code, hostPlayer.seat);
  const attack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-semantic-dodge", targetId: alicePlayer.id });
  assert.equal(attack.status, 200); const aliceView = await state(game.code, alice.token); assert.ok(aliceView.data.currentAction.options.some((option) => option.providerId === "test_semantic_dodge"));
  const dodged = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "test_semantic_dodge" });
  assert.equal(dodged.status, 200); assert.equal(dodged.data.room.phase, "play-struck"); assert.equal(dodged.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4);

  sql(`UPDATE players SET hero='test-hero' WHERE id=${quote(alicePlayer.id)}`);
  setHand(hostPlayer.id, [card("Dismantle", "semantic-negate")], 4, 4); setHand(alicePlayer.id, [card("Attack", "semantic-kept")], 4, 4); setTurn(game.code, hostPlayer.seat);
  const opened = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "dismantle-semantic-negate", targetId: alicePlayer.id, targetCardIndex: 0, preserveResponse: true });
  assert.equal(opened.status, 200); assert.equal(opened.data.room.actionPlayerId, null); const negateView = await state(game.code, alice.token); assert.ok(negateView.data.currentAction.options.some((option) => option.providerId === "test_semantic_negate"));
  const negated = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "test_semantic_negate" });
  assert.equal(negated.status, 200); assert.equal(negated.data.room.phase, "response"); assert.equal(negated.data.room.pendingNegation.chainDepth, 1); assert.equal(negated.data.room.pendingNegation.negated, true);
});

// D101-B fault injection covers the real private checkpoint path after the
// public choice claim and before its atomic card-destination commit.
test("D101-B recovers a Guo Jia post-Judgment choice interrupted after claim", {
  timeout: 30_000,
}, async () => {
  const lightning = card("Lightning", "d101-b-lightning", "♠");
  const finalJudgement = { ...card("Dodge", "d101-b-final-judgement", "♣"), rank: "7" };
  const prepared = await prepareGuoJudgement({
    original: finalJudgement,
    purposeCard: lightning,
  });
  const { game, guoMember, guo } = prepared;
  const draw = await request("draw", { code: game.code, token: guoMember.token, preserveResponse: true });
  assert.equal(draw.status, 200, JSON.stringify(draw.data));
  await passNegationWindows(game.code, game.members);
  const choice = await waitForState(game.code, guoMember.token,
    (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  assert.ok(choice.currentAction.triggerOptions.some((option) => option.effectId === "guo_jia_jealousy_of_god"));
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(game.code)}`);
  const handBefore = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`));
  const finalCardId = query(`SELECT json_extract(pending_json,'$.continuation.finalCard.id') FROM rooms WHERE id=${quote(roomId)}`);
  assert.equal(finalCardId, finalJudgement.id, "the fixture pins the exact public final Judgment card before interruption");
  assert.equal(query(`SELECT phase FROM rooms WHERE id=${quote(roomId)}`), "response",
    "the public trigger is initially offered from the canonical response phase");

  sql(`CREATE TRIGGER d101b_interrupt_post_judgement_gain BEFORE UPDATE OF hand_json ON players
    WHEN OLD.id=${quote(guo.id)}
    BEGIN SELECT RAISE(ABORT, 'd101b_injected_after_checkpoint_claim'); END`);
  try {
    const interrupted = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "trigger", code: game.code, token: guoMember.token,
        providerId: "guo_jia_jealousy_of_god" }),
    });
    assert.equal(interrupted.status, 500, await interrupted.text());
  } finally {
    sql("DROP TRIGGER IF EXISTS d101b_interrupt_post_judgement_gain");
  }

  const stranded = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE id=${quote(roomId)}`));
  assert.equal(stranded.phase, "resolving");
  assert.equal(JSON.parse(stranded.pending).kind, "judgement_effective_checkpoint");
  assert.equal(JSON.parse(stranded.pending).stage, "choice_recorded");
  assert.equal(JSON.parse(stranded.pending).continuation.finalCard.id, finalCardId);
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)), handBefore,
    "the injected exception occurs after the old trigger is claimed and before hand gain");
  assert.equal(roomCardCount(game.code, finalCardId), 0,
    "the private checkpoint exclusively holds the final card before its destination batch commits");

  const [recoveredOwner, recoveredObserver] = await Promise.all([
    state(game.code, guoMember.token),
    state(game.code, game.members[3].token),
  ]);
  assert.equal(recoveredOwner.status, 200);
  assert.equal(recoveredObserver.status, 200);
  assert.equal(roomCardCount(game.code, finalCardId), 1, "checkpoint recovery places the physical Judgment card exactly once");
  const finalHand = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`));
  assert.equal(finalHand, handBefore + 3, "the owner receives the chosen Judgment card and exactly one normal two-card draw");
  assert.ok(recoveredOwner.data.myHand.some((held) => held.id === finalCardId));
  assert.equal(recoveredOwner.data.timeline.filter((event) => event.type === "card" && event.privateHandTransfer?.cardId === finalCardId).length, 1,
    "the private arrival receipt is committed once");
  assert.equal(recoveredObserver.data.timeline.some((event) => event.privateHandTransfer), false,
    "the non-owner receives no private hand-arrival receipt");
  assert.doesNotMatch(JSON.stringify(recoveredObserver.data), /judgement_effective_checkpoint|destination_committed|choice_recorded/,
    "internal checkpoint details remain private");
});

test("D101-B recovers a declined final Judgment card with one public discard transition", {
  timeout: 30_000,
}, async () => {
  const lightning = card("Lightning", "d101-b-decline-lightning", "♠");
  const finalJudgement = { ...card("Dodge", "d101-b-decline-final", "♣"), rank: "7" };
  const prepared = await prepareGuoJudgement({ original: finalJudgement, purposeCard: lightning });
  const { game, guoMember, guo } = prepared;
  const observer = game.members[3];
  const draw = await request("draw", { code: game.code, token: guoMember.token, preserveResponse: true });
  assert.equal(draw.status, 200, JSON.stringify(draw.data));
  await passNegationWindows(game.code, game.members);
  const choice = await waitForState(game.code, guoMember.token,
    (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  assert.ok(choice.currentAction.triggerOptions.some((option) => option.effectId === "guo_jia_jealousy_of_god"));
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(game.code)}`);
  const handBefore = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`));
  const finalCardId = query(`SELECT json_extract(pending_json,'$.continuation.finalCard.id') FROM rooms WHERE id=${quote(roomId)}`);
  const finalEventId = query(`SELECT json_extract(pending_json,'$.readyAfterEventId') FROM rooms WHERE id=${quote(roomId)}`);
  const lightningRootEventId = choice.timeline.find((event) => event.type === "card" && event.card?.id === lightning.id && event.action === "activate")?.id;
  assert.equal(finalCardId, finalJudgement.id);
  assert.ok(lightningRootEventId);

  sql(`CREATE TRIGGER d101b_interrupt_declined_judgement_destination BEFORE UPDATE OF discard_json ON rooms
    WHEN OLD.id=${quote(roomId)}
    BEGIN SELECT RAISE(ABORT, 'd101b_injected_after_decline_claim'); END`);
  try {
    const interrupted = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "decline_trigger", code: game.code, token: guoMember.token }),
    });
    assert.equal(interrupted.status, 500, await interrupted.text());
  } finally {
    sql("DROP TRIGGER IF EXISTS d101b_interrupt_declined_judgement_destination");
  }

  const stranded = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE id=${quote(roomId)}`));
  assert.equal(stranded.phase, "resolving");
  assert.equal(JSON.parse(stranded.pending).stage, "choice_recorded");
  assert.equal(roomCardCount(game.code, finalCardId), 0,
    "a failed destination transaction leaves the held final card in the checkpoint only");

  const [recoveredOwner, recoveredObserver] = await Promise.all([
    state(game.code, guoMember.token), state(game.code, observer.token),
  ]);
  assert.equal(recoveredOwner.status, 200);
  assert.equal(recoveredObserver.status, 200);
  assert.equal(roomCardCount(game.code, finalCardId), 1);
  const finalHand = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`));
  assert.equal(finalHand, handBefore + 2, "declining does not add the final Judgment card to hand or draw twice");
  assert.equal(recoveredOwner.data.myHand.some((held) => held.id === finalCardId), false);
  const transitions = recoveredOwner.data.timeline.filter((event) => event.publicZoneTransition?.physicalCardId === finalCardId);
  assert.equal(transitions.length, 1, "the final card has one public delayed-Judgment-to-Discard transition");
  assert.equal(transitions[0].publicZoneTransition.from.zone, "JUDGEMENT");
  assert.equal(transitions[0].publicZoneTransition.to.zone, "DISCARD");
  assert.equal(transitions[0].publicZoneTransition.sourceEventId, finalEventId);
  assert.equal(transitions[0].publicZoneTransition.rootEventId, lightningRootEventId,
    "the transition keeps the original delayed-card causal root");
  assert.equal(recoveredObserver.data.timeline.some((event) => event.privateHandTransfer), false,
    "the observer receives no private hand-arrival receipt");
  assert.equal(recoveredObserver.data.timeline.filter((event) => event.publicZoneTransition?.physicalCardId === finalCardId).length, 1,
    "the discard transition is public exactly once for observers too");
  assert.doesNotMatch(JSON.stringify(recoveredObserver.data), /judgement_effective_checkpoint|destination_committed|choice_recorded/);
});

test("D101-B resumes failed Overindulgence and Rations after an interrupted delayed-card commit", {
  timeout: 45_000,
}, async () => {
  const cases = [
    { name: "overindulgence-obtain", purpose: "overindulgence", delayed: card("Overindulgence", "d101-b-overindulgence-obtain", "♠"), suit: "♣", phase: "discard", draws: 2, choice: "obtain" },
    { name: "overindulgence-decline", purpose: "overindulgence", delayed: card("Overindulgence", "d101-b-overindulgence-decline", "♠"), suit: "♣", phase: "discard", draws: 2, choice: "decline" },
    { name: "rations-obtain", purpose: "rations_depleted", delayed: card("RationsDepleted", "d101-b-rations-obtain", "♠"), suit: "♠", phase: "play", draws: 0, choice: "obtain" },
    { name: "rations-decline", purpose: "rations_depleted", delayed: card("RationsDepleted", "d101-b-rations-decline", "♠"), suit: "♠", phase: "play", draws: 0, choice: "decline" },
  ];
  const publicOutcomesByPurpose = new Map();
  for (const scenario of cases) {
    const finalJudgement = { ...card("Dodge", `d101-b-${scenario.name}-final`, scenario.suit), rank: "7" };
    const prepared = await prepareGuoJudgement({ original: finalJudgement, purposeCard: scenario.delayed });
    const { game, guoMember, guo } = prepared;
    const roomId = query(`SELECT id FROM rooms WHERE code=${quote(game.code)}`);
    const beforeHand = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`));
    const opened = await request("draw", { code: game.code, token: guoMember.token, preserveResponse: true });
    assert.equal(opened.status, 200, JSON.stringify(opened.data));
    await passNegationWindows(game.code, game.members);
    const choice = await waitForState(game.code, guoMember.token,
      (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
    assert.ok(choice.currentAction.triggerOptions.some((option) => option.effectId === "guo_jia_jealousy_of_god"));

    const triggerName = `d101b_interrupt_${scenario.name.replaceAll("-", "_")}_resume`;
    sql(`CREATE TRIGGER ${triggerName} BEFORE UPDATE OF discard_json ON rooms
      WHEN OLD.id=${quote(roomId)} AND json_extract(NEW.pending_json,'$.stage')='resume_draw'
      BEGIN SELECT RAISE(ABORT, 'd101b_injected_after_destination_before_delayed_commit'); END`);
    try {
      const interrupted = await fetch(`${baseUrl}/api/rooms`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(scenario.choice === "obtain"
          ? { action: "trigger", code: game.code, token: guoMember.token, providerId: "guo_jia_jealousy_of_god" }
          : { action: "decline_trigger", code: game.code, token: guoMember.token }),
      });
      assert.equal(interrupted.status, 500, await interrupted.text());
    } finally {
      sql(`DROP TRIGGER IF EXISTS ${triggerName}`);
    }

    const stranded = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE id=${quote(roomId)}`));
    assert.equal(stranded.phase, "resolving");
    assert.equal(JSON.parse(stranded.pending).stage, "destination_committed",
      `${scenario.name} choice and held final card are committed before delayed resolution retries`);
    assert.equal(JSON.parse(stranded.pending).choice, scenario.choice);
    assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)),
      beforeHand + (scenario.choice === "obtain" ? 1 : 0));
    assert.equal(roomCardCount(game.code, scenario.delayed.id), 0,
      `${scenario.name} remains logically owned by the typed continuation during the failed batch`);

    const [concurrentOwner, concurrentObserver] = await Promise.all([
      state(game.code, guoMember.token), state(game.code, game.members[3].token),
    ]);
    assert.equal(concurrentOwner.status, 200);
    assert.equal(concurrentObserver.status, 200);
    assert.ok(["resolving", scenario.phase].includes(concurrentOwner.data.phase), JSON.stringify(concurrentOwner.data));
    assert.ok(["resolving", scenario.phase].includes(concurrentObserver.data.phase), JSON.stringify(concurrentObserver.data));
    // One concurrent reader may have projected the pre-CAS resolving snapshot.
    // A subsequent ordinary read must observe or complete the same durable
    // checkpoint without duplicating the physical effects.
    const recoveredOwner = await waitForState(game.code, guoMember.token, (room) => room.phase === scenario.phase);
    const recoveredObserver = await state(game.code, game.members[3].token);
    assert.equal(recoveredObserver.status, 200);
    assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)),
      beforeHand + (scenario.choice === "obtain" ? 1 : 0) + scenario.draws,
      `${scenario.name} resumes its exact normal draw/skip policy once`);
    assert.equal(roomCardCount(game.code, finalJudgement.id), 1);
    assert.equal(roomCardCount(game.code, scenario.delayed.id), 1);
    assert.equal(discardIds(game.code).includes(scenario.delayed.id), true);
    assert.equal(recoveredOwner.timeline.filter((event) => event.publicZoneTransition?.physicalCardId === scenario.delayed.id).length, 1);
    assert.equal(recoveredObserver.data.timeline.filter((event) => event.publicZoneTransition?.physicalCardId === scenario.delayed.id).length, 1);
    const label = scenario.purpose === "overindulgence" ? "Overindulgence" : "Rations Depleted";
    const judgementOutcomes = recoveredOwner.timeline.filter((event) => event.publicFact?.category === "EFFECT_APPLIED"
      && event.publicFact?.effect?.kind === "judgement" && event.publicFact?.label === label);
    assert.equal(judgementOutcomes.length, 1,
      `${scenario.name} replay retains exactly one typed public Judgment outcome`);
    const delayedRoot = recoveredOwner.timeline.find((event) => event.type === "card"
      && event.card?.id === scenario.delayed.id && ["play", "activate", "reveal"].includes(event.action));
    assert.ok(delayedRoot, `${scenario.name} retains the original delayed-card root`);
    assert.equal(judgementOutcomes[0].publicFact.rootEventId, delayedRoot.id,
      `${scenario.name} outcome preserves the original causal root for ${scenario.choice}`);
    assert.ok(judgementOutcomes[0].publicFact.outcomeLabel.includes(`${label} ends.`),
      `${scenario.name} restores the canonical Judgment outcome copy`);
    assert.equal(judgementOutcomes[0].publicFact.committedOutcome, undefined,
      `${scenario.name} reuses the canonical public Judgment fact without inventing a second physical outcome`);
    const outcomeCopy = {
      category: judgementOutcomes[0].publicFact.category,
      label: judgementOutcomes[0].publicFact.label,
      outcomeLabel: judgementOutcomes[0].publicFact.outcomeLabel,
      effect: judgementOutcomes[0].publicFact.effect,
    };
    const previousOutcomeCopy = publicOutcomesByPurpose.get(scenario.purpose);
    if (previousOutcomeCopy) assert.deepEqual(outcomeCopy, previousOutcomeCopy,
      `${scenario.name} has the same committed public outcome for obtain and decline`);
    else publicOutcomesByPurpose.set(scenario.purpose, outcomeCopy);
    const observerOutcomes = recoveredObserver.data.timeline.filter((event) => event.publicFact?.category === "EFFECT_APPLIED"
      && event.publicFact?.effect?.kind === "judgement" && event.publicFact?.label === label);
    assert.equal(observerOutcomes.length, 1, `${scenario.name} outcome remains publicly visible after replay`);
    assert.equal(recoveredObserver.data.timeline.some((event) => event.privateHandTransfer), false);
    assert.doesNotMatch(JSON.stringify(recoveredObserver.data), /judgement_effective_checkpoint|destination_committed|choice_recorded/);
  }
});

test("D101-B a competing generic successor returns a stale POST without a phantom Judgment draw", {
  timeout: 30_000,
}, async () => {
  const { game, guoMember, guo, roomId, finalJudgement, drawCards, handBefore, originalCardIds } =
    await reachGuoDestinationCheckpoint("d101b-lost-cas");

  const genericSuccessorName = "d101b_generic_null_successor_before_resume_draw_commit";
  const competitorEventId = crypto.randomUUID();
  const competitorEvent = `@event:${JSON.stringify({ id: competitorEventId, message: "Guo Jia draws 2 cards." })}`;
  const competingHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(guo.id)}`));
  const competingHandJson = quote(JSON.stringify([...competingHand, ...drawCards]));
  sql(`CREATE TRIGGER ${genericSuccessorName} BEFORE UPDATE OF deck_json ON rooms
    WHEN OLD.id=${quote(roomId)} AND json_extract(OLD.pending_json,'$.stage')='resume_draw'
    BEGIN
      UPDATE rooms SET phase=NEW.phase, pending_json=NEW.pending_json, deck_json=NEW.deck_json,
        discard_json=NEW.discard_json, causal_envelope_json=NEW.causal_envelope_json,
        log_json=json_insert(OLD.log_json,'$[#]',${quote(competitorEvent)}) WHERE id=OLD.id;
      UPDATE players SET hand_json=${competingHandJson} WHERE id=${quote(guo.id)} AND room_id=OLD.id;
      SELECT RAISE(IGNORE);
    END`);
  try {
    const competing = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "draw", code: game.code, token: guoMember.token }),
    });
    const competingText = await competing.text();
    const competingData = competingText ? JSON.parse(competingText) : { body: "empty response" };
    assert.equal(competing.status, 409, JSON.stringify(competingData));
    assert.equal(competingData.stale, true, JSON.stringify(competingData));
    assert.ok(competingData.room, "a lost room CAS returns the fresh canonical room projection");
    assert.equal(competingData.room.phase, query(`SELECT phase FROM rooms WHERE id=${quote(roomId)}`));
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${genericSuccessorName}`);
  }

  const afterLoss = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE id=${quote(roomId)}`));
  assert.notEqual(afterLoss.phase, "resolving", "the successful competing transition remains committed");
  assert.equal(afterLoss.pending, null);
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)), handBefore + 3,
    "the competing transition owns both draw cards once; the losing checkpoint write does not overwrite it");
  for (const physical of [finalJudgement, ...drawCards]) assert.equal(roomCardCount(game.code, physical.id), 1,
    "the competing draw and losing checkpoint preserve exact physical-card ownership");
  assert.equal(Number(query(`SELECT COUNT(*) FROM rooms,json_each(log_json) WHERE rooms.id=${quote(roomId)}
    AND instr(json_each.value,${quote(competitorEventId)}) > 0`)), 1,
  "the fresh successor contains only the competing operation's public event witness");
  assert.deepEqual(JSON.parse(query(`SELECT json_group_array(card_id) FROM (
    SELECT json_extract(value,'$.id') AS card_id FROM rooms,json_each(deck_json) WHERE rooms.id=${quote(roomId)}
    UNION ALL SELECT json_extract(value,'$.id') FROM rooms,json_each(discard_json) WHERE rooms.id=${quote(roomId)}
    UNION ALL SELECT json_extract(value,'$.id') FROM players,json_each(hand_json) WHERE players.room_id=${quote(roomId)}
    UNION ALL SELECT json_extract(value,'$.id') FROM players,json_each(judgement_json) WHERE players.room_id=${quote(roomId)}
    UNION ALL SELECT json_extract(value,'$.id') FROM players,json_each(equipment_json) WHERE players.room_id=${quote(roomId)}
  )`)).sort(), originalCardIds, "checkpoint loss and winning recovery preserve exact physical-card conservation");
  const [owner, observer] = await Promise.all([state(game.code, guoMember.token), state(game.code, game.members[0].token)]);
  assert.ok(owner.data.myHand.some(({ id }) => id === finalJudgement.id));
  for (const hidden of drawCards) {
    assert.ok(owner.data.myHand.some(({ id }) => id === hidden.id));
    assert.equal(JSON.stringify(observer.data).includes(hidden.id), false,
      "the competing hand write remains private to Guo Jia");
  }
});

test("D101-B canonical scheduler treats a competing generic successor as a handled stale checkpoint", {
  timeout: 30_000,
}, async () => {
  const { game, guo, roomId, drawCards, handBefore } =
    await reachGuoDestinationCheckpoint("d101b-scheduler-lost-cas");
  const botId = query(`SELECT id FROM players WHERE room_id=${quote(roomId)} AND id<>${quote(guo.id)} ORDER BY seat LIMIT 1`);
  assert.ok(botId, "the scheduler fixture has a Bot admission while Guo Jia remains the canonical actor");
  sql(`UPDATE players SET controller_type='bot', token_hash='bot:no-login:' || id WHERE id=${quote(botId)}`);

  const genericSuccessorName = "d101b_scheduler_generic_null_successor_before_resume_draw_commit";
  const competitorEventId = crypto.randomUUID();
  const competitorEvent = `@event:${JSON.stringify({ id: competitorEventId, message: "Guo Jia draws 2 cards." })}`;
  const competingHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(guo.id)}`));
  const competingHandJson = quote(JSON.stringify([...competingHand, ...drawCards]));
  sql(`CREATE TRIGGER ${genericSuccessorName} BEFORE UPDATE OF deck_json ON rooms
    WHEN OLD.id=${quote(roomId)} AND json_extract(OLD.pending_json,'$.stage')='resume_draw'
    BEGIN
      UPDATE rooms SET phase=NEW.phase, pending_json=NEW.pending_json, deck_json=NEW.deck_json,
        discard_json=NEW.discard_json, causal_envelope_json=NEW.causal_envelope_json,
        log_json=json_insert(OLD.log_json,'$[#]',${quote(competitorEvent)}) WHERE id=OLD.id;
      UPDATE players SET hand_json=${competingHandJson} WHERE id=${quote(guo.id)} AND room_id=OLD.id;
      SELECT RAISE(IGNORE);
    END`);
  try {
    const wake = await runBotScheduler({
      roomCode: game.code,
      maxRoomsPerWakeup: 1,
      maxStepsPerWakeup: 1,
      captureDiagnostics: true,
    });
    assert.equal(wake.status, 200, JSON.stringify(wake.data));
    assert.equal(wake.data.diagnostics.some((event) => event.event === "bot_scheduler_error"), false,
      JSON.stringify(wake.data.diagnostics));
    assert.equal(wake.data.failed, 0, JSON.stringify(wake.data));
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${genericSuccessorName}`);
  }

  const afterWake = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json) FROM rooms WHERE id=${quote(roomId)}`));
  assert.notEqual(afterWake.phase, "resolving", "the competing canonical successor remains committed");
  assert.equal(afterWake.pending, null);
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)), handBefore + 3,
    "the scheduler does not replay the competing draw after reconciling the stale checkpoint");
  assert.equal(Number(query(`SELECT COUNT(*) FROM rooms,json_each(log_json) WHERE rooms.id=${quote(roomId)}
    AND instr(json_each.value,${quote(competitorEventId)}) > 0`)), 1,
  "the successor retains exactly one public event witness");
});

test("D101-B a winning room checkpoint rolls back when its required player CAS is suppressed", {
  timeout: 30_000,
}, async () => {
  const { game, guoMember, guo, roomId, finalJudgement, drawCards, handBefore } =
    await reachGuoDestinationCheckpoint("d101b-suppressed-player");
  const suppressedPlayerWrite = "d101b_suppress_winning_resume_draw_player_cas";
  sql(`CREATE TRIGGER ${suppressedPlayerWrite} BEFORE UPDATE OF hand_json ON players
    WHEN OLD.id=${quote(guo.id)} AND OLD.room_id=${quote(roomId)}
    BEGIN SELECT RAISE(IGNORE); END`);
  try {
    const interrupted = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "draw", code: game.code, token: guoMember.token }),
    });
    assert.equal(interrupted.status, 500, await interrupted.text());
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${suppressedPlayerWrite}`);
  }

  const rolledBack = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'deck',deck_json)
    FROM rooms WHERE id=${quote(roomId)}`));
  assert.equal(rolledBack.phase, "resolving");
  assert.equal(JSON.parse(rolledBack.pending).stage, "resume_draw",
    "the winning room write and its event witness roll back with the suppressed required player write");
  assert.deepEqual(JSON.parse(rolledBack.deck), drawCards,
    "the draw cards stay in the deck after the atomic checkpoint rollback");
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(guo.id)}`)), handBefore + 1,
    "the final Judgment card remains owned once and the normal draw is absent");
  for (const physical of [finalJudgement, ...drawCards]) assert.equal(roomCardCount(game.code, physical.id), 1);
});

test("D101-B recovers Lightning transfer and hit into its exact next owner or Legacy reaction", {
  timeout: 30_000,
}, async () => {
  const missFinal = { ...card("Dodge", "d101-b-lightning-miss-final", "♦"), rank: "8" };
  const missed = await prepareGuoJudgement({ original: missFinal, purposeCard: card("Lightning", "d101-b-lightning-miss", "♠") });
  const missRoomId = query(`SELECT id FROM rooms WHERE code=${quote(missed.game.code)}`);
  const recipient = missed.game.room.players.find((player) => player.seat === missed.guo.seat + 1);
  assert.ok(recipient);
  const missBeforeHand = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(missed.guo.id)}`));
  assert.equal((await request("draw", { code: missed.game.code, token: missed.guoMember.token, preserveResponse: true })).status, 200);
  await passNegationWindows(missed.game.code, missed.game.members);
  await waitForState(missed.game.code, missed.guoMember.token,
    (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  sql(`CREATE TRIGGER d101b_interrupt_lightning_transfer BEFORE UPDATE OF judgement_json ON players
    WHEN OLD.id=${quote(recipient.id)}
    BEGIN SELECT RAISE(ABORT, 'd101b_injected_before_lightning_transfer'); END`);
  try {
    const interrupted = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "trigger", code: missed.game.code, token: missed.guoMember.token,
        providerId: "guo_jia_jealousy_of_god" }),
    });
    assert.equal(interrupted.status, 500, await interrupted.text());
  } finally {
    sql("DROP TRIGGER IF EXISTS d101b_interrupt_lightning_transfer");
  }
  const missCheckpoint = JSON.parse(query(`SELECT json_object('pending', pending_json) FROM rooms WHERE id=${quote(missRoomId)}`)).pending;
  const missContinuation = JSON.parse(missCheckpoint);
  assert.equal(missContinuation.stage, "destination_committed");
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(missed.guo.id)}`)), missBeforeHand + 1);
  assert.equal(roomCardCount(missed.game.code, missFinal.id), 1);
  assert.equal(roomCardCount(missed.game.code, missContinuation.continuation.judgement.resume.delayedCard.id), 0);
  const [missOwner, missObserver] = await Promise.all([
    state(missed.game.code, missed.guoMember.token), state(missed.game.code, missed.game.members[3].token),
  ]);
  const transferredLightning = missContinuation.continuation.judgement.resume.delayedCard;
  assert.equal(missOwner.status, 200); assert.equal(missObserver.status, 200);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players,json_each(players.judgement_json)
    WHERE players.room_id=${quote(missRoomId)} AND json_extract(json_each.value,'$.id')=${quote(transferredLightning.id)}`)), 1,
  "missed Lightning is transferred to exactly one real Judgement Zone");
  assert.ok(JSON.parse(query(`SELECT judgement_json FROM players WHERE id=${quote(recipient.id)}`)).some(({ id }) => id === transferredLightning.id));
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(missed.guo.id)}`)), missBeforeHand + 3,
    "a missed Lightning transfers once before the ordinary two-card draw resumes");
  assert.equal(missOwner.data.timeline.filter((event) => event.publicZoneTransition?.physicalCardId === transferredLightning.id).length, 1);
  assert.equal(missObserver.data.timeline.some((event) => event.privateHandTransfer), false);

  const hitFinal = { ...card("Dodge", "d101-b-lightning-hit-final", "♠"), rank: "7" };
  const hit = await prepareGuoJudgement({ original: hitFinal, purposeCard: card("Lightning", "d101-b-lightning-hit", "♠") });
  sql(`UPDATE players SET hp=4,max_hp=4 WHERE id=${quote(hit.guo.id)}`);
  const hitRoomId = query(`SELECT id FROM rooms WHERE code=${quote(hit.game.code)}`);
  const hitBeforeHand = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(hit.guo.id)}`));
  assert.equal((await request("draw", { code: hit.game.code, token: hit.guoMember.token, preserveResponse: true })).status, 200);
  await passNegationWindows(hit.game.code, hit.game.members);
  await waitForState(hit.game.code, hit.guoMember.token,
    (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  sql(`CREATE TRIGGER d101b_interrupt_lightning_hit BEFORE UPDATE OF hp ON players
    WHEN OLD.id=${quote(hit.guo.id)}
    BEGIN SELECT RAISE(ABORT, 'd101b_injected_before_lightning_damage_commit'); END`);
  try {
    const interrupted = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "trigger", code: hit.game.code, token: hit.guoMember.token,
        providerId: "guo_jia_jealousy_of_god" }),
    });
    assert.equal(interrupted.status, 500, await interrupted.text());
  } finally {
    sql("DROP TRIGGER IF EXISTS d101b_interrupt_lightning_hit");
  }
  const hitCheckpoint = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(hitRoomId)}`));
  assert.equal(hitCheckpoint.stage, "destination_committed");
  assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(hit.guo.id)}`)), 4,
    "the aborted D1 batch leaves HP and delayed-card ownership unchanged");
  const [hitOwner, hitObserver] = await Promise.all([
    state(hit.game.code, hit.guoMember.token), state(hit.game.code, hit.game.members[3].token),
  ]);
  assert.equal(hitOwner.status, 200); assert.equal(hitObserver.status, 200);
  assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(hit.guo.id)}`)), 1);
  assert.equal(hitOwner.data.currentAction?.kind, "trigger", JSON.stringify(hitOwner.data.currentAction));
  assert.equal(hitOwner.data.currentAction.triggerEvent, "damage_suffered");
  assert.equal(hitOwner.data.currentAction.actorId, hit.guo.id);
  assert.ok(hitOwner.data.currentAction.triggerOptions.some((option) => option.effectId === "guo_jia_legacy"));
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(hit.guo.id)}`)), hitBeforeHand + 1,
    "normal draw waits until the exact Legacy damage reaction is resolved");
  const hitLightning = hitCheckpoint.continuation.judgement.resume.delayedCard;
  assert.equal(roomCardCount(hit.game.code, hitLightning.id), 1);
  assert.equal(discardIds(hit.game.code).filter((id) => id === hitLightning.id).length, 1);
  assert.equal(hitOwner.data.timeline.filter((event) => event.publicZoneTransition?.physicalCardId === hitLightning.id).length, 1);
  assert.equal(hitObserver.data.timeline.some((event) => event.privateHandTransfer), false);
});

test("D101-B atomically discards untransferable Lightning and resumes lethal hit through rescue", {
  timeout: 60_000,
}, async () => {
  const missFinal = { ...card("Dodge", "d101-b-lightning-no-recipient-final", "♦"), rank: "8" };
  const missed = await prepareGuoJudgement({ original: missFinal, purposeCard: card("Lightning", "d101-b-lightning-no-recipient", "♠") });
  const unavailableLightning = new Map();
  for (const player of missed.game.room.players) {
    if (player.id === missed.guo.id) continue;
    const alreadyHeld = card("Lightning", `d101-b-existing-lightning-${player.seat}`, "♠");
    unavailableLightning.set(player.id, alreadyHeld);
    setJudgement(player.id, [alreadyHeld]);
  }
  const beforeHand = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(missed.guo.id)}`));
  assert.equal((await request("draw", { code: missed.game.code, token: missed.guoMember.token, preserveResponse: true })).status, 200);
  await passNegationWindows(missed.game.code, missed.game.members);
  await waitForState(missed.game.code, missed.guoMember.token,
    (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  const missSettled = await requestAndSettle("trigger", {
    code: missed.game.code, token: missed.guoMember.token, providerId: "guo_jia_jealousy_of_god",
  });
  assert.equal(missSettled.status, 200, JSON.stringify(missSettled.data));
  assert.equal(missSettled.data.room.phase, "play");
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(missed.guo.id)}`)), beforeHand + 3,
    "a no-recipient Lightning miss completes one normal draw after the obtained final card");
  const untransferable = card("Lightning", "d101-b-lightning-no-recipient", "♠");
  assert.equal(discardIds(missed.game.code).filter((id) => id === untransferable.id).length, 1);
  assert.equal(roomCardCount(missed.game.code, missFinal.id), 1);
  for (const [playerId, held] of unavailableLightning) {
    assert.ok(JSON.parse(query(`SELECT judgement_json FROM players WHERE id=${quote(playerId)}`)).some(({ id }) => id === held.id));
  }
  const missObserver = (await state(missed.game.code, missed.game.members[3].token)).data;
  assert.equal(missObserver.timeline.some((event) => event.privateHandTransfer), false);
  assert.doesNotMatch(JSON.stringify(missObserver), /judgement_effective_checkpoint|destination_committed|choice_recorded/);

  const lethalFinal = { ...card("Dodge", "d101-b-lightning-lethal-final", "♠"), rank: "7" };
  const lethal = await prepareGuoJudgement({ original: lethalFinal, purposeCard: card("Lightning", "d101-b-lightning-lethal", "♠") });
  sql(`UPDATE players SET hero='zhao-yun' WHERE id=${quote(lethal.sima.id)}`);
  const rescuers = lethal.game.room.players.filter((player) => player.id !== lethal.guo.id);
  for (const player of rescuers) {
    setHand(player.id, [card("Peach", `d101-b-lightning-rescue-${player.seat}`, "♥")], 4, 4);
  }
  const lethalRoomId = query(`SELECT id FROM rooms WHERE code=${quote(lethal.game.code)}`);
  const lethalBeforeHand = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(lethal.guo.id)}`));
  assert.equal((await request("draw", { code: lethal.game.code, token: lethal.guoMember.token, preserveResponse: true })).status, 200);
  await passNegationWindows(lethal.game.code, lethal.game.members);
  await waitForState(lethal.game.code, lethal.guoMember.token,
    (room) => room.currentAction?.kind === "trigger" && room.currentAction.triggerEvent === "judgement_effective");
  sql(`CREATE TRIGGER d101b_interrupt_lethal_lightning BEFORE UPDATE OF hp ON players
    WHEN OLD.id=${quote(lethal.guo.id)}
    BEGIN SELECT RAISE(ABORT, 'd101b_injected_before_lethal_lightning_commit'); END`);
  try {
    const interrupted = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "trigger", code: lethal.game.code, token: lethal.guoMember.token,
        providerId: "guo_jia_jealousy_of_god" }),
    });
    assert.equal(interrupted.status, 500, await interrupted.text());
  } finally {
    sql("DROP TRIGGER IF EXISTS d101b_interrupt_lethal_lightning");
  }
  assert.equal(JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(lethalRoomId)}`)).stage, "destination_committed");
  assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(lethal.guo.id)}`)), 3,
    "the injected batch abort leaves the target alive and the delayed card in its checkpoint");
  const [lethalOwner, lethalObserver] = await Promise.all([
    state(lethal.game.code, lethal.guoMember.token), state(lethal.game.code, lethal.game.members[3].token),
  ]);
  assert.equal(lethalOwner.status, 200); assert.equal(lethalObserver.status, 200);
  assert.equal(lethalOwner.data.phase, "dying");
  assert.equal(lethalOwner.data.currentAction?.kind, "dying");
  assert.equal(lethalOwner.data.pendingDying?.targetId, lethal.guo.id);
  assert.equal(lethalOwner.data.pendingDying?.recoveryNeeded, 1);
  assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(lethal.guo.id)}`)), 0);
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(lethal.guo.id)}`)), lethalBeforeHand + 1,
    "the normal Draw Phase remains paused at the canonical rescue boundary");
  const lethalCard = card("Lightning", "d101-b-lightning-lethal", "♠");
  assert.equal(discardIds(lethal.game.code).filter((id) => id === lethalCard.id).length, 1);
  assert.equal(roomCardCount(lethal.game.code, lethalFinal.id), 1);
  assert.equal(lethalObserver.data.timeline.some((event) => event.privateHandTransfer), false);
  assert.doesNotMatch(JSON.stringify(lethalObserver.data), /judgement_effective_checkpoint|destination_committed|choice_recorded/);

  const rescueOptions = await Promise.all(lethal.game.members.map(async (member) => ({
    member, view: await state(lethal.game.code, member.token),
  })));
  const rescuer = rescueOptions.find(({ view }) => view.data.isMyAction && view.data.currentAction?.kind === "dying");
  assert.ok(rescuer, JSON.stringify(rescueOptions.map(({ member, view }) => ({ name: member.name, phase: view.data.phase,
    currentAction: view.data.currentAction?.kind, isMyAction: view.data.isMyAction }))));
  const peach = rescuer.view.data.myHand.find((held) => held.kind === "Peach");
  assert.ok(peach, `the actual Dying responder ${rescuer.member.name} has a legal rescue card`);
  const saved = await requestAndSettle("give_peach", {
    code: lethal.game.code, token: rescuer.member.token, cardId: peach.id,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.room.players.find((player) => player.id === lethal.guo.id).hp, 1);
  assert.equal(saved.data.room.players.find((player) => player.id === lethal.guo.id).alive, true);
  assert.equal(saved.data.room.pendingDying, null);
  assert.equal(saved.data.room.currentAction?.triggerOptions?.length, 0,
    "the rescue player's view does not receive Guo Jia's private Legacy option");
  const guoAfterRescue = (await state(lethal.game.code, lethal.guoMember.token)).data;
  assert.equal(guoAfterRescue.currentAction?.kind, "trigger");
  assert.equal(guoAfterRescue.currentAction.triggerEvent, "damage_suffered");
  assert.equal(guoAfterRescue.currentAction.actorId, lethal.guo.id);
  assert.ok(guoAfterRescue.currentAction.triggerOptions.some((option) => option.effectId === "guo_jia_legacy"));
  assert.equal(discardIds(lethal.game.code).filter((id) => id === lethalCard.id).length, 1,
    "rescue and Legacy continuation do not repeat the Lightning discard");
});

test("attack_dodged trigger continuation reopens every synthetic provider through Worker/D1", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host");
  const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && alicePlayer);

  // The test-only trigger registry is inert unless these markers are persisted
  // in the isolated room, so this exercises the same live discovery path as a
  // future equipment or hero capability without adding a Standard card.
  setEquipment(hostPlayer.id, {
    armor: card("NioShield", "test-trigger-a-equipped"),
    defensiveHorse: card("NioShield", "test-trigger-b-equipped"),
  });
  setHand(hostPlayer.id, [card("Attack", "trigger-chain")], 4, 4);
  setHand(alicePlayer.id, [card("Dodge", "trigger-chain")], 4, 4);
  setTurn(game.code, hostPlayer.seat);

  const attack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-trigger-chain", targetId: alicePlayer.id });
  assert.equal(attack.status, 200);
  assert.equal(attack.data.room.pendingAttack.actorId, alicePlayer.id);

  const dodged = await requestAndSettle("respond", { code: game.code, token: alice.token, cardId: "dodge-trigger-chain" });
  assert.equal(dodged.status, 200);
  const offered = await state(game.code, host.token);
  assert.equal(offered.data.currentAction.kind, "trigger");
  assert.deepEqual(offered.data.currentAction.triggerOptions.map((option) => option.effectId), ["test_attack_dodged_a", "test_attack_dodged_b"]);

  const afterA = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_attack_dodged_a" });
  assert.equal(afterA.status, 200);
  assert.equal(afterA.data.room.currentAction.kind, "trigger");
  assert.deepEqual(afterA.data.room.currentAction.triggerOptions.map((option) => option.effectId), ["test_attack_dodged_b"], "provider A is excluded when the same event reopens");
  const reopened = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(reopened.resolvedEffectIds, ["test_attack_dodged_a"]);

  const afterB = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_attack_dodged_b" });
  assert.equal(afterB.status, 200);
  assert.equal(afterB.data.room.phase, "play-struck", "the original Attack-dodged continuation resumes after trigger exhaustion");
  assert.equal(afterB.data.room.pending, null);
  assert.equal(afterB.data.room.currentAction.kind, "turn");
  assert.equal(afterB.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4, "a continue_event reaction does not add damage");
  const triggerResolutions = afterB.data.room.log.filter((entry) => /resolves an optional reaction/.test(entry));
  assert.equal(triggerResolutions.length, 2, "each synthetic provider resolves exactly once");
  const persisted = query(`SELECT phase || ':' || COALESCE(pending_json, '') FROM rooms WHERE code=${quote(game.code)}`);
  assert.match(persisted, /^play-struck:$/, "the room is not stranded in response or resolving");
});

test("damage_about_to_apply trigger exhaustion resumes original Attack damage once", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host");
  const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && alicePlayer);
  sql(`UPDATE players SET hero=NULL WHERE id=${quote(alicePlayer.id)}`);

  setEquipment(hostPlayer.id, {
    armor: card("NioShield", "test-trigger-a-equipped"),
    defensiveHorse: card("NioShield", "test-trigger-b-equipped"),
  });
  setHand(hostPlayer.id, [card("Attack", "damage-trigger-chain")], 4, 4);
  setHand(alicePlayer.id, [], 4, 4);
  setTurn(game.code, hostPlayer.seat);

  const attack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-damage-trigger-chain", targetId: alicePlayer.id });
  assert.equal(attack.status, 200);
  assert.equal(attack.data.room.currentAction.kind, "trigger");
  assert.deepEqual(attack.data.room.currentAction.triggerOptions.map((option) => option.effectId), ["test_damage_about_to_apply_a", "test_damage_about_to_apply_b"]);
  assert.equal(attack.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4, "damage is deferred while reactions are open");

  const afterA = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_damage_about_to_apply_a" });
  assert.equal(afterA.status, 200);
  assert.equal(afterA.data.room.currentAction.kind, "trigger");
  assert.deepEqual(afterA.data.room.currentAction.triggerOptions.map((option) => option.effectId), ["test_damage_about_to_apply_b"], "provider A is excluded when the damage event reopens");
  const reopened = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(reopened.resolvedEffectIds, ["test_damage_about_to_apply_a"]);
  assert.equal(afterA.data.room.players.find((player) => player.id === alicePlayer.id).hp, 4, "reopening does not apply damage early");

  const afterB = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_damage_about_to_apply_b" });
  assert.equal(afterB.status, 200);
  assert.equal(afterB.data.room.phase, "play-struck", "the original Attack continuation resumes after trigger exhaustion");
  assert.equal(afterB.data.room.pending, null);
  assert.equal(afterB.data.room.currentAction.kind, "turn");
  assert.equal(afterB.data.room.players.find((player) => player.id === alicePlayer.id).hp, 3, "original Attack damage is applied exactly once");
  assert.equal(afterB.data.room.log.filter((entry) => /Alice takes 1 damage\./.test(entry)).length, 1, "the damage transition is recorded exactly once");
  assert.equal(afterB.data.room.log.filter((entry) => /resolves an optional reaction/.test(entry)).length, 2, "each synthetic provider resolves exactly once");
  const persisted = query(`SELECT phase || ':' || COALESCE(pending_json, '') FROM rooms WHERE code=${quote(game.code)}`);
  assert.match(persisted, /^play-struck:$/, "the room is not stranded in response or resolving");
});

test("lethal damage trigger exhaustion enters shared Dying and Peach rescue exactly once", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, , bob] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer] = game.room.players;
  assert.ok(hostPlayer && alicePlayer && bobPlayer);

  setEquipment(hostPlayer.id, {
    armor: card("NioShield", "test-trigger-a-lethal-equipped"),
    defensiveHorse: card("NioShield", "test-trigger-b-lethal-equipped"),
  });
  setHand(hostPlayer.id, [card("Attack", "lethal-damage-trigger-chain")], 4, 4);
  setHand(alicePlayer.id, [], 1, 4);
  setHand(bobPlayer.id, [card("Peach", "lethal-rescue")], 4, 4);
  setTurn(game.code, hostPlayer.seat);

  const attack = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-lethal-damage-trigger-chain", targetId: alicePlayer.id });
  assert.equal(attack.status, 200);
  const attackEnvelope = attack.data.room.causalEnvelope;
  assert.ok(attackEnvelope, "Attack root envelope is persisted at the real response boundary");
  assert.equal(attackEnvelope.frames.length, 1);
  assert.deepEqual(attack.data.room.currentAction.triggerOptions.map((option) => option.effectId), ["test_damage_about_to_apply_a", "test_damage_about_to_apply_b"]);

  await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_damage_about_to_apply_a" });
  const afterB = await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_damage_about_to_apply_b" });
  assert.equal(afterB.status, 200);
  assert.equal(afterB.data.room.phase, "dying");
  assert.equal(afterB.data.room.pending?.kind, "dying");
  assert.equal(afterB.data.room.currentAction.kind, "dying");
  assert.equal(afterB.data.room.pendingDying.targetId, alicePlayer.id);
  const dyingEnvelope = afterB.data.room.causalEnvelope;
  assert.ok(dyingEnvelope, "lethal Damage/Dying keeps the persisted envelope");
  assert.equal(dyingEnvelope.interactionId, attackEnvelope.interactionId);
  assert.equal(dyingEnvelope.activeFrameId, attackEnvelope.activeFrameId);
  assert.equal(dyingEnvelope.frames.find((frame) => frame.frameId === dyingEnvelope.activeFrameId).stage, "DYING");
  assert.equal(dyingEnvelope.frames.find((frame) => frame.frameId === dyingEnvelope.activeFrameId).origin.originalTargetIds[0], alicePlayer.id);
  assert.equal(afterB.data.room.players.find((player) => player.id === alicePlayer.id).hp, 0);
  assert.equal(afterB.data.room.players.find((player) => player.id === alicePlayer.id).alive, true, "shared Dying keeps the target rescuable");
  assert.equal(afterB.data.room.log.filter((entry) => /Alice takes 1 damage/.test(entry)).length, 1);
  assert.equal(afterB.data.room.log.filter((entry) => /enters Dying/.test(entry)).length, 1);
  assert.equal(afterB.data.room.log.filter((entry) => /resolves an optional reaction/.test(entry)).length, 2);
  assert.equal(afterB.data.room.log.filter((entry) => /Peach rescue begins/.test(entry)).length, 1);

  const rescued = await requestAndSettle("give_peach", { code: game.code, token: bob.token, cardId: "peach-lethal-rescue" });
  assert.equal(rescued.status, 200);
  assert.equal(rescued.data.room.players.find((player) => player.id === alicePlayer.id).hp, 1);
  assert.equal(rescued.data.room.players.find((player) => player.id === alicePlayer.id).alive, true);
  assert.equal(rescued.data.room.pendingDying, null);
  assert.equal(rescued.data.room.causalEnvelope, null, "settled lethal Interaction clears its envelope after rescue");
  const rescueRecoveryFacts = rescued.data.room.timeline.filter((event) => event.publicFact?.visibility === "PUBLIC"
    && event.publicFact.committedOutcome?.changes?.some((change) => change.kind === "HP_RECOVERED" && change.playerId === alicePlayer.id));
  assert.equal(rescueRecoveryFacts.length, 1, "the committed recovery H4 fact survives retirement of the settled Dying envelope");
  assert.equal(rescueRecoveryFacts[0].publicFact.committedOutcome.changes[0].amount, 1, "the public result carries the actual recovered HP");
  assertPublicOutcomeHasH4Owner(rescued.data.room, rescueRecoveryFacts[0].id);
  assert.equal(rescued.data.room.currentAction.kind, "turn");
  assert.equal(rescued.data.room.log.filter((entry) => /Alice takes 1 damage/.test(entry)).length, 1, "rescue does not replay damage");
  assert.equal(rescued.data.room.log.filter((entry) => /enters Dying/.test(entry)).length, 1, "Dying begins once");
  const persisted = query(`SELECT phase || ':' || COALESCE(pending_json, '') FROM rooms WHERE code=${quote(game.code)}`);
  assert.match(persisted, /^play-struck:$/, "the shared rescue pipeline returns to the turn sequence");

  setEquipment(hostPlayer.id, {});
  const freshAttack = card("Attack", "fresh-root-after-rescue");
  const freshDodge = card("Dodge", "fresh-root-after-rescue-dodge");
  setHand(hostPlayer.id, [freshAttack], 4, 4);
  setHand(alicePlayer.id, [freshDodge], 4, 4);
  setTurn(game.code, hostPlayer.seat);
  const reopened = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: freshAttack.id, targetId: alicePlayer.id });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.data));
  assert.notEqual(reopened.data.room.causalEnvelope.interactionId, attackEnvelope.interactionId, "a settled root is not reused");
  assert.notEqual(reopened.data.room.causalEnvelope.activeFrameId, attackEnvelope.activeFrameId, "a fresh root gets a fresh frame");
});

test("saved sequential Dying: Dying uses one ordered rescue pass and does not revisit a passed actor", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice, bob, carol] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer, carolPlayer] = game.room.players;
  setHand(hostPlayer.id, [card("Attack", "ordered-rescue"), card("Peach", "host-unused")], 4, 4);
  setHand(alicePlayer.id, [], -1, 4);
  sql(`UPDATE players SET role='Rebel' WHERE id=${quote(alicePlayer.id)}`);
  setDeck(game.code, [card("Dodge", "rebel-reward-1"), card("Attack", "rebel-reward-2"), card("Peach", "rebel-reward-3")]);
  setHand(bobPlayer.id, [card("Peach", "ordered-bob")], 4, 4);
  setHand(carolPlayer.id, [card("Peach", "ordered-carol")], 4, 4);
  setTurn(game.code, hostPlayer.seat);
  await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-ordered-rescue", targetId: alicePlayer.id });
  await takeDamageIfPending(game.code, alice.token);
  restoreSequentialDyingFixture(game.code, hostPlayer.id);
  assert.equal((await state(game.code, host.token)).data.players.find((player) => player.id === alicePlayer.id).hp, -2);
  await requestAndSettle("skip_rescue", { code: game.code, token: host.token });
  const bobPrompt = await state(game.code, bob.token);
  assert.equal(bobPrompt.data.actionPlayerId, bobPlayer.id);
  const partial = await requestAndSettle("give_peach", { code: game.code, token: bob.token, cardId: "peach-ordered-bob" });
  assert.equal(partial.data.room.players.find((player) => player.id === alicePlayer.id).hp, -1);
  const carolPrompt = await state(game.code, carol.token);
  assert.equal(carolPrompt.data.actionPlayerId, carolPlayer.id, "partial rescue advances to the next actor after Bob finishes his only Peach");
  const orderedPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(orderedPending.actorId, carolPlayer.id, "Host is not revisited");
  assert.deepEqual(orderedPending.remainingIds, []);
  await requestAndSettle("skip_rescue", { code: game.code, token: carol.token });
  const defeated = await waitForState(game.code, host.token, (room) => !room.players.find((player) => player.id === alicePlayer.id).alive);
  assert.equal(defeated.players.find((player) => player.id === alicePlayer.id).role, "Rebel");
  const rawRewardEvents = defeated.timeline.filter((event) => event.publicFact?.committedOutcome?.source.label === "Rebel Defeat Reward");
  assert.equal(rawRewardEvents.length, 1, "the committed reward result is persisted as one public event before snapshot projection");
  const rewardFact = [...(defeated.presentationSnapshot?.retainedPublicEventFacts ?? []), ...(defeated.presentationSnapshot?.publicEventFacts ?? [])]
    .find((fact) => fact.committedOutcome?.source.label === "Rebel Defeat Reward");
  assert.ok(rewardFact, "the shared public snapshot retains the persisted reward outcome after Dying defeat");
  const attackRoots = defeated.timeline.filter((event) => event.type === "card" && event.action === "play" && event.card?.id === "attack-ordered-rescue");
  assert.equal(attackRoots.length, 1, "the original Attack remains present as the public causal root");
  assert.equal(rewardFact.rootEventId, attackRoots[0].id, "the committed reward remains linked to the original Attack root");
  assert.deepEqual(rewardFact.committedOutcome.changes, [
    { kind: "CARD_DRAWN", playerId: hostPlayer.id, amount: 3, fromZone: "DECK", toZone: "HAND" },
  ], "the public result reports the actual reward draw count without card identities");
  const rewardNarration = derivePublicInteractionNarration({
    snapshot: defeated.presentationSnapshot,
    players: defeated.players,
    rootEventId: rewardFact.rootEventId,
    interactionId: rewardFact.identity.interactionId,
    rootFrameId: rewardFact.identity.rootFrameId,
    eventId: rewardFact.eventId,
  });
  assert.match(rewardNarration?.headline ?? "", /Host.*drew 3 cards/);
  assert.equal(JSON.stringify(rewardFact).includes("rebel-reward-"), false, "the public result never reveals drawn card identities");
  const observer = (await state(game.code, bob.token)).data;
  const observerReward = derivePublicInteractionNarration({
    snapshot: observer.presentationSnapshot,
    players: observer.players,
    rootEventId: rewardFact.rootEventId,
    interactionId: rewardFact.identity.interactionId,
    rootFrameId: rewardFact.identity.rootFrameId,
    eventId: rewardFact.eventId,
  });
  assert.equal(observerReward?.headline, rewardNarration?.headline, "the public reward H4 is identical for a second viewer");
});

test("saved sequential Dying: the current Dying actor may give multiple Peaches consecutively", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice, bob] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer] = game.room.players;
  setHand(hostPlayer.id, [card("Attack", "consecutive-rescue")], 4, 4);
  setHand(alicePlayer.id, [], -1, 4);
  setHand(bobPlayer.id, [card("Peach", "consecutive-1"), card("Peach", "consecutive-2"), card("Peach", "consecutive-3")], 4, 4);
  setTurn(game.code, hostPlayer.seat);
  await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-consecutive-rescue", targetId: alicePlayer.id });
  await takeDamageIfPending(game.code, alice.token);
  restoreSequentialDyingFixture(game.code, bobPlayer.id);
  for (const [index, id] of ["peach-consecutive-1", "peach-consecutive-2", "peach-consecutive-3"].entries()) {
    const result = await requestAndSettle("give_peach", { code: game.code, token: bob.token, cardId: id });
    assert.equal(result.status, 200);
    const hp = result.data.room.players.find((player) => player.id === alicePlayer.id).hp;
    assert.equal(hp, [-1, 0, 1][index]);
    if (index < 2) assert.equal(result.data.room.actionPlayerId, bobPlayer.id, "Bob remains the rescue actor between consecutive Peaches");
  }
  assert.equal((await state(game.code, alice.token)).data.pendingDying, null);
});

test("saved sequential Dying: a Dying actor may stop after a partial Peach without being revisited", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice, bob, carol] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer, carolPlayer] = game.room.players;
  setHand(hostPlayer.id, [card("Attack", "early-stop")], 4, 4);
  setHand(alicePlayer.id, [], -1, 4);
  setHand(bobPlayer.id, [card("Peach", "early-stop-1"), card("Peach", "early-stop-2"), card("Peach", "early-stop-3")], 4, 4);
  setHand(carolPlayer.id, [card("Peach", "early-stop-carol")], 4, 4);
  setTurn(game.code, hostPlayer.seat);
  await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-early-stop", targetId: alicePlayer.id });
  await takeDamageIfPending(game.code, alice.token);
  restoreSequentialDyingFixture(game.code, bobPlayer.id);

  await requestAndSettle("skip_rescue", { code: game.code, token: host.token });
  const partial = await requestAndSettle("give_peach", { code: game.code, token: bob.token, cardId: "peach-early-stop-1" });
  assert.equal(partial.data.room.players.find((player) => player.id === alicePlayer.id).hp, -1);
  assert.equal(partial.data.room.actionPlayerId, bobPlayer.id);
  const stopped = await requestAndSettle("skip_rescue", { code: game.code, token: bob.token });
  const carolPrompt = await state(game.code, carol.token);
  assert.equal(carolPrompt.data.actionPlayerId, carolPlayer.id);
  assert.equal(stopped.data.room.players.find((player) => player.id === bobPlayer.id).handCount, 2);
  const stoppedPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(stoppedPending.actorId, carolPlayer.id, "Bob is not revisited after ending his opportunity");
});

test("stale and concurrent response submissions claim each transition once", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer] = game.room.players;
  assert.ok(hostPlayer && alicePlayer && bobPlayer);

  setHand(hostPlayer.id, [card("Attack", "stale-response")], 4, 4);
  setHand(alicePlayer.id, [card("Dodge", "stale-response")], 4, 4);
  setHand(bobPlayer.id, [card("Peach", "stale-response-rescue")], 4, 4);
  setTurn(game.code, hostPlayer.seat);

  const opened = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-stale-response", targetId: alicePlayer.id });
  assert.equal(opened.status, 200);
  const root = opened.data.room.causalEnvelope;
  assert.ok(root, "the stale-response test starts from a real causal root");
  const rootIdentity = {
    interactionId: root.interactionId,
    frameId: root.activeFrameId,
    checkpointId: root.checkpoint.checkpointId,
    presentationRevision: root.presentationRevision,
  };
  const staleContext = {
    actionRevision: opened.data.room.actionRevision,
    meId: hostPlayer.id,
    phase: "play",
    pendingKind: null,
    actorId: hostPlayer.id,
  };
  const prompt = await state(game.code, alice.token);
  assert.equal(prompt.data.actionPlayerId, alicePlayer.id);

  const stale = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: "dodge-stale-response", context: staleContext });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.stale, true);
  assert.equal(stale.data.room.pendingAttack.actorId, alicePlayer.id);
  assert.deepEqual({
    interactionId: stale.data.room.causalEnvelope.interactionId,
    frameId: stale.data.room.causalEnvelope.activeFrameId,
    checkpointId: stale.data.room.causalEnvelope.checkpoint.checkpointId,
    presentationRevision: stale.data.room.causalEnvelope.presentationRevision,
  }, rootIdentity, "a stale request leaves the real causal identity unchanged");
  const stalePending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.equal(stalePending.continuation.causal.interactionId, rootIdentity.interactionId);
  assert.equal(stalePending.continuation.causal.frameId, rootIdentity.frameId);
  assert.equal(query(`SELECT COUNT(*) FROM players,json_each(players.hand_json) WHERE players.id=${quote(alicePlayer.id)} AND json_extract(value,'$.id')='dodge-stale-response'`), "1", "the stale request does not consume the Dodge");

  const context = {
    actionRevision: prompt.data.actionRevision,
    meId: alicePlayer.id,
    phase: prompt.data.phase,
    pendingKind: "response",
    actorId: alicePlayer.id,
  };
  const results = await Promise.all([
    requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: "dodge-stale-response", context }),
    requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: "dodge-stale-response", context }),
  ]);
  assert.equal(results.filter((result) => result.status === 200).length, 1, "exactly one duplicate response claims the Attack");
  const losers = results.filter((result) => result.status === 409);
  assert.equal(losers.length, 1, "exactly one duplicate loses the Attack claim");
  assert.equal(losers[0].data.stale, true, "the losing duplicate is reported stale");
  assert.ok(losers[0].data.room, "the stale response includes a fresh room projection");
  assert.deepEqual(losers[0].data.room.myHand, [], "the losing response does not leak another private hand");
  assert.ok(losers[0].data.room.players.every((player) => player.handCards.length === 0), "the stale response keeps all other hands private");
  const settledEnvelopeJson = query(`SELECT causal_envelope_json FROM rooms WHERE code=${quote(game.code)}`);
  if (settledEnvelopeJson) assert.equal(JSON.parse(settledEnvelopeJson).interactionId, rootIdentity.interactionId, "a duplicate cannot create a second causal root");

  const finished = await state(game.code, host.token);
  assert.equal(finished.data.players.find((player) => player.id === alicePlayer.id).hp, 4);
  assert.equal(finished.data.log.filter((entry) => /Alice plays Dodge and blocks the Attack/.test(entry)).length, 1, "Dodge is consumed and logged once");
  assert.equal(discardIds(game.code).filter((id) => id === "dodge-stale-response").length, 1, "the Dodge enters discard once");
  assert.notEqual(finished.data.phase, "resolving");
  assert.equal(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`), "", "the response does not strand the room");
});

test("interrupted Dodge against a converted Attack remains retryable in a long room", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [attacker, defender] = game.members;
  const [source, target] = game.room.players;
  const attack = { ...card("Dodge", "interrupted-dodge-attack"), rank: "2", suit: "♥" };
  const dodge = { ...card("Dodge", "interrupted-dodge-response"), rank: "J", suit: "♦" };
  sql(`UPDATE players SET hero='zhao-yun', equipment_json='{}' WHERE id=${quote(source.id)};
    UPDATE players SET hero='zhen-ji', equipment_json='{}' WHERE id=${quote(target.id)};`);
  setHand(source.id, [attack], 4, 4);
  setHand(target.id, [dodge], 3, 3);
  setTurn(game.code, source.seat, "play");
  const history = Array.from({ length: 198 }, (_, index) => `@event:${JSON.stringify({
    id: `interrupted-dodge-history-${index}`, message: `Committed public history ${index}`,
  })}`);
  sql(`UPDATE rooms SET log_json=${quote(JSON.stringify(history))} WHERE code=${quote(game.code)}`);
  const opened = await requestAndSettle("play_card", { code: game.code, token: attacker.token, cardId: attack.id, playAs: "attack", targetId: target.id });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const before = (await state(game.code, defender.token)).data;
  assert.equal(before.currentAction.requirement, "dodge");
  const snapshot = () => query(`SELECT json_object('phase',phase,'pending',pending_json,'log',log_json,'discard',discard_json,'causal',causal_envelope_json) FROM rooms WHERE code=${quote(game.code)}`);
  const beforeCommit = snapshot();
  const context = { actionRevision: before.actionRevision, meId: target.id, phase: "response", pendingKind: "response", actorId: target.id };
  const payload = { code: game.code, token: defender.token, providerId: "card", cardId: dodge.id, context };
  const respond = () => request("respond", payload);

  // Abort the card write after the room statement. An earlier standalone
  // phase claim would survive this failure and strand the response.
  sql(`CREATE TRIGGER interrupted_dodge_payment BEFORE UPDATE OF hand_json ON players
    WHEN OLD.id=${quote(target.id)} AND NEW.hand_json IS NOT OLD.hand_json
    BEGIN SELECT RAISE(ABORT, 'injected interrupted Dodge payment'); END;`);
  try {
    const interrupted = await fetch(new URL("/api/rooms", process.env.GAME_TEST_URL ?? "http://localhost:3137"), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "respond", ...payload }),
    });
    assert.equal(interrupted.status, 500);
    await interrupted.body?.cancel();
    assert.equal(snapshot(), beforeCommit, "a failed write leaves the exact room response retryable");
    const refreshed = (await state(game.code, defender.token)).data;
    assert.equal(refreshed.actionRevision, before.actionRevision);
    assert.equal(refreshed.currentAction.requirement, "dodge");
    assert.ok(refreshed.myHand.some(({ id }) => id === dodge.id));
    assert.ok(!discardIds(game.code).includes(dodge.id));
  } finally {
    sql("DROP TRIGGER interrupted_dodge_payment");
  }

  const replay = await Promise.all([respond(), respond()]);
  assert.deepEqual(replay.map(({ status }) => status).sort(), [200, 409]);
  const after = (await state(game.code, defender.token)).data;
  assert.equal(after.phase, "play-struck");
  assert.equal(after.players.find(({ id }) => id === target.id).hp, 3);
  assert.equal(after.myHand.length, 0);
  assert.equal(discardIds(game.code).filter((id) => id === dodge.id).length, 1);
  assert.equal(roomCardCount(game.code, dodge.id), 1);
  const cards = after.timeline.filter((event) => event.action === "play" && event.card?.id === dodge.id);
  assert.equal(cards.length, 1, "the committed Dodge is recorded once");
  assert.equal(cards[0].attackDodgeResponse?.counterRelation, "BLOCKS_TARGET_EFFECT", "canonical presentation proof survives the atomic commit");
  assert.equal(cards[0].attackDodgeResponse?.responseActorId, target.id);
});

test("FIX9 Group stale response preserves causal identity and card state", { timeout: 30_000 }, async () => {
  const opened = await openGanglieGroup({ kind: "RainingArrows", suffix: "fix8-group-stale", judge: { ...card("Dodge", "fix8-group-stale-judge"), suit: "♥", rank: "2" } });
  const advanced = await requestAndSettle("decline_trigger", { code: opened.code, token: opened.targetMember.token });
  assert.equal(advanced.status, 200, JSON.stringify(advanced.data));
  const prompt = await state(opened.code, opened.bobMember.token);
  assert.equal(prompt.data.currentAction.kind, "response");
  const root = prompt.data.causalEnvelope;
  const identity = { interactionId: root.interactionId, frameId: root.activeFrameId, checkpointId: root.checkpoint.checkpointId, presentationRevision: root.presentationRevision };
  const stale = await requestAndSettle("respond", { code: opened.code, token: opened.bobMember.token, providerId: "card", cardId: `${opened.required.toLowerCase()}-fix8-group-stale-bob`, context: { actionRevision: "stale-fix8-group", meId: opened.bob.id, phase: "response", pendingKind: "response", actorId: opened.bob.id } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.stale, true);
  assert.deepEqual({ interactionId: stale.data.room.causalEnvelope.interactionId, frameId: stale.data.room.causalEnvelope.activeFrameId, checkpointId: stale.data.room.causalEnvelope.checkpoint.checkpointId, presentationRevision: stale.data.room.causalEnvelope.presentationRevision }, identity);
  assert.equal(query(`SELECT COUNT(*) FROM players,json_each(players.hand_json) WHERE players.id=${quote(opened.bob.id)} AND json_extract(value,'$.id')='${opened.required.toLowerCase()}-fix8-group-stale-bob'`), "1");
});

test("FIX9 ordinary Duel stale response preserves causal identity before valid progression", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice] = game.members;
  const [source, target] = game.room.players;
  const duel = card("Duel", "fix8-duel-stale");
  const attack = card("Attack", "fix8-duel-stale-response");
  setHand(source.id, [duel], 4, 4); setHand(target.id, [attack], 4, 4); setTurn(game.code, source.seat);
  const opened = await request("play_card", { code: game.code, token: host.token, cardId: duel.id, targetId: target.id });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const root = opened.data.room.causalEnvelope;
  const identity = { interactionId: root.interactionId, frameId: root.activeFrameId, checkpointId: root.checkpoint.checkpointId, presentationRevision: root.presentationRevision };
  const stale = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: attack.id, context: { actionRevision: "stale-fix8-duel", meId: target.id, phase: "response", pendingKind: "response", actorId: target.id } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.stale, true);
  assert.deepEqual({ interactionId: stale.data.room.causalEnvelope.interactionId, frameId: stale.data.room.causalEnvelope.activeFrameId, checkpointId: stale.data.room.causalEnvelope.checkpoint.checkpointId, presentationRevision: stale.data.room.causalEnvelope.presentationRevision }, identity);
  assert.equal(query(`SELECT COUNT(*) FROM players,json_each(players.hand_json) WHERE players.id=${quote(target.id)} AND json_extract(value,'$.id')='${attack.id}'`), "1");
  await advanceNegationWindow(game.code, host.token, opened.data.room.currentAction.negationWindowId);
  const prompt = await state(game.code, alice.token);
  const valid = await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: attack.id, context: { actionRevision: prompt.data.actionRevision, meId: target.id, phase: prompt.data.phase, pendingKind: "response", actorId: target.id }, preserveResponse: true });
  assert.equal(valid.status, 200, JSON.stringify(valid.data));
  assert.equal(valid.data.room.causalEnvelope.interactionId, identity.interactionId);
  assert.equal(valid.data.room.causalEnvelope.frames.length, 1);
});

test("FIX9 Group duplicate response race advances one participant once", { timeout: 30_000 }, async () => {
  const opened = await openGanglieGroup({ kind: "RainingArrows", suffix: "fix9-group-race", judge: { ...card("Dodge", "fix9-group-race-judge"), suit: "♥", rank: "2" } });
  const advanced = await requestAndSettle("decline_trigger", { code: opened.code, token: opened.targetMember.token });
  assert.equal(advanced.status, 200, JSON.stringify(advanced.data));
  const prompt = await state(opened.code, opened.bobMember.token);
  const context = { actionRevision: prompt.data.actionRevision, meId: opened.bob.id, phase: prompt.data.phase, pendingKind: "response", actorId: opened.bob.id };
  const results = await Promise.all([
    requestAndSettle("respond", { code: opened.code, token: opened.bobMember.token, providerId: "card", cardId: `${opened.required.toLowerCase()}-fix9-group-race-bob`, context, preserveResponse: true }),
    requestAndSettle("respond", { code: opened.code, token: opened.bobMember.token, providerId: "card", cardId: `${opened.required.toLowerCase()}-fix9-group-race-bob`, context, preserveResponse: true }),
  ]);
  assert.equal(results.filter((result) => result.status === 200).length, 1, JSON.stringify(results));
  assert.equal(results.filter((result) => result.status === 409 && result.data.stale).length, 1, JSON.stringify(results));
  assert.equal(query(`SELECT COUNT(*) FROM players,json_each(players.hand_json) WHERE players.id=${quote(opened.bob.id)} AND json_extract(value,'$.id')='${opened.required.toLowerCase()}-fix9-group-race-bob'`), "0");
  const after = await state(opened.code, opened.bobMember.token);
  assert.equal(after.data.causalEnvelope.frames.length, 2, "FIX14 retains the settled Damage child in the public causal history");
  assert.equal(after.data.causalEnvelope.interactionId, prompt.data.causalEnvelope.interactionId);
  assert.equal(after.data.causalEnvelope.activeFrameId, prompt.data.causalEnvelope.activeFrameId);
});

test("FIX9 ordinary Duel duplicate response race advances one exchange once", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice] = game.members;
  const [source, target] = game.room.players;
  const duel = card("Duel", "fix9-duel-race");
  const attack = card("Attack", "fix9-duel-race-response");
  const sourceAttack = card("Attack", "fix9-duel-race-source-response");
  setHand(source.id, [duel, sourceAttack], 4, 4); setHand(target.id, [attack], 4, 4); setTurn(game.code, source.seat);
  const opened = await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: duel.id, targetId: target.id, preserveResponse: true });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  await advanceNegationWindow(game.code, host.token, opened.data.room.currentAction.negationWindowId);
  const prompt = await state(game.code, alice.token);
  const context = { actionRevision: prompt.data.actionRevision, meId: target.id, phase: prompt.data.phase, pendingKind: "response", actorId: target.id };
  const results = await Promise.all([
    requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: attack.id, context, preserveResponse: true }),
    requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: attack.id, context, preserveResponse: true }),
  ]);
  assert.equal(results.filter((result) => result.status === 200).length, 1, JSON.stringify(results));
  assert.equal(results.filter((result) => result.status === 409 && result.data.stale).length, 1, JSON.stringify(results));
  assert.equal(query(`SELECT COUNT(*) FROM players,json_each(players.hand_json) WHERE players.id=${quote(target.id)} AND json_extract(value,'$.id')='${attack.id}'`), "0");
  const after = await state(game.code, host.token);
  assert.equal(after.data.pendingDuel.actorId, source.id);
  assert.equal(after.data.causalEnvelope.frames.length, 1);
  assert.equal(after.data.causalEnvelope.interactionId, prompt.data.causalEnvelope.interactionId);
  assert.equal(after.data.causalEnvelope.activeFrameId, prompt.data.causalEnvelope.activeFrameId);
});

test("stale and concurrent trigger submissions execute optional reactions once", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, alice] = game.members;
  const hostPlayer = game.room.players.find((player) => player.name === "Host");
  const alicePlayer = game.room.players.find((player) => player.name === "Alice");
  assert.ok(hostPlayer && alicePlayer);

  setEquipment(hostPlayer.id, {
    armor: card("NioShield", "test-trigger-a-equipped"),
    defensiveHorse: card("NioShield", "test-trigger-b-equipped"),
  });
  setHand(hostPlayer.id, [card("Attack", "stale-trigger")], 4, 4);
  setHand(alicePlayer.id, [card("Dodge", "stale-trigger")], 4, 4);
  setTurn(game.code, hostPlayer.seat);

  await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-stale-trigger", targetId: alicePlayer.id });
  await requestAndSettle("respond", { code: game.code, token: alice.token, providerId: "card", cardId: "dodge-stale-trigger" });
  const offered = await state(game.code, host.token);
  assert.equal(offered.data.currentAction.kind, "trigger");
  const context = {
    actionRevision: offered.data.actionRevision,
    meId: hostPlayer.id,
    phase: offered.data.phase,
    pendingKind: "trigger",
    actorId: hostPlayer.id,
  };

  const results = await Promise.all([
    requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_attack_dodged_a", context }),
    requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_attack_dodged_a", context }),
  ]);
  assert.equal(results.filter((result) => result.status === 200).length, 1, "exactly one duplicate trigger claims the event");
  assert.equal(results.filter((result) => result.status === 409 && result.data.stale).length, 1, "the losing trigger is reported stale");

  const afterA = await state(game.code, host.token);
  assert.deepEqual(afterA.data.currentAction.triggerOptions.map((option) => option.effectId), ["test_attack_dodged_b"]);
  assert.equal(afterA.data.log.filter((entry) => /resolves an optional reaction/.test(entry)).length, 1, "the trigger executes once");
  const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`));
  assert.deepEqual(pending.resolvedEffectIds, ["test_attack_dodged_a"]);

  const finished = await requestAndSettle("decline_trigger", { code: game.code, token: host.token });
  assert.equal(finished.status, 200);
  assert.equal(finished.data.room.phase, "play-struck");
  assert.equal(finished.data.room.pending, null);
  assert.notEqual(finished.data.room.phase, "resolving");
  assert.equal(finished.data.room.log.filter((entry) => /resolves an optional reaction/.test(entry)).length, 1);
});

test("concurrent lethal damage continuation enters Dying once and accepts one rescue", { timeout: 30_000 }, async () => {
  const game = await createHumanGame();
  const [host, , bob] = game.members;
  const [hostPlayer, alicePlayer, bobPlayer] = game.room.players;
  assert.ok(hostPlayer && alicePlayer && bobPlayer);

  setEquipment(hostPlayer.id, {
    armor: card("NioShield", "test-trigger-a-equipped"),
    defensiveHorse: card("NioShield", "test-trigger-b-equipped"),
  });
  setHand(hostPlayer.id, [card("Attack", "double-lethal")], 4, 4);
  setHand(alicePlayer.id, [], 1, 4);
  setHand(bobPlayer.id, [card("Peach", "double-lethal")], 4, 4);
  setTurn(game.code, hostPlayer.seat);

  await requestAndSettle("play_card", { code: game.code, token: host.token, cardId: "attack-double-lethal", targetId: alicePlayer.id });
  await requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_damage_about_to_apply_a" });
  const beforeFinal = (await state(game.code, host.token)).data;
  const damageContext = { actionRevision: beforeFinal.actionRevision, meId: beforeFinal.meId,
    phase: beforeFinal.phase, pendingKind: beforeFinal.pending.kind, actorId: beforeFinal.actionPlayerId };
  const results = await Promise.all([
    requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_damage_about_to_apply_b", context: damageContext }),
    requestAndSettle("trigger", { code: game.code, token: host.token, providerId: "test_damage_about_to_apply_b", context: damageContext }),
  ]);
  assert.equal(results.filter((result) => result.status === 200).length, 1);
  assert.equal(results.filter((result) => result.status === 409 && result.data.stale).length, 1);

  const dying = await state(game.code, bob.token);
  assert.equal(dying.data.phase, "dying");
  assert.equal(dying.data.log.filter((entry) => /Alice takes 1 damage/.test(entry)).length, 1);
  assert.equal(dying.data.log.filter((entry) => /enters Dying/.test(entry)).length, 1);
  assert.equal(dying.data.players.find((player) => player.id === alicePlayer.id).hp, 0);

  const rescueContext = {
    actionRevision: dying.data.actionRevision,
    meId: dying.data.meId,
    phase: dying.data.phase,
    pendingKind: dying.data.pending?.kind,
    actorId: dying.data.actionPlayerId,
    windowId: dying.data.currentAction.sharedWindow.windowId,
  };
  const rescues = await Promise.all([
    requestAndSettle("give_peach", { code: game.code, token: bob.token, cardId: "peach-double-lethal", context: rescueContext }),
    requestAndSettle("give_peach", { code: game.code, token: bob.token, cardId: "peach-double-lethal", context: rescueContext }),
  ]);
  assert.ok(rescues.some((result) => result.status === 200), JSON.stringify(rescues));
  assert.ok(rescues.every((result) => [200, 409].includes(result.status)), "identical pending intent is idempotent; settled stale retry may reject");
  const finished = await state(game.code, host.token);
  assert.equal(finished.data.players.find((player) => player.id === alicePlayer.id).hp, 1);
  assert.equal(finished.data.log.filter((entry) => /Alice takes 1 damage/.test(entry)).length, 1);
  assert.equal(finished.data.log.filter((entry) => /Peach rescue begins/.test(entry)).length, 1);
  assert.equal(discardIds(game.code).filter((id) => id === "peach-double-lethal").length, 1);
  assert.notEqual(finished.data.phase, "resolving");
  assert.equal(query(`SELECT pending_json FROM rooms WHERE code=${quote(game.code)}`), "");
});

test("Dying rescue resumes a global response chain and victory stops it immediately", { timeout: 30_000 }, async () => {
  const rescuedGame = await createHumanGame();
  const [host, , bob, carol] = rescuedGame.members; const [hostPlayer, alicePlayer, bobPlayer, carolPlayer] = rescuedGame.room.players;
  setHand(hostPlayer.id, [card("BarbarianInvasion", "rescue-chain")], 5, 5); setHand(alicePlayer.id, [], 1, 4); setHand(bobPlayer.id, [card("Peach", "rescue-chain")], 4, 4); setHand(carolPlayer.id, [card("Attack", "rescue-chain")], 4, 4); setTurn(rescuedGame.code, hostPlayer.seat);
  sql(`UPDATE rooms SET discard_json='[]' WHERE code=${quote(rescuedGame.code)}`);
  const started = await requestAndSettle("play_card", { code: rescuedGame.code, token: host.token, cardId: "barbarianinvasion-rescue-chain" });
  const dying = started;
  assert.equal(dying.data.room.phase, "dying"); assert.equal(dying.data.room.pendingGroup.cardKind, "BarbarianInvasion", "the AOE sequence remains visible through Dying rescue"); assert.deepEqual(discardIds(rescuedGame.code), []);
  const bobPrompt = await state(rescuedGame.code, bob.token); assert.equal(bobPrompt.data.isMyAction, true); assert.equal(bobPrompt.data.pendingDying.targetId, alicePlayer.id);
  const rescued = await requestAndSettle("give_peach", { code: rescuedGame.code, token: bob.token, cardId: "peach-rescue-chain" });
  assert.equal(rescued.data.room.phase, "response"); assert.equal(rescued.data.room.actionPlayerId, carolPlayer.id); assert.equal(rescued.data.room.turnSeat, hostPlayer.seat);
  assert.equal(rescued.data.room.players.find(p => p.id === bobPlayer.id).hp, 3);
  assert.deepEqual(discardIds(rescuedGame.code), [], "the rescue Peach remains part of the active AOE sequence");
  const bobResponded = await requestAndSettle("decline_response", { code: rescuedGame.code, token: bob.token });
  assert.equal(bobResponded.status, 409);
  const chainFinished = await requestAndSettle("respond", { code: rescuedGame.code, token: carol.token, cardId: "attack-rescue-chain" });
  assert.equal(chainFinished.data.room.phase, "play"); assert.equal(chainFinished.data.room.turnSeat, hostPlayer.seat); assert.equal(chainFinished.data.room.players.find((player) => player.id === alicePlayer.id).hp, 1);
  assert.deepEqual(discardIds(rescuedGame.code), ["barbarianinvasion-rescue-chain", "peach-rescue-chain", "attack-rescue-chain"], "AOE, rescue, and response cards enter discard together after the chain finishes");

  const victoryGame = await createHumanGame();
  const [winner] = victoryGame.members; const [lord, lastRebel, loyalistOne, loyalistTwo] = victoryGame.room.players;
  sql(`UPDATE players SET role='Lord' WHERE id=${quote(lord.id)}; UPDATE players SET role='Rebel' WHERE id=${quote(lastRebel.id)}; UPDATE players SET role='Loyalist' WHERE id IN (${quote(loyalistOne.id)},${quote(loyalistTwo.id)})`);
  setHand(lord.id, [card("BarbarianInvasion", "winning-chain")], 5, 5); setHand(lastRebel.id, [], 1, 4); setHand(loyalistOne.id, [], 4, 4); setHand(loyalistTwo.id, [], 4, 4); setTurn(victoryGame.code, lord.seat);
  const winningCard = await requestAndSettle("play_card", { code: victoryGame.code, token: winner.token, cardId: "barbarianinvasion-winning-chain" });
  const victory = winningCard;
  assert.equal(victory.status, 200); assert.equal(victory.data.room.status, "finished"); assert.equal(victory.data.room.phase, "finished"); assert.equal(victory.data.room.pendingGroup, null);
  assert.equal(victory.data.room.players.find((player) => player.id === loyalistOne.id).hp, 4); assert.equal(victory.data.room.players.find((player) => player.id === loyalistTwo.id).hp, 4);
  assert.ok(victory.data.room.timeline.some((event) => /Lord and Loyalist victory/.test(event.message ?? "")));
  assert.equal(discardIds(victoryGame.code).filter((id) => id === "barbarianinvasion-winning-chain").length, 1, "victory commits the held global card exactly once");
  assert.equal((await requestAndSettle("draw", { code: victoryGame.code, token: winner.token })).status, 409, "no action is accepted after victory");
});

test("classic role deaths apply cleanup, rewards, penalties, and victory rules", { timeout: 30_000 }, async () => {
  const loyalistPenaltyGame = await createHumanGame();
  const [lordMember, loyalistMember, , traitorTargetMember] = loyalistPenaltyGame.members;
  const [lord, loyalist, rebel, traitor] = loyalistPenaltyGame.room.players;
  sql(`UPDATE players SET role='Lord' WHERE id=${quote(lord.id)}; UPDATE players SET role='Loyalist' WHERE id=${quote(loyalist.id)}; UPDATE players SET role='Rebel' WHERE id=${quote(rebel.id)}; UPDATE players SET role='Renegade' WHERE id=${quote(traitor.id)}`);
  setHand(lord.id, [card("Attack", "loyalist-penalty"), card("DrawTwo", "lord-discard"), card("Dismantle", "lord-discard")], 5, 5);
  setHand(loyalist.id, [card("DrawTwo", "defeated-discard"), card("Dismantle", "defeated-discard")], 1, 4);
  setEquipment(lord.id, { weapon: card("ZhugeCrossbow", "lord-penalty") }); setEquipment(loyalist.id, { weapon: card("ZhugeCrossbow", "defeated-discard") });
  setHand(rebel.id, [], 4, 4); setHand(traitor.id, [], 4, 4); setTurn(loyalistPenaltyGame.code, lord.seat);
  await requestAndSettle("play_card", { code: loyalistPenaltyGame.code, token: lordMember.token, cardId: "attack-loyalist-penalty", targetId: loyalist.id });
  await takeDamageIfPending(loyalistPenaltyGame.code, loyalistMember.token);
  const penalisedState = await state(loyalistPenaltyGame.code, lordMember.token);
  const penalised = { status: penalisedState.status, data: { room: penalisedState.data } };
  assert.equal(penalised.status, 200); assert.equal(penalised.data.room.status, "playing");
  assert.equal(penalised.data.room.myHand.length, 0, "the Lord discards every remaining hand card after defeating a Loyalist");
  assert.equal(penalised.data.room.players.find((player) => player.id === loyalist.id).alive, false);
  assert.equal(penalised.data.room.players.find((player) => player.id === loyalist.id).handCount, 0, "a defeated player's hand is cleared");
  assert.deepEqual(penalised.data.room.players.find((player) => player.id === lord.id).equipmentCards, [], "the Lord's Loyalist-kill penalty clears equipment");
  assert.deepEqual(penalised.data.room.players.find((player) => player.id === loyalist.id).equipmentCards, [], "a defeated player's equipment is cleared");
  assert.ok(discardIds(loyalistPenaltyGame.code).includes("zhugecrossbow-lord-penalty"));
  assert.ok(discardIds(loyalistPenaltyGame.code).includes("zhugecrossbow-defeated-discard"));
  assert.ok(penalised.data.room.timeline.some((event) => event.type === "cards" && event.action === "discard" && event.player === "Host" && event.cards.length === 2));
  assert.ok(penalised.data.room.timeline.some((event) => event.type === "cards" && event.action === "discard" && event.player === "Alice" && event.cards.length === 2));
  assert.ok(penalised.data.room.timeline.some((event) => /Lord's penalty/.test(event.message ?? "")));

  setHand(lord.id, [card("Attack", "traitor-no-reward"), card("DrawTwo", "traitor-no-reward")], 5, 5);
  setHand(traitor.id, [card("Dismantle", "traitor-defeated")], 1, 4); setTurn(loyalistPenaltyGame.code, lord.seat);
  await requestAndSettle("play_card", { code: loyalistPenaltyGame.code, token: lordMember.token, cardId: "attack-traitor-no-reward", targetId: traitor.id });
  await takeDamageIfPending(loyalistPenaltyGame.code, traitorTargetMember.token);
  const noTraitorReward = { data: { room: (await state(loyalistPenaltyGame.code, lordMember.token)).data } };
  assert.equal(noTraitorReward.data.room.myHand.length, 1, "defeating the Traitor grants no cards and applies no penalty");
  assert.equal(noTraitorReward.data.room.players.find((player) => player.id === traitor.id).handCount, 0);

  const nonLordGame = await createHumanGame();
  const [rebelMember, loyalistTargetMember] = nonLordGame.members; const [rebelKiller, loyalistTarget, livingLord, livingTraitor] = nonLordGame.room.players;
  sql(`UPDATE players SET role='Rebel' WHERE id=${quote(rebelKiller.id)}; UPDATE players SET role='Loyalist' WHERE id=${quote(loyalistTarget.id)}; UPDATE players SET role='Lord' WHERE id=${quote(livingLord.id)}; UPDATE players SET role='Renegade' WHERE id=${quote(livingTraitor.id)}`);
  setHand(rebelKiller.id, [card("Attack", "nonlord-loyalist"), card("DrawTwo", "nonlord-keeps")], 4, 4); setHand(loyalistTarget.id, [], 1, 4); setHand(livingLord.id, [], 5, 5); setHand(livingTraitor.id, [], 4, 4); setTurn(nonLordGame.code, rebelKiller.seat);
  await requestAndSettle("play_card", { code: nonLordGame.code, token: rebelMember.token, cardId: "attack-nonlord-loyalist", targetId: loyalistTarget.id });
  await takeDamageIfPending(nonLordGame.code, loyalistTargetMember.token);
  const unpenalised = { data: { room: (await state(nonLordGame.code, rebelMember.token)).data } };
  assert.equal(unpenalised.data.room.myHand.length, 1, "a non-Lord receives no penalty for defeating a Loyalist");

  const rebelRewardGame = await createHumanGame();
  const [traitorMember, rebelTargetMember] = rebelRewardGame.members; const [traitorKiller, rebelTarget, rewardLord, rewardLoyalist] = rebelRewardGame.room.players;
  sql(`UPDATE players SET role='Renegade' WHERE id=${quote(traitorKiller.id)}; UPDATE players SET role='Rebel' WHERE id=${quote(rebelTarget.id)}; UPDATE players SET role='Lord' WHERE id=${quote(rewardLord.id)}; UPDATE players SET role='Loyalist' WHERE id=${quote(rewardLoyalist.id)}`);
  setHand(traitorKiller.id, [card("Attack", "rebel-reward"), card("DrawTwo", "reward-kept")], 4, 4); setHand(rebelTarget.id, [], 1, 4); setHand(rewardLord.id, [], 5, 5); setHand(rewardLoyalist.id, [], 4, 4); setTurn(rebelRewardGame.code, traitorKiller.seat);
  await requestAndSettle("play_card", { code: rebelRewardGame.code, token: traitorMember.token, cardId: "attack-rebel-reward", targetId: rebelTarget.id });
  await takeDamageIfPending(rebelRewardGame.code, rebelTargetMember.token);
  const rewarded = { data: { room: (await state(rebelRewardGame.code, traitorMember.token)).data } };
  assert.equal(rewarded.data.room.myHand.length, 4, "a Traitor also draws three cards for defeating a Rebel");
  assert.ok(rewarded.data.room.timeline.some((event) => /draws 3 reward cards/.test(event.message ?? "")));
  const rewardArrivals = rewarded.data.room.timeline.filter((event) => event.type === "card" && event.privateHandTransfer);
  assert.equal(rewardArrivals.length, 3, "the committed Rebel reward has one owner-private receipt per card");
  assert.ok(rewardArrivals.every((event) => event.privateHandTransfer.recipientId === traitorKiller.id
    && event.privateHandTransfer.sourceZone === "deck"
    && rewarded.data.room.myHand.some((held) => held.id === event.card.id)));
  const rewardObserver = (await state(rebelRewardGame.code, rebelTargetMember.token)).data;
  assert.equal(rewardObserver.timeline.some((event) => event.privateHandTransfer), false);
  assert.ok(rewardArrivals.every((event) => !JSON.stringify(rewardObserver).includes(event.card.id)));

  const traitorVictoryGame = await createHumanGame();
  const [finalLordMember, traitorWinner] = traitorVictoryGame.members; const [finalLord, finalTraitor, deadRebel, deadLoyalist] = traitorVictoryGame.room.players;
  sql(`UPDATE players SET role='Lord' WHERE id=${quote(finalLord.id)}; UPDATE players SET role='Renegade' WHERE id=${quote(finalTraitor.id)}; UPDATE players SET role='Rebel',alive=0,hp=0,hand_json='[]' WHERE id=${quote(deadRebel.id)}; UPDATE players SET role='Loyalist',alive=0,hp=0,hand_json='[]' WHERE id=${quote(deadLoyalist.id)}`);
  setHand(finalLord.id, [], 1, 5); setHand(finalTraitor.id, [card("Attack", "traitor-victory")], 4, 4); setTurn(traitorVictoryGame.code, finalTraitor.seat);
  await requestAndSettle("play_card", { code: traitorVictoryGame.code, token: traitorWinner.token, cardId: "attack-traitor-victory", targetId: finalLord.id });
  const traitorVictory = await takeDamageIfPending(traitorVictoryGame.code, finalLordMember.token);
  assert.equal(traitorVictory.data.room.status, "finished"); assert.equal(traitorVictory.data.room.phase, "finished"); assert.equal(traitorVictory.data.room.pending, null); assert.equal(traitorVictory.data.room.currentAction.actorId, null); assert.equal(traitorVictory.data.room.currentAction.kind, "none"); assert.ok(traitorVictory.data.room.timeline.some((event) => /Traitor victory/.test(event.message ?? "")));

  const rebelVictoryGame = await createHumanGame();
  const [fallenLordMember, falseTraitor] = rebelVictoryGame.members; const [fallenLord, attackingTraitor, survivingRebel, fallenLoyalist] = rebelVictoryGame.room.players;
  sql(`UPDATE players SET role='Lord' WHERE id=${quote(fallenLord.id)}; UPDATE players SET role='Renegade' WHERE id=${quote(attackingTraitor.id)}; UPDATE players SET role='Rebel' WHERE id=${quote(survivingRebel.id)}; UPDATE players SET role='Loyalist',alive=0,hp=0,hand_json='[]' WHERE id=${quote(fallenLoyalist.id)}`);
  setHand(fallenLord.id, [], 1, 5); setHand(attackingTraitor.id, [card("Attack", "rebel-victory")], 4, 4); setHand(survivingRebel.id, [], 4, 4); setTurn(rebelVictoryGame.code, attackingTraitor.seat);
  await requestAndSettle("play_card", { code: rebelVictoryGame.code, token: falseTraitor.token, cardId: "attack-rebel-victory", targetId: fallenLord.id });
  const rebelVictory = await takeDamageIfPending(rebelVictoryGame.code, fallenLordMember.token);
  assert.equal(rebelVictory.data.room.status, "finished"); assert.ok(rebelVictory.data.room.timeline.some((event) => /Rebel victory/.test(event.message ?? "")));
});

test("interrupted End Turn and Beauty payment recover from one private checkpoint", { timeout: 60_000 }, async () => {
  const game = await createHumanGame();
  const players = game.room.players;
  const [actor, next] = players;
  const [member] = game.members;
  const token = member.token;
  const code = game.code;
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  const filter = `id=${quote(roomId)}`;
  const snapshot = () => JSON.parse(query(`SELECT json_array(phase,pending_json,log_json,turn_epoch) FROM rooms WHERE ${filter}`));
  const own = players.map((_, seat) => card("Dodge", `turn-end-private-${seat}`));
  const beautyDraw = card("Peach", "turn-end-beauty-payment");
  players.forEach((player, seat) => setHand(player.id, [own[seat]], 4, 4));
  sql(`UPDATE players SET hero=CASE seat WHEN ${actor.seat} THEN 'diao-chan' ELSE 'zhang-fei' END WHERE room_id=${quote(roomId)}`);
  setDeck(code, [beautyDraw]);
  setTurn(code, actor.seat);
  const before = snapshot();
  const initial = (await state(code, token)).data;
  const payload = { code, token, context: { actionRevision: initial.actionRevision, meId: actor.id, actorId: actor.id, phase: initial.phase } };
  const failedPost = async (action, data) => {
    const response = await fetch(new URL("/api/rooms", process.env.GAME_TEST_URL ?? "http://localhost:3137"), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...data }),
    });
    assert.equal(response.status, 500);
    await response.body?.cancel();
  };

  sql(`CREATE TRIGGER abort_end_turn_entry BEFORE UPDATE OF phase ON rooms
    WHEN OLD.id=${quote(roomId)} AND NEW.phase='resolving'
    BEGIN SELECT RAISE(ABORT, 'interrupted checkpoint entry'); END;`);
  try {
    await failedPost("end_turn", payload);
    assert.deepEqual(snapshot(), before, "an interrupted first write leaves the legal Play decision unchanged");
  } finally {
    sql("DROP TRIGGER abort_end_turn_entry");
  }

  const stallSettlement = () => sql(`CREATE TRIGGER abort_end_turn_exit BEFORE UPDATE OF phase ON rooms
    WHEN OLD.id=${quote(roomId)} AND json_extract(OLD.pending_json,'$.kind')='turn_end_checkpoint'
    BEGIN SELECT RAISE(ABORT, 'interrupted checkpoint settlement'); END;`);
  stallSettlement();
  try {
    await failedPost("end_turn", payload);
    const paused = snapshot();
    assert.equal(paused[0], "resolving");
    assert.equal(JSON.parse(paused[1]).kind, "turn_end_checkpoint");
    assert.equal(paused[3], before[3]);
    for (const outsider of ["", "not-a-room-member"]) {
      const { data } = await state(code, outsider);
      assert.equal(data.pending, null);
      assert.equal(data.currentAction.kind, "none");
      assert.deepEqual(data.currentAction.legalActions, []);
      assert.ok(own.every(({ id }) => !JSON.stringify(data).includes(id)));
    }
    assert.deepEqual(snapshot(), paused, "unauthenticated reads neither reveal nor advance the checkpoint");
  } finally {
    sql("DROP TRIGGER abort_end_turn_exit");
  }

  await Promise.all([request("advance_timers", { code, token }), ...game.members.map((viewer) => state(code, viewer.token))]);
  const views = await Promise.all(game.members.map((viewer) => state(code, viewer.token)));
  const triggerView = views[0].data;
  assert.equal(triggerView.phase, "response");
  assert.equal(triggerView.currentAction.triggerOptions[0].effectId, "diao_chan_beauty_outshining_moon");
  for (const [index, { data }] of views.entries()) {
    assert.deepEqual(data.myHand.map(({ id }) => id), [own[index].id]);
    assert.ok(own.every(({ id }, seat) => seat === index || !JSON.stringify(data).includes(id)));
    assert.ok(data.myRole);
    const lordId = data.players.find(({ role }) => role === "Lord")?.id;
    for (const publicPlayer of data.players) {
      if (publicPlayer.id !== players[index].id && publicPlayer.id !== lordId) assert.equal(publicPlayer.role, null);
    }
    if (index !== 0) assert.deepEqual(data.currentAction.legalActions, []);
  }
  const activation = { code, token, providerId: "diao_chan_beauty_outshining_moon",
    context: { actionRevision: triggerView.actionRevision, actorId: actor.id, meId: actor.id, phase: "response" } };
  stallSettlement();
  try {
    await failedPost("trigger", activation);
    const paused = snapshot();
    assert.equal(JSON.parse(paused[1]).continuation.resolvedEffectIds.includes("diao_chan_beauty_outshining_moon"), true);
    assert.equal(roomCardCount(code, beautyDraw.id), 1);
  } finally {
    sql("DROP TRIGGER abort_end_turn_exit");
  }
  const replay = await Promise.all([request("trigger", activation), ...game.members.map((viewer) => state(code, viewer.token))]);
  assert.equal(replay[0].status, 409);
  const restored = (await state(code, token)).data;
  assert.equal(restored.phase, "draw");
  assert.equal(restored.currentAction.actorId, next.id);
  assert.equal(snapshot()[3], before[3] + 1);
  assert.equal(restored.myHand.filter(({ id }) => id === beautyDraw.id).length, 1);
  assert.equal(restored.log.filter((log) => log.includes("finishes Play; the turn-end event begins")).length, 1);
  assert.equal(restored.log.filter((log) => log.includes("activated Beauty Outshining the Moon")).length, 1);
});

test("interrupted Peach recovery resumes from one private checkpoint", { timeout: 60_000 }, async () => {
  const game = await createHumanGame();
  const [actor] = game.room.players;
  const [{ token }] = game.members;
  const code = game.code;
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  const peach = card("Peach", "interrupted-recovery");
  setHand(actor.id, [peach], 2, 4);
  setEquipment(actor.id, {});
  sql(`UPDATE players SET hero='zhang-fei' WHERE id=${quote(actor.id)}`);
  setTurn(code, actor.seat);
  const before = (await state(code, token)).data;
  const payload = {
    code,
    token,
    cardId: peach.id,
    context: { actionRevision: before.actionRevision, meId: actor.id, actorId: actor.id, phase: before.phase },
  };
  const roomSnapshot = () => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'log',log_json,'turnEpoch',turn_epoch) FROM rooms WHERE id=${quote(roomId)}`));
  const playerSnapshot = () => JSON.parse(query(`SELECT json_object('hand',hand_json,'hp',hp) FROM players WHERE id=${quote(actor.id)}`));
  const beforeRoom = roomSnapshot();
  const beforePlayer = playerSnapshot();
  const failedPost = async () => {
    const response = await fetch(new URL("/api/rooms", process.env.GAME_TEST_URL ?? "http://localhost:3137"), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "play_card", ...payload }),
    });
    assert.equal(response.status, 500);
    await response.body?.cancel();
  };

  sql(`CREATE TRIGGER abort_peach_checkpoint_entry BEFORE UPDATE OF phase ON rooms
    WHEN OLD.id=${quote(roomId)} AND NEW.phase='resolving'
    BEGIN SELECT RAISE(ABORT, 'interrupted Peach checkpoint entry'); END;`);
  try {
    await failedPost();
    assert.deepEqual(roomSnapshot(), beforeRoom, "an interrupted checkpoint entry leaves the Play decision unchanged");
    assert.deepEqual(playerSnapshot(), beforePlayer, "an interrupted checkpoint entry leaves the Peach in hand");
  } finally {
    sql("DROP TRIGGER abort_peach_checkpoint_entry");
  }

  sql(`CREATE TRIGGER abort_peach_checkpoint_settlement BEFORE UPDATE OF phase ON rooms
    WHEN OLD.id=${quote(roomId)} AND json_extract(OLD.pending_json,'$.kind')='recovery_checkpoint' AND NEW.phase <> 'resolving'
    BEGIN SELECT RAISE(ABORT, 'interrupted Peach checkpoint settlement'); END;`);
  try {
    await failedPost();
    const paused = roomSnapshot();
    const pausedPlayer = playerSnapshot();
    assert.equal(paused.phase, "resolving");
    assert.equal(JSON.parse(paused.pending).kind, "recovery_checkpoint");
    assert.equal(JSON.parse(paused.pending).effect, "peach");
    assert.equal(paused.turnEpoch, beforeRoom.turnEpoch);
    assert.equal(JSON.parse(pausedPlayer.hand).some(({ id }) => id === peach.id), false);
    assert.equal(pausedPlayer.hp, 3);
    const publicView = (await state(code, "")).data;
    assert.equal(publicView.pending, null, "unauthenticated reads do not expose the recovery checkpoint");
    assert.equal(publicView.currentAction.kind, "none");
    assert.equal(publicView.currentAction.legalActions.length, 0);
    assert.equal(JSON.stringify(publicView).includes("recovery_checkpoint"), false);
  } finally {
    sql("DROP TRIGGER abort_peach_checkpoint_settlement");
  }

  const recovered = await Promise.all([state(code, token), state(code, token)]);
  assert.equal(recovered[0].data.phase, "play");
  assert.equal(recovered[0].data.players.find(({ id }) => id === actor.id).hp, 3);
  assert.equal(recovered[0].data.myHand.some(({ id }) => id === peach.id), false);
  assert.equal(recovered[0].data.log.filter((entry) => entry.includes("plays Peach and recovers 1 HP")).length, 1);
  assert.equal(discardIds(code).filter((id) => id === peach.id).length, 1);
  assert.equal(roomCardCount(code, peach.id), 1);
  assert.equal(query(`SELECT json_extract(pending_json,'$.kind') FROM rooms WHERE id=${quote(roomId)}`), "");
  for (const viewer of game.members) {
    const view = (await state(code, viewer.token)).data;
    assert.equal(view.myHand.some(({ id }) => id === peach.id), false);
  }
});

test("interrupted Discard commits its payment and public handoff at most once", { timeout: 60_000 }, async () => {
  const game = await createHumanGame();
  const [actor, next] = game.room.players;
  const [{ token }] = game.members;
  const code = game.code;
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  const keep = card("Dodge", "recover-discard-keep");
  const discard = card("Peach", "recover-discard-pay");
  sql(`UPDATE players SET hero='zhang-fei' WHERE room_id=${quote(roomId)}`);
  setHand(actor.id, [keep, discard], 1, 4);
  setTurn(code, actor.seat, "discard");
  const view = (await state(code, token)).data;
  const payload = { code, token, cardIds: [discard.id], context: {
    phase: "discard", actorId: actor.id, meId: actor.id, actionRevision: view.actionRevision,
  } };
  const epoch = Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(roomId)}`));
  const failedDiscard = async () => {
    const response = await fetch(new URL("/api/rooms", process.env.GAME_TEST_URL ?? "http://localhost:3137"), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "discard_cards", ...payload }),
    });
    assert.equal(response.status, 500);
    await response.body?.cancel();
  };

  sql(`CREATE TRIGGER abort_discard_payment BEFORE UPDATE OF hand_json ON players
    WHEN OLD.id=${quote(actor.id)} BEGIN SELECT RAISE(ABORT, 'interrupted discard payment'); END;`);
  try {
    await failedDiscard();
    assert.equal((await state(code, token)).data.actionRevision, view.actionRevision);
    assert.ok(!discardIds(code).includes(discard.id));
  } finally {
    sql("DROP TRIGGER abort_discard_payment");
  }
  sql(`CREATE TRIGGER abort_discard_handoff BEFORE UPDATE OF phase ON rooms
    WHEN OLD.id=${quote(roomId)} AND json_extract(OLD.pending_json,'$.kind')='turn_end_checkpoint'
    BEGIN SELECT RAISE(ABORT, 'interrupted discard handoff'); END;`);
  try {
    await failedDiscard();
    assert.equal(query(`SELECT json_extract(pending_json,'$.kind') FROM rooms WHERE id=${quote(roomId)}`), "turn_end_checkpoint");
    assert.equal(discardIds(code).filter((id) => id === discard.id).length, 1);
    assert.equal(roomCardCount(code, discard.id), 1);
  } finally {
    sql("DROP TRIGGER abort_discard_handoff");
  }

  const [replay] = await Promise.all([request("discard_cards", payload), ...game.members.map((viewer) => state(code, viewer.token))]);
  assert.equal(replay.status, 409);
  const handoff = (await state(code, token)).data;
  assert.equal(handoff.phase, "resolving");
  assert.equal(handoff.publicDiscardHandoff.cardCount, 1);
  assert.deepEqual(handoff.currentAction.legalActions, []);
  assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(roomId)}`)), epoch);
  const eventId = handoff.publicDiscardHandoff.eventId;
  assert.equal(handoff.timeline.filter(({ id }) => id === eventId).length, 1);
  assert.equal((await request("draw", { code, token: game.members[1].token })).status, 409);

  sql(`UPDATE rooms SET pending_json=json_set(pending_json,'$.deadline',${Date.now() - 1}) WHERE id=${quote(roomId)}`);
  await Promise.all(game.members.map((viewer) => state(code, viewer.token)));
  const restored = (await state(code, token)).data;
  assert.equal(restored.phase, "draw");
  assert.equal(restored.currentAction.actorId, next.id);
  assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(roomId)}`)), epoch + 1);
  assert.deepEqual(restored.myHand.map(({ id }) => id), [keep.id]);
  assert.equal(discardIds(code).filter((id) => id === discard.id).length, 1);
});

test("defeated current-turn owner persists and recovers one private handoff", { timeout: 60_000 }, async () => {
  const game = await createHumanGame();
  const [ownerMember, opponentMember, lordMember] = game.members;
  const [owner, opponent, lord, other] = game.room.players;
  const code = game.code;
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  const duel = card("Duel", "defeat-handoff");
  const attack = card("Attack", "defeat-handoff-reply");
  const hiddenOpponentCard = card("Dodge", "defeat-handoff-private");

  // The owner is a non-Lord so a four-seat match remains non-terminal after
  // the lethal Duel loss.  All heroes are pinned to a no-trigger fixture.
  sql(`UPDATE players SET role=CASE seat WHEN ${owner.seat} THEN 'Rebel' WHEN ${opponent.seat} THEN 'Loyalist' WHEN ${lord.seat} THEN 'Lord' ELSE 'Renegade' END, hero='zhao-yun' WHERE room_id=${quote(roomId)}`);
  setHand(owner.id, [duel], 1, 4);
  setHand(opponent.id, [attack, hiddenOpponentCard], 4, 4);
  setHand(lord.id, [], 4, 4);
  setHand(other.id, [], 4, 4);
  setTurn(code, owner.seat, "play");

  const duelOpened = await request("play_card", { code, token: ownerMember.token, cardId: duel.id, targetId: opponent.id });
  assert.equal(duelOpened.status, 200, JSON.stringify(duelOpened.data));
  assert.equal(duelOpened.data.room.currentAction.kind, "response");
  assert.ok(duelOpened.data.room.currentAction.negationWindowId);
  await passNegationWindows(code, game.members);
  const duelTargetView = (await state(code, opponentMember.token)).data;
  assert.equal(duelTargetView.currentAction.kind, "response");
  assert.equal(duelTargetView.currentAction.actorId, opponent.id);

  const duelAnswered = await request("respond", { code, token: opponentMember.token, providerId: "card", cardId: attack.id });
  assert.equal(duelAnswered.status, 200, JSON.stringify(duelAnswered.data));
  const ownerResponse = (await state(code, ownerMember.token)).data;
  assert.equal(ownerResponse.currentAction.kind, "response");
  assert.equal(ownerResponse.currentAction.actorId, owner.id);

  const duelLost = await request("decline_response", { code, token: ownerMember.token });
  assert.equal(duelLost.status, 200, JSON.stringify(duelLost.data));
  const dying = (await state(code, ownerMember.token)).data;
  assert.equal(dying.phase, "dying", JSON.stringify(dying));
  assert.equal(dying.pendingDying.targetId, owner.id);

  const failedPost = async (token) => {
    const view = (await state(code, token)).data;
    const response = await fetch(new URL("/api/rooms", process.env.GAME_TEST_URL ?? "http://localhost:3137"), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "skip_rescue", code, token, windowId: view.currentAction.sharedWindow?.windowId }),
    });
    assert.equal(response.status, 500);
    await response.body?.cancel();
  };

  // The old implementation committed death, then exposed play with the dead
  // seat before the separate continuation.  Keep that boundary armed so the
  // regression proves the new checkpoint is the only committed handoff.
  sql(`CREATE TRIGGER abort_legacy_defeat_handoff BEFORE UPDATE OF phase ON rooms
    WHEN OLD.id=${quote(roomId)} AND OLD.phase='resolving' AND NEW.phase='resolving' AND NEW.pending_json IS NULL
      AND json_extract(OLD.pending_json,'$.kind') != 'defeat_handoff'
    BEGIN SELECT RAISE(ABORT, 'interrupted legacy defeat handoff'); END;`);
  sql(`CREATE TRIGGER abort_defeat_checkpoint_start BEFORE UPDATE OF phase ON rooms
    WHEN OLD.id=${quote(roomId)} AND OLD.phase='resolving' AND json_extract(OLD.pending_json,'$.kind')='defeat_handoff' AND NEW.phase IN ('draw','response')
    BEGIN SELECT RAISE(ABORT, 'interrupted defeat checkpoint start'); END;`);
  try {
    let finalRescueToken = ownerMember.token;
    for (let guard = 0; guard < game.members.length + 1; guard++) {
      const open = [];
      for (const member of game.members) {
        const view = (await state(code, member.token)).data;
        if (view.currentAction?.legalActions?.includes("skip_rescue") && !view.currentAction.sharedWindow?.locked) open.push(member);
      }
      assert.ok(open.length > 0, "a shared Dying window keeps one pass available");
      finalRescueToken = open[open.length - 1].token;
      if (open.length === 1) break;
      const passed = await request("skip_rescue", { code, token: open[0].token });
      assert.equal(passed.status, 200, JSON.stringify(passed.data));
    }
    await failedPost(finalRescueToken);
    const persisted = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'turnSeat',turn_seat,'turnEpoch',turn_epoch) FROM rooms WHERE id=${quote(roomId)}`));
    assert.equal(persisted.phase, "resolving");
    assert.equal(JSON.parse(persisted.pending).kind, "defeat_handoff");
    assert.equal(persisted.turnSeat, owner.seat);
    assert.equal(Number(persisted.turnEpoch), Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(roomId)}`)));
    const defeated = JSON.parse(query(`SELECT json_object('alive',alive,'hp',hp,'hand',hand_json) FROM players WHERE id=${quote(owner.id)}`));
    assert.equal(defeated.alive, 0);
    assert.equal(defeated.hp, 0);
    assert.deepEqual(JSON.parse(defeated.hand), []);

    // The internal checkpoint is hidden from both anonymous and authenticated
    // public projections while the recovery write is fault-injected.
    const hidden = await state(code, "");
    assert.equal(hidden.data.pending, null);
    assert.equal(hidden.data.currentAction.kind, "none");
    assert.deepEqual(hidden.data.currentAction.legalActions, []);
    assert.equal(JSON.stringify(hidden.data).includes("defeat_handoff"), false);
  } finally {
    sql("DROP TRIGGER abort_legacy_defeat_handoff");
    sql("DROP TRIGGER abort_defeat_checkpoint_start");
  }

  const epoch = Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(roomId)}`));
  const [first, second] = await Promise.all([state(code, ownerMember.token), state(code, opponentMember.token)]);
  assert.equal(first.data.phase, "draw");
  assert.equal(first.data.turnSeat, opponent.seat);
  assert.equal(first.data.currentAction.actorId, opponent.id);
  assert.equal(second.data.phase, "draw");
  assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(roomId)}`)), epoch + 1);
  assert.equal(query(`SELECT json_extract(pending_json,'$.kind') FROM rooms WHERE id=${quote(roomId)}`), "");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE id=${quote(owner.id)} AND alive=0 AND hp=0`), "1");
  assert.equal((await state(code, ownerMember.token)).data.isMyAction, false);
  assert.equal((await state(code, ownerMember.token)).data.myHand.some(({ id }) => id === duel.id), false);
  assert.equal((await state(code, ownerMember.token)).data.currentAction.actorId, opponent.id);
  assert.equal((await state(code, lordMember.token)).data.currentAction.actorId, opponent.id);
  assert.equal(JSON.stringify(first.data).includes(hiddenOpponentCard.id), false, "private opponent hand stays private");
});

registerProtectedRuntimeTest("FND-PORT-02D2A PROTECTED: Lu Xun paid equipment resumes after Second Wind", {
  timeout: 120_000,
  skip: process.env.GAME_TEST_BOT_DECK_SEED !== "fnd-02d2a-14" && "requires the isolated lawful deck fixture",
}, async () => {
  // Only public Test Mode actions create or change game state. D1 reads are
  // observations, including while the durable continuation runs autonomously.
  const post = async (path, body, expected, label) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal(response.status, expected, `${label}: HTTP status`);
    const data = await response.json().catch(() => null);
    assert.ok(data && !JSON.stringify(data).includes('"canonicalResume"'), `${label}: private checkpoint stays server-side`);
    return data;
  };
  const action = (name, values) => post("/api/rooms", { action: name, ...values }, 200, name);
  const readRoom = (id) => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,
    'deck',deck_json,'discard',discard_json,'log',log_json,'seat',turn_seat,'epoch',turn_epoch)
    FROM rooms WHERE id=${quote(id)}`));
  const readPlayers = (id) => query(`SELECT json_object('id',id,'seat',seat,'role',role,'hero',hero,
    'hand',hand_json,'equipment',equipment_json,'judgement',judgement_json)
    FROM players WHERE room_id=${quote(id)} ORDER BY seat`).split("\n").map((row) => JSON.parse(row));
  const control = (id) => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
    'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
    FROM canonical_room_control WHERE room_uuid=${quote(id)}`));
  const physical = (room, players) => [
    ...JSON.parse(room.deck ?? "[]"), ...JSON.parse(room.discard ?? "[]"),
    ...players.flatMap((player) => [...JSON.parse(player.hand ?? "[]"),
      ...Object.values(JSON.parse(player.equipment ?? "{}")).filter(Boolean), ...JSON.parse(player.judgement ?? "[]")]),
  ].map((card) => card.id).sort();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  for (const choice of ["apply", "decline"]) {
    let fixture;
    // Roles are assigned by the real start transition. Only accept a fresh
    // lawful roster when the preset seat is the Lord; no role overrides.
    for (let attempt = 0; attempt < 24 && !fixture; attempt += 1) {
      const lobby = await post("/__test/canonical", { action: "create-protected-lobby", hostName: "Second Wind host" }, 201, "create");
      const code = lobby.room.code;
      const token = lobby.token;
      const id = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
      const auth = { code, token };
      await action("add_test_players", { ...auth, count: 3 });
      await action("enable_test_room", auth);
      await action("configure_test_hands", { ...auth, presetId: "custom", expectedRevision: 0,
        handsBySeat: { 0: ["ZhugeCrossbow", "BlueSteelSword", "YinYangSwords", "FrostSword"] } });
      await action("start", auth);
      if (readPlayers(id).find((player) => player.seat === 0)?.role === "Lord") fixture = { ...auth, id };
    }
    assert.ok(fixture, "a fresh legal preset seat received the Lord role within the fixture budget");
    const { code, token, id } = fixture;
    const auth = { code, token };
    const selected = new Set();
    for (let index = 0; index < 4; index += 1) {
      const actor = JSON.parse(query(`SELECT json_object('role',role,'options',hero_options_json) FROM players
        WHERE room_id=${quote(id)} AND seat >= 0 AND hero IS NULL
        ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat,id LIMIT 1`));
      const options = JSON.parse(actor.options);
      const heroId = actor.role === "Lord" ? "lu-xun" : options.map((option) => option.id).find((hero) => !selected.has(hero));
      assert.ok(heroId && !selected.has(heroId) && options.some((option) => option.id === heroId), "legal unique Hero");
      await action("choose_hero", { ...auth, heroId });
      selected.add(heroId);
    }
    await action("draw", auth);
    const initialRoom = readRoom(id);
    const initialPlayers = readPlayers(id);
    const initialIds = physical(initialRoom, initialPlayers);
    assert.ok(initialIds.length === 108 && new Set(initialIds).size === 108, "the lawful starting deck has 108 unique physical cards");
    const initialHand = JSON.parse(initialPlayers.find((player) => player.seat === 0).hand);
    assert.ok(initialHand.length === 6 && initialHand.some((card) => card.kind === "EightTrigrams"),
      "the fixed legal deal contains the final armor");
    const armor = initialHand.find((card) => card.kind === "EightTrigrams");
    for (const card of [...initialHand.filter((item) => item.id !== armor.id), armor]) {
      await action("play_card", { ...auth, cardId: card.id });
    }
    const suspended = readRoom(id);
    const suspendedPlayers = readPlayers(id);
    const pending = JSON.parse(suspended.pending ?? "null");
    const actor = suspendedPlayers.find((player) => player.seat === 0);
    assert.ok(suspended.phase === "response" && pending?.kind === "trigger" && pending.event === "hand_lost"
      && pending.continuation?.canonicalResume?.stage === "phase_resume", "W05 suspended the exact private phase resume");
    assert.ok(JSON.parse(actor.hand).length === 0 && Object.values(JSON.parse(actor.equipment)).some((card) => card?.id === armor.id),
      "the last physical card was paid once to equipment");
    assert.ok(same(physical(suspended, suspendedPlayers), initialIds), "physical identity is conserved at suspension");
    const before = control(id);
    const top = JSON.parse(suspended.deck)[0];
    assert.ok(top, "the legal fixture has a next draw");
    const result = await action(choice === "apply" ? "trigger" : "decline_trigger", {
      ...auth, ...(choice === "apply" ? { providerId: "lu_xun_second_wind" } : {}),
    });
    assert.ok(!JSON.stringify(result).includes('"canonicalResume"'), "the restored checkpoint is private");
    let after;
    let finalRoom;
    for (let attempt = 0; attempt < 150; attempt += 1) {
      after = control(id);
      finalRoom = readRoom(id);
      if (finalRoom.phase === "play" && finalRoom.pending === null && after.acked === after.reserved
        && after.s === before.s + 2 && after.p === before.p + 2) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(finalRoom.phase === "play" && finalRoom.pending === null, "the durable continuation restores play without a client nudge");
    assert.ok(after.s === before.s + 2 && after.p === before.p + 2
      && after.reserved === before.reserved + 2 && after.sealed === after.reserved && after.acked === after.reserved,
    "W06 and phase resume each commit and ACK once");
    const finalPlayers = readPlayers(id);
    const finalActor = finalPlayers.find((player) => player.id === actor.id);
    const finalHand = JSON.parse(finalActor.hand);
    assert.ok(choice === "apply" ? finalHand.length === 1 && same(finalHand[0], top) : finalHand.length === 0,
      "Second Wind applies or declines exactly once");
    const oldDeck = JSON.parse(suspended.deck);
    assert.ok(same(JSON.parse(finalRoom.deck), choice === "apply" ? oldDeck.slice(1) : oldDeck)
      && finalRoom.discard === suspended.discard && finalActor.equipment === actor.equipment,
    "only the authorized draw changes the physical zones");
    assert.ok(same(physical(finalRoom, finalPlayers), initialIds), "all physical identities remain conserved after resume");
    assert.ok(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(id)}`)) === 0
      && Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(id)}`)) === 0
      && Number(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(id)}`)) === 0,
    "the human continuation leaves no scratch, Bot Work or scheduler");
  }
});

registerProtectedRuntimeTest("FND-PORT-02D2A PROTECTED: Lu Xun running phase resume recovers after same-store restart", {
  timeout: 120_000,
  skip: !process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL
    && "requires the opt-in local same-store Worker restart control",
}, async () => {
  const post = async (path, body, expected, label) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal(response.status, expected, `${label}: HTTP status`);
    const data = await response.json().catch(() => null);
    assert.ok(data && !JSON.stringify(data).includes('"canonicalResume"'), `${label}: checkpoint stays private`);
    return data;
  };
  const action = (name, values) => post("/api/rooms", { action: name, ...values }, 200, name);
  const readRoom = (id) => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,
    'deck',deck_json,'discard',discard_json,'seat',turn_seat,'epoch',turn_epoch) FROM rooms WHERE id=${quote(id)}`));
  const readPlayers = (id) => query(`SELECT json_object('id',id,'seat',seat,'role',role,'hero',hero,
    'hand',hand_json,'equipment',equipment_json,'judgement',judgement_json)
    FROM players WHERE room_id=${quote(id)} ORDER BY seat`).split("\n").map((row) => JSON.parse(row));
  const control = (id) => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
    'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
    WHERE room_uuid=${quote(id)}`));
  const physical = (room, players) => [
    ...JSON.parse(room.deck ?? "[]"), ...JSON.parse(room.discard ?? "[]"),
    ...players.flatMap((player) => [...JSON.parse(player.hand ?? "[]"),
      ...Object.values(JSON.parse(player.equipment ?? "{}")).filter(Boolean), ...JSON.parse(player.judgement ?? "[]")]),
  ].map((card) => card.id).sort();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let fixture;
  for (let attempt = 0; attempt < 24 && !fixture; attempt += 1) {
    const lobby = await post("/__test/canonical", { action: "create-protected-lobby", hostName: "Second Wind host" }, 201, "create");
    const auth = { code: lobby.room.code, token: lobby.token };
    const id = query(`SELECT id FROM rooms WHERE code=${quote(auth.code)}`);
    await action("add_test_players", { ...auth, count: 3 });
    await action("enable_test_room", auth);
    await action("configure_test_hands", { ...auth, presetId: "custom", expectedRevision: 0,
      handsBySeat: { 0: ["ZhugeCrossbow", "BlueSteelSword", "YinYangSwords", "FrostSword"] } });
    await action("start", auth);
    if (readPlayers(id).find((player) => player.seat === 0)?.role === "Lord") fixture = { auth, id };
  }
  assert.ok(fixture, "a fresh lawful preset seat received the Lord role");
  const { auth, id } = fixture;
  const selected = new Set();
  for (let index = 0; index < 4; index += 1) {
    const actor = JSON.parse(query(`SELECT json_object('role',role,'options',hero_options_json) FROM players
      WHERE room_id=${quote(id)} AND seat >= 0 AND hero IS NULL
      ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat,id LIMIT 1`));
    const options = JSON.parse(actor.options);
    const heroId = actor.role === "Lord" ? "lu-xun" : options.map((option) => option.id).find((hero) => !selected.has(hero));
    assert.ok(heroId && !selected.has(heroId) && options.some((option) => option.id === heroId), "legal unique Hero");
    await action("choose_hero", { ...auth, heroId });
    selected.add(heroId);
  }
  await action("draw", auth);
  const initial = readRoom(id);
  const initialPlayers = readPlayers(id);
  const ids = physical(initial, initialPlayers);
  assert.ok(ids.length === 108 && new Set(ids).size === 108, "the lawful deal has 108 unique physical cards");
  const hand = JSON.parse(initialPlayers.find((player) => player.seat === 0).hand);
  const armor = hand.find((card) => card.kind === "EightTrigrams");
  assert.ok(hand.length === 6 && armor, "the legal deal contains the final armor");
  const arm = (operation) => post("/__test/canonical-permit", {
    action: operation, roomId: id, roomCode: auth.code,
  }, 200, "local phase-resume fault control");
  assert.equal((await arm("arm-phase-resume-stop")).state, "armed");
  for (const card of [...hand.filter((item) => item.id !== armor.id), armor]) {
    await action("play_card", { ...auth, cardId: card.id });
  }
  const suspended = readRoom(id);
  const suspendedPlayers = readPlayers(id);
  const before = control(id);
  assert.ok(suspended.phase === "response" && JSON.parse(suspended.pending)?.event === "hand_lost", "W05 suspended the real paid trigger");
  assert.ok(same(physical(suspended, suspendedPlayers), ids), "W05 conserves physical cards");
  const top = JSON.parse(suspended.deck)[0];
  assert.ok(top, "the legal fixture has a next draw");
  await action("trigger", { ...auth, providerId: "lu_xun_second_wind" });
  let stopped = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if ((await arm("phase-resume-stop-status")).state === "registered") { stopped = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(stopped, "the running phase-resume grant is registered before interruption");
  const interrupted = readRoom(id);
  const interruptedControl = control(id);
  assert.ok(interrupted.phase === "resolving" && interrupted.pending !== null
    && interruptedControl.s === before.s + 1 && interruptedControl.p === before.p + 1
    && interruptedControl.reserved === before.reserved + 2 && interruptedControl.acked === before.acked + 1,
  "W06 committed once and the phase-resume permit is registered but not committed");
  assert.ok(Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(id)}
    AND sequence=${interruptedControl.reserved} AND operation_kind='f1.phase_resume' AND state='registered'`)) === 1,
  "the exact phase-resume grant is present");
  const generation = Number(process.env.GAME_TEST_WORKER_RESTART_GENERATION);
  const restarted = await restartLocalWorker();
  assert.ok(restarted.previousGeneration === generation && restarted.generation === generation + 1
    && restarted.identity !== restarted.previousIdentity && restarted.pid !== restarted.previousPid
    && restarted.persistPathStable === true, "a new Worker uses the exact same durable store");
  let after;
  let finalRoom;
  for (let attempt = 0; attempt < 900; attempt += 1) {
    after = control(id);
    finalRoom = readRoom(id);
    if (finalRoom.phase === "play" && finalRoom.pending === null && after.acked === after.reserved) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(finalRoom.phase === "play" && finalRoom.pending === null, "the real Alarm and Queue restore play without a client nudge");
  assert.ok(after.s === before.s + 2 && after.p === before.p + 2 && after.reserved === before.reserved + 3
    && after.sealed === after.reserved && after.acked === after.reserved,
  "one expired uncommitted grant is closed and the new resume is committed and ACKed once");
  const finalPlayers = readPlayers(id);
  const actor = finalPlayers.find((player) => player.seat === 0);
  const finalHand = JSON.parse(actor.hand);
  assert.ok(finalHand.length === 1 && same(finalHand[0], top), "Second Wind draws exactly once");
  assert.ok(same(JSON.parse(finalRoom.deck), JSON.parse(suspended.deck).slice(1))
    && finalRoom.discard === suspended.discard && same(physical(finalRoom, finalPlayers), ids),
  "restart preserves the exact physical cards and paid equipment");
  assert.ok(Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(id)}`)) === 0
    && Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(id)}`)) === 0
    && Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(id)}`)) === 0
    && Number(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(id)}`)) === 0,
  "receipts and scratch retire without Bot Work or scheduler");
});

// These fixtures create every card, role and pending decision through the
// protected public Test Mode route. D1 is read only, including during recovery.
async function prepareLuXunPaidTrigger() {
  const send = async (path, body) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    assert.ok(data && !JSON.stringify(data).includes('"canonicalResume"'), "private checkpoint is never returned");
    return { status: response.status, data };
  };
  const checked = async (path, body, status) => {
    const response = await send(path, body);
    assert.ok(response.status === status, "protected fixture request succeeds");
    return response.data;
  };
  const act = (action, values) => checked("/api/rooms", { action, ...values }, 200);
  const readRoom = (id) => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,
    'deck',deck_json,'discard',discard_json,'log',log_json,'seat',turn_seat,'epoch',turn_epoch)
    FROM rooms WHERE id=${quote(id)}`));
  const readPlayers = (id) => query(`SELECT json_object('id',id,'seat',seat,'role',role,'hero',hero,
    'hand',hand_json,'equipment',equipment_json,'judgement',judgement_json)
    FROM players WHERE room_id=${quote(id)} ORDER BY seat`).split("\n").map((row) => JSON.parse(row));
  const control = (id) => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
    'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
    FROM canonical_room_control WHERE room_uuid=${quote(id)}`));
  const count = (table, column, id) => Number(query(`SELECT COUNT(*) FROM ${table} WHERE ${column}=${quote(id)}`));
  const physical = (room, players) => [
    ...JSON.parse(room.deck ?? "[]"), ...JSON.parse(room.discard ?? "[]"),
    ...players.flatMap((player) => [...JSON.parse(player.hand ?? "[]"),
      ...Object.values(JSON.parse(player.equipment ?? "{}")).filter(Boolean), ...JSON.parse(player.judgement ?? "[]")]),
  ].map((card) => card.id).sort();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let fixture;
  for (let attempt = 0; attempt < 24 && !fixture; attempt += 1) {
    const lobby = await checked("/__test/canonical", { action: "create-protected-lobby", hostName: "Second Wind host" }, 201);
    const auth = { code: lobby.room.code, token: lobby.token };
    const id = query(`SELECT id FROM rooms WHERE code=${quote(auth.code)}`);
    await act("add_test_players", { ...auth, count: 3 });
    await act("enable_test_room", auth);
    await act("configure_test_hands", { ...auth, presetId: "custom", expectedRevision: 0,
      handsBySeat: { 0: ["ZhugeCrossbow", "BlueSteelSword", "YinYangSwords", "FrostSword"] } });
    await act("start", auth);
    if (readPlayers(id).find((player) => player.seat === 0)?.role === "Lord") fixture = { auth, id };
  }
  assert.ok(fixture, "a fresh legal preset seat received Lord within the fixture budget");
  const { auth, id } = fixture;
  const selected = new Set();
  for (let index = 0; index < 4; index += 1) {
    const actor = JSON.parse(query(`SELECT json_object('role',role,'options',hero_options_json) FROM players
      WHERE room_id=${quote(id)} AND seat >= 0 AND hero IS NULL
      ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat,id LIMIT 1`));
    const options = JSON.parse(actor.options);
    const heroId = actor.role === "Lord" ? "lu-xun" : options.map((option) => option.id).find((hero) => !selected.has(hero));
    assert.ok(heroId && !selected.has(heroId) && options.some((option) => option.id === heroId), "legal unique Hero");
    await act("choose_hero", { ...auth, heroId });
    selected.add(heroId);
  }
  await act("draw", auth);
  const initialRoom = readRoom(id);
  const initialPlayers = readPlayers(id);
  const ids = physical(initialRoom, initialPlayers);
  assert.ok(ids.length === 108 && new Set(ids).size === 108, "the lawful deal contains 108 unique cards");
  const hand = JSON.parse(initialPlayers.find((player) => player.seat === 0).hand);
  const armor = hand.find((card) => card.kind === "EightTrigrams");
  assert.ok(hand.length === 6 && armor, "the lawful deal contains the final armor");
  for (const card of [...hand.filter((item) => item.id !== armor.id), armor])
    await act("play_card", { ...auth, cardId: card.id });
  const suspended = readRoom(id);
  const pending = JSON.parse(suspended.pending ?? "null");
  assert.ok(suspended.phase === "response" && pending?.event === "hand_lost"
    && pending.continuation?.canonicalResume?.stage === "phase_resume", "W05 suspends the paid private resume");
  assert.ok(same(physical(suspended, readPlayers(id)), ids), "suspension conserves all physical cards");
  const fault = (action) => checked("/__test/canonical-permit", { action, roomId: id, roomCode: auth.code }, 200);
  return { ...fixture, send, act, readRoom, readPlayers, control, count, physical, same, ids, suspended, pending, fault };
}

registerProtectedRuntimeTest("FND-PORT-02D2A PROTECTED: Lu Xun stale choices preserve authority and receipt", {
  timeout: 120_000,
  skip: process.env.GAME_TEST_BOT_DECK_SEED !== "fnd-02d2a-14" && "requires the isolated lawful deck fixture",
}, async () => {
  const f = await prepareLuXunPaidTrigger();
  const { id, auth, send, readRoom, readPlayers, control, count, physical, same, ids, suspended, pending, fault } = f;
  const beforeControl = control(id);
  const fullRows = (table, column, order) => {
    const columns = query(`SELECT name FROM pragma_table_info(${quote(table)}) ORDER BY cid`).split("\n");
    const fields = columns.flatMap((name) => [quote(name), `"${name}"`]).join(",");
    return query(`SELECT json_object(${fields}) FROM ${table} WHERE ${column}=${quote(id)} ORDER BY ${order}`);
  };
  const snapshot = () => [
    fullRows("rooms", "id", "id"), fullRows("players", "room_id", "seat,id"),
    fullRows("canonical_room_control", "room_uuid", "room_uuid"),
    fullRows("canonical_write_permit", "room_uuid", "sequence"),
    fullRows("canonical_tx_step", "room_uuid", "sequence,step_id"),
  ];
  const before = snapshot();
  const players = readPlayers(id);
  const actor = players.find((player) => player.id === pending.actorId);
  const other = players.find((player) => player.id !== pending.actorId);
  assert.ok(actor && other && actor.hero === "lu-xun" && actor.role === "Lord", "the real trigger belongs to Lu Xun");
  const view = await state(auth.code, auth.token, false, other.id);
  const projected = JSON.stringify(view.data);
  const privateCards = [JSON.parse(suspended.deck)[0], ...JSON.parse(actor.hand),
    ...players.filter((player) => player.id !== other.id).flatMap((player) => JSON.parse(player.hand))];
  assert.ok(view.status === 200 && !projected.includes('"canonicalResume"')
    && !projected.includes('"pending_json"') && !projected.includes('"intentDigest"')
    && privateCards.every((card) => !projected.includes(`"${card.id}"`)), "another seat receives no private checkpoint or cards");
  const context = { actionRevision: view.data.actionRevision, phase: "response", pendingKind: "trigger", actorId: actor.id, meId: other.id };
  const denied = await send("/api/rooms", { action: "trigger", ...auth, providerId: "lu_xun_second_wind", context });
  assert.ok(denied.status === 409 && same(snapshot(), before), "a different seat cannot consume the current trigger or mutate protected state");
  assert.ok(Array.isArray((await fault("arm-w06-response-loss")).seen), "local W06 response-loss boundaries armed");
  const commitFault = await send("/__test/canonical", { action: "arm-w06-commit-response-loss", roomUuid: id, code: auth.code });
  assert.ok(commitFault.status === 200 && commitFault.data.state === "armed", "local W06 commit response-loss boundary armed");
  const oldContext = { ...context, meId: actor.id };
  const [applied, declined] = await Promise.all([
    send("/api/rooms", { action: "trigger", ...auth, providerId: "lu_xun_second_wind", context: oldContext }),
    send("/api/rooms", { action: "decline_trigger", ...auth, context: oldContext }),
  ]);
  assert.ok([applied, declined].filter((result) => result.status === 200).length === 1
    && [applied, declined].filter((result) => [409, 503].includes(result.status)).length === 1,
  "one old-trigger choice wins and the other cannot commit");
  const loss = await fault("w06-response-loss-status");
  assert.ok(same(loss.seen, ["registered", "acknowledged"]),
  "the registered and ACK response losses reached their actual D1 boundaries");
  const commitLoss = await send("/__test/canonical", { action: "w06-commit-response-loss-status", roomUuid: id, code: auth.code });
  assert.ok(commitLoss.status === 200 && commitLoss.data.state === "response_lost_after_commit", "the W06 D1 batch response was lost after commit");
  let after, finalRoom;
  for (let attempt = 0; attempt < 150; attempt += 1) {
    after = control(id);
    finalRoom = readRoom(id);
    if (finalRoom.phase === "play" && finalRoom.pending === null && after.acked === after.reserved) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const finalPlayers = readPlayers(id);
  const hand = JSON.parse(finalPlayers.find((player) => player.id === actor.id).hand);
  const deck = JSON.parse(suspended.deck);
  assert.ok(finalRoom.phase === "play" && finalRoom.pending === null
    && after.s === beforeControl.s + 2 && after.p === beforeControl.p + 2
    && after.reserved === beforeControl.reserved + 2
    && after.sealed === after.reserved && after.acked === after.reserved, "exact W06 and resume receipts finish and ACK");
  assert.ok(applied.status === 200 ? hand.length === 1 && same(hand[0], deck[0]) && same(JSON.parse(finalRoom.deck), deck.slice(1))
    : hand.length === 0 && same(JSON.parse(finalRoom.deck), deck), "only the winning choice changes the physical draw");
  assert.ok(same(physical(finalRoom, finalPlayers), ids) && finalRoom.discard === suspended.discard,
    "all physical identities are conserved");
  const settled = snapshot();
  const replay = await send("/api/rooms", { action: "decline_trigger", ...auth, context: oldContext });
  assert.ok(replay.status === 409 && same(snapshot(), settled), "stale replay cannot change the settled state");
  assert.ok(count("canonical_write_permit", "room_uuid", id) === 0 && count("canonical_tx_step", "room_uuid", id) === 0
    && count("bot_work", "room_id", id) === 0 && count("bot_room_scheduler", "room_id", id) === 0,
  "the protected human continuation retires without Bot Work or scratch");
});

registerProtectedRuntimeTest("FND-PORT-02D2A PROTECTED: Lu Xun committed W06 recovers after same-store restart", {
  timeout: 120_000,
  skip: !process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL
    && "requires the opt-in local same-store Worker restart control",
}, async () => {
  const f = await prepareLuXunPaidTrigger();
  const { id, auth, send, readRoom, readPlayers, control, count, physical, same, ids, suspended, pending, fault } = f;
  const before = control(id);
  assert.ok((await fault("arm-w06-reconcile-stop")).state === "armed", "local W06 post-commit interruption armed");
  const choice = await send("/api/rooms", { action: "trigger", ...auth, providerId: "lu_xun_second_wind" });
  assert.ok(choice.status === 503 && (await fault("w06-reconcile-stop-status")).state === "committed",
    "the real W06 committed before the interrupted coverage response");
  const committed = readRoom(id);
  const committedControl = control(id);
  const receipt = query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(id)}
    AND sequence=${committedControl.reserved} AND operation_kind='f1.w06.paid_hand_loss_restore'
    AND state='committed' AND effect_id='f1:' || mutation_id
    AND committed_s=${before.s + 1} AND committed_p=${before.p + 1}`);
  assert.ok(Number(receipt) === 1 && committed.phase === "resolving" && committed.pending !== null
    && committedControl.s === before.s + 1 && committedControl.p === before.p + 1
    && committedControl.reserved === before.reserved + 1 && committedControl.sealed === committedControl.reserved
    && committedControl.acked === before.acked, "exact committed receipt and pending ACK are observed before restart");
  const actor = readPlayers(id).find((player) => player.id === pending.actorId);
  const top = JSON.parse(suspended.deck)[0];
  assert.ok(JSON.parse(actor.hand).length === 1 && same(JSON.parse(actor.hand)[0], top)
    && same(physical(committed, readPlayers(id)), ids), "W06 paid the draw once before restart");
  const actorView = await state(auth.code, auth.token, false, pending.actorId);
  const other = readPlayers(id).find((player) => player.id !== pending.actorId);
  const otherView = await state(auth.code, auth.token, false, other.id);
  const checkpointId = JSON.parse(committed.pending).id;
  assert.ok([actorView, otherView].every(({ status, data }) => status === 200
    && data.phase === "resolving" && data.pending === null && data.currentAction?.kind === "none"
    && data.currentAction.actorId === null && data.currentAction.legalActions.length === 0
    && data.actionPlayerId === null && data.turnSeat === null && !data.isMyTurn && !data.isMyAction
    && !JSON.stringify(data).includes('"canonicalResume"') && !JSON.stringify(data).includes(checkpointId)),
  "the interrupted private checkpoint exposes no action, actor or turn ownership to either viewer");
  const generation = Number(process.env.GAME_TEST_WORKER_RESTART_GENERATION);
  const restarted = await restartLocalWorker();
  assert.ok(restarted.previousGeneration === generation && restarted.generation === generation + 1
    && restarted.identity !== restarted.previousIdentity && restarted.pid !== restarted.previousPid
    && restarted.persistPathStable === true, "a new Worker uses the same durable store");
  let after, finalRoom;
  for (let attempt = 0; attempt < 900; attempt += 1) {
    after = control(id);
    finalRoom = readRoom(id);
    if (finalRoom.phase === "play" && finalRoom.pending === null && after.acked === after.reserved) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const finalPlayers = readPlayers(id);
  const finalHand = JSON.parse(finalPlayers.find((player) => player.id === pending.actorId).hand);
  assert.ok(finalRoom.phase === "play" && finalRoom.pending === null && after.s === before.s + 2 && after.p === before.p + 2
    && after.reserved === before.reserved + 2 && after.sealed === after.reserved && after.acked === after.reserved,
  "the real Alarm and Queue recover the W06 receipt and resume exactly once without a client nudge");
  assert.ok(finalHand.length === 1 && same(finalHand[0], top)
    && same(JSON.parse(finalRoom.deck), JSON.parse(suspended.deck).slice(1))
    && finalRoom.discard === suspended.discard && same(physical(finalRoom, finalPlayers), ids),
  "recovery does not repeat the draw or equipment payment");
  assert.ok(count("canonical_write_permit", "room_uuid", id) === 0 && count("canonical_tx_step", "room_uuid", id) === 0
    && count("bot_work", "room_id", id) === 0 && count("bot_room_scheduler", "room_id", id) === 0,
  "recovered receipts retire without Bot Work or scratch");
});

registerProtectedRuntimeTest("FND-PORT-02D2A PROTECTED: Lu Xun optional W05 wait survives same-store restart", {
  timeout: 120_000,
  skip: !process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL
    && "requires the opt-in local same-store Worker restart control",
}, async () => {
  const { id, auth, send, readRoom, readPlayers, control, count, physical, same, ids, suspended, pending }
    = await prepareLuXunPaidTrigger();
  const before = control(id);
  const players = readPlayers(id);
  const actor = players.find((player) => player.id === pending.actorId);
  const other = players.find((player) => player.id !== pending.actorId);
  assert.ok(actor?.hero === "lu-xun" && actor.role === "Lord" && other, "the original seated actor owns the optional wait");
  const generation = Number(process.env.GAME_TEST_WORKER_RESTART_GENERATION);
  const restarted = await restartLocalWorker();
  assert.ok(restarted.previousGeneration === generation && restarted.generation === generation + 1
    && restarted.identity !== restarted.previousIdentity && restarted.pid !== restarted.previousPid
    && restarted.persistPathStable === true, "a new Worker uses the same durable store");
  const resumed = readRoom(id);
  assert.ok(same(resumed, suspended) && same(readPlayers(id), players) && same(control(id), before),
    "the original paid trigger, actor, physical zones and counters remain current after restart");
  const ownerView = await state(auth.code, auth.token, false, actor.id);
  const otherView = await state(auth.code, auth.token, false, other.id);
  const ownerJson = JSON.stringify(ownerView.data);
  const otherJson = JSON.stringify(otherView.data);
  const checkpointId = pending.continuation.canonicalResume.id;
  const top = JSON.parse(suspended.deck)[0];
  assert.ok(ownerView.status === 200 && ownerView.data.meId === actor.id
    && ownerView.data.currentAction?.kind === "trigger" && ownerView.data.currentAction.actorId === actor.id
    && ownerView.data.currentAction.triggerOptions.some((option) => option.effectId === "lu_xun_second_wind"),
  "the original actor can still choose Second Wind after restart");
  assert.ok(otherView.status === 200 && otherView.data.meId === other.id && !otherView.data.isMyAction
    && [ownerJson, otherJson].every((view) => !view.includes('"canonicalResume"')
      && !view.includes('"pending_json"') && !view.includes(checkpointId) && !view.includes(`"${top.id}"`)),
  "the optional checkpoint and next private draw stay hidden from both projections");
  const choice = await send("/api/rooms", { action: "trigger", ...auth, providerId: "lu_xun_second_wind",
    context: { actionRevision: ownerView.data.actionRevision, meId: actor.id, actorId: actor.id, phase: "response", pendingKind: "trigger" } });
  assert.ok(choice.status === 200, "the original actor legally applies Second Wind after restart");
  let after, finalRoom;
  for (let attempt = 0; attempt < 150; attempt += 1) {
    after = control(id);
    finalRoom = readRoom(id);
    if (finalRoom.phase === "play" && finalRoom.pending === null && after.acked === after.reserved) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const finalPlayers = readPlayers(id);
  const hand = JSON.parse(finalPlayers.find((player) => player.id === actor.id).hand);
  assert.ok(finalRoom.phase === "play" && finalRoom.pending === null && after.s === before.s + 2
    && after.p === before.p + 2 && after.reserved === before.reserved + 2
    && after.sealed === after.reserved && after.acked === after.reserved,
  "W06 and phase resume commit and ACK once after the optional wait");
  assert.ok(hand.length === 1 && same(hand[0], top) && same(JSON.parse(finalRoom.deck), JSON.parse(suspended.deck).slice(1))
    && finalRoom.discard === suspended.discard && same(physical(finalRoom, finalPlayers), ids),
  "the draw occurs once and the paid equipment remains conserved");
  assert.ok(count("canonical_write_permit", "room_uuid", id) === 0 && count("canonical_tx_step", "room_uuid", id) === 0
    && count("bot_work", "room_id", id) === 0 && count("bot_room_scheduler", "room_id", id) === 0,
  "the resumed optional wait leaves no permits, scratch or Bot Work");
});


test("W07 intent digest binds the authenticated private credential", async () => {
  const actorId = PORT01C_HOST_ID;
  const tokenHash = PORT01C_HOST_HASH;
  const snapshot = port01cSnapshot({
    room: { status: "playing", phase: "response", turn_seat: 0, pending_json: JSON.stringify({
      kind: "shared_response_window", windowId: "w07-digest-window", deadline: 5000,
      eligiblePlayerIds: [actorId], settlement: null,
    }) },
    players: [port01cPlayer(actorId, PORT01C_ROOM_ID, { name: "Host", tokenHash, seat: 0, controllerType: "human" })],
  });
  const permit = { roomUuid: PORT01C_ROOM_ID, sequence: 2, mutationId: `2:${"c".repeat(32)}`,
    intentDigest: "0".repeat(64), operationKind: "f1.test.w07.shared_submission" };
  const input = { kind: "w07_shared_submission", actorId, tokenHash, windowId: "w07-digest-window",
    choice: { kind: "pass" }, authorizedAt: 1000, now: 1001 };
  const original = await canonicalIntentDigest(snapshot, permit, input);
  const replayedWithDifferentCredential = await canonicalIntentDigest(snapshot, permit,
    { ...input, tokenHash: "d".repeat(64) });

  assert.equal(original === replayedWithDifferentCredential, false,
    "the same permit cannot be replayed with a different authenticated token hash");
});

// Existing bounded A04 response-window fixture and same-store restart proof.
async function localCanonicalPermitCall(action, room) {
  const response = await fetch(`${baseUrl}/__test/canonical-permit`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, roomId: room.roomUuid, roomCode: room.code }),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}

function assertPrivateStateEqual(actual, expected, label) {
  assert.equal(actual === expected, true, label);
}

function parsePrivateState(value) {
  try { return typeof value === "string" ? JSON.parse(value) : null; } catch { return null; }
}

async function protectedRoomPost(action, values, { localCanonical = false, drawEvidence = false } = {}) {
  const response = await fetch(`${baseUrl}${localCanonical ? "/__test/canonical" : "/api/rooms"}`, {
    method: "POST", headers: { "content-type": "application/json",
      ...(drawEvidence ? { "x-wtk-test-canonical-draw-evidence": "1" } : {}) },
    body: JSON.stringify(localCanonical ? { action, ...values } : { action, ...values }),
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}

async function protectedRoomActAs(action, room, actorId, values = {}, options = {}) {
  const view = await state(room.code, room.token, false, actorId);
  assert.equal(view.status, 200, "the authenticated protected Test controller can read its selected seat");
  const context = {
    actionRevision: view.data.actionRevision, meId: actorId, phase: view.data.phase,
    pendingKind: view.data.pending?.kind ?? null, actorId: view.data.actionPlayerId,
    ...(view.data.currentAction?.sharedWindow?.windowId ? { windowId: view.data.currentAction.sharedWindow.windowId }
      : view.data.currentAction?.negationWindowId ? { windowId: view.data.currentAction.negationWindowId } : {}),
  };
  return protectedRoomPost(action, { code: room.code, token: room.token, ...values, context }, options);
}

async function openProtectedCanonicalResponseWindow(kind, { playerCount = 4 } = {}) {
  const created = await protectedRoomPost("create-protected-lobby", { hostName: `FND-PORT-03A ${kind}` }, { localCanonical: true });
  assert.equal(created.status, 201, "the local protected fixture creates a real canonical lobby");
  const room = { code: created.data.room.code, roomUuid: query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`),
    hostId: created.data.room.meId, token: created.data.token };
  assert.ok(room.roomUuid, "the protected room has its persisted UUID");

  const added = await protectedRoomPost("add_test_players", { code: room.code, token: room.token,
    count: playerCount - 1, name: `FND-PORT-03A ${kind}` });
  assert.equal(added.status, 200, "the real protected route adds the host-controlled test seats");
  const enabled = await protectedRoomPost("enable_test_room", { code: room.code, token: room.token });
  assert.equal(enabled.status, 200, "the real protected route enables the local Test Mode room");
  const handsBySeat = kind === "entourage"
    ? Object.fromEntries(Array.from({ length: playerCount }, (_, seat) => [seat, ["Attack", "Dodge"]]))
    : kind === "shared"
    ? { 0: ["Attack", "Dodge", "Peach"], 1: ["Attack", "Dodge", "Peach"],
      2: ["Attack", "Dodge", "Peach"], 3: ["Attack", "Dodge", "Peach"] }
    : Object.fromEntries(Array.from({ length: playerCount }, (_, seat) => [seat,
      seat < 4 ? ["DrawTwo", "Negation", "Peach", "Attack"] : ["BumperHarvest", "Dodge", "Peach", "Attack"]]));
  const preset = await protectedRoomPost("configure_test_hands", { code: room.code, token: room.token,
    presetId: "custom", handsBySeat, expectedRevision: 0 });
  assert.equal(preset.status, 200, "the real protected route stores the deterministic local hand preset");
  const started = await protectedRoomPost("start", { code: room.code, token: room.token });
  assert.equal(started.status, 200, "the protected game starts through the existing game engine");

  const selectedHeroes = new Set();
  const lordHero = kind === "shared" ? "liu-bei" : "cao-cao";
  const safeHeroOrder = kind === "entourage" ? ["simayi", "xiahou-dun", "guo-jia"]
    : kind === "shared" ? ["guan-yu", "zhang-fei", "zhao-yun", "ma-chao", "huang-yueying"]
    : ["simayi", "xiahou-dun", "zhang-liao", "xu-chu", "guo-jia", "zhen-ji", "yue-jin"];
  while (query(`SELECT status FROM rooms WHERE id=${quote(room.roomUuid)}`) === "heroes") {
    const selector = JSON.parse(query(`SELECT json_object('id',id,'role',role,'options',hero_options_json) FROM players
      WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 AND hero IS NULL
      ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END, seat, id LIMIT 1`));
    assert.ok(selector, "the protected game exposes exactly one current Hero selector");
    const options = JSON.parse(selector.options);
    const requestedHero = selector.role === "Lord" ? lordHero
      : safeHeroOrder.find((id) => !selectedHeroes.has(id) && options.some((hero) => hero.id === id));
    const available = options.some((hero) => hero.id === requestedHero);
    assert.equal(available, true, "the Test Mode selector offers the exact deterministic legal Hero");
    const chosen = await protectedRoomActAs("choose_hero", room, selector.id, { heroId: requestedHero });
    assert.equal(chosen.status, 200, "the current controlled seat selects its legal Hero through the public route");
    selectedHeroes.add(requestedHero);
  }
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 AND hero IS NOT NULL`), String(playerCount));
  const lord = JSON.parse(query(`SELECT json_object('id',id,'seat',seat) FROM players WHERE room_id=${quote(room.roomUuid)} AND role='Lord'`));

  const active = JSON.parse(query(`SELECT json_object('seat',turn_seat,'phase',phase,'status',status) FROM rooms WHERE id=${quote(room.roomUuid)}`));
  assert.equal(active.status, "playing", "the protected game has entered its first real turn");
  assert.equal(Number(active.seat), Number(lord.seat), "the protected first turn belongs to the Lord");
  const actorId = lord.id;
  if (active.phase === "draw") {
    const drawn = await protectedRoomActAs("draw", room, actorId);
    assert.equal(drawn.status, 200, "the Lord completes the protected canonical draw transition");
  } else assert.equal(active.phase, "play", "the first real turn is in the Play Phase");

  if (kind === "entourage") {
    const ended = await protectedRoomActAs("end_turn", room, lord.id);
    assert.equal(ended.status, 200, "the Cao Cao fixture legally ends the first turn");
    const ending = parsePrivateState(query(`SELECT json_object('phase',phase,'hp',p.hp,'hand',p.hand_json)
      FROM rooms r JOIN players p ON p.room_id=r.id AND p.id=${quote(lord.id)} WHERE r.id=${quote(room.roomUuid)}`));
    if (ending.phase === "discard") {
      const hand = JSON.parse(ending.hand);
      const excess = hand.length - ending.hp;
      assert.ok(excess > 0, "the first turn has a real excess hand");
      const discarded = await protectedRoomActAs("discard_cards", room, lord.id,
        { cardIds: hand.slice(0, excess).map(card => card.id) });
      assert.equal(discarded.status, 200, "Cao Cao legally discards exactly the excess");
    }
    const stopAt = Date.now() + 15_000;
    let next;
    while (Date.now() < stopAt) {
      next = parsePrivateState(query(`SELECT json_object('id',p.id,'seat',p.seat,'phase',r.phase)
        FROM rooms r JOIN players p ON p.room_id=r.id AND p.seat=r.turn_seat WHERE r.id=${quote(room.roomUuid)}`));
      if (next?.id !== lord.id && next?.phase === "draw") break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(next?.id !== lord.id && next?.phase === "draw", true, "the next living seat owns Draw");
    assert.equal((await protectedRoomActAs("draw", room, next.id)).status, 200, "the next seat legally draws");
    const hand = parsePrivateState(query(`SELECT hand_json FROM players WHERE id=${quote(next.id)}`));
    const attack = hand.find(card => card.kind === "Attack");
    assert.ok(attack, "the current seat owns a physical Attack");
    assert.equal((await protectedRoomActAs("play_card", room, next.id, { cardId: attack.id, targetId: lord.id })).status,
      200, "the physical Attack targets the adjacent Cao Cao");
    const opened = await protectedRoomActAs("respond", room, lord.id, { providerId: "cao_cao_hujia" });
    assert.equal(opened.status, 200, "Cao Cao opens the real protected Entourage window");
    const pending = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomUuid)}`));
    assert.equal(pending?.continuation?.mode, "ENTOURAGE_DODGE", "the actual Entourage window is persisted");
    return { ...room, windowId: pending.windowId, participants: pending.eligiblePlayerIds,
      requesterId: lord.id, sourceId: next.id };
  }

  let windowId;
  let first;
  let second;
  if (kind === "shared") {
    const targetId = query(`SELECT id FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 AND id <> ${quote(lord.id)}
      ORDER BY CASE WHEN seat > ${Number(lord.seat)} THEN seat ELSE seat + 6 END LIMIT 1`);
    assert.ok(targetId, "the current Lord has a legal adjacent Attack target");
    const opened = await protectedRoomActAs("trigger", room, lord.id, { providerId: "liu_bei_jijiang", targetId });
    const serverErrorCode = typeof opened.data?.error === "string" && /^[a-z0-9_:-]{1,80}$/i.test(opened.data.error)
      ? opened.data.error : "unavailable";
    assert.equal(opened.status, 200,
      `the protected Liu Bei uses the real Influencing trigger through the public route (server error code: ${serverErrorCode})`);
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomUuid)}`));
    assert.equal(pending.kind, "shared_response_window", "the actual engine creates the shared response window");
    assert.equal(pending.continuation.mode, "INFLUENCING_ATTACK");
    windowId = pending.windowId;
    const members = pending.eligiblePlayerIds.filter((id) => id !== lord.id);
    assert.ok(members.length >= 2, "the current public eligibility set contains multiple Shu responders");
    const capture = async (id) => {
      const hand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
      const view = await state(room.code, room.token, false, id);
      assert.equal(view.status, 200, "the authenticated Test controller can observe a selected eligible responder");
      const option = view.data.currentAction?.options?.find((candidate) => candidate.providerId === "card" && candidate.satisfies === "attack"
        && candidate.selection?.eligibleCardIds?.some((cardId) => hand.some((card) => card.id === cardId)));
      const cardId = option?.selection?.eligibleCardIds.find((candidate) => hand.some((card) => card.id === candidate));
      assert.ok(option && cardId, "the eligible responder has a real legal physical Attack");
      return { actorId: id, context: { actionRevision: view.data.actionRevision, meId: id,
        phase: view.data.phase, pendingKind: view.data.pending?.kind ?? null,
        actorId: view.data.actionPlayerId, windowId },
      choice: { kind: "intent", providerId: option.providerId, cardIds: [cardId] } };
    };
    first = await capture(members[0]);
    second = await capture(members[1]);
  } else {
    const lordHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(lord.id)}`));
    const drawTwo = lordHand.find((card) => card.kind === "DrawTwo");
    const harvest = lordHand.find((card) => card.kind === "BumperHarvest");
    const root = drawTwo ?? harvest;
    assert.ok(root, "the current Lord holds a lawful protected Negation root");
    const opened = await protectedRoomActAs("play_card", room, actorId, { cardId: root.id });
    assert.equal(opened.status, 200, "the protected stratagem opens its Negation window through the public route");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomUuid)}`));
    assert.equal(pending.kind, "negation_window", "the actual engine creates the Negation window");
    windowId = pending.windowId;
    const participantId = pending.seatOrderPlayerIds.find((id) =>
      JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`)).some((card) => card.kind === "Negation"));
    assert.ok(participantId, "the current legal Negation order has a responder with a physical Negation");
    const hand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(participantId)}`));
    const view = await state(room.code, room.token, false, participantId);
    assert.equal(view.status, 200);
    const option = view.data.currentAction?.options?.find((candidate) => candidate.satisfies === "negate"
      && candidate.selection?.eligibleCardIds?.some((cardId) => hand.some((card) => card.id === cardId)));
    const cardId = option?.selection?.eligibleCardIds.find((candidate) => hand.some((card) => card.id === candidate));
    assert.ok(option && cardId, "the eligible Negation responder has a legal physical card");
    first = { actorId: participantId, context: { actionRevision: view.data.actionRevision, meId: participantId,
      phase: view.data.phase, pendingKind: view.data.pending?.kind ?? null,
      actorId: view.data.actionPlayerId, windowId },
    choice: { kind: "intent", providerId: option.providerId, cardIds: [cardId] } };
    const otherParticipantId = pending.seatOrderPlayerIds.find((id) => id !== participantId);
    assert.ok(otherParticipantId, "the Negation window has a distinct participant for the privacy assertion");
    second = { actorId: otherParticipantId };
  }
  const currentPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomUuid)}`));
  return { ...room, windowId, first, second,
    participants: kind === "negation" ? currentPending.seatOrderPlayerIds : currentPending.eligiblePlayerIds };
}

function captureA04WindowState(fixture, kind) {
  const submissionTable = kind === "shared" ? "shared_response_window_submissions" : "negation_window_submissions";
  return {
    room: query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,'pending',pending_json,
      'deck',deck_json,'discard',discard_json,'log',log_json,'skill',skill_state_json,'causal',causal_envelope_json)
      FROM rooms WHERE id=${quote(fixture.roomUuid)}`),
    players: query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role,'hero',hero,'hp',hp,
      'maxHp',max_hp,'hand',hand_json,'equipment',equipment_json,'judgement',judgement_json))
      FROM (SELECT id,seat,role,hero,hp,max_hp,hand_json,equipment_json,judgement_json FROM players
        WHERE room_id=${quote(fixture.roomUuid)} ORDER BY seat,id)`),
    control: query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,'reserved',reserved_high,
      'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`),
    submissions: Number(query(`SELECT COUNT(*) FROM ${submissionTable} WHERE room_id=${quote(fixture.roomUuid)}
      AND window_id=${quote(fixture.windowId)}`)),
    permits: Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)}`)),
    scratch: Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(fixture.roomUuid)}`)),
    work: Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(fixture.roomUuid)}`)),
  };
}

async function assertA04ForeignSeatChoiceIsRejected(fixture, kind) {
  const ownerId = fixture.first.actorId;
  const otherId = fixture.second.actorId;
  const cardId = fixture.first.choice.cardIds[0];
  const ownerHand = JSON.parse(query(`SELECT hand_json FROM players WHERE room_id=${quote(fixture.roomUuid)}
    AND id=${quote(ownerId)}`) ?? "[]");
  const otherHand = JSON.parse(query(`SELECT hand_json FROM players WHERE room_id=${quote(fixture.roomUuid)}
    AND id=${quote(otherId)}`) ?? "[]");
  assert.equal(ownerId !== otherId, true, "the protected window has two distinct response seats");
  assert.equal(ownerHand.some((card) => card.id === cardId), true,
    "the selected response card belongs to the first seat");
  assert.equal(otherHand.some((card) => card.id === cardId), false,
    "the selected response card is not held by the second seat");

  const before = captureA04WindowState(fixture, kind);
  assert.equal(before.submissions, 0, "neither response seat has submitted before the cross-seat attempt");
  const rejected = await protectedRoomActAs("respond", fixture, otherId, { windowId: fixture.windowId,
    providerId: fixture.first.choice.providerId, cardIds: fixture.first.choice.cardIds, cardId });
  const expectedError = kind === "shared" ? "Choose a legal physical response from your own cards."
    : "That Negation provider or physical card is no longer available.";
  assert.equal(rejected.status === 409, true, "the second seat cannot spend the first seat's response card");
  assert.equal(rejected.data?.error === expectedError, true,
    "the denial is the own-card legality rejection, not a stale context or window response");

  const after = captureA04WindowState(fixture, kind);
  assert.equal(after.room === before.room, true, "the rejected cross-seat response leaves the room unchanged");
  assert.equal(after.players === before.players, true, "the rejected cross-seat response leaves every seat unchanged");
  assert.equal(after.control === before.control, true, "the rejected cross-seat response does not advance S/P or watermarks");
  assert.equal(after.submissions === before.submissions, true, "the rejected cross-seat response creates no H/N submission");
  assert.equal(after.permits === before.permits, true, "the rejected cross-seat response creates no canonical permit");
  assert.equal(after.scratch === before.scratch, true, "the rejected cross-seat response leaves no canonical scratch");
  assert.equal(after.work === before.work, true, "the rejected cross-seat response creates no Bot Work");
}

if (process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL) {
  registerProtectedRuntimeTest("FND-PORT-03A W07 ACK survives same-store Worker restart and deadline Alarm", {
    timeout: 30_000,
  }, async () => {
    const runner = {
      generation: Number(process.env.GAME_TEST_WORKER_RESTART_GENERATION),
      identity: process.env.GAME_TEST_WORKER_RESTART_IDENTITY,
    };
    assert.ok(Number.isSafeInteger(runner.generation) && runner.generation > 0 && runner.identity,
      "the test runner identifies the initial Worker process generation");

    const fixture = await openProtectedCanonicalResponseWindow("negation");
    const initialNegationPending = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(fixture.roomUuid)}`));
    assert.equal(initialNegationPending?.kind === "negation_window"
      && initialNegationPending.continuation?.effect?.kind === "draw_two", true,
    "the lawful DrawTwo root opens its original Negation window");
    assert.equal(Number(query(`SELECT COUNT(*) FROM negation_window_submissions
      WHERE room_id=${quote(fixture.roomUuid)} AND window_id=${quote(initialNegationPending.windowId)}`)), 0,
    "the initial DrawTwo window has no W07 response receipt before its deadline is bound");
    const initialNegationPermit = await localCanonicalPermitCall("init", fixture);
    assert.equal(initialNegationPermit.status, 200);
    assert.equal(initialNegationPermit.data.alarmAt, initialNegationPending.deadline,
      "the W05 DrawTwo opening durably arms its exact new-window deadline before any W07 response");
    assert.equal(initialNegationPermit.data.confirmedAckThrough, Number(query(`SELECT acked_through
      FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`)),
    "the W05 opening's exact deadline is retained through canonical receipt ACK");
    const pendingBefore = query(`SELECT phase || ':' || pending_json FROM rooms WHERE id=${quote(fixture.roomUuid)}`);
    const negationPendingBefore = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(fixture.roomUuid)}`));
    const ownHandBefore = query(`SELECT hand_json FROM players WHERE id=${quote(fixture.first.actorId)}`);
    const controlBeforeAck = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(fixture.roomUuid)}`));
    const response = await protectedRoomActAs("respond", fixture, fixture.first.actorId, { windowId: fixture.windowId,
      providerId: fixture.first.choice.providerId, cardIds: fixture.first.choice.cardIds,
      cardId: fixture.first.choice.cardIds[0] });
    assert.equal(response.status, 200, "the legal W07 response is committed and acknowledged before restart");

    const controlAfterAck = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(fixture.roomUuid)}`));
    assert.equal(controlAfterAck.s, controlBeforeAck.s + 1, "the legal response advances scheduling revision exactly once");
    assert.equal(controlAfterAck.p, controlBeforeAck.p + 1, "the legal response advances projection revision exactly once");
    for (const field of ["reserved", "sealed", "acked"]) {
      assert.equal(controlAfterAck[field], controlBeforeAck[field] + 1, `the legal response advances ${field} exactly once`);
    }

    const submissionBefore = query(`SELECT submission_json FROM negation_window_submissions
      WHERE room_id=${quote(fixture.roomUuid)} AND window_id=${quote(fixture.windowId)}
        AND player_id=${quote(fixture.first.actorId)}`);
    const negationRoomZonesBefore = parsePrivateState(query(`SELECT json_object('deck',deck_json,'discard',discard_json)
      FROM rooms WHERE id=${quote(fixture.roomUuid)}`));
    const negationPlayerZonesBefore = parsePrivateState(query(`SELECT json_group_array(json_object('id',id,'hand',hand_json,
      'equipment',equipment_json,'judgement',judgement_json)) FROM (SELECT id,hand_json,equipment_json,judgement_json
        FROM players WHERE room_id=${quote(fixture.roomUuid)} ORDER BY seat,id)`));
    assertPrivateStateEqual(submissionBefore, JSON.stringify(fixture.first.choice),
      "the exact private response remains in its authorized D1 submission row");
    const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(fixture.roomUuid)}`));
    assert.equal(pending.kind === "negation_window", true, "the ACK leaves the original response window open");
    assert.equal(pending.windowId === fixture.windowId, true, "the same response window remains active");
    const windowDeadline = pending.deadline;
    assert.equal(Number.isSafeInteger(windowDeadline), true, "the live window stores an exact integer deadline");
    assert.equal((pending.settlement ?? null) === null, true, "the submission does not settle the response window");
    assert.ok(windowDeadline - Date.now() > 2_000, "the real window deadline leaves time to restart the local Worker");

    const eligibleNext = fixture.participants.find((id) => id !== fixture.first.actorId
      && JSON.parse(query(`SELECT hand_json FROM players WHERE room_id=${quote(fixture.roomUuid)} AND id=${quote(id)}`) ?? "null")
        ?.some((card) => card.kind === "Negation"));
    assert.ok(eligibleNext, "a distinct unsubmitted participant has the next executable Negation obligation");
    const nextView = await state(fixture.code, fixture.token, false, eligibleNext);
    assert.equal(nextView.status, 200);
    assert.equal(nextView.data.currentAction?.kind, "response");
    assert.equal(nextView.data.currentAction?.negationWindowId, fixture.windowId);
    assert.equal(nextView.data.currentAction?.legalActions.includes("respond"), true,
      "the next eligible participant has a legal response before the deadline");

    const permitBeforeRestart = await localCanonicalPermitCall("init", fixture);
    assert.equal(permitBeforeRestart.status, 200, "the canonical permit owner is readable before Worker restart");
    assert.deepEqual(Object.keys(permitBeforeRestart.data).sort(), ["state", "generation", "allocatedHigh", "coveredThrough",
      "confirmedAckThrough", "coveredS", "entryCount", "alarmAt"].sort(),
    "the durable DO summary contains no private response choice payload");
    assert.equal(permitBeforeRestart.data.state, "ready");
    assert.equal(permitBeforeRestart.data.alarmAt, windowDeadline,
      "the exact W07 deadline Alarm is armed immediately after ACK");

    const sharedFixture = await openProtectedCanonicalResponseWindow("shared");
    const initialSharedPending = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(sharedFixture.roomUuid)}`));
    assert.equal(initialSharedPending?.kind === "shared_response_window"
      && initialSharedPending.continuation?.mode === "INFLUENCING_ATTACK", true,
    "the lawful Liu Bei Jijiang root opens its initial shared response window");
    assert.equal(Number(query(`SELECT COUNT(*) FROM shared_response_window_submissions
      WHERE room_id=${quote(sharedFixture.roomUuid)} AND window_id=${quote(initialSharedPending.windowId)}`)), 0,
    "the initial Jijiang window has no W07 response receipt before its deadline is bound");
    const initialSharedPermit = await localCanonicalPermitCall("init", sharedFixture);
    assert.equal(initialSharedPermit.status, 200);
    assert.equal(initialSharedPermit.data.alarmAt, initialSharedPending.deadline,
      "the W05 Jijiang opening durably arms its exact new-window deadline before any W07 response");
    assert.equal(initialSharedPermit.data.confirmedAckThrough, Number(query(`SELECT acked_through
      FROM canonical_room_control WHERE room_uuid=${quote(sharedFixture.roomUuid)}`)),
    "the W05 Jijiang opening's exact deadline is retained through canonical receipt ACK");
    const sharedRoomBeforeContinuation = query(`SELECT json_object('deck',deck_json,'discard',discard_json)
      FROM rooms WHERE id=${quote(sharedFixture.roomUuid)}`);
    const sharedPlayersBeforeContinuation = query(`SELECT json_group_array(json_object('id',id,'hand',hand_json,
      'equipment',equipment_json,'judgement',judgement_json)) FROM (SELECT id,hand_json,equipment_json,judgement_json
        FROM players WHERE room_id=${quote(sharedFixture.roomUuid)} ORDER BY seat,id)`);
    const sharedControlBefore = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(sharedFixture.roomUuid)}`));
    const sharedFirstPass = await protectedRoomActAs("decline_response", sharedFixture, sharedFixture.first.actorId,
      { windowId: sharedFixture.windowId });
    assert.equal(sharedFirstPass.status, 200, "the first lawful H pass is acknowledged before Worker restart");
    const sharedPendingBeforeRestart = query(`SELECT phase || ':' || pending_json FROM rooms
      WHERE id=${quote(sharedFixture.roomUuid)}`);
    const sharedPending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(sharedFixture.roomUuid)}`));
    assert.equal(sharedPending.kind === "shared_response_window" && sharedPending.windowId === sharedFixture.windowId
      && sharedPending.settlement == null, true, "the H window remains in flight after its first ACK");
    const sharedSubmissionBeforeRestart = query(`SELECT submission_json FROM shared_response_window_submissions
      WHERE room_id=${quote(sharedFixture.roomUuid)} AND window_id=${quote(sharedFixture.windowId)}
        AND player_id=${quote(sharedFixture.first.actorId)}`);
    assertPrivateStateEqual(sharedSubmissionBeforeRestart, JSON.stringify({ kind: "pass" }),
      "the exact first H pass is durably stored before Worker restart");
    assert.equal(Number(query(`SELECT COUNT(*) FROM shared_response_window_submissions
      WHERE room_id=${quote(sharedFixture.roomUuid)} AND window_id=${quote(sharedFixture.windowId)}`)), 1,
    "only the first H seat has submitted before Worker restart");
    const sharedControlAfterFirst = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(sharedFixture.roomUuid)}`));
    for (const field of ["s", "p", "reserved", "sealed", "acked"]) {
      assert.equal(sharedControlAfterFirst[field], sharedControlBefore[field] + 1,
        `the first H response advances ${field} exactly once before restart`);
    }
    const sharedDeadline = sharedPending.deadline;
    assert.equal(Number.isSafeInteger(sharedDeadline), true, "the H window has an exact persisted deadline");
    assert.ok(windowDeadline - Date.now() > 2_000 && sharedDeadline - Date.now() > 2_000,
      "both lawful windows retain time for same-store restart and real continuation");
    const sharedPermitBeforeRestart = await localCanonicalPermitCall("init", sharedFixture);
    assert.equal(sharedPermitBeforeRestart.status, 200, "the H DO owner is readable before Worker restart");
    assert.equal(sharedPermitBeforeRestart.data.state, "ready");
    assert.equal(sharedPermitBeforeRestart.data.alarmAt, sharedDeadline,
      "the H W07 deadline Alarm is durably armed before Worker restart");

    const restarted = await restartLocalWorker();
    assert.equal(restarted.previousGeneration, runner.generation);
    assert.equal(restarted.generation, runner.generation + 1, "the runner starts a new Worker process generation");
    assert.equal(restarted.previousIdentity, runner.identity);
    assert.notEqual(restarted.identity, runner.identity, "the new Wrangler process has a distinct identity");
    assert.notEqual(restarted.pid, restarted.previousPid, "the restart uses a distinct Wrangler process ID");
    assert.equal(restarted.persistPathStable, true, "Wrangler reused the exact original --persist-to directory");

    const sharedPendingAfterRestart = query(`SELECT phase || ':' || pending_json FROM rooms
      WHERE id=${quote(sharedFixture.roomUuid)}`);
    const sharedSubmissionAfterRestart = query(`SELECT submission_json FROM shared_response_window_submissions
      WHERE room_id=${quote(sharedFixture.roomUuid)} AND window_id=${quote(sharedFixture.windowId)}
        AND player_id=${quote(sharedFixture.first.actorId)}`);
    const sharedControlAfterRestart = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(sharedFixture.roomUuid)}`));
    assertPrivateStateEqual(sharedPendingAfterRestart, sharedPendingBeforeRestart,
      "the same in-flight H window survives the same-store Worker restart");
    assertPrivateStateEqual(sharedSubmissionAfterRestart, sharedSubmissionBeforeRestart,
      "the exact H W07 pass receipt survives the same-store Worker restart");
    assert.deepEqual(sharedControlAfterRestart, sharedControlAfterFirst,
      "Worker restart does not duplicate or advance H S/P/ACK state");
    const sharedPermitAfterRestart = await localCanonicalPermitCall("init", sharedFixture);
    assert.equal(sharedPermitAfterRestart.status, 200, "the same H DO owner is recovered after Worker restart");
    assert.equal(sharedPermitAfterRestart.data.generation, sharedPermitBeforeRestart.data.generation,
      "the H DO generation is retained across Worker restart");
    for (const field of ["allocatedHigh", "coveredThrough", "confirmedAckThrough", "coveredS", "entryCount"]) {
      assert.equal(sharedPermitAfterRestart.data[field], sharedPermitBeforeRestart.data[field],
        `same-store restart preserves H canonical ${field}`);
    }
    assert.equal(sharedPermitAfterRestart.data.alarmAt, sharedDeadline,
      "the H deadline Alarm survives same-store Worker restart");

    const pendingAfterRestart = query(`SELECT phase || ':' || pending_json FROM rooms WHERE id=${quote(fixture.roomUuid)}`);
    const submissionAfterRestart = query(`SELECT submission_json FROM negation_window_submissions
      WHERE room_id=${quote(fixture.roomUuid)} AND window_id=${quote(fixture.windowId)}
        AND player_id=${quote(fixture.first.actorId)}`);
    const ownHandAfterRestart = query(`SELECT hand_json FROM players WHERE id=${quote(fixture.first.actorId)}`);
    const controlAfterRestart = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(fixture.roomUuid)}`));
    assertPrivateStateEqual(pendingAfterRestart, pendingBefore, "the same D1 response window survives process restart exactly");
    assertPrivateStateEqual(submissionAfterRestart, submissionBefore, "the acknowledged W07 receipt survives same-store restart");
    assertPrivateStateEqual(ownHandAfterRestart, ownHandBefore, "the private response card remains unconsumed");
    assert.deepEqual(controlAfterRestart, controlAfterAck, "restart does not change canonical S/P or ACK watermarks");
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0,
      "the acknowledged receipt is still reclaimed exactly once after restart");
    const permitAfterRestart = await localCanonicalPermitCall("init", fixture);
    assert.equal(permitAfterRestart.status, 200, "the same DO storage owner is recovered after Wrangler restart");
    assert.equal(permitAfterRestart.data.generation, permitBeforeRestart.data.generation,
      "DO generation is retained rather than reconstructed or reset");
    for (const field of ["allocatedHigh", "coveredThrough", "confirmedAckThrough", "coveredS", "entryCount"]) {
      assert.equal(permitAfterRestart.data[field], permitBeforeRestart.data[field],
        `same-store restart preserves canonical ${field}`);
    }
    assert.equal(permitAfterRestart.data.alarmAt, windowDeadline,
      "the exact W07 deadline Alarm survives same-store Worker restart");

    const winningShared = await openProtectedCanonicalResponseWindow("shared");
    const winningPending = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(winningShared.roomUuid)}`));
    const winningCardId = winningShared.first.choice.cardIds[0];
    const winningHandBefore = JSON.parse(query(`SELECT hand_json FROM players WHERE room_id=${quote(winningShared.roomUuid)}
      AND id=${quote(winningShared.first.actorId)}`));
    const winningCard = winningHandBefore.find((card) => card.id === winningCardId);
    assert.equal(winningCard?.kind, "Attack", "the Jijiang winner provides a physical Attack");
    const winningDiscardBefore = JSON.parse(query(`SELECT discard_json FROM rooms WHERE id=${quote(winningShared.roomUuid)}`));
    const winningControlBefore = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(winningShared.roomUuid)}`));
    const winningResponse = await protectedRoomActAs("respond", winningShared, winningShared.first.actorId, {
      windowId: winningShared.windowId, providerId: winningShared.first.choice.providerId,
      cardIds: winningShared.first.choice.cardIds, cardId: winningCardId,
    });
    assert.equal(winningResponse.status, 200, "the legal Jijiang Attack submission is acknowledged");
    assertPrivateStateEqual(query(`SELECT hand_json FROM players WHERE room_id=${quote(winningShared.roomUuid)}
      AND id=${quote(winningShared.first.actorId)}`), JSON.stringify(winningHandBefore),
    "W07 does not consume the Attack before settlement");
    const winningPermit = await localCanonicalPermitCall("init", winningShared);
    assert.equal(winningPermit.status, 200);
    assert.equal(winningPermit.data.alarmAt, winningPending.deadline, "the winning H window retains its durable deadline");

    let sharedSettled = false;
    let negationAdvanced = false;
    // Run the independent Entourage fixture while the existing windows await their
    // deadlines; it never shares a room or a Worker restart with those fixtures.
    const entourageCheck = (async () => {
      // The shared W07/W08/W09 path also settles a real Cao Cao invocation.
      // Submit the lower-priority Dodge first; only the higher-priority payer is charged.
      const entourage = await openProtectedCanonicalResponseWindow("entourage");
      const helpers = entourage.participants;
      assert.ok(helpers.length >= 2, "Entourage has multiple living Wei helpers");
      const readHand = id => parsePrivateState(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
      const readWatermarks = () => parsePrivateState(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
        'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
        WHERE room_uuid=${quote(entourage.roomUuid)}`));
      const high = helpers[0], low = helpers[1];
      const highHand = readHand(high), lowHand = readHand(low);
      const highDodge = highHand.find(card => card.kind === "Dodge");
      const lowDodge = lowHand.find(card => card.kind === "Dodge");
      assert.ok(highDodge && lowDodge, "both Wei helpers own a physical Dodge");
      const discardBefore = parsePrivateState(query(`SELECT discard_json FROM rooms WHERE id=${quote(entourage.roomUuid)}`));
      const beforeEntourage = readWatermarks();
      const sourceSeat = Number(query(`SELECT seat FROM players WHERE room_id=${quote(entourage.roomUuid)}
        AND id=${quote(entourage.sourceId)}`));
      for (const id of [low, high, ...helpers.slice(2)]) {
        const choice = id === low ? lowDodge : id === high ? highDodge : null;
        const submitted = await protectedRoomActAs(choice ? "respond" : "decline_response", entourage, id, {
          windowId: entourage.windowId, ...(choice ? { providerId: "card", cardId: choice.id } : {}),
        });
        assert.equal(submitted.status, 200, "each authorized shared choice is acknowledged");
      }
      const entourageUntil = Date.now() + 5_000;
      let settled = false;
      let room, control;
      while (Date.now() < entourageUntil) {
        room = parsePrivateState(query(`SELECT json_object('phase',phase,'seat',turn_seat,'pending',pending_json)
          FROM rooms WHERE id=${quote(entourage.roomUuid)}`));
        control = readWatermarks();
        settled = room.phase === "play-struck" && room.seat === sourceSeat && room.pending === null
          && control.reserved === control.sealed && control.sealed === control.acked;
        if (settled) break;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      if (!settled) {
        let pending;
        try { pending = room?.pending ? JSON.parse(room.pending) : null; } catch { pending = undefined; }
        const fixed = (value, allowed) => value == null ? "none" : allowed.includes(value) ? value : "other";
        const permit = parsePrivateState(query(`SELECT COALESCE((SELECT json_object('kind',operation_kind,'state',state)
          FROM canonical_write_permit WHERE room_uuid=${quote(entourage.roomUuid)} ORDER BY sequence DESC LIMIT 1), '{}')`));
        const h = Number(query(`SELECT COUNT(*) FROM shared_response_window_submissions
          WHERE room_id=${quote(entourage.roomUuid)} AND window_id=${quote(entourage.windowId)}`));
        assert.fail(`the exact Entourage winner resumes the original play: ${JSON.stringify({
          phase: fixed(room?.phase, ["play-struck", "play", "response", "resolving", "finished"]),
          pending: fixed(pending?.kind, ["shared_response_window", "response", "dying"]),
          settlement: fixed(pending?.settlement?.state, ["CLAIMED"]),
          sourceTurn: room?.seat === sourceSeat, control, h,
          permit: { kind: fixed(permit.kind, ["f1.w05.play", "f1.test.w07.shared_submission", "f1.w08.window_claim", "f1.w09.window_settle"]),
            state: fixed(permit.state, ["registered", "committed", "no_effect", "sealed_uncommitted"]) },
        })}`);
      }
      assert.equal(JSON.stringify(readHand(high)) === JSON.stringify(highHand.filter(card => card.id !== highDodge.id)), true,
        "the higher-priority helper pays exactly one Dodge");
      assert.equal(JSON.stringify(readHand(low)) === JSON.stringify(lowHand), true, "the losing intent pays nothing");
      const discardAfter = parsePrivateState(query(`SELECT discard_json FROM rooms WHERE id=${quote(entourage.roomUuid)}`));
      assert.equal(JSON.stringify(discardAfter) === JSON.stringify([...discardBefore, highDodge]), true,
        "the exact winning Dodge is discarded once");
      assert.equal(Number(query(`SELECT COUNT(*) FROM shared_response_window_submissions
        WHERE room_id=${quote(entourage.roomUuid)} AND window_id=${quote(entourage.windowId)}`)), 0,
      "the old window's exact submissions are retired");
      const afterEntourage = readWatermarks();
      for (const field of ["s", "p", "reserved", "sealed", "acked"]) {
        assert.equal(afterEntourage[field], beforeEntourage[field] + helpers.length + 2, `Entourage advances ${field} once per stage`);
      }
    })().then(() => null, error => error);
    const continuationStopAt = Math.max(windowDeadline, sharedDeadline) + 1_500;
    while (Date.now() < continuationStopAt) {
      const sharedTerminal = query(`SELECT phase='play' AND pending_json IS NULL FROM rooms
        WHERE id=${quote(sharedFixture.roomUuid)}`) === "1";
      const sharedAcked = JSON.parse(query(`SELECT json_object('reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
        FROM canonical_room_control WHERE room_uuid=${quote(sharedFixture.roomUuid)}`));
      sharedSettled = sharedTerminal && sharedAcked.reserved === sharedAcked.sealed
        && sharedAcked.sealed === sharedAcked.acked;
      const currentNegationPending = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(fixture.roomUuid)}`));
      const negationAcked = JSON.parse(query(`SELECT json_object('reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
        FROM canonical_room_control WHERE room_uuid=${quote(fixture.roomUuid)}`));
      negationAdvanced = currentNegationPending?.kind === "negation_window"
        && currentNegationPending.windowId !== fixture.windowId && currentNegationPending.settlement == null
        && negationAcked.reserved === negationAcked.sealed && negationAcked.sealed === negationAcked.acked;
      if (sharedSettled && negationAdvanced) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const entourageError = await entourageCheck;
    if (entourageError) throw entourageError;
    assert.equal(sharedSettled, true,
      "the expired H window autonomously reaches its no-winner terminal state after restart without a client nudge");
    assert.equal(negationAdvanced, true,
      "the expired N window autonomously commits its exact W08/W09 successor after restart without a client nudge");
    assert.equal(query(`SELECT json_object('deck',deck_json,'discard',discard_json) FROM rooms
      WHERE id=${quote(sharedFixture.roomUuid)}`) === sharedRoomBeforeContinuation, true,
    "the restarted H no-winner continuation preserves deck and discard exactly");
    assert.equal(query(`SELECT json_group_array(json_object('id',id,'hand',hand_json,'equipment',equipment_json,'judgement',judgement_json))
      FROM (SELECT id,hand_json,equipment_json,judgement_json FROM players
        WHERE room_id=${quote(sharedFixture.roomUuid)} ORDER BY seat,id)`) === sharedPlayersBeforeContinuation, true,
    "the restarted H no-winner continuation preserves every physical player card zone");
    assert.equal(Number(query(`SELECT COUNT(*) FROM shared_response_window_submissions
      WHERE room_id=${quote(sharedFixture.roomUuid)} AND window_id=${quote(sharedFixture.windowId)}`)), 0,
    "the exact H submission rows are retired by W09 after restart");
    const sharedControlAfterSettlement = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(sharedFixture.roomUuid)}`));
    const sharedExpectedCommits = 3;
    assert.equal(sharedControlAfterSettlement.reserved === sharedControlAfterSettlement.sealed
      && sharedControlAfterSettlement.sealed === sharedControlAfterSettlement.acked, true,
    "the restarted H W07/W08/W09 receipts are all sealed and ACKed");
    assert.equal(sharedControlAfterSettlement.reserved === sharedControlBefore.reserved + sharedExpectedCommits, true,
      "the H W07 submission plus one W08 and one W09 commit exactly once after restart");
    assert.equal(sharedControlAfterSettlement.s === sharedControlBefore.s + sharedExpectedCommits, true,
      "the expired H window advances scheduling revision once for W08 and once for W09");
    assert.equal(sharedControlAfterSettlement.p === sharedControlBefore.p + sharedExpectedCommits, true,
      "the expired H window advances projection revision once for W08 and once for W09");
    const sharedLastLog = query(`SELECT json_extract(log_json,'$[#-1]') FROM rooms WHERE id=${quote(sharedFixture.roomUuid)}`);
    const sharedLastEvent = typeof sharedLastLog === "string" && sharedLastLog.startsWith("@event:")
      ? JSON.parse(sharedLastLog.slice("@event:".length)) : null;
    assert.equal(sharedLastEvent?.message === "No Attack was provided with Influencing.", true,
      "the restarted H continuation records its exact no-winner outcome");
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(sharedFixture.roomUuid)}`)), 0,
      "the restarted H continuation leaves no canonical scratch");
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(sharedFixture.roomUuid)}`)), 0,
      "the restarted H receipts are reclaimed after ACK");
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(sharedFixture.roomUuid)}`)), 0,
      "the restarted Human/Test H continuation creates no Bot Work");
    const sharedPermitAfterSettlement = await localCanonicalPermitCall("init", sharedFixture);
    assert.equal(sharedPermitAfterSettlement.status, 200);
    assert.equal(sharedPermitAfterSettlement.data.confirmedAckThrough, sharedControlAfterSettlement.acked,
      "the same H DO owner durably confirms the final W09 ACK watermark");

    const negationPendingAfterWake = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(fixture.roomUuid)}`));
    assert.equal(negationPendingAfterWake.kind === "negation_window" && negationPendingAfterWake.windowId !== fixture.windowId
      && negationPendingAfterWake.continuation?.kind === "negation"
      && negationPendingAfterWake.continuation.negated === !negationPendingBefore.continuation.negated,
    true, "the deadline successor is the real next Negation window with the correct toggled effect state");
    const reopenedWindowId = negationPendingAfterWake.windowId;
    const reopenedWindowDeadline = negationPendingAfterWake.deadline;
    assert.equal(Number.isSafeInteger(reopenedWindowDeadline) && reopenedWindowDeadline > Date.now(), true,
      "the W09-reopened DrawTwo window has a future deadline");
    assert.equal(Number(query(`SELECT COUNT(*) FROM negation_window_submissions
      WHERE room_id=${quote(fixture.roomUuid)} AND window_id=${quote(reopenedWindowId)}`)), 0,
    "the W09-reopened DrawTwo window starts with no W07 response receipts");
    const reopenedRoomZonesBeforeExpiry = query(`SELECT json_object('deck',deck_json,'discard',discard_json)
      FROM rooms WHERE id=${quote(fixture.roomUuid)}`);
    const reopenedPlayersBeforeExpiry = query(`SELECT json_group_array(json_object('id',id,'hand',hand_json,
      'equipment',equipment_json,'judgement',judgement_json)) FROM (SELECT id,hand_json,equipment_json,judgement_json
        FROM players WHERE room_id=${quote(fixture.roomUuid)} ORDER BY seat,id)`);
    const reopenedPermitBeforeExpiry = await localCanonicalPermitCall("init", fixture);
    assert.equal(reopenedPermitBeforeExpiry.status, 200);
    assert.equal(reopenedPermitBeforeExpiry.data.alarmAt, reopenedWindowDeadline,
      "the W09 claim/settlement receipt retains the exact reopened-window deadline");
    const negationControlAfterWake = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(fixture.roomUuid)}`));
    assert.equal(reopenedPermitBeforeExpiry.data.confirmedAckThrough, negationControlAfterWake.acked,
      "the original W09 receipt is ACKed while its reopened-window timer remains armed");
    assert.equal(negationControlAfterWake.reserved === negationControlAfterWake.sealed
      && negationControlAfterWake.sealed === negationControlAfterWake.acked, true,
    "the deadline N W08/W09 receipts are both sealed and ACKed after restart");
    for (const field of ["s", "p", "reserved", "sealed", "acked"]) {
      assert.equal(negationControlAfterWake[field], controlAfterAck[field] + 2,
        `the N deadline commits exactly one W08 and one W09 after the acknowledged W07 submission (${field})`);
    }
    assert.equal(Number(query(`SELECT COUNT(*) FROM negation_window_submissions WHERE room_id=${quote(fixture.roomUuid)}
      AND window_id=${quote(fixture.windowId)}`)), 0,
    "the original N submission row is retired by W09 after restart");
    const negationRoomZonesAfter = parsePrivateState(query(`SELECT json_object('deck',deck_json,'discard',discard_json)
      FROM rooms WHERE id=${quote(fixture.roomUuid)}`));
    const negationPlayerZonesAfter = parsePrivateState(query(`SELECT json_group_array(json_object('id',id,'hand',hand_json,
      'equipment',equipment_json,'judgement',judgement_json)) FROM (SELECT id,hand_json,equipment_json,judgement_json
        FROM players WHERE room_id=${quote(fixture.roomUuid)} ORDER BY seat,id)`));
    const negationCardId = fixture.first.choice.cardIds[0];
    const negationOwnerBefore = negationPlayerZonesBefore.find((player) => player.id === fixture.first.actorId);
    const negationOwnerAfter = negationPlayerZonesAfter.find((player) => player.id === fixture.first.actorId);
    const negationHandBefore = parsePrivateState(negationOwnerBefore?.hand) ?? [];
    const negationHandAfter = parsePrivateState(negationOwnerAfter?.hand) ?? [];
    const selectedNegation = negationHandBefore.find((physical) => physical.id === negationCardId);
    assert.equal(Boolean(selectedNegation && negationOwnerAfter
      && JSON.stringify(negationHandAfter) === JSON.stringify(negationHandBefore.filter((physical) => physical.id !== negationCardId))),
    true, "the winning physical Negation is consumed from only its owner's hand exactly once");
    const expectedNegationDiscard = [...parsePrivateState(negationRoomZonesBefore.discard), selectedNegation];
    assert.equal(JSON.stringify(negationRoomZonesAfter.deck) === JSON.stringify(negationRoomZonesBefore.deck), true,
      "the DrawTwo winner settlement does not change the draw deck");
    assert.equal(JSON.stringify(parsePrivateState(negationRoomZonesAfter.discard)) === JSON.stringify(expectedNegationDiscard), true,
      "the original DrawTwo and one winning Negation remain in discard with exact physical identity conservation");
    const expectedNegationPlayers = negationPlayerZonesBefore.map((player) => player.id === fixture.first.actorId
      ? { ...player, hand: JSON.stringify(parsePrivateState(player.hand).filter((physical) => physical.id !== negationCardId)) } : player);
    assert.equal(JSON.stringify(negationPlayerZonesAfter) === JSON.stringify(expectedNegationPlayers), true,
      "all N player card zones change only by the one winning Negation leaving its owner's hand");
    const negationLog = parsePrivateState(query(`SELECT log_json FROM rooms WHERE id=${quote(fixture.roomUuid)}`));
    const cancelFactObserved = negationLog.some((entry) => {
      if (typeof entry !== "string" || !entry.startsWith("@event:")) return false;
      try {
        const event = JSON.parse(entry.slice("@event:".length));
        return event?.publicFact?.category === "EFFECT_CANCELLED"
          && event.publicFact.effect?.kind === "cancel_effect"
          && event.publicFact.effect.label === negationPendingBefore.continuation.cardName;
      } catch { return false; }
    });
    assert.equal(cancelFactObserved, true, "the autonomous N successor records the exact public cancellation result");
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0,
      "the autonomous N successor leaves no canonical scratch");
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0,
      "the autonomous N successor reclaims its acknowledged permits");
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(fixture.roomUuid)}`)), 0,
      "the autonomous N successor creates no Bot Work");
    const negationPermitAfterWake = await localCanonicalPermitCall("init", fixture);
    assert.equal(negationPermitAfterWake.status, 200);
    assert.equal(negationPermitAfterWake.data.confirmedAckThrough, negationControlAfterWake.acked,
      "the same N DO owner confirms the final W09 ACK watermark");

    let reopenedNegationSettled = false;
    const reopenedContinuationStopAt = reopenedWindowDeadline + 1_500;
    while (Date.now() < reopenedContinuationStopAt) {
      const terminal = query(`SELECT status='playing' AND phase='play' AND pending_json IS NULL FROM rooms
        WHERE id=${quote(fixture.roomUuid)}`) === "1";
      const control = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
        'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
        WHERE room_uuid=${quote(fixture.roomUuid)}`));
      reopenedNegationSettled = terminal && control.reserved === control.sealed && control.sealed === control.acked;
      if (reopenedNegationSettled) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(reopenedNegationSettled, true,
      "the W09-reopened N window with no W07 responses expires autonomously to play/null without a client nudge");
    const reopenedSubmissionsAfterExpiry = Number(query(`SELECT COUNT(*) FROM negation_window_submissions
      WHERE room_id=${quote(fixture.roomUuid)} AND window_id=${quote(reopenedWindowId)}`));
    assert.equal(reopenedSubmissionsAfterExpiry, 0, "no participant response is fabricated for the reopened N window");
    const reopenedRoomZonesAfterExpiry = query(`SELECT json_object('deck',deck_json,'discard',discard_json)
      FROM rooms WHERE id=${quote(fixture.roomUuid)}`);
    const reopenedPlayersAfterExpiry = query(`SELECT json_group_array(json_object('id',id,'hand',hand_json,
      'equipment',equipment_json,'judgement',judgement_json)) FROM (SELECT id,hand_json,equipment_json,judgement_json
        FROM players WHERE room_id=${quote(fixture.roomUuid)} ORDER BY seat,id)`);
    assert.equal(reopenedRoomZonesAfterExpiry === reopenedRoomZonesBeforeExpiry, true,
      "no-winner expiry adds no draw, payment, or discard movement after the W09 window reopen");
    assert.equal(reopenedPlayersAfterExpiry === reopenedPlayersBeforeExpiry, true,
      "no-winner expiry leaves every physical player zone unchanged after the W09 window reopen");
    const negationControlAfterEmptyExpiry = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(fixture.roomUuid)}`));
    assert.equal(negationControlAfterEmptyExpiry.reserved === negationControlAfterEmptyExpiry.sealed
      && negationControlAfterEmptyExpiry.sealed === negationControlAfterEmptyExpiry.acked, true,
    "the empty-window W08/W09 receipts are both sealed and ACKed");
    for (const field of ["s", "p", "reserved", "sealed", "acked"]) {
      assert.equal(negationControlAfterEmptyExpiry[field], negationControlAfterWake[field] + 2,
        `the no-winner W08/W09 continuation advances ${field} exactly twice`);
    }
    const reopenedNoWinnerLog = query(`SELECT json_extract(log_json,'$[#-1]') FROM rooms WHERE id=${quote(fixture.roomUuid)}`);
    const reopenedNoWinnerEvent = typeof reopenedNoWinnerLog === "string" && reopenedNoWinnerLog.startsWith("@event:")
      ? JSON.parse(reopenedNoWinnerLog.slice("@event:".length)) : null;
    assert.equal(reopenedNoWinnerEvent?.effect?.kind === "cancel_effect"
      && reopenedNoWinnerEvent.effect.label === negationPendingAfterWake.continuation.cardName, true,
    "the empty-window settlement records cancellation of the DrawTwo root");
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0,
      "the empty-window continuation leaves no canonical scratch");
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(fixture.roomUuid)}`)), 0,
      "the empty-window continuation reclaims its acknowledged permits");
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(fixture.roomUuid)}`)), 0,
      "the empty-window continuation creates no Bot Work");
    const reopenedPermitAfterExpiry = await localCanonicalPermitCall("init", fixture);
    assert.equal(reopenedPermitAfterExpiry.status, 200);
    assert.equal(reopenedPermitAfterExpiry.data.confirmedAckThrough, negationControlAfterEmptyExpiry.acked,
      "the same N DO owner confirms the empty-window W09 ACK without client-driven progression");
    assert.equal(reopenedPermitAfterExpiry.data.alarmAt, null,
      "the one-shot empty-window deadline is consumed without leaving another Alarm");

    let winningSettled = false;
    do {
      const pending = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(winningShared.roomUuid)}`));
      const acked = JSON.parse(query(`SELECT json_object('reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
        FROM canonical_room_control WHERE room_uuid=${quote(winningShared.roomUuid)}`));
      winningSettled = pending?.kind === "response" && pending.requirement?.kind === "dodge"
        && pending.actorId === winningPending.targetId && acked.reserved === acked.sealed && acked.sealed === acked.acked;
      if (winningSettled) break;
      if (Date.now() < winningPending.deadline + 1_500) await new Promise((resolve) => setTimeout(resolve, 20));
    } while (Date.now() < winningPending.deadline + 1_500);
    if (!winningSettled) {
      const observation = JSON.parse(query(`SELECT json_object('phase',r.phase,
        'pending',json_extract(r.pending_json,'$.kind'),'requirement',json_extract(r.pending_json,'$.requirement.kind'),
        'reserved',c.reserved_high,'sealed',c.sealed_through,'acked',c.acked_through)
        FROM rooms r JOIN canonical_room_control c ON c.room_uuid=r.id WHERE r.id=${quote(winningShared.roomUuid)}`));
      const label = (value, allowed) => value === null || allowed.includes(value) ? value : "other";
      console.error("[Jijiang observation]", JSON.stringify({
        phase: label(observation.phase, ["play", "response", "dying", "draw", "play-struck"]),
        pending: label(observation.pending, ["response", "shared_response_window", "negation_window"]),
        requirement: label(observation.requirement, ["dodge", "attack"]),
        reserved: observation.reserved, sealed: observation.sealed, acked: observation.acked,
      }));
    }
    assert.equal(winningSettled, true, "the winning Jijiang window autonomously reaches the human Dodge decision");
    const winningControlAfter = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(winningShared.roomUuid)}`));
    for (const field of ["s", "p", "reserved", "sealed", "acked"]) {
      assert.equal(winningControlAfter[field], winningControlBefore[field] + 3,
        `the winning H W07/W08/W09 advances ${field} exactly three times`);
    }
    const winningHandAfter = JSON.parse(query(`SELECT hand_json FROM players WHERE room_id=${quote(winningShared.roomUuid)}
      AND id=${quote(winningShared.first.actorId)}`));
    const winningDiscardAfter = JSON.parse(query(`SELECT discard_json FROM rooms WHERE id=${quote(winningShared.roomUuid)}`));
    assert.equal(JSON.stringify(winningHandAfter) === JSON.stringify(winningHandBefore.filter((card) => card.id !== winningCardId)),
      true, "W09 consumes the helper's exact Attack once");
    assert.equal(JSON.stringify(winningDiscardAfter) === JSON.stringify([...winningDiscardBefore, winningCard]),
      true, "the exact Attack moves to discard once");
    const dodgeView = await state(winningShared.code, winningShared.token, false, winningPending.targetId);
    assert.equal(dodgeView.status, 200);
    assert.equal(dodgeView.data.currentAction?.kind === "response"
      && dodgeView.data.currentAction.options?.some((option) => option.satisfies === "dodge"), true,
    "the target receives its real Dodge decision");
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(winningShared.roomUuid)}`)), 0,
      "the winning Human/Test continuation creates no Bot Work");
    const winningPermitAfter = await localCanonicalPermitCall("init", winningShared);
    assert.equal(winningPermitAfter.status, 200);
    assert.equal(winningPermitAfter.data.confirmedAckThrough, winningControlAfter.acked,
      "the winning H owner confirms the W09 ACK");

    const attackPending = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(winningShared.roomUuid)}`));
    const expectedResumePhase = attackPending?.continuation?.resumePhase;
    assert.equal(["play", "play-struck"].includes(expectedResumePhase), true, "the attack carries a lawful play resume phase");
    const targetId = winningPending.targetId;
    const targetHand = JSON.parse(query(`SELECT hand_json FROM players WHERE room_id=${quote(winningShared.roomUuid)}
      AND id=${quote(targetId)}`));
    const dodgeOption = dodgeView.data.currentAction?.options?.find(option => option.providerId === "card"
      && option.satisfies === "dodge" && option.selection?.eligibleCardIds?.some(id => targetHand.some(card => card.id === id && card.kind === "Dodge")));
    const dodge = targetHand.find(card => card.kind === "Dodge" && dodgeOption?.selection?.eligibleCardIds?.includes(card.id));
    assert.equal(Boolean(dodge), true, "the original target has a legal physical Dodge");
    const dodgeResult = await protectedRoomActAs("respond", winningShared, targetId, { providerId: dodgeOption.providerId, cardId: dodge.id });
    assert.equal(dodgeResult.status, 200, "the protected target pays its Dodge");
    const afterDodge = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'causal',causal_envelope_json,
      'discard',discard_json) FROM rooms WHERE id=${quote(winningShared.roomUuid)}`));
    const afterHand = JSON.parse(query(`SELECT hand_json FROM players WHERE room_id=${quote(winningShared.roomUuid)}
      AND id=${quote(targetId)}`));
    assert.equal(afterDodge.phase, expectedResumePhase, "the original turn resumes at its exact recorded play phase");
    assert.equal(afterDodge.pending === null && afterDodge.causal === null, true, "the direct response is retired");
    assert.equal(JSON.stringify(afterHand) === JSON.stringify(targetHand.filter(card => card.id !== dodge.id)), true,
      "the exact Dodge leaves the target hand once");
    assert.equal(JSON.stringify(JSON.parse(afterDodge.discard)) === JSON.stringify([...winningDiscardAfter, dodge]), true,
      "the paid Attack and Dodge remain in discard exactly once");
    const afterControl = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control
      WHERE room_uuid=${quote(winningShared.roomUuid)}`));
    for (const field of ["s", "p", "reserved", "sealed", "acked"]) {
      assert.equal(afterControl[field], winningControlAfter[field] + 1, `the Dodge advances ${field} once`);
    }
    const replay = await protectedRoomActAs("respond", winningShared, targetId, { providerId: dodgeOption.providerId, cardId: dodge.id });
    assert.equal(replay.status >= 400, true, "a second Dodge cannot pay again");
    assert.equal(JSON.stringify(JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(targetId)}`))) === JSON.stringify(afterHand), true,
      "replay leaves the target hand unchanged");
    const dodgePermit = await localCanonicalPermitCall("init", winningShared);
    assert.equal(dodgePermit.status, 200);
    assert.equal(dodgePermit.data.confirmedAckThrough, afterControl.acked, "the Dodge receipt is covered and acknowledged");

    const drawnFixture = await openProtectedCanonicalResponseWindow("negation");
    const drawPending = parsePrivateState(query(`SELECT pending_json FROM rooms WHERE id=${quote(drawnFixture.roomUuid)}`));
    const drawRoot = drawPending?.continuation;
    assert.equal(drawPending?.kind === "negation_window" && drawRoot?.effect?.kind === "draw_two"
      && !drawRoot.negated && Boolean(drawRoot.rootEventId && drawRoot.rootResolutionId && drawRoot.causal), true,
    "the real DrawTwo root has a server-owned causal identity");
    const drawDeckBefore = parsePrivateState(query(`SELECT deck_json FROM rooms WHERE id=${quote(drawnFixture.roomUuid)}`));
    const drawHandBefore = parsePrivateState(query(`SELECT hand_json FROM players WHERE id=${quote(drawRoot.sourceId)}`));
    assert.equal(Array.isArray(drawDeckBefore) && drawDeckBefore.length >= 2, true, "the legal fixture has two drawable cards");
    let drawSettled = false;
    while (Date.now() < drawPending.deadline + 1_500) {
      const state = query(`SELECT status='playing' AND phase='play' AND pending_json IS NULL FROM rooms
        WHERE id=${quote(drawnFixture.roomUuid)}`) === "1";
      const control = JSON.parse(query(`SELECT json_object('reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
        FROM canonical_room_control WHERE room_uuid=${quote(drawnFixture.roomUuid)}`));
      drawSettled = state && control.reserved === control.sealed && control.sealed === control.acked;
      if (drawSettled) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(drawSettled, true, "the unnegated DrawTwo resolves and is ACKed without a client nudge");
    const drawHandAfter = parsePrivateState(query(`SELECT hand_json FROM players WHERE id=${quote(drawRoot.sourceId)}`));
    assert.equal(JSON.stringify(drawHandAfter) === JSON.stringify([...drawHandBefore, ...drawDeckBefore.slice(0, 2)]), true,
      "the source receives exactly the two physical cards from the top of the deck");
    const observer = await state(drawnFixture.code, drawnFixture.token, false, drawnFixture.second.actorId);
    assert.equal(observer.status, 200, "the other Test seat can read the public result");
    const drawEvents = observer.data.timeline.filter((event) => event.publicFact?.rootEventId === drawRoot.rootEventId
      && event.publicFact?.committedOutcome?.changes
        ?.some((change) => change.kind === "CARD_DRAWN" && change.playerId === drawRoot.sourceId));
    assert.equal(drawEvents.length, 1, "the actual draw has one public committed outcome");
    const drawEvent = drawEvents[0];
    const drawFact = drawEvent.publicFact;
    assert.equal(drawFact.category === "EFFECT_APPLIED" && drawFact.rootEventId === drawRoot.rootEventId
      && drawFact.interactionId === drawRoot.causal.interactionId && drawFact.frameId === drawRoot.causal.frameId
      && drawEvent.resolutionId === drawRoot.rootResolutionId, true, "the draw is linked to the exact original root and causal frame");
    assert.equal(drawFact.committedOutcome.source.kind === "card" && drawFact.committedOutcome.source.label === drawRoot.cardName
      && JSON.stringify(drawFact.committedOutcome.changes) === JSON.stringify([
        { kind: "CARD_DRAWN", playerId: drawRoot.sourceId, amount: 2, fromZone: "DECK", toZone: "HAND" },
      ]), true, "the public outcome contains the actual count and zones without card identities");
    assertPublicOutcomeHasH4Owner(observer.data, drawEvent.id);
    assert.equal(drawDeckBefore.slice(0, 2).some((card) => JSON.stringify(drawFact).includes(card.id)), false,
      "the public draw fact never contains the drawn physical card identities");

  });
}

registerProtectedRuntimeTest("FND-PORT-03D3 protected delayed Judgement resumes after real responses and card destinations", {
  timeout: 120_000,
}, async () => {
  // RationsDepleted is a compatibility-only card and is absent from the Standard deck.
  // The protected lobby can issue only physical Standard cards.
  const equipment = [
    ["ZhugeCrossbow", "NioShield", "HexMark"],
    ["BlueSteelSword", "EightTrigrams", "RedHare"],
    ["YinYangSwords", "EightTrigrams", "PurpleBay"],
    ["FrostSword", "Shadowrunner", "FerganaSteed"],
  ];
  for (const kind of ["Overindulgence", "Lightning"]) {
    const created = await protectedRoomPost("create-protected-lobby", { hostName: "FND-PORT-03D3" }, { localCanonical: true });
    assert.equal(created.status, 201);
    const room = { code: created.data.room.code, token: created.data.token,
      roomUuid: query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`) };
    assert.equal((await protectedRoomPost("add_test_players", { code: room.code, token: room.token, count: 3, name: "FND-PORT-03D3" })).status, 200);
    assert.equal((await protectedRoomPost("enable_test_room", { code: room.code, token: room.token })).status, 200);
    const holderSeats = new Set(kind === "Lightning" ? [0, 2] : [0, 1, 2]);
    const handsBySeat = Object.fromEntries(equipment.map((cards, seat) => [seat, [...cards, holderSeats.has(seat) ? kind : "Peach"]]));
    assert.equal((await protectedRoomPost("configure_test_hands", { code: room.code, token: room.token,
      presetId: "custom", handsBySeat, expectedRevision: 0 })).status, 200);
    assert.equal((await protectedRoomPost("start", { code: room.code, token: room.token })).status, 200);
    const roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role))
      FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 ORDER BY seat)`));
    const lord = roster.find(player => player.role === "Lord");
    assert.ok(lord);
    const order = [...roster.filter(player => player.seat >= lord.seat), ...roster.filter(player => player.seat < lord.seat)];
    const source = order.find(player => holderSeats.has(player.seat));
    assert.ok(source);
    const sourceIndex = order.indexOf(source);
    const guo = kind === "Lightning" ? source : order[(sourceIndex + 1) % order.length];
    const sima = kind === "Lightning"
      ? [...order].reverse().find(player => !holderSeats.has(player.seat) && player.role !== "Lord" && player.id !== guo.id)
      : [...order].reverse().find(player => player.id !== source.id && player.id !== guo.id && !holderSeats.has(player.seat))
        ?? [...order].reverse().find(player => player.id !== source.id && player.id !== guo.id);
    assert.ok(sima);
    const heroes = new Map([[guo.id, "guo-jia"], [sima.id, "simayi"]]);
    const otherHeroes = ["cao-cao", "zhao-yun"];
    for (const player of roster) if (!heroes.has(player.id)) heroes.set(player.id, otherHeroes.shift());
    while (query(`SELECT status FROM rooms WHERE id=${quote(room.roomUuid)}`) === "heroes") {
      const selector = JSON.parse(query(`SELECT json_object('id',id) FROM players WHERE room_id=${quote(room.roomUuid)}
        AND seat >= 0 AND hero IS NULL ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat LIMIT 1`));
      assert.equal((await protectedRoomActAs("choose_hero", room, selector.id, { heroId: heroes.get(selector.id) })).status, 200);
    }
    const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,'pending',pending_json)
      FROM rooms WHERE id=${quote(room.roomUuid)}`));
    const readHand = id => JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(id)}`));
    const control = () => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
      FROM canonical_room_control WHERE room_uuid=${quote(room.roomUuid)}`));
    const passWindow = async () => {
      const pending = JSON.parse(readRoom().pending ?? "null");
      if (pending?.kind !== "negation_window") return;
      for (const id of pending.seatOrderPlayerIds) {
        assert.equal((await protectedRoomActAs("decline_response", room, id)).status, 200);
      }
      for (let i = 0; i < 400 && JSON.parse(readRoom().pending ?? "null")?.windowId === pending.windowId; i++) {
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.notEqual(JSON.parse(readRoom().pending ?? "null")?.windowId, pending.windowId);
    };
    const waitView = async (id, predicate) => {
      for (let i = 0; i < 400; i++) {
        const view = await state(room.code, room.token, false, id);
        if (view.status === 200 && predicate(view.data)) return view.data;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.fail("The protected judgement did not reach the expected action.");
    };
    const before = control();
    const equippedActors = new Set();
    let placedId;
    // Advance through actual turns. Equipment is played through the same protected
    // route so no turn in this bounded example requires a discard.
    for (let turn = 0; turn <= 5; turn++) {
      const current = readRoom();
      const actor = roster.find(player => player.seat === current.seat);
      assert.ok(actor);
      if (actor.id === guo.id && placedId) {
        assert.equal((await protectedRoomActAs("draw", room, actor.id)).status, 200);
        await passWindow();
        const replaceView = await state(room.code, room.token, false, sima.id);
        assert.ok(replaceView.data.currentAction?.triggerOptions?.some(option => option.effectId === "sima_yi_guicai"));
        const replacement = readHand(sima.id).find(card => kind !== "Lightning"
          || !(card.suit === "♠" && Number.parseInt(card.rank, 10) >= 2 && Number.parseInt(card.rank, 10) <= 9));
        assert.ok(replacement);
        assert.equal((await protectedRoomActAs("trigger", room, sima.id, { providerId: "sima_yi_guicai", cardId: replacement.id })).status, 200);
        const choice = await waitView(guo.id, view => view.currentAction?.triggerEvent === "judgement_effective");
        assert.ok(choice);
        const judgementResult = JSON.parse(readRoom().pending ?? "null")?.continuation?.result;
        assert.ok(judgementResult === "satisfied" || judgementResult === "unsatisfied");
        const handBeforeChoice = readHand(guo.id).length;
        assert.equal((await protectedRoomActAs(kind === "Lightning" ? "decline_trigger" : "trigger", room, guo.id,
          kind === "Lightning" ? {} : { providerId: "guo_jia_jealousy_of_god" })).status, 200);
        const readyForTurn = view => !view.pending && (view.phase === "play" || view.phase === "play-struck" || view.phase === "discard");
        let resumed = await waitView(guo.id, view => readyForTurn(view) || view.currentAction?.triggerEvent === "draw_phase");
        if (resumed.currentAction?.triggerEvent === "draw_phase") {
          assert.ok(resumed.currentAction.legalActions?.includes("decline_trigger"));
          assert.equal((await protectedRoomActAs("decline_trigger", room, guo.id)).status, 200);
          resumed = await waitView(guo.id, readyForTurn);
        }
        assert.ok(resumed);
        assert.equal(readRoom().phase, kind === "Overindulgence" && judgementResult === "unsatisfied" ? "discard" : "play");
        assert.equal(readHand(guo.id).length, handBeforeChoice + 2 + (kind === "Lightning" ? 0 : 1));
        assert.equal(roomCardCount(room.code, replacement.id), 1);
        const destinations = Number(query(`SELECT COUNT(*) FROM players,json_each(players.judgement_json)
          WHERE players.room_id=${quote(room.roomUuid)} AND json_extract(json_each.value,'$.id')=${quote(placedId)}`));
        assert.equal(roomCardCount(room.code, placedId) + destinations, 1);
        const after = control();
        assert.ok(after.s > before.s && after.p > before.p && after.acked === after.reserved && after.sealed === after.reserved);
        assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomUuid)}`)), 0);
        assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(room.roomUuid)}`)), 0);
        break;
      }
      if (current.phase === "draw") assert.equal((await protectedRoomActAs("draw", room, actor.id)).status, 200);
      assert.equal(readRoom().phase, "play");
      if (!equippedActors.has(actor.id)) {
        for (const gear of equipment[actor.seat]) {
          const card = readHand(actor.id).find(item => item.kind === gear);
          assert.ok(card);
          assert.equal((await protectedRoomActAs("play_card", room, actor.id, { cardId: card.id })).status, 200);
        }
        equippedActors.add(actor.id);
      }
      if (actor.id === source.id && !placedId) {
        const card = readHand(actor.id).find(item => item.kind === kind);
        assert.ok(card);
        placedId = card.id;
        assert.equal((await protectedRoomActAs("play_card", room, actor.id, { cardId: card.id, targetId: guo.id })).status, 200);
        await passWindow();
      }
      const turnEvidence = () => {
        const row = JSON.parse(query(`SELECT json_object('phase',r.phase,'seat',r.turn_seat,
          'pendingKind',CASE WHEN json_valid(r.pending_json) THEN json_extract(r.pending_json,'$.kind') END,
          'handCount',CASE WHEN json_valid(p.hand_json) THEN json_array_length(p.hand_json) END,'hp',p.hp)
          FROM rooms r JOIN players p ON p.room_id=r.id WHERE r.id=${quote(room.roomUuid)} AND p.id=${quote(actor.id)}`));
        const phases = new Set(["draw", "draw-skip-play", "draw-skip-draw", "draw-skip-play-skip-draw",
          "play", "play-struck", "discard", "response", "resolving", "dying", "finished"]);
        const pendingKinds = new Set(["turn_end_checkpoint", "negation_window", "trigger", "judgement_effective_checkpoint",
          "discard_turn_handoff", "response", "shared_response_window"]);
        const number = value => Number.isSafeInteger(value) ? value : null;
        return { state: { phase: row.phase === null ? null : phases.has(row.phase) ? row.phase : "other",
          seat: number(row.seat), pendingKind: row.pendingKind === null ? null : pendingKinds.has(row.pendingKind) ? row.pendingKind : "other",
          handCount: number(row.handCount), hp: number(row.hp) }, counters: control() };
      };
      const beforeTurn = turnEvidence();
      const ended = await protectedRoomActAs("end_turn", room, actor.id);
      const allowedErrors = new Set(["That action is stale. The table has advanced to the next actor.",
        "That response action is stale.", "Wait for your turn.", "This protected turn ending is not supported.",
        "The turn could not be safely ended.", "The match is not currently playing.", "Your player session is no longer valid."]);
      let diagnostic;
      if (ended.status !== 200) {
        const afterTurn = turnEvidence();
        const delta = Object.fromEntries(["s", "p", "reserved", "sealed", "acked"].map(key => [key,
          Number.isSafeInteger(beforeTurn.counters[key]) && Number.isSafeInteger(afterTurn.counters[key])
            ? afterTurn.counters[key] - beforeTurn.counters[key] : null]));
        diagnostic = JSON.stringify({ kind: "end_turn", turn, status: ended.status,
          error: allowedErrors.has(ended.data?.error) ? ended.data.error : ended.data?.error ? "other" : null,
          stale: typeof ended.data?.stale === "boolean" ? ended.data.stale : null,
          before: beforeTurn.state, after: afterTurn.state, delta });
      }
      assert.equal(ended.status, 200, diagnostic);
      if (turn === 5) assert.fail("The protected turn did not return to the judgement player.");
    }
  }
});

registerProtectedRuntimeTest("FND-PORT-03D4B protected Stauchness settles real Judgement and source choices", {
  timeout: 120_000,
}, async () => {
  for (const outcome of ["heart", "discard", "damage"]) {
    const created = await protectedRoomPost("create-protected-lobby", { hostName: "FND-PORT-03D4B" }, { localCanonical: true });
    assert.equal(created.status, 201);
    const room = { code: created.data.room.code, token: created.data.token,
      roomUuid: query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`) };
    assert.equal((await protectedRoomPost("add_test_players", { code: room.code, token: room.token, count: 3, name: "Stauchness" })).status, 200);
    assert.equal((await protectedRoomPost("enable_test_room", { code: room.code, token: room.token })).status, 200);
    const handsBySeat = Object.fromEntries([0, 1, 2, 3].map(seat => [seat, ["Attack", "DrawTwo", "Steal", "Dodge"]]));
    assert.equal((await protectedRoomPost("configure_test_hands", { code: room.code, token: room.token,
      presetId: "custom", handsBySeat, expectedRevision: 0 })).status, 200);
    assert.equal((await protectedRoomPost("start", { code: room.code, token: room.token })).status, 200);
    const roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role))
      FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 ORDER BY seat)`));
    const source = roster.find(p => p.role === "Lord");
    const target = roster.find(p => p.seat === (source.seat + 1) % 4);
    const sima = roster.find(p => p.id !== source.id && p.id !== target.id);
    const other = roster.find(p => ![source.id, target.id, sima.id].includes(p.id));
    const heroes = new Map([[source.id, "zhao-yun"], [target.id, "xiahou-dun"], [sima.id, "simayi"], [other.id, "cao-cao"]]);
    while (query(`SELECT status FROM rooms WHERE id=${quote(room.roomUuid)}`) === "heroes") {
      const next = JSON.parse(query(`SELECT json_object('id',id) FROM players WHERE room_id=${quote(room.roomUuid)}
        AND seat >= 0 AND hero IS NULL ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat LIMIT 1`));
      assert.equal((await protectedRoomActAs("choose_hero", room, next.id, { heroId: heroes.get(next.id) })).status, 200);
    }
    const roomState = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'pending',pending_json)
      FROM rooms WHERE id=${quote(room.roomUuid)}`));
    const player = id => JSON.parse(query(`SELECT json_object('hp',hp,'hand',json(hand_json)) FROM players WHERE id=${quote(id)}`));
    const control = () => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
      FROM canonical_room_control WHERE room_uuid=${quote(room.roomUuid)}`));
    const waitFor = async (id, predicate) => {
      for (let n = 0; n < 400; n++) {
        const view = await state(room.code, room.token, false, id);
        if (view.status === 200 && predicate(view.data)) return view.data;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      const actual = roomState(), counts = control();
      assert.fail(`Stauchness did not reach its expected boundary: ${actual.phase}/${JSON.parse(actual.pending ?? "null")?.kind ?? "none"}; ${JSON.stringify(counts)}`);
    };
    assert.equal(roomState().seat, source.seat);
    assert.equal((await protectedRoomActAs("draw", room, source.id)).status, 200);
    const attack = player(source.id).hand.find(c => c.kind === "Attack");
    const replacement = player(sima.id).hand.find(c => outcome === "heart" ? c.suit === "♥" : c.suit !== "♥");
    assert.ok(attack && replacement);
    const sourceHpBefore = player(source.id).hp;
    assert.equal((await protectedRoomActAs("play_card", room, source.id, { cardId: attack.id, targetId: target.id })).status, 200);
    assert.equal((await protectedRoomActAs("decline_response", room, target.id)).status, 200);
    await waitFor(target.id, view => view.currentAction?.triggerOptions?.some(o => o.effectId === "xiahou_dun_ganglie"));
    assert.equal(player(target.id).hp, 3);
    const before = control();
    assert.equal((await protectedRoomActAs("trigger", room, target.id, { providerId: "xiahou_dun_ganglie" })).status, 200);
    await waitFor(sima.id, view => view.currentAction?.triggerOptions?.some(o => o.effectId === "sima_yi_guicai"));
    assert.equal((await protectedRoomActAs("trigger", room, sima.id, { providerId: "sima_yi_guicai", cardId: replacement.id })).status, 200);
    if (outcome === "heart") {
      await waitFor(source.id, view => view.phase === "play-struck" && !view.pending);
      assert.equal(player(source.id).hp, sourceHpBefore);
    } else {
      const sourceView = await waitFor(source.id, view => view.currentAction?.triggerOptions?.some(o => o.effectId === "xiahou_dun_ganglie"));
      const option = sourceView.currentAction.triggerOptions.find(o => o.effectId === "xiahou_dun_ganglie");
      assert.deepEqual(option.selection.choices.map(c => c.id), ["discard_two", "take_damage"]);
      const observer = await state(room.code, room.token, false, target.id);
      assert.equal(observer.data.currentAction?.triggerOptions?.length ?? 0, 0);
      const oldHand = player(source.id).hand;
      const selection = outcome === "discard" ? { choice: "discard_two", cardKeys: ["hand:0", "hand:1"] } : { choice: "take_damage" };
      const beforeChoice = control();
      const result = await protectedRoomActAs("trigger", room, source.id, { providerId: "xiahou_dun_ganglie", ...selection });
      let diagnostic;
      if (result.status !== 200) {
        const errors = new Map([
          ["That action is stale. The table has advanced to the next actor.", "context"],
          ["That trigger provider is no longer available.", "provider"],
          ["That trigger option is no longer available.", "option"],
          ["That Stauchness consequence is no longer available.", "consequence"],
          ["That protected Stauchness consequence is unavailable.", "protected_unavailable"],
          ["That protected Stauchness consequence could not be committed.", "damage_commit"],
          ["That protected choice is no longer available.", "choice_unavailable"],
          ["That protected choice could not be committed.", "choice_commit"],
        ]);
        const last = JSON.parse(query(`SELECT json_object('kind',operation_kind,'state',state)
          FROM canonical_write_permit WHERE room_uuid=${quote(room.roomUuid)} ORDER BY sequence DESC LIMIT 1`) || "null");
        const permit = last ? {
          kind: ["f1.w09.private_choice", "f1.w11.ordinary_damage", "f1.w10.judgement_step",
            "f1.w10.judgement_resume", "f1.w10.judgement_record"].includes(last.kind) ? last.kind : "other",
          state: ["registered", "committed", "no_effect", "sealed_uncommitted"].includes(last.state) ? last.state : "other",
        } : null;
        diagnostic = JSON.stringify({ outcome, status: result.status, error: errors.get(result.data?.error) ?? "other",
          stale: typeof result.data?.stale === "boolean" ? result.data.stale : null, before: beforeChoice, after: control(), permit });
      }
      assert.equal(result.status, 200, diagnostic);
      await waitFor(source.id, view => view.phase === "play-struck" && !view.pending);
      assert.equal(player(source.id).hp, sourceHpBefore - (outcome === "damage" ? 1 : 0));
      assert.deepEqual(player(source.id).hand.map(c => c.id), oldHand.slice(outcome === "discard" ? 2 : 0).map(c => c.id));
      assert.equal((await protectedRoomActAs("trigger", room, source.id, { providerId: "xiahou_dun_ganglie", ...selection })).status, 409);
    }
    assert.equal(player(target.id).hp, 3);
    for (const c of [attack, replacement]) assert.equal(roomCardCount(room.code, c.id), 1);
    const after = control();
    assert.ok(after.s > before.s && after.p > before.p);
    assert.equal(after.reserved, after.sealed);
    assert.equal(after.sealed, after.acked);
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(room.roomUuid)}`)), 0);
  }
});

registerProtectedRuntimeTest("FND-PORT-03D4B protected lethal Stauchness rescues or defeats the actual Attack source", {
  timeout: 120_000,
}, async () => {
  for (const choice of ["rescue", "defeat"]) {
    let room, roster;
    // Roles are dealt only at start. Select a real deal in which the Lord is
    // seat zero, so the next seat owns the physical Attack and Crossbow.
    for (let attempt = 0; attempt < 48; attempt++) {
      const created = await protectedRoomPost("create-protected-lobby", { hostName: "Protected Stauchness" }, { localCanonical: true });
      assert.equal(created.status, 201);
      room = { code: created.data.room.code, token: created.data.token,
        roomUuid: query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`) };
      assert.equal((await protectedRoomPost("add_test_players", { code: room.code, token: room.token, count: 3, name: "Stauchness" })).status, 200);
      assert.equal((await protectedRoomPost("enable_test_room", { code: room.code, token: room.token })).status, 200);
      const handsBySeat = { 0: ["ZhugeCrossbow"], 1: ["ZhugeCrossbow", "Attack", "Attack", "Attack"],
        2: ["Steal", "Steal", "Steal", "Steal"], 3: ["Peach", "Peach", "Peach", "Peach"] };
      assert.equal((await protectedRoomPost("configure_test_hands", { code: room.code, token: room.token,
        presetId: "custom", handsBySeat, expectedRevision: 0 })).status, 200);
      assert.equal((await protectedRoomPost("start", { code: room.code, token: room.token })).status, 200);
      roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role))
        FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 ORDER BY seat)`));
      if (roster[0].role === "Lord") break;
    }
    assert.equal(roster[0].role, "Lord", "the physical opening hands match the dealt seats");
    const target = roster.find(p => p.role === "Lord");
    const source = roster.find(p => p.seat === (target.seat + 1) % 4);
    const sima = roster.find(p => p.seat === (source.seat + 1) % 4);
    const helper = roster.find(p => ![target.id, source.id, sima.id].includes(p.id));
    const heroes = new Map([[target.id, "xiahou-dun"], [source.id, "sun-shangxiang"], [sima.id, "simayi"], [helper.id, "zhao-yun"]]);
    while (query(`SELECT status FROM rooms WHERE id=${quote(room.roomUuid)}`) === "heroes") {
      const next = JSON.parse(query(`SELECT json_object('id',id,'options',hero_options_json) FROM players
        WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 AND hero IS NULL
        ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat LIMIT 1`));
      assert.ok(JSON.parse(next.options).some(hero => hero.id === heroes.get(next.id)), "the selected hero is offered");
      assert.equal((await protectedRoomActAs("choose_hero", room, next.id, { heroId: heroes.get(next.id) })).status, 200);
    }
    const roomState = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,'pending',pending_json,'status',status)
      FROM rooms WHERE id=${quote(room.roomUuid)}`));
    const player = id => JSON.parse(query(`SELECT json_object('hp',hp,'alive',alive,'hand',json(hand_json))
      FROM players WHERE id=${quote(id)}`));
    const control = () => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
      FROM canonical_room_control WHERE room_uuid=${quote(room.roomUuid)}`));
    const physical = () => {
      const row = roomState();
      assert.equal(row.phase !== "judgement", true);
      const piles = JSON.parse(query(`SELECT json_object('deck',json(deck_json),'discard',json(discard_json))
        FROM rooms WHERE id=${quote(room.roomUuid)}`));
      const zones = JSON.parse(query(`SELECT json_group_array(json_object('hand',json(hand_json),
        'judgement',json(judgement_json),'equipment',json(equipment_json))) FROM players WHERE room_id=${quote(room.roomUuid)}`));
      const cards = [...piles.deck, ...piles.discard, ...zones.flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])];
      const ids = cards.map(card => card.id).sort();
      assert.equal(new Set(ids).size, ids.length, "each physical card occupies exactly one zone");
      return ids;
    };
    const waitFor = async (id, predicate) => {
      for (let n = 0; n < 400; n++) {
        const view = await state(room.code, room.token, false, id);
        if (view.status === 200 && predicate(view.data)) return view.data;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      const r = roomState();
      assert.fail(`Stauchness continuation timed out: ${r.phase}/${JSON.parse(r.pending ?? "null")?.kind ?? "none"}; ${JSON.stringify(control())}`);
    };
    const act = async (action, id, values = {}) => {
      const result = await protectedRoomActAs(action, room, id, values);
      assert.equal(result.status, 200, `protected ${action} succeeds`);
    };
    assert.equal(roomState().seat, target.seat);
    await act("draw", target.id);
    const firstBow = player(target.id).hand.find(c => c.kind === "ZhugeCrossbow");
    assert.ok(firstBow);
    await act("play_card", target.id, { cardId: firstBow.id });
    await act("end_turn", target.id);
    await waitFor(source.id, view => view.phase === "draw" && view.actionPlayerId === source.id);
    await act("draw", source.id);
    const bow = player(source.id).hand.find(c => c.kind === "ZhugeCrossbow");
    const attacks = player(source.id).hand.filter(c => c.kind === "Attack").slice(0, 3);
    assert.ok(bow && attacks.length === 3);
    assert.equal(player(source.id).hp, 3);
    await act("play_card", source.id, { cardId: bow.id });
    for (const [index, attack] of attacks.entries()) {
      await act("play_card", source.id, { cardId: attack.id, targetId: target.id });
      const identities = index === 2 ? physical() : null;
      await act("decline_response", target.id);
      await waitFor(target.id, view => view.currentAction?.triggerOptions?.some(o => o.effectId === "xiahou_dun_ganglie"));
      await act("trigger", target.id, { providerId: "xiahou_dun_ganglie" });
      await waitFor(sima.id, view => view.currentAction?.triggerOptions?.some(o => o.effectId === "sima_yi_guicai"));
      const replacement = player(sima.id).hand.find(c => c.kind === "Steal");
      assert.ok(replacement && replacement.suit !== "♥");
      await act("trigger", sima.id, { providerId: "sima_yi_guicai", cardId: replacement.id });
      await waitFor(source.id, view => view.currentAction?.triggerOptions?.some(o => o.effectId === "xiahou_dun_ganglie"));
      const before = control();
      await act("trigger", source.id, { providerId: "xiahou_dun_ganglie", choice: "take_damage" });
      if (index < 2) {
        await waitFor(source.id, view => view.phase === "play" && !view.pending);
        assert.equal(player(source.id).hp, 2 - index);
        continue;
      }
      await waitFor(source.id, view => view.pending?.kind === "dying");
      assert.equal(player(source.id).hp, 0);
      const pending = JSON.parse(roomState().pending);
      assert.equal(pending.continuation?.mode, "DYING_PEACH");
      for (const p of roster) {
        if (choice === "rescue" && p.id === helper.id) {
          const peach = player(helper.id).hand.find(c => c.kind === "Peach");
          assert.ok(peach);
          await act("respond", helper.id, { providerId: "card", cardId: peach.id });
        } else await act("skip_rescue", p.id);
      }
      await waitFor(source.id, view => ["play", "draw", "finished"].includes(view.phase) && !view.pending);
      const end = roomState(), result = player(source.id), after = control();
      assert.equal(result.hp, choice === "rescue" ? 1 : 0);
      assert.equal(result.alive, choice === "rescue" ? 1 : 0);
      if (choice === "rescue") assert.equal(end.seat, source.seat);
      else assert.equal(end.seat === sima.seat || end.status === "finished", true, "the next living seat owns the turn");
      assert.equal(after.s - before.s, 8 + (choice === "rescue" ? 1 : 0));
      assert.equal(after.p - before.p, after.s - before.s);
      assert.equal(after.reserved === after.sealed && after.sealed === after.acked, true);
      assert.equal(physical().join("|") === identities.join("|"), true, "the lethal continuation conserves every card");
      assert.equal((await protectedRoomActAs("trigger", room, source.id, { providerId: "xiahou_dun_ganglie", choice: "take_damage" })).status, 409);
    }
  }
});

registerProtectedRuntimeTest("FND-PORT-03D4B protected Lightning hit damages and resumes the turn", {
  timeout: 120_000,
}, async () => {
  const gear = [["ZhugeCrossbow", "NioShield", "HexMark"], ["YinYangSwords", "EightTrigrams", "RedHare"],
    ["KirinBow", "EightTrigrams", "PurpleBay"], ["FrostSword", "Shadowrunner", "FerganaSteed"]];
  const spare = { 1: "BlueSteelSword", 3: "GreenDragonBlade" };
  const created = await protectedRoomPost("create-protected-lobby", { hostName: "FND-PORT-03D4B" }, { localCanonical: true });
  assert.equal(created.status, 201);
  const room = { code: created.data.room.code, token: created.data.token,
    roomUuid: query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`) };
  assert.equal((await protectedRoomPost("add_test_players", { code: room.code, token: room.token, count: 3, name: "FND-PORT-03D4B" })).status, 200);
  assert.equal((await protectedRoomPost("enable_test_room", { code: room.code, token: room.token })).status, 200);
  const handsBySeat = Object.fromEntries(gear.map((cards, seat) => [seat, [...cards, spare[seat] ?? "Lightning"]]));
  assert.equal((await protectedRoomPost("configure_test_hands", { code: room.code, token: room.token,
    presetId: "custom", handsBySeat, expectedRevision: 0 })).status, 200);
  assert.equal((await protectedRoomPost("start", { code: room.code, token: room.token })).status, 200);
  const roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 ORDER BY seat)`));
  const lord = roster.find(player => player.role === "Lord");
  assert.ok(lord);
  const order = [...roster.filter(player => player.seat >= lord.seat), ...roster.filter(player => player.seat < lord.seat)];
  const source = order.find(player => player.seat === 0 || player.seat === 2);
  const sima = [...order].reverse().find(player => spare[player.seat] && player.role !== "Lord");
  assert.ok(source && sima);
  const heroes = new Map([[source.id, "zhao-yun"], [sima.id, "simayi"]]);
  const others = ["cao-cao", "guan-yu"];
  for (const player of roster) if (!heroes.has(player.id)) heroes.set(player.id, others.shift());
  while (query(`SELECT status FROM rooms WHERE id=${quote(room.roomUuid)}`) === "heroes") {
    const next = JSON.parse(query(`SELECT json_object('id',id) FROM players WHERE room_id=${quote(room.roomUuid)}
      AND seat >= 0 AND hero IS NULL ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat LIMIT 1`));
    assert.equal((await protectedRoomActAs("choose_hero", room, next.id, { heroId: heroes.get(next.id) })).status, 200);
  }
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'pending',pending_json)
    FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const playerState = id => JSON.parse(query(`SELECT json_object('hp',hp,'hand',json(hand_json)) FROM players WHERE id=${quote(id)}`));
  const control = () => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
    'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control WHERE room_uuid=${quote(room.roomUuid)}`));
  const passWindow = async () => {
    const pending = JSON.parse(readRoom().pending ?? "null");
    if (pending?.kind !== "negation_window") return;
    for (const id of pending.seatOrderPlayerIds) assert.equal((await protectedRoomActAs("decline_response", room, id)).status, 200);
    for (let i = 0; i < 400 && JSON.parse(readRoom().pending ?? "null")?.windowId === pending.windowId; i++) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.notEqual(JSON.parse(readRoom().pending ?? "null")?.windowId, pending.windowId);
  };
  const waitView = async (id, predicate) => {
    for (let i = 0; i < 400; i++) {
      const view = await state(room.code, room.token, false, id);
      if (view.status === 200 && predicate(view.data)) return view.data;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.fail("The protected Lightning did not reach the expected action.");
  };
  const before = control();
  const equipped = new Set();
  let lightningId;
  for (let turn = 0; turn <= 5; turn++) {
    const current = readRoom();
    const actor = roster.find(player => player.seat === current.seat);
    assert.ok(actor);
    if (actor.id === source.id && lightningId) {
      const beforeHit = playerState(source.id);
      const replacement = playerState(sima.id).hand.find(card => card.kind === spare[sima.seat]);
      assert.ok(replacement && replacement.suit === "♠" && Number(replacement.rank) >= 2 && Number(replacement.rank) <= 9);
      assert.ok(beforeHit.hp > 3);
      assert.equal((await protectedRoomActAs("draw", room, source.id)).status, 200);
      await passWindow();
      const choice = await waitView(sima.id, view => view.currentAction?.triggerOptions?.some(option => option.effectId === "sima_yi_guicai"));
      assert.ok(choice);
      assert.equal((await protectedRoomActAs("trigger", room, sima.id, { providerId: "sima_yi_guicai", cardId: replacement.id })).status, 200);
      await waitView(source.id, view => !view.pending && view.phase?.startsWith("draw"));
      assert.equal(playerState(source.id).hp, beforeHit.hp - 3);
      assert.equal((await protectedRoomActAs("draw", room, source.id)).status, 200);
      assert.equal(readRoom().phase, "play");
      assert.equal(playerState(source.id).hand.length, beforeHit.hand.length + 2);
      assert.equal(roomCardCount(room.code, lightningId), 1);
      assert.equal(roomCardCount(room.code, replacement.id), 1);
      const after = control();
      assert.ok(after.s > before.s && after.p > before.p && after.acked === after.reserved && after.sealed === after.reserved);
      assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomUuid)}`)), 0);
      assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(room.roomUuid)}`)), 0);
      return;
    }
    if (current.phase === "draw") assert.equal((await protectedRoomActAs("draw", room, actor.id)).status, 200);
    assert.equal(readRoom().phase, "play");
    if (!equipped.has(actor.id)) {
      for (const kind of gear[actor.seat]) {
        const card = playerState(actor.id).hand.find(candidate => candidate.kind === kind);
        assert.ok(card);
        assert.equal((await protectedRoomActAs("play_card", room, actor.id, { cardId: card.id })).status, 200);
      }
      equipped.add(actor.id);
    }
    if (actor.id === source.id && !lightningId) {
      const lightning = playerState(source.id).hand.find(card => card.kind === "Lightning");
      assert.ok(lightning);
      lightningId = lightning.id;
      assert.equal((await protectedRoomActAs("play_card", room, source.id, { cardId: lightningId, targetId: source.id })).status, 200);
      await passWindow();
    }
    assert.equal((await protectedRoomActAs("end_turn", room, actor.id)).status, 200);
  }
  assert.fail("The protected turn did not return to the Lightning player.");
});

registerProtectedRuntimeTest("FND-PORT-03D4B protected Eight Trigrams resolves red and black Dodge", {
  timeout: 180_000,
}, async () => {
  assert.equal(process.env.GAME_TEST_BOT_DECK_SEED, "aip-d76-c07-v1", "the protected fixture uses the existing seeded deck");
  const seen = new Set();
  for (const expectedColor of ["red", "black"]) {
    const created = await protectedRoomPost("create-protected-lobby", { hostName: "FND-PORT-03D4B-armor" }, { localCanonical: true });
    assert.equal(created.status, 201);
    const room = { code: created.data.room.code, token: created.data.token,
      roomUuid: query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`) };
    assert.equal((await protectedRoomPost("add_test_players", { code: room.code, token: room.token, count: 3, name: "Armor" })).status, 200);
    assert.equal((await protectedRoomPost("enable_test_room", { code: room.code, token: room.token })).status, 200);
    // Both legal setups retain the equipment, a physical Dodge per target,
    // and an Attack per source. The remaining cards select the seeded top suit
    // for either possible starting Lord seat.
    const handsBySeat = {
      0: ["EightTrigrams", "YinYangSwords", "Attack", "Dodge"],
      1: ["ZhugeCrossbow", "Shadowrunner", expectedColor === "black" ? "Steal" : "Attack", "Attack"],
      2: ["EightTrigrams", "FrostSword", expectedColor === "red" ? "Attack" : "Dodge", "Dodge"],
      3: ["ZhugeCrossbow", "HexMark", "Attack", "Attack"],
    };
    assert.equal((await protectedRoomPost("configure_test_hands", { code: room.code, token: room.token,
      presetId: "custom", handsBySeat, expectedRevision: 0 })).status, 200);
    assert.equal((await protectedRoomPost("start", { code: room.code, token: room.token })).status, 200);
    const roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role))
      FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 ORDER BY seat)`));
    const lord = roster.find(player => player.role === "Lord");
    assert.ok(lord);
    const order = [...roster.filter(player => player.seat >= lord.seat), ...roster.filter(player => player.seat < lord.seat)];
    const target = order.find(player => player.seat === 0 || player.seat === 2);
    const source = roster.find(player => player.seat === (target.seat + 1) % 4);
    assert.ok(source);
    const heroes = ["guan-yu", "liu-bei", "zhao-yun", "cao-cao"];
    heroes[target.seat] = "zhao-yun";
    heroes[source.seat] = "cao-cao";
    const remainingHeroes = ["guan-yu", "liu-bei"];
    for (const player of roster) if (player.id !== target.id && player.id !== source.id) heroes[player.seat] = remainingHeroes.shift();
    while (query(`SELECT status FROM rooms WHERE id=${quote(room.roomUuid)}`) === "heroes") {
      const next = JSON.parse(query(`SELECT json_object('id',id,'seat',seat) FROM players
        WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 AND hero IS NULL
        ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat LIMIT 1`));
      assert.equal((await protectedRoomActAs("choose_hero", room, next.id, { heroId: heroes[next.seat] })).status, 200);
    }
    const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,
      'pending',pending_json,'deck',json(deck_json)) FROM rooms WHERE id=${quote(room.roomUuid)}`));
    const playerState = id => JSON.parse(query(`SELECT json_object('hp',hp,'hand',json(hand_json))
      FROM players WHERE id=${quote(id)}`));
    const control = () => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
      'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
      FROM canonical_room_control WHERE room_uuid=${quote(room.roomUuid)}`));
    for (let turn = 0; turn < 4; turn++) {
      const current = readRoom();
      const actor = roster.find(player => player.seat === current.seat);
      assert.ok(actor);
      if (current.phase === "draw") assert.equal((await protectedRoomActAs("draw", room, actor.id)).status, 200);
      assert.ok(readRoom().phase.startsWith("play"));
      for (const kind of handsBySeat[actor.seat].slice(0, 2)) {
        const card = playerState(actor.id).hand.find(candidate => candidate.kind === kind);
        assert.ok(card);
        assert.equal((await protectedRoomActAs("play_card", room, actor.id, { cardId: card.id })).status, 200);
      }
      if (actor.id === source.id) {
        const nextCard = readRoom().deck[0];
        assert.ok(nextCard);
        const color = nextCard.suit === "♥" || nextCard.suit === "♦" ? "red" : "black";
        assert.equal(color, expectedColor, "the actual seeded top card has the requested Judgement color");
        const attack = playerState(source.id).hand.find(card => card.kind === "Attack");
        assert.ok(attack);
        const before = control();
        const hp = playerState(target.id).hp;
        const dodgeCount = playerState(target.id).hand.filter(card => card.kind === "Dodge").length;
        assert.equal((await protectedRoomActAs("play_card", room, source.id, { cardId: attack.id, targetId: target.id })).status, 200);
        const view = await state(room.code, room.token, false, target.id);
        assert.ok(view.data.currentAction?.options?.some(option => option.providerId === "eight_trigrams_dodge"));
        const response = await protectedRoomActAs("respond", room, target.id, { providerId: "eight_trigrams_dodge" });
        assert.equal(response.status, 200, "the protected judgement commits");
        const after = control();
        assert.ok(after.s > before.s && after.p > before.p && after.acked === after.reserved && after.sealed === after.reserved);
        assert.equal(playerState(target.id).hp, hp);
        assert.equal(playerState(target.id).hand.filter(card => card.kind === "Dodge").length, dodgeCount);
        assert.equal(roomCardCount(room.code, nextCard.id), 1);
        const resolved = readRoom();
        if (color === "black") {
          const pending = JSON.parse(resolved.pending ?? "null");
          assert.equal(resolved.phase, "response");
          assert.ok(pending?.disabledProviderIds?.includes("eight_trigrams_dodge"));
          const dodge = playerState(target.id).hand.find(card => card.kind === "Dodge");
          assert.ok(dodge);
          assert.equal((await protectedRoomActAs("respond", room, target.id, { providerId: "card", cardId: dodge.id })).status, 200);
          assert.equal(roomCardCount(room.code, dodge.id), 1);
        } else {
          assert.ok(resolved.phase.startsWith("play") && resolved.pending === null);
        }
        assert.ok(readRoom().phase.startsWith("play"));
        assert.equal(roomCardCount(room.code, attack.id), 1);
        seen.add(color);
        break;
      }
      assert.equal((await protectedRoomActAs("end_turn", room, actor.id)).status, 200);
    }
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomUuid)}`)), 0);
    assert.equal(Number(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(room.roomUuid)}`)), 0);
  }
  assert.equal(seen.size, 2, "both real Judgement colors were exercised");
});

async function openPrivateChoiceGame(lordHero, otherHero, presetHands = null, heroesBySeat = null, preferNonzeroOther = false, fallbackHeroes = ["guan-yu", "zhao-yun", "zhang-liao", "cao-cao"]) {
  const created = await protectedRoomPost("create-protected-lobby", { hostName: "Private choices" }, { localCanonical: true });
  assert.equal(created.status, 201);
  const room = { code: created.data.room.code, token: created.data.token,
    roomUuid: query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`) };
  assert.equal((await protectedRoomPost("add_test_players", { code: room.code, token: room.token, count: 3, name: "Private choices" })).status, 200);
  assert.equal((await protectedRoomPost("enable_test_room", { code: room.code, token: room.token })).status, 200);
  if (otherHero) {
    const handsBySeat = presetHands ?? Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, ["Attack", "Dodge", "Peach"]]));
    assert.equal((await protectedRoomPost("configure_test_hands", { code: room.code, token: room.token,
      presetId: "custom", handsBySeat, expectedRevision: 0 })).status, 200);
  }
  assert.equal((await protectedRoomPost("start", { code: room.code, token: room.token })).status, 200);
  const roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 ORDER BY seat)`));
  room.lord = roster.find(player => player.role === "Lord");
  const ordered = [...roster.filter(player => player.seat >= room.lord.seat), ...roster.filter(player => player.seat < room.lord.seat)];
  room.other = otherHero ? (preferNonzeroOther && ordered[1].seat === 0 ? ordered[3] : ordered[1]) : null;
  const otherHeroes = fallbackHeroes.filter(hero => hero !== lordHero && hero !== otherHero);
  const heroes = heroesBySeat ? new Map(roster.map(player => [player.id, typeof heroesBySeat === "function" ? heroesBySeat(player) : heroesBySeat[player.seat]]))
    : new Map([[room.lord.id, lordHero]]);
  if (!heroesBySeat) {
    if (room.other) heroes.set(room.other.id, otherHero);
    for (const player of roster) if (!heroes.has(player.id)) heroes.set(player.id, otherHeroes.shift());
  }
  while (query(`SELECT status FROM rooms WHERE id=${quote(room.roomUuid)}`) === "heroes") {
    const selector = JSON.parse(query(`SELECT json_object('id',id) FROM players WHERE room_id=${quote(room.roomUuid)}
      AND seat >= 0 AND hero IS NULL ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat LIMIT 1`));
    assert.equal((await protectedRoomActAs("choose_hero", room, selector.id, { heroId: heroes.get(selector.id) })).status, 200);
  }
  return room;
}

function privateChoiceControl(room) {
  return JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
    'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
    FROM canonical_room_control WHERE room_uuid=${quote(room.roomUuid)}`));
}

registerProtectedRuntimeTest("FND-PORT-03F2A protected Jianxiong obtains or declines the physical Attack", { timeout: 90_000 }, async () => {
  const hands = Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, ["Attack", "Attack", "Dodge", "Peach"]]));
  const room = await openPrivateChoiceGame("liu-bei", "cao-cao", hands);
  const source = room.lord, target = room.other;
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'deck',json(deck_json),'discard',json(discard_json)) FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const readPlayers = () => JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'hp',hp,
    'hand',json(hand_json),'judgement',json(judgement_json),'equipment',json(equipment_json)))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
  const player = id => readPlayers().find(p => p.id === id);
  const inventory = () => {
    const r = readRoom();
    return [...r.deck, ...r.discard, ...readPlayers().flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
      .map(c => c.id).sort();
  };
  const initial = inventory();
  assert.equal(initial.length, 108);
  assert.equal(new Set(initial).size, 108);
  const act = async (action, p, values = {}) => {
    const result = await protectedRoomActAs(action, room, p.id, values);
    assert.equal(result.status, 200, `${action} protected Jianxiong`);
    return result;
  };
  const wait = async (predicate, label) => {
    const until = Date.now() + 15_000;
    do {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(label);
  };
  const ready = async (afterEpoch = -1) => {
    for (let i = 0; i < 12; i++) {
      await wait(() => ["draw", "play", "play-struck", "discard"].includes(readRoom().phase), "a turn becomes available");
      const r = readRoom(), current = readPlayers().find(p => p.seat === r.seat);
      assert.ok(current);
      if (r.phase === "draw") { await act("draw", current); continue; }
      if (r.seat === source.seat && r.epoch > afterEpoch && ["play", "play-struck"].includes(r.phase)) return;
      if (r.phase === "discard") {
        const excess = current.hand.length - current.hp;
        assert.ok(excess > 0);
        await act("discard_cards", current, { cardIds: current.hand.slice(0, excess).map(c => c.id) });
      } else await act("end_turn", current);
      await wait(() => readRoom().epoch > r.epoch || readRoom().phase === "discard", "turn handoff completes");
    }
    assert.fail("The next source turn was not reached.");
  };
  for (const apply of [true, false]) {
    await ready(apply ? -1 : readRoom().epoch);
    const attack = player(source.id).hand.find(c => c.kind === "Attack");
    assert.ok(attack);
    const hp = player(target.id).hp, hand = player(target.id).hand.map(c => c.id);
    const before = privateChoiceControl(room);
    await act("play_card", source, { cardId: attack.id, targetId: target.id });
    await act("decline_response", target);
    assert.equal(player(target.id).hp, hp - 1);
    const view = (await state(room.code, room.token, false, target.id)).data;
    assert.equal(view.currentAction.actorId, target.id);
    assert.equal(view.currentAction.triggerOptions[0].effectId, "cao_cao_jianxiong");
    assert.deepEqual((await state(room.code, room.token, false, source.id)).data.currentAction.triggerOptions, []);
    await act(apply ? "trigger" : "decline_trigger", target, apply ? { providerId: "cao_cao_jianxiong" } : {});
    assert.equal(readRoom().phase, "play-struck");
    assert.equal(readRoom().pending, null);
    assert.equal(player(target.id).hp, hp - 1);
    assert.deepEqual(player(target.id).hand.map(c => c.id), apply ? [...hand, attack.id] : hand);
    assert.equal(readRoom().discard.filter(c => c.id === attack.id).length, apply ? 0 : 1);
    const ownerView = (await state(room.code, room.token, false, target.id)).data;
    const arrival = ownerView.timeline.find(e => e.privateHandTransfer?.cardId === attack.id && e.privateHandTransfer?.sourceZone === "damage_cards");
    assert.equal(Boolean(arrival), apply);
    if (apply) {
      const root = ownerView.timeline.find(e => e.type === "card" && e.action === "play" && e.card?.id === attack.id);
      assert.equal(arrival.privateHandTransfer.rootEventId, root?.id);
      assert.equal(arrival.privateHandTransfer.recipientId, target.id);
      const publicView = (await state(room.code, room.token, false, source.id)).data;
      const visibleArrivals = publicView.timeline.flatMap(e => e.privateHandTransfer ? [e.privateHandTransfer] : []);
      assert.ok(visibleArrivals.every(transfer => transfer.recipientId === source.id));
      assert.equal(visibleArrivals.some(transfer => transfer.sourceZone === "damage_cards"
        && transfer.cardId === attack.id && transfer.recipientId === target.id), false);
      const fact = ownerView.timeline.find(e => e.publicFact?.effect?.kind === "gain_damage_cards");
      assert.ok(fact);
      assert.equal(JSON.stringify(fact).includes(attack.id), false);
    }
    await wait(() => Object.keys(before).every(k => privateChoiceControl(room)[k] === before[k] + 3), "three exact protected commits acknowledge");
    const settled = privateChoiceControl(room);
    assert.equal((await protectedRoomActAs("trigger", room, target.id, { providerId: "cao_cao_jianxiong" })).status, 409);
    assert.deepEqual(privateChoiceControl(room), settled);
    assert.deepEqual(inventory(), initial);
  }
});

registerProtectedRuntimeTest("FND-PORT-03F2A protected Triumphant resolves the red Attack source choice", { timeout: 90_000 }, async () => {
  // The runtime profile's fixed Standard-deck seed gives seat 2 three red Attacks.
  const hands = Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, ["Attack", "Attack", "Attack", "Attack"]]));
  const room = await openPrivateChoiceGame("liu-bei", "huaxiong", hands, ["guan-yu", "zhao-yun", "liu-bei", "huaxiong"]);
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'deck',json(deck_json),'discard',json(discard_json))
    FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const readPlayers = () => JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'hp',hp,'max',max_hp,
    'hand',json(hand_json),'judgement',json(judgement_json),'equipment',json(equipment_json)))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
  const source = readPlayers().find(p => p.seat === 2), target = readPlayers().find(p => p.seat === 3);
  assert.ok(source && target);
  const ids = () => {
    const r = readRoom();
    return [...r.deck, ...r.discard, ...readPlayers().flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
      .map(card => card.id).sort();
  };
  const inventory = ids();
  assert.equal(new Set(inventory).size, inventory.length);
  assert.equal(inventory.length, 108);
  const act = async (action, player, values = {}) => {
    const result = await protectedRoomActAs(action, room, player.id, values);
    assert.equal(result.status, 200, `${action} protected Triumphant`);
    return result;
  };
  const waitRoom = async (predicate, label) => {
    const until = Date.now() + 10_000;
    let current;
    do {
      current = readRoom();
      if (predicate(current)) return current;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(`${label}: phase=${current?.phase}, pending=${current?.pending?.kind ?? "none"}`);
  };
  const ready = async (seat, afterEpoch = -1) => {
    for (let i = 0; i < 8; i++) {
      const r = await waitRoom(r => ["draw", "play", "play-struck"].includes(r.phase), "turn becomes available");
      const player = readPlayers().find(p => p.seat === r.seat);
      assert.ok(player);
      if (r.phase === "draw") await act("draw", player);
      const current = await waitRoom(r => ["play", "play-struck"].includes(r.phase), "draw finishes");
      if (current.seat === seat && current.epoch > afterEpoch && ["play", "play-struck"].includes(current.phase)) return;
      assert.ok(["play", "play-struck"].includes(current.phase), `end turn from ${current.phase}`);
      await act("end_turn", player);
      const after = await waitRoom(r => r.phase === "discard" || r.epoch > current.epoch && r.phase === "draw", "end turn settles");
      if (after.phase === "discard") {
        const p = readPlayers().find(row => row.id === player.id);
        const excess = p.hand.length - p.hp;
        assert.ok(excess > 0);
        const ordered = [...p.hand].sort((a, b) => Number(["♥", "♦"].includes(a.suit)) - Number(["♥", "♦"].includes(b.suit)));
        await act("discard_cards", p, { cardIds: ordered.slice(0, excess).map(card => card.id) });
        await waitRoom(r => r.epoch > current.epoch && r.phase === "draw", "discard handoff settles");
      }
    }
    assert.fail("The next living source turn was not reached.");
  };
  const redAttack = player => readPlayers().find(p => p.id === player.id).hand.find(c => c.kind === "Attack" && ["♥", "♦"].includes(c.suit));
  const hit = async (afterEpoch = -1) => {
    await ready(source.seat, afterEpoch);
    const card = redAttack(source);
    assert.ok(card, "a real red physical Attack is available");
    const hp = readPlayers().find(p => p.id === target.id).hp;
    const before = privateChoiceControl(room);
    await act("play_card", source, { cardId: card.id, targetId: target.id });
    await act("decline_response", target);
    assert.equal(readPlayers().find(p => p.id === target.id).hp, hp - 1);
    const view = (await state(room.code, room.token, false, source.id)).data;
    assert.equal(view.currentAction.actorId, source.id);
    assert.equal(view.currentAction.triggerOptions[0].effectId, "hua_xiong_triumphant");
    assert.deepEqual((await state(room.code, room.token, false, target.id)).data.currentAction.triggerOptions, []);
    return { before, view, card };
  };
  const first = await hit();
  assert.deepEqual(first.view.currentAction.triggerOptions[0].selection.choices.map(c => c.id), ["draw"]);
  const full = readPlayers().find(p => p.id === source.id);
  const top = readRoom().deck[0];
  await act("trigger", source, { providerId: "hua_xiong_triumphant", choice: "draw" });
  const drawn = readPlayers().find(p => p.id === source.id);
  assert.equal(drawn.hp, full.hp);
  assert.equal(drawn.hand.length, full.hand.length + 1);
  assert.ok(drawn.hand.some(c => c.id === top.id));
  assert.equal(readRoom().phase, "play-struck");
  assert.ok(Object.keys(first.before).every(k => privateChoiceControl(room)[k] === first.before[k] + 3));
  assert.deepEqual(ids(), inventory);
  const replay = await protectedRoomActAs("trigger", room, source.id, { providerId: "hua_xiong_triumphant", choice: "draw" });
  assert.equal(replay.status, 409);
  await ready(target.seat);
  const counter = readPlayers().find(p => p.id === target.id).hand.find(c => c.kind === "Attack");
  assert.ok(counter);
  await act("play_card", target, { cardId: counter.id, targetId: source.id });
  await act("decline_response", source);
  assert.equal(readPlayers().find(p => p.id === source.id).hp, full.hp - 1);
  const second = await hit();
  assert.deepEqual(second.view.currentAction.triggerOptions[0].selection.choices.map(c => c.id), ["recover", "draw"]);
  await act("trigger", source, { providerId: "hua_xiong_triumphant", choice: "recover" });
  assert.equal(readPlayers().find(p => p.id === source.id).hp, full.hp);
  assert.equal(readRoom().phase, "play-struck");
  assert.ok(Object.keys(second.before).every(k => privateChoiceControl(room)[k] === second.before[k] + 3));
  const third = await hit(readRoom().epoch);
  await act("decline_trigger", source);
  assert.equal(readRoom().phase, "play-struck");
  assert.equal(readPlayers().find(p => p.id === source.id).hp, full.hp);
  assert.ok(Object.keys(third.before).every(k => privateChoiceControl(room)[k] === third.before[k] + 3));
  assert.deepEqual(ids(), inventory);
});

registerProtectedRuntimeTest("FND-PORT-04B2 protected turn reactions settle real cards and resume the next turn", {
  timeout: 90_000,
}, async () => {
  const hands = (...kinds) => Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, kinds]));
  const readRoom = room => JSON.parse(query(`SELECT json_object('phase',phase,'pending',json(pending_json),
    'seat',turn_seat,'epoch',turn_epoch,'deck',json(deck_json),'discard',json(discard_json))
    FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const readPlayer = id => JSON.parse(query(`SELECT json_object('hp',hp,'hand',json(hand_json),
    'equipment',json(equipment_json)) FROM players WHERE id=${quote(id)}`));
  const waitFor = async (room, predicate, label) => {
    const until = Date.now() + 15_000;
    let current;
    do {
      current = readRoom(room);
      if (predicate(current)) return current;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < until);
    assert.fail(`${label}: phase=${current?.phase}, pending=${current?.pending?.kind ?? "none"}`);
  };
  const choice = (event, actor, stage) => current => current.phase === "response"
    && current.pending?.kind === "trigger" && current.pending.event === event && current.pending.actorId === actor
    && (stage === undefined || current.pending.continuation?.stage === stage);
  const next = (room, epoch) => waitFor(room, current => current.seat === room.other.seat
    && current.epoch === epoch + 1 && current.phase === "draw" && current.pending === null, "next living turn");
  const act = async (action, room, actor, values) => {
    const result = await protectedRoomActAs(action, room, actor, values);
    assert.equal(result.status, 200, `${action} protected turn reaction`);
  };
  const assertSettled = async (room, before, delta) => {
    const until = Date.now() + 15_000;
    let after;
    do {
      after = privateChoiceControl(room);
      if (Object.keys(before).every(key => after[key] === before[key] + delta)) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < until);
    const current = readRoom(room);
    const phase = ["discard", "resolving", "response", "dying", "draw", "play", "play-struck", "finished"].includes(current.phase)
      ? current.phase : "other";
    const pending = current.pending === null ? "none" : ["trigger", "turn_end_checkpoint", "discard_turn_handoff",
      "canonical_paid_checkpoint", "shared_response"].includes(current.pending?.kind) ? current.pending.kind : "other";
    const last = JSON.parse(query(`SELECT json_object('kind',operation_kind,'state',state,'seq',sequence)
      FROM canonical_write_permit WHERE room_uuid=${quote(room.roomUuid)} ORDER BY sequence DESC LIMIT 1`) || "null");
    const permit = last ? { kind: ["f1.w13.discard_open", "f1.w13.discard_commit", "f1.w13.handoff_wait", "f1.w13.handoff_due",
      "f1.w13.handoff_advance", "f1.w13.turn_reaction", "f1.w04.transition", "f1.w09.private_choice"].includes(last.kind) ? last.kind : "other",
      state: ["registered", "committed", "no_effect", "sealed_uncommitted"].includes(last.state) ? last.state : "other",
      seq: Number.isSafeInteger(last.seq) ? last.seq : null } : null;
    assert.fail(`each committed step is acknowledged once: ${JSON.stringify({ before, after, delta, phase, pending, permit })}`);
  };
  const endWithDiscard = async room => {
    await act("end_turn", room, room.lord.id);
    await waitFor(room, current => current.phase === "discard" && current.pending === null, "ordinary Discard opens");
    const player = readPlayer(room.lord.id);
    const required = player.hand.length - player.hp;
    assert.ok(required > 0, "the real hand exceeds the Discard limit");
    const cards = player.hand.slice(0, required);
    await act("discard_cards", room, room.lord.id, { cardIds: cards.map(card => card.id) });
    return cards;
  };

  // A real equipped card forces a second, mandatory target-owned choice.
  const weapons = ["GreenDragonBlade", "BlueSteelSword", "FrostSword", "RockCleavingAxe"];
  const equippedHands = Object.fromEntries(weapons.map((weapon, seat) => [seat, ["Peach", weapon]]));
  const equipped = await openPrivateChoiceGame("zhao-yun", "yue-jin", equippedHands);
  await act("draw", equipped, equipped.lord.id);
  const weapon = readPlayer(equipped.lord.id).hand.find(c => weapons.includes(c.kind));
  const cost = readPlayer(equipped.other.id).hand.find(c => c.kind === "Peach");
  assert.ok(weapon && cost);
  await act("play_card", equipped, equipped.lord.id, { cardId: weapon.id });
  const equippedBefore = privateChoiceControl(equipped), equippedTurn = readRoom(equipped), hp = readPlayer(equipped.lord.id).hp;
  await act("end_turn", equipped, equipped.lord.id);
  await waitFor(equipped, choice("turn_end", equipped.other.id, "activation"), "Dauntless activation");
  await act("trigger", equipped, equipped.other.id, { providerId: "yue_jin_dauntless", cardId: cost.id });
  await waitFor(equipped, choice("turn_end", equipped.lord.id, "equipment"), "mandatory Equipment choice");
  // The cost is visible only to the target after the exact W13 ACK.
  const ackDeadline = Date.now() + 15_000;
  let costControl;
  do {
    costControl = privateChoiceControl(equipped);
    if (costControl.reserved === costControl.sealed && costControl.sealed === costControl.acked) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < ackDeadline);
  assert.equal(costControl.reserved, costControl.sealed);
  assert.equal(costControl.sealed, costControl.acked);
  const targetView = (await state(equipped.code, equipped.token, false, equipped.lord.id)).data;
  const costOrigin = targetView.currentAction.turnEndCostOrigin;
  const costEvent = targetView.timeline.find(e => e.id === costOrigin?.originEventId);
  assert.ok(costOrigin && costEvent, "the target receives the acknowledged physical cost origin");
  assert.deepEqual(costOrigin, { semantics: "PROVEN", effectId: "yue_jin_dauntless",
    originEventId: costEvent.id, rootEventId: costEvent.id, rootResolutionId: costEvent.resolutionId,
    triggerNoticeEventId: targetView.currentAction.presentation.readyAfterEventId,
    sourceId: equipped.other.id, targetId: equipped.lord.id });
  assert.equal(costEvent.publicCardEffects.find(f => f.effectId === "yue_jin_dauntless")?.materials[0]?.cardId, cost.id);
  assert.equal((await state(equipped.code, equipped.token, false, equipped.other.id)).data.currentAction.turnEndCostOrigin, undefined,
    "the paying source does not receive the target's private choice proof");
  assert.equal((await protectedRoomActAs("decline_trigger", equipped, equipped.lord.id)).status, 409);
  await act("trigger", equipped, equipped.lord.id, { providerId: "yue_jin_dauntless", cardKeys: [weapon.id] });
  const equippedDone = await next(equipped, equippedTurn.epoch);
  assert.equal(readPlayer(equipped.lord.id).hp, hp, "discarding Equipment prevents damage");
  for (const id of [cost.id, weapon.id]) assert.equal(equippedDone.discard.filter(c => c.id === id).length, 1);
  assert.equal(Object.values(readPlayer(equipped.lord.id).equipment).some(c => c?.id === weapon.id), false);
  await assertSettled(equipped, equippedBefore, 5);
  const completedView = (await state(equipped.code, equipped.token, false, equipped.lord.id)).data;
  const effect = completedView.timeline.flatMap(event => event.publicCardEffects ?? [])
    .find(proof => proof.effectId === "yue_jin_dauntless" && proof.effectClass === "EFFECT");
  assert.ok(effect, "the actual Equipment discard has a committed Dauntless effect");
  assert.equal(effect.activationEventId, costOrigin.originEventId);
  assert.equal(effect.rootEventId, costOrigin.rootEventId);
  assert.equal(effect.rootResolutionId, costOrigin.rootResolutionId);
  assert.equal(effect.activationOwnerId, costOrigin.sourceId);
  assert.equal(effect.targetId, costOrigin.targetId);
  assert.equal(effect.materials[0]?.cardId, weapon.id);
  assert.ok(completedView.timeline.every(event => event.canonicalDauntlessEffect === undefined),
    "the server-only W13 receipt marker is never projected");
  assert.equal(costEvent.publicCardEffects.find(proof => proof.effectId === "yue_jin_dauntless").rootEventId, undefined,
    "the private cost-root reference is not published in the public cost fact");
  assert.equal(completedView.currentAction.turnEndCostOrigin, undefined);
  const beforeReplay = privateChoiceControl(equipped);
  assert.equal((await protectedRoomActAs("trigger", equipped, equipped.lord.id,
    { providerId: "yue_jin_dauntless", cardKeys: [weapon.id] })).status, 409);
  assert.deepEqual(privateChoiceControl(equipped), beforeReplay, "the spent choice cannot commit twice");

  // Without Equipment, the same physical Basic cost deals one real damage.
  const bare = await openPrivateChoiceGame("zhao-yun", "yue-jin", hands("Peach"));
  await act("draw", bare, bare.lord.id);
  const bareCost = readPlayer(bare.other.id).hand.find(c => c.kind === "Peach");
  assert.ok(bareCost);
  const bareBefore = privateChoiceControl(bare), bareTurn = readRoom(bare), bareHp = readPlayer(bare.lord.id).hp;
  const bareDiscard = await endWithDiscard(bare);
  await waitFor(bare, choice("turn_end", bare.other.id, "activation"), "Dauntless without Equipment");
  await act("trigger", bare, bare.other.id, { providerId: "yue_jin_dauntless", cardId: bareCost.id });
  const bareDone = await next(bare, bareTurn.epoch);
  assert.equal(readPlayer(bare.lord.id).hp, bareHp - 1);
  assert.equal(bareDone.discard.filter(c => c.id === bareCost.id).length, 1);
  for (const card of bareDiscard) assert.equal(bareDone.discard.filter(c => c.id === card.id).length, 1);
  await assertSettled(bare, bareBefore, 7);

  // Beauty draws the actual top card before the next turn begins.
  const beauty = await openPrivateChoiceGame("diao-chan", "zhao-yun", hands("Peach"));
  await act("draw", beauty, beauty.lord.id);
  const beautyBefore = privateChoiceControl(beauty), beautyTurn = readRoom(beauty), top = beautyTurn.deck[0];
  assert.ok(top);
  const beautyDiscard = await endWithDiscard(beauty);
  await waitFor(beauty, choice("turn_end", beauty.lord.id, "activation"), "Beauty opportunity");
  await act("trigger", beauty, beauty.lord.id, { providerId: "diao_chan_beauty_outshining_moon" });
  const beautyDone = await next(beauty, beautyTurn.epoch);
  assert.equal(readPlayer(beauty.lord.id).hand.filter(c => c.id === top.id).length, 1);
  for (const card of beautyDiscard) assert.equal(beautyDone.discard.filter(c => c.id === card.id).length, 1);
  await assertSettled(beauty, beautyBefore, 7);

  // Composure either skips Discard or leaves the ordinary physical discard.
  for (const apply of [true, false]) {
    const composure = await openPrivateChoiceGame("lü-meng", "zhao-yun", hands("Peach", "Dodge", "Attack"));
    await act("draw", composure, composure.lord.id);
    const turn = readRoom(composure), original = readPlayer(composure.lord.id);
    assert.ok(original.hand.length > original.hp);
    await act("end_turn", composure, composure.lord.id);
    await waitFor(composure, choice("discard_phase", composure.lord.id), "Composure opportunity");
    const unarmed = readRoom(composure), clockBefore = privateChoiceControl(composure);
    const revisionBefore = (await state(composure.code, composure.token, false, composure.lord.id)).data.actionRevision;
    assert.equal(unarmed.pending.deadline, 0, "Composure starts without a human response clock");
    const clockStarted = Date.now();
    await act("start_response_timer", composure, composure.lord.id);
    const clockFinished = Date.now(), armed = readRoom(composure);
    assert.ok(armed.pending.deadline >= clockStarted + 60_000 && armed.pending.deadline <= clockFinished + 60_000,
      "the server arms the existing 60-second response clock");
    assert.deepEqual({ ...armed.pending, deadline: 0 }, unarmed.pending, "arming changes only the deadline");
    assert.deepEqual({ ...armed, pending: unarmed.pending }, unarmed, "arming preserves the turn and physical cards");
    assert.equal((await state(composure.code, composure.token, false, composure.lord.id)).data.actionRevision,
      revisionBefore, "arming does not replace the current decision");
    await assertSettled(composure, clockBefore, 1);
    const clockAfter = privateChoiceControl(composure);
    await act("start_response_timer", composure, composure.lord.id);
    assert.equal(readRoom(composure).pending.deadline, armed.pending.deadline, "repeated arming cannot extend the clock");
    assert.deepEqual(privateChoiceControl(composure), clockAfter, "repeated arming does not commit another mutation");
    await act(apply ? "trigger" : "decline_trigger", composure, composure.lord.id,
      apply ? { providerId: "lu_meng_keji" } : {});
    if (!apply) {
      await waitFor(composure, current => current.phase === "discard", "declined Composure enters Discard");
      const cards = original.hand.slice(0, original.hand.length - original.hp).map(c => c.id);
      await act("discard_cards", composure, composure.lord.id, { cardIds: cards });
    }
    await next(composure, turn.epoch);
    await assertSettled(composure, clockBefore, apply ? 3 : 6);
    assert.equal(readPlayer(composure.lord.id).hand.length, apply ? original.hand.length : original.hp);
  }
});

function protectedAxeFixture() {
  const hands = kinds => Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, kinds]));
  const readRoom = room => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'deck',json(deck_json),'discard',json(discard_json),'skills',json(skill_state_json),
    'log',json(log_json)) FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const readPlayers = room => JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'hp',hp,'alive',alive,
    'hand',json(hand_json),'judgement',json(judgement_json),'equipment',json(equipment_json)))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
  const player = (room, id) => readPlayers(room).find(p => p.id === id);
  const ids = room => {
    const r = readRoom(room);
    return [...r.deck, ...r.discard, ...readPlayers(room).flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
      .map(c => c.id).sort();
  };
  const waitSettled = async room => {
    const until = Date.now() + 15_000;
    let control;
    do {
      control = privateChoiceControl(room);
      if (control.s === control.p && control.reserved === control.sealed && control.sealed === control.acked) return control;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(`protected Axe watermark did not settle: ${JSON.stringify(control)}`);
  };
  const drawEvidence = value => {
    const reasons = ["namespace", "initial_snapshot", "initialize", "allocate", "before_write", "apply_stale",
      "apply_blocked", "apply_outcome", "permit_tuple", "receipt", "reconcile", "cover_ack", "final_read", "planner"];
    if (!value || !reasons.includes(value.reason)) return null;
    const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
    const kinds = ["f1.w04.transition", "f1.w05.play", "f1.w11.damage", "f1.w12.dying", "f1.w12.continue",
      "f1.w13.turn_end", "f1.w13.discard_open", "f1.w13.discard_commit", "f1.w13.handoff_wait",
      "f1.w13.handoff_due", "f1.w13.handoff_advance", "f1.w13.turn_reaction", "other"];
    const states = ["registered", "committed", "no_effect", "sealed_uncommitted", "other"];
    return { reason: value.reason,
      watermarks: value.watermarks ? Object.fromEntries(["s", "p", "reserved", "sealed", "acked"]
        .map(key => [key, count(value.watermarks[key])])) : null,
      lastPermit: value.lastPermit ? { sequence: count(value.lastPermit.sequence),
        kind: kinds.includes(value.lastPermit.kind) ? value.lastPermit.kind : "other",
        state: states.includes(value.lastPermit.state) ? value.lastPermit.state : "other" } : null };
  };
  const act = async (action, room, actor, values = {}) => {
    await waitSettled(room);
    const result = await protectedRoomActAs(action, room, actor.id, values, { drawEvidence: action === "draw" });
    if (result.status !== 200) {
      const categories = new Map([
        ["You may play only one Attack per turn.", "attack_limit"],
        ["The Attack effect could not be safely confirmed.", "protected_commit"],
        ["That action is stale. The table has advanced to the next actor.", "stale_context"],
        ["The turn changed before that action completed. Refreshing the table.", "turn_changed"],
        ["One or more selected characters cannot be targeted by Attack.", "target_restricted"],
      ]);
      const current = readRoom(room), row = player(room, actor.id);
      const phase = ["draw", "play", "play-struck", "response", "dying", "discard", "resolving"].includes(current.phase) ? current.phase : "other";
      const crossbow = Object.values(row?.equipment ?? {}).some(card => card?.kind === "ZhugeCrossbow");
      const hasCard = row?.hand.some(card => card.id === values.cardId) ?? false;
      assert.fail(`${action} protected Axe: ${JSON.stringify({ status: result.status,
        category: categories.get(result.data?.error) ?? "other", phase, sourceTurn: current.seat === actor.seat,
        crossbow, hasCard, axeUsed: current.skills?.axeOfInsanityUsed === true,
        drawEvidence: drawEvidence(result.data?.localDrawEvidence) })}`);
    }
    return result;
  };
  const waitRoom = async (room, predicate, label) => {
    const until = Date.now() + 15_000;
    let current;
    do {
      current = readRoom(room);
      if (predicate(current)) return current;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(`${label}: phase=${current?.phase}, pending=${current?.pending?.kind ?? "none"}`);
  };
  const ready = async (room, seat, afterEpoch = -1, reservedKinds = null) => {
    for (let i = 0; i < 10; i++) {
      const r = await waitRoom(room, r => ["draw", "play", "play-struck"].includes(r.phase), "turn available");
      const actor = readPlayers(room).find(p => p.seat === r.seat);
      assert.ok(actor);
      if (r.phase === "draw") await act("draw", room, actor);
      const current = await waitRoom(room, r => ["play", "play-struck"].includes(r.phase), "draw complete");
      if (current.seat === seat && current.epoch > afterEpoch) return;
      await act("end_turn", room, actor);
      const after = await waitRoom(room, r => r.phase === "discard" || r.epoch > current.epoch && r.phase === "draw", "turn end");
      if (after.phase === "discard") {
        const row = player(room, actor.id);
        const excess = row.hand.length - row.hp;
        assert.ok(excess > 0);
        const keepKind = reservedKinds?.get(actor.id);
        const priority = c => c.kind === keepKind ? 0 : c.kind === "Attack" || c.kind === "Peach" ? 1 : 2;
        const ordered = [...row.hand].sort((a, b) => priority(b) - priority(a));
        await act("discard_cards", room, actor, { cardIds: ordered.slice(0, excess).map(c => c.id) });
        await waitRoom(room, r => r.epoch > current.epoch && r.phase === "draw", "discard handoff");
      }
    }
    assert.fail("the next source turn was not reached");
  };
  const hit = async (room, source, target) => {
    const attack = player(room, source.id).hand.find(c => c.kind === "Attack");
    assert.ok(attack, "a real Attack is available");
    const before = await waitSettled(room);
    const hp = player(room, target.id).hp;
    await act("play_card", room, source, { cardId: attack.id, targetId: target.id });
    await act("decline_response", room, target);
    assert.equal(player(room, target.id).hp, hp - 1);
    const after = await waitSettled(room);
    assert.ok(Object.keys(before).every(k => after[k] === before[k] + 2), "play and damage each commit and ACK once");
    assert.equal(readRoom(room).discard.filter(c => c.id === attack.id).length, 1);
    return attack;
  };
  const facts = room => readRoom(room).log.flatMap(line => {
    if (typeof line !== "string" || !line.startsWith("@event:")) return [];
    try { const event = JSON.parse(line.slice(7)); return event.publicFact?.label === "Axe of Insanity" ? [event.publicFact] : []; }
    catch { return []; }
  });

  return { hands, readRoom, readPlayers, player, ids, waitSettled, act, waitRoom, ready, hit, facts };
}

registerProtectedRuntimeTest("FND-PORT-03F2A protected Axe of Insanity resolves real draws and dying HP loss", { timeout: 120_000 }, async () => {
  const { hands, readRoom, readPlayers, player, ids, waitSettled, act, waitRoom, ready, hit, facts } = protectedAxeFixture();
  const drawing = await openPrivateChoiceGame("pan-feng", "huang-yueying", {
    ...hands(["Attack", "Attack", "Dodge", "Peach"]), 0: ["ZhugeCrossbow", "Attack", "Attack", "Peach"],
  }, ["pan-feng", "huang-yueying", "guan-yu", "cao-cao"]);
  const drawingInventory = ids(drawing);
  assert.equal(new Set(drawingInventory).size, 108);
  const [source, target] = readPlayers(drawing);
  await ready(drawing, source.seat);
  const crossbow = player(drawing, source.id).hand.find(c => c.kind === "ZhugeCrossbow");
  assert.ok(crossbow);
  await act("play_card", drawing, source, { cardId: crossbow.id });
  const top = readRoom(drawing).deck.slice(0, 2).map(c => c.id);
  const handBefore = player(drawing, source.id).hand.length;
  const sourceHp = player(drawing, source.id).hp;
  const first = await hit(drawing, source, target);
  assert.ok(player(drawing, target.id).hp < sourceHp, "the damaged target has less HP than Pan Feng");
  assert.equal(player(drawing, source.id).hp, sourceHp, "the draw branch leaves Pan Feng's HP unchanged");
  assert.equal(readRoom(drawing).skills.axeOfInsanityUsed, true);
  assert.equal(player(drawing, source.id).hand.length, handBefore + 1);
  for (const id of top) assert.equal(player(drawing, source.id).hand.filter(c => c.id === id).length, 1);
  assert.equal(facts(drawing).length, 1);
  await hit(drawing, source, target);
  assert.equal(facts(drawing).length, 1, "the second real Attack cannot activate Axe in the same Play Phase");
  const beforeReplay = await waitSettled(drawing);
  const replay = await protectedRoomActAs("play_card", drawing, source.id, { cardId: first.id, targetId: target.id });
  assert.equal(replay.status, 400);
  assert.equal(replay.data?.error, "That card is not in your hand.");
  assert.deepEqual(privateChoiceControl(drawing), beforeReplay, "replay does not advance any protected watermark");
  assert.equal(facts(drawing).length, 1, "replay does not repeat Axe");
  assert.equal(readRoom(drawing).discard.filter(card => card.id === first.id).length, 1);
  assert.equal(readPlayers(drawing).flatMap(p => p.hand).filter(card => card.id === first.id).length, 0);
  assert.deepEqual(ids(drawing), drawingInventory);

  const losing = await openPrivateChoiceGame("lü-bu", "pan-feng",
    { ...hands(["Attack", "Attack", "Attack", "Attack"]), 0: ["Peach", "Attack", "Attack", "Attack"] }, null, true);
  const losingInventory = ids(losing), pan = losing.other, victim = losing.lord;
  const designatedHealer = readPlayers(losing).find(p => p.seat === 0);
  assert.ok(designatedHealer && designatedHealer.id !== pan.id);
  const reservedKinds = new Map([[pan.id, "Attack"], [designatedHealer.id, "Peach"]]);
  for (let i = 0; i < 4; i++) {
    const previousEpoch = i === 0 ? -1 : readRoom(losing).epoch;
    await ready(losing, pan.seat, previousEpoch, reservedKinds);
    const hp = player(losing, pan.id).hp;
    await hit(losing, pan, victim);
    assert.equal(player(losing, pan.id).hp, hp - 1, "Axe costs HP without dealing damage to its owner");
    assert.equal(readRoom(losing).skills.axeOfInsanityUsed, true);
  }
  const window = readRoom(losing).pending;
  assert.equal(window?.kind, "shared_response_window");
  assert.equal(window?.continuation?.mode, "DYING_PEACH");
  assert.equal(window?.targetId, pan.id);
  assert.equal(facts(losing).filter(f => f.committedOutcome?.changes?.[0]?.kind === "HP_LOST_TO_EFFECT").length, 4);
  if (process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL) {
    const restarted = await restartLocalWorker();
    assert.equal(restarted.state, "restarted");
    assert.equal(restarted.persistPathStable, true);
  }
  const healer = readPlayers(losing).find(p => p.seat === 0);
  assert.ok(healer && healer.id !== pan.id);
  const peach = player(losing, healer.id).hand.find(c => c.kind === "Peach");
  assert.ok(peach, "the rescuer retains a real Peach");
  for (const id of window.priorityPlayerIds) {
    const actor = readPlayers(losing).find(p => p.id === id);
    assert.ok(actor);
    await act(id === healer.id ? "respond" : "skip_rescue", losing, actor, {
      windowId: window.windowId, ...(id === healer.id ? { providerId: "card", cardId: peach.id } : {}),
    });
  }
  await waitRoom(losing, r => ["play", "play-struck"].includes(r.phase) && r.pending === null && r.seat === pan.seat, "rescue resumes the original turn");
  assert.equal(player(losing, pan.id).hp, 1);
  assert.equal(player(losing, victim.id).hp, 1);
  assert.equal(facts(losing).length, 4, "rescue does not repeat HP loss");
  assert.deepEqual(ids(losing), losingInventory);
  const settled = await waitSettled(losing);
  assert.equal(settled.reserved, settled.sealed);
  assert.equal(settled.sealed, settled.acked);
  assert.equal(settled.s, settled.p);

});

registerProtectedRuntimeTest("FND-PORT-03F2A protected Axe of Insanity advances after unrescued self-loss", { timeout: 120_000 }, async () => {
  const { hands, readRoom, readPlayers, player, ids, waitSettled, act, waitRoom, ready, hit, facts } = protectedAxeFixture();
  // The same protected behavior with no rescue proves the self-loss, not a
  // kill by the original Attack target, and the actual next living turn.
  const defeated = await openPrivateChoiceGame("lü-bu", "pan-feng",
    { ...hands(["Attack", "Attack", "Attack", "Attack"]), 0: ["Peach", "Attack", "Attack", "Attack"] }, null, true);
  const defeatedInventory = ids(defeated), self = defeated.other, originalTarget = defeated.lord;
  const keep = new Map([[self.id, "Attack"]]);
  let finalAttack;
  for (let i = 0; i < 4; i++) {
    const previousEpoch = i === 0 ? -1 : readRoom(defeated).epoch;
    await ready(defeated, self.seat, previousEpoch, keep);
    finalAttack = await hit(defeated, self, originalTarget);
  }
  const dying = readRoom(defeated);
  assert.equal(dying.pending?.continuation?.mode, "DYING_PEACH");
  assert.equal(dying.pending?.targetId, self.id);
  const beforeEpoch = dying.epoch;
  const living = readPlayers(defeated).filter(p => p.alive && p.id !== self.id);
  const next = [...living].sort((a, b) => ((a.seat - self.seat + 4) % 4) - ((b.seat - self.seat + 4) % 4))[0];
  assert.ok(next);
  for (const id of dying.pending.priorityPlayerIds) {
    const actor = readPlayers(defeated).find(p => p.id === id);
    assert.ok(actor);
    await act("skip_rescue", defeated, actor, { windowId: dying.pending.windowId });
  }
  await waitRoom(defeated, r => r.phase === "draw" && r.pending === null
    && r.seat === next.seat && r.epoch === beforeEpoch + 1, "unrescued self-loss advances to the next living seat");
  await waitSettled(defeated);
  const view = await state(defeated.code, defeated.token, false, next.id);
  assert.equal(view.status, 200);
  const proof = view.data.publicPanFengDefeat;
  assert.ok(proof, "the acknowledged W12 result exposes its public-safe proof");
  assert.equal(proof.semantics, "PROVEN");
  assert.equal(proof.visibility, "PUBLIC");
  assert.equal(proof.sourceId, null);
  assert.equal(proof.defeatedPlayerId, self.id);
  assert.equal(proof.nextPlayerId, next.id);
  assert.equal(proof.nextSeat, next.seat);
  assert.equal(proof.turnEpoch, beforeEpoch);
  assert.equal(proof.nextTurnEpoch, beforeEpoch + 1);
  const control = privateChoiceControl(defeated);
  assert.equal(proof.schedulingRevision, control.s);
  assert.equal(proof.projectionRevision, control.p);
  const events = readRoom(defeated).log.flatMap(line => {
    if (typeof line !== "string" || !/^@(event|card):/.test(line)) return [];
    try { return [JSON.parse(line.slice(line.indexOf(":") + 1))]; } catch { return []; }
  });
  const event = id => events.filter(e => e.id === id);
  assert.equal(event(proof.rootEventId).length, 1);
  assert.equal(event(proof.rootEventId)[0].card.id, finalAttack.id);
  assert.equal(event(proof.rootEventId)[0].resolutionId, proof.rootResolutionId);
  assert.equal(event(proof.costEventId)[0].publicFact?.category, "SKILL_USED");
  assert.equal(event(proof.costEventId)[0].publicFact?.frameId, proof.frameId);
  assert.equal(event(proof.noRescueEventId)[0].message, "The Peach rescue window ended without a rescue.");
  assert.equal(event(proof.defeatEventId).length, 1);
  assert.match(event(proof.defeatEventId)[0].message, / receives no Peach and is defeated\.$/);
  assert.equal(player(defeated, self.id).alive, 0);
  assert.equal(facts(defeated).filter(f => f.committedOutcome?.changes?.[0]?.kind === "HP_LOST_TO_EFFECT").length, 4);
  assert.deepEqual(ids(defeated), defeatedInventory);
});

registerProtectedRuntimeTest("FND-PORT-02D2B protected Prodigal Healer pays a real Hand card and recovers a living target", { timeout: 120_000 }, async () => {
  const hands = Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, ["Attack", "Attack", "Dodge", "Peach"]]));
  const room = await openPrivateChoiceGame("hua-tuo", "guan-yu", hands, ["hua-tuo", "guan-yu", "zhao-yun", "lady-gan"]);
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'deck',json(deck_json),'discard',json(discard_json),'skills',json(skill_state_json),
    'log',json(log_json)) FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const players = () => JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'hp',hp,'alive',alive,
    'hand',json(hand_json),'judgement',json(judgement_json),'equipment',json(equipment_json)))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
  const player = id => players().find(p => p.id === id);
  const [healer, attacker, secondAttacker, lady] = players();
  const inventory = () => {
    const r = readRoom();
    return [...r.deck, ...r.discard, ...players().flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
      .map(c => c.id).sort();
  };
  const original = inventory();
  assert.equal(original.length, 108);
  assert.equal(new Set(original).size, 108);
  const waitRoom = async (predicate, label) => {
    const until = Date.now() + 15_000;
    let r;
    do {
      r = readRoom();
      if (predicate(r)) return r;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(`${label}: phase=${r?.phase}, pending=${r?.pending?.kind ?? "none"}`);
  };
  const waitSettled = async () => {
    const until = Date.now() + 15_000;
    let c;
    do {
      c = privateChoiceControl(room);
      if (c.s === c.p && c.reserved === c.sealed && c.sealed === c.acked) return c;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(`Prodigal Healer control did not settle: ${JSON.stringify(c)}`);
  };
  const act = async (action, actor, values = {}) => {
    await waitSettled();
    const result = await protectedRoomActAs(action, room, actor.id, values);
    if (action === "trigger" && result.status !== 200) {
      const categories = new Map([
        ["There is no active hero skill available now.", "route_prevalidation"],
        ["That hero skill is no longer available or its selection is stale.", "route_prevalidation"],
        ["That protected skill is unavailable.", "route_prevalidation"],
        ["That action is stale. The table has advanced to the next actor.", "route_prevalidation"],
        ["The turn changed before that action completed. Refreshing the table.", "revision"],
        ["The turn changed before that hero skill resolved.", "revision"],
        ["That protected skill is no longer available.", "builder_unavailable"],
        ["That protected skill could not be safely opened.", "writer_blocked"],
      ]);
      const current = readRoom();
      const causalJson = query(`SELECT COALESCE(causal_envelope_json,'') FROM rooms WHERE id=${quote(room.roomUuid)}`);
      const envelope = parseCausalEnvelope(causalJson);
      const last = JSON.parse(query(`SELECT json_object('kind',operation_kind,'state',state)
        FROM canonical_write_permit WHERE room_uuid=${quote(room.roomUuid)} ORDER BY sequence DESC LIMIT 1`) || "null");
      const phases = ["draw", "play", "play-struck", "response", "resolving", "discard", "dying", "finished"];
      const pendingKinds = ["trigger", "canonical_paid_checkpoint", "shared_response_window", "response", "turn_end_checkpoint"];
      const stages = ["SETTLEMENT", "SEQUENTIAL_CHOICE", "DYING", "RESPONSE", "DECLARATION", "TARGETING"];
      const permitKinds = ["f1.w05.play", "f1.w06.recovery", "f1.w04.transition", "f1.w13.turn_end",
        "f1.w13.handoff_advance", "f1.w11.damage", "f1.w13.discard_commit"];
      const states = ["registered", "committed", "no_effect", "sealed_uncommitted"];
      assert.fail(`Prodigal Healer diagnostic: ${JSON.stringify({
        status: result.status, category: categories.get(result.data?.error) ?? "other",
        phase: phases.includes(current.phase) ? current.phase : "other",
        pending: current.pending === null ? null : pendingKinds.includes(current.pending?.kind) ? current.pending.kind : "other",
        causal: { present: Boolean(causalJson), valid: Boolean(envelope),
          stage: envelope && stages.includes(envelope.checkpoint.stage) ? envelope.checkpoint.stage : null },
        control: privateChoiceControl(room),
        lastPermit: last ? { kind: permitKinds.includes(last.kind) ? last.kind : "other",
          state: states.includes(last.state) ? last.state : "other" } : null,
      })}`);
    }
    assert.equal(result.status, 200, `${action} protected Prodigal Healer`);
    return result;
  };
  const available = r => ["draw", "play", "play-struck"].includes(r.phase)
    || r.pending?.kind === "trigger" && r.pending.event === "turn_start";
  const ready = async (seat, afterEpoch = -1) => {
    for (let i = 0; i < 16; i++) {
      const r = await waitRoom(available, "turn becomes available");
      const actor = players().find(p => p.seat === r.seat);
      assert.ok(actor);
      if (r.pending?.kind === "trigger") {
        assert.equal(r.pending.actorId, actor.id);
        await act("decline_trigger", actor);
        continue;
      }
      if (r.phase === "draw") await act("draw", actor);
      const current = await waitRoom(r => ["play", "play-struck"].includes(r.phase) && r.pending === null, "draw finishes");
      if (current.seat === seat && current.epoch > afterEpoch) return;
      await act("end_turn", actor);
      const after = await waitRoom(r => r.phase === "discard" || r.epoch > current.epoch && available(r), "turn ends");
      if (after.phase === "discard") {
        const p = player(actor.id), excess = p.hand.length - p.hp;
        assert.ok(excess > 0);
        const ordered = [...p.hand].sort((a, b) => Number(a.kind === "Attack") - Number(b.kind === "Attack"));
        await act("discard_cards", actor, { cardIds: ordered.slice(0, excess).map(c => c.id) });
        await waitRoom(r => r.epoch > current.epoch && available(r), "discard handoff");
      }
    }
    assert.fail("The requested living turn was not reached.");
  };
  const hit = async (source, target) => {
    const attack = player(source.id).hand.find(c => c.kind === "Attack");
    assert.ok(attack, "a real Attack is available");
    const hp = player(target.id).hp;
    await act("play_card", source, { cardId: attack.id, targetId: target.id });
    await act("decline_response", target);
    assert.equal(player(target.id).hp, hp - 1);
    await waitSettled();
  };
  await ready(attacker.seat);
  await hit(attacker, healer);
  await ready(secondAttacker.seat);
  await hit(secondAttacker, lady);
  await ready(healer.seat);
  const heal = async target => {
    const before = await waitSettled(), payer = player(healer.id), recipient = player(target.id);
    const cost = payer.hand[0];
    assert.ok(cost && recipient.alive && recipient.hp > 0, "a real cost and living recipient exist");
    const view = (await state(room.code, room.token, false, healer.id)).data;
    const option = view.currentAction.triggerOptions.find(o => o.effectId === "hua_tuo_prodigal_healer");
    assert.ok(option?.selection.targetIds.includes(target.id));
    await act("trigger", healer, { providerId: "hua_tuo_prodigal_healer", cardIds: [cost.id], targetId: target.id });
    if (target.id === lady.id) {
      await waitRoom(r => r.pending?.kind === "trigger" && r.pending.event === "hp_recovered", "Prudence opens");
      const owner = (await state(room.code, room.token, false, lady.id)).data;
      assert.equal(owner.currentAction.triggerEvent, "hp_recovered");
      assert.equal(owner.currentAction.triggerOptions[0].effectId, "lady_gan_prudence");
      const observer = (await state(room.code, room.token, false, healer.id)).data;
      assert.equal(observer.currentAction.triggerOptions?.some(o => o.effectId === "lady_gan_prudence") ?? false, false);
      await act("decline_trigger", lady);
    }
    await waitRoom(r => ["play", "play-struck"].includes(r.phase) && r.pending === null
      && r.seat === healer.seat && r.skills.prodigalHealerUsed === true, "original Play resumes");
    const after = await waitSettled(), increment = target.id === lady.id ? 4 : 2;
    assert.deepEqual(Object.keys(before).map(k => after[k] - before[k]), Array(5).fill(increment), "all protected steps are acknowledged");
    assert.equal(player(target.id).hp, recipient.hp + 1);
    assert.equal(player(healer.id).hand.filter(c => c.id === cost.id).length, 0);
    assert.equal(readRoom().discard.filter(c => c.id === cost.id).length, 1);
    const facts = readRoom().log.filter(line => line.startsWith("@event:")).map(line => JSON.parse(line.slice(7)).publicFact)
      .filter(f => f?.label === "Prodigal Healer");
    assert.equal(facts.length, target.id === lady.id ? 2 : 1);
    assert.deepEqual(facts.at(-1).committedOutcome.changes.map(c => [c.kind, c.playerId, c.amount]),
      [["CARD_DISCARDED", healer.id, 1], ["HP_RECOVERED", target.id, 1]]);
    const replay = await protectedRoomActAs("trigger", room, healer.id,
      { providerId: "hua_tuo_prodigal_healer", cardIds: [cost.id], targetId: target.id });
    assert.equal(replay.status, 409, "the skill cannot be paid twice in one Play Phase");
    assert.deepEqual(privateChoiceControl(room), after);
    assert.deepEqual(inventory(), original, "every physical card remains unique and conserved");
  };
  await heal(healer);
  const epoch = readRoom().epoch;
  await ready(healer.seat, epoch);
  await heal(lady);
});

registerProtectedRuntimeTest("FND-PORT-03F2A protected Legacy distributes actual cards after damage and resumes Play", { timeout: 90_000 }, async () => {
  const room = await openPrivateChoiceGame("cao-cao", "guo-jia");
  const readPlayer = id => JSON.parse(query(`SELECT json_object('hp',hp,'hand',json(hand_json)) FROM players WHERE id=${quote(id)}`));
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'deck',json(deck_json))
    FROM rooms WHERE id=${quote(room.roomUuid)}`));
  assert.equal((await protectedRoomActAs("draw", room, room.lord.id)).status, 200);
  const attack = readPlayer(room.lord.id).hand.find(card => card.kind === "Attack");
  assert.ok(attack);
  assert.equal((await protectedRoomActAs("play_card", room, room.lord.id, { cardId: attack.id, targetId: room.other.id })).status, 200);
  const hp = readPlayer(room.other.id).hp;
  const before = privateChoiceControl(room);
  assert.equal((await protectedRoomActAs("decline_response", room, room.other.id)).status, 200);
  assert.equal(readPlayer(room.other.id).hp, hp - 1);
  const damaged = privateChoiceControl(room);
  assert.ok(Object.keys(before).every(key => damaged[key] === before[key] + 1));
  const top = readRoom().deck.slice(0, 2).map(card => card.id);
  assert.equal((await protectedRoomActAs("trigger", room, room.other.id, { providerId: "guo_jia_legacy" })).status, 200);
  const view = (await state(room.code, room.token, false, room.other.id)).data;
  const pending = JSON.parse(readRoom().pending);
  assert.equal(pending.kind, "card_distribution");
  assert.deepEqual(pending.cards.map(card => card.id), top);
  assert.equal((await state(room.code, room.token, false, room.lord.id)).data.currentAction?.cardDistribution?.cards?.length ?? 0, 0);
  const bad = await protectedRoomActAs("trigger", room, room.other.id, { providerId: "private_card_distribution",
    assignments: [{ cardId: top[0], recipientId: room.lord.id }, { cardId: top[0], recipientId: room.other.id }] });
  assert.equal(bad.status, 409);
  const hands = [readPlayer(room.lord.id).hand.length, readPlayer(room.other.id).hand.length];
  const result = await protectedRoomActAs("trigger", room, room.other.id, { providerId: "private_card_distribution",
    assignments: [{ cardId: top[0], recipientId: room.lord.id }, { cardId: top[1], recipientId: room.other.id }] });
  assert.equal(result.status, 200);
  assert.ok(view.currentAction);
  assert.ok(readRoom().phase.startsWith("play"));
  assert.equal(readPlayer(room.other.id).hp, hp - 1);
  assert.deepEqual([readPlayer(room.lord.id).hand.length, readPlayer(room.other.id).hand.length], hands.map(n => n + 1));
  assert.equal(readPlayer(room.lord.id).hand.filter(card => card.id === top[0]).length, 1);
  assert.equal(readPlayer(room.other.id).hand.filter(card => card.id === top[1]).length, 1);
  const final = privateChoiceControl(room);
  assert.ok(Object.keys(before).every(key => final[key] === before[key] + 3));
});

registerProtectedRuntimeTest("FND-PORT-03F2B protected Stargazing orders the actual private deck and resumes Draw", { timeout: 90_000 }, async () => {
  const room = await openPrivateChoiceGame("zhuge-liang", null);
  const before = privateChoiceControl(room);
  const opened = await protectedRoomActAs("trigger", room, room.lord.id, { providerId: "zhuge_liang_stargazing" });
  assert.equal(opened.status, 200, "the legal Stargazing choice opens");
  const after = privateChoiceControl(room);
  assert.ok(Object.keys(before).every(key => after[key] === before[key] + 1), "opening commits and acknowledges one revision");
  const actor = (await state(room.code, room.token, false, room.lord.id)).data;
  assert.equal(actor.currentAction.kind, "deck_reorder");
  const cards = actor.currentAction.deckReorder.cards;
  assert.equal(cards.length, 4);
  const other = JSON.parse(query(`SELECT json_object('id',id) FROM players WHERE room_id=${quote(room.roomUuid)} AND seat >= 0 AND id<>${quote(room.lord.id)} LIMIT 1`));
  const observer = (await state(room.code, room.token, false, other.id)).data;
  assert.equal(Boolean(observer.currentAction?.deckReorder), false);
  const ids = cards.map(card => card.id);
  const invalid = await protectedRoomActAs("trigger", room, room.lord.id, { providerId: "private_deck_reorder", topCardIds: [ids[0], ids[0]], bottomCardIds: ids.slice(2) });
  assert.equal(invalid.status, 409);
  const done = await protectedRoomActAs("trigger", room, room.lord.id, { providerId: "private_deck_reorder", topCardIds: [ids[1], ids[0]], bottomCardIds: ids.slice(2) });
  assert.equal(done.status, 200);
  assert.equal(query(`SELECT phase FROM rooms WHERE id=${quote(room.roomUuid)}`), "draw");
  const deck = JSON.parse(query(`SELECT deck_json FROM rooms WHERE id=${quote(room.roomUuid)}`));
  assert.deepEqual(deck.slice(0, 2).map(card => card.id), [ids[1], ids[0]]);
  assert.deepEqual(deck.slice(-2).map(card => card.id), ids.slice(2));
  const final = privateChoiceControl(room);
  assert.ok(Object.keys(after).every(key => final[key] === after[key] + 1), "ordering commits and acknowledges one revision");
});

registerProtectedRuntimeTest("FND-PORT-02D2B protected Lust settles real ordered Duel responses", { timeout: 90_000 }, async () => {
  const hands = Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, ["Dismantle", "Steal", "Attack", "Attack"]]));
  const room = await openPrivateChoiceGame(lustFixtureHeroes.owner, lustFixtureHeroes.first, hands, null, false,
    [lustFixtureHeroes.second, lustFixtureHeroes.fourth]);
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'deck',json(deck_json),'discard',json(discard_json),'skills',json(skill_state_json))
    FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const players = () => JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'hp',hp,'alive',alive,
    'hand',json(hand_json),'judgement',json(judgement_json),'equipment',json(equipment_json)))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
  const player = id => players().find(p => p.id === id);
  const other = players().filter(p => p.id !== room.lord.id);
  const first = other.find(p => p.id === room.other.id);
  const [second, fourth] = other.filter(p => p.id !== room.other.id);
  assert.ok(first && second && fourth);
  const act = async (action, id, values = {}) => {
    const result = await protectedRoomActAs(action, room, id, values);
    assert.equal(result.status, 200, `${action} protected Lust: ${result.data?.error ?? "ok"}`);
    return result;
  };
  await act("draw", room.lord.id);
  const selectedHeroes = JSON.parse(query(`SELECT json_group_array(hero) FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0`));
  assert.deepEqual([...selectedHeroes].sort(), Object.values(lustFixtureHeroes).sort(), "the real hero choices match the Lust fixture");
  const inventory = () => {
    const r = readRoom();
    return [...r.deck, ...r.discard, ...players().flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
      .map(c => c.id).sort();
  };
  const original = inventory();
  assert.equal(original.length, 108);
  assert.equal(new Set(original).size, 108);
  // Legally remove Zhuge Liang's two non-Attack cards before Lust. His second
  // response then spends the last Hand card without retargeting the open Duel.
  for (const kind of ["Dismantle", "Steal"]) {
    const root = player(room.lord.id).hand.find(c => c.kind === kind);
    assert.ok(root);
    await act("play_card", room.lord.id, { cardId: root.id, targetId: first.id });
    const window = readRoom().pending;
    assert.equal(window?.kind, "negation_window");
    for (const id of window.seatOrderPlayerIds) await act("decline_response", id, { windowId: window.windowId });
    const until = Date.now() + 15_000;
    while (readRoom().pending?.kind === "negation_window" && Date.now() < until)
      await new Promise(resolve => setTimeout(resolve, 75));
    assert.equal(readRoom().pending?.kind, "target_card");
    const index = player(first.id).hand.findIndex(c => c.kind === kind);
    assert.ok(index >= 0);
    await act("choose_target_card", room.lord.id, { targetCardZone: "hand", targetCardIndex: index });
  }
  const attacks = player(first.id).hand;
  assert.equal(attacks.length, 2);
  assert.ok(attacks.every(c => c.kind === "Attack"));
  const cost = player(room.lord.id).hand.find(c => c.kind === "Attack");
  const reply = player(second.id).hand.find(c => c.kind === "Attack");
  assert.ok(cost && reply);
  const settled = async () => {
    const until = Date.now() + 15_000;
    let c;
    do {
      c = privateChoiceControl(room);
      if (c.s === c.p && c.reserved === c.sealed && c.sealed === c.acked) return c;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(`Lust watermarks did not settle: ${JSON.stringify(c)}`);
  };
  const before = await settled();
  const start = await act("trigger", room.lord.id, { providerId: "diao_chan_lust", cardIds: [cost.id], targetIds: [first.id, second.id] });
  assert.equal(readRoom().pending.actorId, first.id);
  const firstHp = player(first.id).hp, secondHp = player(second.id).hp;
  await act("respond", first.id, { providerId: "card", cardId: attacks[0].id });
  assert.equal(readRoom().pending.actorId, second.id);
  assert.equal(readRoom().pending.continuation.attackResponseCount, 1);
  await act("respond", second.id, { providerId: "card", cardId: reply.id });
  assert.equal(readRoom().pending.actorId, first.id);
  await act("respond", first.id, { providerId: "card", cardId: attacks[1].id });
  assert.equal(player(first.id).hand.length, 0, "Zhuge Liang has activated Empty Fortress after paying his last Attack");
  assert.equal(readRoom().pending.actorId, second.id);
  const done = await act("decline_response", second.id);
  const after = await settled(), current = readRoom();
  assert.equal(current.phase, "play");
  assert.equal(current.pending, null);
  assert.equal(current.skills.lustUsed, true);
  assert.equal(player(first.id).hp, firstHp);
  assert.equal(player(second.id).hp, secondHp - 1);
  assert.equal(current.discard.filter(c => c.id === cost.id).length, 1);
  for (const attack of [...attacks, reply]) assert.equal(current.discard.filter(c => c.id === attack.id).length, 1);
  for (const key of ["s", "p", "reserved", "sealed", "acked"]) assert.equal(after[key], before[key] + 5, `exact Lust ${key}`);
  const activation = start.data.room.presentationSnapshot.diaoChanSkillNotices.find(n => n.notice === "ACTIVATION");
  const result = done.data.room.presentationSnapshot.diaoChanSkillNotices.find(n => n.notice === "DUEL_RESULT");
  assert.ok(activation && result);
  assert.equal(result.rootEventId, activation.eventId);
  assert.equal(result.failedPlayerId, second.id);
  assert.equal(result.damageSourceId, first.id);
  assert.equal(result.responseCount, 3);
  assert.deepEqual(inventory(), original);
  const replay = await protectedRoomActAs("decline_response", room, second.id);
  assert.ok(replay.status >= 400);
  assert.deepEqual(await settled(), after, "stale response cannot commit again");
  const observer = await state(room.code, room.token, false, fourth.id);
  assert.equal(observer.status, 200);
  assert.deepEqual(observer.data.presentationSnapshot.diaoChanSkillNotices, done.data.room.presentationSnapshot.diaoChanSkillNotices);
});

registerProtectedRuntimeTest("FND-PORT-02D2B protected Liu Bei Rende transfers real cards and recovers once", { timeout: 90_000 }, async () => {
  const hands = Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, ["Attack", "Dodge", "Peach", "Attack"]]));
  const room = await openPrivateChoiceGame("guan-yu", "liu-bei", hands);
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'skill',json(skill_state_json),'deck',json(deck_json),'discard',json(discard_json))
    FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const readPlayers = () => JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'hp',hp,'max',max_hp,
    'hand',json(hand_json),'judgement',json(judgement_json),'equipment',json(equipment_json)))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
  const player = id => readPlayers().find(p => p.id === id);
  const source = player(room.other.id), target = player(room.lord.id);
  const observer = readPlayers().find(p => p.id !== source.id && p.id !== target.id);
  assert.ok(source && target && observer);
  const inventory = () => {
    const r = readRoom();
    return [...r.deck, ...r.discard, ...readPlayers().flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
      .map(c => c.id).sort();
  };
  const initial = inventory();
  assert.equal(initial.length, 108);
  assert.equal(new Set(initial).size, 108);
  const act = async (action, id, values = {}) => {
    const result = await protectedRoomActAs(action, room, id, values);
    assert.equal(result.status, 200, `${action} protected Benevolence`);
    return result;
  };
  await act("draw", target.id);
  const attack = player(target.id).hand.find(c => c.kind === "Attack");
  assert.ok(attack);
  await act("play_card", target.id, { cardId: attack.id, targetId: source.id });
  await act("decline_response", source.id);
  const injuredHp = player(source.id).hp;
  assert.equal(injuredHp, source.hp - 1);
  await act("end_turn", target.id);
  const until = Date.now() + 15_000;
  while (!(readRoom().phase === "draw" && readRoom().seat === source.seat) && Date.now() < until)
    await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(readRoom().phase, "draw");
  assert.equal(readRoom().seat, source.seat);
  await act("draw", source.id);
  const beforeHand = player(source.id).hand;
  assert.ok(beforeHand.length >= 3);
  const give = async (card, expectedHp, expectedGiven) => {
    const before = privateChoiceControl(room);
    const sourceHand = player(source.id).hand.map(c => c.id);
    const targetHand = player(target.id).hand.map(c => c.id);
    await act("trigger", source.id, { providerId: "liu_bei_rende", targetId: target.id, cardIds: [card.id] });
    assert.equal(player(source.id).hp, expectedHp);
    assert.deepEqual(player(source.id).hand.map(c => c.id), sourceHand.filter(id => id !== card.id));
    assert.deepEqual(player(target.id).hand.map(c => c.id), [...targetHand, card.id]);
    assert.equal(readRoom().skill.rendeGiven, expectedGiven);
    assert.equal(Boolean(readRoom().skill.rendeRecovered), expectedGiven >= 2);
    assert.ok(readRoom().phase.startsWith("play") && readRoom().pending === null);
    const after = privateChoiceControl(room);
    assert.ok(Object.keys(before).every(k => after[k] === before[k] + 1), "one complete protected receipt per gift");
    const targetView = (await state(room.code, room.token, false, target.id)).data;
    const sourceView = (await state(room.code, room.token, false, source.id)).data;
    const observerView = (await state(room.code, room.token, false, observer.id)).data;
    const arrivals = targetView.timeline.filter(e => e.privateHandTransfer?.cardId === card.id && e.privateHandTransfer?.sourceZone === "hand");
    assert.equal(arrivals.length, 1);
    assert.equal(arrivals[0].privateHandTransfer.recipientId, target.id);
    assert.equal(arrivals[0].privateHandTransfer.sourcePlayerId, source.id);
    for (const view of [sourceView, observerView])
      assert.equal(view.timeline.some(e => e.privateHandTransfer?.cardId === card.id && e.privateHandTransfer?.sourceZone === "hand"), false);
    const root = targetView.timeline.find(e => e.id === arrivals[0].privateHandTransfer.rootEventId);
    assert.ok(root?.publicFact?.committedOutcome?.changes?.some(c => c.kind === "CARD_TRANSFERRED"
      && c.fromPlayerId === source.id && c.toPlayerId === target.id && c.amount === 1));
    assert.equal(JSON.stringify(root.publicFact).includes(card.id), false);
    assert.deepEqual(inventory(), initial);
  };
  await give(beforeHand[0], injuredHp, 1);
  await give(beforeHand[1], injuredHp + 1, 2);
  await give(beforeHand[2], injuredHp + 1, 3);
  const settled = privateChoiceControl(room);
  const replay = await protectedRoomActAs("trigger", room, source.id,
    { providerId: "liu_bei_rende", targetId: target.id, cardIds: [beforeHand[0].id] });
  assert.equal(replay.status, 409);
  assert.deepEqual(privateChoiceControl(room), settled);
  assert.deepEqual(inventory(), initial);
});

registerProtectedRuntimeTest("FND-PORT-02D2B protected Sun Shangxiang Betrothment pays two cards and recovers both", { timeout: 90_000 }, async () => {
  const hands = Object.fromEntries(Array.from({ length: 4 }, (_, seat) => [seat, ["Attack", "Dodge", "Peach"]]));
  const room = await openPrivateChoiceGame("guan-yu", "sun-shangxiang", hands);
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'skill',json(skill_state_json),'deck',json(deck_json),'discard',json(discard_json))
    FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const players = () => JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'hp',hp,'max',max_hp,
    'hand',json(hand_json),'judgement',json(judgement_json),'equipment',json(equipment_json)))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
  const player = id => players().find(p => p.id === id);
  const source = player(room.other.id), target = player(room.lord.id);
  const observer = players().find(p => p.id !== source.id && p.id !== target.id);
  assert.ok(source && target && observer);
  const inventory = () => {
    const r = readRoom();
    return [...r.deck, ...r.discard, ...players().flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
      .map(c => c.id).sort();
  };
  const initial = inventory();
  assert.equal(initial.length, 108);
  assert.equal(new Set(initial).size, 108);
  const act = async (action, actor, values = {}) => {
    const result = await protectedRoomActAs(action, room, actor, values);
    assert.equal(result.status, 200, `${action} protected Betrothment fixture`);
    return result;
  };
  const attack = async (actor, victim) => {
    const card = player(actor).hand.find(c => c.kind === "Attack");
    assert.ok(card);
    await act("play_card", actor, { cardId: card.id, targetId: victim });
    await act("decline_response", victim);
  };
  await act("draw", target.id);
  await attack(target.id, source.id);
  await act("end_turn", target.id);
  const turnDeadline = Date.now() + 15_000;
  while (!(readRoom().phase === "draw" && readRoom().seat === source.seat) && Date.now() < turnDeadline)
    await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(readRoom().phase, "draw");
  assert.equal(readRoom().seat, source.seat);
  await act("draw", source.id);
  await attack(source.id, target.id);
  const sourceBefore = player(source.id), targetBefore = player(target.id);
  assert.equal(sourceBefore.hp, source.hp - 1);
  assert.equal(targetBefore.hp, target.hp - 1);
  const cost = sourceBefore.hand.slice(0, 2);
  assert.equal(cost.length, 2);
  const cardIds = cost.map(c => c.id);
  const before = privateChoiceControl(room);
  const invalid = await protectedRoomActAs("trigger", room, source.id,
    { providerId: "sun_shangxiang_betrothment", targetId: target.id, cardIds: [cardIds[0], cardIds[0]] });
  assert.equal(invalid.status, 409);
  assert.deepEqual(privateChoiceControl(room), before);
  await act("trigger", source.id, { providerId: "sun_shangxiang_betrothment", targetId: target.id, cardIds });
  const deadline = Date.now() + 15_000;
  let after;
  do {
    after = privateChoiceControl(room);
    if (readRoom().phase === "play-struck" && readRoom().pending === null && Object.keys(before).every(k => after[k] === before[k] + 2)) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  assert.equal(readRoom().phase, "play-struck");
  assert.equal(readRoom().pending, null);
  assert.equal(readRoom().skill.betrothmentUsed, true);
  assert.equal(player(source.id).hp, sourceBefore.hp + 1);
  assert.equal(player(target.id).hp, targetBefore.hp + 1);
  assert.deepEqual(player(source.id).hand.map(c => c.id), sourceBefore.hand.slice(2).map(c => c.id));
  assert.deepEqual(readRoom().discard.slice(-2).map(c => c.id), cardIds);
  assert.ok(Object.keys(before).every(k => after[k] === before[k] + 2), "W05 payment and W06 recovery each fully ACK once");
  assert.deepEqual(inventory(), initial);
  const view = (await state(room.code, room.token, false, observer.id)).data;
  const paid = view.timeline.find(e => e.publicCardEffects?.some(f => f.effectId === "sun_shangxiang_betrothment"));
  assert.ok(paid);
  assert.deepEqual(paid.publicCardEffects[0].materials.map(m => m.cardId), cardIds);
  const outcome = view.timeline.find(e => e.publicFact?.rootEventId === paid.id
    && e.publicFact?.committedOutcome?.changes?.some(c => c.kind === "HP_RECOVERED" && c.playerId === target.id));
  assert.ok(outcome);
  assert.ok(outcome.publicFact.committedOutcome.changes.some(c => c.kind === "HP_RECOVERED" && c.playerId === source.id));
  for (const card of player(source.id).hand) assert.equal(JSON.stringify(view.timeline).includes(card.id), false);
  const settled = privateChoiceControl(room);
  const replay = await protectedRoomActAs("trigger", room, source.id,
    { providerId: "sun_shangxiang_betrothment", targetId: target.id, cardIds });
  assert.equal(replay.status, 409);
  assert.deepEqual(privateChoiceControl(room), settled);
  assert.deepEqual(inventory(), initial);
});
registerProtectedRuntimeTest("FND-PORT-02D2B protected Sun Quan Equilibrium pays real Hand and Equipment and draws equally", { timeout: 120_000 }, async () => {
  const weapons = ["ZhugeCrossbow", "BlueSteelSword", "YinYangSwords", "FrostSword"];
  const hands = Object.fromEntries(weapons.map((weapon, seat) => [seat, [weapon, "Attack", "Dodge", "Peach"]]));
  const otherHeroes = ["guan-yu", "zhao-yun", "cao-cao", "liu-bei"];
  const room = await openPrivateChoiceGame("sun-quan", "guan-yu", hands,
    player => player.role === "Lord" ? "sun-quan" : otherHeroes[player.seat]);
  const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'skills',json(skill_state_json),'deck',json(deck_json),'discard',json(discard_json),
    'log',json(log_json)) FROM rooms WHERE id=${quote(room.roomUuid)}`));
  const players = () => JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'hp',hp,'alive',alive,
    'hand',json(hand_json),'judgement',json(judgement_json),'equipment',json(equipment_json)))
    FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
  const player = id => players().find(p => p.id === id);
  const source = player(room.lord.id), observer = players().find(p => p.id !== source.id);
  assert.ok(source && observer);
  const inventory = () => {
    const r = readRoom();
    return [...r.deck, ...r.discard, ...players().flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
      .map(c => c.id).sort();
  };
  const initial = inventory();
  assert.equal(initial.length, 108);
  assert.equal(new Set(initial).size, 108);
  const waitSettled = async () => {
    const until = Date.now() + 15_000;
    let control;
    do {
      control = privateChoiceControl(room);
      if (control.s === control.p && control.reserved === control.sealed && control.sealed === control.acked) return control;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(`Equilibrium control did not settle: ${JSON.stringify(control)}`);
  };
  const waitRoom = async (predicate, label) => {
    const until = Date.now() + 15_000;
    let r;
    do {
      r = readRoom();
      if (predicate(r)) return r;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail(`${label}: phase=${r?.phase}, pending=${r?.pending?.kind ?? "none"}`);
  };
  const act = async (action, actor, values = {}) => {
    await waitSettled();
    const result = await protectedRoomActAs(action, room, actor.id, values);
    const category = ({
      "That protected skill is unavailable.": "unavailable",
      "The turn changed before that hero skill resolved.": "revision",
      "That protected skill is no longer available.": "plan_unavailable",
      "That protected skill could not be safely committed.": "commit_blocked",
      "That hero skill is no longer available or its selection is stale.": "selection",
    })[result.data?.error] ?? "other";
    assert.equal(result.status, 200, `${action} protected Equilibrium: ${category}`);
    return result;
  };
  assert.equal(readRoom().seat, source.seat);
  await act("draw", source);
  const weapon = player(source.id).hand.find(c => c.kind === weapons[source.seat]);
  assert.ok(weapon);
  await act("play_card", source, { cardId: weapon.id });
  assert.equal(player(source.id).equipment.weapon?.id, weapon.id);
  const before = await waitSettled(), pre = readRoom(), held = player(source.id).hand;
  const cost = held.find(c => c.kind === "Dodge");
  assert.ok(cost && pre.deck.length >= 2);
  const drawn = pre.deck.slice(0, 2);
  const owner = (await state(room.code, room.token, false, source.id)).data;
  const option = owner.currentAction.triggerOptions.find(o => o.effectId === "sun_quan_zhiheng");
  assert.ok(option?.selection.eligibleCardIds.includes(cost.id) && option.selection.eligibleCardIds.includes(weapon.id));
  await act("trigger", source, { providerId: "sun_quan_zhiheng", cardIds: [cost.id, weapon.id] });
  const after = await waitSettled(), post = readRoom(), result = player(source.id);
  assert.deepEqual(Object.keys(before).map(k => after[k] - before[k]), Array(5).fill(1), "one acknowledged W05");
  assert.equal(post.phase, pre.phase);
  assert.equal(post.pending, null);
  assert.equal(post.skills.zhihengUsed, true);
  assert.deepEqual(result.hand.map(c => c.id), [...held.filter(c => c.id !== cost.id), ...drawn].map(c => c.id));
  assert.deepEqual(result.equipment, {});
  assert.deepEqual(post.discard.map(c => c.id), [...pre.discard, cost, weapon].map(c => c.id));
  assert.deepEqual(post.deck.map(c => c.id), pre.deck.slice(2).map(c => c.id));
  const facts = post.log.filter(line => line.startsWith("@event:")).map(line => JSON.parse(line.slice(7)).publicFact)
    .filter(f => f?.label === "Equilibrium");
  assert.equal(facts.length, 1);
  assert.deepEqual(facts[0].committedOutcome.changes.map(c => [c.kind, c.fromZone, c.amount]),
    [["CARD_DISCARDED", "HAND", 1], ["CARD_DISCARDED", "EQUIPMENT", 1], ["CARD_DRAWN", "DECK", 2]]);
  const privateView = (await state(room.code, room.token, false, source.id)).data;
  const publicView = (await state(room.code, room.token, false, observer.id)).data;
  for (const card of drawn) {
    assert.ok(privateView.myHand.some(c => c.id === card.id));
    assert.equal(JSON.stringify(publicView.presentationSnapshot).includes(card.id), false);
    assert.equal(publicView.myHand.some(c => c.id === card.id), false);
  }
  assert.equal(privateView.currentAction.triggerOptions?.some(o => o.effectId === "sun_quan_zhiheng") ?? false, false);
  const replay = await protectedRoomActAs("trigger", room, source.id,
    { providerId: "sun_quan_zhiheng", cardIds: [cost.id, weapon.id] });
  assert.equal(replay.status, 409);
  assert.deepEqual(privateChoiceControl(room), after);
  assert.deepEqual(inventory(), initial);
  // Complete real turns, including required discards, before checking the next Play.
  const epoch = post.epoch;
  for (let i = 0; i < 4; i++) {
    const current = readRoom(), actor = players().find(p => p.seat === current.seat);
    assert.ok(actor && ["play", "play-struck"].includes(current.phase));
    await act("end_turn", actor);
    const next = await waitRoom(r => r.phase === "discard" || r.epoch > current.epoch && r.phase === "draw", "turn handoff");
    if (next.phase === "discard") {
      const p = player(actor.id), count = p.hand.length - p.hp;
      assert.ok(count > 0);
      await act("discard_cards", actor, { cardIds: p.hand.slice(0, count).map(c => c.id) });
      await waitRoom(r => r.epoch > current.epoch && r.phase === "draw", "discard handoff");
    }
    const turn = readRoom(), active = players().find(p => p.seat === turn.seat);
    assert.ok(active);
    await act("draw", active);
    if (active.id === source.id) break;
  }
  const resumed = readRoom();
  assert.ok(resumed.epoch > epoch && resumed.seat === source.seat && resumed.phase === "play");
  assert.notEqual(resumed.skills.zhihengUsed, true);
  const nextView = (await state(room.code, room.token, false, source.id)).data;
  assert.ok(nextView.currentAction.triggerOptions.some(o => o.effectId === "sun_quan_zhiheng"));
  assert.deepEqual(inventory(), initial);
});

async function exerciseLethalDauntless(paidDiscard) {
  for (const rescue of [true, false]) {
    let room, roster;
    // Deal real roles; the opening physical cards are bound to seats.
    for (let attempt = 0; attempt < 48; attempt++) {
      const created = await protectedRoomPost("create-protected-lobby", { hostName: "Lethal Dauntless" }, { localCanonical: true });
      assert.equal(created.status, 201);
      room = { code: created.data.room.code, token: created.data.token,
        roomUuid: query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`) };
      assert.equal((await protectedRoomPost("add_test_players", { code: room.code, token: room.token, count: 3, name: "Dauntless" })).status, 200);
      assert.equal((await protectedRoomPost("enable_test_room", { code: room.code, token: room.token })).status, 200);
      const handsBySeat = {
        0: ["ZhugeCrossbow", "Attack", "Attack", "Dismantle"],
        1: ["Dismantle", "Dismantle", "Dismantle", "Dodge"],
        2: ["Lightning", "Overindulgence", "YellowHoofedFlyingLightning", "Duel"],
        3: ["Dodge", "Dodge", "Peach", "Peach"],
      };
      assert.equal((await protectedRoomPost("configure_test_hands", { code: room.code, token: room.token,
        presetId: "custom", handsBySeat, expectedRevision: 0 })).status, 200);
      assert.equal((await protectedRoomPost("start", { code: room.code, token: room.token })).status, 200);
      roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role))
        FROM (SELECT * FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 ORDER BY seat)`));
      if (roster[0].role === "Lord" && (!paidDiscard || roster[1].role !== "Rebel")) break;
    }
    assert.equal(roster[0].role, "Lord", "the physical opening belongs to the Lord");
    if (paidDiscard) assert.notEqual(roster[1].role, "Rebel", "the paid handoff excludes an unsupported Rebel reward");
    const [lord, ending, next, yue] = roster;
    const heroes = ["zhao-yun", "sun-shangxiang", "guan-yu", "yue-jin"];
    while (query(`SELECT status FROM rooms WHERE id=${quote(room.roomUuid)}`) === "heroes") {
      const selector = JSON.parse(query(`SELECT json_object('id',id,'seat',seat,'options',json(hero_options_json))
        FROM players WHERE room_id=${quote(room.roomUuid)} AND seat>=0 AND hero IS NULL
        ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat LIMIT 1`));
      assert.ok(selector.options.some(hero => hero.id === heroes[selector.seat]), "the requested hero is offered");
      assert.equal((await protectedRoomActAs("choose_hero", room, selector.id, { heroId: heroes[selector.seat] })).status, 200);
    }
    const readRoom = () => JSON.parse(query(`SELECT json_object('phase',phase,'status',status,'seat',turn_seat,'epoch',turn_epoch,
      'pending',json(pending_json),'deck',json(deck_json),'discard',json(discard_json)) FROM rooms WHERE id=${quote(room.roomUuid)}`));
    const player = id => JSON.parse(query(`SELECT json_object('hp',hp,'alive',alive,'hand',json(hand_json),
      'equipment',json(equipment_json)) FROM players WHERE id=${quote(id)}`));
    const physical = () => {
      const r = readRoom();
      const zones = JSON.parse(query(`SELECT json_group_array(json_object('hand',json(hand_json),
        'judgement',json(judgement_json),'equipment',json(equipment_json))) FROM players WHERE room_id=${quote(room.roomUuid)}`));
      const ids = [...r.deck, ...r.discard, ...zones.flatMap(p => [...p.hand, ...p.judgement, ...Object.values(p.equipment).filter(Boolean)])]
        .map(c => c.id).sort();
      assert.equal(new Set(ids).size, 108, "each Standard card occupies exactly one zone");
      return ids;
    };
    const waitFor = async (predicate, label) => {
      const until = Date.now() + 15_000;
      let r;
      do {
        r = readRoom();
        if (predicate(r)) return r;
        await new Promise(resolve => setTimeout(resolve, 50));
      } while (Date.now() < until);
      assert.fail(`${label}: phase=${r?.phase}, pending=${r?.pending?.kind ?? "none"}`);
    };
    const act = async (action, actor, values = {}) => {
      const result = await protectedRoomActAs(action, room, actor.id, values);
      assert.equal(result.status, 200, `protected ${action}`);
    };
    const card = (actor, kind) => {
      const found = player(actor.id).hand.find(c => c.kind === kind);
      assert.ok(found, `the real hand contains ${kind}`);
      return found;
    };
    const dismantle = async (actor, target, zone, select) => {
      await act("play_card", actor, { cardId: card(actor, "Dismantle").id, targetId: target.id });
      await waitFor(r => r.pending?.kind === "negation_window", "real Dismantle Negation");
      for (const voter of roster) await act("decline_response", voter);
      await waitFor(r => r.pending?.kind === "target_card", "real Dismantle choice");
      const selection = zone === "hand" ? { targetCardZone: "hand", targetCardIndex: select(player(target.id).hand) }
        : { targetCardZone: "equipment", targetCardId: select };
      await act("choose_target_card", actor, selection);
      await waitFor(r => ["play", "play-struck"].includes(r.phase) && r.pending === null, "Dismantle resumes");
    };
    assert.equal(readRoom().seat, lord.seat);
    await act("draw", lord);
    await act("play_card", lord, { cardId: card(lord, "ZhugeCrossbow").id });
    for (let i = 0; i < 2; i++) {
      await act("play_card", lord, { cardId: card(lord, "Attack").id, targetId: ending.id });
      await act("decline_response", ending);
      await waitFor(r => ["play", "play-struck"].includes(r.phase) && r.pending === null, "Attack resumes");
    }
    assert.equal(player(ending.id).hp, 1);
    await dismantle(lord, ending, "hand", hand => hand.findIndex(c => c.kind === "Dodge"));
    await act("end_turn", lord);
    await waitFor(r => r.phase === "response" && r.pending?.kind === "trigger"
      && r.pending.event === "turn_end" && r.pending.actorId === yue.id, "Lord's Dauntless opportunity");
    await act("decline_trigger", yue);
    await waitFor(r => r.seat === ending.seat && r.phase === "draw" && r.pending === null, "ending player's turn");
    await act("draw", ending);
    // Spend real cards to make the ending hand legal without a Discard handoff.
    for (let i = 0; i < (paidDiscard ? 1 : 2); i++) await dismantle(ending, lord, "hand", () => 0);
    const bow = Object.values(player(lord.id).equipment).find(c => c?.kind === "ZhugeCrossbow");
    assert.ok(bow);
    await dismantle(ending, lord, "equipment", bow.id);
    await act("play_card", ending, { cardId: card(ending, "Attack").id, targetId: next.id });
    await act("decline_response", next);
    await waitFor(r => ["play", "play-struck"].includes(r.phase) && r.pending === null, "ending player's Attack resumes");
    const turn = readRoom(), endingBefore = player(ending.id), identities = physical();
    assert.equal(endingBefore.hp, 1);
    assert.equal(endingBefore.hand.length > endingBefore.hp, paidDiscard, "the real hand matches the requested Discard path");
    assert.equal(Object.values(endingBefore.equipment).filter(Boolean).length, 0);
    const cost = player(yue.id).hand.find(c => c.kind === "Dodge");
    assert.ok(cost);
    await act("end_turn", ending);
    if (paidDiscard) {
      await waitFor(r => r.phase === "discard", "real excess-hand Discard opens");
      const hand = player(ending.id).hand;
      const required = hand.length - player(ending.id).hp;
      assert.ok(required > 0);
      await act("discard_cards", ending, { cardIds: hand.slice(0, required).map(c => c.id) });
    }
    const trigger = await waitFor(r => r.phase === "response" && r.pending?.kind === "trigger"
      && r.pending.event === "turn_end" && r.pending.actorId === yue.id, "Dauntless turn-end choice");
    const originalHandoff = trigger.pending.continuation.discardHandoff;
    assert.equal(Boolean(originalHandoff), paidDiscard, "the real paid Discard owns the turn-end choice");
    const baselineUntil = Date.now() + 15_000;
    let before;
    do {
      before = privateChoiceControl(room);
      if (before.reserved === before.sealed && before.sealed === before.acked) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < baselineUntil);
    assert.equal(before.reserved, before.sealed, "the turn choice is sealed before the baseline");
    assert.equal(before.sealed, before.acked, "the turn choice is acknowledged before the baseline");
    await act("trigger", yue, { providerId: "yue_jin_dauntless", cardId: cost.id });
    const dying = await waitFor(r => r.phase === "dying" && r.pending?.kind === "shared_response_window", "real Dauntless dying window");
    assert.equal(dying.pending.continuation.mode, "DYING_PEACH");
    assert.equal(player(ending.id).hp, 0);
    for (const voter of roster) {
      if (rescue && voter.id === yue.id) await act("respond", voter, { providerId: "card", cardId: card(yue, "Peach").id });
      else await act("skip_rescue", voter);
    }
    if (paidDiscard && !rescue) {
      const waiting = await waitFor(r => r.pending?.kind === "dead_discard_turn_handoff", "defeat preserves the paid Discard handoff");
      assert.equal(waiting.pending.state, "waiting");
      assert.equal(waiting.pending.eventId, originalHandoff.eventId);
      assert.equal(waiting.pending.deadline, originalHandoff.deadline);
      assert.equal(waiting.pending.proof.turnEpoch, turn.epoch);
      assert.equal(waiting.pending.proof.turnSeat, ending.seat);
      assert.equal(waiting.seat, ending.seat, "the dead owner retains the original turn until the deadline");
      assert.equal(player(ending.id).alive, 0);
      if (process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL) {
        const response = await fetch(process.env.GAME_TEST_WORKER_RESTART_CONTROL_URL, {
          method: "POST", headers: { authorization: `Bearer ${process.env.GAME_TEST_WORKER_RESTART_CONTROL_TOKEN}` },
        });
        const restarted = await response.json();
        assert.equal(response.status, 200);
        assert.equal(restarted.state, "restarted");
      } else assert.fail("same-store restart control is required for the paid lethal handoff");
    }
    const done = await waitFor(r => r.status === "finished" || r.phase === "draw" && r.seat === next.seat && r.pending === null,
      "original turn continues after rescue or defeat");
    const result = player(ending.id);
    assert.equal(result.hp, rescue ? 1 : 0);
    assert.equal(result.alive, rescue ? 1 : 0);
    assert.equal(done.epoch, turn.epoch + 1);
    if (done.status !== "finished") assert.equal(done.seat, next.seat);
    assert.equal(done.discard.filter(c => c.id === cost.id).length, 1);
    assert.equal(physical().join("|") === identities.join("|"), true, "all physical cards remain in one zone");
    const delta = 8 + (rescue ? 2 : 0) + (paidDiscard ? 2 : 0);
    const ackUntil = Date.now() + 15_000;
    let after;
    do {
      after = privateChoiceControl(room);
      if (Object.keys(before).every(key => after[key] === before[key] + delta)) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    } while (Date.now() < ackUntil);
    assert.equal(after.s - before.s, delta, "each actual continuation commits once");
    assert.equal(after.p - before.p, delta);
    assert.equal(after.reserved - before.reserved, delta);
    assert.equal(after.sealed - before.sealed, delta);
    assert.equal(after.acked - before.acked, delta);
    assert.equal((await protectedRoomActAs("trigger", room, yue.id, { providerId: "yue_jin_dauntless", cardId: cost.id })).status, 409);
  }
}

registerProtectedRuntimeTest("FND-PORT-04B2 protected lethal Dauntless rescues or defeats the ending player", {
  timeout: 120_000,
}, async () => exerciseLethalDauntless(false));

registerProtectedRuntimeTest("FND-PORT-04B2 protected lethal Dauntless preserves the paid Discard handoff", {
  timeout: 120_000,
}, async () => exerciseLethalDauntless(true));
