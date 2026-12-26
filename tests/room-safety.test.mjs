import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRoomData, normalizeTimeline, privateProofWindowContains } from "../game/room-safety.js";

test("private participant proof requires a bounded inclusive server window", () => {
  assert.equal(privateProofWindowContains({ lower: 1000, upper: 2000 }, 1000, 2000, 15_000), true);
  assert.equal(privateProofWindowContains({ lower: 999, upper: 1000 }, 1000, 2000, 15_000), false);
  assert.equal(privateProofWindowContains({ lower: 1999, upper: 2001 }, 1000, 2000, 15_000), false);
  assert.equal(privateProofWindowContains({ lower: 1000, upper: 1000 }, 1000, 16001, 15_000), false);
  assert.equal(privateProofWindowContains(null, 1000, 2000, 15_000), false);
});

test("negotiated 200 normalization supplies wire time before checking a private result", () => {
  const card = { id: "own-card", kind: "Peach", suit: "♥", rank: "3" };
  const payload = {
    code: "ABCDE", status: "playing", meId: "taker", players: [],
    privateStealParticipantResult: {
      semantics: "PRIVATE_PROVEN", roomCode: "ABCDE", viewerId: "taker", role: "TAKER",
      settlementEventId: "settlement", rootEventId: "root", rootResolutionId: "resolution",
      sourceId: "taker", targetId: "owner", sourceZone: "hand", physicalCardId: card.id,
      committedAt: 1000, eligibleUntil: 2000, transferId: "transfer", card,
    },
  };
  assert.equal(normalizeRoomData(payload).privateStealParticipantResult, null);
  const valid = normalizeRoomData(payload, 2000);
  assert.equal(valid.serverNow, 2000);
  assert.equal(valid.privateStealParticipantResult.card.id, card.id);
  assert.equal(Object.hasOwn(payload, "serverNow"), false);
  assert.equal(normalizeRoomData({ ...payload, serverNow: 1500 }, 2001).privateStealParticipantResult, null);
  assert.equal(normalizeRoomData(payload, -1), null);
});

test("normalizes valid room data and timeline events", () => {
  const room = normalizeRoomData({ code: "SAFE1", status: "playing", players: [{ id: "p1", name: "ME" }, null], myHand: [{ id: "c1", kind: "Attack", suit: "♠", rank: "A" }], timeline: [{ type: "message", id: "m1", message: "Ready" }, { type: "card", id: "w1", player: "ME", target: "P2", action: "play", playedAs: "attack", card: { id: "red-peach", kind: "Peach", suit: "♥", rank: "A" } }, { type: "card", id: "j1", player: "ME", target: "ME", action: "reveal", judgement: true, card: { id: "judgement-card", kind: "Dodge", suit: "♣", rank: "7" } }] });
  assert.equal(room.players.length, 1);
  assert.equal(room.myHand[0].id, "c1");
  assert.equal(room.timeline[0].type, "message");
  assert.equal(room.timeline[1].playedAs, "attack");
  assert.equal(room.timeline[2].judgement, true);
  const longdan = normalizeRoomData({ code: "SAFE2", status: "playing", players: [], myHand: [], timeline: [{ type: "card", id: "d1", player: "ME", target: "P2", action: "play", playedAs: "dodge", card: { id: "attack-card", kind: "Attack", suit: "♠", rank: "A" } }], currentAction: { version: 3, kind: "response", actorId: "p1", deadline: 0, reason: "Dodge", legalActions: ["respond"], requirement: "dodge", options: [{ providerId: "zhao_yun_attack_as_dodge", satisfies: "dodge", activation: "explicit", label: "Use Braveheart as Dodge", playedAs: "dodge", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["attack-card"] } }] } });
  assert.equal(longdan.timeline[0].playedAs, "dodge");
  assert.equal(longdan.currentAction.options[0].playedAs, "dodge");
});

