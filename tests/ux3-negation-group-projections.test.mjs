import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDuelNegationPublicAction,
  buildSingleTargetNegationPublicAction,
  canProjectSingleTargetReactionStage,
  finalizePublicNegationNarration,
  projectDuelNegationProofCandidate,
  projectProvenDuelNegationSettlement,
  projectSingleTargetNegationProofCandidates,
  projectSingleTargetNegationResponses,
  projectSingleTargetNegationSettlement,
  singleTargetNegationActionKey,
} from "../app/presentation/projection/negation.ts";
import {
  deriveGroupTargetNegationNarration,
  projectBumperHarvestRootCandidate,
  projectBumperHarvestSettlementCandidate,
  projectGroupSettlementCandidate,
  projectGroupTargetBranchCandidate,
  projectHalberdOrderedRootCandidate,
  projectHarvestEffectRecipient,
  projectOathRecoveryCandidate,
  projectOathSimultaneousRootCandidate,
} from "../app/presentation/projection/group-harvest.ts";
import { buildPreAcquisitionPublicAction, selectPreAcquisitionPublicAction } from "../app/presentation/projection/public-action.ts";
import { isLocalOathNegation, isLocalOathSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { verifiedAmbushmentConversionFrameForEvent } from "../app/presentation/proofs/hero-skill-proofs.ts";

const playerList = [
  { id: "source", name: "Source", hero: "gan-ning" },
  { id: "target", name: "Target" },
  { id: "target-two", name: "Target Two" },
  { id: "responder", name: "Responder" },
];

function card(id, kind, suit = "♠", rank = "7") {
  return { id, kind, suit, rank };
}

function playEvent(id, playerId, playerName, targetName, cardFace, resolutionId, extra = {}) {
  return {
    type: "card", id, player: playerName, actorId: playerId, target: targetName,
    action: "play", card: cardFace, resolutionId, ...extra,
  };
}

function singleTargetFixture({ cardKind = "Dismantle", depth = 2, rootEvent: suppliedRoot, responseEvents = [] } = {}) {
  const rootEvent = suppliedRoot ?? playEvent(
    "single-root", "source", "Source", "Target", card("single-root-card", cardKind), "single-root-resolution",
  );
  const responseActors = ["target", "responder"];
  const responses = responseEvents.length ? responseEvents : Array.from({ length: depth }, (_, index) => {
    const actorId = responseActors[index % responseActors.length];
    const actor = playerList.find((player) => player.id === actorId);
    return playEvent(
      "single-response-" + (index + 1), actorId, actor.name, "Source",
      card("single-negation-" + (index + 1), "Negation", index === 0 ? "♣" : "♥", index === 0 ? "4" : "J"),
      "single-response-resolution-" + (index + 1),
    );
  });
  const nodes = responses.map((event, index) => ({
    eventId: event.id,
    resolutionId: event.resolutionId,
    actor: { id: event.actorId, name: event.player, known: true },
    cardKind: "Negation",
    counterTarget: index === 0 ? { kind: "ROOT" } : { kind: "NEGATION_NODE", index: index - 1 },
  }));
  const chain = {
    visible: true,
    interactionId: "single-interaction",
    publicEventLinks: {
      root: { eventId: rootEvent.id, resolutionId: rootEvent.resolutionId },
      nodes: responses.map((event) => ({ eventId: event.id, resolutionId: event.resolutionId })),
    },
    negationNodes: nodes,
    rootEffectState: nodes.length % 2 === 0 ? "ACTIVE" : "BLOCKED",
    root: {
      effect: cardKind, cardKind,
      source: { id: "source", name: "Source", known: true },
      targets: cardKind === "Duel"
        ? [{ id: "target", name: "Target", known: true }, { id: "source", name: "Source", known: true }]
        : [{ id: "target", name: "Target", known: true }],
    },
  };
  const stage = {
    reactionChainRootCard: { cardKind, sourceId: "source", targetId: "target" },
  };
  return {
    rootEvent, responses, nodes, chain, stage,
    timeline: [rootEvent, ...responses],
    players: playerList.map(({ id, name }) => ({ id, name })),
  };
}

function singleCandidate(fixture) {
  return projectSingleTargetNegationProofCandidates({
    stage: fixture.stage, chain: fixture.chain, timeline: fixture.timeline, players: fixture.players,
    ambushmentRootProof: null, captivatingRootProof: null,
  });
}

test("Borrowed Sword retains its proven reaction stage through choice and forced action", () => {
  const chain = (cardKind) => ({ rootCard: { cardKind } });
  assert.equal(canProjectSingleTargetReactionStage({ stage: "NEGATION", reactionChain: null }), true);
  for (const stage of ["SEQUENTIAL_CHOICE", "FORCED_ACTION"]) {
    assert.equal(canProjectSingleTargetReactionStage({ stage, reactionChain: chain("BorrowedSword") }), true);
    assert.equal(canProjectSingleTargetReactionStage({ stage, reactionChain: chain("Dismantle") }), false);
    assert.equal(canProjectSingleTargetReactionStage({ stage, reactionChain: null }), false);
  }
  assert.equal(canProjectSingleTargetReactionStage({ stage: "DAMAGE", reactionChain: chain("BorrowedSword") }), false);
});

test("D2 single-target Negation preserves parity, ordered physical responses and rejects duplicate bindings", () => {
  const fixture = singleTargetFixture({ depth: 2 });
  const [candidate] = singleCandidate(fixture);
  assert.ok(candidate);
  assert.equal(candidate.chain.rootEffectState, "ACTIVE");
  assert.equal(candidate.responseNodes[0].node.counterTarget.kind, "ROOT");
  assert.equal(candidate.responseNodes[1].node.counterTarget.index, 0);
  assert.equal(candidate.responseNodes[0].actor.id, "target");
  assert.equal(candidate.responseNodes[1].actor.id, "responder");

  const responses = projectSingleTargetNegationResponses({ candidate });
  assert.deepEqual(responses.map(({ eventId, actorId, ordinal, cardFace }) => ({
    eventId, actorId, ordinal, id: cardFace.id, suit: cardFace.suit, rank: cardFace.rank,
  })), [
    { eventId: "single-response-1", actorId: "target", ordinal: 1, id: "single-negation-1", suit: "♣", rank: "4" },
    { eventId: "single-response-2", actorId: "responder", ordinal: 2, id: "single-negation-2", suit: "♥", rank: "J" },
  ]);
  assert.match(responses[1].publicNotice ?? "",
    /Responder played \[J♥ Negation\] to counter Target's \[4♣ Negation\] 1\./);
  assert.equal(singleTargetNegationActionKey(candidate), "single-interaction:single-root:ACTIVE:single-response-1:target:single-response-2:responder");

  const wrongParity = { ...fixture, chain: { ...fixture.chain, rootEffectState: "BLOCKED" } };
  assert.deepEqual(singleCandidate(wrongParity), [], "a two-node chain cannot claim BLOCKED root state");
  const duplicateEvent = { ...fixture, timeline: [...fixture.timeline, { ...fixture.responses[1] }] };
  assert.deepEqual(singleCandidate(duplicateEvent), [], "duplicate event identity fails closed");
  const duplicateCard = {
    ...fixture,
    timeline: [fixture.rootEvent, fixture.responses[0], { ...fixture.responses[1], card: fixture.responses[0].card }],
  };
  assert.deepEqual(singleCandidate(duplicateCard), [], "one physical Negation cannot fill two nodes");
  const wrongRootTarget = {
    ...fixture,
    stage: { reactionChainRootCard: { ...fixture.stage.reactionChainRootCard, targetId: "target-two" } },
  };
  assert.deepEqual(singleCandidate(wrongRootTarget), [], "root target order remains bound to the presented chain");
});

test("D2 Duel Negation binds the current and original participant order and builds the existing public action", () => {
  const fixture = singleTargetFixture({ cardKind: "Duel", depth: 1 });
  const [candidate] = singleCandidate(fixture);
  assert.ok(candidate);
  const base = {
    candidate, stage: "NEGATION", hasInteraction: true, rootFrameId: "duel-frame",
    interactionId: "single-interaction", sourceId: "source", currentParticipantId: "target",
    activeTargetIds: ["target"], originalTargetIds: ["target", "source"],
  };
  const duelCandidate = projectDuelNegationProofCandidate(base);
  assert.equal(duelCandidate, candidate);
  assert.equal(projectDuelNegationProofCandidate({ ...base, originalTargetIds: ["source", "target"] }), null);
  assert.equal(projectDuelNegationProofCandidate({ ...base, currentParticipantId: "responder" }), null);

  const action = buildDuelNegationPublicAction({
    candidate: duelCandidate, stageOpen: true, rootFrameId: "duel-frame", checkpointId: "cp",
    presentationRevision: 3, roomCode: "room", narration: null,
    responses: projectSingleTargetNegationResponses({ candidate: duelCandidate }),
    seenEventIds: new Set(), counterReadExiting: false,
  });
  assert.equal(action?.cardKind, "Duel");
  assert.equal(action?.rootEventId, fixture.rootEvent.id);
  assert.equal(action?.responses?.[0].cardFace.id, fixture.responses[0].card.id);
});

test("D2 canonical Ambushment proof permits only the exact converted public Dismantle root", () => {
  const sourceCard = card("qixi-material", "FerganaSteed", "♠", "K");
  const rawEffect = {
    semantics: "PROVEN", effectId: "gan_ning_qixi", effectClass: "CONVERSION",
    activationOwnerId: "source", materials: [{ cardId: sourceCard.id, ownerId: "source", fromZone: "HAND", toZone: "DISCARD" }],
    targetId: "target", resultingCardKind: "Dismantle", outcome: "AS_DISMANTLE",
  };
  const rootEvent = playEvent("qixi-root", "source", "Source", "Target", sourceCard, "qixi-resolution", {
    publicCardEffects: [rawEffect],
  });
  const canonicalProof = verifiedAmbushmentConversionFrameForEvent(
    [rootEvent], [{ ...rawEffect, eventId: rootEvent.id, cards: [sourceCard] }],
    playerList, rootEvent.id, sourceCard.id,
  );
  assert.ok(canonicalProof, "the existing W1 proof owner accepts the converted physical play");
  const fixture = singleTargetFixture({ cardKind: "Dismantle", depth: 0, rootEvent });
  const [convertedCandidate] = projectSingleTargetNegationProofCandidates({
    stage: fixture.stage, chain: fixture.chain, timeline: fixture.timeline, players: fixture.players,
    ambushmentRootProof: canonicalProof, captivatingRootProof: null,
  });
  assert.ok(convertedCandidate);
  assert.equal(convertedCandidate.rootEvent.card.id, sourceCard.id);
  assert.equal(convertedCandidate.rootEvent.card.kind, "FerganaSteed");
  assert.deepEqual(projectSingleTargetNegationProofCandidates({
    stage: fixture.stage, chain: fixture.chain, timeline: fixture.timeline, players: fixture.players,
    ambushmentRootProof: null, captivatingRootProof: null,
  }), [], "an unproved effective-kind mismatch is rejected");
});

function oathFixture(depth = 1) {
  const rootEvent = playEvent("oath-root", "source", "Source", "everyone", card("oath-card", "Oath"), "oath-resolution");
  const responses = Array.from({ length: depth }, (_, index) => {
    const actor = playerList[index + 1];
    return playEvent(
      "oath-negation-" + (index + 1), actor.id, actor.name, "Source",
      card("oath-negation-card-" + (index + 1), "Negation", index ? "♦" : "♣", index ? "Q" : "3"),
      "oath-negation-resolution-" + (index + 1),
    );
  });
  const nodes = responses.map((event, index) => ({
    nodeId: "oath-node-" + (index + 1), interactionId: "oath-interaction", frameId: "oath-active",
    causedByNodeId: index ? "oath-node-" + index : null, actorId: event.actorId,
    kind: "CARD_PLAY", object: { type: "card", cardKind: "Negation" },
  }));
  const scope = {
    semantics: "PROVEN", cardKind: "Oath", interactionId: "oath-interaction",
    rootFrameId: "oath-root-frame", activeFrameId: "oath-active", checkpointId: "oath-cp",
    presentationRevision: 6, rootEventId: rootEvent.id, rootResolutionId: rootEvent.resolutionId,
    effectState: depth % 2 ? "BLOCKED" : "ACTIVE", sourceId: "source", recipientIds: ["target", "target-two"],
  };
  const chain = {
    semantics: "PROVEN", interactionId: scope.interactionId, frameId: scope.activeFrameId,
    rootCard: null, nodes,
    publicNodeEventLinks: responses.map((event, index) => ({
      nodeId: nodes[index].nodeId, eventId: event.id, resolutionId: event.resolutionId,
    })),
  };
  const players = playerList.map(({ id, name }) => ({ id, name }));
  return {
    rootEvent, responses, scope, chain, timeline: [rootEvent, ...responses],
    input: {
      scope, chain, hasInteraction: true, stage: "NEGATION", interactionId: scope.interactionId,
      rootFrameId: scope.rootFrameId, activeFrameId: scope.activeFrameId, checkpointId: scope.checkpointId,
      presentationRevision: scope.presentationRevision, sourceId: scope.sourceId,
      timeline: [rootEvent, ...responses], players,
    },
  };
}

test("D2 Oath committed recovery binds the original root and simultaneous recipients", () => {
  const fixture = oathFixture(0);
  fixture.scope.activeFrameId = fixture.scope.rootFrameId;
  fixture.chain.frameId = fixture.scope.rootFrameId;
  const identity = { interactionId: fixture.scope.interactionId, rootFrameId: fixture.scope.rootFrameId,
    checkpointId: "recovery-checkpoint", presentationRevision: 7 };
  const ids = ["target-two", "target"];
  const outcome = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "oath-result", identity,
    order: 2, rootEventId: fixture.rootEvent.id, frameId: identity.rootFrameId, category: "EFFECT_APPLIED",
    actorId: "source", affectedPlayerIds: ids, source: { kind: "card", label: "Oath of the Peach Garden" },
    changes: ids.map(playerId => ({ kind: "HP_RECOVERED", playerId, amount: 1 })) };
  const fact = { ...outcome, committedOutcome: outcome };
  const result = { type: "message", id: outcome.eventId, resolutionId: fixture.rootEvent.resolutionId,
    publicSequence: 2, finalResult: true, publicFact: { semantics: "PROVEN", visibility: "PUBLIC",
      category: outcome.category, rootEventId: outcome.rootEventId, frameId: outcome.frameId, actorId: "source",
      affectedPlayerIds: ids, committedIdentity: identity, committedOutcome: { source: outcome.source, changes: outcome.changes } } };
  fixture.rootEvent.publicSequence = 1;
  const players = fixture.input.players.map((player, seat) => ({ ...player, seat, alive: true, isBot: false, isTestPlayer: false }));
  const snapshot = { publicEventFacts: [], retainedPublicEventFacts: [fact] };
  const timeline = [fixture.rootEvent, result];
  const projection = projectOathRecoveryCandidate({ snapshot, timeline, players });
  assert.ok(projection);
  assert.deepEqual(projection.recipientIds, ids); // The proof order is not seat order.
  assert.equal(projection.latest, true);
  const plan = selectPreAcquisitionPublicAction({ oathRecovery: projection });
  const action = buildPreAcquisitionPublicAction(plan, { roomCode: "ROOM", seenEventIds: new Set() });
  assert.equal(action.rootEventId, fixture.rootEvent.id);
  assert.equal(action.settlement, undefined); // No fabricated group settlement.
  assert.equal(action.publicInteractionNarration.eventId, result.id);
  assert.match(action.publicInteractionNarration.headline, /Target Two/);
  const badFrame = structuredClone(timeline);
  badFrame[1].publicFact.frameId = "other-frame";
  assert.equal(projectOathRecoveryCandidate({ snapshot, timeline: badFrame, players }), null);
  const badRecipients = structuredClone(timeline);
  badRecipients[1].publicFact.committedOutcome.changes[0].playerId = "source";
  assert.equal(projectOathRecoveryCandidate({ snapshot, timeline: badRecipients, players }), null);

  const before = { code: "ROOM", meId: "source", status: "playing", phase: "response", turnSeat: 0,
    actionRevision: "before", players, timeline, timelineHistory: timeline,
    presentationSnapshot: { ...snapshot, oathRecipientScope: fixture.scope, reactionChain: fixture.chain,
      interaction: { semantics: "PROVEN", stage: "NEGATION", sourceId: "source", interactionId: fixture.scope.interactionId,
        rootFrameId: fixture.scope.rootFrameId, activeFrameId: fixture.scope.rootFrameId, checkpointId: fixture.scope.checkpointId,
        presentationRevision: fixture.scope.presentationRevision } } };
  const after = { ...before, phase: "play-struck", isMyTurn: true, actionRevision: "after",
    currentAction: { kind: "turn", actorId: "source" }, presentationSnapshot: snapshot };
  const priorDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    assert.equal(isLocalOathNegation(before), true);
    assert.equal(isLocalOathSuccessor(before, after), true);
    assert.equal(isLocalOathSuccessor(before, { ...after, meId: "target" }), false);
    assert.equal(isLocalOathSuccessor({ ...before, presentationSnapshot: { ...before.presentationSnapshot,
      oathRecipientScope: { ...fixture.scope, recipientIds: ["target"] } } }, after), false);
  } finally {
    if (priorDocument) Object.defineProperty(globalThis, "document", priorDocument);
    else delete globalThis.document;
  }
});

