import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  assemblePublicPresentationTraceSnapshot,
  buildAttackDodgePresentationTraceSection,
  buildCurrentActionTraceSection,
  buildPendingAttackTraceSection,
  buildProofEvaluationTraceSection,
  buildPublicCardDisplayTraceSection,
  buildPublicPresentationTraceHoldSection,
  buildRoomTraceSection,
} from "../app/presentation/diagnostics/public-presentation-trace-model.ts";

const pageSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
const seats = new Map([["viewer-id", 0], ["source-id", 1], ["target-id", 2], ["responder-id", 3]]);

const rootAction = {
  action: "ATTACK", semantics: "PROVEN", rootEventId: "attack-event", interactionId: "interaction-a",
  rootFrameId: "frame-a", checkpointId: "checkpoint-a", presentationRevision: 7,
  sourceId: "source-id", targetId: "target-id", cardKind: "Attack", physicalCardKind: "Attack",
};
const proofIdentity = {
  rootEventId: "attack-event", responseEventId: "dodge-event", rootResolutionId: "attack-resolution",
  responseResolutionId: "dodge-resolution", interactionId: "interaction-a", rootFrameId: "frame-a",
};
const proof = {
  semantics: "PROVEN", ...proofIdentity, rootSourceId: "source-id", targetId: "target-id",
  responseActorId: "responder-id", counterRelation: "BLOCKS_TARGET_EFFECT",
};
const response = {
  eventId: "dodge-event", actorId: "responder-id", cardFace: { id: "physical-dodge", kind: "Dodge" },
};