test("drops null and incomplete timeline entries without throwing", () => {
  const timeline = normalizeTimeline([null, undefined, { type: "card", card: null }, { type: "cards", cards: [null] }, { type: "message", message: "Safe" }]);
  assert.deepEqual(timeline.map((event) => event.type), ["message"]);
});

test("preserves only the privacy-safe Dismantle settlement proof fields", () => {
  const proof = {
    semantics: "PROVEN", rootEventId: "dismantle-root-event", rootResolutionId: "dismantle-resolution",
    rootInteractionId: "dismantle-interaction", rootFrameId: "dismantle-frame",
    rootPhysicalCard: { id: "dismantle-root-card", kind: "Dismantle", suit: "♣", rank: "3" }, resultingCardKind: "Dismantle",
    sourceId: "source", targetId: "target", outcome: "DISMANTLE_RESOLVED",
    sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "discard", destinationOwnerId: null,
    affectedCardFace: { id: "discarded-card-id", kind: "Peach", suit: "♥", rank: "3" }, selectedCardId: "hidden-card-id",
  };
  const event = normalizeTimeline([{
    type: "card", id: "dismantle-settlement-event", player: "TARGET", target: "TARGET", action: "discard",
    importance: "essential", finalResult: true, resolutionId: "dismantle-resolution",
    publicDismantleSettlement: proof,
    card: { id: "discarded-card-id", kind: "Peach", suit: "♥", rank: "3" },
  }])[0];
  assert.deepEqual(event.publicDismantleSettlement, {
    semantics: "PROVEN", rootEventId: "dismantle-root-event", rootResolutionId: "dismantle-resolution",
    rootInteractionId: "dismantle-interaction", rootFrameId: "dismantle-frame",
    rootPhysicalCard: { id: "dismantle-root-card", kind: "Dismantle", suit: "♣", rank: "3" }, resultingCardKind: "Dismantle",
    sourceId: "source", targetId: "target", outcome: "DISMANTLE_RESOLVED",
    sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "discard", destinationOwnerId: null,
    affectedCardFace: { id: "discarded-card-id", kind: "Peach", suit: "♥", rank: "3" },
  });
  assert.equal(JSON.stringify(event.publicDismantleSettlement).includes("hidden-card-id"), false);
  assert.equal(normalizeTimeline([{ ...event, publicDismantleSettlement: { ...proof, outcome: "STEAL_RESOLVED" } }])[0].publicDismantleSettlement, undefined);
  assert.equal(normalizeTimeline([{ ...event, publicDismantleSettlement: { ...proof, affectedCardFace: { ...proof.affectedCardFace, id: "different-card" } } }])[0].publicDismantleSettlement, undefined, "discard proof must match the committed public discard face");
  assert.equal(normalizeTimeline([{ ...event, publicDismantleSettlement: { ...proof, destinationOwnerId: "source" } }])[0].publicDismantleSettlement, undefined, "discard destination cannot have a card owner");
  assert.equal(normalizeTimeline([{ ...event, publicDismantleSettlement: { ...proof, rootFrameId: undefined } }])[0].publicDismantleSettlement, undefined, "partial root contracts fail closed");
});