test("D2 Oath projection retains recipient order and committed Negation actor/card identity", () => {
  const fixture = oathFixture(2);
  const candidate = projectOathSimultaneousRootCandidate(fixture.input);
  assert.ok(candidate);
  assert.deepEqual(candidate.recipients, [
    { playerId: "target", playerName: "Target" },
    { playerId: "target-two", playerName: "Target Two" },
  ]);
  assert.deepEqual(candidate.responses.map(({ actorId, ordinal, cardFace }) => ({
    actorId, ordinal, cardId: cardFace.id, suit: cardFace.suit, rank: cardFace.rank,
  })), [
    { actorId: "target", ordinal: 1, cardId: "oath-negation-card-1", suit: "♣", rank: "3" },
    { actorId: "target-two", ordinal: 2, cardId: "oath-negation-card-2", suit: "♦", rank: "Q" },
  ]);
  assert.equal(projectOathSimultaneousRootCandidate({
    ...fixture.input,
    timeline: [...fixture.timeline, { ...fixture.responses[0] }],
  }), null, "duplicate public event links are ambiguous");
  assert.equal(projectOathSimultaneousRootCandidate({
    ...fixture.input,
    timeline: fixture.timeline.map((event) => event.id === fixture.responses[0].id
      ? { ...event, privateToPlayerId: "target-two" } : event),
  }), null, "a private response cannot enter the public Oath chain");
});

