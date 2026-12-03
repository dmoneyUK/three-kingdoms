import assert from "node:assert/strict";
import test from "node:test";
import {
  projectPublicEffectFrameActions,
  projectPublicEffectFrameCandidates,
  projectSelectedActionEffectFrames,
  projectSerpentSpearGroupResponseDisplayAction,
} from "../app/presentation/projection/effect-frames.ts";
import { resolveCanonicalPublicDiscardPresentation } from "../app/public-discard-presentation-owner.ts";

function prodigalFixture() {
  const healer = { id: "hua", name: "Hua Tuo", hero: "hua-tuo" };
  const patient = { id: "patient", name: "Patient", hero: "sun-quan" };
  const card = { id: "prodigal-card", kind: "Dodge", suit: "♣", rank: "3" };
  const eventId = "prodigal-cost";
  const effect = {
    semantics: "PROVEN", eventId, effectId: "hua_tuo_prodigal_healer", effectClass: "COST",
    activationOwnerId: healer.id, targetId: patient.id, outcome: "RECOVERY_APPLIED", cards: [card],
    materials: [{ cardId: card.id, ownerId: healer.id, fromZone: "HAND", toZone: "DISCARD" }],
  };
  const event = {
    id: eventId, type: "card", action: "discard", resolutionId: "prodigal-resolution",
    card, player: healer.name, target: patient.name,
    publicCardEffects: [structuredClone(effect)],
  };
  return { healer, patient, card, eventId, event, effect, timeline: [event], effects: [effect], players: [healer, patient] };
}

function projectProdigal(fixture, overrides = {}) {
  const candidates = projectPublicEffectFrameCandidates({
    timeline: fixture.timeline,
    effects: fixture.effects,
    players: fixture.players,
    diaoChanSkillNotices: [],
    hasPendingDuel: false,
    pendingLustRootEventId: null,
  });
  const actions = projectPublicEffectFrameActions({
    candidates,
    roomCode: "ROOM1",
    players: fixture.players,
    seenEventIds: new Set(),
    retiredProdigalHealerEventIds: new Set(),
    prodigalAnnouncementSuppressed: false,
    prodigalAnnouncementSuperseded: false,
    snapshot: null,
    attackHit: null,
    necromancyAction: null,
    ...overrides,
  });
  return { candidates, actions };
}

test("FE-18D4 Prodigal frame hands the exact event and physical card to canonical discard ownership", () => {
  const fixture = prodigalFixture();
  const { candidates, actions } = projectProdigal(fixture, { prodigalAnnouncementSuppressed: true });
  const seed = actions.canonicalDiscardEffectFrameSeeds[0];
  assert.equal(candidates.prodigalHealerCostFrameCandidate.costEvent.id, fixture.eventId);
  assert.equal(seed.effect, fixture.effect);
  assert.deepEqual(seed.freshEventIds, [fixture.eventId]);
  assert.equal(seed.suppressAnnouncement, true);

  const settlement = {
    semantics: "PROVEN", visibility: "PUBLIC", eventId: fixture.eventId, order: 5,
    activationOwnerId: fixture.healer.id, affectedPlayerIds: [fixture.patient.id],
    source: { kind: "skill", label: "Prodigal Healer", providerId: "hua_tuo_prodigal_healer" },
    mode: "cost",
    materials: [{ card: fixture.card, physicalCardId: fixture.card.id, ownerId: fixture.healer.id, fromZone: "HAND", toZone: "DISCARD" }],
    presentation: "eligible",
  };
  const copy = {
    eventId: fixture.eventId, order: 5,
    cards: [{ ...fixture.card, name: fixture.card.kind }],
    headline: "Hua Tuo used Prodigal Healer.",
    accessibleLabel: "Hua Tuo used Prodigal Healer and discarded the physical Dodge.",
  };
  const selection = resolveCanonicalPublicDiscardPresentation({
    cursorEventId: fixture.eventId,
    heroActions: [],
    effectFrameSeeds: actions.canonicalDiscardEffectFrameSeeds,
    timelineEventIds: [fixture.eventId],
    effects: fixture.effects,
    presentationsByEvent: new Map([[fixture.eventId, { settlement, copy }]]),
    journeySeenEventIds: new Set(),
    presentedTransitionEventIds: new Set(),
  });
  assert.equal(selection.owner?.kind, "effect-frame");
  assert.equal(selection.owner?.descriptor.eventId, fixture.eventId);
  assert.deepEqual(selection.owner?.descriptor.orderedPhysicalCardIds, [fixture.card.id]);
  assert.equal(selection.actionOwner?.rootEventId, fixture.eventId);
  assert.equal(selection.actionOwner?.cardFace.id, fixture.card.id);
  assert.equal(selection.actionOwner?.publicNoticeEventId, fixture.eventId);
  assert.equal(selection.actionOwner?.publicNotice, copy.headline);
  assert.equal(selection.actionOwner?.suppressAnnouncement, true,
    "the existing same-event announcement suppression survives the frame projection");
});

