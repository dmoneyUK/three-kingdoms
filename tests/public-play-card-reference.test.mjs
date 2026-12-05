import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { derivePublicInteractionNarration, derivePublicNegationNarration } from "../game/public-activity.ts";
import {
  publicNegationResponseCopy,
  publicPlayCardFaceReferenceForFact,
} from "../app/presentation/projection/public-play-card-reference.ts";

function fact(overrides = {}) {
  const eventId = overrides.eventId ?? "event-1";
  return {
    semantics: "PROVEN",
    visibility: "PUBLIC",
    identity: {
      interactionId: "interaction-1",
      rootFrameId: "root-frame-1",
      checkpointId: "checkpoint-1",
      presentationRevision: 3,
    },
    eventId,
    order: 7,
    resolutionId: "resolution-1",
    frameId: "root-frame-1",
    rootEventId: eventId,
    category: "CARD_PLAYED",
    actorId: "actor-1",
    affectedPlayerIds: ["target-1"],
    label: "Attack",
    effect: { kind: "card_play", label: "Attack" },
    ...overrides,
  };
}

function event(overrides = {}) {
  const eventId = overrides.id ?? "event-1";
  const label = overrides.publicFact?.label ?? "Attack";
  return {
    id: eventId,
    publicSequence: 7,
    type: "card",
    player: "Player One",
    actorId: "actor-1",
    target: "Player Two",
    action: "play",
    card: { id: "physical-1", kind: "Attack", rank: "Q", suit: "♦" },
    resolutionId: "resolution-1",
    presentation: true,
    publicFact: {
      semantics: "PROVEN",
      visibility: "PUBLIC",
      interactionId: "interaction-1",
      frameId: "root-frame-1",
      rootEventId: eventId,
      category: "CARD_PLAYED",
      actorId: "actor-1",
      label,
      effect: { kind: "card_play", label },
    },
    ...overrides,
  };
}

function conversion(overrides = {}) {
  return {
    semantics: "PROVEN",
    effectClass: "CONVERSION",
    effectId: "zhao_yun_dodge_as_attack",
    eventId: "event-1",
    activationOwnerId: "actor-1",
    targetId: "target-1",
    materials: [{ cardId: "physical-1", ownerId: "actor-1", fromZone: "HAND", toZone: "DISCARD" }],
    resultingCardKind: "Attack",
    outcome: "AS_ATTACK",
    ...overrides,
  };
}

function narrationSnapshot(publicEventFacts, stage = "ATTACK_RESPONSE") {
  const identity = {
    interactionId: "interaction-1",
    checkpointId: "checkpoint-1",
    presentationRevision: 3,
  };
  return {
    identity,
    stable: { kind: "SPECIAL", ...identity, decisionActorId: null },
    interaction: {
      semantics: "PROVEN",
      ...identity,
      rootFrameId: "root-frame-1",
      activeFrameId: "root-frame-1",
      parentFrameId: null,
      stage,
      effect: "Attack",
      sourceId: "actor-1",
      targetIds: ["target-1"],
      currentParticipantId: "target-1",
      decisionActorId: null,
      activeResolverId: null,
      activeSourceId: "actor-1",
      activeTargetIds: ["target-1"],
      participantIds: ["actor-1", "target-1"],
      participantRoles: {
        sourceId: "actor-1",
        originalTargetIds: ["target-1"],
        activeTargetIds: ["target-1"],
        currentParticipantId: "target-1",
        decisionActorId: null,
        activeResolverId: null,
        parentParticipantId: null,
        participantIds: ["actor-1", "target-1"],
      },
      continuity: { relation: "ROOT_FRAME", parentFrameId: null },
    },
    publicEventFacts,
  };
}

const narrationPlayers = [
  { id: "actor-1", name: "Test Player 1", seat: 0, alive: true },
  { id: "target-1", name: "Test Player 2", seat: 1, alive: true },
];