function harvestFixture({ negation = false, privateResponse = false } = {}) {
  const rootEvent = playEvent("harvest-root", "source", "Source", "Targets", card("harvest-card", "BumperHarvest"), "harvest-resolution");
  const response = playEvent("harvest-negation", "target", "Target", "Source",
    card("harvest-negation-card", "Negation", "♦", "9"), "harvest-negation-resolution",
    privateResponse ? { privateToPlayerId: "target-two" } : {});
  const progress = {
    semantics: "PROVEN", interactionId: "harvest-interaction", rootFrameId: "harvest-root-frame",
    activeFrameId: negation ? "harvest-child-frame" : "harvest-root-frame",
    checkpointId: "harvest-cp", presentationRevision: 4, sourceId: "source",
    rootEventId: rootEvent.id, rootResolutionId: rootEvent.resolutionId, rootCardId: rootEvent.card.id,
    targetIds: ["target"], currentParticipantId: "target",
    ...(negation ? { currentEffectState: "BLOCKED" } : {}),
    participants: [{ playerId: "target", order: 1, status: "CURRENT" }],
  };
  const chain = negation ? {
    semantics: "PROVEN", interactionId: progress.interactionId, frameId: progress.activeFrameId,
    rootCard: null,
    nodes: [{
      nodeId: "harvest-negation-node", interactionId: progress.interactionId,
      frameId: progress.activeFrameId, causedByNodeId: null, actorId: "target",
      kind: "CARD_PLAY", object: { type: "card", cardKind: "Negation" },
    }],
    publicNodeEventLinks: [{ nodeId: "harvest-negation-node", eventId: response.id, resolutionId: response.resolutionId }],
  } : null;
  const timeline = [rootEvent, ...(negation ? [response] : [])];
  const input = {
    progress, validatedProgress: progress, stage: negation ? "NEGATION" : "SEQUENTIAL_CHOICE",
    continuityRelation: negation ? "CHILD_FRAME" : "ROOT_FRAME", hasInteraction: true,
    interactionId: progress.interactionId, rootFrameId: progress.rootFrameId,
    activeFrameId: progress.activeFrameId, checkpointId: progress.checkpointId,
    presentationRevision: progress.presentationRevision, sourceId: progress.sourceId,
    currentParticipantId: progress.currentParticipantId,
    snapshotInteraction: {
      targetIds: progress.targetIds,
      rootOrigin: negation ? { frameId: progress.rootFrameId, effect: "BumperHarvest", targetIds: progress.targetIds } : null,
      decisionActorId: negation ? null : "target", activeResolverId: negation ? null : "target",
    },
    reactionChain: chain, timeline, players: playerList.map(({ id, name }) => ({ id, name })),
  };
  return { input, progress, rootEvent, response, timeline };
}

