import { triggerDecisionInstruction, type ConsoleDecisionKind, type ConsolePrimaryCandidate, type ConsoleSelectionFact } from "../../game/console-decision";
import { isStauchnessConsequenceOption } from "../components/game/choices/choice-semantics";
import { buildPresentationDecisionStatus, type PresentationClientView } from "../../game/presentation-client";
import type { CurrentAction } from "../../game/protocol";
import { verifiedPlayerCopy, type VerifiedPlayerCopySegment } from "../../game/verified-player-copy";

type ConsolePlayerName = Readonly<{ id: string; name: string }>;
type ConsolePlayerIdentity = ConsolePlayerName & Readonly<{ seat: number }>;
type PendingTargetCardFact = Readonly<{
  sourceId: string;
  actorId: string;
  targetId: string;
  cardKind: "Dismantle" | "Steal";
}>;
type PendingBorrowedSwordFact = Readonly<{
  holderId: string;
  targetId: string;
  stage: "choose_target" | "force_attack";
}>;

type DecisionRoomProjection = Readonly<{
  players: readonly ConsolePlayerIdentity[];
  meId: string;
  turnSeat: number | null;
  phase: string | null;
  status: "lobby" | "heroes" | "started" | "finished" | "playing";
  actionPlayerId: string | null;
  actionReason: string;
  isMyAction: boolean;
  currentAction: CurrentAction | null;
  pendingTargetCard: PendingTargetCardFact | null | undefined;
}>;

export type DecisionPresentation = {
  phaseLabel: string;
  turnOwner: string;
  actionOwner: string;
  primaryStatus: string;
  supportingInstruction: string;
  isViewerRequiredActor: boolean;
  isWaiting: boolean;
  isResolving: boolean;
  isDecision: boolean;
  interaction?: {
    stage: PresentationClientView["stage"];
    sourceId: string | null;
    currentParticipantId: string | null;
    decisionActorId: string | null;
    activeResolverId: string | null;
    stableKind: PresentationClientView["stableKind"];
    isLocalDecisionActor: boolean;
    hasLocalControl: boolean;
  };
};

type LustTargetNameOrder = Readonly<{ firstId: string; firstName: string; secondId: string; secondName: string }>;

function phaseName(phase?: string | null) {
  return phase?.startsWith("draw") ? "Draw Phase"
    : phase?.startsWith("play") ? "Play Phase"
      : phase === "discard" ? "Discard Phase"
        : phase === "response" ? "Response"
          : phase === "dying" ? "Dying Rescue"
            : phase === "resolving" ? "Waiting for the next public update."
              : phase === "finished" ? "Finished"
                : "";
}

function projectedPlayerName(players: readonly ConsolePlayerName[], playerId: string | null | undefined, fallback: string) {
  return players.find((player) => player.id === playerId)?.name ?? fallback;
}

function decisionLabel(action: CurrentAction, reason: string) {
  if (action.kind === "dying" || action.requirement === "peach") return "Play Peach";
  if (action.kind === "target_card") return "Choose a target card";
  if (action.kind === "borrowed_sword") return "Choose a target";
  if (action.kind === "deck_reorder") return "Reorder the deck";
  if (action.kind === "card_distribution") return "Assign the cards";
  if (action.kind === "trigger") {
    const labels = action.triggerOptions?.map((option) => option.label).filter(Boolean) ?? [];
    return labels.length === 1 ? labels[0] : "Choose an optional ability";
  }
  if (action.requirement === "dodge") return "Dodge the Attack";
  if (action.requirement === "attack") return "Play Attack";
  if (action.requirement === "negate") return "Play Negation";
  if (action.kind === "response") return "Choose a response";
  return reason || "Choose an action";
}

function decisionInstruction(action: CurrentAction, reason: string) {
  if (action.kind === "trigger") {
    const option = action.triggerOptions?.[0];
    if (option) {
      if (isStauchnessConsequenceOption(option)) return "Choose a Stauchness consequence.";
      return triggerDecisionInstruction(option.label, option.description, action.declineAction === "decline_trigger" || action.legalActions.includes("decline_trigger"));
    }
  }
  return reason || "Make the required choice.";
}