test("formats Negation response and exact counter target from their proven physical faces", () => {
  const response = { actorId: "same-name-response", actorName: "Same Name", cardFace: {
    id: "response-face", kind: "Negation", rank: "2", suit: "♣",
  } };
  const rootCounter = publicNegationResponseCopy({
    response,
    countered: {
      actorId: "same-name-root", actorName: "Same Name",
      cardFace: { id: "root-face", kind: "DrawTwo", rank: "Q", suit: "♦" },
      effectiveKind: "DrawTwo",
    },
  });
  assert.equal(rootCounter?.message,
    "Same Name played [2♣ Negation] to counter Same Name's [Q♦ Something Out of Nothing].");
  assert.deepEqual(rootCounter?.segments.filter((segment) => segment.kind === "player").map((segment) => segment.playerId),
    ["same-name-response", "same-name-root"], "same-name roles keep their distinct verified identities");
  assert.equal(rootCounter?.segments.map((segment) => segment.text).join(""), rootCounter?.message);

  const priorNodeCounter = publicNegationResponseCopy({
    response: { ...response, actorId: "second-counter", actorName: "Counter Two", cardFace: {
      id: "second-negation", kind: "Negation", rank: "9", suit: "♣",
    } },
    countered: {
      actorId: "first-counter", actorName: "Counter One",
      cardFace: { id: "first-negation", kind: "Negation", rank: "A", suit: "♥" },
      effectiveKind: "Negation", ordinal: 1,
    },
  });
  assert.equal(priorNodeCounter?.message,
    "Counter Two played [9♣ Negation] to counter Counter One's [A♥ Negation] 1.");

  const convertedRoot = publicNegationResponseCopy({
    response,
    countered: {
      actorId: "converted-root", actorName: "Converted Root",
      cardFace: { id: "physical-conversion-source", kind: "Dismantle", rank: "A", suit: "♠" },
      conversionMaterial: { id: "physical-conversion-source", kind: "Dismantle", rank: "A", suit: "♠" },
      effectiveKind: "Overindulgence",
    },
  });
  assert.equal(convertedRoot?.message,
    "Same Name played [2♣ Negation] to counter Converted Root's [A♠ Burning Bridges] as [Overindulgence].");
  assert.doesNotMatch(convertedRoot?.message ?? "", /virtual|\[A♠ Overindulgence\]/,
    "a converted virtual root face is not presented as a physical card");
  assert.equal(publicNegationResponseCopy({
    response,
    countered: {
      actorId: "root", actorName: "Root",
      cardFace: { id: "unrelated", kind: "Attack", rank: "Q", suit: "♦" },
      conversionMaterial: { id: "other-card", kind: "Dodge", rank: "8", suit: "♥" },
      effectiveKind: "Attack",
    },
  }), null, "mismatched conversion material fails closed");
  assert.equal(publicNegationResponseCopy({
    response: { ...response, cardFace: { id: "not-negation", kind: "Dodge", rank: "2", suit: "♣" } },
    countered: {
      actorId: "root", actorName: "Root",
      cardFace: { id: "root-face", kind: "DrawTwo", rank: "Q", suit: "♦" }, effectiveKind: "DrawTwo",
    },
  }), null, "a non-Negation response cannot claim this formatter");
});