function buildSnapshot({ mode = "attack" } = {}) {
  const groupMode = mode === "group";
  const absentProof = mode === "absent-proof";
  const retired = mode === "retired";
  const captureFailure = mode === "capture-failure";
  const interaction = groupMode ? {
    semantics: "GROUP", stage: "GROUP_RESOLUTION", interactionId: "group-interaction",
    rootFrameId: "group-frame", activeFrameId: "group-frame", checkpointId: "group-checkpoint",
    presentationRevision: 2, sourceId: "source-id", currentParticipantId: "target-id",
    decisionActorId: "target-id", targetIds: ["target-id"],
  } : absentProof || retired ? null : {
    semantics: "ATTACK", stage: "ATTACK_RESPONSE", interactionId: "interaction-a",
    rootFrameId: "frame-a", activeFrameId: "frame-b", checkpointId: "checkpoint-a",
    presentationRevision: 7, sourceId: "source-id", currentParticipantId: "responder-id",
    decisionActorId: "responder-id", targetIds: ["target-id"],
  };
  const groupProof = groupMode ? {
    server: { semantics: "PROVEN", interactionId: "group-interaction", groupFrameId: "group-frame",
      rootEventId: "group-event", rootCardId: "physical-group", sourceId: "source-id", cardKind: "BarbarianInvasion" },
    client: { semantics: "PROVEN", interactionId: "group-interaction", groupFrameId: "group-frame",
      rootEventId: "group-event", rootCardId: "physical-group", sourceId: "source-id", cardKind: "BarbarianInvasion" },
    settlement: { semantics: "PROVEN", interactionId: "group-interaction", groupFrameId: "group-frame",
      rootEventId: "group-event", rootCardId: "physical-group", sourceId: "source-id", cardKind: "BarbarianInvasion" },
  } : { server: null, client: null, settlement: null };
  const timelineEvents = absentProof ? [{
    eventId: "attack-event", action: "play", cardKind: "Attack", playedAs: null,
    resolutionId: "attack-resolution", presentation: true, presented: true,
  }] : groupMode ? [] : [
    { eventId: "attack-event", action: "play", cardKind: "Attack", playedAs: null,
      resolutionId: "attack-resolution", presentation: true, presented: true },
    { eventId: "dodge-event", action: "play", cardKind: "Dodge", playedAs: null,
      resolutionId: "dodge-resolution", presentation: true, presented: false },
  ];
  const action = groupMode ? {
    rootEventId: "group-event", cardFace: { id: "physical-group", kind: "BarbarianInvasion" },
    sourceId: "source-id", targetId: null, interactionId: "group-interaction", rootFrameId: "group-frame",
    checkpointId: "group-checkpoint", presentationRevision: 2, cardKind: "BarbarianInvasion",
    hasMotion: true, motionType: "group-root", phaseNotice: null, response: null, responses: [],
    settlement: { eventId: "group-result", outcome: "GROUP_RESOLVED" }, responseHistoryEventIds: [],
  } : absentProof || retired ? null : {
    rootEventId: "attack-event", cardFace: { id: "physical-attack", kind: "Attack" },
    sourceId: "source-id", targetId: "target-id", interactionId: "interaction-a", rootFrameId: "frame-a",
    checkpointId: "checkpoint-a", presentationRevision: 7, cardKind: "Attack", hasMotion: !captureFailure,
    motionType: captureFailure ? null : "attack-dodge", phaseNotice: null,
    response: captureFailure ? null : response, responses: captureFailure ? [] : [response],
    settlement: captureFailure ? null : { eventId: "dodge-event", outcome: "ATTACK_BLOCKED_BY_DODGE" },
    responseHistoryEventIds: captureFailure ? [] : ["dodge-event"],
  };
  const gate = captureFailure ? {
    candidateEventId: "dodge-event", publicResponseEventId: null, publicCardDisplayReady: true,
    alreadyActive: false, alreadyCaptured: false, eligible: false,
    rejectionReasons: ["public-response-card-missing"],
  } : retired || absentProof ? {
    candidateEventId: null, publicResponseEventId: null, publicCardDisplayReady: false,
    alreadyActive: false, alreadyCaptured: false, eligible: false,
    rejectionReasons: ["no-blocked-by-dodge-settlement", "public-card-display-not-ready", "public-response-card-missing"],
  } : {
    candidateEventId: "dodge-event", publicResponseEventId: "dodge-event", publicCardDisplayReady: true,
    alreadyActive: false, alreadyCaptured: false, eligible: true, rejectionReasons: [],
  };
  const presentation = buildAttackDodgePresentationTraceSection({
    interaction,
    groupRootCardProof: groupProof,
    serverRootAction: groupMode || absentProof || retired ? null : rootAction,
    clientRootAction: groupMode || absentProof || retired ? null : rootAction,
    serverDodgeProofCount: groupMode || absentProof || retired ? 0 : 1,
    clientDodgeProofs: groupMode || absentProof || retired ? [] : [proof],
    validatedTimelineEvents: timelineEvents,
  }, seats);
  const proofEvaluation = buildProofEvaluationTraceSection({
    count: groupMode || absentProof || retired ? 0 : 1,
    validCount: groupMode || absentProof || retired ? 0 : 1,
    evaluations: groupMode || absentProof || retired ? [] : [{ proof: { semantics: proof.semantics, ...proofIdentity }, reasons: [] }],
    liveRootMatchCount: groupMode || absentProof || retired ? 0 : 1,
    heldSettlementMatchCount: groupMode || absentProof || retired ? 0 : 1,
    selectedCandidateReason: groupMode || absentProof || retired ? null : "candidate-selected",
    newlyObservedResponseEventIds: groupMode || absentProof || retired ? [] : ["dodge-event"],
    capturedSettlementProof: groupMode || absentProof || retired ? null : proofIdentity,
    selectedCandidateIdentity: groupMode || absentProof || retired ? null : proofIdentity,
    proofCandidateSelected: !groupMode && !absentProof && !retired,
  });
  const publicCardDisplay = buildPublicCardDisplayTraceSection({
    action,
    responseForTrace: groupMode || absentProof || retired || captureFailure ? null : response,
    publicViewerId: "viewer-id",
    publicPlayerSeats: seats,
    currentParticipantId: interaction?.currentParticipantId ?? null,
    semanticStage: interaction?.stage ?? null,
    groupSettlement: groupMode ? {
      activeEventId: "group-result", pendingEventIds: ["group-next"], projectedEventIds: ["group-result"],
      candidateEventId: "group-result", timelineFinalEventIds: ["group-result"],
    } : { activeEventId: null, pendingEventIds: [], projectedEventIds: [], candidateEventId: null, timelineFinalEventIds: [] },
    enabled: !retired,
    ready: !retired && !absentProof,
    ownsPresentation: !retired && !absentProof,
    journeyOwnership: { ready: !retired, actionKey: retired ? "" : "journey-key", viewerId: "viewer-id",
      eventIds: retired ? [] : ["attack-event", "dodge-event"], cardIds: retired ? [] : ["physical-attack", "physical-dodge"] },
    ownedEventCount: retired ? 0 : 2,
    temporarilyBlockedBy: { targetPreview: false, opponentInspection: false, targetCardPickerModal: false,
      expandedOpponent: false, groupScopePreview: groupMode },
    foregroundArbitration: { pendingJourneyClaimCount: 1, pendingObligationCount: 1 },
  });
  const hold = buildPublicPresentationTraceHoldSection({
    eventId: retired || absentProof ? null : "dodge-event",
    phase: retired || absentProof ? null : "reading",
    remainingMs: retired || absentProof ? null : 3200,
    superseded: retired,
    retirementReason: retired ? "root-retired" : null,
    capturedEventCount: retired ? 2 : 1,
    settlementCaptureGate: gate,
    resultReadRemainingMs: retired || absentProof || captureFailure ? null : 3200,
    publicAction: action ? { cardKind: action.cardKind, hasResponse: Boolean(action.response) } : null,
  });
  return assemblePublicPresentationTraceSnapshot({
    room: buildRoomTraceSection({ status: "playing", phase: "response", turnSeat: 0, viewerId: "viewer-id" }, seats),
    currentAction: buildCurrentActionTraceSection(groupMode || absentProof || retired ? null : {
      kind: "response", requirement: "dodge", actorId: "responder-id", deadline: 345,
    }, "viewer-id", seats),
    pendingAttack: buildPendingAttackTraceSection(groupMode || absentProof || retired ? null : {
      sourceId: "source-id", targetId: "target-id", deadline: 456,
    }, seats),
    presentation: { ...presentation },
    proofEvaluation,
    publicCardDisplay,
    hold,
  });
}

