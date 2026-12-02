import assert from "node:assert/strict";
import test from "node:test";
import {
  projectAttackDodgeResponseCandidates,
  projectAttackDodgeResponseDisplay,
  projectAttackDodgeResponseDisplaySelection,
} from "../app/presentation/projection/attack-dodge.ts";
import {
  projectDuelExchangeDisplayCandidate,
  projectLustDuelExchangeDisplayCandidate,
} from "../app/presentation/projection/duel.ts";
import { attackDodgePublicActionEvents } from "../game/attack-dodge-settlement-lifecycle.ts";
import { attackDodgeResponseProofKey } from "../game/attack-dodge-response-selection.ts";

const attackRoot = {
  type: "card", id: "attack-root", player: "Source", actorId: "source", target: "Target",
  action: "play", card: { id: "attack-face", kind: "Attack" }, resolutionId: "attack-resolution",
};
const dodgeProof = {
  semantics: "PROVEN", counterRelation: "BLOCKS_TARGET_EFFECT", interactionId: "attack-i",
  rootFrameId: "attack-frame", rootEventId: attackRoot.id, rootResolutionId: attackRoot.resolutionId,
  rootSourceId: "source", targetId: "target", responseActorId: "target",
  rootCardKind: "Attack", responseCardKind: "Dodge", responseEventId: "dodge-response",
  responseResolutionId: attackRoot.resolutionId,
};
const dodgeEvent = {
  type: "card", id: dodgeProof.responseEventId, player: "Target", actorId: "target", target: "Source",
  action: "play", card: { id: "dodge-face", kind: "Dodge" }, resolutionId: dodgeProof.responseResolutionId,
  attackDodgeResponse: dodgeProof,
};
const attackDodgeProgress = (publicActionEvents) => ({
  roomCode: "room", status: "playing", phase: "play", turnSeat: 0, currentAction: null,
  interaction: { semantics: "PROVEN", interactionId: "attack-i", rootFrameId: "attack-frame" },
  liveRoots: [], publicActionEvents,
});

function attackDodgeProjection({ timeline = [attackRoot, dodgeEvent], proof = dodgeProof } = {}) {
  const publicActionEvents = attackDodgePublicActionEvents(timeline);
  return projectAttackDodgeResponseCandidates({
    proofs: [proof], rootSerpentProofFacts: [null], timeline, publicActionEvents,
    roomCode: "room", lifecycleProgress: attackDodgeProgress(publicActionEvents),
  });
}

test("D1 Attack/Dodge projection accepts one exact physical response and preserves diagnostic rejection reasons", () => {
  const valid = attackDodgeProjection();
  assert.equal(valid.evaluations.length, 1);
  assert.deepEqual(valid.evaluations[0].reasons, []);
  assert.equal(valid.candidates.length, 1);
  assert.equal(valid.candidates[0].responseEvent.card.id, "dodge-face");

  for (const [timeline, expectedReason] of [
    [[dodgeEvent], "root-event-missing"],
    [[attackRoot, dodgeEvent, { ...attackRoot }], "root-event-duplicate"],
    [[attackRoot], "response-event-missing"],
    [[attackRoot, dodgeEvent, { ...dodgeEvent }], "response-event-duplicate"],
    [[{ ...attackRoot, resolutionId: "stale-root" }, dodgeEvent], "root-resolution-mismatch"],
    [[attackRoot, { ...dodgeEvent, resolutionId: "stale-response" }], "response-resolution-mismatch"],
    [[attackRoot, { ...dodgeEvent, card: { id: "not-dodge", kind: "Attack" } }], "response-event-physical-semantic-proof-mismatch"],
  ]) {
    const result = attackDodgeProjection({ timeline });
    assert.equal(result.candidates.length, 0);
    assert.ok(result.evaluations[0].reasons.includes(expectedReason), expectedReason);
  }

  const wrongActor = attackDodgeProjection({ proof: { ...dodgeProof, responseActorId: "source" } });
  assert.ok(wrongActor.evaluations[0].reasons.includes("responder-target-mismatch"));
});