test("the production Negation formatter consumes only the validated root or prior chain node", () => {
  const source = readFileSync(new URL("../app/presentation/projection/negation.ts", import.meta.url), "utf8");
  const start = source.indexOf("export function projectSingleTargetNegationResponses(");
  const end = source.indexOf("\nexport function finalizePublicNegationNarration", start);
  assert.ok(start >= 0 && end > start);
  const projection = source.slice(start, end);
  assert.match(projection, /candidate\.root\.source\.id/);
  assert.match(projection, /candidate\.rootEvent\.card/);
  assert.match(projection, /candidate\.responseNodes\[counterTarget\.index\]/,
    "a prior response uses the exact proof-ordered predecessor node");
  assert.match(projection, /counterTarget\.index === index - 1/,
    "the chain predecessor must be the already verified counter target");
  assert.match(projection, /publicNegationResponseCopy\(/);
  assert.doesNotMatch(projection, /(?:room\.myHand|privateHand|privateCards)/i,
    "the H4 formatter does not consult private card state");
});

test("joins a unique public fact to the exact physical play or equipment face", () => {
  assert.equal(publicPlayCardFaceReferenceForFact(fact(), [event()]), "[Q♦ Attack]");

  const equipmentFact = fact({
    category: "CARD_EQUIPPED",
    label: "Fergana Steed",
    effect: { kind: "equipment_play", label: "Fergana Steed" },
  });
  const equipmentEvent = event({
    action: "equip",
    card: { id: "equipment-1", kind: "FerganaSteed", rank: "K", suit: "♠" },
    publicFact: { ...event().publicFact, category: "CARD_EQUIPPED", label: "Fergana Steed", effect: { kind: "equipment_play", label: "Fergana Steed" } },
  });
  assert.equal(publicPlayCardFaceReferenceForFact(equipmentFact, [equipmentEvent]), "[K♠ Fergana Steed]");
});

test("uses the proven root actor when the exact public root event omits actor metadata", () => {
  const rootFact = fact();
  const rootEvent = event({ actorId: undefined, publicFact: undefined });
  assert.equal(publicPlayCardFaceReferenceForFact(rootFact, [rootEvent]), "[Q♦ Attack]");

  const narration = derivePublicInteractionNarration({
    snapshot: narrationSnapshot([rootFact]),
    players: narrationPlayers,
    interactionId: "interaction-1",
    rootFrameId: "root-frame-1",
    eventId: rootFact.eventId,
    rootEventId: rootFact.eventId,
    publicCardFaceReferenceForFact: (candidate) => publicPlayCardFaceReferenceForFact(candidate, [rootEvent]),
  });
  assert.equal(narration?.headline, "Test Player 1 played [Q♦ Attack] targeting Test Player 2.");
  assert.equal(narration?.accessibleLabel, narration?.headline);
  assert.equal(narration?.headlineSegments.map((segment) => segment.text).join(""), narration?.headline);

  assert.equal(publicPlayCardFaceReferenceForFact(rootFact, [event({ actorId: "other-actor", publicFact: undefined })]), null,
    "an explicit contradictory timeline actor still fails closed");
  assert.equal(publicPlayCardFaceReferenceForFact(fact({ eventId: "child-event", order: 8, rootEventId: "event-1" }), [
    event({ id: "child-event", publicSequence: 8, actorId: undefined, publicFact: undefined }),
  ]), null, "a non-root event without an actor proof still fails closed");
});

test("joins a response event without local publicFact only through its exact public root proof", () => {
  const rootFact = fact();
  const dodgeFact = fact({
    eventId: "dodge-event",
    order: 8,
    rootEventId: rootFact.eventId,
    actorId: "target-1",
    label: "Dodge",
    effect: { kind: "card_play", label: "Dodge" },
  });
  const rootEvent = event({ publicFact: undefined });
  const dodgeEvent = event({
    id: "dodge-event",
    publicSequence: 8,
    actorId: "target-1",
    publicFact: undefined,
    card: { id: "physical-dodge", kind: "Dodge", rank: "8", suit: "♥" },
  });
  const timeline = [rootEvent, dodgeEvent];

  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, timeline), "[8♥ Dodge]");
  const narration = derivePublicInteractionNarration({
    snapshot: narrationSnapshot([rootFact, dodgeFact]),
    players: narrationPlayers,
    interactionId: "interaction-1",
    rootFrameId: "root-frame-1",
    eventId: dodgeFact.eventId,
    rootEventId: rootFact.eventId,
    publicCardFaceReferenceForFact: (candidate) => publicPlayCardFaceReferenceForFact(candidate, timeline),
  });
  assert.match(narration?.headline ?? "", /\[8♥ Dodge\]/);
  assert.equal(narration?.accessibleLabel, narration?.headline);
  assert.equal(narration?.compactHeadline, narration?.headline);
  assert.equal(narration?.headlineSegments.map((segment) => segment.text).join(""), narration?.headline);

  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, [dodgeEvent]), null,
    "a child fact without its unique root event fails closed");
  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, [rootEvent, dodgeEvent, { ...rootEvent }]), null,
    "a duplicate root identity fails closed");
  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, [
    rootEvent, { ...event({ id: "ambiguous-root-order", publicFact: undefined }) }, dodgeEvent,
  ]), null, "a duplicate public root order fails closed");
  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, [
    { ...rootEvent, publicSequence: 8 }, dodgeEvent,
  ]), null, "a root must precede the exact response order");
  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, [
    { ...rootEvent, resolutionId: "other-resolution" }, dodgeEvent,
  ]), null, "a present root resolution must match the proven fact");
  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, [
    { ...rootEvent, presentation: false }, dodgeEvent,
  ]), null, "a hidden root cannot establish public response causality");
  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, [
    rootEvent, { ...dodgeEvent, actorId: "actor-1" },
  ]), null, "a contradictory response actor fails closed");
  assert.equal(publicPlayCardFaceReferenceForFact(dodgeFact, [
    rootEvent, { ...dodgeEvent, actorId: undefined },
  ]), null, "a response still requires event-bound actor identity");
});

