import assert from "node:assert/strict";
import test from "node:test";
import {
  cardAcquisitionDisplayAction,
  cardAcquisitionSettlementCandidate,
  freshCardAcquisitionSettlements,
} from "../app/presentation/projection/acquisition.ts";
import {
  cardAcquisitionNarration,
  currentPrivateAcquisitionParticipantResult,
  privateAcquisitionParticipantBeforeExpiry,
} from "../app/presentation/projection/private-acquisition.ts";
import {
  attackHitSettlementCandidate,
  dismantleSettlementCandidate,
  fanjianSettlementNarration,
  skillEffectActionCandidate,
  skillEffectSettlementCandidate,
} from "../app/presentation/projection/settlement-candidates.ts";

const players = [{ id: "source", name: "Source" }, { id: "target", name: "Target" }];
const retaliationAction = {
  semantics: "PROVEN", acquisitionKind: "RETALIATION", providerId: "sima_yi_fankui",
  eventId: "retaliation-result", rootEventId: "retaliation-root", rootResolutionId: "retaliation-resolution",
  sourceId: "source", targetId: "target", outcome: "RETALIATION_RESOLVED",
  sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "hand", destinationOwnerId: "source",
  interactionId: "retaliation-interaction", rootFrameId: "retaliation-frame",
};
const retaliationProof = { ...retaliationAction };
const retaliationRoot = {
  type: "message", id: retaliationAction.rootEventId, resolutionId: retaliationAction.rootResolutionId,
  message: "Retaliation resolved.",
};
const retaliationEvent = {
  type: "message", id: retaliationAction.eventId, resolutionId: retaliationAction.rootResolutionId,
  importance: "essential", finalResult: true, message: "Retaliation settled.",
  publicCardAcquisitionSettlement: retaliationProof,
};
const activeAcquisition = {
  eventId: retaliationAction.eventId, roomCode: "ROOM1", rootEventId: retaliationAction.rootEventId,
  actionRevision: "rev-1", exiting: false, journeySettled: true, h4VisibleSinceMs: null,
};
const retaliationCandidateInput = (overrides = {}) => ({
  code: "ROOM1", actionRevision: "rev-1", timeline: [retaliationRoot, retaliationEvent], players,
  settlements: [retaliationAction], active: activeAcquisition, liveRootEventId: retaliationAction.rootEventId,
  ...overrides,
});

test("D3 public acquisition candidate preserves exact proof and exposes only public source/target identity", () => {
  const candidate = cardAcquisitionSettlementCandidate(retaliationCandidateInput());
  assert.ok(candidate);
  assert.deepEqual(candidate.source, players[0]);
  assert.deepEqual(candidate.target, players[1]);
  assert.equal("privateResultScope" in candidate, false);
  assert.equal(freshCardAcquisitionSettlements([retaliationEvent], [retaliationAction]).length, 1);
  assert.equal(freshCardAcquisitionSettlements([retaliationEvent, { ...retaliationEvent }], [retaliationAction]).length, 2,
    "the existing per-fresh-event derivation preserves duplicate timeline entries for its caller to arbitrate");
  assert.equal(cardAcquisitionSettlementCandidate(retaliationCandidateInput({
    timeline: [retaliationRoot, retaliationEvent, { ...retaliationEvent }],
  })), null, "candidate construction rejects duplicate settlement-event identities");

  for (const overrides of [
    { actionRevision: "stale-revision" },
    { liveRootEventId: "newer-root" },
    { timeline: [{ ...retaliationRoot, presentation: false }, retaliationEvent] },
    { timeline: [retaliationRoot, { ...retaliationEvent, resolutionId: "stale-resolution" }] },
    { settlements: [{ ...retaliationAction, sourceZone: "equipment" }] },
  ]) assert.equal(cardAcquisitionSettlementCandidate(retaliationCandidateInput(overrides)), null);

  const display = cardAcquisitionDisplayAction(candidate, "ROOM1", new Set());
  assert.equal(display?.cardFace, undefined, "Retaliation does not publish the participant-only acquired face");
  assert.equal(display?.cardLabel, "RETALIATION");
});