test("FE-18D4 rejects ambiguous Prodigal evidence and preserves retired/superseded lifecycle inputs", () => {
  const fixture = prodigalFixture();
  const duplicated = { ...fixture, effects: [fixture.effect, fixture.effect] };
  assert.equal(projectProdigal(duplicated).candidates.prodigalHealerCostFrameCandidate, null,
    "duplicate proof identities fail closed before selecting a frame");
  const invalidMaterial = prodigalFixture();
  invalidMaterial.effect.materials[0].cardId = "substituted-card";
  assert.equal(projectProdigal(invalidMaterial).candidates.prodigalHealerCostFrameCandidate, null,
    "a projected frame cannot replace the committed physical material identity");

  const retired = projectProdigal(fixture, { retiredProdigalHealerEventIds: new Set([fixture.eventId]) });
  assert.deepEqual(retired.actions.canonicalDiscardEffectFrameSeeds[0].freshEventIds, [],
    "a retired event cannot be marked fresh again");
  const superseded = projectProdigal(fixture, { prodigalAnnouncementSuperseded: true });
  assert.equal(superseded.actions.canonicalDiscardEffectFrameSeeds.length, 0,
    "a superseded frame is excluded without changing its underlying verified candidate");
  assert.ok(superseded.candidates.prodigalHealerCostFrameCandidate);
});

test("FE-18D4 selected conversion frame retains exact root, actor, target and physical source face", () => {
  const owner = { id: "guan", name: "Guan Yu", hero: "guan-yu" };
  const target = { id: "victim", name: "Victim", hero: "sun-quan" };
  const physicalCard = { id: "physical-red-peach", kind: "Peach", suit: "♥", rank: "7" };
  const eventId = "converted-attack";
  const effect = {
    semantics: "PROVEN", eventId, effectId: "guan_yu_red_card_attack", effectClass: "CONVERSION",
    activationOwnerId: owner.id, targetId: target.id, resultingCardKind: "Attack", outcome: "AS_ATTACK",
    cards: [physicalCard],
    materials: [{ cardId: physicalCard.id, ownerId: owner.id, fromZone: "HAND", toZone: "DISCARD" }],
  };
  const event = {
    id: eventId, type: "card", action: "play", playedAs: "attack", presentation: true,
    resolutionId: "converted-resolution", player: owner.name, target: target.name, card: physicalCard,
    publicCardEffects: [structuredClone(effect)],
  };
  const selectedAction = {
    key: "attack-action", rootEventId: eventId, sourceId: owner.id, targetId: target.id,
    cardKind: "Attack", cardFace: physicalCard,
    motion: { type: "attack-dodge", scopeKey: "attack-action", freshEventIds: [eventId] },
  };
  const projected = projectSelectedActionEffectFrames({
    selectedAction, timeline: [event], effects: [effect], attackDodgeResponses: [], players: [owner, target],
  });
  const candidate = projected.attackConversionFrameCandidate;
  assert.ok(candidate);
  assert.equal(candidate.proof.effect.eventId, eventId);
  assert.equal(candidate.proof.owner.id, owner.id);
  assert.equal(candidate.proof.target.id, target.id);
  assert.equal(candidate.proof.sourceCard.id, physicalCard.id);
  assert.equal(candidate.proof.sourceCard.kind, "Peach", "the physical face remains distinct from effective Attack");
  assert.equal(candidate.publicCardEffectFrame.eventId, eventId);

  assert.equal(projectSelectedActionEffectFrames({
    selectedAction: { ...selectedAction, targetId: "other-target" },
    timeline: [event], effects: [effect], attackDodgeResponses: [], players: [owner, target],
  }).attackConversionFrameCandidate, null, "a mismatched target cannot claim the conversion frame");
});