test("formats explicit conversions from only their exact proven physical materials", () => {
  const single = event({
    card: { id: "physical-1", kind: "Dodge", rank: "8", suit: "♠" },
    playedAs: "attack",
    publicCardEffects: [conversion()],
  });
  assert.equal(publicPlayCardFaceReferenceForFact(fact(), [single]), "[8♠ Dodge] AS [Attack]");
  const directConversionNarration = derivePublicInteractionNarration({
    snapshot: narrationSnapshot([fact()]),
    players: narrationPlayers,
    interactionId: "interaction-1",
    rootFrameId: "root-frame-1",
    eventId: "event-1",
    rootEventId: "event-1",
    publicCardFaceReferenceForFact: (candidate) => publicPlayCardFaceReferenceForFact(candidate, [single]),
  });
  assert.equal(directConversionNarration?.headline, "Test Player 1 played [8♠ Dodge] AS [Attack] targeting Test Player 2.");
  assert.equal(directConversionNarration?.compactHeadline, directConversionNarration?.headline);
  assert.equal(directConversionNarration?.accessibleLabel, directConversionNarration?.headline);
  assert.equal(directConversionNarration?.headlineSegments.map((segment) => segment.text).join(""), directConversionNarration?.headline);

  const group = event({
    type: "cards",
    card: undefined,
    cards: [
      { id: "material-1", kind: "Dodge", rank: "3", suit: "♣" },
      { id: "material-2", kind: "Peach", rank: "9", suit: "♥" },
    ],
    playedAs: "attack",
    publicCardEffects: [conversion({
      effectId: "serpent_spear_attack",
      materials: [
        { cardId: "material-1", ownerId: "actor-1", fromZone: "HAND", toZone: "DISCARD" },
        { cardId: "material-2", ownerId: "actor-1", fromZone: "HAND", toZone: "DISCARD" },
      ],
      attackContext: { kind: "DIRECT_ATTACK", providerId: "actor-1", semanticActorId: "actor-1", targetId: "target-1" },
    })],
  });
  const serpentMaterials = "[3♣ Dodge] and [9♥ Peach] AS [Attack]";
  assert.equal(publicPlayCardFaceReferenceForFact(fact(), [group]), serpentMaterials);
  const serpentNarration = derivePublicInteractionNarration({
    snapshot: narrationSnapshot([fact()]),
    players: narrationPlayers,
    interactionId: "interaction-1",
    rootFrameId: "root-frame-1",
    eventId: "event-1",
    rootEventId: "event-1",
    publicCardFaceReferenceForFact: (candidate) => publicPlayCardFaceReferenceForFact(candidate, [group]),
  });
  assert.equal(serpentNarration?.headline, `Test Player 1 played ${serpentMaterials} targeting Test Player 2.`);
  assert.equal(serpentNarration?.accessibleLabel, serpentNarration?.headline);
});