const goldenAttackDodge = {
  room: { status: "playing", phase: "response", turnSeat: 0, viewerSeat: 0 },
  currentAction: { kind: "response", requirement: "dodge", actorSeat: 3, actorIsViewer: false, deadlineAt: 345 },
  pendingAttack: { sourceSeat: 1, targetSeat: 2, deadlineAt: 456 },
  presentation: {
    interaction: { semantics: "ATTACK", stage: "ATTACK_RESPONSE", interactionId: "interaction-a", rootFrameId: "frame-a",
      activeFrameId: "frame-b", checkpointId: "checkpoint-a", presentationRevision: 7, sourceSeat: 1,
      currentParticipantSeat: 3, decisionActorSeat: 3, targetSeats: [2] },
    groupRootCardProof: { server: null, client: null, settlement: null },
    serverRootAction: { semantics: "PROVEN", rootEventId: "attack-event", interactionId: "interaction-a", rootFrameId: "frame-a",
      checkpointId: "checkpoint-a", presentationRevision: 7, sourceSeat: 1, targetSeat: 2, cardKind: "Attack",
      physicalCardKind: "Attack", playedAs: null },
    clientRootAction: { semantics: "PROVEN", rootEventId: "attack-event", interactionId: "interaction-a", rootFrameId: "frame-a",
      checkpointId: "checkpoint-a", presentationRevision: 7, sourceSeat: 1, targetSeat: 2, cardKind: "Attack",
      physicalCardKind: "Attack", playedAs: null },
    serverDodgeProofCount: 1,
    clientDodgeProofs: [{ semantics: "PROVEN", rootEventId: "attack-event", responseEventId: "dodge-event",
      rootResolutionId: "attack-resolution", responseResolutionId: "dodge-resolution", interactionId: "interaction-a",
      rootFrameId: "frame-a", sourceSeat: 1, targetSeat: 2, responseActorSeat: 3, relation: "BLOCKS_TARGET_EFFECT" }],
    validatedTimelineEvents: [
      { eventId: "attack-event", action: "play", cardKind: "Attack", playedAs: null, resolutionId: "attack-resolution", presentation: true, presented: true },
      { eventId: "dodge-event", action: "play", cardKind: "Dodge", playedAs: null, resolutionId: "dodge-resolution", presentation: true, presented: false },
    ],
  },
  proofEvaluation: { count: 1, validCount: 1, evaluations: [{ semantics: "PROVEN", rootEventId: "attack-event",
    responseEventId: "dodge-event", rootResolutionId: "attack-resolution", responseResolutionId: "dodge-resolution",
    interactionId: "interaction-a", rootFrameId: "frame-a", reasons: [] }], liveRootMatchCount: 1,
    heldSettlementMatchCount: 1, selectedCandidateReason: "candidate-selected", newlyObservedResponseEventIds: ["dodge-event"],
    capturedSettlementProof: { responseEventId: "dodge-event", rootEventId: "attack-event", rootResolutionId: "attack-resolution",
      responseResolutionId: "dodge-resolution", interactionId: "interaction-a", rootFrameId: "frame-a" },
    selectedCandidateIdentity: { responseEventId: "dodge-event", rootEventId: "attack-event", rootResolutionId: "attack-resolution",
      responseResolutionId: "dodge-resolution", interactionId: "interaction-a", rootFrameId: "frame-a" }, proofCandidateSelected: true },
  publicCardDisplay: { eventId: "dodge-event", publicCardId: "physical-dodge", publicActorId: "responder-id",
    rootEventId: "attack-event", rootCardId: "physical-attack", actualAuthorId: "source-id", interactionId: "interaction-a",
    rootFrameId: "frame-a", checkpointId: "checkpoint-a", presentationRevision: 7, candidateRendererKind: "attack-dodge-journey",
    candidateMotionType: "attack-dodge", revealDurationMs: 4000, moveDurationMs: 380, publicViewerId: "viewer-id",
    currentParticipantId: "responder-id", semanticStage: "ATTACK_RESPONSE", phaseNotice: null, sourceSeat: 1, targetSeat: 2,
    rootCardKind: "Attack", cardKindForDisplayedEvent: "Dodge", responseEvents: [{ eventId: "dodge-event",
      publicActorId: "responder-id", publicCardId: "physical-dodge", cardKind: "Dodge" }], responseEventId: "dodge-event",
    responseActorSeat: 3, responseCardFaceKind: "Dodge", settlementOutcome: "ATTACK_BLOCKED_BY_DODGE",
    groupSettlementHandoff: { activeEventId: null, pendingEventIds: [], projectedEventIds: [], candidateEventId: null, timelineFinalEventIds: [] },
    enabled: true, ready: true, ownsPresentation: true, journeyOwnership: { ready: true, actionKey: "journey-key", viewerMatches: true,
      eventIds: ["attack-event", "dodge-event"], cardIds: ["physical-attack", "physical-dodge"] },
    responseHistoryEventIds: ["dodge-event"], ownedEventCount: 2, temporarilyBlockedBy: { targetPreview: false,
      opponentInspection: false, targetCardPickerModal: false, expandedOpponent: false, groupScopePreview: false },
    foregroundArbitration: { pendingJourneyClaimCount: 1, pendingObligationCount: 1 } },
  hold: { eventId: "dodge-event", phase: "reading", remainingMs: 3200, superseded: false, retirementReason: null,
    capturedEventCount: 1, settlementCaptureGate: { candidateEventId: "dodge-event", publicResponseEventId: "dodge-event",
      publicCardDisplayReady: true, alreadyActive: false, alreadyCaptured: false, eligible: true, rejectionReasons: [] },
    resultReadRemainingMs: 3200, activeRootLifecycle: null },
};