test("D3 public Steal acquisition keeps its committed physical root while omitting an unproven acquired face", () => {
  const action = {
    semantics: "PROVEN", acquisitionKind: "STEAL", providerId: "steal_card",
    eventId: "steal-result", rootEventId: "steal-root", rootResolutionId: "steal-resolution",
    sourceId: "source", targetId: "target", outcome: "STEAL_RESOLVED",
    sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: "hand", destinationOwnerId: "source",
  };
  const rootEvent = {
    type: "card", id: action.rootEventId, action: "play", resolutionId: action.rootResolutionId,
    player: "Source", actorId: "source", target: "Target",
    card: { id: "steal-face", kind: "Steal", suit: "♣", rank: "J" },
  };
  const settlementEvent = {
    type: "message", id: action.eventId, resolutionId: action.rootResolutionId,
    importance: "essential", finalResult: true, publicStealSettlement: { ...action },
  };
  const active = { ...activeAcquisition, eventId: action.eventId, rootEventId: action.rootEventId };
  const candidate = cardAcquisitionSettlementCandidate(retaliationCandidateInput({
    timeline: [rootEvent, settlementEvent], settlements: [action], active, liveRootEventId: action.rootEventId,
  }));
  assert.ok(candidate);
  const display = cardAcquisitionDisplayAction(candidate, "ROOM1", new Set());
  assert.equal(display?.cardFace.id, rootEvent.card.id);
  assert.equal(display?.cardKind, "Steal");
  assert.equal(display?.settlement.targetCardMovement.affectedCardFace, undefined);
  assert.equal(cardAcquisitionSettlementCandidate(retaliationCandidateInput({
    timeline: [rootEvent, { ...settlementEvent, publicStealSettlement: { ...action, sourceZone: "equipment" } }],
    settlements: [action], active, liveRootEventId: action.rootEventId,
  })), null, "the event's claimed source zone must match the presentation proof");
});

test("D3 private acquisition selection keeps original guard, strict expiry and viewer-only face boundary", () => {
  const candidate = cardAcquisitionSettlementCandidate(retaliationCandidateInput());
  const privateResult = {
    acquisitionKind: "RETALIATION", roomCode: "ROOM1", viewerId: "source",
    settlementEventId: retaliationAction.eventId, rootEventId: retaliationAction.rootEventId,
    rootResolutionId: retaliationAction.rootResolutionId, sourceId: "source", targetId: "target",
    sourceZone: "hand", physicalCardId: "private-card", card: { id: "private-card", kind: "Attack", suit: "♠", rank: "7" },
    role: "TAKER", transferId: "transfer-1", eligibleUntil: 100,
  };
  const preExpiry = privateAcquisitionParticipantBeforeExpiry({
    result: privateResult, candidate, viewerSwitchPending: false, roomCode: "ROOM1", viewerId: "source",
  });
  assert.ok(preExpiry, "pre-clock identity checks do not consume or reorder role/expiry selection");
  assert.equal(currentPrivateAcquisitionParticipantResult(preExpiry, 100), privateResult,
    "the existing strict greater-than expiry boundary remains inclusive");
  assert.equal(currentPrivateAcquisitionParticipantResult(preExpiry, 101), null);
  assert.equal(privateAcquisitionParticipantBeforeExpiry({
    result: privateResult, candidate, viewerSwitchPending: true, roomCode: "ROOM1", viewerId: "source",
  }), null);
  assert.equal(privateAcquisitionParticipantBeforeExpiry({
    result: privateResult, candidate: { ...candidate, action: { ...candidate.action, eventId: "other" } },
    viewerSwitchPending: false, roomCode: "ROOM1", viewerId: "source",
  }), null);
  assert.equal(privateAcquisitionParticipantBeforeExpiry({
    result: privateResult, candidate, viewerSwitchPending: false, roomCode: "ROOM1", viewerId: "spectator",
  }), null);
  assert.equal(currentPrivateAcquisitionParticipantResult({ ...preExpiry, result: { ...privateResult, viewerId: "target" } }, 50), null,
    "TAKER role remains bound to the source viewer after the clock check");

  const scope = { roomCode: "ROOM1", viewerId: "source", sessionEpoch: 9 };
  const privateNarration = cardAcquisitionNarration({
    candidate, privateParticipant: privateResult, scope, viewerSwitchPending: false,
    currentInteractionEventId: retaliationAction.eventId, timeline: [retaliationRoot, retaliationEvent],
  });
  assert.deepEqual(privateNarration?.scope, scope);
  assert.match(privateNarration?.narration.headline ?? "", /Attack/);

  const spectatorNarration = cardAcquisitionNarration({
    candidate, privateParticipant: privateResult, scope: { ...scope, viewerId: "spectator" }, viewerSwitchPending: false,
    currentInteractionEventId: retaliationAction.eventId, timeline: [retaliationRoot, retaliationEvent],
  });
  assert.match(spectatorNarration?.narration.headline ?? "", /a Hand card/);
  assert.doesNotMatch(spectatorNarration?.narration.headline ?? "", /Attack|7♠|private-card/);
  assert.equal(cardAcquisitionNarration({
    candidate, privateParticipant: privateResult, scope, viewerSwitchPending: true,
    currentInteractionEventId: retaliationAction.eventId, timeline: [retaliationRoot, retaliationEvent],
  })?.narration.headline.includes("a Hand card"), true);
  assert.equal(cardAcquisitionNarration({
    candidate, privateParticipant: privateResult, scope, viewerSwitchPending: false,
    currentInteractionEventId: "another-event", timeline: [retaliationRoot, retaliationEvent],
  }), null);
});