test("preserves only the privacy-safe Steal settlement proof fields", () => {
  const proof = {
    semantics: "PROVEN", rootEventId: "steal-root-event", rootResolutionId: "steal-resolution",
    sourceId: "source", targetId: "target", outcome: "STEAL_RESOLVED", acquiredCardId: "hidden-card-id",
    sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "hand", destinationOwnerId: "source",
  };
  const event = normalizeTimeline([{
    type: "message", id: "steal-settlement-event", message: "Steal resolved.", presentation: true,
    importance: "essential", finalResult: true, resolutionId: "steal-resolution",
    publicStealSettlement: proof,
  }])[0];
  assert.deepEqual(event.publicStealSettlement, {
    semantics: "PROVEN", rootEventId: "steal-root-event", rootResolutionId: "steal-resolution",
    sourceId: "source", targetId: "target", outcome: "STEAL_RESOLVED",
    sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "hand", destinationOwnerId: "source",
  });
  assert.equal(JSON.stringify(event.publicStealSettlement).includes("hidden-card-id"), false);
  assert.equal(normalizeTimeline([{ ...event, publicStealSettlement: { ...proof, outcome: "DISMANTLE_RESOLVED" } }])[0].publicStealSettlement, undefined);
  assert.equal(normalizeTimeline([{ ...event, publicStealSettlement: { ...proof, affectedCardFace: { id: "private-face", kind: "Peach", suit: "♥", rank: "3" } } }])[0].publicStealSettlement, undefined, "Hand Steal never carries the acquired card face");
  assert.equal(normalizeTimeline([{ ...event, publicStealSettlement: { ...proof, destinationOwnerId: "target" } }])[0].publicStealSettlement, undefined, "Steal destination belongs to the authenticated actor");
});

test("preserves only the privacy-safe direct Attack hit settlement fields", () => {
  const proof = {
    semantics: "PROVEN", rootEventId: "attack-root-event", rootResolutionId: "attack-resolution",
    sourceId: "source", targetId: "target", outcome: "ATTACK_DAMAGE_APPLIED", physicalCardId: "private-card-id",
  };
  const event = normalizeTimeline([{
    type: "message", id: "attack-hit-event", message: "TARGET takes 1 damage.", presentation: true,
    importance: "essential", finalResult: true, resolutionId: "attack-resolution",
    publicAttackHitSettlement: proof,
  }])[0];
  assert.deepEqual(event.publicAttackHitSettlement, {
    semantics: "PROVEN", rootEventId: "attack-root-event", rootResolutionId: "attack-resolution",
    sourceId: "source", targetId: "target", outcome: "ATTACK_DAMAGE_APPLIED",
  });
  assert.equal(JSON.stringify(event.publicAttackHitSettlement).includes("private-card-id"), false);
  assert.equal(normalizeTimeline([{ ...event, publicAttackHitSettlement: { ...proof, outcome: "ATTACK_BLOCKED_BY_DODGE" } }])[0].publicAttackHitSettlement, undefined);
});

