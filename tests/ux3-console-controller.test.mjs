import assert from "node:assert/strict";
import test from "node:test";
import { buildConsoleDecisionDisplay } from "../game/console-decision.ts";
import {
  buildConsoleVerifiedCopies,
  selectConsoleInstruction,
  selectConsoleKind,
  selectConsolePrimaryCandidates,
  selectConsoleResponseDecline,
  selectConsoleSecondaryControls,
  selectConsoleSelection,
  selectEndTurnConfirmationAuthorizationReason,
  selectLocalSemanticResponseGuidance,
  selectPrivateTurnGuidance,
} from "../app/interaction/console-controller.ts";

const candidateFacts = (overrides = {}) => Object.fromEntries(
  ["borrowedSword", "activeSkill", "targetCardPicker", "triggerCards", "triggerTarget", "response", "firstAid", "sharedDyingPeach", "rescue", "discard", "turn"]
    .map((key) => [key, { visible: false, label: "Confirm", enabled: false, ...overrides[key] }]),
);

test("Console kind selection preserves the established precedence and response labels", () => {
  assert.equal(selectConsoleKind({
    canChooseTargetCard: true,
    hasTargetCardPicker: false,
    borrowedSwordTargetSelectionActive: true,
    borrowedSwordForcedChoiceActive: false,
    activeSkillSelection: false,
    activeSkillTargetSelection: false,
    triggerResponse: false,
    canRespond: false,
    rescueDecisionReady: false,
    canChooseHarvest: false,
    hasPrivateDistribution: false,
    hasPrivateDeckReorder: false,
    isMyTurn: false,
    phase: "response",
    currentActionKind: "response",
    currentActionOwnedByViewer: true,
  }), "target-card");

  const responseKind = (responseRequirement) => selectConsoleKind({
    canChooseTargetCard: false,
    hasTargetCardPicker: false,
    borrowedSwordTargetSelectionActive: false,
    borrowedSwordForcedChoiceActive: false,
    activeSkillSelection: false,
    activeSkillTargetSelection: false,
    triggerResponse: false,
    canRespond: true,
    responseRequirement,
    rescueDecisionReady: false,
    canChooseHarvest: false,
    hasPrivateDistribution: false,
    hasPrivateDeckReorder: false,
    isMyTurn: false,
    phase: "response",
    currentActionKind: "response",
    currentActionOwnedByViewer: true,
  });
  assert.equal(responseKind("dodge"), "response");
  assert.equal(responseKind("attack"), "duel");
  assert.equal(responseKind("negate"), "judgement");
  assert.equal(responseKind(undefined), "response");
});

test("named selection facts retain the legacy first-match order", () => {
  const daqiao = { active: true, hasInput: false, count: 0, min: 2, max: 2, summary: "" };
  const target = { active: true, hasInput: true, count: 1, min: 1, max: 1, summary: "1/1 selected" };
  assert.equal(selectConsoleSelection({ daqiaoDeflection: daqiao, localTarget: target }), daqiao);
  assert.equal(selectConsoleSelection({ localTarget: target, responseProvider: daqiao }), target);
  assert.equal(selectConsoleSelection({}), undefined);
});