function presentationStageLabel(stage: PresentationClientView["stage"]) {
  if (!stage) return "Active interaction";
  return stage.split("_").map((part) => part.charAt(0) + part.slice(1).toLowerCase()).join(" ");
}

function buildPresentationDecisionPresentation(
  room: Pick<DecisionRoomProjection, "players" | "turnSeat" | "phase" | "status">,
  view: PresentationClientView,
): DecisionPresentation {
  const semantic = buildPresentationDecisionStatus(view);
  const turnOwner = projectedPlayerName(room.players, room.players.find((player) => player.seat === room.turnSeat)?.id, "The current player");
  const phaseLabel = phaseName(room.phase) || "Game state";
  const actionOwner = semantic.decisionActorId
    ? projectedPlayerName(room.players, semantic.decisionActorId, "the decision actor")
    : "the active interaction";
  const stageLabel = presentationStageLabel(semantic.stage);
  const currentParticipant = projectedPlayerName(room.players, semantic.currentParticipantId, "the current participant");
  const isWaiting = semantic.isDecision && !semantic.isLocalDecisionActor;
  const interaction = {
    stage: semantic.stage,
    sourceId: semantic.sourceId,
    currentParticipantId: semantic.currentParticipantId,
    decisionActorId: semantic.decisionActorId,
    activeResolverId: semantic.activeResolverId,
    stableKind: semantic.stableKind,
    isLocalDecisionActor: semantic.isLocalDecisionActor,
    hasLocalControl: semantic.hasLocalControl,
  };
  if (room.status === "finished") {
    return { phaseLabel, turnOwner, actionOwner, primaryStatus: "The match has ended", supportingInstruction: "", isViewerRequiredActor: false, isWaiting: false, isResolving: false, isDecision: false, interaction };
  }
  if (semantic.isDecision && semantic.isLocalDecisionActor) {
    return { phaseLabel, turnOwner, actionOwner, primaryStatus: stageLabel, supportingInstruction: `${stageLabel} · ${currentParticipant}`, isViewerRequiredActor: true, isWaiting: false, isResolving: false, isDecision: true, interaction };
  }
  if (isWaiting) {
    return { phaseLabel, turnOwner, actionOwner, primaryStatus: `WAITING FOR ${actionOwner.toUpperCase()}`, supportingInstruction: `${stageLabel} · ${currentParticipant}`, isViewerRequiredActor: false, isWaiting: true, isResolving: false, isDecision: true, interaction };
  }
  return { phaseLabel, turnOwner, actionOwner, primaryStatus: stageLabel, supportingInstruction: stageLabel, isViewerRequiredActor: false, isWaiting: false, isResolving: false, isDecision: false, interaction };
}