test("preserves only ordered public Group settlement fields", () => {
  const proof = {
    semantics: "PROVEN",
    rootEventId: "raining-root-event",
    rootResolutionId: "raining-resolution",
    interactionId: "raining-interaction",
    groupFrameId: "raining-frame",
    sourceId: "source",
    cardKind: "RainingArrows",
    participants: [
      { playerId: "first", order: 1, status: "RESOLVED", outcome: "AVOIDED", privateCardId: "hidden" },
      { playerId: "second", order: 2, status: "NO_LONGER_APPLICABLE" },
    ],
    privateResolverOrder: ["secret"],
  };
  const event = normalizeTimeline([{
    type: "message", id: "raining-settlement-event", message: "Raining Arrows finishes resolving.",
    importance: "essential", finalResult: true, resolutionId: "raining-resolution",
    publicGroupSettlement: proof,
  }])[0];
  assert.deepEqual(event.publicGroupSettlement, {
    semantics: "PROVEN",
    rootEventId: "raining-root-event",
    rootResolutionId: "raining-resolution",
    interactionId: "raining-interaction",
    groupFrameId: "raining-frame",
    sourceId: "source",
    cardKind: "RainingArrows",
    participants: [
      { playerId: "first", order: 1, status: "RESOLVED", outcome: "AVOIDED" },
      { playerId: "second", order: 2, status: "NO_LONGER_APPLICABLE" },
    ],
  });
  assert.equal(JSON.stringify(event.publicGroupSettlement).includes("hidden"), false);
  assert.equal(JSON.stringify(event.publicGroupSettlement).includes("privateResolverOrder"), false);
  const { publicGroupSettlement, ...legacyEvent } = event;
  const normalizedLegacyEvent = normalizeTimeline([{ ...legacyEvent, publicRainingArrowsSettlement: proof }])[0];
  assert.deepEqual(normalizedLegacyEvent.publicGroupSettlement, publicGroupSettlement, "persisted Raining Arrows proofs normalize to the shared Group contract");
  assert.equal("publicRainingArrowsSettlement" in normalizedLegacyEvent, false, "legacy metadata does not pass through unsanitized");
  const barbarianProof = { ...proof, cardKind: "BarbarianInvasion", participants: [{ ...proof.participants[0], outcome: "DAMAGED" }, proof.participants[1]] };
  assert.equal(normalizeTimeline([{ ...event, publicGroupSettlement: barbarianProof }])[0].publicGroupSettlement.cardKind, "BarbarianInvasion");
  const barbarianProofWithoutOutcomes = {
    ...barbarianProof,
    participants: [
      { playerId: "first", order: 1, status: "RESOLVED" },
      { playerId: "second", order: 2, status: "RESOLVED" },
    ],
  };
  const normalizedBarbarianWithoutOutcomes = normalizeTimeline([{ ...event, publicGroupSettlement: barbarianProofWithoutOutcomes }])[0].publicGroupSettlement;
  assert.equal(normalizedBarbarianWithoutOutcomes.cardKind, "BarbarianInvasion");
  assert.deepEqual(normalizedBarbarianWithoutOutcomes.participants, barbarianProofWithoutOutcomes.participants);
  assert.equal(JSON.stringify(normalizedBarbarianWithoutOutcomes).includes("privateResolverOrder"), false);
  assert.equal(normalizeTimeline([{ ...event, publicGroupSettlement: { ...barbarianProof, participants: [{ ...barbarianProof.participants[0], outcome: "AVOIDED" }, barbarianProof.participants[1]] } }])[0].publicGroupSettlement, undefined);
  assert.equal(normalizeTimeline([{ ...event, publicGroupSettlement: { ...proof, cardKind: "Attack" } }])[0].publicGroupSettlement, undefined);
});

test("preserves only privacy-safe Bumper Harvest settlement and exact root-frame proof fields", () => {
  const proof = {
    semantics: "PROVEN",
    rootEventId: "bumper-root-event",
    rootResolutionId: "bumper-resolution",
    interactionId: "bumper-interaction",
    rootFrameId: "bumper-frame",
    sourceId: "source",
    participants: [
      { playerId: "first", order: 1, status: "RESOLVED", outcome: "CHOSE_CARD", selectedCardId: "private-card-id" },
      { playerId: "second", order: 2, status: "RESOLVED", outcome: "NEGATED" },
    ],
    selectedCardIds: ["private-card-id"],
  };
  const event = normalizeTimeline([{
    type: "message", id: "bumper-settlement-event", message: "Bumper Harvest finishes resolving.",
    importance: "essential", finalResult: true, resolutionId: "bumper-resolution",
    publicBumperHarvestSettlement: proof,
  }])[0];
  assert.deepEqual(event.publicBumperHarvestSettlement, {
    semantics: "PROVEN",
    rootEventId: "bumper-root-event",
    rootResolutionId: "bumper-resolution",
    interactionId: "bumper-interaction",
    rootFrameId: "bumper-frame",
    sourceId: "source",
    participants: [
      { playerId: "first", order: 1, status: "RESOLVED", outcome: "CHOSE_CARD" },
      { playerId: "second", order: 2, status: "RESOLVED", outcome: "NEGATED" },
    ],
  });
  assert.equal(JSON.stringify(event.publicBumperHarvestSettlement).includes("private-card-id"), false);
  assert.equal(normalizeTimeline([{ ...event, publicBumperHarvestSettlement: { ...proof, participants: [{ ...proof.participants[0], outcome: "DAMAGED" }, proof.participants[1]] } }])[0].publicBumperHarvestSettlement, undefined);

  const root = normalizeTimeline([{
    type: "card", id: "bumper-root-event", player: "SOURCE", target: "All living players", action: "play",
    resolutionId: "bumper-resolution", card: { id: "bumper-card-id", kind: "BumperHarvest", suit: "♣", rank: "7" },
    bumperHarvestRoot: { semantics: "PROVEN", sourceId: "source", cardId: "bumper-card-id", interactionId: "bumper-interaction", rootFrameId: "bumper-frame", hiddenChoiceId: "private-card-id" },
  }])[0];
  assert.deepEqual(root.bumperHarvestRoot, {
    semantics: "PROVEN", sourceId: "source", cardId: "bumper-card-id", interactionId: "bumper-interaction", rootFrameId: "bumper-frame",
  });
  assert.equal(JSON.stringify(root.bumperHarvestRoot).includes("private-card-id"), false);
});