test("primary candidates keep stable source order, exact priorities, and disabled winners", () => {
  const candidates = selectConsolePrimaryCandidates(candidateFacts({
    borrowedSword: { visible: true, label: "Confirm", enabled: false },
    activeSkill: { visible: true, label: "Confirm", enabled: true },
    targetCardPicker: { visible: true, label: "Confirm", enabled: true },
    triggerCards: { visible: true, label: "Confirm", enabled: true },
    triggerTarget: { visible: true, label: "Confirm", enabled: true },
    response: { visible: true, label: "Confirm", enabled: true },
    firstAid: { visible: true, label: "Confirm", enabled: true },
    sharedDyingPeach: { visible: true, label: "Confirm", enabled: true },
    rescue: { visible: true, label: "Peach", enabled: true },
    discard: { visible: true, label: "Discard 2 selected", enabled: true },
    turn: { visible: true, label: "Play", enabled: true },
  }));
  assert.deepEqual(candidates.map(({ id, priority }) => [id, priority]), [
    ["borrowed-sword", 80], ["active-skill", 70], ["target-card-picker", 70], ["trigger-cards", 70],
    ["trigger-target", 70], ["response", 60], ["first-aid", 65], ["shared-dying-peach", 66],
    ["rescue", 60], ["discard", 60], ["turn", 40],
  ]);
  const disabledWinner = buildConsoleDecisionDisplay({
    kind: "response",
    instruction: "Choose a response.",
    viewerIsDecisionActor: true,
    authoritativeDecision: true,
    busy: false,
    primaryCandidates: candidates,
  });
  assert.deepEqual(disabledWinner.primary, { id: "borrowed-sword", label: "Confirm", enabled: false });
  assert.equal(disabledWinner.coherent, true);

  const tie = buildConsoleDecisionDisplay({
    kind: "response",
    instruction: "Choose a response.",
    viewerIsDecisionActor: true,
    authoritativeDecision: true,
    busy: false,
    primaryCandidates: candidates.filter(({ id }) => id === "active-skill" || id === "target-card-picker"),
  });
  assert.equal(tie.primary, null, "unrelated equal-priority primary choices remain fail-closed");
  assert.equal(tie.coherent, false);

  const paceBlockedTurn = selectConsolePrimaryCandidates(candidateFacts({
    turn: { visible: true, label: "Confirm", enabled: false },
  }));
  assert.deepEqual(paceBlockedTurn, [{ id: "turn", label: "Confirm", enabled: false, priority: 40 }],
    "a pending PACE gate keeps preselection present but blocks the existing commit candidate");
});

const attackResponse = {
  version: 3,
  kind: "response",
  actorId: "p1",
  deadline: 100,
  reason: "Respond to Attack",
  legalActions: ["respond", "decline_response"],
  requirement: "dodge",
};
const provenAttackView = {
  hasInteraction: true,
  interactionId: "i1",
  stage: "ATTACK_RESPONSE",
  currentParticipantId: "p1",
  activeTargetIds: ["p1"],
  rootAction: { semantics: "PROVEN", action: "ATTACK", targetId: "p1" },
  duelExchange: null,
  groupResolution: null,
};
const responseFacts = (overrides = {}) => ({
  currentAction: attackResponse,
  viewerId: "p1",
  viewerIsDecisionActor: true,
  canDeclineResponse: true,
  clientPresentation: provenAttackView,
  borrowedSwordForcedChoiceActive: false,
  sharedNegationWindow: false,
  ...overrides,
});

test("damage decline requires the corresponding proven Attack, Duel, or current Group response", () => {
  const attack = selectConsoleResponseDecline(responseFacts());
  assert.equal(attack.attackDamageResponseDecline, true);
  assert.equal(attack.declineAcceptsDamage, true);
  assert.equal(attack.responseDeclineLabel, "TAKE DAMAGE");

  const wrongTarget = selectConsoleResponseDecline(responseFacts({
    clientPresentation: { ...provenAttackView, activeTargetIds: ["p2"], rootAction: { ...provenAttackView.rootAction, targetId: "p2" } },
  }));
  assert.equal(wrongTarget.declineAcceptsDamage, false);
  assert.equal(wrongTarget.responseDeclineLabel, "Skip");

  const spectator = selectConsoleResponseDecline(responseFacts({ viewerIsDecisionActor: false }));
  assert.equal(spectator.declineAcceptsDamage, false);

  const duel = selectConsoleResponseDecline(responseFacts({
    currentAction: { ...attackResponse, requirement: "attack" },
    clientPresentation: {
      ...provenAttackView,
      stage: "DUEL_EXCHANGE",
      duelExchange: { semantics: "PROVEN", currentParticipantId: "p1" },
    },
  }));
  assert.equal(duel.duelDamageResponseDecline, true);

  const group = selectConsoleResponseDecline(responseFacts({
    clientPresentation: {
      ...provenAttackView,
      stage: "GROUP_RESOLUTION",
      groupResolution: {
        interactionId: "i1",
        currentParticipantId: "p1",
        cardKind: "RainingArrows",
        participants: [{ playerId: "p1", status: "CURRENT" }],
      },
    },
  }));
  assert.equal(group.groupDamageResponseDecline, true);
  assert.equal(group.rainingArrowsDamageDecline, true);
  assert.equal(group.responseDeclineLabel, "TAKE DAMAGE");
  assert.equal(selectConsoleResponseDecline(responseFacts({ canDeclineResponse: false })).declineAcceptsDamage, false);
});