/** Translate the narrow authoritative room projection into presentation copy only. */
export function buildDecisionPresentation(room: DecisionRoomProjection, presentationView?: PresentationClientView): DecisionPresentation {
  const pendingTargetCard = room.pendingTargetCard;
  const activeTargetCardChoice = pendingTargetCard !== undefined
    && pendingTargetCard !== null
    && pendingTargetCard.actorId === room.meId
    && pendingTargetCard.sourceId === room.meId
    && pendingTargetCard.targetId !== room.meId
    && room.currentAction?.kind === "target_card"
    && room.currentAction.actorId === room.meId
    && room.currentAction.legalActions.includes("choose_target_card");
  if (activeTargetCardChoice && pendingTargetCard) {
    const target = projectedPlayerName(room.players, pendingTargetCard.targetId, "the target");
    const operation = pendingTargetCard.cardKind === "Steal" ? "take" : "discard";
    const guidance = `Choose one card to ${operation} from ${target}`;
    const semantic = presentationView?.hasInteraction
      ? buildPresentationDecisionPresentation(room, presentationView)
      : null;
    return {
      phaseLabel: semantic?.phaseLabel ?? phaseName(room.phase) ?? "Response Phase",
      turnOwner: semantic?.turnOwner ?? projectedPlayerName(room.players, room.players.find((player) => player.seat === room.turnSeat)?.id, "The current player"),
      actionOwner: projectedPlayerName(room.players, room.currentAction.actorId, "You"),
      primaryStatus: guidance,
      supportingInstruction: guidance,
      isViewerRequiredActor: true,
      isWaiting: false,
      isResolving: false,
      isDecision: true,
      interaction: semantic?.interaction,
    };
  }
  // A turn action supersedes a retained public decision only when the
  // authoritative actor has advanced beyond that decision's actor.
  const currentTurnOwnerId = room.players.find((player) => player.seat === room.turnSeat)?.id ?? null;
  const turnAdvancedPastInteraction = presentationView?.hasInteraction
    && room.currentAction?.kind === "turn"
    && currentTurnOwnerId !== presentationView.decisionActorId;
  if (presentationView?.hasInteraction && !turnAdvancedPastInteraction) {
    return buildPresentationDecisionPresentation(room, presentationView);
  }
  const turnOwner = projectedPlayerName(room.players, currentTurnOwnerId, "The current player");
  const action = room.currentAction;
  const actionOwner = projectedPlayerName(room.players, room.actionPlayerId ?? action?.actorId, "the acting player");
  const phaseLabel = phaseName(room.phase) || "Game state";
  const isResolving = room.phase === "resolving" || action?.kind === "none";
  const isDecision = Boolean(action && action.kind !== "turn" && action.kind !== "none" && action.actorId);
  const isViewerRequiredActor = Boolean(action && room.isMyAction && isDecision);
  const isWaiting = Boolean(isDecision && !isViewerRequiredActor);
  const reason = action?.reason || room.actionReason || "";

  if (room.status === "finished") {
    return { phaseLabel, turnOwner, actionOwner, primaryStatus: "The match has ended", supportingInstruction: "", isViewerRequiredActor: false, isWaiting: false, isResolving: false, isDecision: false };
  }
  if (isResolving) {
    return { phaseLabel, turnOwner, actionOwner, primaryStatus: "No action needed.", supportingInstruction: "Waiting for the next public update.", isViewerRequiredActor: false, isWaiting: true, isResolving: true, isDecision: false };
  }
  if (isDecision && isViewerRequiredActor) {
    return { phaseLabel, turnOwner, actionOwner, primaryStatus: decisionLabel(action!, reason), supportingInstruction: decisionInstruction(action!, reason), isViewerRequiredActor: true, isWaiting: false, isResolving: false, isDecision: true };
  }
  if (isWaiting) {
    return { phaseLabel, turnOwner, actionOwner, primaryStatus: `WAITING FOR ${actionOwner.toUpperCase()}`, supportingInstruction: reason || "The current decision belongs to that player.", isViewerRequiredActor: false, isWaiting: true, isResolving: false, isDecision: true };
  }
  return { phaseLabel, turnOwner, actionOwner, primaryStatus: `${turnOwner}'s turn`, supportingInstruction: phaseLabel, isViewerRequiredActor: false, isWaiting: false, isResolving: false, isDecision: false };
}

type ConsoleCopyRoomFacts = Readonly<{
  players: readonly ConsolePlayerName[];
  meId: string;
  phase: string | null;
  isMyAction: boolean;
  actionPlayerId: string | null;
  currentAction: CurrentAction | null;
  pendingBorrowedSword: PendingBorrowedSwordFact | null;
  pendingTargetCard: PendingTargetCardFact | null;
}>;