test("normalizes only a complete proven public Bumper Harvest pool", () => {
  const pool = {
    semantics: "PROVEN", rootEventId: "harvest-root-event", revealEventId: "harvest-reveal-event",
    revealed: [
      { id: "harvest-card-1", kind: "Attack", suit: "♠", rank: "7" },
      { id: "harvest-card-2", kind: "Dodge", suit: "♥", rank: "8" },
    ],
    availableIds: ["harvest-card-2"],
    choices: [{ cardId: "harvest-card-1", playerId: "chooser-1", playerName: "CHOOSER" }],
    currentActorId: "private-negation-scan-actor",
    legalActions: ["choose_harvest"],
  };
  const normalized = normalizeRoomData({
    code: "HARVEST1", status: "playing", players: [], myHand: [], timeline: [], publicHarvestPool: pool,
  });
  assert.deepEqual(normalized.publicHarvestPool, {
    semantics: "PROVEN", rootEventId: "harvest-root-event", revealEventId: "harvest-reveal-event",
    revealed: pool.revealed, availableIds: ["harvest-card-2"],
    choices: [{ cardId: "harvest-card-1", playerId: "chooser-1", playerName: "CHOOSER" }],
  });
  assert.equal(JSON.stringify(normalized.publicHarvestPool).includes("private-negation"), false);
  assert.equal(JSON.stringify(normalized.publicHarvestPool).includes("choose_harvest"), false);
  assert.equal(normalizeRoomData({
    code: "HARVEST2", status: "playing", players: [], myHand: [], timeline: [],
    publicHarvestPool: { ...pool, availableIds: ["harvest-card-2", "harvest-card-2"] },
  }).publicHarvestPool, null, "duplicate IDs fail closed");
  assert.equal(normalizeRoomData({
    code: "HARVEST3", status: "playing", players: [], myHand: [], timeline: [],
    publicHarvestPool: { ...pool, availableIds: [] },
  }).publicHarvestPool, null, "missing physical cards fail closed");
});

test("handles missing collections and rejects malformed items while preserving valid data", () => {
  const empty = normalizeRoomData({ code: "SAFE1", status: "lobby", players: [], myHand: [], timeline: [] });
  assert.deepEqual(empty.players, []); assert.deepEqual(empty.myHand, []); assert.deepEqual(empty.timeline, []);
  assert.equal(normalizeRoomData(null), null);
  const room = normalizeRoomData({ code: "SAFE1", status: "playing", players: [null, { id: "p1", name: "ME" }], myHand: [null], timeline: [{ type: "message", message: "ok" }, { type: "card" }] });
  assert.deepEqual(room.players.map((player) => player.id), ["p1"]);
  assert.equal(room.myHand.length, 0);
  assert.equal(room.timeline.length, 1);
});