test("special decline labels keep Give up Weapon, proven damage, Pass, then Skip precedence", () => {
  assert.equal(selectConsoleResponseDecline(responseFacts({ borrowedSwordForcedChoiceActive: true })).responseDeclineLabel, "Give up Weapon");
  assert.equal(selectConsoleResponseDecline(responseFacts({ sharedNegationWindow: true })).responseDeclineLabel, "TAKE DAMAGE");
  assert.equal(selectConsoleResponseDecline(responseFacts({
    currentAction: { ...attackResponse, requirement: "negate" },
    clientPresentation: { ...provenAttackView, stage: "NEGATION_CHAIN", rootAction: null },
    sharedNegationWindow: true,
  })).responseDeclineLabel, "Pass");
  assert.equal(selectConsoleResponseDecline(responseFacts({
    currentAction: { ...attackResponse, requirement: "negate" },
    clientPresentation: { ...provenAttackView, stage: "NEGATION_CHAIN", rootAction: null },
  })).responseDeclineLabel, "Skip");
});

test("Console instruction order keeps PACE first and preserves private fallbacks", () => {
  const base = {
    pacingWaitGuidance: null,
    sharedWindowExpired: false,
    privateSharedAcknowledgement: null,
    privateSharedGuidance: null,
    privateNegationAcknowledgement: null,
    privateHarvestChoiceGuidance: null,
    borrowedSwordTargetSelectionActive: false,
    borrowedSwordForcedChoiceActive: false,
    pendingBorrowedSword: null,
    players: [],
    publicDiscardHandoff: false,
    localWaitAlreadyPublic: false,
    publicActivityKind: "none",
    consoleIsDecisionActor: false,
    currentAction: null,
    lustSelectionActive: false,
    lustSelectionInstruction: null,
    sharedNegationWindow: false,
    negationResponseGuidance: false,
    privateResponseGuidance: null,
    privateTurnGuidance: null,
    decisionPresentation: { primaryStatus: "Game status", supportingInstruction: "Waiting", isWaiting: false },
  };
  assert.equal(selectConsoleInstruction({
    ...base,
    pacingWaitGuidance: "Waiting for the current action to finish.",
    privateSharedAcknowledgement: "Response submitted.",
  }), "Waiting for the current action to finish.");
  assert.equal(selectConsoleInstruction({
    ...base,
    sharedWindowExpired: true,
    privateSharedAcknowledgement: "Response submitted.",
  }), "Waiting for window resolution.");
  assert.equal(selectConsoleInstruction({ ...base, localWaitAlreadyPublic: true, decisionPresentation: { ...base.decisionPresentation, isWaiting: true } }), "No action needed.");
  assert.equal(selectConsoleInstruction({
    ...base,
    consoleIsDecisionActor: true,
    privateResponseGuidance: "Play an eligible Dodge.",
    decisionPresentation: { ...base.decisionPresentation, primaryStatus: "YOUR DECISION" },
  }), "Play an eligible Dodge.");
  assert.equal(selectConsoleInstruction({
    ...base,
    publicActivityKind: "interaction",
    decisionPresentation: { ...base.decisionPresentation, isWaiting: true },
  }), "Waiting");
  assert.equal(selectConsoleInstruction({ ...base, pacingWaitGuidance: "" }), "",
    "nullish pacing fallback keeps an explicit empty value distinct from null");
  assert.equal(selectConsoleInstruction({
    ...base,
    publicActivityKind: "interaction",
    sharedNegationWindow: true,
    currentAction: { kind: "response", reason: "" },
  }), "Negation response window", "the Negation reason keeps its existing truthy fallback");
});