test("narration consumes only the optional fact-scoped physical face and preserves kind-only fallback", () => {
  const root = fact();
  const snapshot = narrationSnapshot([root]);
  const base = { snapshot, players: narrationPlayers, rootEventId: root.eventId, interactionId: "interaction-1", rootFrameId: "root-frame-1", eventId: root.eventId };
  assert.equal(derivePublicInteractionNarration(base)?.headline,
    "Test Player 1 played [Attack] targeting Test Player 2.");
  const faceResolver = (candidate) => candidate.eventId === root.eventId ? "[Q♦ Attack]" : null;
  const narrated = derivePublicInteractionNarration({ ...base, publicCardFaceReferenceForFact: faceResolver });
  assert.equal(narrated?.headline, "Test Player 1 played [Q♦ Attack] targeting Test Player 2.");
  assert.equal(narrated?.compactHeadline, narrated?.headline);
  assert.equal(narrated?.accessibleLabel, narrated?.headline);
  assert.equal(narrated?.headlineSegments.map((segment) => segment.kind === "text" ? segment.text : segment.text).join(""), narrated?.headline);

  const negationSnapshot = narrationSnapshot([root], "NEGATION");
  const negationBase = { snapshot: negationSnapshot, players: narrationPlayers, rootEventId: root.eventId };
  assert.equal(derivePublicNegationNarration(negationBase)?.headline,
    "Test Player 1 played [Attack] targeting Test Player 2.");
  assert.equal(derivePublicNegationNarration({ ...negationBase, publicCardFaceReferenceForFact: faceResolver })?.headline,
    "Test Player 1 played [Q♦ Attack] targeting Test Player 2.");

  const cancelled = { ...root, eventId: "cancelled", order: 8, category: "EFFECT_CANCELLED", actorId: "target-1", effect: { kind: "cancel_effect", label: "Attack" } };
  const settled = derivePublicNegationNarration({
    ...negationBase,
    snapshot: narrationSnapshot([root, cancelled], "NEGATION"),
    publicCardFaceReferenceForFact: faceResolver,
  });
  assert.equal(settled?.headline, "Test Player 2's [Negation] cancels Test Player 1's [Attack] effect on Test Player 2.",
    "settlement copy remains kind-only when the latest fact is not the root play");
});

test("fails closed for absent, mismatched, duplicate, private, or non-play evidence", () => {
  const baseFact = fact();
  const baseEvent = event();
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, []), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [baseEvent, { ...baseEvent }]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [baseEvent, { ...event({ id: "other", publicSequence: 7 }) }]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ publicSequence: 8 })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(fact({ actorId: "other-actor" }), [baseEvent]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(fact({ rootEventId: "other-root" }), [baseEvent]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(fact({ resolutionId: "other-resolution" }), [baseEvent]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(fact({ label: "Dodge", effect: { kind: "card_play", label: "Dodge" } }), [baseEvent]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ presentation: false })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ privateToPlayerId: "actor-1" })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ privateHandTransfer: { semantics: "PRIVATE_PROVEN" } })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ drawPlayerId: "actor-1" })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ action: "draw", drawPlayerId: "actor-1" })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ action: "gain" })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ action: "private_loss" })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({
    publicFact: { ...event().publicFact, visibility: "PRIVATE" },
  })]), null);
});

test("falls back when a direct face or conversion proof is incomplete or ambiguous", () => {
  const baseFact = fact();
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ card: { id: "physical-1", kind: "Attack", rank: "Z", suit: "♦" } })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({ type: "cards", card: undefined, cards: [event().card] })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({
    card: { id: "physical-1", kind: "Dodge", rank: "8", suit: "♠" },
    playedAs: "attack",
    publicCardEffects: [conversion({ materials: [] })],
  })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({
    card: { id: "physical-1", kind: "Dodge", rank: "8", suit: "♠" },
    playedAs: "attack",
    publicCardEffects: [conversion(), conversion()],
  })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({
    card: { id: "physical-1", kind: "Dodge", rank: "8", suit: "♠" },
    playedAs: "attack",
    publicCardEffects: [conversion({ targetId: "other-target" })],
  })]), null);
  assert.equal(publicPlayCardFaceReferenceForFact(baseFact, [event({
    card: { id: "physical-1", kind: "Dodge", rank: "8", suit: "♠" },
    playedAs: "attack",
    publicCardEffects: [conversion({ rootEventId: "other-root", rootResolutionId: "root-resolution" })],
  })]), null);
});