test("normalizes the canonical current action without trusting unknown legal actions", () => {
  const room = normalizeRoomData({
    code: "ACT01", status: "playing", players: [], myHand: [], timeline: [], log: [], myHeroOptions: [],
    pending: { kind: "attack" },
    currentAction: { version: 1, kind: "attack", actorId: "p1", deadline: 123, reason: "Dodge or take damage", legalActions: ["respond", "respond", "decline_response", "invent_action"], playPhaseActions: [{ cardId: "red-peach", canPlayAs: "attack" }, { cardId: "red-peach", canPlayAs: "attack" }, { cardId: "bad", canPlayAs: "dodge" }], borrowedSwordTargets: [{ cardId: "borrowed-card", targetIds: ["legal-holder", 8, "legal-holder"] }, { cardId: 3, targetIds: ["ignored"] }], triggerEvent: "attack_targeted", triggerOptions: [{ effectId: "yin_yang_swords_attack_targeted", label: "Yin-Yang Swords", allowDecline: false, timeoutChoiceId: "draw", selection: { type: "choice", choices: [{ id: "discard", label: "Discard 1 hand card" }, { id: "draw", label: "Allow attacker to draw 1 card" }, { id: 4, label: "bad" }], eligibleHandKeys: ["hand:0", 4] } }, { effectId: "gan_ning_qixi", label: "Ambushment", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["borrowed-sword"], targetIds: ["target"] } }], requirement: "dodge", options: [{ providerId: "card", satisfies: "dodge", label: "Play Dodge", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge-1", 9] } }, { providerId: 9, satisfies: "dodge", label: "Invalid", selection: null }] },
  });
  assert.deepEqual(room?.pending, { kind: "attack" });
  assert.deepEqual(room?.currentAction?.legalActions, ["respond", "respond", "decline_response"]);
  assert.deepEqual(room?.currentAction?.options, [{ providerId: "card", satisfies: "dodge", activation: "implicit", label: "Play Dodge", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge-1"] } }]);
  assert.deepEqual(room?.currentAction?.playPhaseActions, [{ cardId: "red-peach", canPlayAs: "attack" }]);
  assert.deepEqual(room?.currentAction?.borrowedSwordTargets, [{ cardId: "borrowed-card", targetIds: ["legal-holder", "legal-holder"] }]);
  assert.equal(room?.currentAction?.triggerEvent, "attack_targeted");
  assert.deepEqual(room?.currentAction?.triggerOptions, [{ effectId: "yin_yang_swords_attack_targeted", label: "Yin-Yang Swords", allowDecline: false, timeoutChoiceId: "draw", selection: { type: "choice", choices: [{ id: "discard", label: "Discard 1 hand card" }, { id: "draw", label: "Allow attacker to draw 1 card" }], eligibleHandKeys: ["hand:0"] } }, { effectId: "gan_ning_qixi", label: "Ambushment", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["borrowed-sword"], targetIds: ["target"] } }]);
});

test("preserves only a well-formed actor-owned target-card eligibility projection", () => {
  const normalizeAction = (currentAction) => normalizeRoomData({
    code: "TARGET-CARD-AUTHORITY", status: "playing", players: [], myHand: [], timeline: [], currentAction,
  })?.currentAction;
  const valid = {
    version: 3, kind: "target_card", actorId: "p1", deadline: 0, reason: "Choose a card",
    legalActions: ["choose_target_card"],
    targetCardSelection: { targetId: "p2", eligibleKeys: ["hand:0", "public-card"] },
  };

  assert.deepEqual(normalizeAction(valid)?.targetCardSelection, valid.targetCardSelection);
  assert.equal(normalizeAction({ ...valid, actorId: null })?.targetCardSelection, undefined);
  assert.equal(normalizeAction({ ...valid, kind: "response" })?.targetCardSelection, undefined);
  assert.equal(normalizeAction({ ...valid, legalActions: [] })?.targetCardSelection, undefined);
  assert.equal(normalizeAction({ ...valid, targetCardSelection: { targetId: "p2", eligibleKeys: ["hand:0", null] } })?.targetCardSelection, undefined);
  assert.equal(normalizeAction({ ...valid, targetCardSelection: { targetId: "", eligibleKeys: ["hand:0"] } })?.targetCardSelection, undefined);
});