test("semantic response copy requires the current actor, response capability, and matching provider", () => {
  const facts = {
    viewerIsDecisionActor: true,
    currentAction: { kind: "response", requirement: "dodge" },
    canRespond: true,
    genericResponse: true,
    semanticResponseOptions: [{ satisfies: "dodge" }],
  };
  assert.equal(selectLocalSemanticResponseGuidance(facts), true);
  assert.equal(selectLocalSemanticResponseGuidance({ ...facts, viewerIsDecisionActor: false }), false);
  assert.equal(selectLocalSemanticResponseGuidance({ ...facts, semanticResponseOptions: [{ satisfies: "attack" }] }), false);
  assert.equal(selectLocalSemanticResponseGuidance({ ...facts, currentAction: { kind: "turn", requirement: "dodge" } }), false);
});

test("private turn guidance uses passed CurrentAction capabilities without replacing authorization", () => {
  assert.equal(selectPrivateTurnGuidance({ isCurrentViewerTurn: true, isDrawPhase: true, canDraw: true, isPlayPhase: false, canPlayCard: false, canUseHeroSkill: false, canEndPlay: false }), "Draw your cards.");
  assert.equal(selectPrivateTurnGuidance({ isCurrentViewerTurn: true, isDrawPhase: false, canDraw: false, isPlayPhase: true, canPlayCard: true, canUseHeroSkill: true, canEndPlay: true }), "Play an eligible card or use an available Hero skill, or end the Play Phase.");
  assert.equal(selectPrivateTurnGuidance({ isCurrentViewerTurn: false, isDrawPhase: true, canDraw: true, isPlayPhase: true, canPlayCard: true, canUseHeroSkill: true, canEndPlay: true }), null);
});

test("End reason keeps the existing fail-closed priority", () => {
  const base = {
    isMyTurn: true,
    isMyAction: true,
    isPlayPhaseForDisplay: true,
    consoleKind: "turn",
    currentActionKind: "turn",
    currentActionActorId: "p1",
    viewerId: "p1",
    ordinaryEndTurnAuthorized: true,
  };
  assert.equal(selectEndTurnConfirmationAuthorizationReason({ ...base, isMyTurn: false, isMyAction: false }), "not-viewer-turn");
  assert.equal(selectEndTurnConfirmationAuthorizationReason({ ...base, isMyAction: false, isPlayPhaseForDisplay: false }), "current-action-not-owned-by-viewer");
  assert.equal(selectEndTurnConfirmationAuthorizationReason({ ...base, isPlayPhaseForDisplay: false }), "play-phase-not-actionable");
  assert.equal(selectEndTurnConfirmationAuthorizationReason({ ...base, consoleKind: "waiting" }), "console-not-in-turn-mode");
  assert.equal(selectEndTurnConfirmationAuthorizationReason({ ...base, currentActionKind: "response" }), "current-action-not-turn");
  assert.equal(selectEndTurnConfirmationAuthorizationReason({ ...base, currentActionActorId: "p2" }), "current-action-actor-mismatch");
  assert.equal(selectEndTurnConfirmationAuthorizationReason({ ...base, ordinaryEndTurnAuthorized: false }), "end-turn-not-in-authorized-turn");
  assert.equal(selectEndTurnConfirmationAuthorizationReason(base), null);
});