export function buildConsoleVerifiedCopies(input: {
  room: ConsoleCopyRoomFacts;
  decisionPresentation: DecisionPresentation;
  clientPresentation: Pick<PresentationClientView, "decisionActorId" | "stage" | "currentParticipantId">;
  consoleInstruction: string;
  consoleDisplayInstruction: string;
  controlsVisible: boolean;
  localWaitAlreadyPublic: boolean;
  negationWindowSubmitted: boolean;
  localSemanticResponseGuidance: boolean;
  activeLocalPlayTargetMessage?: string;
  activeLocalPlayTargetSegments?: readonly VerifiedPlayerCopySegment[];
  lustTargetOrder: LustTargetNameOrder | null;
}) {
  const statusText = input.localWaitAlreadyPublic ? "NO ACTION NEEDED"
    : input.negationWindowSubmitted ? "WAITING FOR OTHERS"
      : input.localSemanticResponseGuidance ? "YOUR RESPONSE"
        : input.controlsVisible ? "YOUR DECISION"
          : input.decisionPresentation.isWaiting ? input.decisionPresentation.primaryStatus : "GAME STATUS";
  const waitingActorId = input.clientPresentation.decisionActorId
    ?? (input.decisionPresentation.isWaiting ? input.room.currentAction?.actorId ?? input.room.actionPlayerId : null);
  const waitingActor = waitingActorId ? input.room.players.find((player) => player.id === waitingActorId) : null;
  const waitingActorCopy = input.decisionPresentation.isWaiting && waitingActor?.name
    ? verifiedPlayerCopy(["WAITING FOR ", { id: waitingActor.id, name: waitingActor.name.toUpperCase() }])
    : null;
  const statusSegments = statusText === waitingActorCopy?.message ? waitingActorCopy.segments : undefined;

  const candidates = [] as ReturnType<typeof verifiedPlayerCopy>[];
  const borrowedSword = input.room.pendingBorrowedSword;
  if (input.room.phase === "response" && input.room.isMyAction && borrowedSword?.stage === "choose_target") {
    const holder = input.room.players.find((player) => player.id === borrowedSword.holderId);
    if (holder?.name) candidates.push(verifiedPlayerCopy(["Choose who ", { id: holder.id, name: holder.name }, " must Attack."]));
  }
  if (input.room.phase === "response" && input.room.isMyAction && borrowedSword?.stage === "force_attack" && borrowedSword.holderId === input.room.meId) {
    const target = input.room.players.find((player) => player.id === borrowedSword.targetId);
    if (target?.name) candidates.push(verifiedPlayerCopy(["Play Attack on ", { id: target.id, name: target.name }, ", or give up your Weapon."]));
  }
  const pendingTargetCard = input.room.pendingTargetCard;
  if (pendingTargetCard && pendingTargetCard.actorId === input.room.meId && pendingTargetCard.sourceId === input.room.meId
    && pendingTargetCard.targetId !== input.room.meId && input.room.currentAction?.kind === "target_card"
    && input.room.currentAction.actorId === input.room.meId && input.room.currentAction.legalActions.includes("choose_target_card")) {
    const target = input.room.players.find((player) => player.id === pendingTargetCard.targetId);
    if (target?.name) {
      const operation = pendingTargetCard.cardKind === "Steal" ? "take" : "discard";
      candidates.push(verifiedPlayerCopy(["Choose one card to ", operation, " from ", { id: target.id, name: target.name }]));
    }
  }
  const currentParticipantId = input.decisionPresentation.interaction?.currentParticipantId;
  if (input.decisionPresentation.isWaiting && input.decisionPresentation.interaction?.stage && currentParticipantId) {
    const currentParticipant = input.room.players.find((player) => player.id === currentParticipantId);
    if (currentParticipant?.name) {
      const stageLabel = presentationStageLabel(input.decisionPresentation.interaction.stage);
      candidates.push(verifiedPlayerCopy([`${stageLabel} · `, { id: currentParticipant.id, name: currentParticipant.name }]));
    }
  }
  const displayInstruction = input.activeLocalPlayTargetMessage ?? input.consoleDisplayInstruction;
  const instructionCandidate = input.activeLocalPlayTargetMessage
    ? input.activeLocalPlayTargetSegments ? { message: input.activeLocalPlayTargetMessage, segments: input.activeLocalPlayTargetSegments } : null
    : candidates.find((candidate) => candidate.message === input.consoleInstruction && candidate.message === displayInstruction);
  const lustCopy = input.lustTargetOrder
    ? verifiedPlayerCopy(["Attack order: ", { id: input.lustTargetOrder.firstId, name: input.lustTargetOrder.firstName }, " first → ",
      { id: input.lustTargetOrder.secondId, name: input.lustTargetOrder.secondName }, " second."])
    : null;

  return {
    statusText,
    statusSegments,
    displayInstruction,
    instructionSegments: instructionCandidate?.segments,
    lustCopy,
  };
}