test("D3 skill action candidate remains bound to its public root fact and committed interaction", () => {
  const action = {
    semantics: "PROVEN", effectId: "zhou_yu_fanjian", rootEventId: "skill-root",
    sourceId: "source", targetId: "target", interactionId: "skill-i", rootFrameId: "skill-f",
  };
  const rootEvent = {
    type: "message", id: action.rootEventId,
    publicSkillEffect: { effectId: action.effectId, sourceId: action.sourceId, targetId: action.targetId },
    publicFact: {
      semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", rootEventId: action.rootEventId,
      actorId: action.sourceId, affectedPlayerIds: [action.targetId], effect: { kind: "targeted_skill" },
      interactionId: action.interactionId, frameId: action.rootFrameId,
      committedIdentity: { interactionId: action.interactionId, rootFrameId: action.rootFrameId },
    },
  };
  assert.ok(skillEffectActionCandidate({ action, timeline: [rootEvent], players }));
  assert.equal(skillEffectActionCandidate({ action, timeline: [{ ...rootEvent, publicFact: undefined }], players }), null);
  assert.equal(skillEffectActionCandidate({ action, timeline: [rootEvent, rootEvent], players }), null);
});

const fanjian = (() => {
  const action = {
    semantics: "PROVEN", effectId: "zhou_yu_fanjian", eventId: "skill-result",
    rootEventId: "skill-root", rootResolutionId: "skill-resolution", sourceId: "source", targetId: "target",
    outcome: "SUITS_MATCHED", interactionId: "skill-i", rootFrameId: "skill-f", guess: "heart",
    revealEventId: "skill-reveal", physicalCardId: "revealed-card",
    damage: { outcome: "NO_DAMAGE", amount: 0 },
  };
  const rootEvent = {
    type: "message", id: action.rootEventId, resolutionId: action.rootResolutionId,
    publicSkillEffect: { effectId: action.effectId, sourceId: action.sourceId, targetId: action.targetId },
    publicFact: {
      semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", rootEventId: action.rootEventId,
      actorId: action.sourceId, affectedPlayerIds: [action.targetId], effect: { kind: "targeted_skill" },
      interactionId: action.interactionId, frameId: action.rootFrameId,
      committedIdentity: { interactionId: action.interactionId, rootFrameId: action.rootFrameId },
    },
  };
  const revealEvent = {
    type: "card", id: action.revealEventId, action: "reveal", presentation: true,
    card: { id: action.physicalCardId, kind: "Dodge", suit: "heart", rank: 8 },
    publicZoneTransition: {
      semantics: "PROVEN", visibility: "PUBLIC", eventId: action.revealEventId, physicalCardId: action.physicalCardId,
      rootEventId: action.rootEventId,
      from: { zone: "HAND", ownerId: action.sourceId }, to: { zone: "HAND", ownerId: action.targetId },
    },
  };
  const settlementEvent = {
    type: "message", id: action.eventId, resolutionId: action.rootResolutionId,
    importance: "essential", finalResult: true, publicSkillEffectSettlement: { ...action },
  };
  return { action, rootEvent, revealEvent, settlementEvent, timeline: [rootEvent, revealEvent, settlementEvent] };
})();