test("verified Console copies consume narrow identity facts and keep target/Lust order", () => {
  const base = {
    room: {
      players: [{ id: "p1", name: "Cao Cao" }, { id: "p2", name: "Lü Bu" }, { id: "p3", name: "Zhao Yun" }],
      meId: "p1",
      phase: "response",
      isMyAction: true,
      actionPlayerId: null,
      currentAction: null,
      pendingBorrowedSword: null,
      pendingTargetCard: null,
    },
    decisionPresentation: { isWaiting: false, primaryStatus: "Choose a response", supportingInstruction: "Choose a response" },
    clientPresentation: { decisionActorId: null, stage: null, currentParticipantId: null },
    consoleInstruction: "No action needed.",
    consoleDisplayInstruction: "No action needed.",
    controlsVisible: true,
    localWaitAlreadyPublic: false,
    negationWindowSubmitted: false,
    localSemanticResponseGuidance: false,
    lustTargetOrder: null,
  };
  const borrowed = buildConsoleVerifiedCopies({
    ...base,
    room: { ...base.room, pendingBorrowedSword: { stage: "choose_target", holderId: "p2", targetId: "p3" } },
    consoleInstruction: "Choose who Lü Bu must Attack.",
    consoleDisplayInstruction: "Choose who Lü Bu must Attack.",
  });
  assert.deepEqual(borrowed.instructionSegments?.filter((part) => part.kind === "player").map((part) => part.playerId), ["p2"]);

  const targetCard = buildConsoleVerifiedCopies({
    ...base,
    room: {
      ...base.room,
      currentAction: { kind: "target_card", actorId: "p1", legalActions: ["choose_target_card"] },
      pendingTargetCard: { sourceId: "p1", actorId: "p1", targetId: "p3", cardKind: "Steal" },
    },
    consoleInstruction: "Choose one card to take from Zhao Yun",
    consoleDisplayInstruction: "Choose one card to take from Zhao Yun",
  });
  assert.deepEqual(targetCard.instructionSegments?.filter((part) => part.kind === "player").map((part) => part.playerId), ["p3"]);

  const lust = buildConsoleVerifiedCopies({
    ...base,
    lustTargetOrder: { firstId: "p2", firstName: "Lü Bu", secondId: "p3", secondName: "Zhao Yun" },
  });
  assert.deepEqual(lust.lustCopy?.segments.filter((part) => part.kind === "player").map((part) => part.playerId), ["p2", "p3"]);

  const privateAck = buildConsoleVerifiedCopies({
    ...base,
    consoleInstruction: "You passed. Waiting for the other players.",
    consoleDisplayInstruction: "You passed. Waiting for the other players.",
  });
  assert.equal(privateAck.instructionSegments, undefined, "private acknowledgements remain plain Console copy");
  const explicitEmptyTargetCopy = buildConsoleVerifiedCopies({
    ...base,
    activeLocalPlayTargetMessage: "",
    consoleDisplayInstruction: "Fallback copy",
  });
  assert.equal(explicitEmptyTargetCopy.displayInstruction, "", "an empty active target message remains distinct from a missing message");
});

test("secondary control order, deduplication, and local cancel visibility stay deterministic", () => {
  assert.deepEqual(selectConsoleSecondaryControls({
    triggerControls: ["Frost Sword", "Confirm"],
    responseControls: ["Confirm", "Skip"],
    canFormSerpentAttack: true,
    serpentSpearLabel: "Serpent Spear",
    ordinaryTurnEndAuthorized: true,
  }), ["Frost Sword", "Confirm", "Skip", "Serpent Spear", "End"]);
  assert.deepEqual(selectConsoleSecondaryControls({ triggerControls: [""], responseControls: [], canFormSerpentAttack: false, serpentSpearLabel: "Serpent Spear", ordinaryTurnEndAuthorized: false }), []);
});