test("D1 combined Attack/Dodge projection preserves evaluation and selection outputs", () => {
  const timeline = [attackRoot, dodgeEvent];
  const publicActionEvents = attackDodgePublicActionEvents(timeline);
  const lifecycleProgress = attackDodgeProgress(publicActionEvents);
  const input = {
    proofs: [dodgeProof], rootSerpentProofFacts: [null], timeline, publicActionEvents,
    roomCode: "room", lifecycleProgress,
    currentRoot: {
      rootEventId: attackRoot.id, interactionId: dodgeProof.interactionId, rootFrameId: dodgeProof.rootFrameId,
      sourceId: dodgeProof.rootSourceId, targetId: dodgeProof.targetId,
    },
    activeSettlement: null, pendingTransitions: [], capturedEventIds: new Set(), persistedRetiredEventIds: new Set(),
  };
  const candidateProjection = projectAttackDodgeResponseCandidates(input);
  const selectionProjection = projectAttackDodgeResponseDisplaySelection({
    candidates: candidateProjection.candidates,
    currentRoot: input.currentRoot,
    activeSettlement: input.activeSettlement,
    lifecycleProgress,
    pendingTransitions: input.pendingTransitions,
    capturedEventIds: input.capturedEventIds,
    persistedRetiredEventIds: input.persistedRetiredEventIds,
  });

  assert.deepEqual(projectAttackDodgeResponseDisplay(input), { ...candidateProjection, ...selectionProjection });
});

test("D1 allows only a proof-bound Entourage Dodge to use a responder other than the Attack target", () => {
  const entourage = {
    semantics: "PROVEN", providerId: "cao_cao_hujia", invocationEventId: "invoke",
    requesterId: "target", requesterHeroId: "cao-cao", requesterRole: "Lord",
    rootEventId: attackRoot.id, rootCardId: attackRoot.card.id, rootResolutionId: attackRoot.resolutionId,
    sourceId: "source", interactionId: "attack-i", rootFrameId: "attack-frame",
    committedIdentity: { interactionId: "attack-i", rootFrameId: "attack-frame", checkpointId: "cp", presentationRevision: 1 },
    helperActorId: "helper", helperHeroId: "simayi", responseEventId: "dodge-response", responseCardId: "dodge-face",
  };
  const delegatedProof = { ...dodgeProof, responseActorId: "helper", entourage };
  const helperEvent = { ...dodgeEvent, player: "Helper", actorId: "helper" };
  assert.equal(attackDodgeProjection({ proof: delegatedProof, timeline: [attackRoot, helperEvent] }).candidates.length, 1);
  assert.equal(attackDodgeProjection({ proof: { ...delegatedProof, entourage: undefined }, timeline: [attackRoot, helperEvent] }).candidates.length, 0);
});

test("D1 selection preserves live-root, held, newly observed and retired precedence", () => {
  const candidate = attackDodgeProjection().candidates[0];
  const publicActionEvents = attackDodgePublicActionEvents([attackRoot, dodgeEvent]);
  const base = {
    candidates: [candidate], lifecycleProgress: attackDodgeProgress(publicActionEvents),
    pendingTransitions: [], capturedEventIds: new Set(), persistedRetiredEventIds: new Set(),
  };
  const currentRoot = {
    rootEventId: attackRoot.id, interactionId: dodgeProof.interactionId, rootFrameId: dodgeProof.rootFrameId,
    sourceId: dodgeProof.rootSourceId, targetId: dodgeProof.targetId,
  };
  const live = projectAttackDodgeResponseDisplaySelection({ ...base, currentRoot, activeSettlement: null });
  assert.equal(live.responseSelection.reason, "matched-current-root");
  assert.equal(live.displayCandidate, candidate);

  const held = projectAttackDodgeResponseDisplaySelection({
    ...base, currentRoot: null,
    activeSettlement: {
      eventId: dodgeProof.responseEventId, proof: dodgeProof, phase: "reading",
      lifecycle: {
        roomCode: "room", phase: "response", turnSeat: 0, rootEventId: dodgeProof.rootEventId,
        responseEventId: dodgeProof.responseEventId, interactionId: dodgeProof.interactionId,
        rootFrameId: dodgeProof.rootFrameId, sourceId: dodgeProof.rootSourceId, targetId: dodgeProof.targetId,
        publicActionEventIds: [attackRoot.id, dodgeProof.responseEventId],
      },
    },
  });
  assert.equal(held.responseSelection.reason, "matched-held-settlement");
  assert.equal(held.displayCandidate, candidate);

  const proofKey = attackDodgeResponseProofKey(dodgeProof);
  const arriving = projectAttackDodgeResponseDisplaySelection({
    ...base, currentRoot: null, activeSettlement: null,
    pendingTransitions: [{ kind: "DODGE_COMMITTED", eventId: dodgeProof.responseEventId, proof: dodgeProof, proofKey }],
  });
  assert.equal(arriving.responseSelection.reason, "matched-new-public-response");
  assert.deepEqual(arriving.newlyObservedProofKeys, [proofKey]);

  const retired = projectAttackDodgeResponseDisplaySelection({
    ...base, currentRoot, activeSettlement: null,
    persistedRetiredEventIds: new Set([dodgeProof.responseEventId]),
  });
  assert.equal(retired.candidateWasRetired, true);
  assert.equal(retired.displayCandidate, null);
});