export type ConsoleKindFacts = Readonly<{
  canChooseTargetCard: boolean;
  hasTargetCardPicker: boolean;
  borrowedSwordTargetSelectionActive: boolean;
  borrowedSwordForcedChoiceActive: boolean;
  activeSkillSelection: boolean;
  activeSkillTargetSelection: boolean;
  triggerResponse: boolean;
  canRespond: boolean;
  responseRequirement?: CurrentAction["requirement"];
  rescueDecisionReady: boolean;
  canChooseHarvest: boolean;
  hasPrivateDistribution: boolean;
  hasPrivateDeckReorder: boolean;
  isMyTurn: boolean;
  phase: string | null;
  currentActionKind: CurrentAction["kind"] | null;
  currentActionOwnedByViewer: boolean;
}>;

export function selectConsoleKind(facts: ConsoleKindFacts): ConsoleDecisionKind {
  return facts.canChooseTargetCard || facts.hasTargetCardPicker ? "target-card"
    : facts.borrowedSwordTargetSelectionActive || facts.borrowedSwordForcedChoiceActive ? "borrowed-sword"
      : facts.activeSkillSelection || facts.activeSkillTargetSelection ? "active-skill"
        : facts.triggerResponse ? "trigger"
          : facts.canRespond ? facts.responseRequirement === "dodge" ? "response" : facts.responseRequirement === "attack" ? "duel" : facts.responseRequirement === "negate" ? "judgement" : "response"
            : facts.rescueDecisionReady ? "rescue"
              : facts.canChooseHarvest || facts.hasPrivateDistribution || facts.hasPrivateDeckReorder ? "special"
                : facts.isMyTurn && facts.phase === "discard" ? "discard"
                  : facts.currentActionKind === "turn" && facts.currentActionOwnedByViewer ? "turn"
                    : facts.currentActionKind === "none" || !facts.currentActionKind ? "rest"
                      : "waiting";
}

export type EndTurnAuthorizationFacts = Readonly<{
  isMyTurn: boolean;
  isMyAction: boolean;
  isPlayPhaseForDisplay: boolean;
  consoleKind: ConsoleDecisionKind;
  currentActionKind: CurrentAction["kind"] | null;
  currentActionActorId: string | null | undefined;
  viewerId: string;
  ordinaryEndTurnAuthorized: boolean;
}>;

export function selectEndTurnConfirmationAuthorizationReason(facts: EndTurnAuthorizationFacts) {
  return !facts.isMyTurn ? "not-viewer-turn"
    : !facts.isMyAction ? "current-action-not-owned-by-viewer"
      : !facts.isPlayPhaseForDisplay ? "play-phase-not-actionable"
        : facts.consoleKind !== "turn" ? "console-not-in-turn-mode"
          : facts.currentActionKind !== "turn" ? "current-action-not-turn"
            : facts.currentActionActorId !== facts.viewerId ? "current-action-actor-mismatch"
              : !facts.ordinaryEndTurnAuthorized ? "end-turn-not-in-authorized-turn"
                : null;
}

export type ConsoleSelectionCandidates = Readonly<{
  daqiaoDeflection?: ConsoleSelectionFact;
  lust?: ConsoleSelectionFact;
  borrowedSwordTarget?: ConsoleSelectionFact;
  localTarget?: ConsoleSelectionFact;
  activeSkill?: ConsoleSelectionFact;
  trigger?: ConsoleSelectionFact;
  targetCardPicker?: ConsoleSelectionFact;
  responseProvider?: ConsoleSelectionFact;
  discard?: ConsoleSelectionFact;
}>;

export function selectConsoleSelection(candidates: ConsoleSelectionCandidates): ConsoleSelectionFact | undefined {
  return candidates.daqiaoDeflection
    ?? candidates.lust
    ?? candidates.borrowedSwordTarget
    ?? candidates.localTarget
    ?? candidates.activeSkill
    ?? candidates.trigger
    ?? candidates.targetCardPicker
    ?? candidates.responseProvider
    ?? candidates.discard;
}