test("D3 Fanjian settlement preserves exact reveal identity, order, public copy and announcement supersession", () => {
  const candidate = skillEffectSettlementCandidate({
    settlements: [fanjian.action], active: { eventId: fanjian.action.eventId, exiting: false },
    timeline: fanjian.timeline, players, publicAnnouncementTimelineEventIds: fanjian.timeline.map((event) => event.id),
    laterPublicCardPlayEventIds: [],
  });
  assert.ok(candidate);
  const narration = fanjianSettlementNarration(candidate, fanjian.timeline);
  assert.match(narration?.headline ?? "", /Target guessed heart; revealed/);
  assert.equal(narration?.supportingMessage, "Suits match; no damage.");
  const damageAction = {
    ...fanjian.action, outcome: "SUITS_DIFFERED", guess: "spade",
    damage: { outcome: "DAMAGE_PREVENTED", amount: 1, eventId: "damage-result" },
  };
  const damageResult = {
    type: "message", id: damageAction.damage.eventId,
    publicFact: {
      semantics: "PROVEN", visibility: "PUBLIC", category: "DAMAGE_PREVENTED",
      interactionId: damageAction.interactionId, frameId: damageAction.rootFrameId,
      committedIdentity: { interactionId: damageAction.interactionId, rootFrameId: damageAction.rootFrameId },
      actorId: damageAction.sourceId, affectedPlayerIds: [damageAction.targetId], amount: damageAction.damage.amount,
    },
  };
  const damageSettlementEvent = {
    ...fanjian.settlementEvent, publicSkillEffectSettlement: { ...damageAction },
  };
  const damageTimeline = [fanjian.rootEvent, fanjian.revealEvent, damageSettlementEvent, damageResult];
  const damageCandidate = skillEffectSettlementCandidate({
    settlements: [damageAction], active: { eventId: damageAction.eventId, exiting: false },
    timeline: damageTimeline, players, publicAnnouncementTimelineEventIds: damageTimeline.map((event) => event.id),
    laterPublicCardPlayEventIds: [],
  });
  assert.ok(damageCandidate);
  const damageNarration = fanjianSettlementNarration(damageCandidate, damageTimeline);
  assert.equal(damageNarration?.supportingMessage, "Suits differ; Target's damage was prevented.");
  assert.equal(damageNarration?.latestCommittedEventId, damageAction.damage.eventId);
  assert.equal(skillEffectSettlementCandidate({
    settlements: [fanjian.action], active: { eventId: fanjian.action.eventId, exiting: false },
    timeline: [fanjian.rootEvent, { ...fanjian.revealEvent, card: { ...fanjian.revealEvent.card, id: "other-card" } }, fanjian.settlementEvent],
    players, publicAnnouncementTimelineEventIds: fanjian.timeline.map((event) => event.id), laterPublicCardPlayEventIds: [],
  }), null, "a reveal with another physical identity is rejected");
  const laterPlay = { type: "card", id: "later-play", action: "play", card: { id: "later-face", kind: "Attack" } };
  assert.equal(skillEffectSettlementCandidate({
    settlements: [fanjian.action], active: { eventId: fanjian.action.eventId, exiting: false },
    timeline: [...fanjian.timeline, laterPlay], players, publicAnnouncementTimelineEventIds: [...fanjian.timeline.map((event) => event.id), laterPlay.id],
    laterPublicCardPlayEventIds: ["later-play"],
  }), null, "a newer public play still supersedes the completed settlement");
});