const duelExchange = {
  semantics: "PROVEN", interactionId: "duel-i", rootFrameId: "duel-frame", checkpointId: "duel-cp",
  presentationRevision: 1,
  root: { eventId: "duel-root", resolutionId: "duel-resolution", sourceId: "a", targetId: "b", cardKind: "Duel" },
  responseCount: 1,
  responses: [{
    semantics: "PROVEN", relation: "DUEL_EXCHANGE", interactionId: "duel-i", rootFrameId: "duel-frame",
    rootEventId: "duel-root", rootResolutionId: "duel-resolution", rootSourceId: "a", rootTargetId: "b",
    ordinal: 1, sourceId: "b", targetId: "a", decisionActorId: "b", responseActorId: "b", responseCardKind: "Attack",
    responseEventId: "duel-response", responseResolutionId: "duel-resolution",
  }],
  currentParticipantId: "a", decisionActorId: "a",
};
const duelResponseEvent = {
  type: "card", id: "duel-response", player: "B", actorId: "b", target: "A", action: "play",
  card: { id: "physical-attack", kind: "Attack", suit: "heart", rank: 7 }, resolutionId: "duel-resolution",
  duelAttackResponse: {
    semantics: "PROVEN", relation: "DUEL_EXCHANGE", interactionId: "duel-i", rootFrameId: "duel-frame",
    rootEventId: "duel-root", rootResolutionId: "duel-resolution", rootSourceId: "a", rootTargetId: "b",
    ordinal: 1, sourceId: "b", targetId: "a", decisionActorId: "b", responseActorId: "b", responseCardKind: "Attack",
  },
};
const duelRootEvent = {
  type: "card", id: "duel-root", player: "A", actorId: "a", target: "B", action: "play",
  card: { id: "duel-face", kind: "Duel" }, resolutionId: "duel-resolution",
};
const duelInput = (overrides = {}) => ({
  exchange: duelExchange, timeline: [duelRootEvent, duelResponseEvent],
  players: [{ id: "a", name: "A" }, { id: "b", name: "B" }], publicCardEffects: [], serpentFrames: [],
  ...overrides,
});

test("D1 Duel projection preserves response ordinal and event-owned physical CardFace without unsupported responseCardIds binding", () => {
  const candidate = projectDuelExchangeDisplayCandidate(duelInput({
    exchange: { ...duelExchange, responses: [{ ...duelExchange.responses[0], responseCardIds: ["unsupported-id"] }] },
  }));
  assert.ok(candidate);
  assert.equal(candidate.responses[0].response.ordinal, 1);
  assert.deepEqual(candidate.responses[0].cardFaces, [duelResponseEvent.card]);
  assert.equal(candidate.responses[0].cardFaces[0].id, "physical-attack");
  assert.equal(projectDuelExchangeDisplayCandidate(duelInput({
    exchange: { ...duelExchange, responses: [{ ...duelExchange.responses[0], ordinal: 2 }] },
  })), null, "an ordinal gap rejects the whole candidate");
  assert.equal(projectDuelExchangeDisplayCandidate(duelInput({ timeline: [duelRootEvent, duelResponseEvent, { ...duelResponseEvent }] })), null,
    "a duplicate event identity is ambiguous");
});