test("FE-18D4 Kirin Bow frame retains the real mounted CardFace, slot owner, root and no-replay state", () => {
  const owner = { id: "kirin-owner", name: "Kirin Owner" };
  const target = { id: "kirin-target", name: "Kirin Target" };
  const mount = { id: "real-red-hare", kind: "RedHare", suit: "♦", rank: "5" };
  const root = {
    id: "kirin-attack", type: "card", action: "play", resolutionId: "kirin-attack-resolution",
    card: { id: "attack-card", kind: "Attack", suit: "♠", rank: "7" },
    player: owner.name, target: target.name,
  };
  const eventId = "kirin-effect";
  const effect = {
    semantics: "PROVEN", eventId, effectId: "kirin_bow_damage_about_to_apply", effectClass: "EFFECT",
    activationOwnerId: owner.id, targetId: target.id, outcome: "MOUNT_DISCARDED_DAMAGE_CONTINUES",
    rootEventId: root.id, rootResolutionId: root.resolutionId, cards: [mount],
    materials: [{ cardId: mount.id, ownerId: target.id, fromZone: "EQUIPMENT", toZone: "DISCARD" }],
  };
  const event = {
    id: eventId, type: "cards", action: "discard", resolutionId: "kirin-effect-resolution",
    cards: [mount], player: target.name, target: target.name,
    publicCardEffects: [structuredClone(effect)],
  };
  const fixture = { timeline: [root, event], effects: [effect], players: [owner, target] };
  const candidates = projectPublicEffectFrameCandidates({
    ...fixture, diaoChanSkillNotices: [], hasPendingDuel: false, pendingLustRootEventId: null,
  });
  const attackHit = { action: {
    eventId: "damage-applied", outcome: "ATTACK_DAMAGE_APPLIED", rootEventId: root.id,
    rootResolutionId: root.resolutionId, sourceId: owner.id, targetId: target.id,
  }, exiting: false };
  const actions = projectPublicEffectFrameActions({
    candidates, roomCode: "ROOM1", players: fixture.players, seenEventIds: new Set(),
    retiredProdigalHealerEventIds: new Set(), prodigalAnnouncementSuppressed: false,
    prodigalAnnouncementSuperseded: false, snapshot: null, attackHit, necromancyAction: null,
  });
  const [seed] = actions.canonicalDiscardEffectFrameSeeds;
  assert.equal(candidates.kirinBowEffectFrameCandidate.effectEvent.id, eventId);
  assert.equal(seed.effect, effect);
  assert.equal(seed.sourceId, owner.id);
  assert.equal(seed.targetId, target.id);
  assert.equal(seed.cardLabel, "KIRIN BOW · DISCARD");
  assert.deepEqual(seed.effect.materials.map(({ cardId, ownerId, fromZone, toZone }) => [cardId, ownerId, fromZone, toZone]), [
    [mount.id, target.id, "EQUIPMENT", "DISCARD"],
  ]);
  assert.deepEqual(seed.relatedDamageSettlement, {
    eventId: "damage-applied", outcome: "ATTACK_DAMAGE_APPLIED", exiting: false,
  });

  const replay = projectPublicEffectFrameActions({
    candidates, roomCode: "ROOM1", players: fixture.players, seenEventIds: new Set([eventId]),
    retiredProdigalHealerEventIds: new Set(), prodigalAnnouncementSuppressed: false,
    prodigalAnnouncementSuperseded: false, snapshot: null, attackHit, necromancyAction: null,
  });
  assert.deepEqual(replay.canonicalDiscardEffectFrameSeeds[0].freshEventIds, [],
    "a retained equipment effect stays visible without replaying its animation");
  assert.equal(replay.canonicalDiscardEffectFrameSeeds[0].effect.eventId, eventId);
});