test("D2 Harvest projection exposes only the proven current participant and rejects private responses", () => {
  const rootFixture = harvestFixture();
  const root = projectBumperHarvestRootCandidate(rootFixture.input);
  assert.ok(root);
  assert.deepEqual(root.targets.map(({ playerId, playerName, status }) => ({ playerId, playerName, status })), [
    { playerId: "target", playerName: "Target", status: "CURRENT" },
  ]);
  assert.equal(projectHarvestEffectRecipient(root, "SEQUENTIAL_CHOICE"), null);

  const negationFixture = harvestFixture({ negation: true });
  const active = projectBumperHarvestRootCandidate(negationFixture.input);
  assert.ok(active);
  assert.deepEqual(projectHarvestEffectRecipient(active, "NEGATION"), {
    participantId: "target", participantName: "Target",
  });
  assert.equal(active.responses[0].cardFace.id, "harvest-negation-card");
  assert.equal(projectBumperHarvestRootCandidate(harvestFixture({ negation: true, privateResponse: true }).input), null);
});

function groupFixture({ depth = 1, privateResponse = false, wrongProgressOrder = false } = {}) {
  const rootEvent = playEvent("group-root", "source", "Source", "Targets", card("group-card", "RainingArrows"), "group-resolution");
  const response = playEvent("group-negation", "target-two", "Target Two", "Source",
    card("group-negation-card", "Negation", "♥", "10"), "group-negation-resolution",
    privateResponse ? { privateToPlayerId: "target" } : { publicSequence: 12 });
  const targetIds = ["target", "target-two"];
  const participants = [
    { playerId: "target", order: 1, status: "RESOLVED", outcome: "AVOIDED" },
    { playerId: "target-two", order: 2, status: "CURRENT" },
  ];
  const group = {
    cardKind: "RainingArrows", resolutionSemantics: "GROUP",
    interactionId: "group-interaction", groupFrameId: "group-root-frame", activeFrameId: "group-active-frame",
    checkpointId: "group-cp", presentationRevision: 8, targetIds, currentParticipantId: "target-two",
    participants: wrongProgressOrder ? [...participants].reverse() : participants,
    rootCardProof: {
      semantics: "PROVEN", relation: "GROUP_ROOT_CARD", interactionId: "group-interaction",
      groupFrameId: "group-root-frame", rootEventId: rootEvent.id, rootEventResolutionId: rootEvent.resolutionId,
      rootCardId: rootEvent.card.id, sourceId: "source", cardKind: "RainingArrows", targetIds,
    },
  };
  const chainNodes = depth ? [{
    eventId: response.id, resolutionId: response.resolutionId,
    actor: { id: "target-two", name: "Target Two", known: true }, cardKind: "Negation",
    counterTarget: { kind: "GROUP_TARGET_EFFECT", targetId: "target-two" },
  }] : [];
  const chain = {
    visible: true, interactionId: group.interactionId, rootEffectState: null,
    root: {
      effect: "Raining Arrows", cardKind: null,
      source: { id: "source", name: "Source", known: true },
      targets: targetIds.map((id) => ({ id, name: playerList.find((player) => player.id === id).name, known: true })),
    },
    groupTargetEffectScope: {
      semantics: "PROVEN", relation: "GROUP_TARGET_EFFECT", interactionId: group.interactionId,
      groupFrameId: group.groupFrameId, activeFrameId: group.activeFrameId, checkpointId: group.checkpointId,
      presentationRevision: group.presentationRevision, sourceId: "source", cardKind: "RainingArrows",
      targetId: "target-two", effectState: depth % 2 ? "BLOCKED" : "ACTIVE",
    },
    negationNodes: chainNodes,
  };
  const fact = {
    semantics: "PROVEN", visibility: "PUBLIC",
    identity: { interactionId: group.interactionId, rootFrameId: group.groupFrameId, presentationRevision: group.presentationRevision },
    frameId: group.groupFrameId, rootEventId: rootEvent.id, category: "CARD_PLAYED",
    effect: { kind: "card_play", label: "Negation" }, order: 12, eventId: response.id,
    actorId: "target-two", resolutionId: response.resolutionId,
  };
  const input = {
    group, rootOrigin: null, stage: "NEGATION", continuityRelation: "SAME_FRAME", hasInteraction: true,
    interactionId: group.interactionId, rootFrameId: group.groupFrameId, activeFrameId: group.activeFrameId,
    checkpointId: group.checkpointId, presentationRevision: group.presentationRevision,
    sourceId: "source", currentParticipantId: "target-two",
    groupParticipantProgress: wrongProgressOrder ? [...participants].reverse() : participants,
    negationChain: chain, publicEventFacts: depth ? [fact] : [
      { ...fact, visibility: "PRIVATE", eventId: "private-history", order: 13 },
    ],
    timeline: [rootEvent, ...(depth ? [response] : [])],
    players: playerList.map(({ id, name }) => ({ id, name })),
  };
  return { input, group, rootEvent, response, participants };
}