test("D1 Duel Serpent Spear response uses only event-bound canonical frame evidence", () => {
  const cardsEvent = {
    type: "cards", id: "duel-response", player: "B", actorId: "b", target: "A", action: "play", playedAs: "attack",
    cards: [{ id: "material-a", kind: "Jink" }, { id: "material-b", kind: "Dismantle" }], resolutionId: "duel-resolution",
    duelAttackResponse: duelResponseEvent.duelAttackResponse,
  };
  const frame = { title: "SERPENT SPEAR" };
  const evidence = {
    eventId: cardsEvent.id, frame,
    attackContext: {
      kind: "DUEL_RESPONSE", interactionId: "duel-i", rootFrameId: "duel-frame", rootEventId: "duel-root",
      rootResolutionId: "duel-resolution", ordinal: 1, semanticActorId: "b", targetId: "a",
    },
  };
  const candidate = projectDuelExchangeDisplayCandidate(duelInput({ timeline: [duelRootEvent, cardsEvent], serpentFrames: [evidence] }));
  assert.equal(candidate?.responses[0].serpentFrame, frame);
  assert.deepEqual(candidate?.responses[0].cardFaces.map(({ id }) => id), ["material-a", "material-b"]);
  assert.equal(projectDuelExchangeDisplayCandidate(duelInput({
    timeline: [duelRootEvent, cardsEvent], serpentFrames: [{ ...evidence, eventId: "another-event" }],
  })), null);
});

function lustFixture({ noCardNotice = false, settlement = false } = {}) {
  const root = {
    activationEventId: "lust-activation", activationResolutionId: "lust-resolution",
    costEventId: "lust-cost", costResolutionId: "lust-resolution", costCardId: "lust-cost-face",
    ownerId: "owner", firstParticipantId: "first", secondParticipantId: "second", firstActorId: "first",
  };
  const attackResponse = {
    semantics: "PROVEN", relation: "LUST_DUEL_EXCHANGE", interactionId: "lust-i", rootFrameId: "lust-frame",
    activationEventId: root.activationEventId, activationResolutionId: root.activationResolutionId,
    costEventId: root.costEventId, costCardId: root.costCardId, ownerId: root.ownerId,
    firstParticipantId: root.firstParticipantId, secondParticipantId: root.secondParticipantId, firstActorId: root.firstActorId,
    ordinal: 1, sourceId: "first", targetId: "second", decisionActorId: "first", responseActorId: "first",
    responseCardIds: noCardNotice ? [] : ["lust-attack-face"], responseCardKind: "Attack",
  };
  const response = { ...attackResponse, responseEventId: "lust-response", responseResolutionId: root.activationResolutionId };
  const responseEvent = noCardNotice ? {
    type: "message", id: response.responseEventId, effectNotice: true, presentation: true,
    resolutionId: response.responseResolutionId, lustDuelAttackResponse: attackResponse,
  } : {
    type: "card", id: response.responseEventId, player: "First", actorId: "first", target: "Second", action: "play",
    card: { id: "lust-attack-face", kind: "Attack", suit: "club", rank: 8 }, resolutionId: response.responseResolutionId,
    lustDuelAttackResponse: attackResponse,
  };
  const notice = settlement ? {
    semantics: "PROVEN", effectId: "diao_chan_lust", notice: "DUEL_RESULT",
    eventId: "lust-result", rootEventId: root.activationEventId, sourceId: root.ownerId,
    firstParticipantId: root.firstParticipantId, secondParticipantId: root.secondParticipantId, firstActorId: root.firstActorId,
    failedPlayerId: "second", damageSourceId: "owner", damageAmount: 1, outcome: "DAMAGE_APPLIED",
    interactionId: "lust-i", rootFrameId: "lust-frame", responseCount: 1, settledAt: 7,
  } : null;
  const settlementEvent = notice ? {
    type: "message", id: notice.eventId, finalResult: true, publicDiaoChanNotice: Object.fromEntries(
      Object.entries(notice).filter(([key]) => key !== "eventId"),
    ),
  } : null;
  const exchange = {
    semantics: "PROVEN", interactionId: "lust-i", rootFrameId: "lust-frame", checkpointId: "lust-cp", presentationRevision: 2,
    root, responseCount: 1, responses: [response], currentParticipantId: settlement ? null : "second",
    decisionActorId: settlement ? null : "second",
    ...(notice ? { settlement: {
      eventId: notice.eventId, failedPlayerId: notice.failedPlayerId, damageSourceId: notice.damageSourceId,
      damageAmount: notice.damageAmount, outcome: notice.outcome, settledAt: notice.settledAt, readRemainingMs: 1000,
    } } : {}),
  };
  const costFrame = {
    activation: { eventId: root.activationEventId, costEventId: root.costEventId },
    activationEvent: { resolutionId: root.activationResolutionId },
    costEvent: { id: root.costEventId, resolutionId: root.costResolutionId },
    costCard: { id: root.costCardId, kind: "Duel" },
    owner: { id: root.ownerId, name: "Diao Chan" },
    firstParticipant: { id: "first", name: "First" },
    secondParticipant: { id: "second", name: "Second" },
    firstActor: { id: "first", name: "First" },
  };
  return {
    exchange, costFrame, response, responseEvent, notice, settlementEvent,
    input: {
      exchange, costFrame, timeline: [responseEvent, ...(settlementEvent ? [settlementEvent] : [])],
      players: [{ id: "owner", name: "Diao Chan" }, { id: "first", name: "First" }, { id: "second", name: "Second" }],
      publicCardEffects: [], diaoChanSkillNotices: notice ? [notice] : [], serpentFrames: [],
    },
  };
}