type CandidateAvailability = Readonly<{ visible: boolean; label: string; enabled: boolean }>;
export type ConsolePrimaryCandidateAvailability = Readonly<{
  borrowedSword: CandidateAvailability;
  activeSkill: CandidateAvailability;
  targetCardPicker: CandidateAvailability;
  triggerCards: CandidateAvailability;
  triggerTarget: CandidateAvailability;
  response: CandidateAvailability;
  firstAid: CandidateAvailability;
  sharedDyingPeach: CandidateAvailability;
  rescue: CandidateAvailability;
  discard: CandidateAvailability;
  turn: CandidateAvailability;
}>;

export function selectConsolePrimaryCandidates(facts: ConsolePrimaryCandidateAvailability): ConsolePrimaryCandidate[] {
  const build = (id: string, priority: number, candidate: CandidateAvailability) => candidate.visible
    ? { id, label: candidate.label, enabled: candidate.enabled, priority }
    : null;
  return [
    build("borrowed-sword", 80, facts.borrowedSword),
    build("active-skill", 70, facts.activeSkill),
    build("target-card-picker", 70, facts.targetCardPicker),
    build("trigger-cards", 70, facts.triggerCards),
    build("trigger-target", 70, facts.triggerTarget),
    build("response", 60, facts.response),
    build("first-aid", 65, facts.firstAid),
    build("shared-dying-peach", 66, facts.sharedDyingPeach),
    build("rescue", 60, facts.rescue),
    build("discard", 60, facts.discard),
    build("turn", 40, facts.turn),
  ].filter((candidate): candidate is ConsolePrimaryCandidate => candidate !== null);
}

type ConsoleResponseView = Pick<PresentationClientView,
  "hasInteraction" | "interactionId" | "stage" | "currentParticipantId" | "activeTargetIds" | "rootAction" | "duelExchange" | "groupResolution">;

export function selectConsoleResponseDecline(facts: {
  currentAction: CurrentAction | null;
  viewerId: string;
  viewerIsDecisionActor: boolean;
  canDeclineResponse: boolean;
  clientPresentation: ConsoleResponseView;
  borrowedSwordForcedChoiceActive: boolean;
  sharedNegationWindow: boolean;
}) {
  const { currentAction, viewerId, viewerIsDecisionActor, canDeclineResponse, clientPresentation } = facts;
  const currentPublicGroupResponse = (() => {
    const group = clientPresentation.groupResolution;
    if (!viewerIsDecisionActor
      || !clientPresentation.hasInteraction
      || clientPresentation.stage !== "GROUP_RESOLUTION"
      || !clientPresentation.interactionId
      || !group
      || group.interactionId !== clientPresentation.interactionId
      || clientPresentation.currentParticipantId !== viewerId
      || group.currentParticipantId !== viewerId
      || !group.participants.some((participant) => participant.playerId === viewerId
        && (participant.status === "CURRENT" || participant.status === "PAUSED"))) return null;
    return group;
  })();
  const requirement = currentAction?.requirement;
  const groupDamageResponseDecline = Boolean(
    currentPublicGroupResponse
    && currentAction?.kind === "response"
    && (requirement === "attack" || requirement === "dodge")
    && canDeclineResponse,
  );
  const attackDamageResponseDecline = Boolean(
    viewerIsDecisionActor
    && currentAction?.kind === "response"
    && requirement === "dodge"
    && canDeclineResponse
    && clientPresentation.hasInteraction
    && clientPresentation.stage === "ATTACK_RESPONSE"
    && clientPresentation.currentParticipantId === viewerId
    && clientPresentation.activeTargetIds.includes(viewerId)
    && clientPresentation.rootAction?.semantics === "PROVEN"
    && clientPresentation.rootAction.action === "ATTACK"
    && clientPresentation.rootAction.targetId === viewerId,
  );
  const duelDamageResponseDecline = Boolean(
    viewerIsDecisionActor
    && currentAction?.kind === "response"
    && requirement === "attack"
    && canDeclineResponse
    && clientPresentation.hasInteraction
    && clientPresentation.stage === "DUEL_EXCHANGE"
    && clientPresentation.duelExchange?.semantics === "PROVEN"
    && clientPresentation.duelExchange.currentParticipantId === viewerId,
  );
  const declineAcceptsDamage = Boolean(
    viewerIsDecisionActor
    && currentAction?.kind === "response"
    && canDeclineResponse
    && (attackDamageResponseDecline || duelDamageResponseDecline || groupDamageResponseDecline),
  );
  const responseDeclineLabel = facts.borrowedSwordForcedChoiceActive ? "Give up Weapon"
    : declineAcceptsDamage ? "TAKE DAMAGE"
      : facts.sharedNegationWindow ? "Pass" : "Skip";
  const rainingArrowsDamageDecline = Boolean(currentPublicGroupResponse?.cardKind === "RainingArrows"
    && requirement === "dodge"
    && canDeclineResponse);
  return {
    currentPublicGroupResponse,
    groupDamageResponseDecline,
    attackDamageResponseDecline,
    duelDamageResponseDecline,
    declineAcceptsDamage,
    responseDeclineLabel,
    rainingArrowsDamageDecline,
  };
}