test("serialized Attack/Dodge trace matches the pinned pre-extraction golden", () => {
  assert.equal(JSON.stringify(buildSnapshot()), JSON.stringify(goldenAttackDodge));
  const serialized = JSON.stringify(buildSnapshot());
  for (const forbidden of ["privateHand", "triggerOptions", "eligibleCardIds", "playerRole", "hiddenCardName"]) {
    assert.equal(serialized.includes(forbidden), false, forbidden);
  }
});

test("Group and absent-proof trace sections retain their baseline shape and identity order", () => {
  const group = buildSnapshot({ mode: "group" });
  assert.equal(JSON.stringify(group.presentation), JSON.stringify({
    interaction: { semantics: "GROUP", stage: "GROUP_RESOLUTION", interactionId: "group-interaction", rootFrameId: "group-frame",
      activeFrameId: "group-frame", checkpointId: "group-checkpoint", presentationRevision: 2, sourceSeat: 1,
      currentParticipantSeat: 2, decisionActorSeat: 2, targetSeats: [2] },
    groupRootCardProof: {
      server: { semantics: "PROVEN", interactionId: "group-interaction", groupFrameId: "group-frame", rootFrameId: "group-frame",
        rootEventId: "group-event", rootCardId: "physical-group", sourceId: "source-id", cardKind: "BarbarianInvasion" },
      client: { semantics: "PROVEN", interactionId: "group-interaction", groupFrameId: "group-frame", rootFrameId: "group-frame",
        rootEventId: "group-event", rootCardId: "physical-group", sourceId: "source-id", cardKind: "BarbarianInvasion" },
      settlement: { semantics: "PROVEN", interactionId: "group-interaction", groupFrameId: "group-frame", rootFrameId: "group-frame",
        rootEventId: "group-event", rootCardId: "physical-group", sourceId: "source-id", cardKind: "BarbarianInvasion" },
    },
    serverRootAction: null, clientRootAction: null, serverDodgeProofCount: 0, clientDodgeProofs: [], validatedTimelineEvents: [],
  }));
  const absentProof = buildSnapshot({ mode: "absent-proof" });
  assert.equal(JSON.stringify({ presentation: absentProof.presentation, proofEvaluation: absentProof.proofEvaluation }), JSON.stringify({
    presentation: { interaction: null, groupRootCardProof: { server: null, client: null, settlement: null },
      serverRootAction: null, clientRootAction: null, serverDodgeProofCount: 0, clientDodgeProofs: [],
      validatedTimelineEvents: [{ eventId: "attack-event", action: "play", cardKind: "Attack", playedAs: null,
        resolutionId: "attack-resolution", presentation: true, presented: true }] },
    proofEvaluation: { count: 0, validCount: 0, evaluations: [], liveRootMatchCount: 0, heldSettlementMatchCount: 0,
      selectedCandidateReason: null, newlyObservedResponseEventIds: [], capturedSettlementProof: null,
      selectedCandidateIdentity: null, proofCandidateSelected: false },
  }));
});