test("D1 Lust projection requires exact cost/participant proof and retains the independent physical responseCardIds proof", () => {
  const fixture = lustFixture();
  const candidate = projectLustDuelExchangeDisplayCandidate(fixture.input);
  assert.ok(candidate);
  assert.equal(candidate.costFrame.costCard.id, "lust-cost-face");
  assert.deepEqual(candidate.responses[0].cardFaces.map(({ id }) => id), ["lust-attack-face"]);
  assert.equal(projectLustDuelExchangeDisplayCandidate({
    ...fixture.input,
    costFrame: { ...fixture.costFrame, secondParticipant: { id: "wrong", name: "Wrong" } },
  }), null);
  assert.equal(projectLustDuelExchangeDisplayCandidate({
    ...fixture.input,
    exchange: { ...fixture.exchange, responses: [{ ...fixture.response, responseCardIds: ["unrelated-face"] }] },
  }), null, "Lust binds the listed physical response IDs to the public event");
});

test("D1 Lust preserves no-card Attack notices without inventing physical card history and validates settlement", () => {
  const noCard = lustFixture({ noCardNotice: true });
  const noCardCandidate = projectLustDuelExchangeDisplayCandidate(noCard.input);
  assert.equal(noCardCandidate?.responses[0].responseEvent.type, "message");
  assert.deepEqual(noCardCandidate?.responses[0].cardFaces, []);

  const settled = lustFixture({ settlement: true });
  assert.equal(projectLustDuelExchangeDisplayCandidate(settled.input)?.settlementNotice, settled.notice);
  assert.equal(projectLustDuelExchangeDisplayCandidate({
    ...settled.input, timeline: [...settled.input.timeline, { ...settled.settlementEvent }],
  }), null, "duplicate settlement event identities fail closed");
  assert.equal(projectLustDuelExchangeDisplayCandidate({
    ...settled.input, diaoChanSkillNotices: [...settled.input.diaoChanSkillNotices, { ...settled.notice }],
  }), null, "competing notice matches fail closed");
});