export function selectLocalSemanticResponseGuidance(input: {
  viewerIsDecisionActor: boolean;
  currentAction: CurrentAction | null;
  canRespond: boolean;
  genericResponse: boolean;
  semanticResponseOptions: readonly Readonly<{ satisfies: string }>[];
}) {
  const responseRequirement = input.currentAction?.requirement;
  return Boolean(
    input.viewerIsDecisionActor
    && input.currentAction?.kind === "response"
    && input.canRespond
    && input.genericResponse
    && responseRequirement
    && input.semanticResponseOptions.some((option) => option.satisfies === responseRequirement),
  );
}

export function selectPrivateTurnGuidance(facts: {
  isCurrentViewerTurn: boolean;
  isDrawPhase: boolean;
  canDraw: boolean;
  isPlayPhase: boolean;
  canPlayCard: boolean;
  canUseHeroSkill: boolean;
  canEndPlay: boolean;
} | null) {
  if (!facts) return null;
  if (!facts.isCurrentViewerTurn) return null;
  if (facts.isDrawPhase && facts.canDraw) return "Draw your cards.";
  if (!facts.isPlayPhase) return null;
  const available = [facts.canPlayCard ? "Play an eligible card" : "", facts.canUseHeroSkill ? "use an available Hero skill" : ""]
    .filter(Boolean);
  if (available.length) return `${available.join(" or ")}${facts.canEndPlay ? ", or end the Play Phase" : ""}.`;
  if (facts.canEndPlay) return "Finish the Play Phase.";
  return null;
}

export function selectConsoleInstruction(facts: {
  pacingWaitGuidance: string | null;
  sharedWindowExpired: boolean;
  privateSharedAcknowledgement: string | null;
  privateSharedGuidance: string | null;
  privateNegationAcknowledgement: string | null;
  privateHarvestChoiceGuidance: string | null;
  borrowedSwordTargetSelectionActive: boolean;
  borrowedSwordForcedChoiceActive: boolean;
  pendingBorrowedSword: PendingBorrowedSwordFact | null;
  players: readonly ConsolePlayerName[];
  publicDiscardHandoff: boolean;
  localWaitAlreadyPublic: boolean;
  publicActivityKind: string;
  consoleIsDecisionActor: boolean;
  currentAction: CurrentAction | null;
  lustSelectionActive: boolean;
  lustSelectionInstruction: string | null;
  sharedNegationWindow: boolean;
  negationResponseGuidance: boolean;
  privateResponseGuidance: string | null;
  privateTurnGuidance: string | null;
  decisionPresentation: DecisionPresentation;
}) {
  const borrowedSword = facts.pendingBorrowedSword;
  const consoleInstruction = facts.pacingWaitGuidance
    ?? (facts.sharedWindowExpired ? "Waiting for window resolution." : null)
    ?? facts.privateSharedAcknowledgement
    ?? facts.privateSharedGuidance
    ?? facts.privateNegationAcknowledgement
    ?? facts.privateHarvestChoiceGuidance
    ?? (facts.borrowedSwordTargetSelectionActive
      ? `Choose who ${facts.players.find((player) => player.id === borrowedSword?.holderId)?.name ?? "the Weapon holder"} must Attack.`
      : facts.borrowedSwordForcedChoiceActive
        ? `Play Attack on ${facts.players.find((player) => player.id === borrowedSword?.targetId)?.name ?? "the selected target"}, or give up your Weapon.`
        : facts.publicDiscardHandoff
          ? "No action needed."
          : facts.localWaitAlreadyPublic || facts.publicActivityKind === "none" && !facts.consoleIsDecisionActor
            ? "No action needed."
            : facts.currentAction?.kind === "turn" && !facts.consoleIsDecisionActor
              ? "No action needed."
              : facts.lustSelectionActive && facts.lustSelectionInstruction
                ? facts.lustSelectionInstruction
                : facts.sharedNegationWindow
                  ? facts.currentAction?.reason || "Negation response window"
                  : facts.negationResponseGuidance
                    ? "Play Negation or Skip."
                    : facts.privateResponseGuidance
                      ? facts.privateResponseGuidance
                      : facts.consoleIsDecisionActor
                        ? facts.currentAction?.kind === "trigger"
                          ? decisionInstruction(facts.currentAction, facts.currentAction.reason)
                          : facts.privateTurnGuidance ?? facts.decisionPresentation.primaryStatus
                        : facts.decisionPresentation.isWaiting
                          ? facts.decisionPresentation.supportingInstruction
                          : facts.privateTurnGuidance || facts.currentAction?.reason || facts.decisionPresentation.supportingInstruction);
  return consoleInstruction;
}