test("capture-failure and retired-state diagnostics preserve nulls and rejection reasons", () => {
  const captureFailure = buildSnapshot({ mode: "capture-failure" });
  assert.equal(JSON.stringify(captureFailure.hold.settlementCaptureGate), JSON.stringify({
    candidateEventId: "dodge-event", publicResponseEventId: null, publicCardDisplayReady: true,
    alreadyActive: false, alreadyCaptured: false, eligible: false,
    rejectionReasons: ["public-response-card-missing"],
  }));
  const retired = buildSnapshot({ mode: "retired" });
  assert.equal(JSON.stringify(retired.hold), JSON.stringify({
    eventId: null, phase: null, remainingMs: null, superseded: true, retirementReason: "root-retired", capturedEventCount: 2,
    settlementCaptureGate: { candidateEventId: null, publicResponseEventId: null, publicCardDisplayReady: false,
      alreadyActive: false, alreadyCaptured: false, eligible: false,
      rejectionReasons: ["no-blocked-by-dodge-settlement", "public-card-display-not-ready", "public-response-card-missing"] },
    resultReadRemainingMs: null, activeRootLifecycle: null,
  }));
});

test("inactive and irrelevant GameRoom trace leaves do not evaluate section projections", () => {
  const start = pageSource.indexOf("const attackDodgeTraceSnapshot = attackDodgeTraceRelevant ? (() => {");
  const end = pageSource.indexOf("const attackDodgeTraceSnapshotJson =", start);
  assert.ok(start >= 0 && end > start, "the existing relevance gate encloses snapshot projection");
  const gatedProjection = pageSource.slice(start, end).trimEnd();
  for (const builder of ["buildRoomTraceSection", "buildCurrentActionTraceSection", "buildPendingAttackTraceSection",
    "buildAttackDodgePresentationTraceSection", "buildProofEvaluationTraceSection", "buildPublicCardDisplayTraceSection",
    "buildPublicPresentationTraceHoldSection"]) {
    assert.match(gatedProjection, new RegExp(`${builder}\\(`), `${builder} remains behind the lazy gate`);
  }
  assert.match(gatedProjection, /\}\)\(\) : null;$/,
    "a disabled or irrelevant trace returns null without reading the section inputs");
  assert.match(pageSource, /const recentAttackDodgeTimeline = attackDodgeUxTraceActive \?/,
    "the eight-event selection remains behind the active trace gate");
  assert.match(pageSource, /attackDodgeResponseEvaluations\.filter\([\s\S]*?\.slice\(-12\)/,
    "the twelve-proof selection remains in GameRoom");
  assert.equal(buildSnapshot({ mode: "retired" }).presentation.validatedTimelineEvents.length, 2,
    "a retired but recently observed public interaction still makes the snapshot relevant");
});