test("D2 Group projection preserves target order, scoped response identity, public history and parity narration", () => {
  const active = groupFixture({ depth: 0 });
  const open = projectGroupTargetBranchCandidate(active.input);
  assert.ok(open);
  const openNarration = deriveGroupTargetNegationNarration(open);
  assert.equal(openNarration?.rootEffectState, "ACTIVE");
  assert.match(openNarration?.headline ?? "", /Target Two/);
  assert.equal(open.responseHistory.length, 0);

  const blocked = groupFixture({ depth: 1 });
  const candidate = projectGroupTargetBranchCandidate(blocked.input);
  assert.ok(candidate);
  assert.equal(candidate.responses[0].actorName, "Target Two");
  assert.deepEqual({
    id: candidate.responses[0].cardFace.id,
    suit: candidate.responses[0].cardFace.suit,
    rank: candidate.responses[0].cardFace.rank,
    target: candidate.responses[0].counterTarget.targetId,
  }, { id: "group-negation-card", suit: "♥", rank: "10", target: "target-two" });
  assert.equal(candidate.responseHistory[0].eventId, blocked.response.id);
  const narration = deriveGroupTargetNegationNarration(candidate);
  assert.equal(narration?.rootEffectState, "BLOCKED");
  assert.match(narration?.headline ?? "", /Target Two's Negation/);

  assert.equal(projectGroupTargetBranchCandidate(groupFixture({ depth: 1, privateResponse: true }).input), null,
    "private Negation cannot satisfy a shared public chain");
  assert.equal(projectGroupTargetBranchCandidate(groupFixture({ depth: 0, wrongProgressOrder: true }).input), null,
    "progress must remain in exact participant order");
  const staleScope = {
    ...blocked.input,
    negationChain: {
      ...blocked.input.negationChain,
      groupTargetEffectScope: { ...blocked.input.negationChain.groupTargetEffectScope, activeFrameId: "stale-frame" },
    },
  };
  assert.equal(projectGroupTargetBranchCandidate(staleScope), null, "stale child scope is rejected");
});

test("D2 ordered Halberd root and GROUP settlement preserve exact source, physical root and participants", () => {
  const rootEvent = playEvent("halberd-root", "source", "Source", "Target", card("halberd-card", "Attack", "♠", "8"), "halberd-resolution");
  const targetIds = ["target", "target-two"];
  const group = {
    cardKind: "SkyPiercingHalberdAttack", resolutionSemantics: "ORDERED",
    interactionId: "halberd-interaction", groupFrameId: "halberd-frame", activeFrameId: "halberd-frame",
    checkpointId: "halberd-cp", presentationRevision: 2, targetIds, currentParticipantId: "target",
    participants: [
      { playerId: "target", order: 1, status: "CURRENT" },
      { playerId: "target-two", order: 2, status: "PENDING" },
    ],
    orderedAttackRoot: {
      semantics: "PROVEN", relation: "ORDERED_ATTACK_ROOT", resolutionSemantics: "ORDERED",
      interactionId: "halberd-interaction", groupFrameId: "halberd-frame",
      rootEventId: rootEvent.id, rootEventResolutionId: rootEvent.resolutionId, rootCardId: rootEvent.card.id,
      sourceId: "source", cardKind: "Attack", physicalCardKind: "Attack", targetIds,
    },
  };
  const halberd = projectHalberdOrderedRootCandidate({
    group, rootOrigin: null, stage: "GROUP_RESOLUTION", continuityRelation: "ROOT_FRAME", hasInteraction: true,
    interactionId: group.interactionId, rootFrameId: group.groupFrameId, activeFrameId: group.activeFrameId,
    checkpointId: group.checkpointId, presentationRevision: group.presentationRevision,
    sourceId: "source", currentParticipantId: "target", timeline: [rootEvent],
    players: playerList.map(({ id, name }) => ({ id, name })),
  });
  assert.ok(halberd);
  assert.equal(halberd.rootEvent.card.id, "halberd-card");
  assert.deepEqual(halberd.targets.map(({ playerId, order }) => [playerId, order]), [["target", 1], ["target-two", 2]]);

  const groupRoot = playEvent("settled-group-root", "source", "Source", "Targets", card("settled-group-card", "RainingArrows"), "settled-group-resolution");
  const participants = [
    { playerId: "target", order: 1, status: "RESOLVED", outcome: "AVOIDED" },
    { playerId: "target-two", order: 2, status: "NO_LONGER_APPLICABLE" },
  ];
  const groupSettlement = {
    semantics: "PROVEN", rootEventId: groupRoot.id, rootResolutionId: groupRoot.resolutionId,
    interactionId: "settled-group-interaction", groupFrameId: "settled-group-frame",
    sourceId: "source", cardKind: "RainingArrows", participants, eventId: "group-settlement",
  };
  const groupSettlementEvent = {
    type: "message", id: groupSettlement.eventId, message: "Group resolved.",
    resolutionId: groupRoot.resolutionId, importance: "essential", finalResult: true,
    publicGroupSettlement: { ...groupSettlement, eventId: undefined },
  };
  const groupResult = projectGroupSettlementCandidate({
    settlement: groupSettlement, timeline: [groupRoot, groupSettlementEvent],
    players: playerList.map(({ id, name }) => ({ id, name })), exiting: true,
  });
  assert.ok(groupResult);
  assert.equal(groupResult.exiting, true);
  assert.deepEqual(groupResult.targets.map(({ playerId }) => playerId), ["target", "target-two"]);
  assert.equal(projectGroupSettlementCandidate({
    settlement: groupSettlement,
    timeline: [groupRoot, { ...groupSettlementEvent, publicGroupSettlement: { ...groupSettlementEvent.publicGroupSettlement, participants: [] } }],
    players: playerList.map(({ id, name }) => ({ id, name })), exiting: false,
  }), null, "settlement must match the exact ordered participant proof");

  const harvestRoot = playEvent("settled-harvest-root", "source", "Source", "Targets", card("settled-harvest-card", "BumperHarvest"), "settled-harvest-resolution", {
    bumperHarvestRoot: {
      semantics: "PROVEN", sourceId: "source", cardId: "settled-harvest-card",
      interactionId: "settled-harvest-interaction", rootFrameId: "settled-harvest-frame",
    },
  });
  const harvestParticipants = [{ playerId: "target", order: 1, status: "RESOLVED", outcome: "CHOSE_CARD" }];
  const harvestSettlement = {
    semantics: "PROVEN", rootEventId: harvestRoot.id, rootResolutionId: harvestRoot.resolutionId,
    interactionId: "settled-harvest-interaction", rootFrameId: "settled-harvest-frame",
    sourceId: "source", participants: harvestParticipants, eventId: "harvest-settlement",
  };
  const harvestSettlementEvent = {
    type: "message", id: harvestSettlement.eventId, message: "Harvest resolved.",
    resolutionId: harvestRoot.resolutionId, importance: "essential", finalResult: true,
    publicBumperHarvestSettlement: { ...harvestSettlement, eventId: undefined },
  };
  assert.ok(projectBumperHarvestSettlementCandidate({
    settlement: harvestSettlement, timeline: [harvestRoot, harvestSettlementEvent],
    players: playerList.map(({ id, name }) => ({ id, name })), exiting: false,
  }));
  assert.equal(projectBumperHarvestSettlementCandidate({
    settlement: harvestSettlement,
    timeline: [harvestRoot, { ...harvestSettlementEvent, publicBumperHarvestSettlement: { ...harvestSettlementEvent.publicBumperHarvestSettlement, participants: [] } }],
    players: playerList.map(({ id, name }) => ({ id, name })), exiting: false,
  }), null);
});

test("D2 pure action builders preserve read/settlement inputs without owning their lifecycle", () => {
  const fixture = singleTargetFixture({ depth: 1 });
  const [candidate] = singleCandidate(fixture);
  const responses = projectSingleTargetNegationResponses({ candidate });
  const action = buildSingleTargetNegationPublicAction({
    candidate, actionKey: singleTargetNegationActionKey(candidate), rootFrameId: "frame",
    stage: "NEGATION", roomCode: "room", useJourney: true, narration: null, settlement: null,
    responses, seenEventIds: new Set([fixture.rootEvent.id]), counterReadExiting: false,
  });
  assert.equal(action?.key, singleTargetNegationActionKey(candidate));
  assert.deepEqual(action?.motion?.freshEventIds, [fixture.responses[0].id]);
  assert.equal(action?.publicCounterRead?.eventId, fixture.responses[0].id);
  assert.equal(action?.responses?.[0].cardFace.id, fixture.responses[0].card.id);

  const duelSettlementProof = {
    semantics: "PROVEN", outcome: "ROOT_CANCELLED", interactionId: "duel-settlement-interaction",
    rootFrameId: "duel-settlement-frame", checkpointId: "duel-settlement-cp", presentationRevision: 5,
    resolutionId: "duel-settlement-resolution", eventId: "duel-settlement-event", rootCardKind: "Duel",
    sourceId: "source", targetId: "target",
  };
  const duelRoot = playEvent("duel-settlement-root", "source", "Source", "Target", card("duel-settlement-card", "Duel"), duelSettlementProof.resolutionId);
  const duelSettlementEvent = {
    type: "message", id: duelSettlementProof.eventId, message: "Duel ended.",
    resolutionId: duelSettlementProof.resolutionId, importance: "essential", finalResult: true,
    negationSettlement: duelSettlementProof,
  };
  assert.ok(projectProvenDuelNegationSettlement({
    proof: duelSettlementProof, timeline: [duelRoot, duelSettlementEvent],
    players: playerList.map(({ id, name }) => ({ id, name })),
  }));
  assert.equal(projectProvenDuelNegationSettlement({
    proof: duelSettlementProof,
    timeline: [duelRoot, { ...duelSettlementEvent, negationSettlement: { ...duelSettlementProof, targetId: "target-two" } }],
    players: playerList.map(({ id, name }) => ({ id, name })),
  }), null);

  const singleSettlement = {
    semantics: "PROVEN", outcome: "ROOT_RESTORED", interactionId: candidate.chain.interactionId,
    rootFrameId: "single-frame", checkpointId: "single-cp", presentationRevision: 2,
    resolutionId: fixture.rootEvent.resolutionId, eventId: "single-settlement", rootCardKind: "Dismantle",
    sourceId: "source", targetId: "target",
  };
  const singleSettlementEvent = {
    type: "message", id: singleSettlement.eventId, message: "Root restored.",
    resolutionId: singleSettlement.resolutionId, importance: "essential", finalResult: true,
    negationSettlement: singleSettlement,
  };
  assert.deepEqual(projectSingleTargetNegationSettlement({
    candidate, proof: singleSettlement, rootFrameId: singleSettlement.rootFrameId,
    timeline: [fixture.rootEvent, singleSettlementEvent],
  }), { eventId: singleSettlement.eventId, outcome: "ROOT_RESTORED" });
  assert.equal(projectSingleTargetNegationSettlement({
    candidate, proof: { ...singleSettlement, targetId: "target-two" }, rootFrameId: singleSettlement.rootFrameId,
    timeline: [fixture.rootEvent, singleSettlementEvent],
  }), null);

  const finalNarration = finalizePublicNegationNarration({
    rootLabel: "Dismantle", eventId: "single-root", checkpointId: "cp", phase: "WINDOW_OPEN",
    rootEffectState: "BLOCKED", headline: "Negation committed.", compactHeadline: "Negation",
    supportingMessage: "Response open.", compactSupportingMessage: "Open", accessibleLabel: "CURRENT",
  }, "ROOT_RESTORED", singleSettlement.eventId, 41);
  assert.equal(finalNarration.phase, "FINAL");
  assert.equal(finalNarration.rootEffectState, "ACTIVE");
  assert.equal(finalNarration.eventId, singleSettlement.eventId);
  assert.equal(finalNarration.publicSequence, 41);
  assert.equal(finalNarration.headline, "The Dismantle is restored.");
});