test("D3 Dismantle candidate preserves converted root proof, physical source zone and exact movement", () => {
  const rootPhysicalCard = { id: "converted-root", kind: "Attack", suit: "club", rank: 6 };
  const acquiredFace = { id: "target-card", kind: "Peach", suit: "diamond", rank: 4 };
  const settlement = {
    semantics: "PROVEN", eventId: "dismantle-result", rootEventId: "dismantle-root", rootResolutionId: "dismantle-resolution",
    sourceId: "source", targetId: "target", outcome: "DISMANTLE_RESOLVED", sourceZone: "hand",
    affectedCardOwnerId: "target", destinationZone: "discard", destinationOwnerId: null,
    rootPhysicalCard, resultingCardKind: "Dismantle", rootInteractionId: "d-i", rootFrameId: "d-f", affectedCardFace: acquiredFace,
  };
  const rootEvent = {
    type: "card", id: settlement.rootEventId, resolutionId: settlement.rootResolutionId,
    action: "play", player: "Source", actorId: "source", target: "Target", card: rootPhysicalCard,
    publicCardEffects: [{
      effectClass: "CONVERSION", effectId: "conversion-d", semantics: "PROVEN", eventId: settlement.rootEventId,
      activationOwnerId: "source", targetId: "target", resultingCardKind: "Dismantle", outcome: "AS_DISMANTLE",
      materials: [{ cardId: rootPhysicalCard.id, ownerId: "source", fromZone: "HAND", toZone: "DISCARD" }],
    }],
  };
  const settlementEvent = {
    type: "card", id: settlement.eventId, resolutionId: settlement.rootResolutionId,
    action: "discard", importance: "essential", finalResult: true, card: acquiredFace,
    publicDismantleSettlement: { ...settlement }, publicSequence: 12,
  };
  const input = {
    settlements: [settlement], active: {
      eventId: settlement.eventId, roomCode: "ROOM1", rootEventId: settlement.rootEventId, publicSequence: 12,
      exiting: false, journeySettled: false, h4VisibleSinceMs: null,
    }, retirementReason: null, roomCode: "ROOM1", liveRootEventId: settlement.rootEventId,
    timeline: [rootEvent, settlementEvent], players,
  };
  const candidate = dismantleSettlementCandidate(input);
  assert.ok(candidate);
  assert.equal(candidate.action.sourceZone, "hand");
  assert.equal(candidate.action.affectedCardFace.id, acquiredFace.id);
  assert.deepEqual(candidate.source, players[0]);
  assert.equal(dismantleSettlementCandidate({ ...input, retirementReason: "superseded" }), null);
  assert.equal(dismantleSettlementCandidate({ ...input, settlements: [{ ...settlement, sourceZone: "equipment" }] }), null);
});

test("D3 Attack Hit candidate remains bound to the exact public Attack root and settlement", () => {
  const action = {
    semantics: "PROVEN", eventId: "attack-hit", rootEventId: "attack-root", rootResolutionId: "attack-resolution",
    sourceId: "source", targetId: "target", outcome: "ATTACK_DAMAGE_APPLIED",
  };
  const rootEvent = {
    type: "card", id: action.rootEventId, resolutionId: action.rootResolutionId,
    action: "play", player: "Source", actorId: "source", target: "Target",
    card: { id: "attack-card", kind: "Attack", suit: "club", rank: 9 },
  };
  const settlementEvent = {
    type: "message", id: action.eventId, resolutionId: action.rootResolutionId,
    importance: "essential", finalResult: true, publicAttackHitSettlement: { ...action },
  };
  const input = {
    settlements: [action], active: { eventId: action.eventId, exiting: false }, supersessionReason: null,
    timeline: [rootEvent, settlementEvent], players, publicCardEffects: [],
  };
  const candidate = attackHitSettlementCandidate(input);
  assert.ok(candidate);
  assert.equal(candidate.rootEvent.id, action.rootEventId);
  assert.equal(candidate.serpentSpearProof, null);
  assert.equal(attackHitSettlementCandidate({ ...input, timeline: [{ ...rootEvent, resolutionId: "stale" }, settlementEvent] }), null);
  assert.equal(attackHitSettlementCandidate({ ...input, supersessionReason: "retired" }), null);
});