export function selectConsoleSecondaryControls(input: {
  triggerControls: readonly string[];
  responseControls: readonly string[];
  canFormSerpentAttack: boolean;
  serpentSpearLabel: string;
  ordinaryTurnEndAuthorized: boolean;
}) {
  return [
    ...input.triggerControls,
    ...input.responseControls,
    ...(input.canFormSerpentAttack ? [input.serpentSpearLabel] : []),
    ...(input.ordinaryTurnEndAuthorized ? ["End"] : []),
  ].filter((label, index, all) => Boolean(label) && all.indexOf(label) === index);
}

export function selectConsoleLocalCancel(input: {
  fiveSeatPhoneAttackMode: boolean;
  lustLocalSelectionActive: boolean;
  localTargetCancelVisible: boolean;
  triggerHasProviderCancelSurface: boolean;
  normalHasProviderCancelSurface: boolean;
  genericPrecommitOwnerCanRetap: boolean;
  ordinaryPlayTargetSelection: boolean;
  targetCardSelectionCancelAvailable: boolean;
  pickerSelectionClearable: boolean;
  localTargetCancelEnabled: boolean;
  fanjianTargetSelectionActive: boolean;
}) {
  const visible = !input.fiveSeatPhoneAttackMode && !input.lustLocalSelectionActive && (
    input.localTargetCancelVisible && !input.triggerHasProviderCancelSurface && !input.normalHasProviderCancelSurface && !input.genericPrecommitOwnerCanRetap && !input.ordinaryPlayTargetSelection
    || input.targetCardSelectionCancelAvailable
    || input.pickerSelectionClearable
  ) && !input.fanjianTargetSelectionActive;
  const enabled = visible && !input.lustLocalSelectionActive && (
    input.localTargetCancelEnabled
    || input.targetCardSelectionCancelAvailable
    || input.pickerSelectionClearable
  ) && !input.fanjianTargetSelectionActive;
  return { visible, enabled };
}

export function selectConsoleAuthoritativeDecision(input: {
  currentAction: CurrentAction | null;
  viewerIsDecisionActor: boolean;
  isMyTurn: boolean;
  currentActionOwnedByViewer: boolean;
}) {
  const action = input.currentAction;
  return Boolean(action && action.kind !== "none" && (input.viewerIsDecisionActor || input.isMyTurn && action.kind === "turn" && input.currentActionOwnedByViewer));
}

export function selectConsoleDecisionBusy(input: {
  busy: boolean;
  activeSkillSelectionBusy: boolean;
  ordinaryTurnDecisionSurface: boolean;
}) {
  return input.busy || input.activeSkillSelectionBusy && !input.ordinaryTurnDecisionSurface;
}