test("FE-18D4 group Serpent response stays on its committed participant and does not replay", () => {
  const identity = {
    interactionId: "group-interaction", groupFrameId: "group-frame",
    rootEventId: "barbarian-root", rootResolutionId: "group-resolution",
    participantIds: ["participant-1", "participant-2"],
  };
  const owner = { id: "provider-2", name: "Provider 2", hero: "zhao-yun" };
  const target = { id: "participant-2", name: "Participant 2", hero: "sun-quan" };
  const cards = [
    { id: "response-peach", kind: "Peach", suit: "♥", rank: "8" },
    { id: "response-dodge", kind: "Dodge", suit: "♣", rank: "Q" },
  ];
  const responseId = "spear-response-2";
  const root = {
    id: identity.rootEventId, type: "card", action: "play", presentation: true,
    card: { id: "barbarian-card", kind: "BarbarianInvasion" }, resolutionId: identity.rootResolutionId,
  };
  const response = {
    id: responseId, type: "cards", action: "play", playedAs: "attack", presentation: true,
    actorId: owner.id, player: owner.name, target: target.name, resolutionId: "response-resolution",
    publicSequence: 48, cards,
  };
  const effect = {
    semantics: "PROVEN", eventId: responseId, effectId: "serpent_spear_attack", effectClass: "CONVERSION",
    activationOwnerId: owner.id, targetId: target.id, resultingCardKind: "Attack", outcome: "AS_ATTACK",
    rootEventId: identity.rootEventId, rootResolutionId: identity.rootResolutionId,
    interactionId: identity.interactionId, rootFrameId: identity.groupFrameId, cards,
    materials: cards.map((card) => ({ cardId: card.id, ownerId: owner.id, fromZone: "HAND", toZone: "DISCARD" })),
    attackContext: {
      kind: "GROUP_RESPONSE", groupCardKind: "BarbarianInvasion", providerId: owner.id,
      semanticActorId: target.id, targetId: target.id, participantIds: identity.participantIds,
      participantOrdinal: 2, rootEventId: identity.rootEventId, rootResolutionId: identity.rootResolutionId,
      interactionId: identity.interactionId, rootFrameId: identity.groupFrameId,
    },
  };
  response.publicCardEffects = [structuredClone(effect)];
  const group = {
    semantics: "PROVEN", cardKind: "BarbarianInvasion", interactionId: identity.interactionId,
    groupFrameId: identity.groupFrameId, targetIds: identity.participantIds,
    rootCardProof: {
      semantics: "PROVEN", cardKind: "BarbarianInvasion", interactionId: identity.interactionId,
      groupFrameId: identity.groupFrameId, rootEventId: identity.rootEventId,
      rootEventResolutionId: identity.rootResolutionId,
    },
    participantProgress: [{ playerId: target.id }],
  };
  const project = (seenEventIds = new Set()) => projectSerpentSpearGroupResponseDisplayAction({
    group, timeline: [root, response], effects: [effect], players: [owner, target],
    roomCode: "ROOM1", seenEventIds,
  });
  const action = project();
  assert.ok(action);
  assert.equal(action.rootEventId, responseId);
  assert.equal(action.interactionId, identity.interactionId);
  assert.equal(action.rootFrameId, identity.groupFrameId);
  assert.equal(action.sourceId, owner.id);
  assert.equal(action.cardFace.id, cards[0].id);
  assert.deepEqual(action.publicCardEffectFrame.materials.map(({ card }) => card.id), cards.map(({ id }) => id));
  assert.deepEqual(action.motion.freshEventIds, [responseId]);
  assert.deepEqual(project(new Set([responseId])).motion.freshEventIds, [], "seen response identity cannot replay");
  assert.equal(project(new Set([responseId])).publicNoticeEventId, responseId);

  const laterAction = { ...response, id: "later-action", action: "equip", publicSequence: 49 };
  assert.equal(projectSerpentSpearGroupResponseDisplayAction({
    group, timeline: [root, response, laterAction], effects: [effect], players: [owner, target],
    roomCode: "ROOM1", seenEventIds: new Set(),
  }), null, "a later committed card action supersedes the group response frame");
});
