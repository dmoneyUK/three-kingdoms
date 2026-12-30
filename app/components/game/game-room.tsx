"use client";

import { publicH4CardFaceReference, PUBLIC_H4_CARD_KIND_REFERENCES } from "../../../game/public-h4-copy";
import { verifiedPlayerCopy } from "../../../game/verified-player-copy";
import { gameplayDeclineButtonClassName } from "../../semantic-action-style";
import { projectPublicEquipmentTargetPool } from "../../public-equipment-target-pool";
import { normalizeHandChoiceKeys, projectEligibleHandChoices, toggleHandChoiceKey } from "../../hand-choice-selection";
import { isMobileSeatRingEnabled, mobileSeatRingTopology } from "../../layout/mobile-seat-ring";
import type { LocalOpponentInspectionPresentation } from "./opponent-public-inspector";
import { InteractionStage } from "./interaction-stage";
import { CombinedChoiceView, EndTurnConfirmationView, HarvestChoiceView, TargetCardChoiceView } from "./choices/game-room-choice-views";
import { LocalPlayerDock } from "./local-player-dock";
import { Brand } from "../room-entry/entry-brand";
import { Countdown, GameSystemMenu, PrivateDrawCountdown, StageSystemCluster } from "./game-system-controls";
import { PrivateDrawView } from "./private-draw-view";
import { useCardDetailsCloseCallbacks, useCardDetailsReturnFocusRefs, useCardDetailsState, useHeroDetailsCallbacks, useHeroDetailsScopeResetEffect, useHeroDetailsState, useInvalidCardDetailsSourceEffect, useLocalDetailsEscapeEffect, useNestedInspectorCardDetailDismissRef, useOpenCardDetailsCallback, useOpponentInspectionCallbacks, useOpponentInspectionState } from "../../interaction/use-local-details-controller";
import { derivePaceJourneyDiagnostics } from "../../presentation/diagnostics/pace-journey-diagnostics";
import { assemblePublicPresentationTraceSnapshot, buildAttackDodgePresentationTraceSection, buildCurrentActionTraceSection, buildPendingAttackTraceSection, buildProofEvaluationTraceSection, buildPublicCardDisplayTraceSection, buildPublicPresentationTraceHoldSection, buildRoomTraceSection } from "../../presentation/diagnostics/public-presentation-trace-model";
import { usePublicPresentationTrace, usePublicPresentationTraceSampleRef } from "../../presentation/diagnostics/use-public-presentation-trace";
import { admitDiaoChanEffectNotice, diaoChanNoticeCopy, useEffectNoticeQueue } from "../../presentation/lifecycle/use-effect-notice-queue";
import { useSkillEffectSettlementRead } from "../../presentation/lifecycle/use-skill-effect-settlement";
import { admitVisiblePublicEventQueue, pendingSelfTargetActionWindow, timelineEventsFrom, useActivePublicEventTimer, usePresentedPublicEventIdsState, usePublicEventQueuePromotionEffect, usePublicEventQueueState, usePublicSelfTargetWindowState, useQueuedPublicH4FactsCleanupEffect, useQueuedPublicH4FactsState, useSelfTargetWindowCloseEffect, useSelfTargetWindowCloseGateEffect, useSelfTargetWindowStartEffect } from "../../presentation/lifecycle/use-public-event-queue";
import { HeroDetailsPreview as HeroDetailsPreviewView } from "../room-entry/hero-details";
import { ConsoleActionExtras, ConsoleActionSlots, ConsoleGuidance, type ConsoleActionExtrasProps, type ConsoleActionSlotsProps } from "./console-view";
import { LocalHandView, type LocalHandCardViewModel } from "./local-hand-view";
import { PlayerBoardView } from "./player-board-view";
import type { Hero, Player } from "./player-types";
import { PrivateDeckReorderDialog } from "./choices/private-deck-reorder-dialog";
import { PrivateCardDistributionDialog } from "./choices/private-card-distribution-dialog";
import { MandatoryChoiceDialog } from "./choices/mandatory-choice-dialog";
import { TargetCardPicker, supportsAuthoritativeTargetCardSelection, type PublicTargetCardSelection } from "./choices/target-card-picker";
import { isStauchnessConsequenceOption } from "./choices/choice-semantics";
import { usePlayerBoardMeasurementEffect, usePlayerBoardMeasurementState } from "../../presentation/layout/use-player-board-measurement";
import { captureHandViewportSnapshot, useHandRailLayout, useHandRailMeasurementState, useHandRailMetricsEffect, useHandSelectedCardRevealEffect, useHandViewportAnchorEffect } from "../../presentation/layout/use-hand-rail-measurement";
import type { CardEvent, CardGroupEvent, GameEvent, Room } from "../../room-session/room-contracts";
import { projectAttackDodgeResponseDisplay } from "../../presentation/projection/attack-dodge";
import { projectDuelExchangeDisplayCandidate, projectLustDuelExchangeDisplayCandidate, type DuelSerpentFrameEvidence, type LustCostFrameProjection, type PublicPlayerIdentity } from "../../presentation/projection/duel";
import { buildDuelNegationPublicAction, buildSingleTargetNegationPublicAction, canProjectSingleTargetReactionStage, deriveSingleTargetNegationNarration, finalizePublicNegationNarration, projectDuelNegationProofCandidate, projectProvenDuelNegationSettlement, projectSingleTargetNegationProofCandidates, projectSingleTargetNegationResponses, projectSingleTargetNegationSettlement, singleTargetNegationActionKey as projectSingleTargetNegationActionKey } from "../../presentation/projection/negation";
import { deriveGroupTargetNegationNarration, deriveHarvestPublicNarration, projectBumperHarvestRootCandidate, projectBumperHarvestSettlementCandidate, projectGroupSettlementCandidate, projectGroupTargetBranchCandidate, projectHalberdOrderedRootCandidate, projectHarvestEffectRecipient, projectOathRecoveryCandidate, projectOathSimultaneousRootCandidate } from "../../presentation/projection/group-harvest";
import { cardAcquisitionDisplayAction, cardAcquisitionSettlementCandidate, freshCardAcquisitionSettlements } from "../../presentation/projection/acquisition";
import { cardAcquisitionNarration, currentPrivateAcquisitionParticipantResult, privateAcquisitionParticipantBeforeExpiry } from "../../presentation/projection/private-acquisition";
import { attackHitSettlementCandidate as projectAttackHitSettlementCandidate, dismantleSettlementCandidate as projectDismantleSettlementCandidate, fanjianSettlementNarration as projectFanjianSettlementNarration, skillEffectActionCandidate as projectSkillEffectActionCandidate, skillEffectSettlementCandidate as projectSkillEffectSettlementCandidate } from "../../presentation/projection/settlement-candidates";
import { appendUniqueEvents, eventCards, isJudgementReveal, publicSequenceForEvent, retainsAtPlayer, settlesInJudgement } from "../../presentation/projection/event-helpers";
import { lustPublicCardEffectFrame as buildLustPublicCardEffectFrame, verifiedAmbushmentConversionFrameForEvent, verifiedCaptivatingConversionFrameForEvent, verifiedLustCostFrameForEvent } from "../../presentation/proofs/hero-skill-proofs";
import { publicSerpentSpearAttackFrame, verifiedSerpentSpearAttackFrameForEvent } from "../../presentation/proofs/equipment-proofs";
import { CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cardDefinition, isAttackCard } from "../../../game/cards";
import type { Card } from "../../../game/model";
import { PUBLIC_DISCARD_CARD_DISPLAY_MS } from "../../../game/public-discard-handoff";
import { baselineHand, pendingPrivateHandCardIds, PRIVATE_HAND_REVEAL_DURATION_MS, updatePrivateHand } from "../../../game/private-hand.js";
import { normalDrawCandidateTransferIds, normalDrawPresentationBatch, normalDrawPresentationView, normalDrawPrivateCardIds, normalDrawQueuedH4DisplayDuration, normalDrawStageEventId } from "../../../game/normal-draw-decision.js";
import { AUTOMATIC_DRAW_INITIAL_DELAY_MS, AutomaticNormalDrawController } from "../../interaction/automatic-normal-draw-controller";
import { useAutomaticResponseTimeoutRefs, useAutomaticResponseTimeouts } from "../../interaction/use-automatic-response-timeouts";
import { privatePresentationNow, privateTransferClockTime, privateTransferInClockWindow, selectPrivateHandDockCards, type PrivateProofClock } from "../../presentation/lifecycle/private-hand-arrival-model";
import { privateHandEventsAtClock, privateHandTimelineEvents, readSeenPrivateHandTransfers, rememberPrivateHandTransfers, useKnownPrivateHandCards, usePrivateDrawPresentationState, usePrivateHandArrivalAdapter, visiblePrivateDrawArrivalReceipts, withNormalDrawPresentation } from "../../presentation/lifecycle/use-private-draw-presentation";
import { privateProofWindowContains } from "../../../game/room-safety.js";
import { GROUP_SETTLEMENT_READ_MS, INTERACTION_SETTLEMENT_FADE_MS, useGroupSettlementEffects, useGroupSettlementState } from "../../presentation/lifecycle/use-group-settlement";
import { HARVEST_SETTLEMENT_READ_MS, HARVEST_SETTLEMENT_REDUCED_READ_MS, useHarvestSettlementEffects, useHarvestSettlementState } from "../../presentation/lifecycle/use-harvest-settlement";
import { PUBLIC_TARGET_CARD_SETTLEMENT_READ_MS, useAcquisitionSettlementFade, useDismantleSettlementFade, usePrivateStealSettlementReactivation, useRetaliationSettlementJourneyReadiness, useTargetCardSettlementRetirement, useTargetCardSettlementState, useTargetCardSettlementVisibleRead } from "../../presentation/lifecycle/use-target-card-settlement";
import { ATTACK_HIT_SETTLEMENT_FADE_MS, ATTACK_HIT_SETTLEMENT_READ_MS, useAttackHitSettlementEffects, useAttackHitSettlementState } from "../../presentation/lifecycle/use-attack-hit-settlement";
import { ATTACK_DODGE_SETTLEMENT_READ_MS, useAttackDodgeSettlementEffects, useAttackDodgeSettlementState } from "../../presentation/lifecycle/use-attack-dodge-settlement";
import { PUBLIC_NEGATION_COUNTER_READ_MS, PUBLIC_NEGATION_FADE_MS, PUBLIC_NEGATION_JOURNEY_READ_MS, PUBLIC_NEGATION_SETTLEMENT_CONFIRM_MS, useNegationReadLifecycle, useNegationReadState } from "../../presentation/lifecycle/use-negation-read";
import { mergeEffectNoticeQueue, type EffectNoticeQueueEntry } from "../../effect-notice-queue.js";
import { getResponseOptions } from "../../../game/responses";
import { heroDefinition, heroName } from "../hero-view-helpers";
import { canUseAction, type CurrentAction, type GameplayAction } from "../../../game/protocol.js";
import { isOrdinaryTurnActionAuthorized, type OrdinaryTurnAction } from "../../../game/ordinary-turn-action";
import { derivePrivateResponseGuidance } from "../../../game/private-response-guidance.ts";
import { attackDodgeResponseProofKey, type AttackDodgeResponseRootIdentity } from "../../../game/attack-dodge-response-selection";
import { attackDodgePublicActionEvents, attackHitSettlementSupersessionReason, parseRetiredAttackDodgeCompositionSnapshot, persistRetiredAttackDodgeComposition, retiredAttackDodgeCompositionServerSnapshot, retiredAttackDodgeCompositionStorageSnapshot, subscribeRetiredAttackDodgeComposition, type AttackHitSettlementHoldIdentity } from "../../../game/attack-dodge-settlement-lifecycle";
import { latestProvenPublicEventSequence, publicDismantleSettlementIdentityFromEvent, publicDismantleSettlementRetirementKey, publicDismantleSettlementRetirementReason } from "../../../game/public-target-card-settlement-lifecycle";
import { buildInteractionStageView, buildPresentationClientView, buildReactionChainView, projectInteractionSeatRoles, type PresentationClientView } from "../../../game/presentation-client";
import { createPresentationTransitionStore } from "../../presentation/presentation-transition-store";
import { buildLocalTargetSelectionView } from "../../../game/local-target-selection";
import { buildConsoleDecisionDisplay, viewerNegationAcknowledgement } from "../../../game/console-decision";
import { buildConsoleVerifiedCopies, buildDecisionPresentation, selectConsoleAuthoritativeDecision, selectConsoleDecisionBusy, selectConsoleInstruction, selectConsoleKind, selectConsoleLocalCancel, selectConsolePrimaryCandidates, selectConsoleResponseDecline, selectConsoleSecondaryControls, selectConsoleSelection, selectEndTurnConfirmationAuthorizationReason, selectLocalSemanticResponseGuidance, selectPrivateTurnGuidance } from "../../interaction/console-controller";
import { createPrecommitScopeForAction, derivePrecommitOwnerControls, type PrecommitOwnerKind } from "../../local-precommit-selection";
import { buildGroupScopePreview } from "../../../game/group-scope-preview";
import { derivePublicActivityStatus, isPublicInteractionOutcomeFact } from "../../../game/public-activity";
import { type CardPoolPanelProps, type PublicCardPoolChoice, type PublicTargetPoolView, type TargetCardPoolChoice, type TargetCardPoolZone } from "../../card-pool-panel";
import { useBattlefieldChoicePlacement } from "../../battlefield-choice-stage";
import { CardDetailsPreview } from "../../card-details-preview";
import { publicCardActionKey, publicCardJourneyOwnershipIdentity, publicCardMotionForCommittedCard, type PublicCardDisplayAction } from "../../public-card-display";
import { PublicStageView } from "./public-stage-view";
import { projectPublicDrawJourney, samePublicDrawJourneyIdentity, type PublicDrawJourney, type PublicDrawTimelineMetadata } from "../../presentation/projection/public-draw-journey";
import { PublicJudgementCardTransition, PublicJudgementOriginalReveal } from "./zones/judgement-transition-view";
import { PublicDiscardCardTransition } from "./zones/discard-transition-view";
import { PublicHandRevealCardTransition } from "./zones/hand-reveal-transition-view";
import { CardAcquisitionSettlementResultLayer, PublicSettlementCardResult } from "./zones/card-acquisition-result-view";
import { privateStealParticipantScope } from "../../presentation/lifecycle/private-acquisition-seen";
import { publicPlayCardFaceReferenceForFact } from "../../presentation/projection/public-play-card-reference";
import { derivePublicStageInteractionNarration, derivePublicStageNegationNarration, hasDedicatedPublicCardZoneOwner, isPublicStageNegationPresentation, narratablePublicStageFacts, publicBeautyNotice, publicBeautyNoticeEligible, publicCardDisplayOwnsStage, publicCardDisplayReadiness, publicDisplayOwnedResponseHistory as selectPublicDisplayOwnedResponseHistory, publicEffectFrameOwnership, publicStageDiscardCandidate, publicStageDiscardH4Context, publicStageDiscardIsSuperseded, selectLivePublicJudgementH4, selectPublicStageCurrentFact, selectPublicStageH4Owner, type PublicBeautyNoticeInput, type PublicCardFaceReferencesByEventId, type PublicStagePresentationSnapshot } from "../../presentation/projection/public-stage-model";
import { freshKirinBowEffectEventId, projectPublicEffectFrameActions, projectPublicEffectFrameCandidates, projectRootSerpentSpearFrames, projectSelectedActionEffectFrames, projectSerpentSpearGroupResponseDisplayAction } from "../../presentation/projection/effect-frames";
import { buildPreAcquisitionPublicAction, lustDuelEffectAccessibleMessage, selectPostAcquisitionPublicAction, selectPreAcquisitionPublicAction, singleTargetNegationOwnsRoot as projectSingleTargetNegationOwnsRoot } from "../../presentation/projection/public-action";
import { PublicStageLayoutProvider } from "../../public-stage-layout-context";
import { getAttackDodgeUxTraceServerSnapshot, isAttackDodgeUxTraceActive, recordAttackDodgeUxTrace, subscribeToAttackDodgeUxTraceActive } from "../../attack-dodge-ux-trace";
import { publicHeroCostAnnouncementLifecycle } from "../../../game/public-hero-cost-lifecycle";
import { canClearPublicJourneyOwnership, selectPublicCardActionForCursor } from "../../../game/public-announcement";
import { duelExchangeAttackNarration, duelNegationRootCursorNarration, duelNegationRootH4Narration, duelPublicCursorNarration, selectDuelPublicStageOwner } from "../../../game/duel-public-stage-owner";
import { isCommittedPublicEquipmentPlay, publicEquipmentArrivalCompletionMatches, publicEquipmentCardDisplayAction, routePublicEquipmentTransition } from "../../public-equipment-transition";
import { isM3JudgementTransitionEvent, publicJudgementTransitionMatches, publicJudgementTransitionSourceEventId, publicJudgementTransitionUsesCompletedPriorReveal, routePublicJudgementReveal, routePublicJudgementTransition, type PublicCardRevealCompletion } from "../../public-judgement-transition";
import { completePublicCardRevealAndRetireReplacement } from "../../presentation/lifecycle/complete-judgement-replacement";
import { publicJudgementPresentationForCursor, publicJudgementReplacementRuntime } from "../../presentation/projection/judgement-runtime";
import type { CardAcquisitionSettlementCandidate } from "../../presentation/projection/acquisition-types";
import { canonicalPublicDiscardPresentationForMaterials, sharedContributionDisplayAction, retaliationSettlementH4IsActive, targetCardSettlementPresentation, type CanonicalPublicDiscardPresentation } from "../../presentation/projection/settlement-composition";
import { conciseActionLabel, entourageAttackBlockMessage, HERO_PASSIVE_SKILL_NAMES, HERO_SKILL_EFFECT_IDS, HERO_SKILL_RESPONSE_IDS, LOCAL_DOCK_INLINE_TRIGGER_CHOICE_EFFECT_IDS, playTargetRejectionCopy, SERPENT_SPEAR_LABEL, stablePrecommitOwnerLabel, targetCardActionName } from "../../interaction/game-room-action-copy";
import { publicDiscardAnnouncement, routePublicDiscardTransition, type PublicDiscardTimelineEvent, type PublicDiscardTransitionRoute } from "../../public-discard-transition";
import { resolveCanonicalPublicDiscardPresentation } from "../../public-discard-presentation-owner";
import { normalizePublicDiscardSettlements, publicDiscardSettlementCopyForFacts } from "../../public-discard-settlement";
import { isLocalDrawTwoNegation, localRoomReadCapability } from "../../room-session/local-room-read-capability";
import { RoomSessionStore, useRoomActionClock, useRoomSessionHistory, useRoomSessionSelector } from "../../room-session/room-session-store";
import { EMPTY_HISTORY, reducePublicGameHistory } from "../../room-session/public-game-history";
import { endTurnConfirmationScopeFor, useEndTurnConfirmation } from "../../interaction/end-turn-confirmation";
import { useActiveSkillDraftController } from "../../interaction/active-skill-draft";
import { commitNextOperationIfReady, completeNextOperationJourneyReport, createNextOperationJourneyClaimsForAction, derivePublicForegroundArbitration, deriveNextOperationCommitGate, nextOperationJourneyActivationForIdentity, nextOperationCommitExpectationMatches, nextOperationJourneyClaimMatches, nextOperationJourneyParkLedgerForScope, nextOperationForegroundEventObligations, pendingNextOperationJourneyClaims, reconcileNextOperationJourneyReports, type NextOperationCommitAction, type NextOperationCommitExpectation, type NextOperationCommitGate, type NextOperationJourneyClaim, type NextOperationJourneyReportRecord, type NextOperationPresentationObligation } from "../../interaction/next-operation-commit-gate";
import { useTargetCardDraft } from "../../interaction/use-target-card-draft";
import { deriveOrdinaryTargetEligibilityActionAvailable, ordinaryDiscardDraftContext, ordinaryDiscardSelectionComplete, ordinaryPlayTargetModeKey, ordinaryPlayTargetsAreValid, reconcileOrdinaryDiscardSelection, toggleOrderedSelection, toggleOrdinaryPlayTarget, toggleSingleSelection } from "../../interaction/ordinary-play-draft";
import { useOrdinaryPlayDraft, type OrdinaryPlayDraftTargetLifecycleInput } from "../../interaction/use-ordinary-play-draft";
import { useResponseDraft } from "../../interaction/use-response-draft";
import { routePublicHandRevealTransition, type PublicHandRevealTimelineEvent, type PublicHandRevealTransitionRoute } from "../../public-hand-reveal-transition";
import { presentationEventBlocksActions, publicRetaliationSettlementOwnsEvent, uniquePublicH4Facts, type PublicPresentationRoute } from "../../public-presentation-routing";
import { publicActionAnnouncementOverride, publicEffectFrameOwnsInteractionRoot, publicInteractionNarrationBelongsToAction, publicInteractionNarrationWithJudgement, publicJudgementH4OwnerInput, publicJudgementNarrationBelongsToAction, publicJudgementNarrationForPresentation, publicJudgementReplacementFrameOwnsCursor, selectJudgementAwarePublicCardAction } from "../../../game/public-judgement-presentation";

// The protected countdown uses the same display cadence as Countdown, while
// reading elapsed or server time without depending on the local wall clock.
function ClockCountdown({ readNow, deadline, visibleAt = 0, label, responseTimer = false, compactEvent = false }: {
  readNow: () => number | null; deadline: number; visibleAt?: number; label: string; responseTimer?: boolean; compactEvent?: boolean;
}) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), 250);
    return () => window.clearInterval(timer);
  }, []);
  const now = readNow();
  if (now === null || now < visibleAt) return null;
  const seconds = Math.ceil(Math.max(0, deadline - now) / 1000);
  const urgency = seconds <= 5 ? "critical" : seconds <= 10 ? "urgent" : "calm";
  const countdownLabel = responseTimer ? "Response Time" : label;
  return <div className={`visible-countdown ${responseTimer ? "visible-countdown-response" : ""} ${compactEvent ? "visible-countdown-event" : ""}`} role={responseTimer || compactEvent ? "timer" : undefined} aria-label={`${countdownLabel} ${seconds} seconds`} data-countdown-urgency={responseTimer || compactEvent ? urgency : undefined}>
    {responseTimer ? <i className="countdown-hourglass" aria-hidden="true">⌛</i> : compactEvent ? null : <span>{countdownLabel}</span>}
    <b>{seconds}s</b>
  </div>;
}

type RetiredAttackDodgeComposition = {
  roomCode: string; instance?: string | null; sessionEpoch?: number; eventIds: Set<string>; cardIds: Set<string>;
};
function persistAttackHitSettlementRetirement(held: AttackHitSettlementHoldIdentity): RetiredAttackDodgeComposition {
  let storage: Storage | null = null;
  try {
    if (typeof window !== "undefined") storage = window.localStorage;
  } catch { /* In-memory retirement remains available when persistent storage is blocked. */ }
  const persisted = persistRetiredAttackDodgeComposition(
    storage, held.roomCode, [held.rootEventId, held.eventId], [held.rootCardId], held.instance,
  );
  return { roomCode: held.roomCode, instance: held.instance, sessionEpoch: held.sessionEpoch,
    eventIds: new Set(persisted.eventIds), cardIds: new Set(persisted.cardIds) };
}

type LocalTargetFlow = "normal" | "serpent" | "active-skill" | "trigger" | "borrowed-sword";
type EffectNoticeState = EffectNoticeQueueEntry;

type LocalTargetPreviewPresentation = { id: string; name: string; hero: Hero | null; hp: number | null; maxHp: number | null };
type LocalTargetPreviewSubmission = { targetId: string; presentationKey: string; actionRevision: string; currentActionKey: string };

function narrowPublicDrawIdentity(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const identity = value as Record<string, unknown>;
  return {
    interactionId: identity.interactionId,
    rootFrameId: identity.rootFrameId,
    checkpointId: identity.checkpointId,
    presentationRevision: identity.presentationRevision,
  };
}

function narrowPublicDrawChanges(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  return value.map((change) => {
    if (!change || typeof change !== "object" || Array.isArray(change)) return change;
    const item = change as Record<string, unknown>;
    switch (item.kind) {
      case "CARD_DRAWN": return { kind: item.kind, playerId: item.playerId, amount: item.amount, fromZone: item.fromZone, toZone: item.toZone };
      case "CARD_GAINED": return { kind: item.kind, playerId: item.playerId, amount: item.amount, fromZone: item.fromZone, toZone: item.toZone };
      case "CARD_TRANSFERRED": return { kind: item.kind, fromPlayerId: item.fromPlayerId, toPlayerId: item.toPlayerId, amount: item.amount, fromZone: item.fromZone, toZone: item.toZone };
      case "CARD_DISCARDED": return { kind: item.kind, playerId: item.playerId, amount: item.amount, fromZone: item.fromZone, toZone: item.toZone };
      case "CARD_EQUIPPED": return { kind: item.kind, playerId: item.playerId, amount: item.amount, fromZone: item.fromZone, toZone: item.toZone };
      case "CARD_UNEQUIPPED": return { kind: item.kind, playerId: item.playerId, amount: item.amount, fromZone: item.fromZone, toZone: item.toZone };
      case "HP_COST_LOST":
      case "HP_LOST_TO_EFFECT":
      case "DAMAGE_APPLIED":
      case "HP_RECOVERED": return { kind: item.kind, playerId: item.playerId, amount: item.amount };
      default: return { kind: item.kind };
    }
  });
}

function narrowPublicDrawOutcome(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const outcome = value as Record<string, unknown>;
  const source = outcome.source && typeof outcome.source === "object" && !Array.isArray(outcome.source)
    ? outcome.source as Record<string, unknown> : null;
  return {
    ...(outcome.semantics !== undefined ? { semantics: outcome.semantics } : {}),
    ...(outcome.visibility !== undefined ? { visibility: outcome.visibility } : {}),
    ...(outcome.eventId !== undefined ? { eventId: outcome.eventId } : {}),
    ...(outcome.identity !== undefined ? { identity: narrowPublicDrawIdentity(outcome.identity) } : {}),
    ...(outcome.order !== undefined ? { order: outcome.order } : {}),
    ...(outcome.rootEventId !== undefined ? { rootEventId: outcome.rootEventId } : {}),
    ...(outcome.frameId !== undefined ? { frameId: outcome.frameId } : {}),
    ...(outcome.parentFrameId !== undefined ? { parentFrameId: outcome.parentFrameId } : {}),
    ...(outcome.category !== undefined ? { category: outcome.category } : {}),
    ...(outcome.actorId !== undefined ? { actorId: outcome.actorId } : {}),
    ...(outcome.affectedPlayerIds !== undefined ? { affectedPlayerIds: outcome.affectedPlayerIds } : {}),
    ...(source ? { source: { kind: source.kind, label: source.label, cardKind: source.cardKind } } : {}),
    ...(outcome.changes !== undefined ? { changes: narrowPublicDrawChanges(outcome.changes) } : {}),
  };
}

function narrowPublicDrawFact(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const fact = value as Record<string, unknown>;
  const effect = fact.effect && typeof fact.effect === "object" && !Array.isArray(fact.effect)
    ? fact.effect as Record<string, unknown> : null;
  return {
    ...(fact.semantics !== undefined ? { semantics: fact.semantics } : {}),
    ...(fact.visibility !== undefined ? { visibility: fact.visibility } : {}),
    ...(fact.identity !== undefined ? { identity: narrowPublicDrawIdentity(fact.identity) } : {}),
    ...(fact.eventId !== undefined ? { eventId: fact.eventId } : {}),
    ...(fact.resolutionId !== undefined ? { resolutionId: fact.resolutionId } : {}),
    ...(fact.order !== undefined ? { order: fact.order } : {}),
    ...(fact.interactionId !== undefined ? { interactionId: fact.interactionId } : {}),
    ...(fact.frameId !== undefined ? { frameId: fact.frameId } : {}),
    ...(fact.parentFrameId !== undefined ? { parentFrameId: fact.parentFrameId } : {}),
    ...(fact.rootEventId !== undefined ? { rootEventId: fact.rootEventId } : {}),
    ...(fact.category !== undefined ? { category: fact.category } : {}),
    ...(fact.actorId !== undefined ? { actorId: fact.actorId } : {}),
    ...(fact.affectedPlayerIds !== undefined ? { affectedPlayerIds: fact.affectedPlayerIds } : {}),
    ...(fact.label !== undefined ? { label: fact.label } : {}),
    ...(effect ? { effect: { kind: effect.kind, label: effect.label } } : {}),
    ...(fact.committedOutcome !== undefined ? { committedOutcome: narrowPublicDrawOutcome(fact.committedOutcome) } : {}),
    ...(fact.committedIdentity !== undefined ? { committedIdentity: narrowPublicDrawIdentity(fact.committedIdentity) } : {}),
  };
}
type RoomSessionDecision = Pick<Room, "code" | "meId" | "status" | "phase" | "turnSeat" | "actionRevision" | "isMyTurn" | "isMyAction" | "currentAction">;

function selectRoomSessionDecision(room: Room | null): RoomSessionDecision | null {
  if (!room) return null;
  return Object.freeze({
    code: room.code,
    meId: room.meId,
    status: room.status,
    phase: room.phase,
    turnSeat: room.turnSeat,
    actionRevision: room.actionRevision,
    isMyTurn: room.isMyTurn,
    isMyAction: room.isMyAction,
    currentAction: room.currentAction,
  });
}

function sameRoomSessionDecision(previous: RoomSessionDecision | null, next: RoomSessionDecision | null): boolean {
  return previous === next || Boolean(previous && next
    && previous.code === next.code
    && previous.meId === next.meId
    && previous.status === next.status
    && previous.phase === next.phase
    && previous.turnSeat === next.turnSeat
    && previous.actionRevision === next.actionRevision
    && previous.isMyTurn === next.isMyTurn
    && previous.isMyAction === next.isMyAction
    && JSON.stringify(previous.currentAction) === JSON.stringify(next.currentAction));
}



const UI_TIMING = {
  turnDrawStart: AUTOMATIC_DRAW_INITIAL_DELAY_MS,
  playedCard: PUBLIC_DISCARD_CARD_DISPLAY_MS,
  // Judgement cards need about two extra seconds for every seat to read the result.
  judgementCard: 4000,
  privateDraw: PRIVATE_HAND_REVEAL_DURATION_MS,
  effectNotice: 2400,
  effectNoticeExit: 160,
  selfTargetWindowClose: 700,
  interactionSettlement: HARVEST_SETTLEMENT_READ_MS,
  interactionSettlementReduced: HARVEST_SETTLEMENT_REDUCED_READ_MS,
  // The selected-card result and its settlement copy need three full seconds
  // of actual visible reading time, independent of polling and reduced motion.
  publicTargetCardSettlementRead: PUBLIC_TARGET_CARD_SETTLEMENT_READ_MS,
  // Group outcomes are public to every seat; keep the shared result visible
  // across the active-game polling interval so remote viewers can read it.
  groupSettlementRead: GROUP_SETTLEMENT_READ_MS,
  interactionSettlementFade: INTERACTION_SETTLEMENT_FADE_MS,
  attackHitSettlementRead: ATTACK_HIT_SETTLEMENT_READ_MS,
  attackHitSettlementFade: ATTACK_HIT_SETTLEMENT_FADE_MS,
  publicCounterRead: PUBLIC_NEGATION_COUNTER_READ_MS,
  publicCardJourneyRead: PUBLIC_NEGATION_JOURNEY_READ_MS,
  attackDodgeResultRead: ATTACK_DODGE_SETTLEMENT_READ_MS,
  publicCounterSettlementConfirm: PUBLIC_NEGATION_SETTLEMENT_CONFIRM_MS,
  publicCounterFade: PUBLIC_NEGATION_FADE_MS,
} as const;
const NO_SKILL_EFFECT_SETTLEMENTS = [] as const;
const NO_DISMANTLE_SETTLEMENTS = [] as const;
const NO_STEAL_SETTLEMENTS = [] as const;
const NO_ATTACK_HIT_SETTLEMENTS = [] as const;

const subscribeToPhoneViewport = (onChange: () => void) => {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => undefined;
  const query = window.matchMedia("(max-width: 520px)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

const getPhoneViewportSnapshot = () => typeof window !== "undefined"
  && typeof window.matchMedia === "function"
  && window.matchMedia("(max-width: 520px)").matches;

export function presentationViewKey(view: PresentationClientView) {
  return JSON.stringify([
    view.hasInteraction,
    view.interactionId,
    view.checkpointId,
    view.presentationRevision,
    view.rootFrameId,
    view.activeFrameId,
    view.parentFrameId,
    view.stage,
    view.stableKind,
    view.effect,
    view.sourceId,
    view.originalTargetIds,
    view.activeTargetIds,
    view.currentParticipantId,
    view.decisionActorId,
    view.activeResolverId,
    view.continuity.relation,
    // Root proof can advance while the Stage envelope stays unchanged. Treat
    // it as a new presentation so a submitted local target preview cannot
    // keep blocking the authoritative root composition.
    view.rootAction?.rootEventId ?? null,
  ]);
}

function currentActionViewKey(action: CurrentAction | null) {
  return JSON.stringify(action);
}

function supportsLocalEquipmentTargetSelection(selection: PublicTargetCardSelection, target: Player) {
  if (!target.alive || !Number.isInteger(selection.min) || !Number.isInteger(selection.max) || selection.min < 1 || selection.max < selection.min || selection.max > selection.eligibleKeys.length) return false;
  if (new Set(selection.eligibleKeys).size !== selection.eligibleKeys.length) return false;
  const equipmentIds = new Set(target.equipmentCards.map((card) => card.id));
  return selection.eligibleKeys.length >= selection.min && selection.eligibleKeys.every((key) => equipmentIds.has(key));
}



type HeroSkillButtonModel = {
  name: string;
  description: string;
  enabled: boolean;
  active: boolean;
  retapToExit?: boolean;
  passive?: boolean;
  onClick?: () => void;
};

function entouragePrivateConsoleInstruction(room: Room): string | null {
  const action = room.currentAction;
  if (!room.isMyAction || action?.actorId !== room.meId || action?.kind !== "response"
    || room.presentationSnapshot?.entourageDecision?.helperActorId !== room.meId) return null;
  return canUseAction(action, "respond") || canUseAction(action, "decline_response") ? action.reason : null;
}
function privateResponseGuidanceForRoom(room: Room, input: Parameters<typeof derivePrivateResponseGuidance>[0]) {
  return entouragePrivateConsoleInstruction(room) ?? derivePrivateResponseGuidance(input);
}

export function GameRoom({ room, roomSessionStore, sessionEpoch = 0, sessionInstance = null, publicTargetTransportReady = true, presentationView, busy, busyAction = null, error, onAction, onRefreshRoom, onLeave, onPublicCounterReadVisible, onSwitchTestViewer = async () => undefined, onDownloadServerDiagnostics }: { room: Room; roomSessionStore: RoomSessionStore<Room>; sessionEpoch?: number; sessionInstance?: string | null; publicTargetTransportReady?: boolean; presentationView?: PresentationClientView; busy: boolean; busyAction?: string | null; error: string; onAction: (action: GameplayAction, extra?: Record<string, unknown>) => Promise<boolean>; onRefreshRoom: () => Promise<Room | false>; onLeave: () => void; onPublicCounterReadVisible: (identity: string, durationMs?: number, renew?: boolean) => void; onSwitchTestViewer?: (playerId: string) => Promise<void>; onDownloadServerDiagnostics?: () => Promise<Blob> }) {
  const currentDecision = useRoomSessionSelector(roomSessionStore, selectRoomSessionDecision, sameRoomSessionDecision);
  const publishedHistory = useRoomSessionHistory(roomSessionStore);
  const gameHistory = useMemo(() => {
    const storedRoom = roomSessionStore.getSnapshot();
    if (roomSessionStore.hasHistoryReducer) return storedRoom === room ? publishedHistory : EMPTY_HISTORY;
    if (storedRoom && storedRoom !== room) return EMPTY_HISTORY;
    return reducePublicGameHistory(EMPTY_HISTORY, room);
  }, [publishedHistory, room, roomSessionStore]);
  const nextOperationCommitExpectation: NextOperationCommitExpectation = {
    scope: { roomCode: room.code, viewerId: room.meId, sessionEpoch },
    actionRevision: room.actionRevision ?? "",
    currentActionKey: currentActionViewKey(room.currentAction),
  };
  const nextOperationGateRuntimeRef = useRef<{
    expectation: NextOperationCommitExpectation;
    networkBusy: boolean;
    obligations: readonly NextOperationPresentationObligation[];
    renderedTimelineIds: ReadonlySet<string>;
    presentedEventIds: ReadonlySet<string>;
    committedH4EventIds: ReadonlySet<string>;
  } | null>(null);
  const nextOperationGateReaderRef = useRef<(action: NextOperationCommitAction, expected: NextOperationCommitExpectation) => NextOperationCommitGate>(
    () => ({ allowed: false, reason: "session-scope-stale", pendingObligationCount: 0 }),
  );
  const nextOperationCommitInFlightRef = useRef(false);
  const currentNextOperationJourneyClaimsRef = useRef<NextOperationJourneyClaim[]>([]);
  const publicCardJourneyActivationRef = useRef({ identity: "", generation: 0 });
  const completedPublicJourneyParkClaimsRef = useRef({ scopeKey: "", claimKeys: new Set<string>() });
  const [publicJourneyParkDiagnostic, setPublicJourneyParkDiagnostic] = useState<PublicJourneyParkDiagnostic>(
    { scopeKey: "", result: "rejected", reason: "not-yet-reported", ownerKind: "none", exactRetirementScheduled: false, journeyReportAccepted: false },
  );
  const [nextOperationJourneyReports, setNextOperationJourneyReports] = useState<NextOperationJourneyReportRecord[]>([]);
  const runNextOperationCommit = useCallback(async (
    action: NextOperationCommitAction,
    expected: NextOperationCommitExpectation,
    commit: () => boolean | Promise<boolean>,
  ) => {
    let claimed = false;
    const result = await commitNextOperationIfReady(() => {
      const current = nextOperationGateReaderRef.current(action, expected);
      if (!current.allowed) return current;
      if (nextOperationCommitInFlightRef.current) {
        return { allowed: false, reason: "gameplay-request-busy", pendingObligationCount: current.pendingObligationCount };
      }
      nextOperationCommitInFlightRef.current = true;
      claimed = true;
      return current;
    }, async () => {
      try { return await commit(); }
      finally { if (claimed) nextOperationCommitInFlightRef.current = false; }
    });
    if (!result.committed && isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("next-operation-commit", {
      result: "blocked",
      action,
      reason: result.gate.reason,
      pendingObligationCount: result.gate.pendingObligationCount,
    });
    return result;
  }, []);
  const endTurnConfirmationScope = currentDecision ? endTurnConfirmationScopeFor(currentDecision) : "";
  const endTurnConfirmation = useEndTurnConfirmation(endTurnConfirmationScope);
  const endTurnConfirmationIdentity = endTurnConfirmation.identity;
  const endTurnConfirmationSubmitting = endTurnConfirmation.submitting;
  const { clock: actionClock, generation: clockGeneration, sample: clockSample } = useRoomActionClock(roomSessionStore, {
    roomCode: room.code, viewerId: room.meId, epoch: sessionEpoch, instance: sessionInstance,
  }, onRefreshRoom, localRoomReadCapability(room) === "local-coherent"
    && (!isLocalDrawTwoNegation(room) || sessionInstance !== null));
  const readPrivateProofClock = useMemo<PrivateProofClock | undefined>(() => actionClock ? () => {
    const sample = actionClock.read();
    return sample && "upper" in sample && typeof sample.upper === "number"
      ? { lower: sample.lower, upper: sample.upper } : null;
  } : undefined, [actionClock]);
  const [, setPrivateProofTick] = useState(0);
  useEffect(() => {
    const proof = room.privateStealParticipantResult;
    if (!readPrivateProofClock || !clockSample) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const check = () => {
      if (!active) return;
      const bounds = readPrivateProofClock();
      if (!bounds) return;
      // Match estimateRoomClock's freshness limit so a quiet screen also hides stale proof.
      const sampleRemaining = clockSample.receivedMonotonicMs + 30_001 - performance.now();
      const proofRemaining = !proof ? Infinity : bounds.lower < proof.committedAt
        ? proof.committedAt - bounds.lower
        : bounds.upper <= proof.eligibleUntil ? proof.eligibleUntil - bounds.upper + 1 : Infinity;
      timer = setTimeout(() => {
        setPrivateProofTick((value) => value + 1);
        check();
      }, Math.max(1, Math.ceil(Math.min(sampleRemaining, proofRemaining))));
    };
    const resume = () => {
      if (timer) clearTimeout(timer);
      setPrivateProofTick((value) => value + 1);
      check();
    };
    check();
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", resume);
    if (typeof window !== "undefined") window.addEventListener("focus", resume);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", resume);
      if (typeof window !== "undefined") window.removeEventListener("focus", resume);
    };
  }, [clockSample, readPrivateProofClock, room.privateStealParticipantResult]);
  const readDeadlineTime = useCallback(() => actionClock?.read()?.lower ?? null, [actionClock]);
  const [expiredSharedWindowIdentity, setExpiredSharedWindowIdentity] = useState("");
  const publicSharedResponseWindow = room.presentationV2?.sharedResponseWindow ?? room.presentationSnapshot?.sharedResponseWindow;
  const sharedWindowIdentity = publicSharedResponseWindow ? `${publicSharedResponseWindow.windowId}|${publicSharedResponseWindow.deadline}` : "";
  const publicSharedWindowId = publicSharedResponseWindow?.windowId;
  const publicSharedWindowDeadline = publicSharedResponseWindow?.deadline ?? 0;
  const publicSharedWindowStage = publicSharedResponseWindow?.stage ?? null;
  const activeSharedResponseWindow = Boolean(room.currentAction?.sharedWindow || publicSharedResponseWindow);
  const sharedWindowExpired = Boolean(publicSharedResponseWindow && (
    publicSharedResponseWindow.stage === "SETTLING"
    || (!actionClock && Date.now() >= publicSharedResponseWindow.deadline)
    || expiredSharedWindowIdentity === sharedWindowIdentity
  ));
  const endTurnConfirmationTraceSignatureRef = endTurnConfirmation.traceSignatureRef;
  const endTurnConfirmationButtonRef = endTurnConfirmation.triggerButtonRef;
  const endTurnConfirmationCancelRef = endTurnConfirmation.cancelButtonRef;
  const closeEndTurnConfirmation = endTurnConfirmation.close;
  useEffect(() => {
    if (!sharedWindowIdentity || !publicSharedWindowDeadline || publicSharedWindowStage === "SETTLING") return;
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const check = () => {
      if (!active) return;
      if (actionClock) {
        const current = actionClock.getRoom();
        const window = current?.presentationV2?.sharedResponseWindow ?? current?.presentationSnapshot?.sharedResponseWindow;
        if (!window || window.windowId !== publicSharedWindowId || window.deadline !== publicSharedWindowDeadline) return;
      }
      const now = actionClock ? readDeadlineTime() : Date.now();
      if (now === null) return;
      const remaining = publicSharedWindowDeadline - now;
      if (remaining <= 0) setExpiredSharedWindowIdentity(sharedWindowIdentity);
      else timer = setTimeout(check, actionClock ? Math.ceil(remaining) : remaining);
    };
    if (actionClock || Date.now() < publicSharedWindowDeadline) check();
    return () => { active = false; clearTimeout(timer); };
  }, [actionClock, clockSample, publicSharedWindowId, publicSharedWindowDeadline, publicSharedWindowStage, readDeadlineTime, sharedWindowIdentity]);
  const isPhoneViewport = useSyncExternalStore(subscribeToPhoneViewport, getPhoneViewportSnapshot, () => false);
  const playerBoardMeasurement = usePlayerBoardMeasurementState();
  const { playerBoardRef, mobileSeatRingMetrics } = playerBoardMeasurement;
  usePlayerBoardMeasurementEffect(playerBoardMeasurement, isPhoneViewport, room.code, room.meId, room.players.length);
  const pendingSelfTargetActionWindowInput = {
    pendingTargetCard: room.pendingTargetCard,
    pendingNegation: room.pendingNegation,
    pendingDuel: room.pendingDuel,
    pendingAttack: room.pendingAttack,
    pendingGreenDragon: room.pendingGreenDragon,
    pendingRockCleaving: room.pendingRockCleaving,
    pendingFrostSword: room.pendingFrostSword,
    pendingGroup: room.pendingGroup,
    players: room.players,
    timeline: room.timeline,
  };
  const initialSelfTargetWindow = pendingSelfTargetActionWindow(pendingSelfTargetActionWindowInput);
  const clientPresentation = useMemo(() => presentationView ?? buildPresentationClientView(room.presentationSnapshot ?? null, room.meId), [presentationView, room.presentationSnapshot, room.meId]);
  const skillEffectSettlements = clientPresentation.skillEffectSettlements ?? NO_SKILL_EFFECT_SETTLEMENTS;
  const dismantleSettlements = clientPresentation.dismantleSettlements ?? NO_DISMANTLE_SETTLEMENTS;
  const stealSettlements = clientPresentation.stealSettlements ?? NO_STEAL_SETTLEMENTS;
  const cardAcquisitionSettlements = clientPresentation.cardAcquisitionSettlements ?? [];
  const attackHitSettlements = clientPresentation.attackHitSettlements ?? NO_ATTACK_HIT_SETTLEMENTS;
  const presentationTransitionScope = useMemo(() => ({ roomCode: room.code, viewerId: room.meId }), [room.code, room.meId]);
  const [presentationTransitionStore] = useState(() => createPresentationTransitionStore(presentationTransitionScope, clientPresentation));
  const presentationTransitionSnapshot = useSyncExternalStore(
    presentationTransitionStore.subscribe,
    () => presentationTransitionStore.getSnapshotFor(presentationTransitionScope),
    () => presentationTransitionStore.getServerSnapshotFor(presentationTransitionScope),
  );
  const pendingAttackDodgeEventIds = useMemo(
    () => new Set(presentationTransitionStore.previewPendingAttackDodgeEventIds(presentationTransitionScope, clientPresentation)),
    [clientPresentation, presentationTransitionScope, presentationTransitionSnapshot, presentationTransitionStore],
  );
  const presentationTransition = presentationTransitionSnapshot.presentation;
  useLayoutEffect(() => {
    presentationTransitionStore.accept(presentationTransitionScope, clientPresentation);
  }, [clientPresentation, presentationTransitionScope, presentationTransitionStore]);
  const handRailMeasurement = useHandRailMeasurementState();
  const { handRailRef, handViewportSnapshotRef, handRailWidth, handCardFaceWidth } = handRailMeasurement;
  const [harvestDraft, setHarvestDraft] = useState<{ viewerId: string; actorId: string; actionRevision: string; cardId: string } | null>(null);
  const [harvestSubmitting, setHarvestSubmitting] = useState<{ roomCode: string; viewerId: string; actorId: string; actionRevision: string; cardId: string; playerId: string; playerName: string } | null>(null);
  const harvestLocalIdentityRef = useRef({ roomCode: room.code, viewerId: room.meId });
  const [expandedOpponentId, setExpandedOpponentId] = useOpponentInspectionState();
  const [optimisticPlay, setOptimisticPlay] = useState<GameEvent | null>(null);
  const responseProviderClearRef = useRef<() => void>(() => {});
  const clearResponseProvider = useCallback(() => responseProviderClearRef.current(), []);
  const optimisticallyPresentedCards = useRef(new Set<string>());
  const [triggerSelectedKeys, setTriggerSelectedKeys] = useState<string[]>([]);
  const targetCardPickerDraftScopeRef = useRef("");
  const stauchnessChoiceSelectionIdentityRef = useRef("");
  const targetCardPickerSubmissionRef = useRef("");
  const triggerChoiceSubmissionRef = useRef("");
  const [triggerChoice, setTriggerChoice] = useState("");
  const [discardDraft, setDiscardDraft] = useState<{ scopeKey: string | null; ids: string[] }>({ scopeKey: null, ids: [] });
  // Equipment cost selections use the selected-cost visual state.
  // Equipment cost selection remains presentation-compatible with the compact
  // visible dock while preserving the existing card IDs and callbacks.
  // Legacy seat semantics retain presence-dot, started-player, and play-seat terminology.
  const [messagesCollapsed, setMessagesCollapsed] = useState(true);
  const attackDodgeUxTraceActive = useSyncExternalStore(
    subscribeToAttackDodgeUxTraceActive,
    isAttackDodgeUxTraceActive,
    getAttackDodgeUxTraceServerSnapshot,
  );
  const publicRootTraceLastSampleRef = usePublicPresentationTraceSampleRef();

  const [effectNotices, setEffectNotices] = useState<EffectNoticeState[]>([]);
  const effectNotice = effectNotices[0] ?? null;
  const {
    infoCard,
    setInfoCard,
    infoCardContext,
    setInfoCardContext,
    infoCardEquipmentSourceId,
    setInfoCardEquipmentSourceId,
    infoCardSourceIdentity,
    setInfoCardSourceIdentity,
  } = useCardDetailsState();
  const infoCardDeckReorderSourceActive = room.currentAction?.kind === "deck_reorder"
    && room.currentAction.actorId === room.meId
    && room.isMyAction;
  const infoCardSourceAvailable = !infoCard || (
    (infoCardContext !== "private-hand" || room.myHand.some((card) => card.id === infoCard.id))
    && (infoCardContext !== "private-deck-reorder" || Boolean(
      infoCardSourceIdentity?.roomCode === room.code
      && infoCardSourceIdentity.viewerId === room.meId
      && infoCardSourceIdentity.actionRevision === (room.actionRevision ?? null)
      && infoCardDeckReorderSourceActive
      && room.currentAction?.kind === "deck_reorder"
      && room.currentAction.deckReorder?.cards.some((card) => card.id === infoCard.id)
    ))
    && (!infoCardEquipmentSourceId || Boolean(room.players.find((player) => player.id === room.meId)?.equipmentCards.some((card) => card.id === infoCardEquipmentSourceId)))
  );
  const visibleInfoCard = infoCardSourceAvailable ? infoCard : null;
  const [infoHero, setInfoHero] = useHeroDetailsState();
  const harvestDisplay = room.pendingHarvest ?? room.publicHarvestPool;
  const harvestReadOnlyDuringNegation = Boolean(room.publicHarvestPool && !room.pendingHarvest);
  const harvestPending = Boolean(harvestDisplay);
  const harvestRootEventId = room.publicHarvestPool?.rootEventId
    ?? clientPresentation.bumperHarvestProgress?.rootEventId
    ?? room.presentationSnapshot?.bumperHarvestProgress?.rootEventId
    ?? "";
  const harvestPlacement = useBattlefieldChoicePlacement({
    enabled: harvestPending,
    playerCount: room.players.length,
    placementKey: [room.code, harvestRootEventId, harvestDisplay?.revealEventId ?? "", room.meId].join("\u001f"),
    protectSharedPublicStage: true,
    reserveHarvestFooterFootprint: true,
    stableHarvestTop: true,
  });
  const harvestStageRef = harvestPlacement.ref;
  const harvestStageTop = harvestPlacement.top;
  const harvestStageInsets = harvestPlacement.insets;
  const { cardInfoReturnFocusRef, heroInfoReturnFocusRef } = useCardDetailsReturnFocusRefs();
  const { closeCardDetails, closePrivateHandDetails } = useCardDetailsCloseCallbacks({
    cardInfoReturnFocusRef,
    setInfoCardEquipmentSourceId,
    setInfoCardSourceIdentity,
    setInfoCard,
  });
  const ordinaryPlayDraftScope = useMemo(() => ({
    roomCode: room.code,
    viewerId: room.meId,
    actionRevision: room.actionRevision ?? "",
    turnSeat: room.turnSeat,
    phase: room.phase,
    actorId: room.currentAction?.actorId ?? null,
    actionKind: room.currentAction?.kind ?? "none",
  }), [room.actionRevision, room.code, room.currentAction?.actorId, room.currentAction?.kind, room.meId, room.phase, room.turnSeat]);
  const ordinaryPlayDraftHandCardIds = useMemo(() => room.myHand.map((card) => card.id), [room.myHand]);
  let ordinaryPlayDraftTargetLifecycleInput: OrdinaryPlayDraftTargetLifecycleInput | null = null;
  const ordinaryPlayDraft = useOrdinaryPlayDraft({
    scope: ordinaryPlayDraftScope,
    handCardIds: ordinaryPlayDraftHandCardIds,
    currentActionOwnedByViewer: Boolean(room.currentAction?.actorId === room.meId && room.isMyAction && room.currentAction.kind !== "none"),
    privateHandDetailsOpen: infoCardContext === "private-hand",
    closePrivateHandDetails,
    getTargetLifecycleInput: () => ordinaryPlayDraftTargetLifecycleInput,
  });
  const {
    selected,
    setSelected,
    inspectOnlyHandCardId,
    setInspectOnlyHandCardId,
    wushengMode,
    setWushengMode,
    longdanMode,
    setLongdanMode,
    targetIds,
    setTargetIds,
    borrowedSwordTargetId,
    setBorrowedSwordTargetId,
    localPlayTargetNotice,
    setLocalPlayTargetNotice,
    serpentMode,
    setSerpentMode,
    serpentSelected,
    setSerpentSelected,
  } = ordinaryPlayDraft;
  const target = targetIds[0] ?? "";
  const deckReorderCardIds = room.currentAction?.kind === "deck_reorder"
    ? room.currentAction.deckReorder?.cards ?? null
    : null;
  const openCardDetails = useOpenCardDetailsCallback({
    roomCode: room.code,
    viewerId: room.meId,
    actionRevision: room.actionRevision ?? null,
    currentActionIdentity: room.currentAction,
    isMyAction: room.isMyAction,
    deckReorderAuthorized: infoCardDeckReorderSourceActive,
    deckReorderCardIds,
    infoCard,
    infoCardContext,
    infoCardSourceAvailable,
    cardInfoReturnFocusRef,
    heroInfoReturnFocusRef,
    setInfoCardEquipmentSourceId,
    setInfoCardSourceIdentity,
    setInfoCardContext,
    setInfoHero,
    setInfoCard,
    closeCardDetails,
  });
  const { closeHeroDetails, openHeroDetails } = useHeroDetailsCallbacks({
    heroInfoReturnFocusRef,
    cardInfoReturnFocusRef,
    infoHero,
    setInfoHero,
    setInfoCardEquipmentSourceId,
    setInfoCardSourceIdentity,
    setInfoCard,
  });
  const {
    opponentInspectionReturnFocusRef,
    openOpponentInspection,
    closeOpponentInspection,
    toggleOpponentInspection,
  } = useOpponentInspectionCallbacks({ expandedOpponentId, setExpandedOpponentId });
  const nestedInspectorCardDetailDismissRef = useNestedInspectorCardDetailDismissRef();
  const [submittedTargetPreview, setSubmittedTargetPreview] = useState<LocalTargetPreviewSubmission | null>(null);
  const { automaticResponseTimeout, automaticRescueSkip } = useAutomaticResponseTimeoutRefs();
  const [turnNotice, setTurnNotice] = useState(""); const onActionRef = useRef(onAction);
  const [privateDrawPresentation, setPrivateDrawPresentation] = usePrivateDrawPresentationState(room.meId);
  const normalDrawPresentation = privateDrawPresentation.normalDraw?.instance === sessionInstance
    ? privateDrawPresentation.normalDraw : null;
  const [privateStealViewerSwitchPending, setPrivateStealViewerSwitchPending] = useState(false);
  const activePrivateStealParticipantResult = room.privateStealParticipantResult?.viewerId === room.meId
    ? room.privateStealParticipantResult
    : null;
  const privateStealTransferId = activePrivateStealParticipantResult?.role === "TAKER" ? activePrivateStealParticipantResult.transferId : null;
  const privateHandEvents = useMemo(() => privateHandTimelineEvents(room.timeline).filter((event) => !privateStealTransferId || event.id !== privateStealTransferId), [privateStealTransferId, room.timeline]);
  const knownHandCards = useKnownPrivateHandCards({
    roomCode: room.code,
    viewerId: room.meId,
    instance: sessionInstance,
    hand: room.myHand,
    privateHandEvents,
    serverNow: room.serverNow,
    readProofClock: readPrivateProofClock,
  });
  const {
    arrivals: privateHandArrivalReceipts,
    admit: admitPrivateHandArrivalReceipts,
    markVisible: markPrivateHandArrivalVisible,
    retireTransfers: retirePrivateHandArrivalTransfers,
  } = usePrivateHandArrivalAdapter({
    roomCode: room.code,
    viewerId: room.meId,
    instance: sessionInstance,
    hand: room.myHand,
    privateHandEvents,
    serverNow: room.serverNow,
    readProofClock: readPrivateProofClock,
    proofClockRevision: clockSample,
    holdMs: UI_TIMING.privateDraw,
  });
  const privateDrawArrivals = useMemo(() => privateHandArrivalReceipts.filter((receipt) =>
    !(activePrivateStealParticipantResult?.role === "TAKER" && receipt.cardId === activePrivateStealParticipantResult.physicalCardId)),
  [activePrivateStealParticipantResult, privateHandArrivalReceipts]);
  const privateDrawCards = useMemo(() => privateStealViewerSwitchPending || privateDrawPresentation.playerId !== room.meId
    ? []
    : privateDrawArrivals.map((receipt) => receipt.card),
  [privateDrawArrivals, privateDrawPresentation.playerId, privateStealViewerSwitchPending, room.meId]);
  const { eventQueue, setEventQueue, activeEvent, setActiveEvent } = usePublicEventQueueState();
  const seenEvents = useRef(new Set((room.timeline ?? []).map((event) => event.id)));
  const [publicDrawJourneyCandidate, setPublicDrawJourneyCandidate] = useState<PublicDrawJourney | null>(null);
  const activePublicDrawJourneyKey = useRef("");
  const clearPublicDrawJourney = useCallback((expected: PublicDrawJourney) => {
    setPublicDrawJourneyCandidate((current) => samePublicDrawJourneyIdentity(current, expected) ? null : current);
  }, []);
  useEffect(() => {
    if (!publicDrawJourneyCandidate) {
      activePublicDrawJourneyKey.current = "";
      return;
    }
    const candidate = publicDrawJourneyCandidate;
    const key = JSON.stringify([candidate.scope.roomCode, candidate.scope.viewerId,
      candidate.scope.sessionEpoch, candidate.scope.turnEpoch, candidate.eventId, candidate.rootEventId,
      candidate.recipientId, candidate.order, candidate.amount, candidate.kind]);
    const currentTurnEpoch = room.publicPresentationTurn?.epoch;
    if (candidate.scope.roomCode !== room.code || candidate.scope.viewerId !== room.meId
      || candidate.scope.sessionEpoch !== sessionEpoch || candidate.scope.turnEpoch !== currentTurnEpoch) {
      activePublicDrawJourneyKey.current = "";
      clearPublicDrawJourney(candidate);
      return;
    }
    if (activeEvent?.id === candidate.eventId) {
      activePublicDrawJourneyKey.current = key;
      return;
    }
    if (activePublicDrawJourneyKey.current === key || !eventQueue.some((event) => event.id === candidate.eventId)) {
      activePublicDrawJourneyKey.current = "";
      clearPublicDrawJourney(candidate);
    }
  }, [activeEvent?.id, clearPublicDrawJourney, eventQueue, publicDrawJourneyCandidate,
    room.code, room.meId, room.publicPresentationTurn?.epoch, sessionEpoch]);
  const { queuedPublicH4Facts, setQueuedPublicH4Facts } = useQueuedPublicH4FactsState();
  const queuedPublicH4RoomCode = useRef(room.code);
  const effectNoticeScope = useRef(JSON.stringify([room.code, room.meId]));
  const pendingGroupSettlementEventIds = useRef(new Set<string>());
  const seenDiaoChanNoticeEventIds = useRef(new Set((room.presentationSnapshot?.diaoChanSkillNotices ?? []).map((notice) => notice.eventId)));
  const [activeSkillEffectSettlement, setActiveSkillEffectSettlement] = useState<{ eventId: string; exiting: boolean } | null>(null);
  const {
    activeDismantleSettlement,
    setActiveDismantleSettlement,
    retiredDismantleSettlementIds,
    activeStealSettlement,
    setActiveStealSettlement,
    setActiveDismantleSettlementRef,
    setActiveStealSettlementRef,
  } = useTargetCardSettlementState();
  const [activeAttackHitSettlement, setActiveAttackHitSettlement] = useAttackHitSettlementState();
  const [activeGroupSettlement, setActiveGroupSettlement] = useGroupSettlementState();
  const setActiveGroupSettlementRef = useRef(setActiveGroupSettlement);
  const [activeBumperHarvestSettlement, setActiveBumperHarvestSettlement] = useHarvestSettlementState();
  const setActiveBumperHarvestSettlementRef = useRef(setActiveBumperHarvestSettlement);
  const {
    activeAttackDodgeSettlement,
    setActiveAttackDodgeSettlement,
    attackDodgeSettlementCapturedEventIds,
    attackDodgeSettlementCapturedEventIdsSnapshot,
    setAttackDodgeSettlementCapturedEventIdsSnapshot,
    attackDodgeSettlementRetirementLoggedEventIds,
  } = useAttackDodgeSettlementState();
  const retiredAttackDodgeComposition = useRef<RetiredAttackDodgeComposition>({
    roomCode: room.code, instance: sessionInstance, sessionEpoch, eventIds: new Set(), cardIds: new Set(),
  });
  const publishRetiredAttackDodgeComposition = useCallback((composition: RetiredAttackDodgeComposition) => {
    if (composition.roomCode === room.code && (composition.instance ?? null) === sessionInstance
      && (composition.sessionEpoch ?? 0) === sessionEpoch) {
      retiredAttackDodgeComposition.current = composition;
    }
  }, [room.code, sessionEpoch, sessionInstance]);
  const retiredAttackDodgeStorageRaw = useSyncExternalStore(
    useCallback((listener) => subscribeRetiredAttackDodgeComposition(room.code, listener, sessionInstance), [room.code, sessionInstance]),
    useCallback(() => retiredAttackDodgeCompositionStorageSnapshot(room.code, sessionInstance), [room.code, sessionInstance]),
    retiredAttackDodgeCompositionServerSnapshot,
  );
  const persistedAttackDodgeComposition = useMemo(
    () => parseRetiredAttackDodgeCompositionSnapshot(retiredAttackDodgeStorageRaw, room.code, sessionInstance),
    [retiredAttackDodgeStorageRaw, room.code, sessionInstance],
  );
  const persistedRetiredAttackDodgeEvents = useMemo(() => new Set(persistedAttackDodgeComposition.eventIds), [persistedAttackDodgeComposition]);
  const recordAttackHitSettlementRetirement = useCallback((hold: AttackHitSettlementHoldIdentity) => {
    if (hold.instance != null) {
      const current = roomSessionStore.getPairedSnapshot().sessionView;
      if (current.instance !== hold.instance || current.epoch !== hold.sessionEpoch) return;
    }
    const retired = persistAttackHitSettlementRetirement(hold);
    const current = retiredAttackDodgeComposition.current;
    const prior = current.roomCode === hold.roomCode && (current.instance ?? null) === (hold.instance ?? null)
      && (current.sessionEpoch ?? 0) === (hold.sessionEpoch ?? 0)
      ? current
      : { roomCode: hold.roomCode, instance: hold.instance, sessionEpoch: hold.sessionEpoch, eventIds: new Set<string>(), cardIds: new Set<string>() };
    retired.eventIds.forEach((eventId) => prior.eventIds.add(eventId));
    retired.cardIds.forEach((cardId) => prior.cardIds.add(cardId));
    publishRetiredAttackDodgeComposition(prior);
  }, [publishRetiredAttackDodgeComposition, roomSessionStore]);
  const [activePublicNegationRead, setActivePublicNegationReadRef] = useNegationReadState();
  // Events already present when the screen mounts have no new animation to
  // wait for. New event IDs enter this set only after their presentation ends.
  const { presentedEventIds, setPresentedEventIds } = usePresentedPublicEventIdsState(room.timeline ?? []);
  const startedPublicHandRevealKeys = useRef(new Set<string>());
  const claimPublicHandRevealStart = useCallback((transition: PublicHandRevealTransitionRoute) => {
    const key = `${transition.scope.roomCode}\u001f${transition.eventId}\u001f${transition.physicalCardId}`;
    if (startedPublicHandRevealKeys.current.has(key)) return false;
    startedPublicHandRevealKeys.current.add(key);
    if (startedPublicHandRevealKeys.current.size > 500) {
      const oldest = startedPublicHandRevealKeys.current.values().next().value;
      if (oldest) startedPublicHandRevealKeys.current.delete(oldest);
    }
    return true;
  }, []);
  // The centre-to-seat card journey has its own lifecycle. The announcement
  // queue may finish its read before the authoritative response projection is
  // ready; that must not make the committed card look stale.
  const [publicCardJourneySeen, setPublicCardJourneySeen] = useState<{ roomCode: string; eventIds: Set<string> }>(() => ({
    roomCode: room.code,
    eventIds: new Set((room.timeline ?? []).map((event) => event.id)),
  }));
  const [completedPublicCardReveals, setCompletedPublicCardReveals] = useState<PublicCardRevealCompletion[]>([]);
  const publicCardRevealContextRef = useRef<{
    roomCode: string;
    viewerId: string;
    timeline: readonly GameEvent[];
    replacementReveal: { eventId: string; physicalCardId: string } | null;
  }>({ roomCode: room.code, viewerId: room.meId, timeline: room.timeline, replacementReveal: null });
  const [retiredProdigalHealerFrame, setRetiredProdigalHealerFrame] = useState<{
    roomCode: string;
    viewerId: string;
    eventIds: Set<string>;
  }>(() => ({ roomCode: room.code, viewerId: room.meId, eventIds: new Set((room.timeline ?? []).map((event) => event.id)) }));
  if (retiredProdigalHealerFrame.roomCode !== room.code || retiredProdigalHealerFrame.viewerId !== room.meId) {
    setRetiredProdigalHealerFrame({ roomCode: room.code, viewerId: room.meId, eventIds: new Set((room.timeline ?? []).map((event) => event.id)) });
  }
  const retiredProdigalHealerFrameEventIds = retiredProdigalHealerFrame.roomCode === room.code
    && retiredProdigalHealerFrame.viewerId === room.meId
    ? retiredProdigalHealerFrame.eventIds
    : new Set((room.timeline ?? []).map((event) => event.id));
  const markProdigalHealerFrameRead = useCallback((eventId: string) => {
    setRetiredProdigalHealerFrame((current) => {
      const inScope = current.roomCode === room.code && current.viewerId === room.meId;
      const eventIds = inScope ? current.eventIds : new Set((room.timeline ?? []).map((event) => event.id));
      if (inScope && eventIds.has(eventId)) return current;
      return { roomCode: room.code, viewerId: room.meId, eventIds: new Set([...eventIds, eventId]) };
    });
  }, [room.code, room.meId, room.timeline]);
  const markPublicCardJourneyEventParked = useCallback((eventId: string) => {
    presentationTransitionStore.acknowledgeAttackDodgeEvent(presentationTransitionScope, eventId);
    setPublicCardJourneySeen((current) => {
      const seen = current.roomCode === room.code
        ? current.eventIds
        : new Set((room.timeline ?? []).map((event) => event.id));
      if (current.roomCode === room.code && seen.has(eventId)) return current;
      return { roomCode: room.code, eventIds: new Set([...seen, eventId]) };
    });
  }, [presentationTransitionScope, presentationTransitionStore, room.code, room.timeline]);
  const markPublicCardJourneyRevealCompleted = useCallback((sourceEventId: string, physicalCardId: string) => {
    completePublicCardRevealAndRetireReplacement({
      context: publicCardRevealContextRef.current,
      sourceEventId,
      physicalCardId,
      setCompletedPublicCardReveals,
      setQueuedPublicH4Facts,
      setPresentedEventIds,
      setActiveEvent,
      setEventQueue,
    });
    // Queue setters are stable native useState dispatches returned by the lifecycle hook; preserve the original callback dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [publicCardJourneyOwnership, setPublicCardJourneyOwnership] = useState<{
    roomCode: string;
    viewerId: string;
    actionKey: string;
    scopeGeneration: string;
    ready: boolean;
    eventIds: Set<string>;
    cardIds: Set<string>;
  }>({ roomCode: "", viewerId: "", actionKey: "", scopeGeneration: "", ready: false, eventIds: new Set(), cardIds: new Set() });
  const publicCardOwnershipViewerRef = useRef({ roomCode: room.code, viewerId: room.meId });
  publicCardOwnershipViewerRef.current = { roomCode: room.code, viewerId: room.meId };
  const expectedPublicCardOwnershipRef = useRef({ roomCode: "", viewerId: "", actionKey: "", scopeGeneration: "" });
  const reportPublicCardJourneyOwnership = useCallback((
    ownerRoomCode: string,
    actionKey: string,
    viewerId: string,
    scopeGeneration: string,
    ready: boolean,
    cards: readonly { eventId: string; cardIds: readonly string[] }[],
  ) => {
    const currentViewer = publicCardOwnershipViewerRef.current;
    if (ownerRoomCode !== currentViewer.roomCode || viewerId !== currentViewer.viewerId) return;
    const expected = expectedPublicCardOwnershipRef.current;
    if (ready && (expected.roomCode !== ownerRoomCode || expected.viewerId !== viewerId
      || expected.actionKey !== actionKey || expected.scopeGeneration !== scopeGeneration)) return;
    const eventIds = new Set(cards.map(({ eventId }) => eventId));
    const cardIds = new Set(cards.flatMap(({ cardIds: ids }) => ids));
    setPublicCardJourneyOwnership((current) => {
      const matches = current.roomCode === ownerRoomCode && current.actionKey === actionKey
        && current.scopeGeneration === scopeGeneration;
      if (!ready && !canClearPublicJourneyOwnership(current, {
        roomCode: ownerRoomCode,
        viewerId,
        actionKey,
        scopeGeneration,
      })) return current;
      const sameSet = (left: Set<string>, right: Set<string>) => left.size === right.size && [...left].every((value) => right.has(value));
      if (matches && current.viewerId === viewerId && current.ready === ready
        && sameSet(current.eventIds, eventIds) && sameSet(current.cardIds, cardIds)) return current;
      return { roomCode: ownerRoomCode, viewerId, actionKey, scopeGeneration, ready, eventIds, cardIds };
    });
  }, []);
  if (publicCardJourneySeen.roomCode !== room.code) {
    setPublicCardJourneySeen({ roomCode: room.code, eventIds: new Set((room.timeline ?? []).map((event) => event.id)) });
  }
  const publicCardJourneySeenEventIds = publicCardJourneySeen.roomCode === room.code
    ? publicCardJourneySeen.eventIds
    : new Set((room.timeline ?? []).map((event) => event.id));
  // Bounds public selfTargetActions to the live resolution window; this state
  // is not a physical-card renderer or a second ownership path.
  const {
    selfTargetWindowEvents, setSelfTargetWindowEvents, selfTargetWindowClosing, setSelfTargetWindowClosing,
    selfTargetWindowStartId, setSelfTargetWindowStartId, selfTargetWindowRevision,
    processedTimelineKey, setProcessedTimelineKey,
  } = usePublicSelfTargetWindowState(initialSelfTargetWindow, room.timeline);
  const card = room.myHand.find((item) => item.id === selected); const current = room.players.find((player) => player.seat === room.turnSeat); const me = room.players.find((player) => player.id === room.meId); const localHero = heroDefinition(me?.hero); const targetPlayer = room.players.find((player) => player.id === target); const pendingTargetPlayer = room.players.find((player) => player.id === room.pendingTargetCard?.targetId); const pickerTarget = pendingTargetPlayer ?? targetPlayer;
  const excessCards = Math.max(0, room.myHand.length - (me?.hp ?? 0));
  const discardContext = useMemo(() => ordinaryDiscardDraftContext(room, sessionEpoch, sessionInstance), [room, sessionEpoch, sessionInstance]);
  const discardScopeKey = discardContext?.scopeKey ?? null;
  const discardSelected = discardDraft.scopeKey === discardScopeKey
    ? reconcileOrdinaryDiscardSelection(discardDraft.ids, discardContext) : [];
  useLayoutEffect(() => {
    setDiscardDraft((previous) => {
      if (previous.scopeKey !== discardScopeKey) return { scopeKey: discardScopeKey, ids: [] };
      const ids = reconcileOrdinaryDiscardSelection(previous.ids, discardContext);
      return ids.length === previous.ids.length && ids.every((id, index) => id === previous.ids[index])
        ? previous : { scopeKey: discardScopeKey, ids };
    });
  }, [discardContext, discardScopeKey]);
  const currentDiscardContext = () => {
    const { room: latest, sessionView } = roomSessionStore.getPairedSnapshot();
    if (!sessionView.active || sessionView.roomCode !== room.code || sessionView.viewerId !== room.meId
      || sessionView.epoch !== sessionEpoch || sessionView.instance !== sessionInstance) return null;
    const current = ordinaryDiscardDraftContext(latest, sessionView.epoch, sessionView.instance);
    return current?.scopeKey === discardScopeKey ? current : null;
  };
  const toggleDiscardCard = (id: string) => {
    const current = currentDiscardContext();
    if (!current?.handIds.has(id)) return;
    setDiscardDraft((previous) => {
      if (previous.scopeKey !== current.scopeKey) return previous;
      const ids = reconcileOrdinaryDiscardSelection(previous.ids, current);
      return { scopeKey: current.scopeKey, ids: toggleOrderedSelection(ids, id, current.required) };
    });
  };
  const submitDiscard = () => {
    const current = currentDiscardContext();
    if (busy || !ordinaryDiscardSelectionComplete(discardSelected, current)) return;
    void onAction("discard_cards", { cardIds: discardSelected });
  };
  // Zone-transition presenters index the server-ordered player snapshot.
  // Keep that contract separate from the seat-sorted mobile projection below.
  const myTableIndex = Math.max(0, room.players.findIndex((player) => player.id === room.meId));
  const seatRelativeIndices = useMemo(() => {
    const seatRing = [...room.players].sort((left, right) => left.seat - right.seat || left.id.localeCompare(right.id));
    const viewerRingIndex = seatRing.findIndex((player) => player.id === room.meId);
    return new Map(seatRing.map((player, index) => [player.id, (index - viewerRingIndex + seatRing.length) % seatRing.length]));
  }, [room.meId, room.players]);
  const mobileSeatRingEnabled = isMobileSeatRingEnabled(isPhoneViewport, room.players.length);
  const mobileSeatTopology = mobileSeatRingTopology(room.players.length, mobileSeatRingMetrics.topCapacity, mobileSeatRingEnabled);
  const mobileSeatTopCount = mobileSeatTopology.topCapacity;
  const mobileSeatRenderedTopCount = mobileSeatTopology.renderedTopCount;
  const mobileSideSeatCount = mobileSeatTopology.sideSeatCount;
  const mobileSideRowCount = mobileSeatTopology.sideRowCount;
  const mobileSeatRingLayoutStyle: CSSProperties | undefined = mobileSeatRingEnabled ? {
    "--mobile-seat-width": mobileSeatRingMetrics.seatWidth + "px",
    "--mobile-seat-height": mobileSeatRingMetrics.seatHeight + "px",
    "--mobile-seat-gap": mobileSeatRingMetrics.gap + "px",
    "--mobile-seat-top-inset": mobileSeatRingMetrics.boardTopInset + "px",
    "--mobile-seat-row-start-height": (mobileSeatRingMetrics.seatHeight + mobileSeatRingMetrics.gap) + "px",
    "--mobile-seat-top-band-height": (mobileSeatRingMetrics.boardTopInset + mobileSeatRingMetrics.seatHeight + mobileSeatRingMetrics.gap) + "px",
    "--mobile-seat-grid-rows": mobileSideRowCount > 0
      ? `${mobileSeatRenderedTopCount > 0 ? "var(--mobile-seat-height) " : ""}repeat(${mobileSideRowCount}, max-content)`
      : "none",
  } as CSSProperties : undefined;
  const playerBoardStyle: CSSProperties | undefined = mobileSeatRingEnabled ? {
    "--seat-row-count": String(mobileSideRowCount),
    ...mobileSeatRingLayoutStyle,
  } as CSSProperties : undefined;
  const isPlayPhaseForDisplay = room.phase?.startsWith("play") === true && room.status === "playing";
  const ordinaryTurnActionAuthorized = (action: OrdinaryTurnAction) => isOrdinaryTurnActionAuthorized({
    status: currentDecision?.status ?? "finished",
    phase: currentDecision?.phase ?? null,
    isMyTurn: currentDecision?.isMyTurn ?? false,
    isMyAction: currentDecision?.isMyAction ?? false,
    viewerId: currentDecision?.meId ?? "",
    currentAction: currentDecision?.currentAction ?? null,
  }, action);
  const ordinaryTurnPlayAuthorized = ordinaryTurnActionAuthorized("play_card");
  const ordinaryTurnSerpentAuthorized = ordinaryTurnActionAuthorized("serpent_spear_attack");
  const ordinaryTurnEndAuthorized = ordinaryTurnActionAuthorized("end_turn");
  const ordinaryTurnCardActionAuthorized = serpentMode ? ordinaryTurnSerpentAuthorized : ordinaryTurnPlayAuthorized;
  const ordinaryTurnActionSurfaceAuthorized = ordinaryTurnCardActionAuthorized || ordinaryTurnEndAuthorized;
  const harvestActionRevision = room.actionRevision ?? "";
  const hasAvailableHarvestChoice = Boolean(room.pendingHarvest?.availableIds.some((availableId) =>
    room.pendingHarvest?.revealed.some((choice) => choice.id === availableId)));
  // CurrentAction is the server-owned permission for this viewer. Decorative
  // timeline animation must not hide an already-authorized Harvest decision.
  const canChooseHarvest = Boolean(room.phase === "response"
    && room.pendingHarvest
    && !room.pendingHarvest.complete
    && room.pendingHarvest.actorId === room.meId
    && room.isMyAction
    && room.currentAction?.kind === "harvest"
    && room.currentAction.actorId === room.pendingHarvest.actorId
    && canUseAction(room.currentAction, "choose_harvest")
    && harvestActionRevision.length > 0
    && hasAvailableHarvestChoice);
  useEffect(() => {
    const previous = harvestLocalIdentityRef.current;
    if (previous.roomCode === room.code && previous.viewerId === room.meId) return;
    harvestLocalIdentityRef.current = { roomCode: room.code, viewerId: room.meId };
    setHarvestDraft(null);
    setHarvestSubmitting(null);
  }, [room.code, room.meId]);
  const canChooseTargetCard = room.phase === "response" && Boolean(room.pendingTargetCard) && room.isMyAction;
  const canChooseBorrowedSword = room.phase === "response" && room.isMyAction && room.pendingBorrowedSword?.stage === "choose_target"
    && room.currentAction?.kind === "borrowed_sword" && room.currentAction.actorId === room.meId
    && canUseAction(room.currentAction, "choose_borrowed_sword_target");
  const borrowedSwordForcedChoiceActive = Boolean(room.phase === "response" && room.isMyAction
    && room.pendingBorrowedSword?.stage === "force_attack"
    && room.pendingBorrowedSword.holderId === room.meId
    && room.currentAction?.kind === "response" && room.currentAction.actorId === room.meId
    && room.currentAction.requirement === "attack");
  const pendingBorrowedSwordEligibleTargetIds = room.pendingBorrowedSword?.eligibleTargetIds;
  const borrowedSwordEligibleTargetIds = useMemo(() => pendingBorrowedSwordEligibleTargetIds ?? [], [pendingBorrowedSwordEligibleTargetIds]);
  // `currentAction` is the server's canonical response discriminator and
  // capability list. Legacy pending fields below only supply presentation
  // detail while the API migrates away from its compatibility projection.
  const responseType = room.isMyAction && !room.pendingHarvest && !room.pendingTargetCard && !canChooseBorrowedSword && room.currentAction?.kind !== "deck_reorder" && (room.phase === "response" || room.phase === "dying" && room.currentAction?.requirement)
    ? room.currentAction?.kind ?? null
    : null;
  const invalidResponseState = room.phase === "response" && room.isMyAction && room.currentAction?.kind !== "deck_reorder" && !room.pendingHarvest && !room.pendingTargetCard && !canChooseBorrowedSword && !responseType;
  // Canonical rooms project `response`; retain the legacy discriminators while
  // old saved rooms and compatibility tests are still supported. A trigger is
  // deliberately separate: it is not a semantic Attack/Dodge/Negation reply.
  // Basic Dying actions use give_peach/skip_rescue, not the ordinary respond
  // capability. Keep them on the rescue console so the exact server actions
  // remain visible and local Peach selection cannot become a fake response.
  const canRespond = responseType !== null && responseType !== "trigger" && responseType !== "dying";
  // Canonical trigger decisions render exclusively from currentAction. Legacy
  // pending projections are retained only so an old saved room can be read.
  // Canonical damage reactions are ordinary trigger decisions. The retained
  // legacy projection is presentation-only and never selects controls.
  const triggerResponse = room.currentAction?.kind === "trigger" && room.isMyAction;
  const responseTimerActive = canRespond && room.phase !== "dying" || triggerResponse;
  const semanticResponseOptions = room.currentAction?.options ?? [];
  const sharedNegationWindow = Boolean(room.currentAction?.negationWindowId);
  const genericResponse = canUseAction(room.currentAction, "respond");
  // CurrentAction opens time-sensitive responses independently of the visual
  // read barrier. The action kind and legal action list are server-authored;
  // this only prevents a still-revealing public card from hiding an already
  // authorized decision. Keep card selection narrower than decline so a
  // decline-only response never makes unrelated Hand cards selectable.
  const responseDecisionReady = Boolean(
    !sharedWindowExpired && (
    canRespond && (canUseAction(room.currentAction, "respond") || canUseAction(room.currentAction, "decline_response"))
    || triggerResponse && (canUseAction(room.currentAction, "trigger") || canUseAction(room.currentAction, "decline_trigger"))),
  );
  const responseCardSelectionReady = Boolean(
    !sharedWindowExpired && (canRespond && canUseAction(room.currentAction, "respond")
    || triggerResponse && canUseAction(room.currentAction, "trigger")),
  );
  const actionRevision = room.actionRevision;
  const draftAction = room.currentAction;
  const isCurrentRoomDecision = useCallback(() => {
    const current = actionClock?.getRoom();
    const action = current?.currentAction;
    const generation = actionClock?.read()?.generation;
    return Boolean(current && actionRevision && current.actionRevision === actionRevision
      && (generation === undefined || generation === clockGeneration)
      && action?.actorId === draftAction?.actorId && action?.kind === draftAction?.kind
      && action?.deadline === draftAction?.deadline
      && action?.sharedWindow?.windowId === draftAction?.sharedWindow?.windowId
      && action?.negationWindowId === draftAction?.negationWindowId);
  }, [actionClock, actionRevision, clockGeneration, draftAction]);
  const responseDeadline = room.currentAction?.deadline ?? room.pendingNegation?.deadline ?? room.pendingGreenDragon?.deadline ?? room.pendingRockCleaving?.deadline ?? room.pendingDuel?.deadline ?? room.pendingAttack?.deadline ?? 0;
  const responseDraft = useResponseDraft({
    scope: {
      ...ordinaryPlayDraftScope,
      responseRequirement: room.currentAction?.requirement ?? null,
      windowIdentity: [room.currentAction?.negationWindowId ?? "", room.currentAction?.sharedWindow?.windowId ?? "", sharedWindowIdentity].join("|"),
    },
    currentAction: room.currentAction,
    semanticOptions: semanticResponseOptions,
    triggerOptions: room.currentAction?.triggerOptions ?? [],
    busy,
    responseDecisionReady,
    genericResponse,
    expired: sharedWindowExpired,
    deadline: actionClock ? room.currentAction?.deadline ?? 0 : responseDeadline,
    readDeadlineTime: actionClock ? readDeadlineTime : undefined,
    isCurrentRoomDecision: actionClock ? isCurrentRoomDecision : undefined,
    viewerPresent: Boolean(me),
    handCardIds: ordinaryPlayDraftHandCardIds,
    sharedDraft: ordinaryPlayDraft,
    onAction,
    preparePresentation: ({ provider, selectedCardIds, privateSharedWindow }) => {
      if (!me) return;
      const materials = selectedCardIds.map((id) => room.myHand.find((item) => item.id === id)).filter((item): item is Card => Boolean(item));
      if (materials.length !== selectedCardIds.length) return;
      const responseTarget = borrowedSwordForcedChoiceActive
        ? room.players.find((player) => player.id === room.pendingBorrowedSword?.targetId)?.name ?? me.name
        : room.pendingDying
        ? room.players.find((player) => player.id === room.pendingDying?.targetId)?.name ?? me.name
        : room.pendingDuel
          ? room.players.find((player) => player.id === room.pendingDuel?.opponentId)?.name ?? me.name
          : me.name;
      const optimisticEvent: GameEvent | null = materials.length === 1
        ? { id: `optimistic-response-${provider.providerId}-${materials[0].id}`, type: "card", player: me.name, target: responseTarget, card: materials[0], action: "play", ...(provider.playedAs ? { playedAs: provider.playedAs } : {}) }
        : materials.length > 1
          ? { id: `optimistic-response-${provider.providerId}-${materials.map((item) => item.id).join("-")}`, type: "cards", player: me.name, target: responseTarget, cards: materials, action: "play" }
          : null;
      // A Negation submitted during the shared window is still a private intent.
      // Only the server-selected winner may create a public card presentation.
      const presentImmediately = Boolean(optimisticEvent && !privateSharedWindow && !borrowedSwordForcedChoiceActive
        && !optimisticPlay && !activeEvent && eventQueue.length === 0);
      if (!presentImmediately || !optimisticEvent) return;
      selfTargetWindowRevision.current += 1;
      materials.forEach((item) => optimisticallyPresentedCards.current.add(item.id));
      setSelfTargetWindowClosing(false);
      setSelfTargetWindowEvents((events) => appendUniqueEvents(events, [optimisticEvent]));
      setOptimisticPlay(optimisticEvent);
      return () => {
        materials.forEach((item) => optimisticallyPresentedCards.current.delete(item.id));
        setOptimisticPlay((current) => current?.id === optimisticEvent.id ? null : current);
        setSelfTargetWindowEvents((events) => events.filter((event) => event.id !== optimisticEvent.id));
      };
    },
  });
  responseProviderClearRef.current = responseDraft.clearProvider;
  const {
    responseProviderId,
    selectedResponseProvider,
    responseSelection,
    responseSelectionUsesCards,
    responseSelectionMax,
    responseSelectedCardIds,
    responseSelectionComplete,
  } = responseDraft;
  const triggerOptions = room.currentAction?.triggerOptions ?? [];
  const privateDistribution = room.currentAction?.kind === "card_distribution" && room.isMyAction ? room.currentAction.distribution ?? null : null;
  const privateDeckReorder = room.currentAction?.kind === "deck_reorder" && room.isMyAction ? room.currentAction.deckReorder ?? null : null;
  const heroSkillEffectIds = new Set(Object.values(HERO_SKILL_EFFECT_IDS[me?.hero ?? ""] ?? {}).flat());
  const activeSkillOptions = (room.currentAction?.kind === "turn" || room.currentAction?.kind === "trigger") && room.isMyAction
    ? triggerOptions.filter((option) => heroSkillEffectIds.has(option.effectId) && option.selection?.type !== "choice")
    : [];
  const canActivateDaqiaoDeflection = Boolean(
    me?.hero === "daqiao"
    && room.currentAction?.kind === "trigger"
    && room.currentAction.triggerEvent === "attack_targeted"
    && room.currentAction.actorId === room.meId
    && room.isMyAction
    && canUseAction(room.currentAction, "trigger")
    && activeSkillOptions.some((option) => option.effectId === "daqiao_deflection"),
  );
  const canActivateDaqiaoDeflectionDuringTimerStart = canActivateDaqiaoDeflection && busyAction === "start_response_timer";
  // Arming the authoritative response timer can briefly set busy. Deflection
  // only begins a local selection here; cost, target and submission remain
  // guarded by CurrentAction and its server-projected option.
  const heroTriggerEffectIds = new Set(activeSkillOptions.map((option) => option.effectId).filter((effectId) => heroSkillEffectIds.has(effectId)));
  const activeActionRevision = room.actionRevision ?? "";
  const createLocalPrecommitScope = (kind: PrecommitOwnerKind, ownerId: string) => createPrecommitScopeForAction({
    roomCode: room.code,
    viewerId: room.meId,
    actionRevision: activeActionRevision,
    actionKind: room.currentAction?.kind,
    kind,
    ownerId,
  });
  const activeSkillDraftController = useActiveSkillDraftController({
    roomCode: room.code,
    viewerId: room.meId,
    actionRevision: activeActionRevision,
    phase: room.phase ?? null,
    turnSeat: room.turnSeat,
    isMyAction: room.isMyAction,
    currentAction: room.currentAction,
    options: activeSkillOptions,
  });
  const {
    activeSkillOption,
    activeSkillSelection,
    activeSkillTargetSelection,
    activeSkillScope,
    activeSkillStateIsCurrent,
    activeSkillSelectedCardIds,
    activeSkillTargetIds,
    activeSkillTargetMin,
    activeSkillTargetMax,
    activeSkillSelectedTargetIds,
    activeSkillComplete,
    activeSkillSubmission,
    toggleCard: toggleActiveSkillCardSelection,
  } = activeSkillDraftController;
  // Target selections belong to the projected semantic skill decision, not
  // necessarily to the Play Phase. Draw Phase triggers such as Assault must
  // use the same target controls without making ordinary card targeting
  // available outside Play Phase.
  const activeSkillTargetMode = Boolean(activeSkillOption && activeSkillStateIsCurrent && activeSkillTargetIds.length > 0);
  const fanjianTargetSelectionActive = Boolean(activeSkillTargetMode && activeSkillOption?.effectId === "zhou_yu_fanjian");
  const lustLocalSelectionActive = Boolean(
    activeSkillOption?.effectId === "diao_chan_lust"
    && activeSkillSelection
    && activeSkillStateIsCurrent,
  );
  const lustTargetOrder = lustLocalSelectionActive
    && activeSkillSelectedTargetIds.length === activeSkillTargetMin
    && activeSkillTargetMin === activeSkillTargetMax
    ? (() => {
      const first = room.players.find((player) => player.id === activeSkillSelectedTargetIds[0]);
      const second = room.players.find((player) => player.id === activeSkillSelectedTargetIds[1]);
      return first?.name && second?.name ? { firstId: first.id, firstName: first.name, secondId: second.id, secondName: second.name } : null;
    })()
    : null;
  const daqiaoDeflectionSelectionActive = Boolean(
    activeSkillOption?.effectId === "daqiao_deflection"
    && activeSkillSelection
    && activeSkillStateIsCurrent
    && room.currentAction?.kind === "trigger"
    && room.currentAction.triggerEvent === "attack_targeted",
  );
  const daqiaoDeflectionCardCount = daqiaoDeflectionSelectionActive ? activeSkillSelectedCardIds.length : 0;
  const daqiaoDeflectionTargetCount = daqiaoDeflectionSelectionActive ? activeSkillSelectedTargetIds.length : 0;
  const daqiaoDeflectionReady = Boolean(
    daqiaoDeflectionSelectionActive
    && daqiaoDeflectionCardCount === 1
    && daqiaoDeflectionTargetCount === 1
    && canUseAction(room.currentAction, "trigger")
    && !busy,
  );
  const activeEquipmentTransitionRoute = useMemo(() => {
    if (!activeEvent || !isCommittedPublicEquipmentPlay(activeEvent)) return null;
    if (!room.presentationSnapshot) return { kind: "blocked-invalid-proof", reason: "missing-public-fact" } as const;
    return routePublicEquipmentTransition({
      event: activeEvent,
      players: room.players,
      snapshot: room.presentationSnapshot,
      clientView: clientPresentation,
      roomCode: room.code,
      viewerId: room.meId,
      committedPublicFact: queuedPublicH4Facts.get(activeEvent.id),
      retiredTransitionIds: [...presentedEventIds],
    });
  }, [activeEvent, room.players, room.presentationSnapshot, clientPresentation, room.code, room.meId, presentedEventIds, queuedPublicH4Facts]);
  const activeEquipmentZoneTransition = activeEquipmentTransitionRoute?.kind === "zone-transition"
    ? activeEquipmentTransitionRoute
    : null;
  const activeJudgementTransitionRoute = useMemo(() => {
    if (!activeEvent || !isM3JudgementTransitionEvent(activeEvent) || !room.presentationSnapshot) return null;
    return routePublicJudgementTransition({
      event: activeEvent,
      timeline: room.timeline,
      snapshot: room.presentationSnapshot,
      clientView: clientPresentation,
      roomCode: room.code,
      viewerId: room.meId,
      retiredTransitionIds: [...presentedEventIds],
    });
  }, [activeEvent, room.timeline, room.presentationSnapshot, clientPresentation, room.code, room.meId, presentedEventIds]);
  const activeJudgementZoneTransition = activeJudgementTransitionRoute?.kind === "zone-transition"
    ? activeJudgementTransitionRoute
    : null;
  const completedPriorJudgementPlayReveal = activeJudgementZoneTransition
    ? completedPublicCardReveals.find((completion) => publicJudgementTransitionUsesCompletedPriorReveal(activeJudgementZoneTransition, completion)) ?? null
    : null;
  const activeJudgementTransitionCard = activeJudgementZoneTransition
    ? room.timeline.find((event) => event.id === activeJudgementZoneTransition.sourceEventId && event.type === "card")?.card ?? null
    : null;
  const validatedJudgementTransitionSourceEventIds = useMemo(() => new Set(room.timeline.flatMap((event) => {
    if (!isM3JudgementTransitionEvent(event) || !room.presentationSnapshot) return [];
    const route = routePublicJudgementTransition({
      event, timeline: room.timeline, snapshot: room.presentationSnapshot, clientView: clientPresentation,
      roomCode: room.code, viewerId: room.meId,
    });
    const sourceEventId = publicJudgementTransitionSourceEventId(route);
    return sourceEventId ? [sourceEventId] : [];
  })), [room.timeline, room.presentationSnapshot, clientPresentation, room.code, room.meId]);
  const activePublicDiscardTransition = useMemo(() => {
    if (!activeEvent) return null;
    return routePublicDiscardTransition({
      event: activeEvent as PublicDiscardTimelineEvent,
      timeline: room.timeline as readonly PublicDiscardTimelineEvent[],
      roomCode: room.code,
      viewerId: room.meId,
      retiredTransitionIds: [...presentedEventIds],
    });
  }, [activeEvent, room.timeline, room.code, room.meId, presentedEventIds]);
  const canonicalPublicDiscardFacts = useMemo(() => uniquePublicH4Facts([
    ...(room.presentationSnapshot?.publicEventFacts ?? []),
    ...(room.presentationSnapshot?.retainedPublicEventFacts ?? []),
  ]), [room.presentationSnapshot?.publicEventFacts, room.presentationSnapshot?.retainedPublicEventFacts]);
  const canonicalPublicDiscardSettlements = useMemo(() => normalizePublicDiscardSettlements({
    timeline: room.timeline as Parameters<typeof normalizePublicDiscardSettlements>[0]["timeline"],
    publicCardEffects: room.presentationSnapshot?.publicCardEffects ?? [],
    dismantleSettlements,
    publicEventFacts: canonicalPublicDiscardFacts,
  }), [room.timeline, room.presentationSnapshot?.publicCardEffects, canonicalPublicDiscardFacts, dismantleSettlements]);
  const excludedCanonicalDiscardEventIds = useMemo(() => new Set(canonicalPublicDiscardSettlements
    .filter((settlement) => settlement.presentation === "excluded")
    .map((settlement) => settlement.eventId)), [canonicalPublicDiscardSettlements]);
  const canonicalPublicDiscardPresentationByEvent = useMemo(() => {
    const settlementsByEventId = new Map<string, typeof canonicalPublicDiscardSettlements>();
    for (const settlement of canonicalPublicDiscardSettlements) {
      if (settlement.presentation !== "eligible") continue;
      const matches = settlementsByEventId.get(settlement.eventId) ?? [];
      matches.push(settlement);
      settlementsByEventId.set(settlement.eventId, matches);
    }
    const presentations = new Map<string, CanonicalPublicDiscardPresentation>();
    for (const [eventId, settlements] of settlementsByEventId) {
      if (settlements.length !== 1) continue;
      const settlement = settlements[0];
      const copy = publicDiscardSettlementCopyForFacts({
        settlement,
        players: room.players,
        publicEventFacts: canonicalPublicDiscardFacts,
      });
      if (copy) presentations.set(eventId, { settlement, copy });
    }
    return presentations;
  }, [canonicalPublicDiscardSettlements, canonicalPublicDiscardFacts, room.players]);
  const validatedPublicDiscardTransitionEventIds = useMemo(() => new Set(room.timeline.flatMap((event) => {
    const route = routePublicDiscardTransition({
      event: event as PublicDiscardTimelineEvent,
      timeline: room.timeline as readonly PublicDiscardTimelineEvent[],
      roomCode: room.code,
      viewerId: room.meId,
    });
    return route ? [event.id] : [];
  })), [room.timeline, room.code, room.meId]);
  const latestPublicDiscardAnnouncement = useMemo(() => {
    const event = room.timeline
      .filter((candidate) => validatedPublicDiscardTransitionEventIds.has(candidate.id))
      .sort((left, right) => (right.publicSequence ?? -1) - (left.publicSequence ?? -1))[0] as PublicDiscardTimelineEvent | undefined;
    if (!event) return null;
    const route = routePublicDiscardTransition({
      event,
      timeline: room.timeline as readonly PublicDiscardTimelineEvent[],
      roomCode: room.code,
      viewerId: room.meId,
      retiredTransitionIds: [...presentedEventIds],
    });
    if (!route) return null;
    const ordinary = publicDiscardAnnouncement({ event, route, players: room.players });
    const presentation = canonicalPublicDiscardPresentationForMaterials(canonicalPublicDiscardPresentationByEvent,
      event.id, route.transitions.map((transition) => transition.physicalCardId));
    const { settlement, copy } = presentation ?? {};
    return copy ? {
      ...ordinary,
      order: copy.order,
      count: settlement!.materials.length,
      cards: copy.cards,
      headline: copy.headline,
      segments: copy.segments,
      accessibleLabel: copy.accessibleLabel,
    } : ordinary;
  }, [room.timeline, room.code, room.meId, room.players, presentedEventIds, validatedPublicDiscardTransitionEventIds,
    canonicalPublicDiscardPresentationByEvent]);
  const latestDismantleSettlementPublicSequence = useMemo(() => {
    const publicOutcomeFacts = uniquePublicH4Facts([
      ...(room.presentationSnapshot?.publicEventFacts ?? []),
      ...(room.presentationSnapshot?.retainedPublicEventFacts ?? []),
    ].filter((fact) => fact.rootEventId && isPublicInteractionOutcomeFact(fact)));
    return latestProvenPublicEventSequence({
      timeline: room.timeline,
      publicOutcomeFacts,
      validatedPublicDiscardEventIds: validatedPublicDiscardTransitionEventIds,
      validatedPublicSettlementEventIds: new Set([
        ...dismantleSettlements.map((proof) => proof.eventId),
        ...stealSettlements.map((proof) => proof.eventId),
        ...skillEffectSettlements.map((proof) => proof.eventId),
        ...attackHitSettlements.map((proof) => proof.eventId),
        ...(clientPresentation.groupSettlements ?? []).map((proof) => proof.eventId),
      ]),
    });
  }, [room.timeline, room.presentationSnapshot?.publicEventFacts, room.presentationSnapshot?.retainedPublicEventFacts,
    validatedPublicDiscardTransitionEventIds, dismantleSettlements, stealSettlements, skillEffectSettlements,
    attackHitSettlements, clientPresentation.groupSettlements]);
  const activePublicHandRevealTransition = useMemo(() => {
    if (!activeEvent) return null;
    return routePublicHandRevealTransition({
      event: activeEvent as PublicHandRevealTimelineEvent,
      timeline: room.timeline as readonly PublicHandRevealTimelineEvent[],
      roomCode: room.code,
      viewerId: room.meId,
      retiredTransitionIds: [...presentedEventIds],
    });
  }, [activeEvent, room.timeline, room.code, room.meId, presentedEventIds]);
  const validatedPublicHandRevealTransitionEventIds = useMemo(() => new Set(room.timeline.flatMap((event) => {
    const route = routePublicHandRevealTransition({
      event: event as PublicHandRevealTimelineEvent,
      timeline: room.timeline as readonly PublicHandRevealTimelineEvent[],
      roomCode: room.code,
      viewerId: room.meId,
    });
    return route ? [event.id] : [];
  })), [room.timeline, room.code, room.meId]);
  const activeEquipmentArrivalEventId = activeEquipmentZoneTransition?.destination === "EQUIPMENT"
    ? activeEquipmentZoneTransition.eventId
    : null;
  const activeEquipmentJourneyClaimId = activeEquipmentZoneTransition?.destination === "EQUIPMENT"
    ? activeEquipmentZoneTransition.claimId : "";
  const activeEventTimerEventId = activeEvent?.id ?? "";
  const activeEventTimerKind = activeEvent?.type === "card"
    ? `card:${activeEvent.action}:${activeEvent.card.kind}`
    : activeEvent?.type === "cards"
      ? `cards:${activeEvent.action}:${activeEvent.cards.map((item) => item.kind).join(",")}`
      : activeEvent ? "message" : "";
  const activeEventTimerIdentity = activeEventTimerEventId ? `${activeEventTimerEventId}|${activeEventTimerKind}` : "";
  const activeJudgementTransitionKey = activeJudgementZoneTransition?.claimId ?? "";
  const activePublicDiscardTransitionKey = activePublicDiscardTransition?.claimId ?? "";
  const activePublicHandRevealTransitionKey = activePublicHandRevealTransition?.claimId ?? "";
  const {
    frame: necromancyJudgementFrame,
    revealContext: publicCardRevealContext,
    activeTimerIdentity: activeJudgementReplacementKey,
  } = publicJudgementReplacementRuntime({
    roomCode: room.code,
    viewerId: room.meId,
    timeline: room.timeline,
    effects: room.presentationSnapshot?.publicCardEffects ?? [],
    judgements: room.presentationSnapshot?.publicJudgementPresentations ?? [],
    players: room.players.map(({ id, name, hero }) => ({ id, name, hero })),
    cursorEventId: (activeEvent ?? eventQueue[0] ?? null)?.id,
    activeEventId: activeEventTimerEventId,
    seenCardJourneyEventIds: publicCardJourneySeenEventIds,
  });
  publicCardRevealContextRef.current = publicCardRevealContext;
  const activeEventDisplayDuration = activeJudgementZoneTransition ? UI_TIMING.judgementCard
    : activeEvent?.type === "card" || activeEvent?.type === "cards"
    ? isJudgementReveal(activeEvent) ? UI_TIMING.judgementCard : UI_TIMING.playedCard
    : normalDrawQueuedH4DisplayDuration(activeEvent, queuedPublicH4Facts.has(activeEventTimerEventId), normalDrawPresentation, UI_TIMING.privateDraw, UI_TIMING.effectNotice);
  const queuedPublicH4EventIds = new Set(queuedPublicH4Facts.keys());
  const activeEventBlocksActions = presentationEventBlocksActions(activeEvent, queuedPublicH4EventIds);
  const queuedEventsBlockActions = eventQueue.some((event) => presentationEventBlocksActions(event, queuedPublicH4EventIds));
  const hasUnseenPresentations = room.timeline.some((event) => (event.type !== "message" || isM3JudgementTransitionEvent(event)) && event.presentation !== false
    && !presentedEventIds.has(event.id) && event.id !== activeEquipmentArrivalEventId);
  const presentationBusyCauses = {
    optimisticPlay: Boolean(optimisticPlay),
    activeEvent: Boolean(activeEventBlocksActions && !activeEquipmentArrivalEventId),
    eventQueue: queuedEventsBlockActions,
    selfTargetWindowClosing,
    turnNotice: Boolean(turnNotice),
    privateDrawCards: privateDrawCards.length > 0,
    hasUnseenPresentations,
  };
  const presentationBusy = Object.values(presentationBusyCauses).some(Boolean);
  const presentationTimerDiagnosticContextRef = useRef<Record<string, unknown>>({});
  presentationTimerDiagnosticContextRef.current = {
    phase: room.phase ?? "unknown",
    actionRevisionPresent: Boolean(room.actionRevision),
    currentActionKind: room.currentAction?.kind ?? "none",
    currentActionOwnedByViewer: room.currentAction?.actorId === room.meId && room.isMyAction,
    networkBusy: busy,
    presentationBusy,
    presentationBusyCauses,
    queueCount: eventQueue.length,
  };
  // A target selection is already an explicit local boundary over the same
  // server-owned CurrentAction. A late card animation must not remove its
  // Confirm/Cancel controls after the player has selected legal Assault
  // targets; the server still revalidates the action and revision on submit.
  // A server-authorized response and ordinary turn action must not inherit
  // decorative presentation busy state. Network `busy` still blocks duplicate
  // submissions, and special skill/response readiness stays independently gated.
  const activeSkillSelectionBusy = Boolean(presentationBusy && room.currentAction?.kind !== "turn"
    && !activeSkillTargetMode && !sharedNegationWindow && !responseDecisionReady);
  // CurrentAction owns whether this local card may be played. The helper only
  // mirrors the already-public scope rule for a selected, legal group card.
  const groupScopePreview = buildGroupScopePreview({
    cardKind: card?.kind,
    sourceId: room.meId,
    turnSeat: room.turnSeat,
    players: room.players,
    playAuthorized: ordinaryTurnPlayAuthorized && !busy,
  });
  const mandatoryChoiceTriggerOption = triggerOptions.find((option) => option.selection?.type === "choice" && option.allowDecline === false) ?? null;
  const combinedChoiceTriggerOption = triggerOptions.find((option) => option.selection?.type === "choice_and_target_cards" && option.allowDecline === false) ?? null;
  const combinedChoiceSelection = combinedChoiceTriggerOption?.selection?.type === "choice_and_target_cards" ? combinedChoiceTriggerOption.selection : null;
  const genericChoiceTriggerOption = triggerOptions.find((option) => option.selection?.type === "choice" && !heroSkillEffectIds.has(option.effectId)) ?? null;
  const genericChoiceSelection = genericChoiceTriggerOption?.selection?.type === "choice" ? genericChoiceTriggerOption.selection : null;
  const inlineChoiceTriggerOption = genericChoiceTriggerOption
    && LOCAL_DOCK_INLINE_TRIGGER_CHOICE_EFFECT_IDS.has(genericChoiceTriggerOption.effectId)
    && genericChoiceSelection
    && genericChoiceTriggerOption.allowDecline !== false
    && genericChoiceSelection.eligibleHandKeys.length === 0
    && !Object.values(genericChoiceSelection.cardCountByChoice ?? {}).some((count) => count > 0)
    && !genericChoiceSelection.choices.some((choice) => choice.id === "discard" && genericChoiceSelection.cardCountByChoice?.[choice.id] === undefined)
    && genericChoiceSelection.choices.length > 0
    && canUseAction(room.currentAction, "trigger")
    && canUseAction(room.currentAction, "decline_trigger")
    ? genericChoiceTriggerOption
    : null;
  const genericTriggerOptions = triggerOptions.filter((option) =>
    (!heroTriggerEffectIds.has(option.effectId) || option.selection?.type === "choice")
    && option.effectId !== inlineChoiceTriggerOption?.effectId
    && !(option.selection?.type === "choice_and_target_cards" && option.allowDecline === false));
  const choiceTriggerOption = mandatoryChoiceTriggerOption ?? (inlineChoiceTriggerOption ? null : genericChoiceTriggerOption);
  const stauchnessChoiceActive = Boolean(
    triggerResponse && responseDecisionReady && choiceTriggerOption
    && isStauchnessConsequenceOption(choiceTriggerOption)
    && room.currentAction?.actorId === room.meId
    && canUseAction(room.currentAction, "trigger"),
  );
  const stauchnessEligibleHandChoices = useMemo(() => stauchnessChoiceActive && choiceTriggerOption?.selection?.type === "choice"
    ? projectEligibleHandChoices(choiceTriggerOption.selection.eligibleHandKeys, room.myHand)
    : [], [choiceTriggerOption, room.myHand, stauchnessChoiceActive]);
  const stauchnessEligibleHandKeys = stauchnessEligibleHandChoices.map(({ key }) => key);
  const stauchnessEligibleKeyByCardId = new Map(stauchnessEligibleHandChoices.map(({ key, cardId }) => [cardId, key]));
  const stauchnessChoiceSelectionIdentity = stauchnessChoiceActive && choiceTriggerOption?.selection?.type === "choice"
    ? JSON.stringify([
      room.code, room.meId, room.actionRevision ?? "", choiceTriggerOption.effectId, triggerChoice,
      choiceTriggerOption.selection.eligibleHandKeys, stauchnessEligibleHandChoices,
    ])
    : "";
  const stauchnessSelectionContextCurrent = stauchnessChoiceActive
    && stauchnessChoiceSelectionIdentityRef.current === stauchnessChoiceSelectionIdentity;
  const stauchnessSelectedKeys = stauchnessSelectionContextCurrent
    ? normalizeHandChoiceKeys(triggerSelectedKeys, stauchnessEligibleHandKeys)
    : [];
  const stauchnessSelectedCardIds = stauchnessSelectedKeys.flatMap((key) => {
    const projected = stauchnessEligibleHandChoices.find((entry) => entry.key === key);
    return projected ? [projected.cardId] : [];
  });
  const selectedTriggerOption = choiceTriggerOption ?? triggerOptions.find((option) => option.effectId === responseProviderId) ?? null;
  // Mapped Hero skills (such as Retaliation) must be activated from the
  // profile before their target-card picker appears. Supported effects route
  // from CurrentAction authority alone; the public display is not a second
  // eligibility requirement for the shared modal.
  const targetCardPickerOption = activeSkillOption?.selection?.type === "target_cards"
    ? activeSkillOption
    : triggerOptions.find((option) => option.selection?.type === "target_cards" && !heroTriggerEffectIds.has(option.effectId)) ?? null;
  const targetCardPickerSelection = targetCardPickerOption?.selection?.type === "target_cards" ? targetCardPickerOption.selection : null;
  const targetCardPickerTarget = targetCardPickerSelection ? room.players.find((player) => player.id === targetCardPickerSelection.targetId) ?? null : null;
  const targetCardPickerKirinBowPool = targetCardPickerOption?.effectId === "kirin_bow_damage_about_to_apply"
    && targetCardPickerSelection
    && targetCardPickerTarget
    && targetCardPickerSelection.targetId !== room.meId
    ? projectPublicEquipmentTargetPool(targetCardPickerSelection, targetCardPickerTarget)
    : null;
  const targetCardPickerUsesUnifiedModal = Boolean(
    targetCardPickerOption
    && ["sima_yi_fankui", "frost_sword_damage_about_to_apply", "kirin_bow_damage_about_to_apply"].includes(targetCardPickerOption.effectId)
    && canUseAction(room.currentAction, "trigger")
    && targetCardPickerSelection
    && targetCardPickerSelection.targetId !== room.meId
    && targetCardPickerTarget
    && targetCardPickerTarget.id === targetCardPickerSelection.targetId
    && targetCardPickerTarget.alive
    && supportsAuthoritativeTargetCardSelection(targetCardPickerSelection, targetCardPickerTarget)
    && (targetCardPickerOption.effectId !== "kirin_bow_damage_about_to_apply" || targetCardPickerKirinBowPool !== null)
  );
  const targetCardPickerUsesSharedTriggerPool = Boolean(
    targetCardPickerUsesUnifiedModal || targetCardPickerOption?.effectId === "kirin_bow_damage_about_to_apply"
  );
  const pendingTargetCardAvailabilityKey = pickerTarget
    ? [pickerTarget.id, pickerTarget.handCount, ...pickerTarget.equipmentCards.map((card) => card.id), ...pickerTarget.judgementCards.map((card) => card.id)].join("|")
    : "";
  const pendingTargetCardProjection = room.currentAction?.targetCardSelection ?? null;
  const pendingTargetCardSelectableSelection: PublicTargetCardSelection | null = pendingTargetCardProjection
    ? { targetId: pendingTargetCardProjection.targetId, min: 1, max: 1, eligibleKeys: pendingTargetCardProjection.eligibleKeys }
    : null;
  const pendingTargetCardProjectionKey = pendingTargetCardProjection
    ? [room.actionRevision ?? "", pendingTargetCardProjection.targetId, ...pendingTargetCardProjection.eligibleKeys].join("\u001f")
    : "";
  const targetCardPickerDraftScope = targetCardPickerSelection
    ? [room.code, room.meId, room.actionRevision ?? "", targetCardPickerOption?.effectId ?? "", targetCardPickerSelection.targetId].join("\u001f")
    : "";
  const targetCardPickerSelectionKey = targetCardPickerSelection
    ? [targetCardPickerDraftScope, targetCardPickerSelection.min, targetCardPickerSelection.max, ...targetCardPickerSelection.eligibleKeys].join("\u001f")
    : "";
  const targetCardPickerEligibleKeys = useMemo(() => targetCardPickerSelection ? [...targetCardPickerSelection.eligibleKeys] : [], [targetCardPickerSelectionKey]);
  const triggerCardOption = selectedTriggerOption?.selection?.type === "cards" ? selectedTriggerOption : null;
  const triggerSelection = selectedTriggerOption?.selection ?? null;
  const triggerSelectionUsesCards = triggerSelection?.type === "cards";
  const triggerSelectionUsesChoice = triggerSelection?.type === "choice";
  const triggerSelectionMax = triggerSelectionUsesCards ? triggerSelection.max : 0;
  const triggerSelectedCardIds = triggerSelectionMax === 1 ? (serpentSelected.length ? serpentSelected : selected ? [selected] : []) : serpentSelected;
  const triggerSelectionKeys = triggerSelectionUsesChoice
    ? stauchnessChoiceActive ? stauchnessSelectedKeys : triggerSelectedKeys
    : [];
  const triggerChoiceHandCount = triggerSelectionUsesChoice && triggerChoice ? triggerSelection.cardCountByChoice?.[triggerChoice] ?? (triggerChoice === "discard" ? 1 : 0) : 0;
  const triggerSelectionComplete = Boolean(triggerSelection && ((triggerSelectionUsesCards && triggerSelectedCardIds.length >= triggerSelection.min && triggerSelectedCardIds.length <= triggerSelection.max) || (triggerSelectionUsesChoice && triggerChoice && triggerSelectionKeys.length === triggerChoiceHandCount)));
  const selectedHandDetailsCardId = room.phase === "discard"
    ? discardSelected.at(-1) ?? ""
    : activeSkillSelection
      ? activeSkillStateIsCurrent ? activeSkillSelectedCardIds.at(-1) ?? "" : ""
      : triggerResponse
        ? stauchnessChoiceActive ? stauchnessSelectedCardIds.at(-1) ?? "" : triggerSelectionUsesCards ? triggerSelectedCardIds.at(-1) ?? "" : ""
        : canRespond && responseSelectionUsesCards
          ? responseSelectionMax > 1 ? responseSelectedCardIds.at(-1) ?? "" : selected
          : serpentMode ? serpentSelected.at(-1) ?? "" : selected;
  const selectedHandDetailsCard = selectedHandDetailsCardId
    ? room.myHand.find((item) => item.id === selectedHandDetailsCardId) ?? null
    : null;
  const responseReadyAfterEventId = room.currentAction?.presentation?.readyAfterEventId ?? null;
  const responseBarrierEvent = responseReadyAfterEventId ? room.timeline.find((event) => event.id === responseReadyAfterEventId) : null;
  // Keep the reveal barrier as presentation telemetry. CurrentAction, rather
  // than completion of the visual read, now decides when legal response
  // controls open.
  const responsePresentationReady = sharedNegationWindow
    || !responseReadyAfterEventId
    || responseBarrierEvent?.type === "message"
    || responseBarrierEvent?.importance === "informational"
    || presentedEventIds.has(responseReadyAfterEventId);
  const dyingFirstAidOption = semanticResponseOptions.find((option) => option.providerId === "hua_tuo_first_aid" && option.activation === "explicit") ?? null;
  const sharedDyingPeachWindowActive = Boolean(
    publicSharedResponseWindow?.semantics === "PROVEN"
    && publicSharedResponseWindow.mode === "DYING_PEACH"
    && room.phase === "dying"
    && room.currentAction?.kind === "dying"
    && room.currentAction.actorId === room.meId
    && room.currentAction.sharedWindow?.windowId === publicSharedResponseWindow.windowId
    && !room.currentAction.sharedWindow.locked
    && room.currentAction.requirement === "peach"
    && room.isMyAction
    && !sharedWindowExpired,
  );
  const sharedDyingPeachOption = sharedDyingPeachWindowActive
    ? semanticResponseOptions.find((option) => option.activation === "implicit"
      && option.satisfies === "peach"
      && option.selection?.type === "cards"
      && option.selection.min === 1
      && option.selection.max === 1) ?? null
    : null;
  const sharedDyingPeachSelection = sharedDyingPeachOption?.selection?.type === "cards" ? sharedDyingPeachOption.selection : null;
  const sharedDyingPeachAvailable = Boolean(
    sharedDyingPeachWindowActive
    && canUseAction(room.currentAction, "respond")
    && responsePresentationReady
    && !busy
    && !presentationBusy
    && sharedDyingPeachOption
    && sharedDyingPeachSelection
    && selectedResponseProvider?.providerId === sharedDyingPeachOption.providerId
    && sharedDyingPeachSelection.eligibleCardIds.some((cardId) => room.myHand.some((item) => item.id === cardId && item.kind === "Peach")),
  );
  const sharedDyingPeachSelectionComplete = Boolean(
    sharedDyingPeachAvailable
    && sharedDyingPeachOption
    && sharedDyingPeachSelection
    && selectedResponseProvider?.providerId === sharedDyingPeachOption.providerId
    && sharedDyingPeachSelection.eligibleCardIds.some((cardId) => selected === cardId
      && room.myHand.some((item) => item.id === cardId && item.kind === "Peach")),
  );
  const dyingFirstAidAvailable = Boolean(
    !sharedWindowExpired
    &&
    me?.hero === "hua-tuo"
    && room.phase === "dying"
    && room.currentAction?.kind === "dying"
    && room.currentAction.actorId === room.meId
    && room.isMyAction
    && canUseAction(room.currentAction, "respond")
    && responsePresentationReady
    && !busy
    && !presentationBusy
    && dyingFirstAidOption,
  );
  const dyingFirstAidSelectionActive = Boolean(dyingFirstAidAvailable && responseProviderId === "hua_tuo_first_aid" && selectedResponseProvider?.providerId === "hua_tuo_first_aid");
  const responseCardAllowed = (item: Card) => stauchnessChoiceActive
    ? triggerChoice === "discard_two" && stauchnessEligibleKeyByCardId.has(item.id)
    : activeSkillSelection ? true : selectedResponseProvider?.selection?.type === "cards"
      ? selectedResponseProvider.selection.eligibleCardIds.includes(item.id)
      : triggerCardOption?.selection?.type === "cards" && triggerCardOption.selection.eligibleCardIds.includes(item.id);
  const responseCardSelectionActive = Boolean(responseCardSelectionReady || dyingFirstAidSelectionActive);
  const heroResponseEffectIds = new Set(Object.values(HERO_SKILL_RESPONSE_IDS[me?.hero ?? ""] ?? {}).flat());
  const genericResponseOptions = semanticResponseOptions.filter((option) => option.activation === "explicit" && !heroResponseEffectIds.has(option.providerId)).map((option) => ({ ...option, label: option.selection ? stablePrecommitOwnerLabel(option.label) : conciseActionLabel(option.label) }));
  const responseDamageAction = canUseAction(room.currentAction, "decline_response") ? "decline_response" as GameplayAction : canUseAction(room.currentAction, "skip_rescue") ? "skip_rescue" as GameplayAction : canUseAction(room.currentAction, "decline_trigger") ? "decline_trigger" as GameplayAction : null;
  const triggerDeclineAction = canUseAction(room.currentAction, "decline_trigger");
  const hasSerpentSpear = getResponseOptions({ hand: room.myHand, equipment: me?.equipmentCards ?? [], hero: me?.hero }, { kind: "attack" }).some((option) => option.providerId === "serpent_spear_attack");
  const playPhaseAttackCardIds = new Set(room.currentAction?.actorId === room.meId ? (room.currentAction.playPhaseActions ?? []).filter((action) => action.canPlayAs === "attack").map((action) => action.cardId) : []);
  const wushengResponseOption = room.currentAction?.options?.find((option) => option.providerId === "guan_yu_red_card_attack") ?? null;
  const canUseWushengInPlay = Boolean(ordinaryTurnActionAuthorized("play_card") && room.currentAction?.canDeclareAttack === true && (room.currentAction.playPhaseActions ?? []).some((action) => action.canPlayAs === "attack"));
  const canUseWushengInResponse = Boolean(wushengResponseOption);
  const wushengEligibleCardIds = wushengMode === "response"
    ? new Set(wushengResponseOption?.selection?.type === "cards" ? wushengResponseOption.selection.eligibleCardIds : [])
    : playPhaseAttackCardIds;
  const longdanResponseOptions = room.currentAction?.options?.filter((option) => option.providerId === "zhao_yun_dodge_as_attack" || option.providerId === "zhao_yun_attack_as_dodge") ?? [];
  const longdanResponseOption = longdanResponseOptions.find((option) => option.providerId === responseProviderId) ?? longdanResponseOptions[0] ?? null;
  const longdanPlayCardIds = new Set((room.currentAction?.playPhaseActions ?? []).filter((action) => action.canPlayAs === "attack" && room.myHand.some((item) => item.id === action.cardId && item.kind === "Dodge")).map((action) => action.cardId));
  const canUseLongdanInPlay = Boolean(me?.hero === "zhao-yun" && ordinaryTurnActionAuthorized("play_card") && room.currentAction?.canDeclareAttack === true && longdanPlayCardIds.size > 0);
  const longdanEligibleCardIds = longdanMode === "response"
    ? new Set(longdanResponseOption?.selection?.type === "cards" ? longdanResponseOption.selection.eligibleCardIds : [])
    : longdanPlayCardIds;
  const selectedCanPlayAsAttack = Boolean(card && (isAttackCard(card) || wushengMode === "play" && playPhaseAttackCardIds.has(card.id) || longdanMode === "play" && longdanPlayCardIds.has(card.id)));
  const canDeclareAttack = Boolean(room.currentAction?.canDeclareAttack);
  const borrowedSwordPlayTargetIds = card?.kind === "BorrowedSword" && room.currentAction?.actorId === room.meId
    ? room.currentAction.borrowedSwordTargets?.find((projection) => projection.cardId === card.id)?.targetIds ?? []
    : [];
  const halberdAttack = Boolean(canDeclareAttack && selectedCanPlayAsAttack && me?.equipmentCards.some((equipment) => equipment.kind === "SkyPiercingHalberd") && room.myHand.length === 1);
  const targetEligibilityModeKey = ordinaryPlayTargetModeKey({
    serpentMode,
    cardId: card?.id ?? null,
    effectiveKind: card ? selectedCanPlayAsAttack ? "Attack" : card.kind : null,
    wushengMode,
    longdanMode,
  });
  const targetEligibilityActionAvailable = deriveOrdinaryTargetEligibilityActionAvailable({
    serpentMode,
    cardAvailable: Boolean(card),
    ordinaryTurnSerpentAuthorized,
    ordinaryTurnPlayAuthorized,
  });
  const currentPlayTargetEligibility = targetEligibilityActionAvailable
    ? serpentMode
      ? room.currentAction?.playTargetEligibility?.find((entry) => entry.mode === "serpent_spear_attack" && entry.effectiveKind === "Attack") ?? null
      : card
        ? room.currentAction?.playTargetEligibility?.find((entry) => entry.mode === "card" && entry.cardId === card.id && entry.effectiveKind === (selectedCanPlayAsAttack ? "Attack" : card.kind)) ?? null
        : null
    : null;
  const playTargetEligibleIds = useMemo(() => new Set(currentPlayTargetEligibility?.eligibleTargetIds.filter((id) => (
    room.players.some((player) => player.id === id && player.alive && player.id !== room.meId)
    && (card?.kind !== "BorrowedSword" || room.currentAction?.borrowedSwordTargets?.find((projection) => projection.cardId === card.id)?.targetIds.includes(id))
  )) ?? []), [currentPlayTargetEligibility, room.players, room.meId, card?.id, card?.kind, room.currentAction?.borrowedSwordTargets]);
  const selectedPlayTargetsValid = Boolean(currentPlayTargetEligibility
    && ordinaryPlayTargetsAreValid(targetIds, playTargetEligibleIds, halberdAttack ? 3 : 1));
  const selectedCardNeedsTarget = Boolean(card && (selectedCanPlayAsAttack || ["Dismantle", "Steal", "Duel", "BorrowedSword", "Overindulgence", "RationsDepleted"].includes(card.kind)));
  const setTarget = (playerId: string) => {
    setLocalPlayTargetNotice(null);
    if (!playerId) {
      setTargetIds([]);
      if (activeSkillStateIsCurrent) activeSkillDraftController.clearTargets();
      return;
    }
    if (triggerTargetMode && triggerTargetSelection) {
      setTargetIds((ids) => ids.includes(playerId)
        ? ids.filter((id) => id !== playerId)
        : triggerTargetMax === 1 ? [playerId] : ids.length < triggerTargetMax ? [...ids, playerId] : ids);
      return;
    }
    if (activeSkillStateIsCurrent) {
      if (daqiaoDeflectionSelectionActive && !activeSkillTargetIds.includes(playerId)) return;
      activeSkillDraftController.toggleTarget(playerId);
      return;
    }
    if (!ordinaryTurnActionAuthorized(serpentMode ? "serpent_spear_attack" : "play_card")) return;
    setTargetIds((ids) => toggleOrdinaryPlayTarget({
      targetIds: ids,
      playerId,
      authorized: ordinaryTurnActionAuthorized(serpentMode ? "serpent_spear_attack" : "play_card"),
      eligibleTargetIds: playTargetEligibleIds,
      maximumTargets: halberdAttack ? 3 : 1,
      forceSingleTarget: activeSkillTargetIds.length > 0,
    }));
  };
  const attackTargetsValid = selectedPlayTargetsValid;
  const canFormSerpentAttack = hasSerpentSpear && room.myHand.length >= 2 && ordinaryTurnSerpentAuthorized && canDeclareAttack;
  const canRescue = room.phase === "dying" && room.isMyAction && !sharedWindowExpired;
  const rescueDecisionReady = canRescue && !presentationBusy;
  const responseCardDisabled = (item: Card) => sharedDyingPeachWindowActive && !dyingFirstAidSelectionActive
    ? busy || presentationBusy || !sharedDyingPeachAvailable || item.kind !== "Peach"
      || !sharedDyingPeachSelection?.eligibleCardIds.includes(item.id)
    : responseCardSelectionActive && (busy || !responseCardAllowed(item))
      || rescueDecisionReady && !canRespond && !dyingFirstAidSelectionActive && item.kind !== "Peach";
  const timelineKey = room.timeline.map((event) => event.id).join("|");
  useHandRailMetricsEffect(handRailMeasurement, room.meId);
  const { handCardKey, handCardLayout, handOverflows } = useHandRailLayout(room.myHand, handRailWidth, handCardFaceWidth);
  useHandViewportAnchorEffect(handRailMeasurement, room.meId, handCardKey);
  useHandSelectedCardRevealEffect(handRailMeasurement, selected, room.meId);
  // A response is one decision, even when it has several providers.  Do not
  // expose (or start timing) one provider before the preceding public effect
  // has finished presenting: every provider and the decline branch open
  // together once the decision is visible.
  const triggerTargetSelection = selectedTriggerOption?.selection?.type === "target"
    ? selectedTriggerOption.selection
    : selectedTriggerOption?.selection?.type === "cards" && selectedTriggerOption.selection.targetIds?.length
      ? { type: "target" as const, targetIds: selectedTriggerOption.selection.targetIds, min: 1, max: 1 }
      : null;
  const triggerTargetMin = triggerTargetSelection?.min ?? 1;
  const triggerTargetMax = triggerTargetSelection?.max ?? 1;
  const triggerTargetMode = Boolean(triggerResponse && responseDecisionReady && triggerTargetSelection && responseProviderId === selectedTriggerOption?.effectId);
  const borrowedSwordTargetSelectionActive = Boolean(canChooseBorrowedSword && !presentationBusy);
  const borrowedSwordContinuationConsole = borrowedSwordTargetSelectionActive || borrowedSwordForcedChoiceActive;
  const normalTurnTargetActionAuthorized = serpentMode ? ordinaryTurnSerpentAuthorized : ordinaryTurnPlayAuthorized;
  const normalTurnTargetSelectionActive = Boolean(normalTurnTargetActionAuthorized
    && (serpentMode || selectedCanPlayAsAttack || card && ["Dismantle", "Steal", "Duel", "BorrowedSword", "Overindulgence", "RationsDepleted"].includes(card.kind)));
  const targetSelectionActive = Boolean(borrowedSwordTargetSelectionActive || triggerTargetMode || activeSkillTargetMode || normalTurnTargetSelectionActive);
  const triggerTargetComplete = Boolean(triggerTargetMode && targetIds.length >= triggerTargetMin && targetIds.length <= triggerTargetMax);
  const triggerSubmissionComplete = triggerSelectionComplete && (!triggerTargetSelection || triggerTargetComplete);
  const normalTargetSelectionActive = targetSelectionActive && !borrowedSwordTargetSelectionActive && !triggerTargetMode && !activeSkillTargetMode;
  const simpleAttackTargetMode = Boolean(
    ordinaryTurnPlayAuthorized
    && normalTargetSelectionActive
    && card?.kind === "Attack"
    && selected === card.id
    && !wushengMode
    && !longdanMode
    && !serpentMode,
  );
  const fiveSeatPhoneAttackMode = room.players.length === 5 && isPhoneViewport && simpleAttackTargetMode;
  const localTargetFlow: LocalTargetFlow | null = borrowedSwordTargetSelectionActive ? "borrowed-sword" : triggerTargetMode ? "trigger" : activeSkillTargetMode ? "active-skill" : serpentMode ? "serpent" : normalTargetSelectionActive ? "normal" : null;
  const localTargetIds = borrowedSwordTargetSelectionActive
    ? (borrowedSwordTargetId ? [borrowedSwordTargetId] : [])
    : triggerTargetMode
      ? targetIds
      : activeSkillTargetMode
        ? activeSkillSelectedTargetIds
        : normalTargetSelectionActive
          ? targetIds.filter((id) => playTargetEligibleIds.has(id))
          : targetIds;
  const localDockTargetIds = borrowedSwordTargetSelectionActive
    ? borrowedSwordEligibleTargetIds
    : activeSkillTargetMode
      ? activeSkillTargetIds
      : triggerTargetMode
        ? triggerTargetSelection?.targetIds ?? []
        : [];
  const localDockSelfTargetable = localDockTargetIds.includes(room.meId);
  const localDockSelfTargetSelected = localDockSelfTargetable && localTargetIds.includes(room.meId);
  const localTargetMin = borrowedSwordTargetSelectionActive ? 1 : triggerTargetMode ? triggerTargetMin : activeSkillTargetMode ? activeSkillTargetMin : 1;
  const localTargetMax = borrowedSwordTargetSelectionActive ? 1 : triggerTargetMode ? triggerTargetMax : activeSkillTargetMode ? activeSkillTargetMax : halberdAttack ? 3 : 1;
  const localTargetCanConfirm = borrowedSwordTargetSelectionActive ? Boolean(borrowedSwordTargetId) : triggerTargetMode ? triggerTargetComplete : activeSkillTargetMode ? activeSkillComplete : serpentMode ? serpentSelected.length === 2 && attackTargetsValid : normalTargetSelectionActive ? selectedPlayTargetsValid : Boolean(target);
  const activeLocalPlayTargetNotice = localPlayTargetNotice
    && localPlayTargetNotice.roomCode === room.code
    && localPlayTargetNotice.viewerId === room.meId
    && localPlayTargetNotice.actionRevision === (room.actionRevision ?? "")
    && (localPlayTargetNotice.stale || localPlayTargetNotice.modeKey === targetEligibilityModeKey)
    ? localPlayTargetNotice
    : null;
  const localSelectionHasInput = localTargetFlow === "borrowed-sword"
    ? Boolean(borrowedSwordTargetId)
    : localTargetFlow === "trigger"
    ? Boolean(responseProviderId) || localTargetIds.length > 0 || triggerSelectedCardIds.length > 0 || triggerSelectionKeys.length > 0 || Boolean(triggerChoice)
    : localTargetFlow === "active-skill"
      ? activeSkillStateIsCurrent
      : localTargetFlow === "serpent"
        ? true
    : localTargetFlow === "normal"
          ? Boolean(selected) || localTargetIds.length > 0 || Boolean(wushengMode) || Boolean(longdanMode)
          : false;
  const localTargetSelection = buildLocalTargetSelectionView({
    selectionActive: targetSelectionActive,
    selectedTargetIds: localTargetIds,
    minTargetCount: localTargetMin,
    maxTargetCount: localTargetMax,
    canConfirm: localTargetCanConfirm,
    hasLocalInput: localSelectionHasInput,
  });
  const activeSkillConfirmEnabled = daqiaoDeflectionSelectionActive
    ? daqiaoDeflectionReady
    : Boolean(
      canUseAction(room.currentAction, "trigger")
      && activeSkillComplete
      && activeSkillSubmission
      && (!(activeSkillTargetSelection || Boolean(activeSkillSelection?.targetIds.length)) || localTargetSelection.canConfirm),
    );
  const activeSkillPrecommitControls = derivePrecommitOwnerControls({
    ownerPresent: Boolean(activeSkillOption),
    scope: activeSkillScope,
    available: Boolean(room.currentAction?.actorId === room.meId && room.isMyAction && canUseAction(room.currentAction, "trigger")),
    selected: activeSkillStateIsCurrent,
    selectionType: activeSkillOption?.selection?.type ?? null,
    retapSupported: activeSkillOption?.selection?.type === "cards"
      || activeSkillOption?.selection?.type === "target"
      || activeSkillOption?.selection?.type === "target_cards",
    standalonePickerActive: Boolean(activeSkillStateIsCurrent && activeSkillOption?.selection?.type === "target"),
    busy: busy || activeSkillSelectionBusy,
    confirmEnabled: activeSkillConfirmEnabled,
    localCancelAvailable: localTargetSelection.canCancel,
    existingPrimaryLabel: "Confirm",
    existingPrimaryEnabled: activeSkillConfirmEnabled,
  });
  const wushengConfirmEnabled = wushengMode === "play"
    ? Boolean(canUseAction(room.currentAction, "play_card") && canDeclareAttack && selectedCanPlayAsAttack && selectedPlayTargetsValid)
    : Boolean(wushengMode === "response" && canUseAction(room.currentAction, "respond") && responseProviderId === wushengResponseOption?.providerId && responseSelectionComplete);
  const wushengPrecommitControls = derivePrecommitOwnerControls({
    ownerPresent: Boolean(wushengMode),
    scope: wushengMode ? createLocalPrecommitScope("skill", "guan_yu_red_card_attack") : null,
    available: wushengMode === "play" ? canUseWushengInPlay : Boolean(wushengMode === "response" && canUseWushengInResponse && canUseAction(room.currentAction, "respond")),
    selected: Boolean(wushengMode),
    selectionType: "cards",
    retapSupported: true,
    busy: busy || wushengMode === "response" && (!responseDecisionReady || sharedWindowExpired),
    confirmEnabled: wushengConfirmEnabled,
    localCancelAvailable: localTargetSelection.canCancel,
    existingPrimaryLabel: "Confirm",
    existingPrimaryEnabled: wushengConfirmEnabled,
  });
  const longdanConfirmEnabled = longdanMode === "play"
    ? Boolean(canUseAction(room.currentAction, "play_card") && canDeclareAttack && selectedCanPlayAsAttack && selectedPlayTargetsValid)
    : Boolean(longdanMode === "response" && canUseAction(room.currentAction, "respond") && responseProviderId === longdanResponseOption?.providerId && responseSelectionComplete);
  const longdanPrecommitControls = derivePrecommitOwnerControls({
    ownerPresent: Boolean(longdanMode),
    scope: longdanMode ? createLocalPrecommitScope("skill", longdanMode === "play" ? "zhao_yun_dodge_as_attack" : longdanResponseOption?.providerId ?? "") : null,
    available: longdanMode === "play" ? canUseLongdanInPlay : Boolean(longdanMode === "response" && longdanResponseOptions.length > 0 && canUseAction(room.currentAction, "respond")),
    selected: Boolean(longdanMode),
    selectionType: "cards",
    retapSupported: true,
    busy: busy || longdanMode === "response" && (!responseDecisionReady || sharedWindowExpired),
    confirmEnabled: longdanConfirmEnabled,
    localCancelAvailable: localTargetSelection.canCancel,
    existingPrimaryLabel: "Confirm",
    existingPrimaryEnabled: longdanConfirmEnabled,
  });
  const serpentConfirmEnabled = Boolean(canUseAction(room.currentAction, "serpent_spear_attack") && canDeclareAttack && serpentSelected.length === 2 && attackTargetsValid);
  const serpentPrecommitControls = derivePrecommitOwnerControls({
    ownerPresent: serpentMode,
    scope: serpentMode ? createLocalPrecommitScope("weapon", "serpent_spear_attack") : null,
    available: Boolean(serpentMode && canFormSerpentAttack && canUseAction(room.currentAction, "serpent_spear_attack")),
    selected: serpentMode,
    selectionType: "cards",
    retapSupported: true,
    busy: busy,
    confirmEnabled: serpentConfirmEnabled,
    localCancelAvailable: localTargetSelection.canCancel,
    existingPrimaryLabel: "Confirm",
    existingPrimaryEnabled: serpentConfirmEnabled,
  });
  const localTargetCancelVisible = localTargetFlow === "active-skill"
    ? activeSkillPrecommitControls.showLocalCancel
    : localTargetSelection.canCancel;
  const localTargetCancelEnabled = localTargetFlow === "active-skill"
    ? activeSkillPrecommitControls.localCancelEnabled
    : localTargetSelection.canCancel;
  const selectedExternalPreviewId = localTargetSelection.selectionActive
    ? [...localTargetSelection.selectedTargetIds].reverse().find((id) => id !== room.meId) ?? null
    : null;
  const previewTargetId = selectedExternalPreviewId ?? submittedTargetPreview?.targetId ?? null;
  const previewTargetPlayer = previewTargetId
    ? room.players.find((player) => player.id === previewTargetId && player.id !== room.meId)
    : null;
  const targetPreviewPresentation: LocalTargetPreviewPresentation | null = previewTargetPlayer ? {
    id: previewTargetPlayer.id,
    name: previewTargetPlayer.name,
    hero: heroDefinition(previewTargetPlayer.hero),
    hp: previewTargetPlayer.hp,
    maxHp: previewTargetPlayer.maxHp,
  } : null;
  const inspectionPlayer = expandedOpponentId
    ? room.players.find((player) => player.id === expandedOpponentId && player.id !== room.meId)
    : null;
  const opponentInspectionPresentation: LocalOpponentInspectionPresentation | null = inspectionPlayer ? {
    id: inspectionPlayer.id,
    name: inspectionPlayer.name,
    hero: heroDefinition(inspectionPlayer.hero),
    hp: inspectionPlayer.hp,
    maxHp: inspectionPlayer.maxHp,
    handCount: inspectionPlayer.handCount,
    equipmentCards: inspectionPlayer.equipmentCards,
    judgementCards: inspectionPlayer.judgementCards,
  } : null;
  const lustFramePresentationBlocked = Boolean(targetPreviewPresentation || opponentInspectionPresentation || expandedOpponentId || groupScopePreview.active);
  const pendingTargetCardSelectableTarget = pickerTarget
    && pendingTargetCardSelectableSelection?.targetId === pickerTarget.id
    && pickerTarget.alive
    ? pickerTarget
    : null;
  const pendingTargetCardUsesUnifiedModal = Boolean(
    canChooseTargetCard
    && (room.pendingTargetCard?.cardKind === "Steal" || room.pendingTargetCard?.cardKind === "Dismantle")
  );
  const pendingTargetCardActionName = room.pendingTargetCard ? targetCardActionName(room.pendingTargetCard.cardKind) : null;
  const pendingTargetCardPublicSource = room.pendingTargetCard
    ? room.players.find((player) => player.id === room.pendingTargetCard?.sourceId)
    : null;
  const pendingTargetCardPublicTarget = room.pendingTargetCard
    ? room.players.find((player) => player.id === room.pendingTargetCard?.targetId)
    : null;
  const pendingTargetCardPublicPool: PublicTargetPoolView | null = room.pendingTargetCard && pendingTargetCardPublicTarget
    ? {
      handCount: pendingTargetCardPublicTarget.handCount,
      equipmentCards: pendingTargetCardPublicTarget.equipmentCards,
      judgementCards: pendingTargetCardPublicTarget.judgementCards,
    }
    : null;
  const targetCardDraft = useTargetCardDraft({
    scope: {
      roomCode: room.code,
      viewerId: room.meId,
      actionRevision: room.actionRevision ?? "",
      turnSeat: room.turnSeat,
      phase: room.phase,
      targetId: room.pendingTargetCard?.targetId ?? "",
      actionKind: room.currentAction?.kind ?? "",
      actorId: room.currentAction?.actorId ?? null,
      pendingActorId: room.pendingTargetCard?.actorId ?? null,
    },
    currentAction: room.currentAction,
    canChooseTargetCard: canChooseTargetCard && publicTargetTransportReady,
    busy,
    target: pendingTargetCardSelectableTarget ? {
      id: pendingTargetCardSelectableTarget.id,
      alive: pendingTargetCardSelectableTarget.alive,
      handCount: pendingTargetCardSelectableTarget.handCount,
      equipmentCardIds: pendingTargetCardSelectableTarget.equipmentCards.map((card) => card.id),
      judgementCardIds: pendingTargetCardSelectableTarget.judgementCards.map((card) => card.id),
    } : null,
    eligibleKeys: pendingTargetCardProjection && pendingTargetCardProjection.targetId === room.pendingTargetCard?.targetId
      ? pendingTargetCardProjection.eligibleKeys
      : [],
    availabilityIdentity: pendingTargetCardAvailabilityKey,
    eligibilityIdentity: pendingTargetCardProjectionKey,
    onAction,
  });
  const pendingTargetCardSelectedKeys = targetCardDraft.selectedKeys;
  const pendingTargetCardSelectionComplete = targetCardDraft.selectionComplete;
  const pendingTargetCardPoolZones: TargetCardPoolZone[] = pendingTargetCardSelectableSelection && pendingTargetCardSelectableTarget
    && supportsAuthoritativeTargetCardSelection(pendingTargetCardSelectableSelection, pendingTargetCardSelectableTarget)
    ? (() => {
      const eligible = new Set(pendingTargetCardSelectableSelection.eligibleKeys);
      const handKeys = pendingTargetCardSelectableSelection.eligibleKeys.filter((key) => /^hand:(0|[1-9]\d*)$/.test(key));
      const handChoices = eligible.has("hand")
        ? [{
          type: "random-hand-zone" as const,
          opaqueKey: "hand" as const,
          accessibleLabel: `Choose one random card from Hand, ${pendingTargetCardSelectableTarget.handCount} cards`,
          totalPublicHandCount: pendingTargetCardSelectableTarget.handCount,
          state: pendingTargetCardSelectedKeys.includes("hand") ? "selected" as const : "available" as const,
        }]
        : handKeys.map((key) => {
          const position = Number(key.slice(5));
          return {
            type: "concealed-position" as const,
            opaqueKey: key,
            accessibleLabel: `Choose hidden Hand position ${position + 1}`,
            position,
            state: pendingTargetCardSelectedKeys.includes(key) ? "selected" as const : "available" as const,
          };
        });
      const equipmentChoices = pendingTargetCardSelectableTarget.equipmentCards
        .filter((item) => eligible.has(item.id))
        .map((publicCardFace) => ({
          type: "public-card" as const,
          eligibleKey: publicCardFace.id,
          publicCardFace,
          cardName: cardDefinition(publicCardFace.kind).name,
          accessibleLabel: `Equipment: ${cardDefinition(publicCardFace.kind).name}`,
          state: pendingTargetCardSelectedKeys.includes(publicCardFace.id) ? "selected" as const : "available" as const,
        }));
      const judgementChoices = pendingTargetCardSelectableTarget.judgementCards
        .filter((item) => eligible.has(item.id))
        .map((publicCardFace) => ({
          type: "public-card" as const,
          eligibleKey: publicCardFace.id,
          publicCardFace,
          cardName: cardDefinition(publicCardFace.kind).name,
          accessibleLabel: `Judgement: ${cardDefinition(publicCardFace.kind).name}`,
          state: pendingTargetCardSelectedKeys.includes(publicCardFace.id) ? "selected" as const : "available" as const,
        }));
      return [
        ...(handChoices.length ? [{ id: "hand" as const, title: `HAND ${pendingTargetCardSelectableTarget.handCount}`, accessibleName: `Hand, ${pendingTargetCardSelectableTarget.handCount} cards`, choices: handChoices }] : []),
        ...(equipmentChoices.length ? [{ id: "equipment" as const, title: `EQUIPMENT ${equipmentChoices.length}`, accessibleName: `Equipment, ${equipmentChoices.length} eligible cards`, choices: equipmentChoices }] : []),
        ...(judgementChoices.length ? [{ id: "judgement" as const, title: `JUDGEMENT ${judgementChoices.length}`, accessibleName: `Judgement, ${judgementChoices.length} eligible cards`, choices: judgementChoices }] : []),
      ];
    })()
    : [];
  const submitWithLocalTargetPreview = async (submit: () => Promise<boolean>) => {
    const targetId = [...localTargetSelection.selectedTargetIds].reverse().find((id) => id !== room.meId);
    if (!targetId) {
      closeOpponentInspection(false);
      return submit();
    }
    const submission: LocalTargetPreviewSubmission = {
      targetId,
      presentationKey: presentationViewKey(clientPresentation),
      actionRevision: room.actionRevision ?? "",
      currentActionKey: currentActionViewKey(room.currentAction),
    };
    closeOpponentInspection(false);
    setSubmittedTargetPreview(submission);
    const accepted = await submit();
    if (!accepted) setSubmittedTargetPreview((current) => current === submission ? null : current);
    return accepted;
  };
  const triggerHasProviderCancelSurface = Boolean(triggerTargetMode && selectedTriggerOption && !heroTriggerEffectIds.has(selectedTriggerOption.effectId));
  const normalHasProviderCancelSurface = Boolean(wushengMode === "play" || longdanMode === "play" || serpentMode);
  const resetLocalTargetFlow = (flow: LocalTargetFlow) => {
    setLocalPlayTargetNotice(null);
    closeOpponentInspection(false);
    setTargetIds([]);
    if (flow === "normal") {
      setSelected(""); setWushengMode(null); setLongdanMode(null);
      return;
    }
    if (flow === "serpent") {
      setSerpentMode(false); setSerpentSelected([]); setSelected("");
      return;
    }
    if (flow === "active-skill") {
      activeSkillDraftController.cancel(); setSelected("");
      return;
    }
    if (flow === "borrowed-sword") {
      setBorrowedSwordTargetId("");
      return;
    }
    responseDraft.clearProvider(); setSelected(""); setSerpentSelected([]); setTriggerSelectedKeys([]); setTriggerChoice("");
    setWushengMode(null); setLongdanMode(null); setSerpentMode(false);
  };
  const clearLocalPrecommitDrafts = () => {
    setLocalPlayTargetNotice(null);
    closeOpponentInspection(false);
    setSelected(""); setTargetIds([]); setSerpentSelected([]); setTriggerSelectedKeys([]); setTriggerChoice("");
    responseDraft.clearProvider(); setSerpentMode(false); setWushengMode(null); setLongdanMode(null);
    activeSkillDraftController.clear();
  };
  const clearResponseCrossControllerDrafts = () => {
    setLocalPlayTargetNotice(null);
    closeOpponentInspection(false);
    setTriggerSelectedKeys([]);
    setTriggerChoice("");
    activeSkillDraftController.clear();
  };
  const cancelTargetCardPicker = () => {
    if (busy || presentationBusy && !responseDecisionReady) return;
    if (activeSkillOption?.selection?.type === "target_cards") resetLocalTargetFlow("active-skill");
    else { setTriggerSelectedKeys([]); targetCardPickerSubmissionRef.current = ""; }
  };
  const submitTargetCardPicker = async (keys: string[]) => {
    if (!targetCardPickerOption || !targetCardPickerSelection || busy || !responseDecisionReady || !canUseAction(room.currentAction, "trigger")) return;
    const selectedKeys = keys.filter((key) => targetCardPickerSelection.eligibleKeys.includes(key));
    if (selectedKeys.length !== keys.length || selectedKeys.length < targetCardPickerSelection.min || selectedKeys.length > targetCardPickerSelection.max) return;
    const submissionKey = `${room.actionRevision ?? ""}|${targetCardPickerOption.effectId}|${selectedKeys.join("|")}`;
    if (targetCardPickerSubmissionRef.current === submissionKey) return;
    targetCardPickerSubmissionRef.current = submissionKey;
    const accepted = await onAction("trigger", { providerId: targetCardPickerOption.effectId, cardKeys: selectedKeys });
    if (!accepted) targetCardPickerSubmissionRef.current = "";
  };
  const submitCombinedChoice = async (choice: string, keys: string[]) => {
    if (!combinedChoiceTriggerOption || !combinedChoiceSelection || busy || !responseDecisionReady || !canUseAction(room.currentAction, "trigger")) return;
    const eligibleChoice = combinedChoiceSelection.choices.some((candidate) => candidate.id === choice);
    const selectedKeys = keys.filter((key) => combinedChoiceSelection.eligibleKeys.includes(key));
    if (!eligibleChoice || selectedKeys.length !== 1 || selectedKeys.length !== keys.length) return;
    const submissionKey = `${room.actionRevision ?? ""}|${combinedChoiceTriggerOption.effectId}|${choice}|${selectedKeys[0]}`;
    if (triggerChoiceSubmissionRef.current === submissionKey) return;
    triggerChoiceSubmissionRef.current = submissionKey;
    const accepted = await onAction("trigger", { providerId: combinedChoiceTriggerOption.effectId, choice, cardKeys: selectedKeys });
    if (!accepted) triggerChoiceSubmissionRef.current = "";
  };
  const cancelLocalTargetSelection = () => {
    const responseTargetSelection = responseDecisionReady && (triggerResponse || canRespond)
      && (localTargetFlow === "trigger" || localTargetFlow === "active-skill");
    const presentationBlocksCancel = presentationBusy
      && !ordinaryTurnPlayAuthorized
      && !responseTargetSelection
      && !(localTargetFlow === "active-skill" && daqiaoDeflectionSelectionActive);
    if (!localTargetSelection.selectionActive || !localTargetFlow || busy || presentationBlocksCancel) return;
    resetLocalTargetFlow(localTargetFlow);
  };
  const canUseLongdanInResponse = Boolean(me?.hero === "zhao-yun" && responseDecisionReady && longdanResponseOptions.length > 0);
  ordinaryPlayDraftTargetLifecycleInput = {
    roomCode: room.code,
    viewerId: room.meId,
    actionRevision: room.actionRevision ?? "",
    targetEligibilityModeKey,
    normalSelectionActive: normalTurnTargetSelectionActive,
    eligibleTargetIds: playTargetEligibleIds,
    borrowedSwordSelectionActive: canChooseBorrowedSword,
    borrowedSwordEligibleTargetIds,
    canUseWushengInPlay,
    canUseWushengInResponse,
    canUseLongdanInPlay,
    canUseLongdanInResponse,
    clearResponseProvider,
  };
  const wushengButtonDisabled = busy || wushengMode === null && !canUseWushengInPlay && !(responseDecisionReady && canUseWushengInResponse);
  const longdanButtonDisabled = busy || longdanMode === null && !canUseLongdanInPlay && !(responseDecisionReady && canUseLongdanInResponse);
  const heroSkillButtons: HeroSkillButtonModel[] = (localHero?.skills ?? []).map((skill) => {
    if (me?.hero === "zhuge-liang" && skill.name === "Stargazing" && privateDeckReorder) return {
      name: skill.name,
      description: skill.description,
      enabled: false,
      active: true,
    };
    if (me?.hero === "guan-yu" && skill.name === "God of War") return {
      name: skill.name,
      description: skill.description,
      enabled: !wushengButtonDisabled || Boolean(wushengMode),
      active: Boolean(wushengMode),
      retapToExit: true,
      onClick: () => {
        if (wushengMode) { clearLocalPrecommitDrafts(); return; }
        if (canUseWushengInPlay) { clearLocalPrecommitDrafts(); setWushengMode("play"); return; }
        if (canUseWushengInResponse && responseDecisionReady && canUseAction(room.currentAction, "respond") && wushengResponseOption) { clearLocalPrecommitDrafts(); responseDraft.selectExplicitProvider(wushengResponseOption.providerId); setWushengMode("response"); }
      },
    };
    if (me?.hero === "zhao-yun" && skill.name === "Braveheart") return {
      name: skill.name,
      description: skill.description,
      enabled: !longdanButtonDisabled || Boolean(longdanMode),
      active: Boolean(longdanMode),
      retapToExit: true,
      onClick: () => {
        if (longdanMode) { clearLocalPrecommitDrafts(); return; }
        if (canUseLongdanInPlay) { clearLocalPrecommitDrafts(); setLongdanMode("play"); return; }
        if (canUseLongdanInResponse && responseDecisionReady && canUseAction(room.currentAction, "respond") && longdanResponseOption) { clearLocalPrecommitDrafts(); responseDraft.selectExplicitProvider(longdanResponseOption.providerId); setLongdanMode("response"); }
      },
    };
    const responseEffectIds = HERO_SKILL_RESPONSE_IDS[me?.hero ?? ""]?.[skill.name] ?? [];
    const responseOption = (responseDecisionReady || skill.name === "First Aid" && dyingFirstAidAvailable)
      ? semanticResponseOptions.find((option) => responseEffectIds.includes(option.providerId)) ?? null
      : null;
    if (responseOption) {
      const active = Boolean(responseOption && responseProviderId === responseOption.providerId);
      return {
        name: skill.name,
        description: skill.description,
        enabled: Boolean(responseOption) || active,
        active,
        onClick: () => {
          responseDraft.toggleExplicitProvider(responseOption.providerId);
        },
      };
    }
    const effectIds = HERO_SKILL_EFFECT_IDS[me?.hero ?? ""]?.[skill.name] ?? [];
    const option = activeSkillOptions.find((candidate) => effectIds.includes(candidate.effectId));
    if (HERO_PASSIVE_SKILL_NAMES[me?.hero ?? ""]?.includes(skill.name) && !option) return {
      name: skill.name,
      description: skill.description,
      enabled: false,
      active: false,
      passive: true,
    };
    const active = Boolean(option && activeSkillDraftController.selectedEffectId === option.effectId);
    return {
      name: skill.name,
      description: skill.description,
      enabled: Boolean(option && ordinaryTurnActionAuthorized("trigger")),
      active,
      retapToExit: Boolean(option?.selection
        && ["cards", "target", "target_cards"].includes(option.selection.type)),
      onClick: option ? () => {
        if (!ordinaryTurnActionAuthorized("trigger")) return;
        if (option.selection?.type === "cards" || option.selection?.type === "target" || option.selection?.type === "target_cards") {
          const activating = activeSkillDraftController.selectedEffectId !== option.effectId;
          if (!activating && option.effectId === "diao_chan_lust") resetLocalTargetFlow("active-skill");
          else if (!activating && option.effectId === "zhou_yu_fanjian" && option.selection?.type === "target") resetLocalTargetFlow("active-skill");
          else if (!activating && option.selection?.type === "target") resetLocalTargetFlow("active-skill");
          else {
            const result = activeSkillDraftController.toggleSkill(option.effectId);
            if (result === "ignored") return;
            if (result === "cancelled") {
              setLocalPlayTargetNotice(null);
              closeOpponentInspection(false);
              setTargetIds([]);
              setSelected("");
            }
          }
          setSerpentSelected([]); setSelected(""); setTargetIds([]); setTriggerSelectedKeys([]);
        } else if (room.currentAction?.kind === "turn") {
          void runNextOperationCommit("trigger", nextOperationCommitExpectation,
            () => onAction("trigger", { providerId: option.effectId }));
        } else void onAction("trigger", { providerId: option.effectId });
      } : undefined,
    };
  });
  const responseControlsDisabled = busy || !responseDecisionReady || sharedWindowExpired;
  const triggerControlsDisabled = responseControlsDisabled || !canUseAction(room.currentAction, "trigger");
  const physicalResponseControlsDisabled = responseControlsDisabled || !genericResponse;
  const genericTriggerPrecommitOption = triggerResponse && responseProviderId
    ? genericTriggerOptions.find((option) => option.effectId === responseProviderId && (option.selection?.type === "cards" || option.selection?.type === "target")) ?? null
    : null;
  const genericResponsePrecommitOption = canRespond && responseProviderId
    ? genericResponseOptions.find((option) => option.providerId === responseProviderId && option.selection?.type === "cards") ?? null
    : null;
  const genericPrecommitOption = genericTriggerPrecommitOption ?? genericResponsePrecommitOption;
  const genericPrecommitOwnerId = genericTriggerPrecommitOption?.effectId ?? genericResponsePrecommitOption?.providerId ?? "";
  const genericPrecommitScope = genericPrecommitOption
    ? createLocalPrecommitScope("provider", genericPrecommitOwnerId)
    : null;
  const genericPrecommitConfirmEnabled = genericTriggerPrecommitOption
    ? genericTriggerPrecommitOption.selection?.type === "target" ? triggerTargetComplete : triggerSubmissionComplete
    : Boolean(genericResponsePrecommitOption && canUseAction(room.currentAction, "respond") && responseSelectionComplete);
  const genericPrecommitControls = derivePrecommitOwnerControls({
    ownerPresent: Boolean(genericPrecommitOption),
    scope: genericPrecommitScope,
    available: Boolean(genericTriggerPrecommitOption && canUseAction(room.currentAction, "trigger") || genericResponsePrecommitOption && canUseAction(room.currentAction, "respond")),
    selected: Boolean(genericPrecommitOption),
    selectionType: genericPrecommitOption?.selection?.type ?? null,
    retapSupported: Boolean(genericPrecommitOption?.selection),
    busy: responseControlsDisabled,
    confirmEnabled: genericPrecommitConfirmEnabled,
    localCancelAvailable: localTargetSelection.canCancel,
    existingPrimaryLabel: "Confirm",
    existingPrimaryEnabled: genericPrecommitConfirmEnabled,
  });
  const activeHarvestSelection = canChooseHarvest
    && harvestDraft?.viewerId === room.meId
    && harvestDraft.actorId === room.pendingHarvest?.actorId
    && harvestDraft.actionRevision === (room.actionRevision ?? "")
    && room.pendingHarvest?.availableIds.includes(harvestDraft.cardId)
    ? harvestDraft.cardId
    : "";
  const activeHarvestSubmission = canChooseHarvest
    && harvestSubmitting?.roomCode === room.code
    && harvestSubmitting.viewerId === room.meId
    && harvestSubmitting.actorId === room.pendingHarvest?.actorId
    && harvestSubmitting.actionRevision === (room.actionRevision ?? "")
    ? harvestSubmitting
    : null;
  const harvestSelectedCard = room.pendingHarvest?.revealed.find((choice) => choice.id === activeHarvestSelection);
  const toggleHarvestSelection = (cardId: string) => {
    const pending = room.pendingHarvest;
    if (!canChooseHarvest || !pending) return;
    const actionRevision = room.actionRevision ?? "";
    setHarvestDraft((current) => current?.viewerId === room.meId
      && current.actorId === pending.actorId
      && current.actionRevision === actionRevision
      && current.cardId === cardId
      ? null
      : { viewerId: room.meId, actorId: pending.actorId, actionRevision, cardId });
  };
  const confirmHarvestChoice = async () => {
    if (!canChooseHarvest || !harvestSelectedCard || !me) return;
    const submission = {
      roomCode: room.code,
      viewerId: room.meId,
      actorId: room.pendingHarvest!.actorId,
      actionRevision: room.actionRevision ?? "",
      cardId: harvestSelectedCard.id,
      playerId: me.id,
      playerName: me.name,
    };
    setHarvestSubmitting(submission);
    setHarvestDraft(null);
    const accepted = await onAction("choose_harvest", { cardId: submission.cardId });
    if (!accepted) setHarvestSubmitting(null);
  };
  const livePendingSelfTargetEvents = pendingSelfTargetActionWindow(pendingSelfTargetActionWindowInput);
  const livePendingSelfTargetStartId = livePendingSelfTargetEvents[0]?.id ?? "";
  const effectiveSelfTargetStartId = livePendingSelfTargetStartId || selfTargetWindowStartId;
  const scopedTimelineSelfTargetEvents = (effectiveSelfTargetStartId ? timelineEventsFrom(room.timeline, effectiveSelfTargetStartId) : livePendingSelfTargetEvents).filter(retainsAtPlayer);
  const scopedSelfTargetEventIds = new Set(scopedTimelineSelfTargetEvents.map((event) => event.id));
  const scopedSelfTargetCardIds = new Set(scopedTimelineSelfTargetEvents.flatMap(eventCards).map((item) => item.id));
  const scopedLocalSelfTargetEvents = effectiveSelfTargetStartId
    ? selfTargetWindowEvents.filter((event) => scopedSelfTargetEventIds.has(event.id)
      || eventCards(event).some((item) => scopedSelfTargetCardIds.has(item.id))
      || event.id === optimisticPlay?.id)
    : selfTargetWindowEvents;
  const publicJudgementCardIds = new Set(room.players.flatMap((player) => player.judgementCards.map((item) => item.id)));
  const activeSelfTargetWindowEvents = [...scopedTimelineSelfTargetEvents, ...scopedLocalSelfTargetEvents].filter(retainsAtPlayer)
    .filter((event) => !validatedJudgementTransitionSourceEventIds.has(event.id)
      && !validatedPublicDiscardTransitionEventIds.has(event.id)
      && !validatedPublicHandRevealTransitionEventIds.has(event.id)
      && !eventCards(event).some((item) => publicJudgementCardIds.has(item.id)))
    .filter((event, index, all) => all.findIndex((candidate) => candidate.id === event.id || event.type === "card" && candidate.type === "card" && candidate.card.id === event.card.id) === index);
  const currentPublicEventPresentation = activeEvent ?? optimisticPlay;
  const processedEventIds = new Set(processedTimelineKey.split("|"));
  const pendingPresentationEvents = [optimisticPlay, activeEvent, ...eventQueue, ...room.timeline.filter((event) => !processedEventIds.has(event.id))].filter((event): event is GameEvent => Boolean(event));
  const pendingEquipmentArrivalClaims = room.presentationSnapshot
    ? [...new Map(pendingPresentationEvents.flatMap((event) => {
      if (!isCommittedPublicEquipmentPlay(event) || presentedEventIds.has(event.id)) return [];
      const route = routePublicEquipmentTransition({
        event, players: room.players, snapshot: room.presentationSnapshot, clientView: clientPresentation,
        roomCode: room.code, viewerId: room.meId, committedPublicFact: queuedPublicH4Facts.get(event.id),
        retiredTransitionIds: [...presentedEventIds],
      });
      return route?.kind === "zone-transition" && route.destination === "EQUIPMENT" ? [[route.eventId, route] as const] : [];
    })).values()]
    : [];
  const pendingEquipmentArrivalCardIds = new Set(pendingEquipmentArrivalClaims.map((claim) => claim.physicalCardId));
  const markPublicJudgementTransitionPresented = useCallback((transition: Extract<PublicPresentationRoute, { kind: "zone-transition" }>) => {
    if (transition.scope.roomCode !== room.code || transition.scope.viewerId !== room.meId
      || !activeEvent || activeEvent.id !== transition.eventId || !isM3JudgementTransitionEvent(activeEvent)) return;
    const refreshed = room.presentationSnapshot ? routePublicJudgementTransition({
      event: activeEvent, timeline: room.timeline, snapshot: room.presentationSnapshot, clientView: clientPresentation,
      roomCode: room.code, viewerId: room.meId, retiredTransitionIds: [...presentedEventIds],
    }) : null;
    if (refreshed?.kind !== "zone-transition" || refreshed.claimId !== transition.claimId
      || !publicJudgementTransitionMatches(activeEvent, transition)) return;
    setPresentedEventIds((ids) => ids.has(transition.eventId) ? ids : new Set([...ids, transition.eventId]));
    setActiveEvent((currentEvent) => currentEvent?.id === transition.eventId ? null : currentEvent);
    // Queue setters are stable native useState dispatches returned by the lifecycle hook; preserve the original callback dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEvent, clientPresentation, presentedEventIds, room.code, room.meId, room.presentationSnapshot, room.timeline]);
  const markPublicDiscardTransitionPresented = useCallback((transition: PublicDiscardTransitionRoute) => {
    if (transition.scope.roomCode !== room.code || transition.scope.viewerId !== room.meId
      || !activeEvent || activeEvent.id !== transition.eventId) return;
    const refreshed = routePublicDiscardTransition({
      event: activeEvent as PublicDiscardTimelineEvent,
      timeline: room.timeline as readonly PublicDiscardTimelineEvent[],
      roomCode: room.code,
      viewerId: room.meId,
      retiredTransitionIds: [...presentedEventIds],
    });
    if (!refreshed || refreshed.claimId !== transition.claimId
      || JSON.stringify(refreshed.transitions) !== JSON.stringify(transition.transitions)) return;
    setPresentedEventIds((ids) => ids.has(transition.eventId) ? ids : new Set([...ids, transition.eventId]));
    setActiveEvent((currentEvent) => currentEvent?.id === transition.eventId ? null : currentEvent);
    // Queue setters are stable native useState dispatches returned by the lifecycle hook; preserve the original callback dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEvent, presentedEventIds, room.code, room.meId, room.timeline]);
  useEffect(() => {
    const announcement = latestPublicDiscardAnnouncement;
    const current = activeEvent as (GameEvent & { publicSequence?: number }) | null;
    if (!announcement || !current || current.id === announcement.eventId
      || !Number.isSafeInteger(current.publicSequence) || (current.publicSequence ?? -1) <= announcement.order
      || current.type === "message" || presentedEventIds.has(announcement.eventId)) return;
    setPresentedEventIds((ids) => ids.has(announcement.eventId) ? ids : new Set([...ids, announcement.eventId]));
    // Queue setter is a stable native useState dispatch returned by the lifecycle hook; preserve the original effect dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEvent, latestPublicDiscardAnnouncement, presentedEventIds]);
  const markPublicHandRevealTransitionPresented = useCallback((transition: PublicHandRevealTransitionRoute) => {
    if (transition.scope.roomCode !== room.code || transition.scope.viewerId !== room.meId
      || !activeEvent || activeEvent.id !== transition.eventId) return;
    const refreshed = routePublicHandRevealTransition({
      event: activeEvent as PublicHandRevealTimelineEvent,
      timeline: room.timeline as readonly PublicHandRevealTimelineEvent[],
      roomCode: room.code,
      viewerId: room.meId,
      retiredTransitionIds: [...presentedEventIds],
    });
    if (!refreshed || refreshed.claimId !== transition.claimId
      || refreshed.physicalCardId !== transition.physicalCardId
      || refreshed.sourcePlayerId !== transition.sourcePlayerId
      || refreshed.destinationPlayerId !== transition.destinationPlayerId) return;
    recordAttackDodgeUxTrace("public-hand-reveal-lifecycle", { status: "retired", roomCode: room.code, viewerId: room.meId, eventId: transition.eventId, physicalCardId: transition.physicalCardId, claimId: transition.claimId });
    setPresentedEventIds((ids) => ids.has(transition.eventId) ? ids : new Set([...ids, transition.eventId]));
    setActiveEvent((currentEvent) => currentEvent?.id === transition.eventId ? null : currentEvent);
    // Queue setters are stable native useState dispatches returned by the lifecycle hook; preserve the original callback dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEvent, presentedEventIds, room.code, room.meId, room.timeline]);
  const judgementInFlight = new Set([
    ...pendingPresentationEvents.flatMap((event) => settlesInJudgement(event)
      && !(completedPriorJudgementPlayReveal?.sourceEventId === event.id
        && completedPriorJudgementPlayReveal.physicalCardId === event.card.id) ? [event.card.id] : []),
    ...(activeJudgementZoneTransition?.destination === "JUDGEMENT" && !completedPriorJudgementPlayReveal
      ? [activeJudgementZoneTransition.physicalCardId] : []),
  ]);
  const normalDrawProofCurrent = !readPrivateProofClock || Boolean(readPrivateProofClock()
    && normalDrawPresentation && (normalDrawPresentation.visibleSinceMs !== null || privateTransferInClockWindow({
      committedAt: normalDrawPresentation.proofCommittedAt, revealUntil: normalDrawPresentation.proofExpiresAtServerMs ?? 0,
    }, readPrivateProofClock())));
  const normalDrawView = normalDrawPresentationView({
    state: normalDrawProofCurrent ? normalDrawPresentation : null,
    roomCode: room.code,
    viewerId: room.meId,
    activeEventId: activeEvent?.id,
    queuedEventId: eventQueue[0]?.id,
    fallbackCards: privateDrawCards,
    hasActiveEvent: Boolean(activeEvent),
    queuedEventCount: eventQueue.length,
    now: privatePresentationNow(readPrivateProofClock),
  });
  const normalDrawVisible = normalDrawView.visible;
  const visiblePrivateDrawCards = normalDrawView.cards;
  const privateDrawVisible = normalDrawView.stageVisible;
  const normalDrawStageEventIdValue = normalDrawStageEventId(normalDrawVisible, normalDrawPresentation);
  const privateDrawLocalDeadline = normalDrawVisible
    ? normalDrawPresentation?.visibleSinceMs !== null && normalDrawPresentation?.visibleSinceMs !== undefined
      ? normalDrawPresentation.visibleSinceMs + UI_TIMING.privateDraw
      : normalDrawPresentation?.expiresAtWallMs ?? privatePresentationNow(readPrivateProofClock)
    : privateDrawArrivals.length ? Math.min(...privateDrawArrivals.map((receipt) => receipt.releaseAtWallMs)) : privatePresentationNow(readPrivateProofClock);
  const publicResponseWindow = room.phase === "response" && responseDeadline > 0 && (room.currentAction?.kind === "response" || responseDecisionReady && Boolean(room.actionPlayerId));
  const seatCountdown = publicResponseWindow ? { kind: "response" as const, key: `response-${responseDeadline}`, durationMs: 0, deadline: responseDeadline, label: "Response Time" }
    : room.pendingHarvest?.countdownUntil ? { kind: "harvest" as const, playerId: room.pendingHarvest.actorId, key: `harvest-${room.pendingHarvest.actorId}-${room.pendingHarvest.countdownUntil}`, durationMs: 0, deadline: room.pendingHarvest.countdownUntil, label: room.pendingHarvest.complete ? "Closing" : "Choosing" }
    : rescueDecisionReady && room.pendingDying?.deadline ? { kind: "rescue" as const, playerId: room.actionPlayerId ?? room.meId, key: `rescue-${room.pendingDying.deadline}`, durationMs: 0, deadline: room.pendingDying.deadline, label: "Rescue" }
    : null;
  const publicCountdownNow = actionClock?.read()?.lower ?? null;
  const publicCountdownVisible = !actionClock || publicCountdownNow !== null;
  const publicCountdownVisibleAt = room.phase === "response" && room.responseCountdownVisibleAt
    ? room.responseCountdownVisibleAt : 0;
  const renderPublicCountdown = (countdown: NonNullable<typeof seatCountdown>, responseTimer = false, compactEvent = false) => {
    if (!publicCountdownVisible) return null;
    return actionClock
      ? <ClockCountdown key={countdown.key} readNow={readDeadlineTime} deadline={countdown.deadline} visibleAt={publicCountdownVisibleAt} label={countdown.label} responseTimer={responseTimer} compactEvent={compactEvent} />
      : <Countdown key={countdown.key} durationMs={countdown.durationMs} deadline={countdown.deadline} visibleAt={publicCountdownVisibleAt} label={countdown.label} responseTimer={responseTimer} compactEvent={compactEvent} />;
  };
  // Keep the private presentation clock mounted while a real response or
  // Harvest deadline owns the one visible countdown; never restart its clock.
  const privateDrawTimer = readPrivateProofClock
    ? privateDrawVisible && seatCountdown?.kind !== "response" && seatCountdown?.kind !== "harvest"
      ? <ClockCountdown key={visiblePrivateDrawCards.map((card) => card.id).join("-")} readNow={() => performance.now()} deadline={privateDrawLocalDeadline} label="Cards close in" compactEvent /> : null
    : <PrivateDrawCountdown cards={visiblePrivateDrawCards} visible={privateDrawVisible} deadline={privateDrawLocalDeadline} seat={seatCountdown} durationMs={UI_TIMING.privateDraw} />;
  const harvestEventTimer = publicCountdownVisible && seatCountdown?.kind === "harvest"
    ? renderPublicCountdown(seatCountdown, false, true)
    : null;
  // Legacy seat positioning remains available through the "--countdown-x" and "--countdown-y" table tokens.
  useEffect(() => { onActionRef.current = onAction; }, [onAction]);
  useEffect(() => {
    const previousNormalDraw = privateDrawPresentation.normalDraw;
    if (previousNormalDraw && (previousNormalDraw.roomCode !== room.code || previousNormalDraw.viewerId !== room.meId
      || previousNormalDraw.instance !== sessionInstance)) {
      rememberPrivateHandTransfers(previousNormalDraw.roomCode, previousNormalDraw.viewerId, previousNormalDraw.transferIds, previousNormalDraw.instance);
      setPrivateDrawPresentation((current) => withNormalDrawPresentation(current, null));
    }
    const seenTransferIds = readSeenPrivateHandTransfers(room.code, room.meId, sessionInstance);
    const knownHand = knownHandCards.current;
    const previousHandBaseline = knownHand?.roomCode === room.code && knownHand.instance === sessionInstance
      && (sessionInstance === null || knownHand.viewerId === room.meId)
      ? knownHand.baseline
      : baselineHand(room.meId, [], []);
    const proofNow = privateTransferClockTime(readPrivateProofClock, room.serverNow ?? Date.now());
    const result = updatePrivateHand(previousHandBaseline, room.meId, room.myHand, privateHandEventsAtClock(privateHandEvents, readPrivateProofClock), {
      now: proofNow,
      seenTransferIds,
    });
    knownHandCards.current = { roomCode: room.code, viewerId: room.meId, instance: sessionInstance, baseline: result.baseline };
    if (result.switched) {
      rememberPrivateHandTransfers(room.code, room.meId, result.ignoredTransferIds, sessionInstance);
      admitPrivateHandArrivalReceipts(result.presentedTransfers, result.drawn, proofNow);
      setPrivateDrawPresentation({ playerId: room.meId, normalDraw: null });
      cardInfoReturnFocusRef.current = null;
      setInfoCard(null); setInfoCardSourceIdentity(null); setTriggerSelectedKeys([]);
      return;
    }
    const normalDrawBatch = normalDrawPresentationBatch({
      viewerId: room.meId,
      transfers: result.presentedTransfers,
      cards: result.drawn,
      events: room.timeline,
      publicFacts: [
        ...(room.presentationSnapshot?.publicEventFacts ?? []),
        ...(room.presentationSnapshot?.retainedPublicEventFacts ?? []),
      ],
    });
    const rootLinkedNormalTransferIds = new Set(normalDrawCandidateTransferIds(result.presentedTransfers, room.timeline, room.meId));
    const pairedNormalTransferIds = new Set(normalDrawBatch?.transferIds ?? []);
    const unpairedNormalTransferIds = [...rootLinkedNormalTransferIds].filter((transferId) => !pairedNormalTransferIds.has(transferId));
    if (unpairedNormalTransferIds.length) retirePrivateHandArrivalTransfers(unpairedNormalTransferIds);
    if (normalDrawBatch) {
      if (normalDrawPresentation && normalDrawPresentation.eventId !== normalDrawBatch.eventId) {
        rememberPrivateHandTransfers(normalDrawPresentation.roomCode, normalDrawPresentation.viewerId, normalDrawPresentation.transferIds, normalDrawPresentation.instance);
      }
      const expiresAtWallMs = privatePresentationNow(readPrivateProofClock) + Math.max(0, normalDrawBatch.expiresAt - proofNow);
      const normalTransfers = result.presentedTransfers.filter((transfer) => normalDrawBatch.transferIds.includes(transfer.transferId));
      setPrivateDrawPresentation((state) => withNormalDrawPresentation(state, (current) => current?.roomCode === room.code && current.viewerId === room.meId && current.instance === sessionInstance
        && current.eventId === normalDrawBatch.eventId
        && JSON.stringify(current.transferIds) === JSON.stringify(normalDrawBatch.transferIds)
        ? current
        : {
          roomCode: room.code,
          viewerId: room.meId,
          instance: sessionInstance,
          eventId: normalDrawBatch.eventId,
          cards: normalDrawBatch.cards,
          transferIds: normalDrawBatch.transferIds,
          expiresAtWallMs,
          proofCommittedAt: Math.max(...normalTransfers.map((transfer) => transfer.committedAt)),
          proofExpiresAtServerMs: normalDrawBatch.expiresAt,
          visibleSinceMs: null,
        }));
    }
    const nonNormalTransferIds = new Set([...pairedNormalTransferIds, ...rootLinkedNormalTransferIds]);
    const genericTransfers = result.presentedTransfers.filter((transfer) => !nonNormalTransferIds.has(transfer.transferId));
    const genericCardIds = new Set(genericTransfers.map((transfer) => transfer.cardId));
    const genericDrawn = result.drawn.filter((card) => genericCardIds.has(card.id));
    if (genericDrawn.length) admitPrivateHandArrivalReceipts(genericTransfers, genericDrawn, proofNow);
  }, [room.code, room.meId, room.myHand, room.serverNow, room.timeline, room.presentationSnapshot?.publicEventFacts, room.presentationSnapshot?.retainedPublicEventFacts, privateHandEvents, normalDrawPresentation, privateDrawPresentation.normalDraw, sessionInstance, readPrivateProofClock, admitPrivateHandArrivalReceipts, retirePrivateHandArrivalTransfers]);
  useEffect(() => {
    if (queuedPublicH4RoomCode.current !== room.code) {
      queuedPublicH4RoomCode.current = room.code;
      setQueuedPublicH4Facts(new Map());
    }
    const noticeScopeKey = JSON.stringify([room.code, room.meId]);
    if (effectNoticeScope.current !== noticeScopeKey) {
      effectNoticeScope.current = noticeScopeKey;
      seenEvents.current = new Set((room.timeline ?? []).map((event) => event.id));
      pendingGroupSettlementEventIds.current.clear();
      seenDiaoChanNoticeEventIds.current = new Set((room.presentationSnapshot?.diaoChanSkillNotices ?? []).map((notice) => notice.eventId));
      setProcessedTimelineKey(timelineKey);
      setEffectNotices([]);
    }
    const currentPublicEventFacts = room.presentationSnapshot?.publicEventFacts ?? [];
    const retainedPublicEventFacts = room.presentationSnapshot?.retainedPublicEventFacts ?? [];
    const projectedPublicH4Facts = uniquePublicH4Facts([
      ...currentPublicEventFacts,
      ...retainedPublicEventFacts,
    ].filter((fact) => fact.rootEventId && isPublicInteractionOutcomeFact(fact)));
    const projectedPublicH4FactsById = new Map(projectedPublicH4Facts.map((fact) => [fact.eventId, fact]));
    const fresh = (room.timeline ?? []).filter((event) => !seenEvents.current.has(event.id));
    fresh.forEach((event) => seenEvents.current.add(event.id));
    const freshPublicEvents = fresh.filter((event) => event.presentation !== false && !("privateToPlayerId" in event && event.privateToPlayerId));
    const freshPublicEventIds = new Set(freshPublicEvents.map((event) => event.id));
    const drawRootFactIds = new Set(freshPublicEvents.flatMap((event) => {
      const rootEventId = event.type === "message" ? event.publicFact?.rootEventId : undefined;
      return typeof rootEventId === "string" ? [rootEventId] : [];
    }));
    const drawFactIds = new Set([...freshPublicEventIds, ...drawRootFactIds]);
    const drawJourneyFacts = (facts: readonly unknown[]) => facts.flatMap((fact) => {
      const narrow = narrowPublicDrawFact(fact);
      const eventId = narrow?.eventId;
      return typeof eventId === "string" && drawFactIds.has(eventId) ? [narrow] : [];
    });
    const drawTimelineMetadata: PublicDrawTimelineMetadata[] = (room.timeline ?? []).flatMap((event) => {
      if (event.presentation === false || ("privateToPlayerId" in event && event.privateToPlayerId)) return [];
      const common = {
        id: event.id,
        type: event.type,
        ...(typeof event.publicSequence === "number" ? { publicSequence: event.publicSequence } : {}),
        ...(typeof event.resolutionId === "string" ? { resolutionId: event.resolutionId } : {}),
        ...(event.presentation !== undefined ? { presentation: event.presentation } : {}),
        ...(event.type === "message" && event.initialDeal === true ? { initialDeal: true } : {}),
        ...(event.actorId !== undefined ? { actorId: event.actorId } : {}),
      };
      if (event.type === "message") return [{
        ...common,
        ...(event.finalResult !== undefined ? { finalResult: event.finalResult } : {}),
        ...(event.effectNotice !== undefined ? { effectNotice: event.effectNotice } : {}),
        ...(event.publicFact ? { publicFact: narrowPublicDrawFact(event.publicFact) } : {}),
      }];
      const hasRawRootFact = Boolean(event.publicFact);
      return [{
        ...common,
        action: event.action,
        ...(event.type === "card" ? { cardKind: event.card.kind } : {}),
        ...(hasRawRootFact ? { publicFactPresent: true } : {}),
        ...(event.publicFact ? { publicFact: narrowPublicDrawFact(event.publicFact) } : {}),
      }];
    });
    const drawTurnEpoch = room.publicPresentationTurn?.epoch;
    const projectedDrawJourney = projectPublicDrawJourney({
      scope: {
        roomCode: room.code, viewerId: room.meId, sessionEpoch,
        turnEpoch: Number.isSafeInteger(drawTurnEpoch) ? drawTurnEpoch! : -1,
      },
      currentFacts: drawJourneyFacts(currentPublicEventFacts),
      retainedFacts: drawJourneyFacts(retainedPublicEventFacts),
      timeline: drawTimelineMetadata,
      freshEventIds: freshPublicEventIds,
      publicOpponentIds: new Set(room.players.filter((player) => player.id !== room.meId).map((player) => player.id)),
    });
    const newestFreshPublicOrder = freshPublicEvents.reduce((latest, event) => {
      const sequence = event.publicSequence;
      return Number.isSafeInteger(sequence) ? Math.max(latest, sequence as number) : latest;
    }, -1);
    const hasUnorderedFreshPublicAction = freshPublicEvents.some((event) => !Number.isSafeInteger(event.publicSequence)
      && (event.type !== "message" || Boolean(event.publicFact)));
    setPublicDrawJourneyCandidate((current) => {
      if (projectedDrawJourney && (!current || projectedDrawJourney.order >= current.order)) return projectedDrawJourney;
      if (current && (newestFreshPublicOrder > current.order || hasUnorderedFreshPublicAction)) return null;
      return current;
    });
    fresh.forEach((event) => {
      if (event.type === "message" && event.finalResult === true && event.publicGroupSettlement?.semantics === "PROVEN") {
        pendingGroupSettlementEventIds.current.add(event.id);
      }
    });
    const freshSkillSettlements = fresh.flatMap((event) => {
      if (event.type !== "message") return [];
      const proofs = skillEffectSettlements.filter((proof) => proof.eventId === event.id);
      if (proofs.length !== 1) return [];
      const proof = proofs[0];
      const eventProof = event.publicSkillEffectSettlement;
      return eventProof?.semantics === proof.semantics && eventProof.effectId === proof.effectId
        && eventProof.rootEventId === proof.rootEventId && eventProof.sourceId === proof.sourceId
        && eventProof.targetId === proof.targetId && eventProof.outcome === proof.outcome
        ? [proof]
        : [];
    });
    if (freshSkillSettlements.length === 1) setActiveSkillEffectSettlement({ eventId: freshSkillSettlements[0].eventId, exiting: false });
    const freshDismantleSettlements = fresh.flatMap((event) => {
      if (event.type !== "card" || event.action !== "discard") return [];
      const proofs = dismantleSettlements.filter((proof) => proof.eventId === event.id);
      if (proofs.length !== 1) return [];
      const proof = proofs[0];
      const eventProof = event.publicDismantleSettlement;
      return eventProof?.semantics === proof.semantics && eventProof.rootEventId === proof.rootEventId
        && eventProof.rootResolutionId === proof.rootResolutionId && eventProof.sourceId === proof.sourceId
        && eventProof.targetId === proof.targetId && eventProof.outcome === proof.outcome
        ? [proof]
        : [];
    });
    if (freshDismantleSettlements.length === 1) {
      const settlement = freshDismantleSettlements[0];
      const settlementEvents = room.timeline.filter((event) => event.id === settlement.eventId);
      const source = room.players.find((player) => player.id === settlement.sourceId);
      const sourceSeat = source?.seat;
      const identity = publicDismantleSettlementIdentityFromEvent({
        roomCode: room.code,
        eventId: settlement.eventId,
        rootEventId: settlement.rootEventId,
        actionRevision: room.actionRevision ?? null,
        turnSeat: room.turnSeat,
        sourceSeat: typeof sourceSeat === "number" ? sourceSeat : Number.NaN,
        status: room.status,
        event: settlementEvents.length === 1 ? settlementEvents[0] : null,
      });
      if (identity) {
        const retirementReason = publicDismantleSettlementRetirementReason(identity, {
          roomCode: room.code,
          status: room.status,
          actionRevision: room.actionRevision ?? null,
          turnSeat: room.turnSeat,
          liveRootEventId: clientPresentation.rootAction?.rootEventId ?? null,
          latestPublicSequence: latestDismantleSettlementPublicSequence,
        }, retiredDismantleSettlementIds.current);
        if (!retirementReason) setActiveDismantleSettlement({
          ...identity, exiting: false, journeySettled: false, h4VisibleSinceMs: null,
        });
        else retiredDismantleSettlementIds.current.add(publicDismantleSettlementRetirementKey(identity));
      }
    }
    const freshCardAcquisitionProofs = freshCardAcquisitionSettlements(fresh, cardAcquisitionSettlements);
    if (freshCardAcquisitionProofs.length === 1) setActiveStealSettlement({
      eventId: freshCardAcquisitionProofs[0].eventId,
      roomCode: room.code,
      rootEventId: freshCardAcquisitionProofs[0].rootEventId,
      actionRevision: room.actionRevision ?? null,
      exiting: false,
      journeySettled: false,
      h4VisibleSinceMs: null,
    });
    const freshAttackHitSettlements = fresh.flatMap((event) => {
      if (event.type !== "message") return [];
      const proofs = attackHitSettlements.filter((proof) => proof.eventId === event.id);
      if (proofs.length !== 1) return [];
      const proof = proofs[0];
      const eventProof = event.publicAttackHitSettlement;
      if (!eventProof || eventProof.semantics !== proof.semantics || eventProof.rootEventId !== proof.rootEventId || eventProof.rootResolutionId !== proof.rootResolutionId
        || eventProof.sourceId !== proof.sourceId || eventProof.targetId !== proof.targetId || eventProof.outcome !== proof.outcome
        || persistedRetiredAttackDodgeEvents.has(proof.eventId) || persistedRetiredAttackDodgeEvents.has(proof.rootEventId)) return [];
      const settlementEvents = room.timeline.filter((candidate) => candidate.id === proof.eventId);
      const rootEvents = room.timeline.filter((candidate) => candidate.id === proof.rootEventId);
      if (settlementEvents.length !== 1 || rootEvents.length !== 1 || rootEvents[0].type !== "card") return [];
      const settlementIndex = room.timeline.findIndex((candidate) => candidate.id === proof.eventId);
      const publicActionEventIds = attackDodgePublicActionEvents(room.timeline)
        .filter((candidate) => candidate.timelineIndex <= settlementIndex)
        .map((candidate) => candidate.eventId);
      return [{ proof, lifecycle: {
        roomCode: room.code,
        instance: sessionInstance,
        sessionEpoch,
        phase: room.phase,
        turnSeat: room.turnSeat,
        eventId: proof.eventId,
        rootEventId: proof.rootEventId,
        rootResolutionId: proof.rootResolutionId,
        rootCardId: rootEvents[0].card.id,
        targetId: proof.targetId,
        publicActionEventIds,
      } }];
    });
    if (freshAttackHitSettlements.length === 1) setActiveAttackHitSettlement({
      eventId: freshAttackHitSettlements[0].proof.eventId,
      exiting: false,
      firstRenderedAt: null,
      lifecycle: freshAttackHitSettlements[0].lifecycle,
    });
    const freshGroupSettlements = [...pendingGroupSettlementEventIds.current].flatMap((eventId) => {
      const matchingEvents = room.timeline.filter((event) => event.id === eventId);
      if (matchingEvents.length !== 1 || matchingEvents[0].type !== "message") return [];
      const event = matchingEvents[0];
      const proofs = clientPresentation.groupSettlements.filter((proof) => proof.eventId === event.id);
      if (proofs.length !== 1) return [];
      const proof = proofs[0];
      const eventProof = event.publicGroupSettlement;
      return eventProof?.semantics === proof.semantics && eventProof.rootEventId === proof.rootEventId
        && eventProof.rootResolutionId === proof.rootResolutionId && eventProof.interactionId === proof.interactionId
        && eventProof.groupFrameId === proof.groupFrameId && eventProof.sourceId === proof.sourceId
        && eventProof.cardKind === proof.cardKind
        && JSON.stringify(eventProof.participants) === JSON.stringify(proof.participants)
        ? [proof]
        : [];
    });
    if (pendingGroupSettlementEventIds.current.size > 0) {
      recordAttackDodgeUxTrace("group-settlement-handoff", {
        timelineFinalEventIds: room.timeline.flatMap((event) => event.type === "message" && event.finalResult === true
          && event.publicGroupSettlement?.semantics === "PROVEN" ? [event.id] : []),
        pendingEventIds: [...pendingGroupSettlementEventIds.current],
        projectedEventIds: clientPresentation.groupSettlements.map((proof) => proof.eventId),
        activeEventId: activeGroupSettlement?.eventId ?? null,
        activationEventId: freshGroupSettlements.length === 1 ? freshGroupSettlements[0].eventId : null,
        proofMatchCount: freshGroupSettlements.length,
      });
    }
    if (freshGroupSettlements.length === 1) {
      pendingGroupSettlementEventIds.current.delete(freshGroupSettlements[0].eventId);
      setActiveGroupSettlementRef.current({ eventId: freshGroupSettlements[0].eventId, exiting: false });
    }
    const freshBumperHarvestSettlements = fresh.flatMap((event) => {
      if (event.type !== "message") return [];
      const proofs = clientPresentation.bumperHarvestSettlements.filter((proof) => proof.eventId === event.id);
      if (proofs.length !== 1) return [];
      const proof = proofs[0];
      const eventProof = event.publicBumperHarvestSettlement;
      return eventProof?.semantics === proof.semantics && eventProof.rootEventId === proof.rootEventId
        && eventProof.rootResolutionId === proof.rootResolutionId && eventProof.interactionId === proof.interactionId
        && eventProof.rootFrameId === proof.rootFrameId && eventProof.sourceId === proof.sourceId
        && JSON.stringify(eventProof.participants) === JSON.stringify(proof.participants)
        ? [proof]
        : [];
    });
    if (freshBumperHarvestSettlements.length === 1) setActiveBumperHarvestSettlementRef.current({ eventId: freshBumperHarvestSettlements[0].eventId, exiting: false });
    const projectedDiaoChanNotices = room.presentationSnapshot?.diaoChanSkillNotices ?? [];
    const queuedNotices = room.timeline.flatMap((event) => {
      if (event.type !== "message") return [];
      const admission = admitDiaoChanEffectNotice({
        event,
        timeline: room.timeline,
        proofs: projectedDiaoChanNotices,
        publicCardEffects: room.presentationSnapshot?.publicCardEffects ?? [],
        players: room.players,
        seenEventIds: seenDiaoChanNoticeEventIds.current,
        roomCode: room.code,
        viewerId: room.meId,
        lustFramePresentationBlocked,
      });
      if (admission.seenEventId) seenDiaoChanNoticeEventIds.current.add(admission.seenEventId);
      return admission.notice ? [admission.notice] : [];
    });
    if (queuedNotices.length) setEffectNotices((current) => mergeEffectNoticeQueue(current, queuedNotices));
    const immediatelyPresented = new Set<string>();
    const visible = fresh.filter((event) => {
      if (event.presentation === false) return false;
      // Ordinary messages remain non-blocking. A projected public H4 result
      // enters the ordered presentation queue so a poll burst cannot replace
      // its copy before every viewer gets a read turn.
      if (event.type === "message") return isM3JudgementTransitionEvent(event) || projectedPublicH4FactsById.has(event.id);
      if (event.type === "card" && settlesInJudgement(event)
        && validatedJudgementTransitionSourceEventIds.has(event.id)) {
        // Its proven zone-transition owner presents the same physical card;
        // the source event must not consume a separate invisible timer first.
        immediatelyPresented.add(event.id);
        optimisticallyPresentedCards.current.delete(event.card.id);
        if (optimisticPlay?.type === "card" && optimisticPlay.card.id === event.card.id) setOptimisticPlay(null);
        return false;
      }
      if (event.type === "card" && optimisticallyPresentedCards.current.delete(event.card.id)) { immediatelyPresented.add(event.id); return false; }
      if (event.type === "cards" && event.action === "play") {
        const matched = event.cards.map((card) => optimisticallyPresentedCards.current.delete(card.id));
        if (matched.every(Boolean)) { immediatelyPresented.add(event.id); return false; }
      }
      return true;
    });
    admitVisiblePublicEventQueue({
      activeEvent,
      eventQueue,
      visible,
      immediatelyPresented,
      judgements: room.presentationSnapshot?.publicJudgementPresentations ?? [],
      queuedPublicH4Facts,
      projectedPublicH4FactsById,
      optimisticPlay: Boolean(optimisticPlay),
      selfTargetWindowRevision,
      setQueuedPublicH4Facts,
      setPresentedEventIds,
      setSelfTargetWindowClosing,
      setActiveEvent,
      setEventQueue,
      setSelfTargetWindowEvents,
    });
    setProcessedTimelineKey(timelineKey);
  }, [room.timeline, timelineKey, room.code, room.meId, room.phase, room.turnSeat, room.status, room.players, room.actionRevision, sessionEpoch, sessionInstance, room.publicPresentationTurn?.epoch, room.presentationSnapshot?.diaoChanSkillNotices, room.presentationSnapshot?.publicCardEffects, room.presentationSnapshot?.publicEventFacts, room.presentationSnapshot?.retainedPublicEventFacts, room.presentationSnapshot?.publicJudgementPresentations, lustFramePresentationBlocked, optimisticPlay, activeEvent, activeGroupSettlement?.eventId, eventQueue, skillEffectSettlements, dismantleSettlements, stealSettlements, cardAcquisitionSettlements, attackHitSettlements, persistedRetiredAttackDodgeEvents, clientPresentation.rootAction?.rootEventId, clientPresentation.groupSettlements, clientPresentation.bumperHarvestSettlements, validatedJudgementTransitionSourceEventIds, latestDismantleSettlementPublicSequence]);
  useEffectNoticeQueue({
    effectNotice,
    roomCode: room.code,
    viewerId: room.meId,
    effectNoticeDurationMs: UI_TIMING.effectNotice,
    effectNoticeExitMs: UI_TIMING.effectNoticeExit,
    setEffectNotices,
  });
  useEffect(() => { if (!optimisticPlay) return; const timer = setTimeout(() => setOptimisticPlay(null), UI_TIMING.playedCard); return () => clearTimeout(timer); }, [optimisticPlay]);
  useSelfTargetWindowStartEffect({ livePendingSelfTargetStartId, selfTargetWindowStartId, setSelfTargetWindowStartId });
  useEffect(() => {
    if (!harvestSubmitting) return;
    const stale = harvestSubmitting.roomCode !== room.code
      || harvestSubmitting.viewerId !== room.meId
      || harvestSubmitting.actionRevision !== (room.actionRevision ?? "")
      || room.pendingHarvest?.actorId !== harvestSubmitting.actorId
      || room.pendingHarvest.choices.some((choice) => choice.cardId === harvestSubmitting.cardId && choice.playerId === harvestSubmitting.playerId);
    if (!stale) return;
    const timer = setTimeout(() => setHarvestSubmitting((current) => current === harvestSubmitting ? null : current), 0);
    return () => clearTimeout(timer);
  }, [harvestSubmitting, room.actionRevision, room.code, room.meId, room.pendingHarvest]);
  useEffect(() => {
    if (room.status !== "playing" || !room.phase?.startsWith("draw") || !canUseAction(room.currentAction, "draw")) return;
    const noticeTimer = setTimeout(() => setTurnNotice(`${current?.name ?? "Player"}'s turn`), 0);
    const clearTimer = setTimeout(() => setTurnNotice(""), UI_TIMING.turnDrawStart);
    return () => { clearTimeout(noticeTimer); clearTimeout(clearTimer); };
  }, [room.status, room.phase, room.turnSeat, room.currentAction, current?.name]);
  usePublicEventQueuePromotionEffect({ optimisticPlay, activeEvent, eventQueue, setActiveEvent, setEventQueue, setSelfTargetWindowEvents });
  useActivePublicEventTimer({
    activeEventTimerEventId,
    activeEventTimerKind,
    activeEventTimerIdentity,
    activeEventDisplayDuration,
    activeEquipmentJourneyClaimId,
    activeJudgementReplacementKey,
    activeJudgementTransitionKey,
    activePublicDiscardTransitionKey,
    activePublicHandRevealTransitionKey,
    presentationTimerDiagnosticContextRef,
    setQueuedPublicH4Facts,
    setPresentedEventIds,
    setActiveEvent,
  });
  useQueuedPublicH4FactsCleanupEffect({ activeEvent, eventQueue, presentedEventIds, setQueuedPublicH4Facts });
  useSelfTargetWindowCloseGateEffect({
    optimisticPlay,
    activeEvent,
    eventQueueCount: eventQueue.length,
    hasUnseenPresentations,
    phase: room.phase,
    selfTargetWindowClosing,
    selfTargetWindowEventCount: selfTargetWindowEvents.length,
    setSelfTargetWindowClosing,
  });
  useSelfTargetWindowCloseEffect({
    selfTargetWindowClosing,
    selfTargetWindowRevision,
    closeDelayMs: UI_TIMING.selfTargetWindowClose,
    setSelfTargetWindowEvents,
    setSelfTargetWindowStartId,
    setSelfTargetWindowClosing,
  });
  useLayoutEffect(() => {
    if (normalDrawVisible || !privateDrawVisible || privateDrawArrivals.length === 0 || activeEvent || eventQueue.length > 0) return;
    const unobservedArrivals = privateDrawArrivals.filter((receipt) => receipt.visibleSinceWallMs === null);
    if (unobservedArrivals.length === 0 || typeof window.requestAnimationFrame !== "function") return;
    let frame = 0;
    let frames = 0;
    let cancelled = false;
    const observeVisibleArrivalCards = () => {
      if (cancelled) return;
      frames += 1;
      const stage = Array.from(document.querySelectorAll<HTMLElement>("[data-private-hand-arrival-stage]"))
        .find((element) => element.dataset.privateHandArrivalRoomCode === room.code
          && element.dataset.privateHandArrivalViewerId === room.meId) ?? null;
      const visibleArrivals = stage ? visiblePrivateDrawArrivalReceipts({
        stage,
        arrivals: privateDrawArrivals,
        unobservedArrivals,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        getComputedStyle: (element) => window.getComputedStyle(element),
      }) : null;
      for (const receipt of visibleArrivals ?? []) markPrivateHandArrivalVisible(receipt.transferId, receipt.cardId);
      if (frames < 120) frame = window.requestAnimationFrame(observeVisibleArrivalCards);
    };
    frame = window.requestAnimationFrame(observeVisibleArrivalCards);
    return () => {
      cancelled = true;
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [activeEvent, eventQueue.length, normalDrawVisible, privateDrawArrivals, privateDrawVisible, markPrivateHandArrivalVisible, room.code, room.meId]);
  useEffect(() => {
    let frame = 0;
    let normalDrawTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let reconcileNormalDrawExpiry = () => {};
    const cleanup = () => {
      cancelled = true;
      if (frame && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(frame);
      if (normalDrawTimer) clearTimeout(normalDrawTimer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", reconcileNormalDrawExpiry);
      if (typeof window !== "undefined") window.removeEventListener("focus", reconcileNormalDrawExpiry);
    };
    if (!normalDrawPresentation) return cleanup;
    const retire = () => {
      rememberPrivateHandTransfers(normalDrawPresentation.roomCode, normalDrawPresentation.viewerId, normalDrawPresentation.transferIds, normalDrawPresentation.instance);
      setPrivateDrawPresentation((state) => withNormalDrawPresentation(state, (currentState) => currentState === normalDrawPresentation ? null : currentState));
    };
    const deadline = normalDrawPresentation.visibleSinceMs !== null
      ? normalDrawPresentation.visibleSinceMs + UI_TIMING.privateDraw
      : normalDrawPresentation.expiresAtWallMs;
    reconcileNormalDrawExpiry = () => {
      const bounds = readPrivateProofClock?.();
      if (privatePresentationNow(readPrivateProofClock) >= deadline
        || readPrivateProofClock && (!bounds || normalDrawPresentation.visibleSinceMs === null && !privateTransferInClockWindow({
          committedAt: normalDrawPresentation.proofCommittedAt, revealUntil: normalDrawPresentation.proofExpiresAtServerMs ?? 0,
        }, bounds))) retire();
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", reconcileNormalDrawExpiry);
    if (typeof window !== "undefined") window.addEventListener("focus", reconcileNormalDrawExpiry);
    if (normalDrawPresentation.visibleSinceMs !== null) {
      const remaining = UI_TIMING.privateDraw - (privatePresentationNow(readPrivateProofClock) - normalDrawPresentation.visibleSinceMs);
      if (remaining <= 0) {
        retire();
        return cleanup;
      }
      normalDrawTimer = setTimeout(retire, remaining);
      return cleanup;
    }
    const bounds = readPrivateProofClock?.();
    if (readPrivateProofClock && (!bounds || !privateTransferInClockWindow({
      committedAt: normalDrawPresentation.proofCommittedAt, revealUntil: normalDrawPresentation.proofExpiresAtServerMs ?? 0,
    }, bounds))) {
      retire();
      return cleanup;
    }
    if (bounds && normalDrawPresentation.proofExpiresAtServerMs !== undefined) {
      const safeExpiry = privatePresentationNow(readPrivateProofClock)
        + Math.max(0, normalDrawPresentation.proofExpiresAtServerMs - bounds.upper);
      if (safeExpiry < normalDrawPresentation.expiresAtWallMs - 1) {
        setPrivateDrawPresentation((state) => withNormalDrawPresentation(state, (currentState) => currentState === normalDrawPresentation
          ? { ...currentState, expiresAtWallMs: safeExpiry } : currentState));
        return cleanup;
      }
    }
    const remainingUntilProofExpiry = normalDrawPresentation.expiresAtWallMs - privatePresentationNow(readPrivateProofClock);
    if (remainingUntilProofExpiry <= 0) {
      retire();
      return cleanup;
    }
    normalDrawTimer = setTimeout(retire, remainingUntilProofExpiry);
    if (!normalDrawVisible) return cleanup;
    const eventId = normalDrawPresentation.eventId;
    let frames = 0;
    const observeVisibleCardFace = () => {
      if (cancelled) return;
      frames += 1;
      const stage = Array.from(document.querySelectorAll<HTMLElement>("[data-normal-draw-event-id]"))
        .find((element) => element.dataset.normalDrawEventId === eventId) ?? null;
      const stageStyle = stage ? window.getComputedStyle(stage) : null;
      const faces = stage ? [...stage.querySelectorAll<HTMLElement>(".played-card")] : [];
      const allFacesVisible = faces.length === normalDrawPresentation.cards.length && faces.length > 0
        && faces.every((face) => {
          const style = window.getComputedStyle(face);
          return face.getClientRects().length > 0 && style.visibility !== "hidden" && Number(style.opacity) > 0.01;
        });
      if (stage && stage.isConnected && stage.getClientRects().length > 0
        && stageStyle?.display !== "none" && stageStyle?.visibility !== "hidden" && allFacesVisible) {
        setPrivateDrawPresentation((state) => withNormalDrawPresentation(state, (currentState) => currentState === normalDrawPresentation
          && currentState.visibleSinceMs === null
          && (!readPrivateProofClock || privateTransferInClockWindow({ committedAt: currentState.proofCommittedAt,
            revealUntil: currentState.proofExpiresAtServerMs ?? 0 }, readPrivateProofClock()))
          ? { ...currentState, visibleSinceMs: privatePresentationNow(readPrivateProofClock) }
          : currentState));
        return;
      }
      if (frames < 30) frame = window.requestAnimationFrame(observeVisibleCardFace);
    };
    frame = window.requestAnimationFrame(observeVisibleCardFace);
    return cleanup;
  }, [activeEvent, clockSample, eventQueue.length, normalDrawPresentation, normalDrawVisible, readPrivateProofClock]);
  useEffect(() => {
    if (!normalDrawVisible || !normalDrawPresentation?.transferIds.length) return;
    rememberPrivateHandTransfers(normalDrawPresentation.roomCode, normalDrawPresentation.viewerId, normalDrawPresentation.transferIds, normalDrawPresentation.instance);
  }, [normalDrawPresentation, normalDrawVisible]);
  useInvalidCardDetailsSourceEffect({ infoCardSourceAvailable, closeCardDetails });
  const gamePreviewScopeRef = useRef({ roomCode: room.code, viewerId: room.meId });
  useEffect(() => {
    const scopeChanged = gamePreviewScopeRef.current.roomCode !== room.code || gamePreviewScopeRef.current.viewerId !== room.meId;
    if (!scopeChanged) return;
    gamePreviewScopeRef.current = { roomCode: room.code, viewerId: room.meId };
    closeCardDetails(false);
    closeHeroDetails(false);
    setTriggerSelectedKeys([]);
    setTriggerChoice("");
    triggerChoiceSubmissionRef.current = "";
    opponentInspectionReturnFocusRef.current = null;
    setExpandedOpponentId(null);
  }, [closeCardDetails, closeHeroDetails, room.code, room.meId]);
  useLocalDetailsEscapeEffect({
    visibleInfoCard,
    infoHero,
    expandedOpponentId,
    closeCardDetails,
    closeHeroDetails,
    nestedInspectorCardDetailDismissRef,
    closeOpponentInspection,
  });
  useHeroDetailsScopeResetEffect({
    roomCode: room.code,
    viewerId: room.meId,
    heroInfoReturnFocusRef,
    setInfoHero,
  });
  useEffect(() => {
    if (stauchnessChoiceSelectionIdentityRef.current === stauchnessChoiceSelectionIdentity) return;
    stauchnessChoiceSelectionIdentityRef.current = stauchnessChoiceSelectionIdentity;
    setTriggerSelectedKeys([]);
  }, [stauchnessChoiceSelectionIdentity]);
  // A response may advance to another decision without changing the turn,
  // phase, or acting seat. The authoritative revision identifies that new
  // decision and prevents a previous provider/cost from leaking into it.
  useEffect(() => { const timer = setTimeout(() => { setTriggerSelectedKeys([]); setTriggerChoice(""); targetCardPickerSubmissionRef.current = ""; triggerChoiceSubmissionRef.current = ""; }, 0); return () => clearTimeout(timer); }, [room.actionRevision]);
  useEffect(() => {
    if (!submittedTargetPreview) return;
    const presentationUnchanged = presentationViewKey(clientPresentation) === submittedTargetPreview.presentationKey;
    const actionUnchanged = (room.actionRevision ?? "") === submittedTargetPreview.actionRevision
      && currentActionViewKey(room.currentAction) === submittedTargetPreview.currentActionKey;
    if (presentationUnchanged && actionUnchanged) return;
    const timer = setTimeout(() => {
      setSubmittedTargetPreview((current) => current === submittedTargetPreview ? null : current);
    }, 0);
    return () => clearTimeout(timer);
  }, [submittedTargetPreview, clientPresentation, room.actionRevision, room.currentAction]);
  useEffect(() => {
    if (!targetCardPickerSelectionKey) return;
    const timer = setTimeout(() => {
      if (targetCardPickerDraftScopeRef.current !== targetCardPickerDraftScope) {
        targetCardPickerDraftScopeRef.current = targetCardPickerDraftScope;
        setTriggerSelectedKeys([]);
        targetCardPickerSubmissionRef.current = "";
        return;
      }
      setTriggerSelectedKeys((keys) => {
        const validKeys = keys.filter((key) => targetCardPickerEligibleKeys.includes(key));
        return validKeys.length === keys.length ? keys : validKeys;
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [targetCardPickerDraftScope, targetCardPickerEligibleKeys, targetCardPickerSelectionKey]);
  useAutomaticResponseTimeouts({
    automaticResponseTimeout,
    automaticRescueSkip,
    onActionRef,
    actionClock,
    clockGeneration,
    activeSharedResponseWindow,
    responseTimerActive,
    triggerResponse,
    triggerDeclineAction,
    mandatoryChoiceTriggerOption,
    busy,
    responseDecisionReady,
    responseDeadline,
    responseDamageAction,
    roomActionPlayerId: room.actionPlayerId,
    roomActionRevision: room.actionRevision,
    roomCurrentActionKind: room.currentAction?.kind,
    canRescue,
    presentationBusy,
    pendingDyingTargetId: room.pendingDying?.targetId,
    pendingDyingDeadline: room.pendingDying?.deadline,
  });
  const playSerpentAttack = async () => {
    if (!me || !ordinaryTurnActionAuthorized("serpent_spear_attack") || !ordinaryPlayDraft.isCurrentScope() || !canDeclareAttack || serpentSelected.length !== 2) return;
    const materials = serpentSelected.map((id) => room.myHand.find((item) => item.id === id)).filter((item): item is Card => Boolean(item));
    if (materials.length !== 2) return;
    const displayTarget = targetPlayer?.name;
    if (!attackTargetsValid || !displayTarget) return;
    const optimisticEvent: CardGroupEvent = { id: `optimistic-serpent-${materials.map((item) => item.id).join("-")}`, type: "cards", player: me.name, target: displayTarget, cards: materials, action: "play" };
    const presentImmediately = !optimisticPlay && !activeEvent && eventQueue.length === 0;
    const action = "serpent_spear_attack";
    const result = await runNextOperationCommit(action, nextOperationCommitExpectation, async () => {
      if (presentImmediately) {
        selfTargetWindowRevision.current += 1;
        materials.forEach((item) => optimisticallyPresentedCards.current.add(item.id));
        setSelfTargetWindowClosing(false); setSelfTargetWindowEvents((events) => appendUniqueEvents(events, [optimisticEvent])); setOptimisticPlay(optimisticEvent);
      }
      setSerpentMode(false); setSerpentSelected([]); setSelected(""); setTargetIds([]);
      return submitWithLocalTargetPreview(() => onAction(action, { cardIds: materials.map((item) => item.id), targetId: target }));
    });
    if (result.committed && !result.value && presentImmediately) {
      materials.forEach((item) => optimisticallyPresentedCards.current.delete(item.id));
      setOptimisticPlay(null); setSelfTargetWindowEvents((events) => events.filter((event) => event.id !== optimisticEvent.id));
    }
  };
  const chooseBorrowedSwordTarget = (playerId: string) => { if (!borrowedSwordTargetSelectionActive || !borrowedSwordEligibleTargetIds.includes(playerId)) return; setBorrowedSwordTargetId((currentId) => toggleSingleSelection(currentId, playerId)); };
  const onLocalDockSelfTarget = () => {
    closeOpponentInspection(false);
    if (borrowedSwordTargetSelectionActive) {
      chooseBorrowedSwordTarget(room.meId);
      return;
    }
    setTarget(room.meId);
    targetCardDraft.clearIndex();
  };
  const confirmBorrowedSwordTarget = async () => {
    if (!ordinaryPlayDraft.isCurrentScope() || !borrowedSwordTargetSelectionActive || !borrowedSwordTargetId || !borrowedSwordEligibleTargetIds.includes(borrowedSwordTargetId)) return;
    const targetId = borrowedSwordTargetId;
    setBorrowedSwordTargetId("");
    await submitWithLocalTargetPreview(() => onAction("choose_borrowed_sword_target", { targetId }));
  };
  const play = async () => {
    if (!ordinaryTurnActionAuthorized("play_card") || !card || !me || !ordinaryPlayDraft.isCurrentScope() || selectedCanPlayAsAttack && !canDeclareAttack || selectedCardNeedsTarget && !selectedPlayTargetsValid || card.kind === "BorrowedSword" && (!target || !borrowedSwordPlayTargetIds.includes(target))) return;
    const playedCard = card;
    const definition = cardDefinition(card.kind);
    const needsTarget = selectedCanPlayAsAttack || ["Dismantle", "Steal", "Duel", "Overindulgence", "RationsDepleted", "BorrowedSword"].includes(card.kind);
    const displayTarget = halberdAttack
      ? targetIds.map((id) => room.players.find((player) => player.id === id)?.name).filter(Boolean).join(", ")
      : targetPlayer?.name ?? (card.kind === "BumperHarvest" || card.kind === "Oath" ? "All living players" : card.kind === "BarbarianInvasion" || card.kind === "RainingArrows" ? "All other players" : me.name);
    const optimisticEvent: CardEvent & { type: "card" } = {
      id: `optimistic-${card.id}`,
      type: "card",
      player: me.name,
      target: displayTarget,
      card,
      action: definition.equipmentSlot && !selectedCanPlayAsAttack ? "equip" : "play",
      ...(selectedCanPlayAsAttack && !isAttackCard(card) ? { playedAs: "attack" } : {}),
    };
    const serverCommittedEquipmentJourney = Boolean(definition.equipmentSlot && !selectedCanPlayAsAttack);
    const presentImmediately = !serverCommittedEquipmentJourney && !optimisticPlay && !activeEvent && eventQueue.length === 0;
    const result = await runNextOperationCommit("play_card", nextOperationCommitExpectation, async () => {
      if (presentImmediately) {
        selfTargetWindowRevision.current += 1;
        optimisticallyPresentedCards.current.add(playedCard.id);
        setSelfTargetWindowClosing(false);
        setSelfTargetWindowEvents(retainsAtPlayer(optimisticEvent) ? [optimisticEvent] : []);
        setOptimisticPlay(optimisticEvent);
      }
      setSelected("");
      setTargetIds([]);
      return submitWithLocalTargetPreview(() => onAction("play_card", {
        cardId: playedCard.id,
        ...(selectedCanPlayAsAttack ? { playAs: "attack" } : {}),
        ...(needsTarget ? { targetId: target, ...(halberdAttack ? { targetIds } : {}) } : {}),
      }));
    });
    if (result.committed && !result.value) {
      if (presentImmediately) {
        optimisticallyPresentedCards.current.delete(playedCard.id);
        setOptimisticPlay(null);
        setSelfTargetWindowEvents([]);
      }
    }
  };
  const decisionPresentation = buildDecisionPresentation({
    players: room.players.map(({ id, name, seat }) => ({ id, name, seat })),
    meId: room.meId,
    turnSeat: room.turnSeat,
    phase: room.phase,
    status: room.status,
    actionPlayerId: room.actionPlayerId,
    actionReason: room.actionReason,
    isMyAction: room.isMyAction,
    currentAction: room.currentAction,
    pendingTargetCard: room.pendingTargetCard ? {
      sourceId: room.pendingTargetCard.sourceId,
      actorId: room.pendingTargetCard.actorId,
      targetId: room.pendingTargetCard.targetId,
      cardKind: room.pendingTargetCard.cardKind,
    } : room.pendingTargetCard,
  }, clientPresentation);
  const publicActivityStatus = derivePublicActivityStatus({
    status: room.status,
    phase: room.phase,
    turnSeat: room.turnSeat,
    players: room.players,
    presentationSnapshot: room.presentationSnapshot,
    activePublicJudgementEventId: activeEvent?.type === "card" && activeEvent.action === "reveal" && activeEvent.judgement
      ? activeEvent.id : null,
    pendingTargetCard: room.pendingTargetCard,
    currentViewerNegationWindowId: room.currentAction?.negationWindowId ?? null,
    publicDiscardHandoff: room.publicDiscardHandoff ?? null,
  });
  const publicActivitySeatLayoutKey = room.players.map((player) => `${player.id}:${player.seat}`).join("|");
  const currentActionOwnedByViewer = Boolean(room.currentAction?.actorId === room.meId && room.isMyAction && room.currentAction.kind !== "none");
  const targetCardPickerSelectedKeys = targetCardPickerSelection
    ? triggerSelectedKeys.filter((key) => targetCardPickerSelection.eligibleKeys.includes(key))
    : [];
  const targetCardPickerSelectionComplete = Boolean(targetCardPickerSelection
    && targetCardPickerSelectedKeys.length >= targetCardPickerSelection.min
    && targetCardPickerSelectedKeys.length <= targetCardPickerSelection.max);
  const targetCardPickerInLocalDock = Boolean(
    triggerResponse
    && responseDecisionReady
    && canUseAction(room.currentAction, "trigger")
    && targetCardPickerOption
    && targetCardPickerSelection
    && targetCardPickerTarget
    && targetCardPickerSelection.targetId === room.meId
    && targetCardPickerTarget.id === room.meId
    && targetCardPickerOption.effectId !== "kirin_bow_damage_about_to_apply"
    && supportsLocalEquipmentTargetSelection(targetCardPickerSelection, targetCardPickerTarget)
    && !targetPreviewPresentation
    && !opponentInspectionPresentation,
  );
  const targetCardPickerInModal = Boolean(
    triggerResponse
    && responseDecisionReady
    && targetCardPickerOption
    && targetCardPickerSelection
    && targetCardPickerTarget
    && !targetCardPickerInLocalDock
    && !targetPreviewPresentation
    && !opponentInspectionPresentation,
  );
  const attackDodgePublicActions = useMemo(() => attackDodgePublicActionEvents(room.timeline), [room.timeline]);
  const currentAttackRoot = clientPresentation.rootAction?.action === "ATTACK" ? clientPresentation.rootAction : null;
  const currentAttackRootIdentity: AttackDodgeResponseRootIdentity | null = useMemo(() => currentAttackRoot
    ? {
      rootEventId: currentAttackRoot.rootEventId,
      interactionId: currentAttackRoot.interactionId,
      rootFrameId: currentAttackRoot.rootFrameId,
      sourceId: currentAttackRoot.sourceId,
      targetId: currentAttackRoot.targetId,
    }
    : null, [currentAttackRoot]);
  const attackDodgeLifecycleProgress = {
    roomCode: room.code,
    status: room.status,
    phase: room.phase,
    turnSeat: room.turnSeat,
    currentAction: room.currentAction ? {
      kind: room.currentAction.kind,
      triggerEvent: room.currentAction.triggerEvent ?? null,
    } : null,
    interaction: room.presentationSnapshot?.interaction ? {
      semantics: room.presentationSnapshot.interaction.semantics,
      interactionId: room.presentationSnapshot.interaction.interactionId,
      rootFrameId: room.presentationSnapshot.interaction.rootFrameId,
    } : null,
    liveRoots: currentAttackRoot ? [{
      semantics: currentAttackRoot.semantics,
      rootEventId: currentAttackRoot.rootEventId,
      interactionId: currentAttackRoot.interactionId,
      rootFrameId: currentAttackRoot.rootFrameId,
      sourceId: currentAttackRoot.sourceId,
      targetId: currentAttackRoot.targetId,
    }] : [],
    publicActionEvents: attackDodgePublicActions,
  };
  const {
    attackDodgeResponseEvaluations,
    attackDodgeResponseCandidates,
    attackDodgeHoldSupersessionReason,
    attackDodgeHoldSuperseded,
    visibleActiveAttackDodgeSettlement,
    attackDodgeResponsesForCurrentRoot,
    attackDodgeResponsesForActiveSettlement,
    pendingAttackDodgeResponseProofKeys,
    attackDodgeResponseCandidate,
    attackDodgeCandidateSelectionReason,
    attackDodgeDisplayCandidate,
    duelExchangeDisplayCandidate,
    lustDuelExchangeDisplayCandidate,
  } = (() => {
    const attackDodgeProofs = clientPresentation.attackDodgeResponses ?? [];
    const rootSerpentProofFacts = attackDodgeProofs.map((proof) => {
      const rootEvents = room.timeline.filter((event) => event.id === proof.rootEventId);
      const rootEvent = rootEvents.length === 1 && rootEvents[0].type === "cards" ? rootEvents[0] : null;
      const serpentProof = rootEvent
        ? verifiedSerpentSpearAttackFrameForEvent(room.timeline, room.presentationSnapshot?.publicCardEffects ?? [], room.players, rootEvent.id)
        : null;
      return serpentProof ? {
        eventId: serpentProof.effect.eventId,
        ownerId: serpentProof.owner.id,
        targetId: serpentProof.target?.id ?? null,
      } : null;
    });
    const attackDodgeSelectionProjection = projectAttackDodgeResponseDisplay({
      proofs: attackDodgeProofs,
      rootSerpentProofFacts,
      timeline: room.timeline,
      publicActionEvents: attackDodgePublicActions,
      roomCode: room.code,
      lifecycleProgress: attackDodgeLifecycleProgress,
      currentRoot: currentAttackRootIdentity,
      activeSettlement: activeAttackDodgeSettlement ? {
        eventId: activeAttackDodgeSettlement.eventId,
        proof: activeAttackDodgeSettlement.proof,
        lifecycle: activeAttackDodgeSettlement.lifecycle,
        phase: activeAttackDodgeSettlement.phase,
      } : null,
      pendingTransitions: presentationTransitionSnapshot.pendingAttackDodgeTransitions,
      capturedEventIds: attackDodgeSettlementCapturedEventIdsSnapshot,
      persistedRetiredEventIds: persistedRetiredAttackDodgeEvents,
    });
    const visibleActiveSettlement = attackDodgeSelectionProjection.holdSuperseded
      ? null : activeAttackDodgeSettlement;
    const publicDuelPlayers: PublicPlayerIdentity[] = room.players.map(({ id, name }) => ({ id, name }));
    const publicCardEffects = room.presentationSnapshot?.publicCardEffects ?? [];
    const duelAndLustResponseEvents = [
      ...(clientPresentation.duelExchange?.responses ?? []),
      ...(clientPresentation.lustDuelExchange?.responses ?? []),
    ].flatMap((response) => {
      const events = room.timeline.filter((event) => event.id === response.responseEventId);
      return events.length === 1 && events[0].type === "cards" ? [response.responseEventId] : [];
    });
    const duelSerpentFrames: DuelSerpentFrameEvidence[] = [...new Set(duelAndLustResponseEvents)].flatMap((eventId) => {
      const proof = verifiedSerpentSpearAttackFrameForEvent(room.timeline, publicCardEffects, room.players, eventId);
      if (!proof?.effect.attackContext) return [];
      const publicFrame = publicSerpentSpearAttackFrame(proof, room.players);
      return publicFrame ? [{ eventId, attackContext: proof.effect.attackContext, frame: publicFrame.frame }] : [];
    });
    const duelExchangeDisplayCandidate = projectDuelExchangeDisplayCandidate({
      exchange: clientPresentation.duelExchange,
      timeline: room.timeline,
      players: publicDuelPlayers,
      publicCardEffects,
      serpentFrames: duelSerpentFrames,
    });
    const lustExchange = clientPresentation.lustDuelExchange;
    const lustCostFrameProof = lustExchange?.semantics === "PROVEN"
      && lustExchange.root.ownerId !== lustExchange.root.firstParticipantId
      && lustExchange.root.ownerId !== lustExchange.root.secondParticipantId
      && lustExchange.root.firstParticipantId !== lustExchange.root.secondParticipantId
      ? verifiedLustCostFrameForEvent(room.timeline,
        room.presentationSnapshot?.diaoChanSkillNotices ?? [], publicCardEffects, room.players, lustExchange.root.activationEventId)
      : null;
    const lustCostFrameProjection: LustCostFrameProjection | null = lustCostFrameProof ? {
      activation: {
        eventId: lustCostFrameProof.activation.eventId,
        costEventId: lustCostFrameProof.activation.costEventId,
      },
      activationEvent: { resolutionId: lustCostFrameProof.activationEvent.resolutionId },
      costEvent: { id: lustCostFrameProof.costEvent.id, resolutionId: lustCostFrameProof.costEvent.resolutionId },
      costCard: lustCostFrameProof.costCard,
      owner: { id: lustCostFrameProof.owner.id, name: lustCostFrameProof.owner.name },
      firstParticipant: { id: lustCostFrameProof.firstParticipant.id, name: lustCostFrameProof.firstParticipant.name },
      secondParticipant: { id: lustCostFrameProof.secondParticipant.id, name: lustCostFrameProof.secondParticipant.name },
      firstActor: { id: lustCostFrameProof.firstActor.id, name: lustCostFrameProof.firstActor.name },
    } : null;
    const projectedLustDuelExchange = projectLustDuelExchangeDisplayCandidate({
      exchange: lustExchange,
      costFrame: lustCostFrameProjection,
      timeline: room.timeline,
      players: publicDuelPlayers,
      publicCardEffects,
      diaoChanSkillNotices: room.presentationSnapshot?.diaoChanSkillNotices ?? [],
      serpentFrames: duelSerpentFrames,
    });
    const lustDuelSettlementCopy = projectedLustDuelExchange?.settlementNotice
      ? diaoChanNoticeCopy(projectedLustDuelExchange.settlementNotice, room.players)
      : null;
    const lustDuelExchangeDisplayCandidate = projectedLustDuelExchange && lustCostFrameProof
      && (!projectedLustDuelExchange.settlementNotice || lustDuelSettlementCopy)
      ? { ...projectedLustDuelExchange, costFrame: lustCostFrameProof, settlementCopy: lustDuelSettlementCopy }
      : null;
    return {
      attackDodgeResponseEvaluations: attackDodgeSelectionProjection.evaluations,
      attackDodgeResponseCandidates: attackDodgeSelectionProjection.candidates,
      attackDodgeHoldSupersessionReason: attackDodgeSelectionProjection.holdSupersessionReason,
      attackDodgeHoldSuperseded: attackDodgeSelectionProjection.holdSuperseded,
      visibleActiveAttackDodgeSettlement: visibleActiveSettlement,
      attackDodgeResponsesForCurrentRoot: attackDodgeSelectionProjection.responsesForCurrentRoot,
      attackDodgeResponsesForActiveSettlement: attackDodgeSelectionProjection.responsesForActiveSettlement,
      pendingAttackDodgeResponseProofKeys: attackDodgeSelectionProjection.newlyObservedProofKeys,
      attackDodgeResponseCandidate: attackDodgeSelectionProjection.candidate,
      attackDodgeCandidateSelectionReason: attackDodgeSelectionProjection.responseSelection.reason,
      attackDodgeDisplayCandidate: attackDodgeSelectionProjection.displayCandidate,
      duelExchangeDisplayCandidate,
      lustDuelExchangeDisplayCandidate,
    };
  })();
  const publicProjectionTimeline = room.timeline.filter((event) =>
    !("privateToPlayerId" in event && typeof event.privateToPlayerId === "string")
      && !("privateHandTransfer" in event && event.privateHandTransfer !== undefined)
      && !("drawPlayerId" in event && event.drawPlayerId !== undefined));
  const publicProjectionPlayers = room.players.map(({ id, name }) => ({ id, name }));
  const publicActivityPlayers = room.players.map(({ id, name, seat, alive }) => ({ id, name, seat, alive }));
  const negationStage = canProjectSingleTargetReactionStage(clientPresentation)
    ? buildInteractionStageView(clientPresentation, (playerId) => publicProjectionPlayers.find((player) => player.id === playerId)?.name ?? null)
    : null;
  const negationChain = negationStage ? buildReactionChainView(negationStage) : null;
  const negationRootLink = negationChain?.publicEventLinks?.root ?? null;
  const negationRootEventMatches = negationRootLink
    ? publicProjectionTimeline.filter((event) => event.id === negationRootLink.eventId)
    : [];
  const negationRootEventForConversion = negationRootEventMatches.length === 1 ? negationRootEventMatches[0] : null;
  const negationRootCardKind = negationStage?.reactionChainRootCard?.cardKind;
  const negationAmbushmentRootProof = negationRootCardKind === "Dismantle" && negationRootEventForConversion?.type === "card"
    ? verifiedAmbushmentConversionFrameForEvent(
      publicProjectionTimeline, room.presentationSnapshot?.publicCardEffects ?? [], room.players,
      negationRootEventForConversion.id, negationRootEventForConversion.card.id,
    )
    : null;
  const negationCaptivatingRootProof = negationRootCardKind === "Overindulgence" && negationRootEventForConversion?.type === "card"
    ? verifiedCaptivatingConversionFrameForEvent(
      publicProjectionTimeline, room.presentationSnapshot?.publicCardEffects ?? [], room.players,
      negationRootEventForConversion.id, negationRootEventForConversion.card.id,
    )
    : null;
  const singleTargetNegationProofCandidates = projectSingleTargetNegationProofCandidates({
    stage: negationStage,
    chain: negationChain,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
    ambushmentRootProof: negationAmbushmentRootProof,
    captivatingRootProof: negationCaptivatingRootProof,
  });
  const singleTargetNegationProofCandidate = singleTargetNegationProofCandidates.length === 1
    ? singleTargetNegationProofCandidates[0]
    : null;
  const singleTargetNegationActionKey = projectSingleTargetNegationActionKey(singleTargetNegationProofCandidate);
  const duelNegationProofCandidate = projectDuelNegationProofCandidate({
    candidate: singleTargetNegationProofCandidate,
    stage: clientPresentation.stage,
    hasInteraction: clientPresentation.hasInteraction,
    rootFrameId: clientPresentation.rootFrameId,
    interactionId: clientPresentation.interactionId,
    sourceId: clientPresentation.sourceId,
    currentParticipantId: clientPresentation.currentParticipantId,
    activeTargetIds: clientPresentation.activeTargetIds,
    originalTargetIds: clientPresentation.originalTargetIds,
  });
  const singleTargetNegationNarration = deriveSingleTargetNegationNarration({
    candidate: singleTargetNegationProofCandidate,
    stage: clientPresentation.stage,
    snapshot: room.presentationSnapshot,
    players: publicActivityPlayers,
    timeline: publicProjectionTimeline,
  });
  const oathSimultaneousRootCandidate = projectOathSimultaneousRootCandidate({
    scope: clientPresentation.oathRecipientScope,
    chain: clientPresentation.reactionChain,
    hasInteraction: clientPresentation.hasInteraction,
    stage: clientPresentation.stage,
    interactionId: clientPresentation.interactionId,
    rootFrameId: clientPresentation.rootFrameId,
    activeFrameId: clientPresentation.activeFrameId,
    checkpointId: clientPresentation.checkpointId,
    presentationRevision: clientPresentation.presentationRevision,
    sourceId: clientPresentation.sourceId,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
  });
  const oathRecoveryCandidate = projectOathRecoveryCandidate({
    snapshot: room.presentationSnapshot ?? null,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
  });
  const snapshotInteraction = room.presentationSnapshot?.interaction ?? null;
  const bumperHarvestRootCandidate = projectBumperHarvestRootCandidate({
    progress: clientPresentation.bumperHarvestProgress ?? room.presentationSnapshot?.bumperHarvestProgress ?? null,
    validatedProgress: clientPresentation.bumperHarvestProgress,
    stage: clientPresentation.stage,
    continuityRelation: clientPresentation.continuity.relation,
    hasInteraction: clientPresentation.hasInteraction,
    interactionId: clientPresentation.interactionId,
    rootFrameId: clientPresentation.rootFrameId,
    activeFrameId: clientPresentation.activeFrameId,
    checkpointId: clientPresentation.checkpointId,
    presentationRevision: clientPresentation.presentationRevision,
    sourceId: clientPresentation.sourceId,
    currentParticipantId: clientPresentation.currentParticipantId,
    snapshotInteraction: snapshotInteraction ? {
      targetIds: snapshotInteraction.targetIds,
      rootOrigin: snapshotInteraction.rootOrigin ? {
        frameId: snapshotInteraction.rootOrigin.frameId,
        effect: snapshotInteraction.rootOrigin.effect,
        targetIds: snapshotInteraction.rootOrigin.targetIds,
      } : null,
      decisionActorId: snapshotInteraction.decisionActorId,
      activeResolverId: snapshotInteraction.activeResolverId,
    } : null,
    reactionChain: clientPresentation.reactionChain,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
  });
  const harvestEffectRecipient = projectHarvestEffectRecipient(bumperHarvestRootCandidate, clientPresentation.stage);
  const harvestPublicNarration = deriveHarvestPublicNarration({
    candidate: bumperHarvestRootCandidate,
    snapshot: room.presentationSnapshot,
    players: publicActivityPlayers,
    timeline: publicProjectionTimeline,
  });
  const halberdOrderedRootCandidate = projectHalberdOrderedRootCandidate({
    group: clientPresentation.groupResolution,
    rootOrigin: clientPresentation.rootOrigin ? {
      frameId: clientPresentation.rootOrigin.frameId,
      stage: clientPresentation.rootOrigin.stage,
      effect: clientPresentation.rootOrigin.effect,
      sourceId: clientPresentation.rootOrigin.sourceId,
      targetIds: clientPresentation.rootOrigin.targetIds,
    } : null,
    stage: clientPresentation.stage,
    continuityRelation: clientPresentation.continuity.relation,
    hasInteraction: clientPresentation.hasInteraction,
    interactionId: clientPresentation.interactionId,
    rootFrameId: clientPresentation.rootFrameId,
    activeFrameId: clientPresentation.activeFrameId,
    checkpointId: clientPresentation.checkpointId,
    presentationRevision: clientPresentation.presentationRevision,
    sourceId: clientPresentation.sourceId,
    currentParticipantId: clientPresentation.currentParticipantId,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
  });
  const groupTargetBranchCandidate = projectGroupTargetBranchCandidate({
    group: clientPresentation.groupResolution,
    rootOrigin: clientPresentation.rootOrigin ? {
      frameId: clientPresentation.rootOrigin.frameId,
      stage: clientPresentation.rootOrigin.stage,
      effect: clientPresentation.rootOrigin.effect,
      sourceId: clientPresentation.rootOrigin.sourceId,
      targetIds: clientPresentation.rootOrigin.targetIds,
    } : null,
    stage: clientPresentation.stage,
    continuityRelation: clientPresentation.continuity.relation,
    hasInteraction: clientPresentation.hasInteraction,
    interactionId: clientPresentation.interactionId,
    rootFrameId: clientPresentation.rootFrameId,
    activeFrameId: clientPresentation.activeFrameId,
    checkpointId: clientPresentation.checkpointId,
    presentationRevision: clientPresentation.presentationRevision,
    sourceId: clientPresentation.sourceId,
    currentParticipantId: clientPresentation.currentParticipantId,
    groupParticipantProgress: clientPresentation.groupParticipantProgress,
    negationChain,
    publicEventFacts: room.presentationSnapshot?.publicEventFacts ?? [],
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
  });
  const groupTargetNegationNarration = deriveGroupTargetNegationNarration(groupTargetBranchCandidate);
  const groupSettlementCandidate = projectGroupSettlementCandidate({
    settlement: clientPresentation.groupSettlements.find((candidate) => candidate.eventId === activeGroupSettlement?.eventId) ?? null,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
    exiting: activeGroupSettlement?.exiting === true,
  });
  const bumperHarvestSettlementCandidate = projectBumperHarvestSettlementCandidate({
    settlement: clientPresentation.bumperHarvestSettlements.find((candidate) => candidate.eventId === activeBumperHarvestSettlement?.eventId) ?? null,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
    exiting: activeBumperHarvestSettlement?.exiting === true,
  });
  const rootAction = clientPresentation.rootAction;
  const rootActionName = rootAction?.action === "ATTACK" ? "Attack"
    : rootAction?.cardKind === "Dismantle" ? "Burning Bridge"
    : rootAction ? cardDefinition(rootAction.cardKind).name : null;
  // A server-proven public Dodge owns this exact Attack root's visual
  // lifecycle, including the end of its read window. Do not let the still-live
  // CurrentAction replace the public card display or resurrect a bare Attack.
  const attackDodgeResponseOwnsCurrentRoot = Boolean(attackDodgeResponseCandidate && rootAction?.action === "ATTACK"
    && rootAction.rootEventId === attackDodgeResponseCandidate.proof.rootEventId
    && rootAction.interactionId === attackDodgeResponseCandidate.proof.interactionId
    && rootAction.rootFrameId === attackDodgeResponseCandidate.proof.rootFrameId
    && rootAction.sourceId === attackDodgeResponseCandidate.proof.rootSourceId
    && rootAction.targetId === attackDodgeResponseCandidate.proof.targetId);
  const skillEffectActionCandidate = projectSkillEffectActionCandidate({
    action: clientPresentation.skillEffectAction,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
  });
  const publicAnnouncementTimelineEventIds = room.timeline
    .filter((event) => event.presentation !== false && !event.privateToPlayerId)
    .map((event) => event.id);
  const laterPublicCardPlayEventIds = room.timeline.flatMap((event) =>
    event.type === "card" && (event.action === "play" || event.action === "equip") && event.presentation !== false && !event.privateToPlayerId
      ? [event.id]
      : []);
  const skillEffectSettlementCandidate = projectSkillEffectSettlementCandidate({
    settlements: skillEffectSettlements,
    active: activeSkillEffectSettlement ? {
      eventId: activeSkillEffectSettlement.eventId,
      exiting: activeSkillEffectSettlement.exiting,
    } : null,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
    publicAnnouncementTimelineEventIds,
    laterPublicCardPlayEventIds,
  });
  const activeDismantleSettlementRetirementReason = activeDismantleSettlement
    ? publicDismantleSettlementRetirementReason(activeDismantleSettlement, {
      roomCode: room.code,
      status: room.status,
      actionRevision: room.actionRevision ?? null,
      turnSeat: room.turnSeat,
      liveRootEventId: clientPresentation.rootAction?.rootEventId ?? null,
      latestPublicSequence: latestDismantleSettlementPublicSequence,
    }, retiredDismantleSettlementIds.current)
    : null;
  const dismantleSettlementCandidate = projectDismantleSettlementCandidate({
    settlements: dismantleSettlements,
    active: activeDismantleSettlement ? {
      eventId: activeDismantleSettlement.eventId,
      roomCode: activeDismantleSettlement.roomCode,
      rootEventId: activeDismantleSettlement.rootEventId,
      publicSequence: activeDismantleSettlement.publicSequence,
      exiting: activeDismantleSettlement.exiting,
      journeySettled: activeDismantleSettlement.journeySettled,
      h4VisibleSinceMs: activeDismantleSettlement.h4VisibleSinceMs,
    } : null,
    retirementReason: activeDismantleSettlementRetirementReason,
    roomCode: room.code,
    liveRootEventId: clientPresentation.rootAction?.rootEventId ?? null,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
  });
  const stealSettlementCandidate: CardAcquisitionSettlementCandidate | null = cardAcquisitionSettlementCandidate({
    code: room.code,
    actionRevision: room.actionRevision ?? null,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
    settlements: cardAcquisitionSettlements,
    active: activeStealSettlement ? {
      eventId: activeStealSettlement.eventId,
      roomCode: activeStealSettlement.roomCode,
      rootEventId: activeStealSettlement.rootEventId,
      actionRevision: activeStealSettlement.actionRevision,
      exiting: activeStealSettlement.exiting,
      journeySettled: activeStealSettlement.journeySettled,
      h4VisibleSinceMs: activeStealSettlement.h4VisibleSinceMs,
    } : null,
    liveRootEventId: clientPresentation.rootAction?.rootEventId ?? null,
  });
  const privateAcquisitionPreExpiry = privateAcquisitionParticipantBeforeExpiry({
    result: activePrivateStealParticipantResult,
    candidate: stealSettlementCandidate,
    viewerSwitchPending: privateStealViewerSwitchPending,
    roomCode: room.code,
    viewerId: room.meId,
  });
  const privateStealSettlementParticipant = currentPrivateAcquisitionParticipantResult(
    privateAcquisitionPreExpiry,
    privateAcquisitionPreExpiry ? readPrivateProofClock
      ? privateProofWindowContains(readPrivateProofClock(), privateAcquisitionPreExpiry.result.committedAt,
        privateAcquisitionPreExpiry.result.eligibleUntil, 15_000) ? readPrivateProofClock()?.lower ?? null : null
      : room.serverNow ?? Date.now() : null,
  );
  const currentPrivateStealSettlementScope = privateStealSettlementParticipant
    ? privateStealParticipantScope(privateStealSettlementParticipant)
    : null;
  usePrivateStealSettlementReactivation({
    activePrivateStealParticipantResult: !readPrivateProofClock || activePrivateStealParticipantResult
      && privateProofWindowContains(readPrivateProofClock(), activePrivateStealParticipantResult.committedAt,
        activePrivateStealParticipantResult.eligibleUntil, 15_000) ? activePrivateStealParticipantResult : null,
    privateStealViewerSwitchPending,
    roomCode: room.code,
    viewerId: room.meId,
    actionRevision: room.actionRevision,
    serverNow: readPrivateProofClock ? readPrivateProofClock()?.lower : room.serverNow,
    cardAcquisitionSettlements: room.presentationV2?.cardAcquisitionSettlements,
    timeline: room.timeline,
    stealSettlementCandidate,
    setActiveStealSettlementRef,
  });
  const attackHitSettlementRetirementReason = activeAttackHitSettlement
    ? attackHitSettlementSupersessionReason(activeAttackHitSettlement.lifecycle, {
      roomCode: room.code,
      status: room.status,
      phase: room.phase,
      turnSeat: room.turnSeat,
      currentAction: room.currentAction ? { kind: room.currentAction.kind, triggerEvent: room.currentAction.triggerEvent ?? null } : null,
      liveRootEventId: clientPresentation.rootAction?.rootEventId ?? null,
      publicActionEvents: attackDodgePublicActions,
    })
    : null;
  const attackHitSettlementSuperseded = Boolean(attackHitSettlementRetirementReason);
  const attackHitSettlementCandidate = projectAttackHitSettlementCandidate({
    settlements: attackHitSettlements,
    active: activeAttackHitSettlement ? {
      eventId: activeAttackHitSettlement.eventId,
      exiting: activeAttackHitSettlement.exiting,
    } : null,
    supersessionReason: attackHitSettlementRetirementReason,
    timeline: publicProjectionTimeline,
    players: room.players,
    publicCardEffects: room.presentationSnapshot?.publicCardEffects ?? [],
  });
  const rootActionEvents = rootAction ? room.timeline.filter((event) => event.id === rootAction.rootEventId) : [];
  const rootActionEvent = rootAction ? rootActionEvents.length === 1 ? rootActionEvents[0] : null
    : (oathRecoveryCandidate?.latest ? oathRecoveryCandidate.root : null) ?? oathSimultaneousRootCandidate?.rootEvent ?? bumperHarvestRootCandidate?.rootEvent ?? halberdOrderedRootCandidate?.rootEvent ?? groupTargetBranchCandidate?.rootEvent ?? skillEffectActionCandidate?.rootEvent ?? skillEffectSettlementCandidate?.rootEvent ?? dismantleSettlementCandidate?.rootEvent ?? stealSettlementCandidate?.rootEvent ?? attackHitSettlementCandidate?.rootEvent ?? duelExchangeDisplayCandidate?.rootEvent ?? attackDodgeDisplayCandidate?.rootEvent ?? singleTargetNegationProofCandidate?.rootEvent ?? groupSettlementCandidate?.rootEvent ?? null;
  const serpentSpearFrameProjection = projectRootSerpentSpearFrames({
    rootAction: rootAction ?? null,
    rootActionEvent: rootActionEvent ?? null,
    attackDodgeCandidate: attackDodgeDisplayCandidate,
    attackHitSerpentSpearProof: attackHitSettlementCandidate?.serpentSpearProof ?? null,
    timeline: room.timeline,
    effects: room.presentationSnapshot?.publicCardEffects ?? [],
    players: room.players,
  });
  const {
    rootActionSerpentSpearProof,
    rootActionMatchesAmbushmentProof,
    rootActionMatchesCaptivatingProof,
    rootActionSerpentSpearFrame,
    attackDodgeSerpentSpearProof,
    attackDodgeSerpentSpearFrame,
    attackHitSerpentSpearFrame,
  } = serpentSpearFrameProjection;
  const serpentSpearGroupResponseDisplayAction = projectSerpentSpearGroupResponseDisplayAction({
    group: room.presentationV2?.groupResolution ?? null,
    timeline: room.timeline,
    effects: room.presentationSnapshot?.publicCardEffects ?? [],
    players: room.players,
    roomCode: room.code,
    seenEventIds: publicCardJourneySeenEventIds,
  });
  const rootActionCardFace = rootActionSerpentSpearFrame && rootActionSerpentSpearProof
    ? rootActionSerpentSpearProof.sourceCards[0]
    : rootAction && rootActionEvent?.type === "card"
    && rootActionEvent.id === rootAction.rootEventId && rootActionEvent.action === "play"
    && rootActionEvent.presentation !== false
    && ((rootActionEvent.card.kind === (rootAction.action === "ATTACK" && "physicalCardKind" in rootAction ? rootAction.physicalCardKind : rootAction.cardKind)
      && rootActionEvent.playedAs === (rootAction.action === "ATTACK" && "playedAs" in rootAction ? rootAction.playedAs : undefined))
      || rootActionMatchesAmbushmentProof || rootActionMatchesCaptivatingProof)
    ? rootActionEvent.card : null;
  const selfTargetCandidates = rootAction || oathSimultaneousRootCandidate || oathRecoveryCandidate?.latest || bumperHarvestRootCandidate || halberdOrderedRootCandidate || groupTargetBranchCandidate || skillEffectActionCandidate || skillEffectSettlementCandidate || dismantleSettlementCandidate || stealSettlementCandidate || attackHitSettlementCandidate || duelExchangeDisplayCandidate || attackDodgeDisplayCandidate || singleTargetNegationProofCandidate || groupSettlementCandidate ? [] : (clientPresentation.selfTargetActions ?? []).flatMap((action) => {
    const event = room.timeline.find((candidate) => candidate.id === action.rootEventId);
    if (!event || event.type !== "card" || event.action !== "play" || event.presentation === false
      || event.resolutionId !== action.resolutionId || event.card.kind !== action.cardKind
      || action.sourceId !== action.targetId) return [];
    const matchingSelfTargetEvents = activeSelfTargetWindowEvents.filter((candidate) => eventCards(candidate).some((card) => card.id === event.card.id));
    if (matchingSelfTargetEvents.length !== 1) return [];
    const isDisplayedEvent = Boolean(currentPublicEventPresentation && eventCards(currentPublicEventPresentation).some((card) => card.id === event.card.id));
    const isSettledEvent = !currentPublicEventPresentation && eventQueue.length === 0 && !hasUnseenPresentations;
    if (eventQueue.length > 0 || !isDisplayedEvent && !isSettledEvent) return [];
    const source = room.players.find((player) => player.id === action.sourceId);
    if (!source) return [];
    return [{ action, event, source }];
  });
  const selfTargetCandidate = selfTargetCandidates.length === 1 ? selfTargetCandidates[0] : null;
  const publicNegationSettlementProof = room.presentationSnapshot?.settlement ?? clientPresentation.negationSettlement;
  const activeReadMatchesFinalNegation = Boolean(activePublicNegationRead
    && activePublicNegationRead.action.cardKind === "Duel"
    && publicNegationSettlementProof?.semantics === "PROVEN"
    && publicNegationSettlementProof.rootCardKind === "Duel"
    && publicNegationSettlementProof.interactionId === activePublicNegationRead.action.interactionId
    && publicNegationSettlementProof.rootFrameId === activePublicNegationRead.action.rootFrameId
    && publicNegationSettlementProof.checkpointId === activePublicNegationRead.action.checkpointId
    && publicNegationSettlementProof.presentationRevision === activePublicNegationRead.action.presentationRevision
    && publicNegationSettlementProof.sourceId === activePublicNegationRead.action.sourceId
    && publicNegationSettlementProof.targetId === activePublicNegationRead.action.targetId
    && room.timeline.some((event) => event.id === publicNegationSettlementProof.eventId
      && event.type === "message" && event.resolutionId === publicNegationSettlementProof.resolutionId
      && event.finalResult === true && event.negationSettlement?.outcome === publicNegationSettlementProof.outcome)
    && room.timeline.some((event) => event.id === activePublicNegationRead.action.rootEventId
      && event.type === "card" && event.resolutionId === publicNegationSettlementProof.resolutionId));
  const activeNegationReadSettled = Boolean(activePublicNegationRead
    && room.presentationSnapshot?.interaction?.stage !== "NEGATION"
    && publicNegationSettlementProof?.semantics === "PROVEN"
    && publicNegationSettlementProof.interactionId === activePublicNegationRead.action.interactionId
    && publicNegationSettlementProof.rootFrameId === activePublicNegationRead.action.rootFrameId
    && publicNegationSettlementProof.checkpointId === activePublicNegationRead.action.checkpointId
    && publicNegationSettlementProof.presentationRevision === activePublicNegationRead.action.presentationRevision
    && publicNegationSettlementProof.rootCardKind === activePublicNegationRead.action.cardKind
    && publicNegationSettlementProof.sourceId === activePublicNegationRead.action.sourceId
    && publicNegationSettlementProof.targetId === activePublicNegationRead.action.targetId
    && room.timeline.some((event) => event.id === activePublicNegationRead.action.rootEventId
      && event.type === "card" && event.resolutionId === publicNegationSettlementProof.resolutionId));
  const provenDuelNegationSettlement = projectProvenDuelNegationSettlement({
    proof: room.presentationSnapshot?.settlement ?? clientPresentation.negationSettlement,
    timeline: publicProjectionTimeline,
    players: publicProjectionPlayers,
  });
  const duelPublicStageOwner = selectDuelPublicStageOwner({
    knownPlayerIds: room.players.map((player) => player.id),
    identity: room.presentationSnapshot?.identity ?? null,
    interaction: room.presentationSnapshot?.interaction ?? null,
    rootEventId: duelExchangeDisplayCandidate?.exchange.root.eventId
      ?? duelNegationProofCandidate?.rootEvent.id
      ?? provenDuelNegationSettlement?.rootEvent.id
      ?? (activePublicNegationRead?.action.cardKind === "Duel" ? activePublicNegationRead.action.rootEventId : null),
    negationProof: duelNegationProofCandidate ? {
      semantics: "PROVEN",
      interactionId: duelNegationProofCandidate.chain.interactionId!,
      rootFrameId: clientPresentation.rootFrameId!,
      checkpointId: clientPresentation.checkpointId!,
      presentationRevision: clientPresentation.presentationRevision!,
      rootEventId: duelNegationProofCandidate.rootEvent.id,
      publicEventId: duelNegationProofCandidate.responseNodes.at(-1)?.event.id ?? duelNegationProofCandidate.rootEvent.id,
      sourceId: duelNegationProofCandidate.root.source.id!,
      targetId: duelNegationProofCandidate.root.targets[0]!.id!,
      responseEventIds: duelNegationProofCandidate.responseNodes.map(({ event }) => event.id),
      responseActorIds: duelNegationProofCandidate.responseNodes.map(({ actor }) => actor.id!),
    } : null,
    settlementProof: provenDuelNegationSettlement ? {
      ...provenDuelNegationSettlement.proof,
      rootEventId: provenDuelNegationSettlement.rootEvent.id,
      rootCardKind: "Duel",
      eventId: provenDuelNegationSettlement.settlementEvent.id,
    } : null,
    exchangeProof: duelExchangeDisplayCandidate ? {
      semantics: "PROVEN",
      interactionId: duelExchangeDisplayCandidate.exchange.interactionId,
      rootFrameId: duelExchangeDisplayCandidate.exchange.rootFrameId,
      checkpointId: duelExchangeDisplayCandidate.exchange.checkpointId,
      presentationRevision: duelExchangeDisplayCandidate.exchange.presentationRevision,
      rootEventId: duelExchangeDisplayCandidate.exchange.root.eventId,
      sourceId: duelExchangeDisplayCandidate.exchange.root.sourceId,
      targetId: duelExchangeDisplayCandidate.exchange.root.targetId,
      currentParticipantId: duelExchangeDisplayCandidate.exchange.currentParticipantId,
      decisionActorId: duelExchangeDisplayCandidate.exchange.decisionActorId,
      responseEventIds: duelExchangeDisplayCandidate.exchange.responses.map((response) => response.responseEventId),
      responseActorIds: duelExchangeDisplayCandidate.exchange.responses.map((response) => response.responseActorId),
    } : null,
  });
  const duelExchangeAttackCopy = duelExchangeDisplayCandidate && duelPublicStageOwner.stageOwner === "DUEL_EXCHANGE"
    ? duelExchangeAttackNarration({
      stageOwner: duelPublicStageOwner.stageOwner,
      identity: room.presentationSnapshot?.identity ?? null,
      interaction: room.presentationSnapshot?.interaction ?? null,
      rootEventId: duelExchangeDisplayCandidate.exchange.root.eventId,
      exchange: {
        semantics: "PROVEN",
        interactionId: duelExchangeDisplayCandidate.exchange.interactionId,
        rootFrameId: duelExchangeDisplayCandidate.exchange.rootFrameId,
        rootEventId: duelExchangeDisplayCandidate.exchange.root.eventId,
        rootResolutionId: duelExchangeDisplayCandidate.exchange.root.resolutionId,
        sourceId: duelExchangeDisplayCandidate.exchange.root.sourceId,
        targetId: duelExchangeDisplayCandidate.exchange.root.targetId,
        checkpointId: duelExchangeDisplayCandidate.exchange.checkpointId,
        presentationRevision: duelExchangeDisplayCandidate.exchange.presentationRevision,
        responseCount: duelExchangeDisplayCandidate.exchange.responseCount,
        currentParticipantId: duelExchangeDisplayCandidate.exchange.currentParticipantId,
        decisionActorId: duelExchangeDisplayCandidate.exchange.decisionActorId,
        responses: duelExchangeDisplayCandidate.exchange.responses,
      },
      players: room.players.map(({ id, name }) => ({ id, name })),
    })
    : null;
  const duelExchangeAttackFaceCopy = (() => {
    if (!duelExchangeAttackCopy) return null;
    const matchingResponses = duelExchangeDisplayCandidate?.responses.filter((response) =>
      response.response.responseEventId === duelExchangeAttackCopy.eventId) ?? [];
    if (matchingResponses.length !== 1) return null;
    const candidate = matchingResponses[0]!;
    if (candidate.cardFaces.length !== 1 || candidate.response.ordinal !== duelExchangeAttackCopy.ordinal
      || candidate.response.responseActorId !== duelExchangeAttackCopy.actorId
      || candidate.response.decisionActorId !== duelExchangeAttackCopy.decisionActorId
      || candidate.response.targetId !== duelExchangeAttackCopy.targetId
      || candidate.response.rootResolutionId !== duelExchangeDisplayCandidate?.exchange.root.resolutionId
      || candidate.response.responseResolutionId !== duelExchangeDisplayCandidate?.exchange.root.resolutionId) return null;
    const matchingFacts = room.presentationSnapshot?.publicEventFacts.filter((fact) =>
      fact.eventId === duelExchangeAttackCopy.eventId) ?? [];
    if (matchingFacts.length !== 1) return null;
    const fact = matchingFacts[0]!;
    if (fact.category !== "CARD_PLAYED" || fact.label !== "Attack"
      || fact.actorId !== duelExchangeAttackCopy.actorId
      || fact.rootEventId !== duelExchangeDisplayCandidate?.exchange.root.eventId
      || fact.resolutionId !== candidate.response.responseResolutionId
      || fact.frameId !== candidate.response.rootFrameId
      || fact.identity.interactionId !== candidate.response.interactionId
      || fact.identity.rootFrameId !== candidate.response.rootFrameId
      || fact.effect?.kind !== "card_play" || fact.effect.label !== "Attack") return null;
    const face = publicH4CardFaceReference(candidate.cardFaces[0]);
    const actor = room.players.find((player) => player.id === duelExchangeAttackCopy.actorId);
    const decisionActor = room.players.find((player) => player.id === duelExchangeAttackCopy.decisionActorId);
    const target = room.players.find((player) => player.id === duelExchangeAttackCopy.targetId);
    if (!face || !actor?.name.trim() || !decisionActor?.name.trim() || !target?.name.trim()) return null;
    const converted = candidate.responseEvent.type === "card"
      && candidate.responseEvent.playedAs?.toLowerCase() === "attack"
      && candidate.cardFaces[0]?.kind !== "Attack";
    const attackLabel = converted ? [" as ", PUBLIC_H4_CARD_KIND_REFERENCES.Attack] : [];
    return actor.id === decisionActor.id
      ? verifiedPlayerCopy([{ id: actor.id, name: actor.name.trim() }, " played ", face, ...attackLabel,
        " in the Duel against ", { id: target.id, name: target.name.trim() }, "."])
      : verifiedPlayerCopy([{ id: actor.id, name: actor.name.trim() }, " provided ", face, ...attackLabel,
        " for ", { id: decisionActor.id, name: decisionActor.name.trim() }, " in the Duel against ",
        { id: target.id, name: target.name.trim() }, "."]);
  })();
  const activeDuelReadIdentityMatches = Boolean(activePublicNegationRead
    && (duelPublicStageOwner.announcement === "NEGATION_OPEN"
      ? activePublicNegationRead.action.interactionId === room.presentationSnapshot?.identity?.interactionId
        && activePublicNegationRead.action.rootFrameId === room.presentationSnapshot?.interaction?.rootFrameId
        && activePublicNegationRead.action.checkpointId === room.presentationSnapshot?.identity?.checkpointId
        && activePublicNegationRead.action.presentationRevision === room.presentationSnapshot?.identity?.presentationRevision
        && activePublicNegationRead.action.rootEventId === duelNegationProofCandidate?.rootEvent.id
      : duelPublicStageOwner.announcement === "NEGATION_FINAL" && activeReadMatchesFinalNegation));
  const activeNegationReadIdentityMatches = Boolean(activePublicNegationRead
    && (activePublicNegationRead.action.cardKind === "Duel"
      ? activeDuelReadIdentityMatches
      : activeReadMatchesFinalNegation
        || (!clientPresentation.interactionId || clientPresentation.interactionId === activePublicNegationRead.action.interactionId)
          && (!clientPresentation.rootFrameId || clientPresentation.rootFrameId === activePublicNegationRead.action.rootFrameId)
          && (!rootAction || rootAction.rootEventId === activePublicNegationRead.action.rootEventId)));
  const activeNegationReadStillLive = Boolean(activePublicNegationRead
    && room.presentationSnapshot?.interaction?.semantics === "PROVEN"
    && room.presentationSnapshot.interaction.stage === "NEGATION"
    && room.presentationSnapshot.interaction.interactionId === activePublicNegationRead.action.interactionId
    && room.presentationSnapshot.interaction.rootFrameId === activePublicNegationRead.action.rootFrameId
    && room.presentationSnapshot.reactionChain?.semantics === "PROVEN"
    && room.presentationSnapshot.reactionChain.interactionId === activePublicNegationRead.action.interactionId
    && room.presentationSnapshot.reactionChain.frameId === activePublicNegationRead.action.rootFrameId
    && room.presentationSnapshot.reactionChain.publicEventLinks?.root.eventId === activePublicNegationRead.action.rootEventId);
  const heldHarvestRootMatches = activePublicNegationRead?.action.cardKind === "BumperHarvest"
    && bumperHarvestRootCandidate?.rootEvent.id === activePublicNegationRead.action.rootEventId
    && bumperHarvestRootCandidate.progress.interactionId === activePublicNegationRead.action.interactionId
    && bumperHarvestRootCandidate.progress.rootFrameId === activePublicNegationRead.action.rootFrameId;
  const heldHarvestEffectRecipient = heldHarvestRootMatches ? harvestEffectRecipient : null;
  const heldPublicNegationReadAction = activeNegationReadIdentityMatches && activePublicNegationRead
    && (activeNegationReadStillLive || activeNegationReadSettled)
    && (activePublicNegationRead.action.cardKind !== "Duel"
      || duelPublicStageOwner.announcement === "NEGATION_OPEN"
      || duelPublicStageOwner.announcement === "NEGATION_FINAL" && activeReadMatchesFinalNegation)
    && !(activePublicNegationRead.action.cardKind === "Duel"
      && (duelNegationProofCandidate || duelExchangeDisplayCandidate && !activeReadMatchesFinalNegation))
    && (!singleTargetNegationActionKey || singleTargetNegationActionKey === activePublicNegationRead.key
      || activePublicNegationRead.action.cardKind === "Duel" && activePublicNegationRead.action.rootEventId === duelNegationProofCandidate?.rootEvent.id)
    ? {
      ...activePublicNegationRead.action,
      ...(activePublicNegationRead.action.cardKind === "Duel"
        && activePublicNegationRead.action.publicNegationNarration
        && provenDuelNegationSettlement?.rootEvent.id === activePublicNegationRead.action.rootEventId
        && provenDuelNegationSettlement.proof.interactionId === activePublicNegationRead.action.interactionId
        ? { publicNegationNarration: finalizePublicNegationNarration(
          activePublicNegationRead.action.publicNegationNarration,
          provenDuelNegationSettlement.proof.outcome,
          provenDuelNegationSettlement.settlementEvent.id,
          publicSequenceForEvent(room.timeline, provenDuelNegationSettlement.settlementEvent.id),
        ) }
        : {}),
      ...(activePublicNegationRead.action.cardKind === "BumperHarvest" ? {
        // A retained root announcement must not retain a chooser name after
        // the live public participant proof becomes stale or mismatched.
        harvestEffectRecipient: heldHarvestEffectRecipient ?? undefined,
        publicNegationNarration: heldHarvestRootMatches && (!activeNegationReadSettled || harvestPublicNarration?.phase === "FINAL")
          ? harvestPublicNarration ?? undefined : undefined,
      } : {}),
      ...((activePublicNegationRead.action.motion?.type === "single-target" || activePublicNegationRead.action.motion?.type === "negation" || activePublicNegationRead.action.motion?.type === "group-root") && activeNegationReadSettled
        ? { phaseNotice: undefined }
        : {}),
      ...((activePublicNegationRead.action.motion?.type === "single-target" || activePublicNegationRead.action.motion?.type === "negation" || activePublicNegationRead.action.motion?.type === "group-root")
        && activeNegationReadSettled && clientPresentation.negationSettlement ? {
        settlement: {
          eventId: clientPresentation.negationSettlement.eventId,
          outcome: clientPresentation.negationSettlement.outcome,
          exiting: activePublicNegationRead.phase === "exiting",
        },
      } : {}),
      publicCounterRead: {
        eventId: activePublicNegationRead.action.publicCounterRead!.eventId,
        exiting: activePublicNegationRead.phase === "exiting" && activeNegationReadSettled,
      },
    }
    : null;
  const singleTargetNegationSettlement = projectSingleTargetNegationSettlement({
    candidate: singleTargetNegationProofCandidate,
    proof: clientPresentation.negationSettlement,
    rootFrameId: clientPresentation.rootFrameId,
    timeline: publicProjectionTimeline,
  });
  const singleTargetNegationResponses = projectSingleTargetNegationResponses({
    candidate: singleTargetNegationProofCandidate,
  });
  const singleTargetNegationUsesJourney = Boolean(singleTargetNegationProofCandidate
    && singleTargetNegationProofCandidate.root.cardKind !== "Duel"
    && !new Set<string>(["BarbarianInvasion", "RainingArrows", "Oath", "BumperHarvest"]).has(singleTargetNegationProofCandidate.root.cardKind!));
  const singleTargetNegationPublicAction = buildSingleTargetNegationPublicAction({
    candidate: singleTargetNegationProofCandidate,
    actionKey: singleTargetNegationActionKey,
    rootFrameId: clientPresentation.rootFrameId,
    stage: clientPresentation.stage,
    roomCode: room.code,
    useJourney: singleTargetNegationUsesJourney,
    narration: singleTargetNegationNarration,
    settlement: singleTargetNegationSettlement,
    settlementPublicSequence: singleTargetNegationSettlement
      ? publicSequenceForEvent(publicProjectionTimeline, singleTargetNegationSettlement.eventId) ?? undefined
      : undefined,
    responses: singleTargetNegationResponses,
    seenEventIds: publicCardJourneySeenEventIds,
    counterReadExiting: activePublicNegationRead?.key === singleTargetNegationActionKey
      && activePublicNegationRead.phase === "exiting" && activeNegationReadSettled,
  });
  const duelNegationPublicAction = buildDuelNegationPublicAction({
    candidate: duelNegationProofCandidate,
    stageOpen: duelPublicStageOwner.announcement === "NEGATION_OPEN",
    rootFrameId: clientPresentation.rootFrameId,
    checkpointId: clientPresentation.checkpointId,
    presentationRevision: clientPresentation.presentationRevision,
    roomCode: room.code,
    narration: singleTargetNegationNarration,
    responses: singleTargetNegationResponses,
    seenEventIds: publicCardJourneySeenEventIds,
    counterReadExiting: Boolean(activePublicNegationRead && duelNegationProofCandidate
      && activePublicNegationRead.action.rootEventId === duelNegationProofCandidate.rootEvent.id
      && activePublicNegationRead.phase === "exiting" && activeNegationReadSettled),
  });
  const publicEffectFrameCandidates = projectPublicEffectFrameCandidates({
    timeline: room.timeline,
    effects: room.presentationSnapshot?.publicCardEffects ?? [],
    players: room.players,
    diaoChanSkillNotices: room.presentationSnapshot?.diaoChanSkillNotices ?? [],
    hasPendingDuel: Boolean(room.pendingDuel),
    pendingLustRootEventId: room.pendingDuel?.lust?.rootEventId ?? null,
  });
  const prodigalHealerCostFrameCandidate = publicEffectFrameCandidates.prodigalHealerCostFrameCandidate;
  const prodigalHealerAnnouncementLifecycle = prodigalHealerCostFrameCandidate
    ? publicHeroCostAnnouncementLifecycle({
      roomCode: room.code,
      candidateRoomCode: room.code,
      candidateEventId: prodigalHealerCostFrameCandidate.costEvent.id,
      timelineEventIds: room.timeline.map((event) => event.id),
      retiredEventIds: retiredProdigalHealerFrameEventIds,
      currentRootEventId: rootAction && rootActionCardFace ? rootAction.rootEventId : null,
    })
    : { status: "unavailable" as const };
  const supersededProdigalHealerEventId = prodigalHealerAnnouncementLifecycle.status === "superseded"
    ? prodigalHealerCostFrameCandidate?.costEvent.id ?? null
    : null;
  useEffect(() => {
    if (!supersededProdigalHealerEventId) return;
    markProdigalHealerFrameRead(supersededProdigalHealerEventId);
  }, [markProdigalHealerFrameRead, supersededProdigalHealerEventId]);
  const publicEffectFrameActions = projectPublicEffectFrameActions({
    candidates: publicEffectFrameCandidates,
    roomCode: room.code,
    players: room.players,
    seenEventIds: publicCardJourneySeenEventIds,
    retiredProdigalHealerEventIds: retiredProdigalHealerFrameEventIds,
    prodigalAnnouncementSuppressed: prodigalHealerAnnouncementLifecycle.status !== "active",
    prodigalAnnouncementSuperseded: prodigalHealerAnnouncementLifecycle.status === "superseded",
    snapshot: room.presentationSnapshot,
    attackHit: attackHitSettlementCandidate,
    necromancyAction: necromancyJudgementFrame.action,
  });
  const canonicalDiscardEffectFrameSeeds = publicEffectFrameActions.canonicalDiscardEffectFrameSeeds;
  const heroPublicCardEffectFrameActionCandidates = publicEffectFrameActions.heroPublicCardEffectFrameActionCandidates;
  const lustDuelPublicActionCandidate = lustDuelExchangeDisplayCandidate ? {
    exchange: lustDuelExchangeDisplayCandidate.exchange,
    costFrame: {
      costCard: lustDuelExchangeDisplayCandidate.costFrame.costCard,
      firstParticipant: {
        id: lustDuelExchangeDisplayCandidate.costFrame.firstParticipant.id,
        name: lustDuelExchangeDisplayCandidate.costFrame.firstParticipant.name,
      },
      secondParticipant: {
        id: lustDuelExchangeDisplayCandidate.costFrame.secondParticipant.id,
        name: lustDuelExchangeDisplayCandidate.costFrame.secondParticipant.name,
      },
      firstActor: {
        id: lustDuelExchangeDisplayCandidate.costFrame.firstActor.id,
        name: lustDuelExchangeDisplayCandidate.costFrame.firstActor.name,
      },
    },
    responses: lustDuelExchangeDisplayCandidate.responses,
    settlementCopy: lustDuelExchangeDisplayCandidate.settlementCopy
      ? { message: lustDuelExchangeDisplayCandidate.settlementCopy.message }
      : null,
  } : null;
  const singleTargetNegationOwnsRoot = projectSingleTargetNegationOwnsRoot({
    useJourney: singleTargetNegationUsesJourney,
    candidate: singleTargetNegationProofCandidate,
    rootAction,
  });
  const preAcquisitionPublicActionPlan = selectPreAcquisitionPublicAction({
    heldNegationAction: heldPublicNegationReadAction,
    serpentGroupResponseAction: serpentSpearGroupResponseDisplayAction,
    lustDuel: lustDuelPublicActionCandidate,
    groupSettlement: groupSettlementCandidate,
    bumperHarvestSettlement: bumperHarvestSettlementCandidate,
    oathRoot: oathSimultaneousRootCandidate,
    oathRecovery: oathRecoveryCandidate,
    bumperHarvestRoot: bumperHarvestRootCandidate,
    halberdRoot: halberdOrderedRootCandidate,
    groupTargetBranch: groupTargetBranchCandidate,
    skillEffectAction: skillEffectActionCandidate,
    skillEffectSettlement: skillEffectSettlementCandidate,
    dismantleSettlement: dismantleSettlementCandidate,
    harvestPublicNarration,
    harvestEffectRecipient,
    groupTargetNegationNarration,
  });
  const lustPublicCardEffectFrame = preAcquisitionPublicActionPlan?.kind === "lust-duel"
    && lustDuelExchangeDisplayCandidate
    ? buildLustPublicCardEffectFrame(
      lustDuelExchangeDisplayCandidate.costFrame,
      room.players,
      lustDuelEffectAccessibleMessage(preAcquisitionPublicActionPlan.candidate),
    )
    : null;
  const nonHeroLivePublicCardActionBeforeAcquisition = buildPreAcquisitionPublicAction(
    preAcquisitionPublicActionPlan,
    {
      roomCode: room.code,
      seenEventIds: publicCardJourneySeenEventIds,
      players: preAcquisitionPublicActionPlan?.kind === "lust-duel"
        ? room.players.map(({ id, name }) => ({ id, name }))
        : [],
      lustPublicCardEffectFrame,
    },
  );
  const preAcquisitionOrCardAcquisitionAction = nonHeroLivePublicCardActionBeforeAcquisition
    ?? cardAcquisitionDisplayAction(stealSettlementCandidate, room.code, publicCardJourneySeenEventIds);
  const rootActionSharedResponseContribution = rootAction
    ? room.presentationSnapshot?.sharedResponseContributions?.find((proof) => proof.eventId === rootAction.rootEventId)
    : undefined;
  const rootActionAttackResponseNotice = rootAction?.action === "ATTACK"
    && !rootActionSerpentSpearFrame
    && rootAction.targetId === room.meId
    && room.currentAction?.kind === "response"
    && room.currentAction.requirement === "dodge"
    && room.currentAction.actorId === room.meId
    && canUseAction(room.currentAction, "respond")
    ? (room.players.find((player) => player.id === rootAction.sourceId)?.name ?? "A player")
      + " played " + PUBLIC_H4_CARD_KIND_REFERENCES.Attack + " on you. "
      + PUBLIC_H4_CARD_KIND_REFERENCES.Dodge + " or Skip."
    : undefined;
  const nonHeroPublicCardActionCandidate = preAcquisitionOrCardAcquisitionAction
    ?? selectPostAcquisitionPublicAction({
      attackHit: attackHitSettlementCandidate,
      duelNegationAction: duelNegationPublicAction,
      duelExchange: duelExchangeDisplayCandidate,
      duelStageOwner: duelPublicStageOwner.stageOwner,
      singleTargetOwnsRoot: singleTargetNegationOwnsRoot,
      singleTargetAction: singleTargetNegationPublicAction,
      rootAction,
      rootCardFace: rootActionCardFace,
      attackDodgeOwnsCurrentRoot: attackDodgeResponseOwnsCurrentRoot,
      attackDodge: attackDodgeDisplayCandidate,
      fallbackNegationCandidate: Boolean(singleTargetNegationProofCandidate),
      selfTarget: selfTargetCandidate,
      roomCode: room.code,
      seenEventIds: publicCardJourneySeenEventIds,
      pendingAttackDodgeEventIds,
      attackHitSerpentFrame: attackHitSerpentSpearFrame,
      duelExchangeAttackCopy,
      duelExchangeAttackFaceCopy,
      rootActionKey: rootAction ? publicCardActionKey(rootAction) : "",
      rootActionName,
      rootActionPhysicalActorName: rootAction
        ? room.players.find((player) => player.id === rootAction.physicalActorId)?.name
        : undefined,
      rootActionSourceName: rootAction
        ? room.players.find((player) => player.id === rootAction.sourceId)?.name
        : undefined,
      rootActionTargetName: rootAction?.targetId
        ? room.players.find((player) => player.id === rootAction.targetId)?.name
        : undefined,
      rootActionHasSharedNotice: Boolean(rootActionSharedResponseContribution),
      rootActionSharedNotice: rootActionSharedResponseContribution?.message,
      rootActionSerpentFrame: rootActionSerpentSpearFrame,
      rootActionAttackResponseNotice,
      attackDodgeSerpentFrame: attackDodgeSerpentSpearFrame,
      attackDodgeSerpentProofPresent: Boolean(attackDodgeSerpentSpearFrame && attackDodgeSerpentSpearProof),
      attackDodgeRootSerpentPhysicalCard: attackDodgeSerpentSpearFrame && attackDodgeSerpentSpearProof
        ? attackDodgeSerpentSpearProof.sourceCards[0]
        : undefined,
      attackDodgeBlockMessage: attackDodgeDisplayCandidate
        ? entourageAttackBlockMessage(attackDodgeDisplayCandidate.proof, room.players)
        : undefined,
      attackDodgeSettlementExiting: Boolean(attackDodgeDisplayCandidate
        && visibleActiveAttackDodgeSettlement?.eventId === attackDodgeDisplayCandidate.proof.responseEventId
        && visibleActiveAttackDodgeSettlement.phase === "exiting"),
      attackDodgeRootSourceName: attackDodgeDisplayCandidate
        ? room.players.find((player) => player.id === attackDodgeDisplayCandidate.proof.rootSourceId)?.name
        : undefined,
      attackDodgeTargetName: attackDodgeDisplayCandidate
        ? room.players.find((player) => player.id === attackDodgeDisplayCandidate.proof.targetId)?.name
        : undefined,
      attackDodgeResponseActorName: attackDodgeDisplayCandidate
        ? room.players.find((player) => player.id === attackDodgeDisplayCandidate.proof.responseActorId)?.name
        : undefined,
    });
  const publicCardActionCheckpointEventId = (action: PublicCardDisplayAction) =>
    action.publicNegationNarration?.latestCommittedEventId
    ?? action.settlement?.eventId
    ?? action.responses?.at(-1)?.eventId
    ?? action.response?.eventId
    ?? action.publicCardEffectFrame?.eventId
    ?? action.rootEventId;
  const publicH4PresentationCursor = activeEvent ?? eventQueue[0] ?? null;
  const canonicalPublicDiscardPresentationSelection = resolveCanonicalPublicDiscardPresentation({
    cursorEventId: publicH4PresentationCursor?.id,
    heroActions: heroPublicCardEffectFrameActionCandidates,
    effectFrameSeeds: canonicalDiscardEffectFrameSeeds,
    nonHeroAction: nonHeroPublicCardActionCandidate,
    timelineEventIds: publicAnnouncementTimelineEventIds,
    effects: room.presentationSnapshot?.publicCardEffects ?? [],
    excludedEventIds: excludedCanonicalDiscardEventIds,
    presentationsByEvent: canonicalPublicDiscardPresentationByEvent,
    journeySeenEventIds: publicCardJourneySeenEventIds,
    presentedTransitionEventIds: presentedEventIds,
    activeTransition: activePublicDiscardTransition,
  });
  const canonicalPublicDiscardOwner = canonicalPublicDiscardPresentationSelection.owner;
  const canonicalDiscardActionOwner = canonicalPublicDiscardPresentationSelection.actionOwner;
  const publicCardActionCursorSelection = selectPublicCardActionForCursor({
    cursorEvent: publicH4PresentationCursor,
    canonicalDiscardOwner: canonicalDiscardActionOwner,
    nonHeroAction: canonicalPublicDiscardPresentationSelection.nonDiscardAction,
    latestHeroAction: canonicalPublicDiscardPresentationSelection.latestNonDiscardHeroAction,
    checkpointEventId: publicCardActionCheckpointEventId,
    timelineEventIds: publicAnnouncementTimelineEventIds,
    laterPublicPlayEventIds: laterPublicCardPlayEventIds,
  });
  const cursorOwnedDiscardEffectFrameAction = canonicalDiscardActionOwner;
  const livePublicCardAction = canonicalPublicDiscardOwner?.kind === "ordinary-transition"
    ? null : publicCardActionCursorSelection.latestAction;
  const heldAttackDodgeReadAction = visibleActiveAttackDodgeSettlement
    && visibleActiveAttackDodgeSettlement.phase !== "complete"
    && visibleActiveAttackDodgeSettlement.action.settlement?.eventId === visibleActiveAttackDodgeSettlement.eventId
    && visibleActiveAttackDodgeSettlement.action.response?.eventId === visibleActiveAttackDodgeSettlement.eventId
    ? {
      ...visibleActiveAttackDodgeSettlement.action,
      settlement: {
        ...visibleActiveAttackDodgeSettlement.action.settlement,
        exiting: visibleActiveAttackDodgeSettlement.phase === "exiting",
      },
    }
    : null;
  const currentPublicJudgementPresentation = publicJudgementPresentationForCursor({
    timeline: room.timeline,
    presentations: room.presentationSnapshot?.publicJudgementPresentations ?? [],
    cursorEventId: publicH4PresentationCursor?.id,
  });
  const cursorOwnedJudgementReplacementAction = publicJudgementReplacementFrameOwnsCursor({
    cursorEventId: publicH4PresentationCursor?.id,
    presentation: currentPublicJudgementPresentation,
    action: necromancyJudgementFrame.action,
  }) ? necromancyJudgementFrame.action : null;
  const selectedPublicCardActionBase: PublicCardDisplayAction | null = cursorOwnedDiscardEffectFrameAction ?? selectJudgementAwarePublicCardAction({
    dueReplacement: cursorOwnedJudgementReplacementAction,
    retainedNegation: heldPublicNegationReadAction,
    retainedAttackDodge: heldAttackDodgeReadAction,
    latestCommitted: livePublicCardAction,
  });
  const selectedPublicCardAction: PublicCardDisplayAction | null = selectedPublicCardActionBase;
  const activeJudgementRevealRoute = useMemo(() => {
    if (!activeEvent) return null;
    const selectedActionCardIds = selectedPublicCardAction ? [
      selectedPublicCardAction.cardFace?.id,
      selectedPublicCardAction.response?.cardFace?.id,
      selectedPublicCardAction.deflection?.cardFace.id,
      ...(selectedPublicCardAction.responseHistory ?? []).flatMap((response) => [response.cardFace?.id, ...(response.cardFaces ?? []).map((card) => card.id)]),
      ...(selectedPublicCardAction.responses ?? []).flatMap((response) => [response.cardFace?.id, ...(response.cardFaces ?? []).map((card) => card.id)]),
    ].filter((cardId): cardId is string => Boolean(cardId)) : [];
    return routePublicJudgementReveal({
      event: activeEvent,
      timeline: room.timeline,
      roomCode: room.code,
      viewerId: room.meId,
      existingOwners: [
        ...selectedActionCardIds.map((physicalCardId) => ({
          eventId: selectedPublicCardAction?.rootEventId ?? "",
          physicalCardId,
          owner: "PublicCardDisplay",
        })),
      ],
      completedReveals: completedPublicCardReveals,
    });
  }, [activeEvent, room.timeline, room.code, room.meId, selectedPublicCardAction, completedPublicCardReveals]);
  const publicStagePresentationSnapshot: PublicStagePresentationSnapshot | null = room.presentationSnapshot
    ? ((snapshot) => {
      const { localControl, viewerNegationChoice, ...publicSnapshot } = snapshot;
      void localControl;
      void viewerNegationChoice;
      return publicSnapshot;
    })(room.presentationSnapshot)
    : null;
  const publicStagePlayers = room.players.map(({ id, name, seat, alive }) => ({ id, name, seat, alive }));
  const publicStageFactInputs = [
    ...(publicStagePresentationSnapshot?.publicEventFacts ?? []),
    ...(publicStagePresentationSnapshot?.retainedPublicEventFacts ?? []),
    ...queuedPublicH4Facts.values(),
  ];
  const selectedCardHasDedicatedZoneOwner = hasDedicatedPublicCardZoneOwner({
    cardId: selectedPublicCardAction?.cardFace?.id,
    equipmentCardId: activeEquipmentZoneTransition?.physicalCardId,
    judgementCardId: activeJudgementZoneTransition?.physicalCardId,
    publicJudgementCardIds,
    discardCardIds: activePublicDiscardTransition?.transitions.map((transition) => transition.physicalCardId) ?? [],
    handRevealCardId: activePublicHandRevealTransition?.physicalCardId,
  });
  const selectedActionIsNegationPresentation = isPublicStageNegationPresentation({
    action: selectedPublicCardAction,
    interactionStage: publicStagePresentationSnapshot?.interaction?.stage,
  });
  const narratableInteractionFacts = narratablePublicStageFacts({
    publicFacts: publicStagePresentationSnapshot?.publicEventFacts ?? [],
    retainedFacts: publicStagePresentationSnapshot?.retainedPublicEventFacts ?? [],
    queuedFacts: [...queuedPublicH4Facts.values()],
  });
  const livePublicJudgementPresentation = selectLivePublicJudgementH4({
    candidate: currentPublicJudgementPresentation,
    timeline: room.timeline,
    cursor: publicH4PresentationCursor
      ? { id: publicH4PresentationCursor.id, publicSequence: publicH4PresentationCursor.publicSequence }
      : null,
    cursorIsActive: Boolean(activeEvent && publicH4PresentationCursor?.id === activeEvent.id),
    presentedEventIds,
    semanticFacts: narratableInteractionFacts,
  });
  const currentPublicJudgementNarration = publicJudgementNarrationForPresentation(livePublicJudgementPresentation);
  const { factAtCursor: currentFactAtPresentationCursor, isExactCursorFact: cursorPublicH4Fact, currentInteractionFact } = selectPublicStageCurrentFact({
    facts: narratableInteractionFacts,
    cursor: publicH4PresentationCursor ? { id: publicH4PresentationCursor.id, publicSequence: publicH4PresentationCursor.publicSequence } : null,
    interactionStage: publicStagePresentationSnapshot?.interaction?.stage,
    retainedPublicEvent: publicStagePresentationSnapshot?.retainedPublicEvent ?? null,
    timelineEventIds: publicAnnouncementTimelineEventIds,
    laterPublicPlayEventIds: laterPublicCardPlayEventIds,
  });
  // NEGATION normally suppresses generic stage narration. The exact committed
  // Duel root is the one exception: its already-proven root fact must still
  // supply the first H4 while the response window is open.
  const duelNegationRootFactAtCursor = duelNegationProofCandidate
    && duelPublicStageOwner.stageOwner === "NEGATION"
    && publicH4PresentationCursor?.id === duelNegationProofCandidate.rootEvent.id
    && cursorPublicH4Fact
    && currentFactAtPresentationCursor?.eventId === duelNegationProofCandidate.rootEvent.id
    ? currentFactAtPresentationCursor
    : null;
  const duelCursorPublicNarration = duelNegationRootFactAtCursor
    ? duelNegationRootCursorNarration({
      identity: room.presentationSnapshot?.identity ?? null,
      interaction: room.presentationSnapshot?.interaction ?? null,
      cursorEventId: duelNegationProofCandidate.rootEvent.id,
      fact: duelNegationRootFactAtCursor,
      factCount: narratableInteractionFacts.filter((fact) => fact.eventId === duelNegationProofCandidate.rootEvent.id).length,
      root: {
        semantics: "PROVEN",
        interactionId: duelNegationProofCandidate.chain.interactionId!,
        rootFrameId: clientPresentation.rootFrameId!,
        checkpointId: clientPresentation.checkpointId!,
        presentationRevision: clientPresentation.presentationRevision!,
        eventId: duelNegationProofCandidate.rootEvent.id,
        resolutionId: duelNegationProofCandidate.rootEvent.resolutionId,
        sourceId: duelNegationProofCandidate.root.source.id!,
        targetId: duelNegationProofCandidate.root.targets[0]!.id!,
        card: duelNegationProofCandidate.rootEvent.card,
      },
      players: room.players.map(({ id, name }) => ({ id, name })),
    })
    : duelExchangeDisplayCandidate
    && duelPublicStageOwner.stageOwner === "DUEL_EXCHANGE"
    && publicH4PresentationCursor && cursorPublicH4Fact
    && currentInteractionFact?.eventId === publicH4PresentationCursor.id
    ? duelPublicCursorNarration({
      stageOwner: duelPublicStageOwner.stageOwner,
      identity: room.presentationSnapshot?.identity ?? null,
      interaction: room.presentationSnapshot?.interaction ?? null,
      cursorEventId: publicH4PresentationCursor.id,
      fact: currentInteractionFact,
      factCount: narratableInteractionFacts.filter((fact) => fact.eventId === publicH4PresentationCursor.id).length,
      exchange: {
        semantics: "PROVEN",
        interactionId: duelExchangeDisplayCandidate.exchange.interactionId,
        rootFrameId: duelExchangeDisplayCandidate.exchange.rootFrameId,
        checkpointId: duelExchangeDisplayCandidate.exchange.checkpointId,
        presentationRevision: duelExchangeDisplayCandidate.exchange.presentationRevision,
        root: {
          eventId: duelExchangeDisplayCandidate.exchange.root.eventId,
          resolutionId: duelExchangeDisplayCandidate.exchange.root.resolutionId,
          sourceId: duelExchangeDisplayCandidate.exchange.root.sourceId,
          targetId: duelExchangeDisplayCandidate.exchange.root.targetId,
        },
        responses: duelExchangeDisplayCandidate.responses.map((response) => ({
          ...response.response,
          cardFaces: response.cardFaces,
          playedAs: "playedAs" in response.responseEvent ? response.responseEvent.playedAs : undefined,
          serpentSpearFrame: Boolean(response.serpentFrame),
        })),
        responseCount: duelExchangeDisplayCandidate.exchange.responseCount,
      },
      rootCard: duelExchangeDisplayCandidate.rootEvent.card,
      players: room.players.map(({ id, name }) => ({ id, name })),
    })
    : null;
  const publicStageFaceReferenceRootIds = new Set([
    selectedPublicCardAction?.rootEventId,
    currentInteractionFact?.rootEventId,
  ].filter((eventId): eventId is string => Boolean(eventId)));
  const publicStageCardFaceReferencesByEventId: PublicCardFaceReferencesByEventId = Object.fromEntries(
    uniquePublicH4Facts(publicStageFactInputs)
      .filter((fact) => publicStageFaceReferenceRootIds.has(fact.rootEventId ?? fact.eventId)
        || publicStageFaceReferenceRootIds.has(fact.eventId))
      .flatMap((fact) => {
        const reference = publicPlayCardFaceReferenceForFact(fact, room.timeline);
        return reference ? [[fact.eventId, reference] as const] : [];
      }),
  );
  const genericPublicFactNarration = derivePublicStageNegationNarration({
    snapshot: publicStagePresentationSnapshot,
    players: publicStagePlayers,
    action: selectedPublicCardAction,
    isNegationPresentation: selectedActionIsNegationPresentation,
    faceReferencesByEventId: publicStageCardFaceReferencesByEventId,
  });
  const duelAwarePublicNegationNarration = duelNegationRootH4Narration({
    stageOwner: duelPublicStageOwner.stageOwner,
    identity: room.presentationSnapshot?.identity ?? null,
    interaction: room.presentationSnapshot?.interaction ?? null,
    rootEventId: duelNegationProofCandidate?.rootEvent.id ?? null,
    rootNarration: duelCursorPublicNarration,
    negationNarration: genericPublicFactNarration,
  });
  const activeEventSupersedesDiscard = publicStageDiscardIsSuperseded({
    cursorEventId: activeEvent?.id,
    cursorPublicSequence: activeEvent ? (activeEvent as GameEvent & { publicSequence?: number }).publicSequence : undefined,
    discardEventId: latestPublicDiscardAnnouncement?.eventId,
    discardOrder: latestPublicDiscardAnnouncement?.order,
  });
  const publicDiscardCandidate = publicStageDiscardCandidate({
    announcement: latestPublicDiscardAnnouncement,
    presentedEventIds,
    superseded: activeEventSupersedesDiscard,
  });
  const fanjianSettlementNarration = projectFanjianSettlementNarration(skillEffectSettlementCandidate, publicProjectionTimeline);
  const scopedRetaliationSettlementNarration = cardAcquisitionNarration({
    candidate: stealSettlementCandidate,
    privateParticipant: privateStealSettlementParticipant,
    scope: { roomCode: room.code, viewerId: room.meId, sessionEpoch },
    viewerSwitchPending: privateStealViewerSwitchPending,
    currentInteractionEventId: currentInteractionFact?.eventId,
    timeline: publicProjectionTimeline,
  });
  const retaliationSettlementNarration = scopedRetaliationSettlementNarration?.scope.roomCode === room.code
    && scopedRetaliationSettlementNarration.scope.viewerId === room.meId
    && scopedRetaliationSettlementNarration.scope.sessionEpoch === sessionEpoch
    ? scopedRetaliationSettlementNarration.narration
    : null;
  const derivedPublicStageNarration = retaliationSettlementNarration || fanjianSettlementNarration
    ? null
    : derivePublicStageInteractionNarration({
    snapshot: publicStagePresentationSnapshot,
    players: publicStagePlayers,
    currentFact: currentInteractionFact ?? (duelCursorPublicNarration ? duelNegationRootFactAtCursor : null),
    duelCursorNarration: duelCursorPublicNarration,
    liveKirinBowEffectEventId: freshKirinBowEffectEventId(selectedPublicCardAction),
    retaliationSettlementOwnsCurrentFact: publicRetaliationSettlementOwnsEvent(currentInteractionFact?.eventId, cardAcquisitionSettlements),
    committedPublicFacts: [...queuedPublicH4Facts.values()],
    canonicalDiscardCopy: currentInteractionFact
      ? canonicalPublicDiscardPresentationByEvent.get(currentInteractionFact.eventId)?.copy
      : undefined,
    faceReferencesByEventId: publicStageCardFaceReferencesByEventId,
  });
  // These viewer-scoped overlays intentionally retain their original GameRoom precedence.
  const stagePublicInteractionNarration = retaliationSettlementNarration
    ?? fanjianSettlementNarration
    ?? derivedPublicStageNarration;
  const publicInteractionNarration = publicInteractionNarrationWithJudgement(
    stagePublicInteractionNarration,
    currentPublicJudgementNarration,
  );
  const judgementNarrationBelongsToAction = publicJudgementNarrationBelongsToAction({
    presentation: livePublicJudgementPresentation,
    narration: publicInteractionNarration,
    action: selectedPublicCardAction,
  });
  const interactionNarrationBelongsToAction = publicInteractionNarrationBelongsToAction({
    judgementNarrationBelongsToAction,
    narration: publicInteractionNarration,
    action: selectedPublicCardAction,
    activeJudgementRevealRoute: Boolean(activeJudgementRevealRoute),
    currentInteractionEffectKind: currentInteractionFact?.effect?.kind,
  });
  const publicEffectFrameOwnsRoot = publicEffectFrameOwnsInteractionRoot({
    narration: publicInteractionNarration,
    frame: selectedPublicCardAction?.publicCardEffectFrame,
    judgementNarrationBelongsToAction,
  });
  const protectPublicInteractionUpperH4 = Boolean(publicInteractionNarration);
  const deflectionForPublicAction = (action: PublicCardDisplayAction | null) => {
    if (!action || action.cardKind !== "Attack" || action.motion?.type !== "attack-dodge" || !action.targetId) return null;
    const proofs = clientPresentation.deflectionActions.filter((proof) => proof.semantics === "PROVEN"
      && proof.rootEventId === action.rootEventId
      && proof.sourceId === action.sourceId
      && proof.replacementTargetId === action.targetId
      && (!action.interactionId || proof.interactionId === action.interactionId)
      && (!action.rootFrameId || proof.rootFrameId === action.rootFrameId));
    if (proofs.length !== 1) return null;
    const proof = proofs[0];
    const rootEvents = room.timeline.filter((event) => event.id === proof.rootEventId);
    const costEvents = room.timeline.filter((event) => event.id === proof.eventId);
    if (rootEvents.length !== 1 || costEvents.length !== 1) return null;
    const rootEvent = rootEvents[0];
    const costEvent = costEvents[0];
    if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
      || rootEvent.resolutionId !== proof.rootResolutionId
      || rootEvent.card.id !== proof.rootCardId
      || rootEvent.card.id !== action.cardFace?.id
      || rootEvent.card.kind !== "Attack" && rootEvent.playedAs?.toLowerCase() !== "attack"
      || costEvent.type !== "card" && costEvent.type !== "cards"
      || costEvent.action !== "discard" || costEvent.presentation === false
      || costEvent.resolutionId !== proof.rootResolutionId) return null;
    const costCards = eventCards(costEvent);
    const [costCard] = costCards;
    if (costCards.length !== 1 || !costCard
      || costCard.id !== proof.costCardId || costCard.kind !== proof.costCard.kind
      || costCard.suit !== proof.costCard.suit || costCard.rank !== proof.costCard.rank) return null;
    const actor = room.players.find((player) => player.id === proof.actorId);
    const replacement = room.players.find((player) => player.id === proof.replacementTargetId);
    if (!actor?.name || !replacement?.name || proof.actorId !== proof.originalTargetId
      || proof.actorId === proof.sourceId || proof.actorId === proof.replacementTargetId) return null;
    const publicNotice = `${actor.name} used Deflection, discarding ${publicH4CardFaceReference(costCard, "a card")} and redirecting ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} to ${replacement.name}.`;
    return {
      eventId: proof.eventId,
      actorId: proof.actorId,
      actorName: actor.name,
      cardFace: proof.costCard,
      ariaLabel: publicNotice,
      publicNotice,
    };
  };
  const activeDeflectionAction = deflectionForPublicAction(selectedPublicCardAction);
  const selectedLustOrderOwnsActivityBand = Boolean(selectedPublicCardAction
    && (selectedPublicCardAction.motion?.type === "lust-cost" || selectedPublicCardAction.motion?.type === "lust-duel")
    && (publicActivityStatus.kind === "response"));
  const {
    attackConversionFrameCandidate,
    ambushmentConversionFrameCandidate,
    captivatingConversionFrameCandidate,
    braveheartDodgeResponseFrameCandidate,
    empressDowagerDodgeResponseFrameCandidate,
  } = projectSelectedActionEffectFrames({
    selectedAction: selectedPublicCardAction,
    timeline: room.timeline,
    effects: room.presentationSnapshot?.publicCardEffects ?? [],
    attackDodgeResponses: clientPresentation.attackDodgeResponses ?? [],
    players: room.players,
  });
  const publicAnnouncementIdentity = selectedPublicCardAction ? (() => {
    const identity = room.presentationSnapshot?.identity;
    const interaction = room.presentationSnapshot?.interaction;
    if (!identity || !interaction || interaction.semantics !== "PROVEN"
      || !interaction.stage || !interaction.interactionId || !interaction.rootFrameId
      || identity.interactionId !== interaction.interactionId
      || identity.checkpointId !== interaction.checkpointId
      || identity.presentationRevision !== interaction.presentationRevision
      || selectedPublicCardAction.interactionId !== interaction.interactionId
      || selectedPublicCardAction.rootFrameId !== interaction.rootFrameId) return undefined;
    const harvestNarration = selectedPublicCardAction.cardKind === "BumperHarvest"
      ? selectedPublicCardAction.publicNegationNarration : undefined;
    const narration = harvestNarration
      ?? (interactionNarrationBelongsToAction ? publicInteractionNarration : null)
      ?? genericPublicFactNarration
      ?? selectedPublicCardAction.publicNegationNarration;
    const latestPublicEventId = narration?.phase === "FINAL"
      ? narration.eventId
      : narration?.latestCommittedEventId
        ?? narration?.eventId
        ?? selectedPublicCardAction.response?.eventId
        ?? selectedPublicCardAction.responses?.at(-1)?.eventId
        ?? selectedPublicCardAction.responseHistory?.at(-1)?.eventId
        ?? selectedPublicCardAction.settlement?.eventId
        ?? selectedPublicCardAction.rootEventId;
    const latestPublicActorId = (interactionNarrationBelongsToAction ? publicInteractionNarration?.actorId : undefined) ?? [
      ...(selectedPublicCardAction.response ? [selectedPublicCardAction.response] : []),
      ...(selectedPublicCardAction.responses ?? []),
      ...(selectedPublicCardAction.responseHistory ?? []),
    ].find((response) => response.eventId === latestPublicEventId)?.actorId
      ?? selectedPublicCardAction.sourceId;
    return {
      presentationStage: interaction.stage,
      serverRevision: identity.presentationRevision,
      selectedPresenterRevision: selectedPublicCardAction.presentationRevision ?? null,
      semanticOwner: interaction.stage,
      interactionId: interaction.interactionId,
      rootFrameId: interaction.rootFrameId,
      checkpointId: identity.checkpointId,
      latestPublicEventId,
      latestPublicActorId,
    };
  })() : undefined;
  const domainPublicCardDisplayAction: PublicCardDisplayAction | null = selectedPublicCardAction ? {
    ...selectedPublicCardAction,
    motion: publicCardMotionForCommittedCard(
      selectedPublicCardAction,
      room.code,
      publicCardJourneySeenEventIds,
      selectedCardHasDedicatedZoneOwner,
    ) ?? undefined,
    publicAnnouncementIdentity,
    ...publicActionAnnouncementOverride({
      action: selectedPublicCardAction,
      judgementNarrationBelongsToAction,
      interactionNarrationBelongsToAction,
      narration: publicInteractionNarration,
      effectFrameOwnsInteractionRoot: publicEffectFrameOwnsRoot,
    }),
    ...(oathRecoveryCandidate?.latest && selectedPublicCardAction.publicInteractionNarration?.eventId === oathRecoveryCandidate.fact.eventId
      ? { publicInteractionNarration: selectedPublicCardAction.publicInteractionNarration, suppressAnnouncement: false } : {}),
    ...(duelAwarePublicNegationNarration ? { publicNegationNarration: duelAwarePublicNegationNarration, suppressAnnouncement: false } : {}),
    ...(attackConversionFrameCandidate ? {
      cardLabel: attackConversionFrameCandidate.spec.title,
      ariaLabel: attackConversionFrameCandidate.accessibleLabel,
      publicNotice: attackConversionFrameCandidate.publicNotice,
      publicNoticeCompact: `${attackConversionFrameCandidate.proof.owner.name} used ${attackConversionFrameCandidate.spec.skillName} AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack}.`,
      publicCardEffectFrame: attackConversionFrameCandidate.publicCardEffectFrame,
    } : {}),
    ...(ambushmentConversionFrameCandidate ? {
      cardLabel: "AMBUSHMENT · AS BURNING BRIDGES",
      ariaLabel: ambushmentConversionFrameCandidate.accessibleLabel,
      publicNotice: ambushmentConversionFrameCandidate.publicNotice,
      publicNoticeCompact: `${ambushmentConversionFrameCandidate.proof.owner.name} used Ambushment AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Dismantle} on ${ambushmentConversionFrameCandidate.proof.target.name}.`,
      publicCardEffectFrame: ambushmentConversionFrameCandidate.publicCardEffectFrame,
    } : {}),
    ...(captivatingConversionFrameCandidate ? {
      cardLabel: "CAPTIVATING · AS OVERINDULGENCE",
      ariaLabel: captivatingConversionFrameCandidate.accessibleLabel,
      publicNotice: captivatingConversionFrameCandidate.publicNotice,
      publicNoticeCompact: `${captivatingConversionFrameCandidate.proof.owner.name} used Captivating AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Overindulgence} on ${captivatingConversionFrameCandidate.proof.target.name}.`,
      publicCardEffectFrame: captivatingConversionFrameCandidate.publicCardEffectFrame,
    } : {}),
    ...(braveheartDodgeResponseFrameCandidate && selectedPublicCardAction.response ? {
      response: {
        ...selectedPublicCardAction.response,
        ariaLabel: braveheartDodgeResponseFrameCandidate.accessibleLabel,
        semanticLabel: "ATTACK AS DODGE",
      },
      publicNotice: braveheartDodgeResponseFrameCandidate.publicNotice,
      publicNoticeCompact: `${braveheartDodgeResponseFrameCandidate.proof.owner.name} used Braveheart · ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge}.`,
      publicCardEffectFrame: braveheartDodgeResponseFrameCandidate.publicCardEffectFrame,
    } : {}),
    ...(empressDowagerDodgeResponseFrameCandidate && selectedPublicCardAction.response ? {
      response: {
        ...selectedPublicCardAction.response,
        ariaLabel: empressDowagerDodgeResponseFrameCandidate.accessibleLabel,
        semanticLabel: "AS DODGE",
      },
      publicNotice: empressDowagerDodgeResponseFrameCandidate.publicNotice,
      publicNoticeCompact: `${empressDowagerDodgeResponseFrameCandidate.proof.owner.name} used Empress Dowager · AS ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge}.`,
      publicCardEffectFrame: empressDowagerDodgeResponseFrameCandidate.publicCardEffectFrame,
    } : {}),
    publicActivityMessage: selectedLustOrderOwnsActivityBand
      ? publicActivityStatus.heading ?? publicActivityStatus.text : undefined,
    publicActivityAccessibleMessage: selectedLustOrderOwnsActivityBand
      ? [publicActivityStatus.text, publicActivityStatus.stage].filter(Boolean).join(" · ") : undefined,
    ...(selectedPublicCardAction.motion?.type === "attack-dodge" ? {
      motion: {
        ...selectedPublicCardAction.motion,
        deflectionFresh: Boolean(activeDeflectionAction && !publicCardJourneySeenEventIds.has(activeDeflectionAction.eventId)),
      },
    } : {}),
    deflection: activeDeflectionAction ?? undefined,
  } : null;
  const dueJudgementReplacementOwnsCursor = Boolean(cursorOwnedJudgementReplacementAction
    && publicH4PresentationCursor?.id === cursorOwnedJudgementReplacementAction.rootEventId
    && currentPublicJudgementPresentation?.eventId === cursorOwnedJudgementReplacementAction.rootEventId);
  const sharedContributionAction = sharedContributionDisplayAction({
    roomCode: room.code,
    timeline: room.timeline,
    sharedResponseContributionProofs: room.presentationSnapshot?.sharedResponseContributions ?? [],
    attackDodgeResponseProofs: (room.presentationSnapshot?.attackDodgeResponses ?? []).map(({ responseEventId }) => ({ responseEventId })),
    publicCardEffectProofs: room.presentationSnapshot?.publicCardEffects ?? [],
    publicPlayers: room.players.map(({ id, name, hero }) => ({ id, name, hero })),
    currentEventFact: currentInteractionFact,
    seenEventIds: publicCardJourneySeenEventIds,
    selectedPublicDisplayAction: domainPublicCardDisplayAction,
    currentPublicNarration: publicInteractionNarration,
    preserveDueJudgementReplacement: dueJudgementReplacementOwnsCursor,
  });
  const activeEquipmentFact = activeEquipmentZoneTransition
    ? queuedPublicH4Facts.get(activeEquipmentZoneTransition.eventId)
      ?? (currentFactAtPresentationCursor?.eventId === activeEquipmentZoneTransition.eventId ? currentFactAtPresentationCursor : null)
    : null;
  const activeEquipmentJourneyAction = activeEquipmentZoneTransition?.destination === "EQUIPMENT"
    && activeEvent?.type === "card" && activeEvent.id === activeEquipmentZoneTransition.eventId
    ? publicEquipmentCardDisplayAction({
      event: activeEvent,
      route: activeEquipmentZoneTransition,
      fact: activeEquipmentFact,
      narration: publicInteractionNarration?.eventId === activeEquipmentZoneTransition.eventId ? publicInteractionNarration : null,
      roomCode: room.code,
      viewerId: room.meId,
      seenEventIds: publicCardJourneySeenEventIds,
    })
    : null;
  const publicCardDisplayAction = activeEquipmentJourneyAction ?? sharedContributionAction ?? domainPublicCardDisplayAction;
  const publicCardDisplayOwnershipIdentity = publicCardDisplayAction
    ? publicCardJourneyOwnershipIdentity(publicCardDisplayAction, room.code)
    : "";
  const publicCardJourneyActivationIdentity = JSON.stringify([room.code, room.meId, sessionEpoch, publicCardDisplayOwnershipIdentity]);
  publicCardJourneyActivationRef.current = nextOperationJourneyActivationForIdentity(
    publicCardJourneyActivationRef.current, publicCardJourneyActivationIdentity,
  );
  const publicCardJourneyActivationGeneration = String(publicCardJourneyActivationRef.current.generation);
  const publicJourneyParkScopeKey = JSON.stringify([room.code, room.meId, sessionEpoch]);
  completedPublicJourneyParkClaimsRef.current = nextOperationJourneyParkLedgerForScope(
    completedPublicJourneyParkClaimsRef.current, publicJourneyParkScopeKey,
  );
  const publicCardDisplayOwnershipScopeGeneration = publicCardDisplayAction
    ? [publicCardDisplayOwnershipIdentity, publicCardDisplayAction.motion?.scopeKey ?? publicCardDisplayAction.rootEventId, room.meId].join("\u001f")
    : "";
  expectedPublicCardOwnershipRef.current = publicCardDisplayOwnershipIdentity
    ? { roomCode: room.code, viewerId: room.meId, actionKey: publicCardDisplayOwnershipIdentity, scopeGeneration: publicCardDisplayOwnershipScopeGeneration }
    : { roomCode: room.code, viewerId: room.meId, actionKey: "", scopeGeneration: "" };
  const markPublicCardDisplayEventParked = useCallback((
    eventId: string,
    equipmentClaim: NonNullable<PublicCardDisplayAction["zoneTransition"]> | undefined,
    report: NextOperationJourneyClaim,
  ): boolean => {
    const scopeKey = JSON.stringify([room.code, room.meId, sessionEpoch]);
    const currentClaimMatches = currentNextOperationJourneyClaimsRef.current
      .some((claim) => nextOperationJourneyClaimMatches(claim, report));
    const equipmentOwnerExpected = Boolean(equipmentClaim
      || activeEquipmentZoneTransition?.eventId === eventId
      || publicCardDisplayAction?.zoneTransition?.eventId === eventId);
    const ownerKind = equipmentOwnerExpected ? "equipment" : publicCardDisplayAction?.motion?.type ?? "public-journey";
    const claimKey = JSON.stringify([
      report.roomCode, report.viewerId, report.sessionEpoch, report.rootEventId,
      report.eventId, report.generation, report.claimId,
    ]);
    const reject = (reason: string, routeStatus: string, exactEquipmentClaimMatches = false) => {
      setPublicJourneyParkDiagnostic({
        scopeKey, result: "rejected", reason, ownerKind,
        exactRetirementScheduled: false, journeyReportAccepted: false,
      });
      recordAttackDodgeUxTrace("pace-journey-park-callback", {
        result: "rejected", reason, ownerKind, routeStatus,
        currentScopeMatches: report.roomCode === room.code && report.viewerId === room.meId && report.sessionEpoch === sessionEpoch,
        currentJourneyClaimMatches: currentClaimMatches,
        exactEquipmentClaimMatches,
        duplicate: reason === "duplicate-callback",
      });
      return false;
    };

    if (report.eventId !== eventId || !currentClaimMatches
      || report.roomCode !== room.code || report.viewerId !== room.meId || report.sessionEpoch !== sessionEpoch) {
      return reject("stale-current-journey-claim", "not-evaluated");
    }

    let exactEquipmentClaimMatches = false;
    let refreshedRoute: PublicPresentationRoute | null = null;
    if (equipmentOwnerExpected) {
      const transition = activeEquipmentZoneTransition;
      const currentActionClaim = publicCardDisplayAction?.zoneTransition;
      const latestRoom = roomSessionStore.getSnapshot();
      const latestEvent = latestRoom?.timeline.find((event) => event.id === eventId);
      exactEquipmentClaimMatches = Boolean(equipmentClaim && transition?.destination === "EQUIPMENT"
        && transition.eventId === eventId && currentActionClaim
        && transition.scope.roomCode === room.code && transition.scope.viewerId === room.meId
        && activeEvent?.type === "card" && activeEvent.action === "equip" && activeEvent.id === eventId
        && activeEvent.card.id === transition.physicalCardId && activeEvent.actorId === transition.ownerId
        && currentActionClaim.claimId === transition.claimId && currentActionClaim.eventId === transition.eventId
        && currentActionClaim.physicalCardId === transition.physicalCardId && currentActionClaim.ownerId === transition.ownerId
        && currentActionClaim.slot === transition.slot && currentActionClaim.h4EventId === eventId
        && equipmentClaim.claimId === currentActionClaim.claimId && equipmentClaim.eventId === currentActionClaim.eventId
        && equipmentClaim.physicalCardId === currentActionClaim.physicalCardId && equipmentClaim.ownerId === currentActionClaim.ownerId
        && equipmentClaim.slot === currentActionClaim.slot && equipmentClaim.h4EventId === currentActionClaim.h4EventId
        && latestRoom?.code === room.code && latestRoom.meId === room.meId
        && latestEvent?.type === "card" && latestEvent.action === "equip"
        && latestEvent.actorId === currentActionClaim.ownerId && latestEvent.card.id === currentActionClaim.physicalCardId);
      if (!exactEquipmentClaimMatches || !latestRoom?.presentationSnapshot || !activeEvent || activeEvent.type !== "card") {
        return reject("equipment-owner-identity-mismatch", "not-evaluated", exactEquipmentClaimMatches);
      }
      refreshedRoute = routePublicEquipmentTransition({
        event: activeEvent,
        players: latestRoom.players,
        snapshot: latestRoom.presentationSnapshot,
        clientView: clientPresentation,
        roomCode: latestRoom.code,
        viewerId: latestRoom.meId,
        committedPublicFact: queuedPublicH4Facts.get(eventId),
        retiredTransitionIds: [...presentedEventIds],
      });
      if (!publicEquipmentArrivalCompletionMatches({
        route: refreshedRoute,
        claim: equipmentClaim!,
        roomCode: latestRoom.code,
        viewerId: latestRoom.meId,
        presentedEventIds,
      })) {
        const routeStatus = refreshedRoute?.kind === "blocked-invalid-proof" ? refreshedRoute.reason
          : refreshedRoute?.kind ?? "missing-route";
        return reject("equipment-route-rejected", routeStatus, exactEquipmentClaimMatches);
      }
    }

    if (completedPublicJourneyParkClaimsRef.current.claimKeys.has(claimKey)) {
      return reject("duplicate-callback", refreshedRoute?.kind ?? "journey-owner-accepted", exactEquipmentClaimMatches);
    }
    completedPublicJourneyParkClaimsRef.current.claimKeys.add(claimKey);

    if (equipmentOwnerExpected) {
      setPresentedEventIds((ids) => ids.has(eventId) ? ids : new Set([...ids, eventId]));
      setActiveEvent((currentEvent) => currentEvent?.id === eventId ? null : currentEvent);
    }
    // Only accepted current-owner parks are allowed to mark the public event seen.
    markPublicCardJourneyEventParked(eventId);
    if (publicCardDisplayAction?.publicCardEffectFrame?.effectId === "hua_tuo_prodigal_healer"
      && publicCardDisplayAction.rootEventId === eventId) {
      markProdigalHealerFrameRead(eventId);
    }
    setPublicJourneyParkDiagnostic({
      scopeKey, result: "accepted", reason: "current-owner-park-accepted", ownerKind,
      exactRetirementScheduled: equipmentOwnerExpected, journeyReportAccepted: false,
    });
    recordAttackDodgeUxTrace("pace-journey-park-callback", {
      result: "accepted", reason: "current-owner-park-accepted", ownerKind,
      routeStatus: refreshedRoute?.kind ?? "journey-owner-accepted",
      currentScopeMatches: true, currentJourneyClaimMatches: true,
      exactEquipmentClaimMatches, exactRetirementScheduled: equipmentOwnerExpected,
    });
    return true;
    // Queue setters are stable native useState dispatches returned by the lifecycle hook; preserve the original callback dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markProdigalHealerFrameRead, markPublicCardJourneyEventParked,
    activeEquipmentZoneTransition, activeEvent, clientPresentation, presentedEventIds, publicCardDisplayAction,
    queuedPublicH4Facts, room.code, room.meId, roomSessionStore, sessionEpoch]);
  const rootActionSource = publicCardDisplayAction ? room.players.find((player) => player.id === publicCardDisplayAction.sourceId) : null;
  const rootActionTarget = publicCardDisplayAction ? room.players.find((player) => player.id === publicCardDisplayAction.targetId) : null;
  const compactPublicPlayerNamesById = Object.fromEntries(room.players.flatMap((player) => player.hero
    ? [[player.id, heroName(player.hero)] as const]
    : []));
  const publicForegroundArbitration = derivePublicForegroundArbitration({
    scope: { roomCode: room.code, viewerId: room.meId, sessionEpoch },
    action: publicCardDisplayAction,
    reports: nextOperationJourneyReports,
    activationGeneration: publicCardJourneyActivationGeneration,
    currentAction: room.currentAction,
    targetPreviewActive: Boolean(targetPreviewPresentation),
    turnActionAuthorized: ordinaryTurnActionSurfaceAuthorized,
    triggerActionAuthorized: ordinaryTurnActionAuthorized("trigger"),
    opponentInspectionRequested: Boolean(opponentInspectionPresentation),
    targetCardPickerInModal,
    skillEffectActionCandidate: Boolean(skillEffectActionCandidate),
    expandedOpponent: Boolean(expandedOpponentId),
    groupScopePreviewActive: groupScopePreview.active,
  });
  const rootActionTemporarilyBlocked = publicForegroundArbitration.rootActionTemporarilyBlocked;
  const retainPublicCardHistoryDuringInspection = Boolean((opponentInspectionPresentation || expandedOpponentId)
    && !targetPreviewPresentation
    && !(targetCardPickerInModal && !skillEffectActionCandidate)
    && !groupScopePreview.active);
  const retainHarvestHistoryDuringInspection = Boolean(publicCardDisplayAction?.cardFace?.kind === "BumperHarvest"
    && retainPublicCardHistoryDuringInspection);
  const retainDuelHistoryDuringInspection = Boolean(
    (publicCardDisplayAction?.motion?.type === "duel" || publicCardDisplayAction?.motion?.type === "lust-duel")
    && retainPublicCardHistoryDuringInspection);
  const publicCardDisplayReadinessState = publicCardDisplayReadiness({
    action: publicCardDisplayAction,
    sourceName: rootActionSource?.name,
    targetName: rootActionTarget?.name,
    rootActionBlocked: rootActionTemporarilyBlocked,
  });
  const publicCardDisplayEnabled = publicCardDisplayReadinessState.enabled;
  // The initial LUST order copy names the proven first actor, so it owns the
  // centre band only until the first public Duel response is committed.
  const lustOrderOwnsActivityBand = Boolean(publicCardDisplayEnabled && selectedLustOrderOwnsActivityBand);
  const publicCardDisplayReady = publicCardDisplayReadinessState.ready;
  const targetCardChoiceAnnouncement = publicCardDisplayAction && room.pendingTargetCard
    && rootActionSource?.name && rootActionTarget?.name
    && room.pendingTargetCard.actorId === room.meId
    && room.currentAction?.kind === "target_card"
    && room.currentAction.actorId === room.meId
    && canUseAction(room.currentAction, "choose_target_card")
    && publicCardDisplayAction.sourceId === room.pendingTargetCard.sourceId
    && publicCardDisplayAction.targetId === room.pendingTargetCard.targetId
    && publicCardDisplayAction.cardKind === room.pendingTargetCard.cardKind
    ? `${rootActionSource.name} choosing a card to ${room.pendingTargetCard.cardKind === "Steal" ? "take" : "discard"} from ${rootActionTarget.name}.`
    : null;
  const targetCardChoiceMergeChecks = {
    unified: pendingTargetCardUsesUnifiedModal,
    pending: Boolean(room.pendingTargetCard),
    actor: room.pendingTargetCard?.actorId === room.meId,
    source: room.pendingTargetCard?.sourceId === room.meId,
    actionOwner: room.isMyAction && room.currentAction?.actorId === room.meId,
    legal: canUseAction(room.currentAction, "choose_target_card"),
    target: pendingTargetCardSelectableSelection?.targetId === room.pendingTargetCard?.targetId,
    display: publicCardDisplayReady,
    event: Boolean(publicCardDisplayAction?.rootEventId),
    publicSource: publicCardDisplayAction?.sourceId === room.pendingTargetCard?.sourceId,
    publicTarget: publicCardDisplayAction?.targetId === room.pendingTargetCard?.targetId,
    publicKind: publicCardDisplayAction?.cardKind === room.pendingTargetCard?.cardKind,
    names: Boolean(rootActionSource?.name && rootActionTarget?.name),
    announcement: Boolean(targetCardChoiceAnnouncement),
  };
  const targetCardChoiceMergeMiss = Object.entries(targetCardChoiceMergeChecks).filter(([, matches]) => !matches).map(([key]) => key).join(",");
  const targetCardChoiceSharedCopyReady = Boolean(
    room.pendingTargetCard
    && publicCardDisplayAction
    && publicCardDisplayAction?.rootEventId
    && publicCardDisplayAction.sourceId === room.pendingTargetCard.sourceId
    && publicCardDisplayAction.targetId === room.pendingTargetCard.targetId
    && publicCardDisplayAction.cardKind === room.pendingTargetCard.cardKind
    && rootActionSource?.name
    && rootActionTarget?.name
    && targetCardChoiceAnnouncement,
  );
  const pendingTargetCardPoolPlacement = useBattlefieldChoicePlacement({
    enabled: pendingTargetCardUsesUnifiedModal && pendingTargetCardPoolZones.length > 0,
    playerCount: room.players.length,
    placementKey: [room.code, room.meId, room.actionRevision ?? "", pendingTargetCardSelectableSelection?.targetId ?? "", ...(pendingTargetCardSelectableSelection?.eligibleKeys ?? [])].join("\u001f"),
    centralTargetLayout: pendingTargetCardUsesUnifiedModal,
    rootEventId: targetCardChoiceSharedCopyReady ? publicCardDisplayAction?.rootEventId : undefined,
  });
  const targetCardPoolCompactLayout = Boolean(pendingTargetCardPoolPlacement.insets?.width);
  const targetCardChoiceMergeActive = Boolean(targetCardChoiceSharedCopyReady && targetCardPoolCompactLayout && pendingTargetCardPoolPlacement.ready);
  const targetCardChoiceStageTitle = targetCardChoiceSharedCopyReady && targetCardPoolCompactLayout && targetCardChoiceAnnouncement
    ? targetCardChoiceAnnouncement
    : room.pendingTargetCard && pendingTargetCardPublicSource && pendingTargetCardPublicTarget
      ? `${room.pendingTargetCard.cardKind === "Steal" ? "STEAL" : "BURNING BRIDGES"} · ${pendingTargetCardPublicSource.name} → ${pendingTargetCardPublicTarget.name}`
      : pendingTargetCardActionName ?? "Target card";
  const targetCardChoiceInstruction = room.pendingTargetCard ? "Choose one card" : "Choose a target card";
  const targetCardChoicePanelLabel = targetCardChoiceSharedCopyReady && targetCardPoolCompactLayout && targetCardChoiceAnnouncement
    ? `${targetCardChoiceAnnouncement} Choose one card.`
    : `${pendingTargetCardActionName ?? "Target card"} target card selection`;
  const combinedChoicePoolTarget: PublicTargetPoolView | null = combinedChoiceSelection
    ? { handCount: combinedChoiceSelection.eligibleKeys.length, equipmentCards: [], judgementCards: [] }
    : null;
  const combinedChoicePoolZones: TargetCardPoolZone[] = combinedChoiceSelection ? [{
    id: "hand",
    title: "Hand",
    accessibleName: `Hand · ${combinedChoiceSelection.eligibleKeys.length} cards`,
    choices: combinedChoiceSelection.eligibleKeys.map((opaqueKey): TargetCardPoolChoice => ({
      type: "concealed-position",
      opaqueKey,
      position: Number(opaqueKey.slice(5)),
      accessibleLabel: `Choose hidden Hand position ${Number(opaqueKey.slice(5)) + 1}`,
      state: triggerSelectedKeys.includes(opaqueKey) ? "selected" : "available",
    })),
  }] : [];
  const combinedChoicePlacement = useBattlefieldChoicePlacement({
    enabled: Boolean(combinedChoiceTriggerOption && combinedChoiceSelection && triggerResponse && responseDecisionReady && canUseAction(room.currentAction, "trigger")),
    playerCount: room.players.length,
    placementKey: [room.code, room.meId, room.actionRevision ?? "", combinedChoiceSelection?.targetId ?? "", ...(combinedChoiceSelection?.eligibleKeys ?? [])].join("\u001f"),
    centralTargetLayout: true,
    requireSafePlacement: true,
    protectActiveReveal: true,
  });
  const effectNoticeOwnedByPublicCardResult = publicEffectFrameOwnership({
    displayReady: publicCardDisplayReady,
    action: publicCardDisplayAction,
    interactionNarration: publicInteractionNarration,
    effectNoticeEventId: effectNotice?.eventId,
    acquisitionSettlements: cardAcquisitionSettlements,
  });
  const publicCardDisplayOwnsPresentation = publicCardDisplayOwnsStage({
    ready: publicCardDisplayReady,
    action: publicCardDisplayAction,
    sourceName: rootActionSource?.name,
    targetName: rootActionTarget?.name,
  });
  const scopedPublicBeautyNoticeInput: PublicBeautyNoticeInput | null = effectNotice
    && effectNotice.roomCode === room.code && effectNotice.viewerId === room.meId
    ? {
      eventId: effectNotice.eventId,
      heading: effectNotice.heading,
      message: effectNotice.message,
      segments: effectNotice.segments,
      exiting: effectNotice.exiting,
      beautyRootEventId: effectNotice.beautyRootEventId,
      beautySourceId: effectNotice.beautySourceId,
      beautyProofEventId: effectNotice.beautyProofEventId,
      beautyPhase: effectNotice.beautyPhase,
    }
    : null;
  const beautyNotice = publicBeautyNotice(scopedPublicBeautyNoticeInput,
    scopedPublicBeautyNoticeInput ? publicSequenceForEvent(room.timeline, scopedPublicBeautyNoticeInput.eventId) : undefined);
  const beautyNoticeEligible = publicBeautyNoticeEligible({
    notice: beautyNotice,
    scopeMatches: Boolean(scopedPublicBeautyNoticeInput),
    cardDisplayOwnsPresentation: publicCardDisplayOwnsPresentation,
    interactionNarration: publicInteractionNarration,
  });
  const {
    owner: publicH4Owner,
    suppressDuplicatePublicCardAnnouncement,
  } = selectPublicStageH4Owner({
    fact: publicInteractionNarration ? currentInteractionFact : null,
    factIsActive: Boolean(publicH4PresentationCursor && cursorPublicH4Fact),
    judgement: publicJudgementH4OwnerInput({
      presentation: livePublicJudgementPresentation,
      narration: publicInteractionNarration,
      cursor: publicH4PresentationCursor,
      displayEnabled: publicCardDisplayEnabled,
      replacementFrameMatches: judgementNarrationBelongsToAction,
    }),
    cardDisplay: publicInteractionNarration && publicCardDisplayAction ? {
      enabled: publicCardDisplayEnabled,
      rootEventId: publicCardDisplayAction.rootEventId,
      interactionId: publicCardDisplayAction.interactionId ?? "",
      rootFrameId: publicCardDisplayAction.rootFrameId ?? "",
      ...(publicCardDisplayAction.publicCardEffectFrame?.rootEventId
        ? { causalRootEventId: publicCardDisplayAction.publicCardEffectFrame.rootEventId }
        : {}),
      ...publicStageDiscardH4Context(publicCardDisplayAction.publicDiscardSettlement),
    } : null,
    discard: publicDiscardCandidate,
    skillEvent: beautyNoticeEligible && beautyNotice ? { eventId: beautyNotice.eventId } : null,
    interactionEventId: publicInteractionNarration?.eventId,
  });
  const publicDiscardOwnsAnnouncement = publicH4Owner?.owner === "PublicDiscardAnnouncementLayer";
  const visibleBeautyAnnouncement = publicH4Owner?.owner === "PublicSkillEventAnnouncementLayer" ? beautyNotice : null;
  const activeStealSettlementSequence = activeStealSettlement
    ? publicSequenceForEvent(room.timeline, activeStealSettlement.eventId)
    : undefined;
  const publicH4OwnerSequence = publicH4Owner
    ? publicSequenceForEvent(room.timeline, publicH4Owner.eventId)
    : undefined;
  const activeStealSettlementHasNewerH4Owner = Boolean(activeStealSettlement
    && publicH4Owner && publicH4Owner.eventId !== activeStealSettlement.eventId
    && activeStealSettlementSequence !== undefined && publicH4OwnerSequence !== undefined
    && publicH4OwnerSequence > activeStealSettlementSequence);
  const activeStealSettlementHasNewerDiscardTransition = Boolean(activeStealSettlement
    && activePublicDiscardTransition
    && activePublicDiscardTransition.eventId !== activeStealSettlement.eventId
    && activeStealSettlementSequence !== undefined
    && (publicSequenceForEvent(room.timeline, activePublicDiscardTransition.eventId) ?? -1) > activeStealSettlementSequence);
  const activeStealSettlementActionAdvanced = Boolean(activeStealSettlement
    && activeStealSettlement.actionRevision !== (room.actionRevision ?? null));
  const activeStealSettlementScopeChanged = Boolean(activeStealSettlement?.privateResultScope
    && activeStealSettlement.privateResultScope !== currentPrivateStealSettlementScope);
  const activeStealSettlementRootChanged = Boolean(activeStealSettlement
    && clientPresentation.rootAction?.rootEventId
    && clientPresentation.rootAction.rootEventId !== activeStealSettlement.rootEventId);
  const activeStealSettlementMustHide = Boolean(activeStealSettlement
    && (activeStealSettlement.roomCode !== room.code || privateStealViewerSwitchPending
      || activeStealSettlementScopeChanged || activeStealSettlementActionAdvanced
      || activeStealSettlementHasNewerH4Owner || activeStealSettlementHasNewerDiscardTransition
      || activeStealSettlementRootChanged));
  const retaliationSettlementH4Active = retaliationSettlementH4IsActive(
    stealSettlementCandidate, activeStealSettlement, activeStealSettlementMustHide, publicInteractionNarration, publicH4Owner,
  );
  useRetaliationSettlementJourneyReadiness({
    activeStealSettlement,
    activeStealSettlementMustHide,
    retaliationSettlementH4Active,
    publicH4Owner,
    stealSettlementCandidate,
    setActiveStealSettlementRef,
  });
  const publicCardJourneyEventIds = publicCardDisplayAction?.motion?.type === "zone-transition"
    ? [publicCardDisplayAction.rootEventId]
    : publicCardDisplayAction?.motion?.type === "attack-dodge"
    ? [publicCardDisplayAction.rootEventId, publicCardDisplayAction.response?.eventId, publicCardDisplayAction.deflection?.eventId].filter((eventId): eventId is string => Boolean(eventId))
    : publicCardDisplayAction?.motion?.type === "single-target" || publicCardDisplayAction?.motion?.type === "negation" || publicCardDisplayAction?.motion?.type === "group-root"
      ? [publicCardDisplayAction.rootEventId, ...(publicCardDisplayAction.responses ?? []).map((response) => response.eventId)]
    : publicCardDisplayAction?.motion?.type === "lust-cost"
      ? [publicCardDisplayAction.rootEventId]
    : publicCardDisplayAction?.motion?.type === "duel" || publicCardDisplayAction?.motion?.type === "lust-duel"
      ? [publicCardDisplayAction.rootEventId, ...(publicCardDisplayAction.responses ?? []).map((response) => response.eventId)]
      : [];
  const publicCardJourneyEventIdKey = publicCardJourneyEventIds.join("|");
  const nextOperationJourneyClaims = useMemo(() => createNextOperationJourneyClaimsForAction({
    scope: { roomCode: room.code, viewerId: room.meId, sessionEpoch },
    action: publicCardDisplayAction,
    activationGeneration: publicCardJourneyActivationGeneration,
  }), [publicCardDisplayAction, publicCardJourneyActivationGeneration, room.code, room.meId, sessionEpoch]);
  const nextOperationJourneyClaimsKey = JSON.stringify(nextOperationJourneyClaims);
  const retainedJourneyEventIds = new Set(publicCardJourneyEventIds);
  currentNextOperationJourneyClaimsRef.current = nextOperationJourneyClaims;
  const retainedJourneyEventIdsRef = useRef<ReadonlySet<string>>(retainedJourneyEventIds);
  retainedJourneyEventIdsRef.current = retainedJourneyEventIds;
  const reportNextOperationJourneyArrival = useCallback((
    eventId: string,
    equipmentClaim?: NonNullable<PublicCardDisplayAction["zoneTransition"]>,
  ) => {
    const report = nextOperationJourneyClaims.find((claim) => claim.eventId === eventId);
    if (!report) return;
    const ownerAccepted = markPublicCardDisplayEventParked(eventId, equipmentClaim, report);
    if (!ownerAccepted) return;
    setNextOperationJourneyReports((existing) => completeNextOperationJourneyReport({
      existing,
      currentClaims: currentNextOperationJourneyClaimsRef.current,
      report,
      ownerAccepted,
    }));
    setPublicJourneyParkDiagnostic((current) => current.scopeKey === publicJourneyParkScopeKey && current.result === "accepted"
      ? { ...current, journeyReportAccepted: true }
      : current);
  }, [markPublicCardDisplayEventParked, nextOperationJourneyClaims, publicJourneyParkScopeKey]);
  useLayoutEffect(() => {
    setNextOperationJourneyReports((existing) => reconcileNextOperationJourneyReports({
      existing,
      liveClaims: currentNextOperationJourneyClaimsRef.current,
      retainedEventIds: retainedJourneyEventIdsRef.current,
      freshClaims: currentNextOperationJourneyClaimsRef.current,
    }));
  }, [nextOperationJourneyClaimsKey, publicCardJourneyEventIdKey]);
  const pendingNextOperationJourneyClaimsNow = pendingNextOperationJourneyClaims({
    currentClaims: nextOperationJourneyClaims,
    freshClaims: nextOperationJourneyClaims,
    reports: nextOperationJourneyReports,
  });
  const committedPublicH4Facts = uniquePublicH4Facts([
    ...(room.presentationSnapshot?.publicEventFacts ?? []),
    ...(room.presentationSnapshot?.retainedPublicEventFacts ?? []),
  ].filter((fact) => fact.rootEventId && isPublicInteractionOutcomeFact(fact)));
  const committedH4EventIds = new Set([
    ...queuedPublicH4Facts.keys(),
    ...committedPublicH4Facts.map((fact) => fact.eventId),
  ]);
  const foregroundEventReadObligations = nextOperationForegroundEventObligations({
    scope: nextOperationCommitExpectation.scope,
    events: pendingPresentationEvents,
    committedH4EventIds,
    judgementTransitionEventIds: new Set(pendingPresentationEvents.filter(isM3JudgementTransitionEvent).map((event) => event.id)),
    presentedEventIds,
  });
  const nextOperationJourneyObligations: NextOperationPresentationObligation[] = pendingNextOperationJourneyClaimsNow.map((claim) => ({
    ...claim,
    kind: "journey-arrival",
  }));
  const nextOperationHoldObligations: NextOperationPresentationObligation[] = [];
  const addNextOperationHold = (
    kind: NextOperationPresentationObligation["kind"],
    eventId: string | null | undefined,
    rootEventId: string | null | undefined = eventId,
    claimId = `${kind}:${eventId ?? ""}`,
  ) => {
    if (!eventId || !rootEventId) return;
    const generation = JSON.stringify([sessionEpoch, room.code, room.meId, rootEventId, eventId, claimId]);
    nextOperationHoldObligations.push({
      ...nextOperationCommitExpectation.scope,
      rootEventId,
      eventId,
      generation,
      claimId,
      kind,
    });
  };
  if (activeSkillEffectSettlement && !activeSkillEffectSettlement.exiting) {
    addNextOperationHold("settlement-read", activeSkillEffectSettlement.eventId);
  }
  if (activeDismantleSettlement && !activeDismantleSettlement.exiting) {
    addNextOperationHold("settlement-read", activeDismantleSettlement.eventId, activeDismantleSettlement.rootEventId);
  }
  if (activeStealSettlement && !activeStealSettlement.exiting) {
    addNextOperationHold("settlement-read", activeStealSettlement.eventId, activeStealSettlement.rootEventId);
  }
  if (activeAttackHitSettlement && !activeAttackHitSettlement.exiting) {
    addNextOperationHold("settlement-read", activeAttackHitSettlement.eventId);
  }
  if (activeGroupSettlement && !activeGroupSettlement.exiting) {
    addNextOperationHold("settlement-read", activeGroupSettlement.eventId);
  }
  if (activeBumperHarvestSettlement && !activeBumperHarvestSettlement.exiting) {
    addNextOperationHold("settlement-read", activeBumperHarvestSettlement.eventId);
  }
  if (activeAttackDodgeSettlement?.phase === "reading") {
    addNextOperationHold("settlement-read", activeAttackDodgeSettlement.eventId, activeAttackDodgeSettlement.lifecycle.rootEventId);
  }
  if (activePublicNegationRead && activePublicNegationRead.phase !== "exiting") {
    addNextOperationHold("settlement-read",
      activePublicNegationRead.action.publicCounterRead?.eventId ?? activePublicNegationRead.action.settlement?.eventId ?? activePublicNegationRead.action.rootEventId,
      activePublicNegationRead.action.rootEventId,
      `negation-read:${activePublicNegationRead.key}`);
  }
  if (publicCardDisplayAction?.settlement && !publicCardDisplayAction.settlement.exiting) {
    addNextOperationHold("settlement-read", publicCardDisplayAction.settlement.eventId,
      publicCardDisplayAction.settlement.rootEventId ?? publicCardDisplayAction.rootEventId);
  }
  if (publicCardDisplayAction?.publicCounterRead && !publicCardDisplayAction.publicCounterRead.exiting) {
    addNextOperationHold("settlement-read", publicCardDisplayAction.publicCounterRead.eventId, publicCardDisplayAction.rootEventId);
  }
  const currentNormalDraw = normalDrawPresentation?.roomCode === room.code && normalDrawPresentation.viewerId === room.meId
    ? normalDrawPresentation : null;
  if (normalDrawView.visible && currentNormalDraw) {
    const eventId = normalDrawStageEventIdValue ?? currentNormalDraw.eventId;
    for (const transferId of currentNormalDraw.transferIds) {
      addNextOperationHold("private-draw-arrival", transferId, eventId, `private-draw:${transferId}`);
    }
  } else if (normalDrawView.stageVisible) {
    for (const receipt of privateDrawArrivals) {
      if (receipt.releaseAtWallMs > privatePresentationNow(readPrivateProofClock)) {
        addNextOperationHold("private-draw-arrival", receipt.transferId, receipt.transferId, `private-arrival:${receipt.transferId}`);
      }
    }
  }
  const nextOperationPresentationObligations = [
    ...foregroundEventReadObligations,
    ...nextOperationJourneyObligations,
    ...nextOperationHoldObligations,
  ];
  const paceJourneyDiagnostics = derivePaceJourneyDiagnostics({
    scope: { roomCode: room.code, viewerId: room.meId, sessionEpoch },
    action: publicCardDisplayAction,
    pendingClaims: publicForegroundArbitration.pendingJourneyClaims,
    actionClaims: nextOperationJourneyClaims,
    currentAction: room.currentAction,
    selectedCardPresent: Boolean(selected),
    activeEvent,
    queuedEventIds: eventQueue,
    cursor: publicH4PresentationCursor,
    obligations: nextOperationPresentationObligations,
    seenEventIds: publicCardJourneySeenEventIds,
    presentedEventIds,
    route: activeEquipmentTransitionRoute,
    targetPreviewRequested: Boolean(targetPreviewPresentation),
    opponentInspectionRequested: Boolean(opponentInspectionPresentation),
    expandedOpponentRequested: Boolean(expandedOpponentId),
    inspectorDeferred: publicForegroundArbitration.deferCentralInspector,
    groupPreviewRequested: groupScopePreview.active,
    targetCardPickerModal: targetCardPickerInModal,
    currentJourneyHasPriority: publicForegroundArbitration.currentJourneyHasPriority,
    rootActionTemporarilyBlocked,
    blockerReason: publicForegroundArbitration.blockerReason,
    publicDisplayEnabled: publicCardDisplayEnabled,
    parkScopeKey: publicJourneyParkScopeKey,
    park: publicJourneyParkDiagnostic,
  });
  const nextOperationGateRuntime = {
    expectation: nextOperationCommitExpectation,
    networkBusy: busy,
    obligations: nextOperationPresentationObligations,
    renderedTimelineIds: new Set(room.timeline.map((event) => event.id)),
    presentedEventIds,
    committedH4EventIds,
  };
  nextOperationGateRuntimeRef.current = nextOperationGateRuntime;
  nextOperationGateReaderRef.current = (action, expected) => {
    const runtime = nextOperationGateRuntimeRef.current;
    const { room: latestRoom, sessionView: latestSession } = roomSessionStore.getPairedSnapshot();
    const renderScopeMatches = Boolean(runtime
      && latestSession.instance === sessionInstance
      && (sessionInstance === null || latestSession.epoch === sessionEpoch)
      && nextOperationCommitExpectationMatches(expected, runtime.expectation));
    if (!runtime || !latestRoom) {
      return deriveNextOperationCommitGate({
        scope: expected.scope,
        currentActionKind: null,
        authorized: false,
        networkBusy: runtime?.networkBusy ?? false,
        sessionScopeMatches: false,
        obligations: [],
      });
    }
    const latestExpectation: NextOperationCommitExpectation = {
      scope: { ...expected.scope, roomCode: latestRoom.code, viewerId: latestRoom.meId },
      actionRevision: latestRoom.actionRevision ?? "",
      currentActionKey: currentActionViewKey(latestRoom.currentAction),
    };
    const latestH4Facts = [
      ...(latestRoom.presentationSnapshot?.publicEventFacts ?? []),
      ...(latestRoom.presentationSnapshot?.retainedPublicEventFacts ?? []),
    ];
    const latestH4EventIds = new Set<string>([
      ...runtime.committedH4EventIds,
      ...latestH4Facts.filter((fact) => fact.rootEventId && isPublicInteractionOutcomeFact(fact)).map((fact) => fact.eventId),
    ]);
    const unrenderedEvents = latestRoom.timeline.filter((event) => !runtime.renderedTimelineIds.has(event.id));
    const latestEventObligations = nextOperationForegroundEventObligations({
      scope: expected.scope,
      events: unrenderedEvents,
      committedH4EventIds: latestH4EventIds,
      judgementTransitionEventIds: new Set(unrenderedEvents.filter(isM3JudgementTransitionEvent).map((event) => event.id)),
      presentedEventIds: runtime.presentedEventIds,
    });
    const latestServerNow = privateTransferClockTime(readPrivateProofClock, latestRoom.serverNow ?? Date.now());
    const latestPrivateHandEvents = privateHandEventsAtClock(privateHandTimelineEvents(latestRoom.timeline), readPrivateProofClock);
    const latestPendingPrivateCardIds = pendingPrivateHandCardIds(latestRoom.meId, latestRoom.myHand, latestPrivateHandEvents, {
      now: latestServerNow,
      seenTransferIds: readSeenPrivateHandTransfers(latestRoom.code, latestRoom.meId, sessionInstance),
    });
    const latestPrivateTransfers = latestPrivateHandEvents.flatMap((event) => {
      const transfer = event.privateHandTransfer;
      if (event.initialDeal === true || !latestPendingPrivateCardIds.has(event.card.id)
        || !transfer || transfer.revealUntil <= latestServerNow) return [];
      return [{
        transferId: transfer.transferId,
        cardId: transfer.cardId,
        ...(transfer.rootEventId ? { rootEventId: transfer.rootEventId } : {}),
        sourceZone: transfer.sourceZone,
        recipientId: transfer.recipientId,
        initialDeal: false,
        revealUntil: transfer.revealUntil,
      }];
    });
    const latestNormalDrawBatch = normalDrawPresentationBatch({
      viewerId: latestRoom.meId,
      transfers: latestPrivateTransfers,
      cards: latestRoom.myHand.filter((card) => latestPendingPrivateCardIds.has(card.id)),
      events: latestRoom.timeline,
      publicFacts: [
        ...(latestRoom.presentationSnapshot?.publicEventFacts ?? []),
        ...(latestRoom.presentationSnapshot?.retainedPublicEventFacts ?? []),
      ],
    });
    const latestNormalDrawTransferIds = new Set(latestNormalDrawBatch?.transferIds ?? []);
    const latestPrivateArrivalObligations: NextOperationPresentationObligation[] = latestPrivateTransfers.map((transfer) => {
      const normalDrawTransfer = latestNormalDrawTransferIds.has(transfer.transferId);
      const rootEventId = normalDrawTransfer ? latestNormalDrawBatch!.eventId : transfer.transferId;
      const claimId = normalDrawTransfer ? `private-draw:${transfer.transferId}` : `private-arrival:${transfer.transferId}`;
      return {
        ...expected.scope,
        rootEventId,
        eventId: transfer.transferId,
        generation: JSON.stringify([sessionEpoch, expected.scope.roomCode, expected.scope.viewerId,
          rootEventId, transfer.transferId, claimId]),
        claimId,
        kind: "private-draw-arrival",
      };
    });
    const latestAuthorized = isOrdinaryTurnActionAuthorized({
      status: latestRoom.status,
      phase: latestRoom.phase,
      isMyTurn: latestRoom.isMyTurn,
      isMyAction: latestRoom.isMyAction,
      viewerId: latestRoom.meId,
      currentAction: latestRoom.currentAction,
    }, action);
    return deriveNextOperationCommitGate({
      scope: expected.scope,
      currentActionKind: latestRoom.currentAction?.kind ?? null,
      authorized: latestAuthorized,
      networkBusy: runtime.networkBusy,
      sessionScopeMatches: renderScopeMatches && nextOperationCommitExpectationMatches(expected, latestExpectation),
      obligations: [...runtime.obligations, ...latestEventObligations, ...latestPrivateArrivalObligations],
    });
  };
  const nextOperationGateFor = (action: NextOperationCommitAction) => deriveNextOperationCommitGate({
    scope: nextOperationCommitExpectation.scope,
    currentActionKind: room.currentAction?.kind ?? null,
    authorized: ordinaryTurnActionAuthorized(action),
    networkBusy: busy,
    sessionScopeMatches: true,
    obligations: nextOperationPresentationObligations,
  });
  const playCardCommitGate = nextOperationGateFor("play_card");
  const serpentAttackCommitGate = nextOperationGateFor("serpent_spear_attack");
  const activeSkillCommitGate = nextOperationGateFor("trigger");
  const endTurnCommitGate = nextOperationGateFor("end_turn");
  const currentTurnPacingGate = deriveNextOperationCommitGate({
    scope: nextOperationCommitExpectation.scope,
    currentActionKind: room.currentAction?.kind ?? null,
    authorized: (ordinaryTurnActionSurfaceAuthorized || ordinaryTurnActionAuthorized("trigger"))
      && room.currentAction?.kind === "turn",
    networkBusy: false,
    sessionScopeMatches: true,
    obligations: nextOperationPresentationObligations,
  });
  const currentOperationPresentationPending = currentTurnPacingGate.reason === "current-operation-presentation-pending";
  const nextOperationCommitBlockReason = currentOperationPresentationPending
    ? currentTurnPacingGate.reason
    : null;
  useEffect(() => {
    if (!publicCardDisplayReady || !publicCardJourneyEventIdKey) return;
    if (publicCardDisplayAction?.motion) return;
    const eventIds = publicCardJourneyEventIdKey.split("|");
    const timer = window.setTimeout(() => {
      setPublicCardJourneySeen((current) => {
        const seen = current.roomCode === room.code
          ? current.eventIds
          : new Set((room.timeline ?? []).map((event) => event.id));
        if (current.roomCode === room.code && eventIds.every((eventId) => seen.has(eventId))) return current;
        return { roomCode: room.code, eventIds: new Set([...seen, ...eventIds]) };
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [room.code, room.timeline, publicCardDisplayAction?.motion?.type, publicCardDisplayReady, publicCardJourneyEventIdKey]);
  const publicCardJourneyOwnershipReady = Boolean(publicCardDisplayAction
    && publicCardJourneyOwnership.ready
    && publicCardJourneyOwnership.roomCode === room.code
    && publicCardJourneyOwnership.viewerId === room.meId
    && publicCardJourneyOwnership.actionKey === publicCardDisplayOwnershipIdentity
    && publicCardJourneyOwnership.scopeGeneration === publicCardDisplayOwnershipScopeGeneration);
  const publicDisplayOwnedResponseHistory = selectPublicDisplayOwnedResponseHistory({
    action: publicCardDisplayAction,
    ownership: publicCardJourneyOwnership,
    expected: {
      roomCode: room.code,
      viewerId: room.meId,
      actionKey: publicCardDisplayOwnershipIdentity,
      scopeGeneration: publicCardDisplayOwnershipScopeGeneration,
    },
  });
  useNegationReadLifecycle({
    activePublicNegationRead,
    setActivePublicNegationReadRef,
    publicCardDisplayAction,
    singleTargetNegationActionKey,
    duelNegationRootEventId: duelNegationProofCandidate?.rootEvent.id ?? null,
    publicCardDisplayReady,
    onPublicCounterReadVisible,
    activeNegationReadIdentityMatches,
    activeNegationReadSettled,
  });
  useSkillEffectSettlementRead({
    settlement: activeSkillEffectSettlement,
    setSettlement: setActiveSkillEffectSettlement,
    interactionSettlementMs: UI_TIMING.interactionSettlement,
    interactionSettlementReducedMs: UI_TIMING.interactionSettlementReduced,
    interactionSettlementFadeMs: UI_TIMING.interactionSettlementFade,
  });
  const targetCardSettlement = targetCardSettlementPresentation(
    retaliationSettlementH4Active, publicCardDisplayAction, activeDismantleSettlement,
    activeStealSettlement, stealSettlementCandidate,
  );
  const activeTargetCardSettlementOutcome = targetCardSettlement.outcome;
  const targetCardActivityOwnsPac = room.pendingTargetCard?.cardKind === "Dismantle"
    || room.pendingTargetCard?.cardKind === "Steal"
    || clientPresentation.rootAction?.cardKind === "Dismantle"
    || clientPresentation.rootAction?.cardKind === "Steal"
    || publicCardDisplayAction?.cardKind === "Dismantle"
    || publicCardDisplayAction?.cardKind === "Steal"
    || activeTargetCardSettlementOutcome !== null;
  const activeTargetCardSettlementEventId = targetCardSettlement.eventId;
  const activeTargetCardSettlement = targetCardSettlement.active;
  const activeTargetCardSettlementJourneySettled = Boolean(activeTargetCardSettlement?.eventId === activeTargetCardSettlementEventId
    && activeTargetCardSettlement.journeySettled);
  const activeTargetCardSettlementExiting = Boolean(activeTargetCardSettlement?.eventId === activeTargetCardSettlementEventId
    && activeTargetCardSettlement.exiting);
  const activeDismantleSettlementEventKey = activeDismantleSettlement?.eventId ?? null;
  useTargetCardSettlementRetirement({
    activeDismantleSettlement,
    activeDismantleSettlementEventKey,
    activeDismantleSettlementRetirementReason,
    retiredDismantleSettlementIds,
    activeStealSettlement,
    currentPrivateStealSettlementScope,
    privateStealViewerSwitchPending,
    activeStealSettlementHasNewerH4Owner,
    activeStealSettlementHasNewerDiscardTransition,
    clientRootEventId: clientPresentation.rootAction?.rootEventId,
    actionRevision: room.actionRevision,
    roomCode: room.code,
    setActiveDismantleSettlementRef,
    setActiveStealSettlementRef,
  });
  useTargetCardSettlementVisibleRead({
    activeTargetCardSettlement,
    activeTargetCardSettlementEventId,
    activeTargetCardSettlementJourneySettled,
    activeTargetCardSettlementExiting,
    activeTargetCardSettlementOutcome,
    activeStealSettlementMustHide,
    publicActivityKind: publicActivityStatus.kind,
    publicCardDisplayReady,
    publicH4Owner,
    retaliationSettlementH4Active,
    roomCode: room.code,
    roomStatus: room.status,
    stealSettlementCandidate,
    publicInteractionAccessibleLabel: publicInteractionNarration?.accessibleLabel,
    setActiveDismantleSettlementRef,
    setActiveStealSettlementRef,
  });
  useDismantleSettlementFade({
    activeDismantleSettlement,
    retiredDismantleSettlementIds,
    setActiveDismantleSettlementRef,
  });
  useAcquisitionSettlementFade({
    activeStealSettlement,
    setActiveStealSettlementRef,
  });
  const activeAttackHitSettlementEventId = publicCardDisplayAction?.settlement?.outcome === "ATTACK_DAMAGE_APPLIED"
    ? publicCardDisplayAction.settlement.eventId
    : null;
  const activeAttackHitSettlementExiting = publicCardDisplayAction?.settlement?.outcome === "ATTACK_DAMAGE_APPLIED"
    && publicCardDisplayAction.settlement.exiting;
  useAttackHitSettlementEffects({
    activeAttackHitSettlement,
    setActiveAttackHitSettlement,
    activeAttackHitSettlementEventId,
    activeAttackHitSettlementExiting,
    attackHitSettlementSuperseded,
    publicCardDisplayReady,
    onPublicCounterReadVisible,
    recordAttackHitSettlementRetirement,
    attackHitSettlementRetirementReason,
  });
  const activeGroupSettlementEventId = publicCardDisplayAction?.settlement?.outcome === "GROUP_RESOLVED"
    ? publicCardDisplayAction.settlement.eventId
    : null;
  const activeGroupSettlementExiting = publicCardDisplayAction?.settlement?.outcome === "GROUP_RESOLVED"
    && publicCardDisplayAction.settlement.exiting;
  useGroupSettlementEffects({
    activeGroupSettlement,
    activeGroupSettlementEventId,
    activeGroupSettlementExiting,
    publicCardDisplayReady,
    setActiveGroupSettlementRef,
  });
  const activeBumperHarvestSettlementEventId = publicCardDisplayAction?.settlement?.outcome === "BUMPER_HARVEST_RESOLVED"
    ? publicCardDisplayAction.settlement.eventId
    : null;
  const activeBumperHarvestSettlementExiting = publicCardDisplayAction?.settlement?.outcome === "BUMPER_HARVEST_RESOLVED"
    && publicCardDisplayAction.settlement.exiting;
  useHarvestSettlementEffects({
    activeBumperHarvestSettlement,
    activeBumperHarvestSettlementEventId,
    activeBumperHarvestSettlementExiting,
    publicCardDisplayReady,
    setActiveBumperHarvestSettlementRef,
  });
  const activeAttackDodgeSettlementEventId = publicCardDisplayAction?.settlement?.outcome === "ATTACK_BLOCKED_BY_DODGE"
    ? publicCardDisplayAction.settlement.eventId
    : null;
  const activeAttackDodgeSettlementId = visibleActiveAttackDodgeSettlement?.eventId ?? null;
  const activeAttackDodgeSettlementPhase = visibleActiveAttackDodgeSettlement?.phase ?? null;
  const activeAttackDodgeSettlementRemainingMs = visibleActiveAttackDodgeSettlement?.remainingMs ?? null;
  const activeAttackDodgeSettlementReadingEventId = activeAttackDodgeSettlementPhase === "reading"
    ? activeAttackDodgeSettlementId
    : null;
  const activeAttackDodgeSettlementExitingEventId = activeAttackDodgeSettlementPhase === "exiting"
    ? activeAttackDodgeSettlementId
    : null;
  const attackDodgeSettlementAlreadyActive = activeAttackDodgeSettlementId === activeAttackDodgeSettlementEventId;
  const attackDodgeSettlementCaptureRejectionReasons = [
    !activeAttackDodgeSettlementEventId ? "no-blocked-by-dodge-settlement" : null,
    !publicCardDisplayReady ? "public-card-display-not-ready" : null,
    !publicCardDisplayAction?.response ? "public-response-card-missing" : null,
    publicCardDisplayAction?.response?.eventId !== activeAttackDodgeSettlementEventId ? "public-response-event-mismatch" : null,
    attackDodgeSettlementAlreadyActive ? "settlement-already-active" : null,
    activeAttackDodgeSettlementEventId && attackDodgeSettlementCapturedEventIdsSnapshot.has(activeAttackDodgeSettlementEventId) ? "settlement-event-already-captured" : null,
  ].filter((reason): reason is string => Boolean(reason));
  const publicCardDisplayResultReadRemainingMs = publicCardDisplayReady
    && visibleActiveAttackDodgeSettlement?.phase === "reading"
    && visibleActiveAttackDodgeSettlement.action.response?.eventId === visibleActiveAttackDodgeSettlement.eventId
    && publicCardDisplayAction?.response?.eventId === visibleActiveAttackDodgeSettlement.eventId
    ? visibleActiveAttackDodgeSettlement.remainingMs
    : null;
  useAttackDodgeSettlementEffects({
    activeAttackDodgeSettlement,
    setActiveAttackDodgeSettlement,
    attackDodgeSettlementCapturedEventIds,
    setAttackDodgeSettlementCapturedEventIdsSnapshot,
    attackDodgeSettlementRetirementLoggedEventIds,
    attackDodgeHoldSupersessionReason,
    roomPhase: room.phase,
    roomTurnSeat: room.turnSeat,
    currentActionKind: room.currentAction?.kind,
    currentActionTriggerEvent: room.currentAction?.triggerEvent,
    publishRetiredAttackDodgeComposition,
    activeAttackDodgeSettlementEventId,
    publicCardDisplayReady,
    publicCardDisplayAction,
    attackDodgeDisplayCandidate,
    persistedRetiredAttackDodgeEvents,
    attackDodgeSettlementAlreadyActive,
    attackDodgePublicActions,
    roomCode: room.code,
    sessionInstance,
    sessionEpoch,
    visibleActiveAttackDodgeSettlement,
    activeAttackDodgeSettlementReadingEventId,
    activeAttackDodgeSettlementRemainingMs,
    activeAttackDodgeSettlementExitingEventId,
    onPublicCounterReadVisible,
    retiredAttackDodgeComposition,
  });
  const recentAttackDodgeTimeline = attackDodgeUxTraceActive ? room.timeline.slice(-8).flatMap((event) => event.type === "card"
    && event.action === "play" && (event.card.kind === "Attack" || event.card.kind === "Dodge")
      ? [{ eventId: event.id, action: event.action, cardKind: event.card.kind, playedAs: event.playedAs ?? null,
        resolutionId: event.resolutionId ?? null, presentation: event.presentation !== false, presented: presentedEventIds.has(event.id) }]
      : []) : [];
  const recentAttackDodgeEventIds = new Set(recentAttackDodgeTimeline.map((event) => event.eventId));
  const traceRelevantAttackDodgeProofs = attackDodgeUxTraceActive
    ? attackDodgeResponseEvaluations.filter(({ proof }) =>
      currentAttackRoot?.rootEventId === proof.rootEventId
      || activeAttackDodgeSettlement?.eventId === proof.responseEventId
      || recentAttackDodgeEventIds.has(proof.rootEventId)
      || recentAttackDodgeEventIds.has(proof.responseEventId)).slice(-12)
    : [];
  const attackDodgeProofIsRecent = attackDodgeUxTraceActive && attackDodgeResponseEvaluations.some(({ proof }) =>
    currentAttackRoot?.rootEventId === proof.rootEventId
    || activeAttackDodgeSettlement?.eventId === proof.responseEventId
    || recentAttackDodgeEventIds.has(proof.rootEventId)
    || recentAttackDodgeEventIds.has(proof.responseEventId));
  const attackDodgeTraceRelevant = attackDodgeUxTraceActive && Boolean(room.pendingAttack
    || room.currentAction?.requirement === "attack" || room.currentAction?.requirement === "dodge"
    || clientPresentation.rootAction?.action === "ATTACK" || attackDodgeProofIsRecent
    || activeAttackDodgeSettlement || recentAttackDodgeTimeline.length
    || groupTargetBranchCandidate || groupSettlementCandidate);
  const tracePublicResponse = publicCardDisplayAction?.response ?? publicCardDisplayAction?.responses?.at(-1) ?? null;
  const attackDodgeTraceSnapshot = attackDodgeTraceRelevant ? (() => {
    const publicPlayerSeats = new Map<string, number>();
    for (const player of room.players) {
      if (!publicPlayerSeats.has(player.id)) publicPlayerSeats.set(player.id, player.seat);
    }
    const publicDisplayResponse = (response: { eventId: string; actorId: string; cardFace?: { id: string; kind: string } | null } | null | undefined) => response ? {
      eventId: response.eventId,
      actorId: response.actorId,
      cardFace: response.cardFace ? { id: response.cardFace.id, kind: response.cardFace.kind } : null,
    } : null;
    const publicCardDisplayActionTrace = publicCardDisplayAction ? {
      rootEventId: publicCardDisplayAction.rootEventId,
      cardFace: publicCardDisplayAction.cardFace
        ? { id: publicCardDisplayAction.cardFace.id, kind: publicCardDisplayAction.cardFace.kind }
        : null,
      sourceId: publicCardDisplayAction.sourceId,
      targetId: publicCardDisplayAction.targetId,
      interactionId: publicCardDisplayAction.interactionId ?? null,
      rootFrameId: publicCardDisplayAction.rootFrameId ?? null,
      checkpointId: publicCardDisplayAction.checkpointId ?? null,
      presentationRevision: publicCardDisplayAction.presentationRevision ?? null,
      cardKind: publicCardDisplayAction.cardKind ?? null,
      hasMotion: Boolean(publicCardDisplayAction.motion),
      motionType: publicCardDisplayAction.motion?.type ?? null,
      phaseNotice: publicCardDisplayAction.phaseNotice ?? null,
      response: publicDisplayResponse(publicCardDisplayAction.response ?? null),
      responses: publicCardDisplayAction.responses?.map((response) => ({
        eventId: response.eventId,
        actorId: response.actorId,
        cardFace: response.cardFace ? { id: response.cardFace.id, kind: response.cardFace.kind } : null,
      })) ?? [],
      settlement: publicCardDisplayAction.settlement ? {
        eventId: publicCardDisplayAction.settlement.eventId,
        outcome: publicCardDisplayAction.settlement.outcome,
      } : null,
      responseHistoryEventIds: publicCardDisplayAction.responseHistory?.map((response) => response.eventId) ?? [],
    } : null;
    const serverGroupRootCardProof = room.presentationSnapshot?.groupParticipantProgress?.rootCardProof;
    const clientGroupRootCardProof = clientPresentation.groupResolution?.rootCardProof;
    const groupRootCardProofTrace = {
      server: serverGroupRootCardProof ? {
        semantics: serverGroupRootCardProof.semantics,
        interactionId: serverGroupRootCardProof.interactionId,
        groupFrameId: serverGroupRootCardProof.groupFrameId,
        rootEventId: serverGroupRootCardProof.rootEventId,
        rootCardId: serverGroupRootCardProof.rootCardId,
        sourceId: serverGroupRootCardProof.sourceId,
        cardKind: serverGroupRootCardProof.cardKind,
      } : null,
      client: clientGroupRootCardProof ? {
        semantics: clientGroupRootCardProof.semantics,
        interactionId: clientGroupRootCardProof.interactionId,
        groupFrameId: clientGroupRootCardProof.groupFrameId,
        rootEventId: clientGroupRootCardProof.rootEventId,
        rootCardId: clientGroupRootCardProof.rootCardId,
        sourceId: clientGroupRootCardProof.sourceId,
        cardKind: clientGroupRootCardProof.cardKind,
      } : null,
      settlement: groupSettlementCandidate ? {
        semantics: groupSettlementCandidate.settlement.semantics,
        interactionId: groupSettlementCandidate.settlement.interactionId,
        groupFrameId: groupSettlementCandidate.settlement.groupFrameId,
        rootEventId: groupSettlementCandidate.settlement.rootEventId,
        rootCardId: groupSettlementCandidate.rootEvent.card.id,
        sourceId: groupSettlementCandidate.settlement.sourceId,
        cardKind: groupSettlementCandidate.settlement.cardKind,
      } : null,
    };
    const clientDodgeProofs = traceRelevantAttackDodgeProofs.map(({ proof }) => ({
      semantics: proof.semantics,
      rootEventId: proof.rootEventId,
      responseEventId: proof.responseEventId,
      rootResolutionId: proof.rootResolutionId,
      responseResolutionId: proof.responseResolutionId,
      interactionId: proof.interactionId,
      rootFrameId: proof.rootFrameId,
      rootSourceId: proof.rootSourceId,
      targetId: proof.targetId,
      responseActorId: proof.responseActorId,
      counterRelation: proof.counterRelation,
    }));
    const proofEvaluationProjection = traceRelevantAttackDodgeProofs.map(({ proof, reasons }) => ({
      proof: {
        semantics: proof.semantics,
        rootEventId: proof.rootEventId,
        responseEventId: proof.responseEventId,
        rootResolutionId: proof.rootResolutionId,
        responseResolutionId: proof.responseResolutionId,
        interactionId: proof.interactionId,
        rootFrameId: proof.rootFrameId,
      },
      reasons,
    }));
    const newlyObservedResponseEventIds = pendingAttackDodgeResponseProofKeys.flatMap((proofKey) => {
      const candidate = attackDodgeResponseCandidates.find(({ proof }) => attackDodgeResponseProofKey(proof) === proofKey);
      return candidate ? [candidate.proof.responseEventId] : [];
    });
    const capturedSettlementProof = activeAttackDodgeSettlement ? {
      responseEventId: activeAttackDodgeSettlement.proof.responseEventId,
      rootEventId: activeAttackDodgeSettlement.proof.rootEventId,
      rootResolutionId: activeAttackDodgeSettlement.proof.rootResolutionId,
      responseResolutionId: activeAttackDodgeSettlement.proof.responseResolutionId,
      interactionId: activeAttackDodgeSettlement.proof.interactionId,
      rootFrameId: activeAttackDodgeSettlement.proof.rootFrameId,
    } : null;
    const selectedCandidateIdentity = attackDodgeResponseCandidate ? {
      responseEventId: attackDodgeResponseCandidate.proof.responseEventId,
      rootEventId: attackDodgeResponseCandidate.proof.rootEventId,
      rootResolutionId: attackDodgeResponseCandidate.proof.rootResolutionId,
      responseResolutionId: attackDodgeResponseCandidate.proof.responseResolutionId,
      interactionId: attackDodgeResponseCandidate.proof.interactionId,
      rootFrameId: attackDodgeResponseCandidate.proof.rootFrameId,
    } : null;
    const timelineFinalGroupSettlementEventIds = room.timeline.flatMap((event) => event.type === "message" && event.finalResult === true
      && event.publicGroupSettlement?.semantics === "PROVEN" ? [event.id] : []);
    return assemblePublicPresentationTraceSnapshot({
      room: buildRoomTraceSection({
        status: room.status,
        phase: room.phase,
        turnSeat: room.turnSeat,
        viewerId: room.meId,
      }, publicPlayerSeats),
      currentAction: buildCurrentActionTraceSection(room.currentAction ? {
        kind: room.currentAction.kind,
        requirement: room.currentAction.requirement,
        actorId: room.currentAction.actorId,
        deadline: room.currentAction.deadline,
      } : null, room.meId, publicPlayerSeats),
      pendingAttack: buildPendingAttackTraceSection(room.pendingAttack ? {
        sourceId: room.pendingAttack.sourceId,
        targetId: room.pendingAttack.targetId,
        deadline: room.pendingAttack.deadline,
      } : null, publicPlayerSeats),
      presentation: buildAttackDodgePresentationTraceSection({
        interaction: room.presentationSnapshot?.interaction ? {
          semantics: room.presentationSnapshot.interaction.semantics,
          stage: room.presentationSnapshot.interaction.stage,
          interactionId: room.presentationSnapshot.interaction.interactionId,
          rootFrameId: room.presentationSnapshot.interaction.rootFrameId,
          activeFrameId: room.presentationSnapshot.interaction.activeFrameId,
          checkpointId: room.presentationSnapshot.interaction.checkpointId,
          presentationRevision: room.presentationSnapshot.interaction.presentationRevision,
          sourceId: room.presentationSnapshot.interaction.sourceId,
          currentParticipantId: room.presentationSnapshot.interaction.currentParticipantId,
          decisionActorId: room.presentationSnapshot.interaction.decisionActorId,
          targetIds: room.presentationSnapshot.interaction.targetIds,
        } : null,
        groupRootCardProof: groupRootCardProofTrace,
        serverRootAction: room.presentationSnapshot?.rootAction ?? null,
        clientRootAction: clientPresentation.rootAction,
        serverDodgeProofCount: room.presentationSnapshot?.attackDodgeResponses?.length ?? 0,
        clientDodgeProofs,
        validatedTimelineEvents: recentAttackDodgeTimeline,
      }, publicPlayerSeats),
      proofEvaluation: buildProofEvaluationTraceSection({
        count: attackDodgeResponseEvaluations.length,
        validCount: attackDodgeResponseCandidates.length,
        evaluations: proofEvaluationProjection,
        liveRootMatchCount: attackDodgeResponsesForCurrentRoot.length,
        heldSettlementMatchCount: attackDodgeResponsesForActiveSettlement.length,
        selectedCandidateReason: attackDodgeCandidateSelectionReason,
        newlyObservedResponseEventIds,
        capturedSettlementProof,
        selectedCandidateIdentity,
        proofCandidateSelected: Boolean(attackDodgeDisplayCandidate),
      }),
      publicCardDisplay: buildPublicCardDisplayTraceSection({
        action: publicCardDisplayActionTrace,
        responseForTrace: publicDisplayResponse(tracePublicResponse),
        publicViewerId: room.meId,
        publicPlayerSeats,
        currentParticipantId: room.presentationSnapshot?.interaction?.currentParticipantId ?? null,
        semanticStage: room.presentationSnapshot?.interaction?.stage ?? null,
        groupSettlement: {
          activeEventId: activeGroupSettlement?.eventId ?? null,
          pendingEventIds: [...pendingGroupSettlementEventIds.current],
          projectedEventIds: clientPresentation.groupSettlements.map((proof) => proof.eventId),
          candidateEventId: groupSettlementCandidate?.settlement.eventId ?? null,
          timelineFinalEventIds: timelineFinalGroupSettlementEventIds,
        },
        enabled: publicCardDisplayEnabled,
        ready: publicCardDisplayReady,
        ownsPresentation: publicCardDisplayOwnsPresentation,
        journeyOwnership: {
          ready: publicCardJourneyOwnershipReady,
          actionKey: publicCardJourneyOwnership.actionKey,
          viewerId: publicCardJourneyOwnership.viewerId,
          eventIds: [...publicCardJourneyOwnership.eventIds],
          cardIds: [...publicCardJourneyOwnership.cardIds],
        },
        ownedEventCount: publicCardJourneyOwnership.eventIds.size,
        temporarilyBlockedBy: {
          targetPreview: Boolean(targetPreviewPresentation),
          opponentInspection: Boolean(opponentInspectionPresentation),
          targetCardPickerModal: targetCardPickerInModal,
          expandedOpponent: expandedOpponentId !== null,
          groupScopePreview: groupScopePreview.active,
        },
        foregroundArbitration: paceJourneyDiagnostics.trace,
      }),
      hold: buildPublicPresentationTraceHoldSection({
        eventId: activeAttackDodgeSettlement?.eventId ?? null,
        phase: activeAttackDodgeSettlement?.phase ?? null,
        remainingMs: activeAttackDodgeSettlement?.remainingMs ?? null,
        superseded: attackDodgeHoldSuperseded,
        retirementReason: attackDodgeHoldSupersessionReason,
        capturedEventCount: attackDodgeSettlementCapturedEventIdsSnapshot.size,
        settlementCaptureGate: {
          candidateEventId: activeAttackDodgeSettlementEventId,
          publicResponseEventId: publicCardDisplayAction?.response?.eventId ?? null,
          publicCardDisplayReady,
          alreadyActive: attackDodgeSettlementAlreadyActive,
          alreadyCaptured: Boolean(activeAttackDodgeSettlementEventId && attackDodgeSettlementCapturedEventIdsSnapshot.has(activeAttackDodgeSettlementEventId)),
          eligible: attackDodgeSettlementCaptureRejectionReasons.length === 0,
          rejectionReasons: attackDodgeSettlementCaptureRejectionReasons,
        },
        resultReadRemainingMs: publicCardDisplayResultReadRemainingMs,
        publicAction: publicCardDisplayAction ? {
          cardKind: publicCardDisplayAction.cardKind ?? null,
          hasResponse: Boolean(publicCardDisplayAction.response),
        } : null,
      }),
    });
  })() : null;
  const attackDodgeTraceSnapshotJson = attackDodgeTraceSnapshot ? JSON.stringify(attackDodgeTraceSnapshot) : null;
  usePublicPresentationTrace(attackDodgeTraceSnapshotJson, room.code, publicRootTraceLastSampleRef);
  const localEquipmentSelection = activeSkillSelection
    ? { eligibleIds: activeSkillSelection.eligibleCardIds, selectedIds: activeSkillSelectedCardIds, max: activeSkillSelection.max, disabled: busy || activeSkillSelectionBusy, onToggle: toggleActiveSkillCardSelection }
    : targetCardPickerInLocalDock && targetCardPickerSelection && targetCardPickerTarget
      ? {
        eligibleIds: targetCardPickerSelection.eligibleKeys,
        selectedIds: targetCardPickerSelectedKeys,
        max: targetCardPickerSelection.max,
        disabled: responseControlsDisabled,
        onToggle: (cardId: string) => setTriggerSelectedKeys((keys) => {
          const equipmentIds = new Set(targetCardPickerTarget.equipmentCards.map((item) => item.id));
          if (!targetCardPickerSelection.eligibleKeys.includes(cardId) || !equipmentIds.has(cardId)) return keys;
          const validKeys = keys.filter((key) => targetCardPickerSelection.eligibleKeys.includes(key) && equipmentIds.has(key));
          return validKeys.includes(cardId) ? validKeys.filter((key) => key !== cardId) : validKeys.length < targetCardPickerSelection.max ? [...validKeys, cardId] : validKeys;
        }),
      }
      : triggerResponse && triggerSelectionUsesCards
        ? { eligibleIds: triggerCardOption?.selection?.type === "cards" ? triggerCardOption.selection.eligibleCardIds : [], selectedIds: triggerSelectedCardIds, max: triggerSelectionMax, disabled: busy || !responseDecisionReady, onToggle: (cardId: string) => setSerpentSelected((ids) => ids.includes(cardId) ? ids.filter((id) => id !== cardId) : ids.length < triggerSelectionMax ? [...ids, cardId] : ids) }
        : null;
  const consoleKind = selectConsoleKind({
    canChooseTargetCard,
    hasTargetCardPicker: Boolean(targetCardPickerOption),
    borrowedSwordTargetSelectionActive,
    borrowedSwordForcedChoiceActive,
    activeSkillSelection: Boolean(activeSkillSelection),
    activeSkillTargetSelection,
    triggerResponse,
    canRespond,
    responseRequirement: room.currentAction?.requirement,
    rescueDecisionReady,
    canChooseHarvest,
    hasPrivateDistribution: Boolean(privateDistribution),
    hasPrivateDeckReorder: Boolean(privateDeckReorder),
    isMyTurn: room.isMyTurn,
    phase: room.phase,
    currentActionKind: room.currentAction?.kind ?? null,
    currentActionOwnedByViewer,
  });
  const endTurnConfirmationAuthorizationReason = selectEndTurnConfirmationAuthorizationReason({
    isMyTurn: room.isMyTurn,
    isMyAction: room.isMyAction,
    isPlayPhaseForDisplay,
    consoleKind,
    currentActionKind: room.currentAction?.kind ?? null,
    currentActionActorId: room.currentAction?.actorId,
    viewerId: room.meId,
    ordinaryEndTurnAuthorized: ordinaryTurnActionAuthorized("end_turn"),
  });
  const endTurnConfirmationAuthorized = endTurnConfirmationAuthorizationReason === null;
  const endTurnConfirmationIsCurrent = Boolean(
    endTurnConfirmationIdentity === endTurnConfirmationScope
    && endTurnConfirmationAuthorized,
  );
  useEffect(() => {
    if (!isAttackDodgeUxTraceActive()) return;
    const signature = JSON.stringify([
      endTurnConfirmationIdentity === endTurnConfirmationScope,
      endTurnConfirmationAuthorizationReason,
      endTurnConfirmationSubmitting,
      busy,
    ]);
    if (signature === endTurnConfirmationTraceSignatureRef.current) return;
    endTurnConfirmationTraceSignatureRef.current = signature;
    recordAttackDodgeUxTrace("end-turn-confirmation-gate", {
      open: endTurnConfirmationIdentity === endTurnConfirmationScope,
      authorizationReason: endTurnConfirmationAuthorizationReason,
      position: "fixed-foreground",
      mounted: endTurnConfirmationIsCurrent,
      submitting: endTurnConfirmationSubmitting,
      busy,
      actionKind: room.currentAction?.kind ?? null,
      actorMatchesViewer: room.currentAction?.actorId === room.meId,
      actionRevisionPresent: Boolean(room.actionRevision),
    });
  }, [busy, endTurnConfirmationAuthorizationReason, endTurnConfirmationIdentity, endTurnConfirmationIsCurrent,
    endTurnConfirmationScope, endTurnConfirmationSubmitting, endTurnConfirmationTraceSignatureRef,
    room.actionRevision, room.currentAction?.actorId, room.currentAction?.kind, room.meId]);
  useEffect(() => {
    if (!endTurnConfirmationIsCurrent) return;
    endTurnConfirmationCancelRef.current?.focus({ preventScroll: true });
  }, [endTurnConfirmationCancelRef, endTurnConfirmationIdentity, endTurnConfirmationIsCurrent]);
  useEffect(() => {
    if (!endTurnConfirmationIsCurrent) return;
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || endTurnConfirmation.isSubmissionInFlight) return;
      event.preventDefault();
      event.stopPropagation();
      closeEndTurnConfirmation(true);
    };
    window.addEventListener("keydown", dismissOnEscape, true);
    return () => window.removeEventListener("keydown", dismissOnEscape, true);
  }, [closeEndTurnConfirmation, endTurnConfirmation.isSubmissionInFlight, endTurnConfirmationIsCurrent]);
  const confirmEndTurn = async () => {
    await runNextOperationCommit("end_turn", nextOperationCommitExpectation, async () => {
      const submission = endTurnConfirmation.beginSubmission({
        scope: endTurnConfirmationScope,
        isCurrent: endTurnConfirmationIsCurrent,
        authorizationReason: endTurnConfirmationAuthorizationReason,
        busy,
        actionStillAuthorized: ordinaryTurnActionAuthorized("end_turn"),
      });
      if (!submission.started) {
        if (isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("end-turn-confirmation-confirm", { result: "blocked", reason: submission.reason });
        return false;
      }
      if (isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("end-turn-confirmation-confirm", { result: "submitted", action: "end_turn" });
      const submitted = await onAction("end_turn");
      if (isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("end-turn-confirmation-response", { submitted, action: "end_turn" });
      endTurnConfirmation.finishSubmission(submission.submissionId, submitted);
      return submitted;
    });
  };
  const consoleSelection = selectConsoleSelection({
    daqiaoDeflection: daqiaoDeflectionSelectionActive
      ? { active: true, hasInput: daqiaoDeflectionCardCount > 0 || daqiaoDeflectionTargetCount > 0, count: daqiaoDeflectionCardCount + daqiaoDeflectionTargetCount, min: 2, max: 2, summary: "" }
      : undefined,
    lust: lustLocalSelectionActive && activeSkillSelection
      ? { active: true, hasInput: activeSkillSelectedCardIds.length > 0 || activeSkillSelectedTargetIds.length > 0, count: activeSkillSelectedCardIds.length + activeSkillSelectedTargetIds.length, min: activeSkillSelection.min + activeSkillTargetMin, max: activeSkillSelection.max + activeSkillTargetMax, summary: "" }
      : undefined,
    borrowedSwordTarget: borrowedSwordTargetSelectionActive
      ? { active: true, hasInput: localTargetSelection.selectedTargetIds.length > 0, count: localTargetSelection.selectedTargetIds.length, min: 1, max: 1, summary: localTargetSelection.selectedTargetIds.length + "/1 selected" }
      : undefined,
    localTarget: localTargetSelection.selectionActive
      ? { active: true, hasInput: localTargetSelection.canCancel, count: localTargetSelection.selectedTargetIds.length, min: localTargetSelection.minTargetCount, max: localTargetSelection.maxTargetCount, summary: localTargetSelection.instruction }
      : undefined,
    activeSkill: activeSkillSelection && activeSkillStateIsCurrent
      ? { active: true, hasInput: activeSkillSelectedCardIds.length > 0 || activeSkillSelectedTargetIds.length > 0, count: activeSkillSelectedCardIds.length + activeSkillSelectedTargetIds.length, min: activeSkillSelection.min, max: activeSkillSelection.max, summary: activeSkillSelectedCardIds.length + " card" + (activeSkillSelectedCardIds.length === 1 ? "" : "s") + " selected" }
      : undefined,
    trigger: triggerSelection
      ? { active: true, hasInput: triggerSelectedCardIds.length > 0 || triggerSelectionKeys.length > 0 || Boolean(triggerChoice), count: triggerSelectedCardIds.length || triggerSelectionKeys.length, min: triggerSelectionUsesCards ? triggerSelection.min : triggerChoice ? triggerSelection.cardCountByChoice?.[triggerChoice] ?? 0 : 0, max: triggerSelectionUsesCards ? triggerSelection.max : triggerChoice ? triggerSelection.cardCountByChoice?.[triggerChoice] ?? 0 : 0, summary: (triggerSelectedCardIds.length || triggerSelectionKeys.length) + " selected" }
      : undefined,
    targetCardPicker: !targetCardPickerUsesSharedTriggerPool && targetCardPickerOption && targetCardPickerSelection
      ? { active: true, hasInput: targetCardPickerSelectedKeys.length > 0, count: targetCardPickerSelectedKeys.length, min: targetCardPickerSelection.min, max: targetCardPickerSelection.max, summary: targetCardPickerSelectedKeys.length + " card key" + (targetCardPickerSelectedKeys.length === 1 ? "" : "s") + " selected" }
      : undefined,
    responseProvider: selectedResponseProvider?.selection?.type === "cards"
      ? { active: true, hasInput: responseSelectedCardIds.length > 0, count: responseSelectedCardIds.length, min: selectedResponseProvider.selection.min, max: selectedResponseProvider.selection.max, summary: responseSelectedCardIds.length + " card" + (responseSelectedCardIds.length === 1 ? "" : "s") + " selected" }
      : undefined,
    discard: room.phase === "discard"
      ? { active: true, hasInput: discardSelected.length > 0, count: discardSelected.length, min: excessCards, max: excessCards, summary: discardSelected.length + " of " + excessCards + " selected" }
      : undefined,
  });
  const turnConversionPrecommitControls = serpentMode
    ? serpentPrecommitControls
    : wushengMode === "play"
      ? wushengPrecommitControls
      : longdanMode === "play"
        ? longdanPrecommitControls
        : null;
  const responseConversionPrecommitControls = wushengMode === "response"
    ? wushengPrecommitControls
    : longdanMode === "response"
      ? longdanPrecommitControls
      : null;
  const turnActionCommitGate = serpentMode ? serpentAttackCommitGate : playCardCommitGate;
  const consolePrimaryCandidates = selectConsolePrimaryCandidates({
    borrowedSword: { visible: borrowedSwordTargetSelectionActive && canUseAction(room.currentAction, "choose_borrowed_sword_target"), label: "Confirm", enabled: localTargetSelection.canConfirm },
    activeSkill: { visible: Boolean(activeSkillSelection || activeSkillTargetSelection), label: activeSkillPrecommitControls.primaryLabel ?? "Confirm", enabled: activeSkillPrecommitControls.primaryEnabled && activeSkillCommitGate.allowed },
    targetCardPicker: { visible: targetCardPickerInLocalDock, label: "Confirm", enabled: targetCardPickerSelectionComplete && !responseControlsDisabled },
    triggerCards: { visible: Boolean(triggerResponse && canUseAction(room.currentAction, "trigger") && selectedTriggerOption?.selection?.type === "cards"), label: genericPrecommitControls.primaryLabel ?? "Confirm", enabled: genericTriggerPrecommitOption?.effectId === selectedTriggerOption?.effectId ? genericPrecommitControls.primaryEnabled : triggerSubmissionComplete },
    triggerTarget: { visible: Boolean(triggerResponse && canUseAction(room.currentAction, "trigger") && selectedTriggerOption?.selection?.type === "target"), label: genericPrecommitControls.primaryLabel ?? "Confirm", enabled: genericTriggerPrecommitOption?.effectId === selectedTriggerOption?.effectId ? genericPrecommitControls.primaryEnabled : localTargetSelection.canConfirm },
    response: { visible: Boolean(canRespond && selectedResponseProvider), label: responseConversionPrecommitControls?.primaryLabel ?? genericPrecommitControls.primaryLabel ?? "Confirm", enabled: Boolean(selectedResponseProvider && (responseConversionPrecommitControls?.primaryEnabled ?? (genericResponsePrecommitOption?.providerId === selectedResponseProvider.providerId ? genericPrecommitControls.primaryEnabled : canUseAction(room.currentAction, "respond") && responseSelectionComplete))) },
    firstAid: { visible: dyingFirstAidSelectionActive, label: "Confirm", enabled: canUseAction(room.currentAction, "respond") && responseSelectionComplete },
    sharedDyingPeach: { visible: sharedDyingPeachAvailable, label: "Confirm", enabled: sharedDyingPeachSelectionComplete },
    rescue: { visible: Boolean(rescueDecisionReady && !canRespond && !sharedDyingPeachWindowActive), label: "Peach", enabled: canUseAction(room.currentAction, "give_peach") && card?.kind === "Peach" },
    discard: { visible: Boolean(room.isMyTurn && room.phase === "discard" && currentActionOwnedByViewer), label: "Discard " + excessCards + " selected", enabled: ordinaryDiscardSelectionComplete(discardSelected, discardContext) },
    turn: { visible: consoleKind === "turn" && ordinaryTurnActionSurfaceAuthorized, label: turnConversionPrecommitControls?.primaryLabel ?? (normalTargetSelectionActive ? "Confirm" : "Play"), enabled: ordinaryTurnCardActionAuthorized && turnActionCommitGate.allowed && (turnConversionPrecommitControls?.primaryEnabled ?? (serpentMode ? canDeclareAttack && serpentSelected.length === 2 && attackTargetsValid : Boolean(card) && (!selectedCanPlayAsAttack || canDeclareAttack) && (!selectedCardNeedsTarget || selectedPlayTargetsValid) && (!(["Dodge", "Negation"].includes(card?.kind ?? "")) || selectedCanPlayAsAttack))) },
  });
  const consoleIsDecisionActor = currentActionOwnedByViewer;
  const {
    rainingArrowsDamageDecline,
    responseDeclineLabel,
  } = selectConsoleResponseDecline({
    currentAction: room.currentAction,
    viewerId: room.meId,
    viewerIsDecisionActor: currentActionOwnedByViewer,
    canDeclineResponse: canUseAction(room.currentAction, "decline_response"),
    clientPresentation: {
      hasInteraction: clientPresentation.hasInteraction,
      interactionId: clientPresentation.interactionId,
      stage: clientPresentation.stage,
      currentParticipantId: clientPresentation.currentParticipantId,
      activeTargetIds: clientPresentation.activeTargetIds,
      rootAction: clientPresentation.rootAction,
      duelExchange: clientPresentation.duelExchange,
      groupResolution: clientPresentation.groupResolution,
    },
    borrowedSwordForcedChoiceActive,
    sharedNegationWindow,
  });
  const privateResponseGuidance = privateResponseGuidanceForRoom(room, {
    currentAction: room.currentAction,
    viewerId: room.meId,
    viewerIsDecisionActor: currentActionOwnedByViewer,
    publicScene: clientPresentation,
  });
  const rainingArrowsDodgeProviderCardIds = new Set(
    rainingArrowsDamageDecline
      && responseSelection?.type === "cards"
      && selectedResponseProvider?.satisfies === "dodge"
      ? responseSelection.eligibleCardIds
      : [],
  );
  const rainingArrowsHasHandDodgeProvider = Boolean(
    canRespond
    && responseDecisionReady
    && !triggerResponse
    && !activeSkillSelection
    && !activeSkillTargetSelection
    && !wushengMode
    && !longdanMode
    && room.myHand.some((item) => rainingArrowsDodgeProviderCardIds.has(item.id)),
  );
  const localSemanticResponseGuidance = selectLocalSemanticResponseGuidance({
    viewerIsDecisionActor: consoleIsDecisionActor,
    currentAction: room.currentAction,
    canRespond,
    genericResponse: Boolean(genericResponse),
    semanticResponseOptions,
  });
  const negationResponseGuidance = Boolean(
    localSemanticResponseGuidance
    && room.currentAction?.requirement === "negate"
    && responseDamageAction === "decline_response",
  );
  const localWaitAlreadyPublic = decisionPresentation.isWaiting
    && publicActivityStatus.kind !== "none"
    && publicActivityStatus.kind !== "turn"
    && publicActivityStatus.kind !== "finished";
  const consoleAuthoritativeDecision = selectConsoleAuthoritativeDecision({
    currentAction: room.currentAction,
    viewerIsDecisionActor: consoleIsDecisionActor,
    isMyTurn: room.isMyTurn,
    currentActionOwnedByViewer,
  });
  const privateNegationAcknowledgement = viewerNegationAcknowledgement(room.presentationSnapshot, room.currentAction?.negationWindowId, room.phase);
  const privateHarvestChoiceGuidance = canChooseHarvest
    ? activeHarvestSubmission
      ? "Submitting your Bumper Harvest choice…"
      : activeHarvestSelection
        ? "1 card selected in Bumper Harvest. Tap Confirm."
        : "Choose 1 card from Bumper Harvest, then tap Confirm."
    : null;
  const privateTurnAction = room.currentAction?.kind === "turn" && currentActionOwnedByViewer ? room.currentAction : null;
  const privateTurnGuidance = selectPrivateTurnGuidance(privateTurnAction ? {
    isCurrentViewerTurn: true,
    isDrawPhase: Boolean(room.phase?.startsWith("draw")),
    canDraw: Boolean(room.phase?.startsWith("draw") && canUseAction(privateTurnAction, "draw")),
    isPlayPhase: isPlayPhaseForDisplay,
    canPlayCard: Boolean(isPlayPhaseForDisplay && canUseAction(privateTurnAction, "play_card")),
    canUseHeroSkill: Boolean(isPlayPhaseForDisplay && canUseAction(privateTurnAction, "trigger") && Boolean(privateTurnAction.triggerOptions?.length)),
    canEndPlay: Boolean(isPlayPhaseForDisplay && canUseAction(privateTurnAction, "end_turn")),
  } : null);
  const privateSharedAcknowledgement = !sharedWindowExpired && room.currentAction?.sharedWindow?.locked
    ? room.currentAction.sharedWindow.choice === "pass" ? "Skipped. Waiting for the window to resolve." : "Response submitted. Waiting for the window to resolve." : null;
  const privateSharedGuidance = !sharedWindowExpired && room.currentAction?.sharedWindow ? room.currentAction.reason : null;
  const pacingWaitGuidance = (ordinaryTurnActionSurfaceAuthorized || ordinaryTurnActionAuthorized("trigger"))
    && currentOperationPresentationPending
    ? "Waiting for the current action to finish."
    : null;
  const lustSelectionInstruction = lustLocalSelectionActive && activeSkillSelection
    ? "Select " + activeSkillSelection.min + " card" + (activeSkillSelection.min === 1 ? "" : "s") + " and " + activeSkillTargetMin + " Duel participant" + (activeSkillTargetMin === 1 ? "" : "s") + "."
    : null;
  const consolePlayerNames = room.players.map(({ id, name }) => ({ id, name }));
  const consolePendingBorrowedSword = room.pendingBorrowedSword
    ? { holderId: room.pendingBorrowedSword.holderId, targetId: room.pendingBorrowedSword.targetId, stage: room.pendingBorrowedSword.stage }
    : null;
  const consoleInstruction = selectConsoleInstruction({
    pacingWaitGuidance,
    sharedWindowExpired,
    privateSharedAcknowledgement,
    privateSharedGuidance,
    privateNegationAcknowledgement,
    privateHarvestChoiceGuidance,
    borrowedSwordTargetSelectionActive,
    borrowedSwordForcedChoiceActive,
    pendingBorrowedSword: consolePendingBorrowedSword,
    players: consolePlayerNames,
    publicDiscardHandoff: Boolean(room.publicDiscardHandoff),
    localWaitAlreadyPublic,
    publicActivityKind: publicActivityStatus.kind,
    consoleIsDecisionActor,
    currentAction: room.currentAction,
    lustSelectionActive: Boolean(lustSelectionInstruction),
    lustSelectionInstruction,
    sharedNegationWindow,
    negationResponseGuidance,
    privateResponseGuidance,
    privateTurnGuidance,
    decisionPresentation,
  });
  const consoleDecline = responseDamageAction || triggerDeclineAction ? { label: responseDamageAction === "decline_response" ? responseDeclineLabel : "Skip", enabled: true } : null;
  const canClearTargetCardPickerSelection = Boolean(
    targetCardPickerOption
    && (!activeSkillOption || activeSkillOption.effectId !== targetCardPickerOption.effectId)
    && targetCardPickerSelectedKeys.length > 0,
  );
  const consoleSecondaryControls = selectConsoleSecondaryControls({
    triggerControls: genericTriggerOptions.map((option) => option.selection ? stablePrecommitOwnerLabel(option.label) : option.label),
    responseControls: genericResponseOptions.map((option) => option.label),
    canFormSerpentAttack: Boolean(canFormSerpentAttack),
    serpentSpearLabel: SERPENT_SPEAR_LABEL,
    ordinaryTurnEndAuthorized,
  });
  const ordinaryPlayTargetSelection = Boolean(
    ordinaryTurnPlayAuthorized
    && consoleKind === "turn"
    && normalTargetSelectionActive
    && !serpentMode
    && !normalHasProviderCancelSurface,
  );
  const { visible: consoleLocalCancelVisible, enabled: consoleLocalCancelEnabled } = selectConsoleLocalCancel({
    fiveSeatPhoneAttackMode,
    lustLocalSelectionActive,
    localTargetCancelVisible,
    triggerHasProviderCancelSurface,
    normalHasProviderCancelSurface,
    genericPrecommitOwnerCanRetap: genericPrecommitControls.ownerCanRetapToExit,
    ordinaryPlayTargetSelection,
    targetCardSelectionCancelAvailable: Boolean(canChooseTargetCard && !pendingTargetCardUsesUnifiedModal),
    pickerSelectionClearable: canClearTargetCardPickerSelection,
    localTargetCancelEnabled,
    fanjianTargetSelectionActive,
  });
  const ordinaryTurnDecisionSurface = consoleKind === "turn"
    && ordinaryTurnPlayAuthorized
    && !activeSkillSelection
    && !activeSkillTargetSelection;
  const consoleDecisionBusy = selectConsoleDecisionBusy({ busy, activeSkillSelectionBusy, ordinaryTurnDecisionSurface });
  const consoleDecision = buildConsoleDecisionDisplay({
    kind: consoleKind,
    instruction: consoleInstruction,
    viewerIsDecisionActor: consoleIsDecisionActor || consoleKind === "turn" && room.isMyTurn && currentActionOwnedByViewer,
    authoritativeDecision: consoleAuthoritativeDecision,
    busy: consoleDecisionBusy,
    selection: consoleSelection,
    primaryCandidates: consolePrimaryCandidates,
    localCancel: { visible: consoleLocalCancelVisible, enabled: consoleLocalCancelEnabled },
    authoritativeDecline: consoleDecline,
    secondaryControls: consoleSecondaryControls,
  });
  const consoleCopyPresentation = buildConsoleVerifiedCopies({
    room: {
      players: consolePlayerNames,
      meId: room.meId,
      phase: room.phase,
      isMyAction: room.isMyAction,
      actionPlayerId: room.actionPlayerId,
      currentAction: room.currentAction,
      pendingBorrowedSword: consolePendingBorrowedSword,
      pendingTargetCard: room.pendingTargetCard ? {
        sourceId: room.pendingTargetCard.sourceId,
        actorId: room.pendingTargetCard.actorId,
        targetId: room.pendingTargetCard.targetId,
        cardKind: room.pendingTargetCard.cardKind,
      } : null,
    },
    decisionPresentation,
    clientPresentation: {
      decisionActorId: clientPresentation.decisionActorId,
      stage: clientPresentation.stage,
      currentParticipantId: clientPresentation.currentParticipantId,
    },
    consoleInstruction,
    consoleDisplayInstruction: consoleDecision.instruction,
    controlsVisible: consoleDecision.controlsVisible,
    localWaitAlreadyPublic,
    negationWindowSubmitted: sharedNegationWindow && room.pendingNegation?.submitted === true,
    localSemanticResponseGuidance: Boolean(localSemanticResponseGuidance),
    activeLocalPlayTargetMessage: activeLocalPlayTargetNotice?.message,
    activeLocalPlayTargetSegments: activeLocalPlayTargetNotice?.segments,
    lustTargetOrder,
  });
  const consolePrimaryId = consoleDecision.primary?.id ?? null;
  const harvestPoolProps: CardPoolPanelProps | null = harvestDisplay ? (() => {
    const choices: PublicCardPoolChoice[] = harvestDisplay.revealed.map((choice) => {
      const name = cardDefinition(choice.kind).name;
      const takenBy = harvestDisplay.choices.find((entry) => entry.cardId === choice.id);
      const submittedByMe = activeHarvestSubmission?.cardId === choice.id;
      const available = harvestDisplay.availableIds.includes(choice.id);
      const awaitingConfirmation = canChooseHarvest && !submittedByMe && activeHarvestSelection === choice.id;
      return {
        type: "public-card",
        publicCardFace: choice,
        cardName: name,
        state: takenBy || submittedByMe ? "taken" : awaitingConfirmation ? "selected" : available ? "available" : "unavailable",
        accessibleLabel: takenBy
          ? `${name}, taken by ${takenBy.playerName}`
          : submittedByMe
            ? `${name}, your choice is submitting`
            : `${name}, ${awaitingConfirmation ? "selected" : available ? "available" : "unavailable"}`,
        statusLabel: takenBy
          ? `Taken by ${takenBy.playerName}`
          : submittedByMe
            ? "Submitting"
            : available
              ? "Available"
              : "Unavailable",
        selectDisabled: Boolean(activeHarvestSubmission) || busy || !available,
      };
    });
    const shared = {
      title: "Bumper Harvest",
      instruction: harvestReadOnlyDuringNegation
        ? harvestEffectRecipient ? `Negation for ${harvestEffectRecipient.participantName} · Read-only` : "Read-only · Negation resolving"
        : canChooseHarvest ? "Choose one revealed card" : room.pendingHarvest?.complete ? "Choices complete" : "Public cards · read-only",
      accessibilityLabel: canChooseHarvest ? "Your Bumper Harvest choice" : "Public Bumper Harvest cards",
      rowAccessibilityLabel: "Public revealed Harvest cards — scroll horizontally to browse",
      choices,
      scrollHint: room.players.length >= 5 && harvestDisplay.revealed.length >= 4 ? "Swipe to see all cards ↔" : undefined,
      onInfo: (card: Card, trigger: HTMLButtonElement) => openCardDetails(card, "public-zone", trigger),
    };
    return canChooseHarvest
      ? {
        ...shared,
        mode: "actor-select" as const,
        selectionCount: harvestSelectedCard ? "1 selected" : "Choose 1 card",
        confirmDisabled: busy || !harvestSelectedCard || Boolean(activeHarvestSubmission),
        confirmPending: busy || Boolean(activeHarvestSubmission),
        onToggle: toggleHarvestSelection,
        onConfirm: confirmHarvestChoice,
      }
      : { ...shared, mode: "public-readonly" as const };
  })() : null;
  const consoleInlineChoiceControls: ConsoleActionExtrasProps["inlineChoices"] = triggerResponse && responseDecisionReady && inlineChoiceTriggerOption?.selection?.type === "choice"
    ? inlineChoiceTriggerOption.selection.choices.map((choice) => ({
      key: `${inlineChoiceTriggerOption.effectId}:${choice.id}`,
      providerId: inlineChoiceTriggerOption.effectId,
      actionId: choice.id,
      providerLabel: inlineChoiceTriggerOption.label,
      label: choice.label,
      disabled: responseControlsDisabled || !canUseAction(room.currentAction, "trigger"),
      onClick: () => { void onAction("trigger", { providerId: inlineChoiceTriggerOption.effectId, choice: choice.id }); },
    }))
    : [];
  const consoleTriggerExtraControls: ConsoleActionExtrasProps["triggerOptions"] = triggerResponse
    ? genericTriggerOptions.flatMap((option) => {
      if (option.selection?.type === "target_cards" || option.selection?.type === "choice" && option.allowDecline === false) return [];
      if (!option.selection) return [{
        kind: "action" as const,
        key: option.effectId,
        label: option.label,
        disabled: triggerControlsDisabled,
        onClick: () => onAction("trigger", { providerId: option.effectId }),
      }];
      const active = responseProviderId === option.effectId;
      return [{
        kind: "selection" as const,
        key: option.effectId,
        label: stablePrecommitOwnerLabel(option.label),
        active,
        description: option.description,
        disabled: triggerControlsDisabled,
        providerId: option.effectId,
        onClick: () => responseDraft.toggleGenericProviderDraft(option.effectId, genericTriggerOptions.map((candidate) => candidate.effectId), clearResponseCrossControllerDrafts),
      }];
    })
    : [];
  const consoleResponseExtraControls: ConsoleActionExtrasProps["responseOptions"] = canRespond && genericResponse && semanticResponseOptions.length > 0
    ? genericResponseOptions.map((option) => {
      if (option.selection) {
        const active = responseProviderId === option.providerId;
        return {
          kind: "selection" as const,
          key: option.providerId,
          label: option.label,
          active,
          description: option.description,
          disabled: physicalResponseControlsDisabled,
          providerId: option.providerId,
          onClick: () => responseDraft.toggleGenericProviderDraft(option.providerId, genericResponseOptions.map((candidate) => candidate.providerId), clearResponseCrossControllerDrafts),
        };
      }
      return {
        kind: "action" as const,
        key: option.providerId,
        label: option.label,
        disabled: physicalResponseControlsDisabled,
        busy,
        onClick: () => { void responseDraft.submitResponseProvider(option); },
      };
    })
    : [];
  const consoleSerpentSpearControl: ConsoleActionExtrasProps["serpentSpear"] = consoleKind === "turn" && canFormSerpentAttack ? {
    label: SERPENT_SPEAR_LABEL,
    active: serpentMode,
    title: serpentMode ? "Tap again to cancel this selection." : `Use ${SERPENT_SPEAR_LABEL}`,
    disabled: busy || !ordinaryTurnSerpentAuthorized,
    onClick: () => { if (!ordinaryTurnSerpentAuthorized) return; clearLocalPrecommitDrafts(); if (!serpentMode) setSerpentMode(true); },
  } : null;
  const consoleActionSlotControls: ConsoleActionSlotsProps = {
    borrowedSwordCancel: borrowedSwordTargetSelectionActive && consoleDecision.localCancel.visible ? {
      label: "Cancel",
      disabled: busy || presentationBusy || !consoleDecision.localCancel.enabled,
      onClick: cancelLocalTargetSelection,
    } : null,
    targetCardPickerClear: targetCardPickerInLocalDock && canClearTargetCardPickerSelection ? {
      label: "Clear selection",
      disabled: responseControlsDisabled || !consoleDecision.localCancel.enabled,
      onClick: cancelTargetCardPicker,
    } : null,
    triggerTargetCancel: triggerResponse && triggerTargetMode && consoleDecision.localCancel.visible && localTargetSelection.canCancel && !triggerHasProviderCancelSurface ? {
      label: "Cancel",
      disabled: responseControlsDisabled || !consoleDecision.localCancel.enabled,
      onClick: cancelLocalTargetSelection,
    } : null,
    activeSkillCancel: (activeSkillSelection || activeSkillTargetSelection) && activeSkillTargetMode && consoleDecision.localCancel.visible && localTargetSelection.canCancel ? {
      label: "Cancel",
      disabled: busy || !consoleDecision.localCancel.enabled,
      onClick: cancelLocalTargetSelection,
    } : null,
    ordinaryTargetCancel: consoleKind === "turn" && normalTargetSelectionActive && !ordinaryPlayTargetSelection && consoleDecision.localCancel.visible && localTargetSelection.canCancel && !normalHasProviderCancelSurface ? {
      label: "Cancel",
      disabled: busy || presentationBusy && !normalTurnTargetActionAuthorized || !consoleDecision.localCancel.enabled,
      onClick: cancelLocalTargetSelection,
    } : null,
    sharedDyingPeach: sharedDyingPeachAvailable && consolePrimaryId === "shared-dying-peach" ? {
      sharedDyingPeach: true,
      label: busy ? "Confirming…" : "Confirm",
      disabled: !ordinaryPlayDraft.isCurrentScope() || busy || presentationBusy || !sharedDyingPeachSelectionComplete || !canUseAction(room.currentAction, "respond") || !consoleDecision.primary?.enabled,
      onClick: () => { if (sharedDyingPeachOption) void responseDraft.submitResponseProvider(sharedDyingPeachOption); },
    } : null,
    rescuePeach: rescueDecisionReady && !canRespond && !sharedDyingPeachWindowActive && consolePrimaryId === "rescue" ? {
      label: busy ? "Playing…" : "Peach",
      disabled: !ordinaryPlayDraft.isCurrentScope() || busy || card?.kind !== "Peach" || !consoleDecision.primary?.enabled,
      onClick: () => { if (ordinaryPlayDraft.isCurrentScope() && card?.kind === "Peach") void onAction("give_peach", { cardId: card.id }); setSelected(""); },
    } : null,
    firstAid: dyingFirstAidSelectionActive && consolePrimaryId === "first-aid" ? {
      label: busy ? "Confirming…" : "Confirm",
      disabled: !ordinaryPlayDraft.isCurrentScope() || busy || presentationBusy || !responseSelectionComplete || !canUseAction(room.currentAction, "respond") || !consoleDecision.primary?.enabled,
      onClick: () => { void responseDraft.submitResponseProvider(); },
    } : null,
    borrowedSwordTarget: borrowedSwordTargetSelectionActive && consolePrimaryId === "borrowed-sword" ? {
      label: busy ? "Confirming…" : "Confirm",
      disabled: !ordinaryPlayDraft.isCurrentScope() || busy || presentationBusy || !localTargetSelection.canConfirm || !consoleDecision.primary?.enabled,
      onClick: () => { void confirmBorrowedSwordTarget(); },
    } : null,
    targetCardPicker: targetCardPickerInLocalDock && consolePrimaryId === "target-card-picker" ? {
      label: busy ? "Confirming…" : "Confirm",
      disabled: responseControlsDisabled || !targetCardPickerSelectionComplete || !consoleDecision.primary?.enabled,
      onClick: () => { void submitTargetCardPicker(targetCardPickerSelectedKeys); },
    } : null,
    triggerCards: triggerResponse && selectedTriggerOption?.selection?.type === "cards" && consolePrimaryId === "trigger-cards" ? {
      label: "Confirm",
      disabled: !ordinaryPlayDraft.isCurrentScope() || responseControlsDisabled || !triggerSubmissionComplete || !consoleDecision.primary?.enabled,
      onClick: () => ordinaryPlayDraft.isCurrentScope() && submitWithLocalTargetPreview(() => onAction("trigger", { providerId: selectedTriggerOption.effectId, ...(triggerSelectedCardIds.length === 1 ? { cardId: triggerSelectedCardIds[0] } : { cardIds: triggerSelectedCardIds }), ...(triggerTargetSelection ? { targetId: targetIds[0] } : {}) })),
    } : null,
    triggerTarget: triggerResponse && selectedTriggerOption?.selection?.type === "target" && triggerTargetSelection && consolePrimaryId === "trigger-target" ? {
      label: "Confirm",
      disabled: !ordinaryPlayDraft.isCurrentScope() || responseControlsDisabled || !localTargetSelection.canConfirm || !consoleDecision.primary?.enabled,
      onClick: () => ordinaryPlayDraft.isCurrentScope() && submitWithLocalTargetPreview(() => onAction("trigger", { providerId: selectedTriggerOption.effectId, targetIds })),
    } : null,
    activeSkill: (activeSkillSelection || activeSkillTargetSelection) && consolePrimaryId === "active-skill" ? {
      label: "Confirm",
      nextOperationCommitBlockReason: activeSkillCommitGate.allowed ? undefined : activeSkillCommitGate.reason,
      disabled: busy || !ordinaryTurnActionAuthorized("trigger") || !activeSkillCommitGate.allowed || !activeSkillConfirmEnabled || !consoleDecision.primary?.enabled,
      onClick: () => { void runNextOperationCommit("trigger", nextOperationCommitExpectation, () => activeSkillDraftController.confirm({ authorized: !busy && ordinaryTurnActionAuthorized("trigger") && activeSkillCommitGate.allowed && consoleDecision.primary?.enabled === true, ready: activeSkillConfirmEnabled, submit: (submission) => submitWithLocalTargetPreview(() => onAction("trigger", submission)) })); },
    } : null,
    response: canRespond && genericResponse && semanticResponseOptions.length > 0 && selectedResponseProvider && consolePrimaryId === "response" ? {
      label: busy ? "Confirming…" : "Confirm",
      disabled: !ordinaryPlayDraft.isCurrentScope() || responseControlsDisabled || !responseSelectionComplete || !consoleDecision.primary?.enabled,
      onClick: () => { void responseDraft.submitResponseProvider(); },
    } : null,
    discard: room.isMyTurn && room.phase === "discard" && consolePrimaryId === "discard" ? {
      label: busy ? "Discarding…" : `Discard ${excessCards} selected`,
      disabled: busy || !ordinaryDiscardSelectionComplete(discardSelected, discardContext) || !consoleDecision.primary?.enabled,
      onClick: submitDiscard,
    } : null,
    ordinaryTurn: ordinaryTurnCardActionAuthorized && consoleKind === "turn" && consolePrimaryId === "turn" ? {
      label: busy ? "Playing…" : turnConversionPrecommitControls?.primaryLabel ?? (normalTargetSelectionActive ? "Confirm" : "Play"),
      nextOperationCommitBlockReason: turnActionCommitGate.allowed ? undefined : turnActionCommitGate.reason,
      disabled: !ordinaryPlayDraft.isCurrentScope() || busy || !turnActionCommitGate.allowed || !canDeclareAttack && (serpentMode || selectedCanPlayAsAttack) || serpentMode && (serpentSelected.length !== 2 || !attackTargetsValid) || !serpentMode && (!card || selectedCardNeedsTarget && !selectedPlayTargetsValid || (["Dismantle", "Steal", "Duel", "Overindulgence", "RationsDepleted", "BorrowedSword"].includes(card.kind) && !target) || card?.kind === "BorrowedSword" && !borrowedSwordPlayTargetIds.includes(target) || !selectedCanPlayAsAttack && (card.kind === "Dodge" || card.kind === "Negation")) || !consoleDecision.primary?.enabled,
      onClick: serpentMode ? playSerpentAttack : play,
    } : null,
    rescueDecline: rescueDecisionReady && !canRespond && consoleDecision.authoritativeDecline ? {
      className: gameplayDeclineButtonClassName(busy ? "Skipping…" : "Skip"),
      label: busy ? "Skipping…" : "Skip",
      disabled: busy || !consoleDecision.authoritativeDecline.enabled,
      onClick: () => { void onAction("skip_rescue"); setSelected(""); },
    } : null,
    triggerDecline: triggerResponse && triggerDeclineAction && (!targetCardPickerInModal || targetCardPickerInLocalDock) && consoleDecision.authoritativeDecline ? {
      className: gameplayDeclineButtonClassName("Skip"),
      label: "Skip",
      disabled: responseControlsDisabled || !consoleDecision.authoritativeDecline.enabled,
      onClick: () => onAction("decline_trigger"),
    } : null,
    responseDecline: canRespond && consoleDecision.authoritativeDecline ? {
      className: gameplayDeclineButtonClassName(responseDeclineLabel),
      label: responseDeclineLabel,
      disabled: responseControlsDisabled || !responseDamageAction || !consoleDecision.authoritativeDecline.enabled,
      onClick: () => responseDamageAction && onAction(responseDamageAction),
    } : null,
    endTurn: ordinaryTurnEndAuthorized && consoleKind === "turn" ? {
      nextOperationCommitBlockReason: endTurnCommitGate.allowed ? undefined : endTurnCommitGate.reason,
      endTurnBlockReason: busy ? "gameplay-request-busy"
        : !canUseAction(room.currentAction, "end_turn") ? "end-turn-not-in-current-action-legal-actions"
          : endTurnConfirmationAuthorizationReason ?? "ready",
      disabled: busy || !ordinaryTurnActionAuthorized("end_turn") || !endTurnCommitGate.allowed || endTurnConfirmationSubmitting,
      label: busy ? "Finishing…" : "End",
      onClick: () => {
        const latestGate = nextOperationGateReaderRef.current("end_turn", nextOperationCommitExpectation);
        const reason = !latestGate.allowed ? latestGate.reason : endTurnConfirmationAuthorizationReason
          ?? (!ordinaryTurnActionAuthorized("end_turn") ? "end-turn-not-in-authorized-turn" : null)
          ?? (endTurnConfirmation.isSubmissionInFlight ? "submission-already-in-flight" : null);
        if (isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("end-turn-button-click", {
          result: reason ? "blocked" : "confirmation-open-requested",
          reason: reason ?? "authorized",
          busy,
          actionKind: room.currentAction?.kind ?? null,
          actorMatchesViewer: room.currentAction?.actorId === room.meId,
          actionRevisionPresent: Boolean(room.actionRevision),
        });
        if (!reason) endTurnConfirmation.open();
      },
    } : null,
  };

  return <main className="game-shell" data-room-phase={room.phase} data-room-action-revision={room.actionRevision} data-current-action-actor-id={room.currentAction?.actorId ?? ""} data-presentation-kind={clientPresentation.stableKind} data-presentation-has-interaction={clientPresentation.hasInteraction ? "true" : "false"} data-presentation-local-control={clientPresentation.hasLocalControl ? "true" : "false"} data-presentation-transition={presentationTransition.kind}><header className="topbar"><Brand /><div className="room"><span className="live-dot" /> ROOM <b>{room.code}</b></div></header>
    <AutomaticNormalDrawController
      room={room}
      actionClock={actionClock}
      clockGeneration={clockGeneration}
      busy={busy}
      onAction={onAction}
      onRefreshRoom={onRefreshRoom}
      presentationDiagnostics={{
        activeType: activeEvent?.type ?? null,
        queuedCount: eventQueue.length,
        unseenCount: hasUnseenPresentations ? 1 : 0,
      }}
    />
    <section className="action-strip" aria-label="Turn and decision ownership"><div className="action-step"><small>TURN OWNER</small><b>{decisionPresentation.turnOwner}</b></div><span className="action-arrow">→</span><div className="action-step"><small>PHASE</small><b>{decisionPresentation.phaseLabel}</b></div><span className="action-arrow">→</span><div className="action-step acting"><small>{decisionPresentation.isDecision ? "DECISION OWNER" : "CURRENT TURN"}</small><b>{decisionPresentation.actionOwner}{decisionPresentation.isViewerRequiredActor ? " · YOU" : ""}</b></div></section>
    <section
      className="play-table"
      data-seat-topology={room.players.length >= 5 ? "side-column" : "top-row"}
      data-public-stage-layout-scope={publicCardDisplayAction?.rootEventId ?? undefined}
      data-public-card-journey-ownership-ready={publicCardJourneyOwnershipReady ? "true" : "false"}
      data-public-card-owned-history-count={publicDisplayOwnedResponseHistory.length}
      data-pace-current-action-kind={paceJourneyDiagnostics.dom.currentActionKind}
      data-pace-owner-motion={paceJourneyDiagnostics.dom.ownerMotion}
      data-pace-owner-claim-present={paceJourneyDiagnostics.dom.ownerClaimPresent}
      data-pace-pending-journey-count={paceJourneyDiagnostics.dom.pendingJourneyCount}
      data-pace-pending-obligation-count={paceJourneyDiagnostics.dom.pendingObligationCount}
      data-pace-owner-obligation-kinds={paceJourneyDiagnostics.dom.ownerObligationKinds}
      data-pace-owner-current-scope={paceJourneyDiagnostics.dom.ownerCurrentScope}
      data-pace-owner-root-match={paceJourneyDiagnostics.dom.ownerRootMatch}
      data-pace-owner-event-match={paceJourneyDiagnostics.dom.ownerEventMatch}
      data-pace-owner-claim-match={paceJourneyDiagnostics.dom.ownerClaimMatch}
      data-pace-owner-generation-match={paceJourneyDiagnostics.dom.ownerGenerationMatch}
      data-pace-owner-active-event-match={paceJourneyDiagnostics.dom.ownerActiveEventMatch}
      data-pace-owner-queue-event-match={paceJourneyDiagnostics.dom.ownerQueueEventMatch}
      data-pace-owner-cursor-event-match={paceJourneyDiagnostics.dom.ownerCursorEventMatch}
      data-pace-owner-fresh={paceJourneyDiagnostics.dom.ownerFresh}
      data-pace-owner-seen={paceJourneyDiagnostics.dom.ownerSeen}
      data-pace-owner-retired={paceJourneyDiagnostics.dom.ownerRetired}
      data-pace-owner-route-result={paceJourneyDiagnostics.dom.ownerRouteResult}
      data-pace-target-preview-requested={paceJourneyDiagnostics.dom.targetPreviewRequested}
      data-pace-inspector-requested={paceJourneyDiagnostics.dom.inspectorRequested}
      data-pace-inspector-deferred={paceJourneyDiagnostics.dom.inspectorDeferred}
      data-pace-inspector-mounted={paceJourneyDiagnostics.dom.inspectorMounted}
      data-pace-expanded-opponent-requested={paceJourneyDiagnostics.dom.expandedOpponentRequested}
      data-pace-group-preview-requested={paceJourneyDiagnostics.dom.groupPreviewRequested}
      data-pace-target-card-picker-modal={paceJourneyDiagnostics.dom.targetCardPickerModal}
      data-pace-foreground-priority={paceJourneyDiagnostics.dom.foregroundPriority}
      data-pace-root-blocked={paceJourneyDiagnostics.dom.rootBlocked}
      data-pace-root-block-reason={paceJourneyDiagnostics.dom.rootBlockReason}
      data-pace-public-display-enabled={paceJourneyDiagnostics.dom.publicDisplayEnabled}
      data-pace-event-read-pending={paceJourneyDiagnostics.dom.eventReadPending}
      data-pace-journey-arrival-pending={paceJourneyDiagnostics.dom.journeyArrivalPending}
      data-pace-last-park-result={paceJourneyDiagnostics.dom.lastParkResult}
      data-pace-last-park-reason={paceJourneyDiagnostics.dom.lastParkReason}
      data-pace-last-park-owner={paceJourneyDiagnostics.dom.lastParkOwner}
      data-pace-last-park-retired={paceJourneyDiagnostics.dom.lastParkRetired}
      data-pace-last-journey-report-accepted={paceJourneyDiagnostics.dom.lastJourneyReportAccepted}
      style={mobileSeatRingLayoutStyle}
    >
      <div className="interaction-safe-zone"><InteractionStage view={clientPresentation} transitionKind={presentationTransition.kind} resolvePlayerName={(playerId) => room.players.find((player) => player.id === playerId)?.name ?? null} inspectPlayer={opponentInspectionPresentation} deferCentralInspector={publicForegroundArbitration.deferCentralInspector} inspectPlayerCount={room.players.length} judgementInFlight={judgementInFlight} equipmentArrivalPendingIds={pendingEquipmentArrivalCardIds} nestedCardDetailDismissRef={nestedInspectorCardDetailDismissRef} /><StageSystemCluster
        publicResponseTimerPending={seatCountdown?.kind === "response"}
        responseTimer={seatCountdown?.kind === "response" ? renderPublicCountdown(seatCountdown, true) : null}
        eventTimer={<>{privateDrawTimer}{harvestEventTimer}</>}
      />
      {effectNotice && effectNotice.roomCode === room.code && effectNotice.viewerId === room.meId
        && !effectNotice.beautyRootEventId
        && !effectNoticeOwnedByPublicCardResult
          && <div key={effectNotice.eventId} className={`effect-notice${effectNotice.exiting ? " is-exiting" : ""}`} role="status" aria-live="polite" aria-atomic="true" data-effect-notice-event-id={effectNotice.eventId} data-diao-chan-beauty-root-event-id={effectNotice.beautyRootEventId} data-diao-chan-beauty-source-id={effectNotice.beautySourceId} data-diao-chan-beauty-proof-event-id={effectNotice.beautyProofEventId} data-diao-chan-beauty-phase={effectNotice.beautyPhase}><span>{effectNotice.heading}</span><b>{effectNotice.message}</b></div>}
      </div>
      {turnNotice && !borrowedSwordContinuationConsole && <div className="turn-notice" role="status"><span>TURN BEGINS</span><b>{turnNotice}</b></div>}
      <PrivateDrawView
        visible={privateDrawVisible}
        normalDrawVisible={normalDrawVisible}
        normalDrawEventId={normalDrawStageEventIdValue}
        roomCode={room.code}
        viewerId={room.meId}
        normalDrawCards={visiblePrivateDrawCards}
        genericArrivals={privateDrawArrivals.map(({ transferId, card }) => ({ transferId, card }))}
      />
      {privateDistribution && !presentationBusy && <PrivateCardDistributionDialog key={room.actionRevision} cards={privateDistribution.cards} players={room.players.filter((player) => privateDistribution.eligibleRecipientIds.includes(player.id) && player.alive)} disabled={busy} error={error} onSubmit={(assignments) => onAction("trigger", { providerId: "private_card_distribution", assignments })} />}
      {privateDeckReorder && <PrivateDeckReorderDialog key={room.actionRevision} cards={privateDeckReorder.cards} minTop={privateDeckReorder.minTop} maxTop={privateDeckReorder.maxTop} disabled={busy} error={error} onCardDetails={(card, trigger) => openCardDetails(card, "private-deck-reorder", trigger)} onSubmit={(topCardIds, bottomCardIds) => onAction("trigger", { providerId: "private_deck_reorder", topCardIds, bottomCardIds })} />}
      {activeJudgementRevealRoute && activeEvent?.type === "card" && <PublicJudgementOriginalReveal event={activeEvent} route={activeJudgementRevealRoute} />}
      {activeJudgementZoneTransition && activeJudgementTransitionCard && activeEvent && <PublicJudgementCardTransition event={activeEvent} card={activeJudgementTransitionCard} route={activeJudgementZoneTransition} players={room.players} myTableIndex={myTableIndex} skipCentralRevealAfterPriorRead={Boolean(completedPriorJudgementPlayReveal)} onPresented={markPublicJudgementTransitionPresented} />}
      {canonicalPublicDiscardOwner?.kind === "ordinary-transition" && activePublicDiscardTransition && activeEvent && <PublicDiscardCardTransition event={activeEvent} route={activePublicDiscardTransition} players={room.players} myTableIndex={myTableIndex} onPresented={markPublicDiscardTransitionPresented} />}
      {canonicalPublicDiscardOwner?.kind === "dismantle-adapter" && dismantleSettlementCandidate?.journeySettled && dismantleSettlementCandidate.action.affectedCardFace && <PublicSettlementCardResult key={`${dismantleSettlementCandidate.action.eventId}:public`} result={{
        eventId: dismantleSettlementCandidate.action.eventId,
        rootEventId: dismantleSettlementCandidate.action.rootEventId,
        outcome: "discarded",
        card: dismantleSettlementCandidate.action.affectedCardFace,
        accessibleLabel: `Public discarded card from ${dismantleSettlementCandidate.target.name}`,
      }} />}
      <CardAcquisitionSettlementResultLayer roomCode={room.code} hidden={activeStealSettlementMustHide}
        candidate={stealSettlementCandidate} participant={privateStealSettlementParticipant} />
      {activePublicHandRevealTransition && activeEvent?.type === "card" && <PublicHandRevealCardTransition key={activePublicHandRevealTransition.claimId} event={activeEvent} route={activePublicHandRevealTransition} players={room.players} myTableIndex={myTableIndex} claimStart={claimPublicHandRevealStart} onPresented={markPublicHandRevealTransitionPresented} />}
      {harvestDisplay && <HarvestChoiceView
        stageKey={harvestDisplay.revealEventId ?? "bumper-harvest-public-pool"}
        stageRef={harvestStageRef}
        canChoose={canChooseHarvest}
        actorId={room.meId}
        actionRevision={harvestActionRevision}
        rootEventId={room.publicHarvestPool?.rootEventId ?? room.presentationV2?.bumperHarvestProgress?.rootEventId}
        revealEventId={harvestDisplay.revealEventId ?? undefined}
        accessibilityLabel={harvestReadOnlyDuringNegation ? "Bumper Harvest public cards during Negation" : "Bumper Harvest revealed cards"}
        top={harvestStageTop}
        insets={harvestStageInsets}
        panelProps={harvestPoolProps}
      />}
      <div className="play-center" aria-hidden="true"><div className="draw-stack" data-draw-anchor="true" /><div className="discard-stack" data-discard-anchor="true" /></div>
      {combinedChoiceTriggerOption && combinedChoiceSelection && combinedChoicePoolTarget && combinedChoicePoolZones.length > 0 && <CombinedChoiceView
        stageKey={(room.actionRevision ?? "") + ":" + combinedChoiceTriggerOption.effectId + ":" + room.meId}
        stageRef={combinedChoicePlacement.ref}
        actorId={room.meId}
        actionRevision={room.actionRevision ?? undefined}
        top={combinedChoicePlacement.top}
        insets={combinedChoicePlacement.insets}
        maxHeight={combinedChoicePlacement.maxHeight}
        ready={combinedChoicePlacement.ready}
        suitOptions={combinedChoiceSelection.choices}
        selectedSuit={triggerChoice}
        onSelectSuit={setTriggerChoice}
        panelProps={{
          mode: "actor-target-select",
          title: "SOWING DISTRUST",
          instruction: "Choose a suit and one hidden card.",
          accessibilityLabel: "Sowing Distrust combined choice",
          publicTarget: combinedChoicePoolTarget,
          zones: combinedChoicePoolZones,
          scrollHint: combinedChoiceSelection.eligibleKeys.length > 4 ? "Swipe to see all" : undefined,
          handCountHeading: "Hand (" + combinedChoiceSelection.eligibleKeys.length + ")",
          handRailDescription: combinedChoiceSelection.eligibleKeys.length > 4 ? "Swipe horizontally to reach all hidden Hand positions." : undefined,
          selectionCount: "",
          confirmAccessibleLabel: "Confirm Sowing Distrust selection",
          disabled: triggerControlsDisabled,
          confirmDisabled: triggerControlsDisabled || !combinedChoiceSelection.choices.some((choice) => choice.id === triggerChoice) || triggerSelectedKeys.filter((key) => combinedChoiceSelection.eligibleKeys.includes(key)).length !== 1,
          error: error,
          onToggle: (key) => {
            if (!combinedChoiceSelection.eligibleKeys.includes(key)) return;
            setTriggerSelectedKeys((keys) => keys.includes(key) ? [] : [key]);
          },
          onConfirm: () => void submitCombinedChoice(triggerChoice, triggerSelectedKeys),
          onInfo: () => {},
        }}
      />}
      {pendingTargetCardUsesUnifiedModal && pendingTargetCardPoolZones.length > 0 && pendingTargetCardSelectableSelection && pendingTargetCardSelectableTarget && pendingTargetCardPublicPool && room.pendingTargetCard && pendingTargetCardActionName && <TargetCardChoiceView
        aria-hidden={!pendingTargetCardPoolPlacement.ready}
        data-target-card-pool-layout="central"
        stageKey={(room.actionRevision ?? "") + ":" + pendingTargetCardSelectableTarget.id}
        stageRef={pendingTargetCardPoolPlacement.ref}
        actorId={room.meId}
        targetId={pendingTargetCardSelectableTarget.id}
        actionRevision={room.actionRevision ?? undefined}
        accessibilityLabel={pendingTargetCardActionName + " target card selection"}
        top={pendingTargetCardPoolPlacement.top}
        insets={pendingTargetCardPoolPlacement.insets}
        rootCardOverlap={pendingTargetCardPoolPlacement.rootCardOverlap}
        rootEventId={targetCardChoiceSharedCopyReady ? publicCardDisplayAction?.rootEventId : undefined}
        mergeMiss={targetCardPoolCompactLayout ? undefined : targetCardChoiceMergeMiss}
        ready={pendingTargetCardPoolPlacement.ready}
        panelProps={{
          mode: "actor-target-select",
          title: targetCardChoiceStageTitle,
          instruction: targetCardChoiceInstruction,
          accessibilityLabel: targetCardChoicePanelLabel,
          publicTarget: pendingTargetCardPublicPool,
          zones: pendingTargetCardPoolZones,
          scrollHint: pendingTargetCardSelectableSelection.eligibleKeys.length > 4 ? "Swipe to see all" : undefined,
          selectionCount: pendingTargetCardSelectedKeys.length + " / " + pendingTargetCardSelectableSelection.max + " selected",
          confirmAccessibleLabel: "Confirm " + pendingTargetCardActionName + " selection",
          disabled: busy || !publicTargetTransportReady || !canUseAction(room.currentAction, "choose_target_card"),
          confirmDisabled: busy || !publicTargetTransportReady || !pendingTargetCardSelectionComplete || !canUseAction(room.currentAction, "choose_target_card"),
          error: error,
          onToggle: targetCardDraft.toggleKey,
          onConfirm: () => targetCardDraft.submitKeys(pendingTargetCardSelectedKeys),
          onInfo: (card, trigger) => openCardDetails(card, "public-zone", trigger),
        }}
      />}
      {endTurnConfirmationIsCurrent && <EndTurnConfirmationView
        ready={endTurnCommitGate.allowed}
        commitBlockReason={endTurnCommitGate.allowed ? undefined : endTurnCommitGate.reason}
        confirmDisabled={busy || !ordinaryTurnActionAuthorized("end_turn") || !endTurnCommitGate.allowed || endTurnConfirmationSubmitting}
        submitting={endTurnConfirmationSubmitting}
        cancelButtonRef={endTurnConfirmationCancelRef}
        onCancel={() => {
          if (isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("end-turn-confirmation-cancel", { result: "cancelled", requestSent: false });
          closeEndTurnConfirmation(true);
        }}
        onConfirmPointerDown={() => {
          if (isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("end-turn-confirmation-hit", {
            control: "confirm-end", position: "fixed-foreground", busy,
          });
        }}
        onConfirm={() => { void confirmEndTurn(); }}
      />}
      {targetCardPickerInModal && targetCardPickerOption && targetCardPickerSelection && targetCardPickerTarget && <TargetCardPicker poolPlayerCount={room.players.length} poolScope={[room.code, room.meId, room.actionRevision ?? "", targetCardPickerOption.effectId, targetCardPickerSelection.targetId].join("\u001f")} onInfoCard={(card, trigger) => openCardDetails(card, "public-zone", trigger)} option={targetCardPickerOption} compact={targetCardPickerUsesUnifiedModal} forceSharedPool={targetCardPickerOption.effectId === "kirin_bow_damage_about_to_apply"} kirinBowPool={targetCardPickerKirinBowPool} selection={targetCardPickerSelection} target={targetCardPickerTarget} selectedKeys={triggerSelectedKeys} disabled={triggerControlsDisabled} canDecline={Boolean(consoleDecision.authoritativeDecline)} showCancel={targetCardPickerOption.effectId !== "sima_yi_fankui" && targetCardPickerOption.effectId !== "kirin_bow_damage_about_to_apply" && (targetCardPickerUsesUnifiedModal || consoleDecision.localCancel.visible && (!activeSkillOption || activeSkillOption.effectId !== targetCardPickerOption.effectId))} error={error} onToggle={(key) => setTriggerSelectedKeys((keys) => { const validKeys = keys.filter((selectedKey) => targetCardPickerSelection.eligibleKeys.includes(selectedKey)); return validKeys.includes(key) ? validKeys.filter((selectedKey) => selectedKey !== key) : validKeys.length < targetCardPickerSelection.max ? [...validKeys, key] : validKeys; })} onUse={submitTargetCardPicker} onCancel={cancelTargetCardPicker} onDecline={() => onAction("decline_trigger")} />}
      {triggerResponse && responseDecisionReady && choiceTriggerOption?.selection?.type === "choice" && <MandatoryChoiceDialog option={choiceTriggerOption} selection={choiceTriggerOption.selection} hand={room.myHand} selectedChoice={triggerChoice} selectedKeys={triggerSelectionKeys} disabled={triggerControlsDisabled} error={error} playerCount={room.players.length} placementKey={[room.code, room.meId, room.actionRevision ?? "", choiceTriggerOption.effectId].join("\u001f")} onChoice={(choice) => { setTriggerChoice(choice); setTriggerSelectedKeys([]); }} onToggle={(key) => { const validKeys = triggerSelectedKeys.filter((selectedKey) => choiceTriggerOption.selection?.type === "choice" && choiceTriggerOption.selection.eligibleHandKeys.includes(selectedKey)); const required = choiceTriggerOption.selection?.type === "choice" ? choiceTriggerOption.selection.cardCountByChoice?.[triggerChoice] ?? (triggerChoice === "discard" ? 1 : 0) : 0; setTriggerSelectedKeys(validKeys.includes(key) ? validKeys.filter((selectedKey) => selectedKey !== key) : validKeys.length < required ? [...validKeys, key] : validKeys); }} onConfirm={(choice, cardKeys) => onAction("trigger", { providerId: choiceTriggerOption.effectId, choice, ...(cardKeys.length ? { cardKeys } : {}) })} />}
      {room.status === "finished" && <div className="victory-banner"><span>MATCH COMPLETE</span><b>{room.log.at(-1)?.replace("! The match is over.", "")}</b><small>All roles are now revealed at the table.</small></div>}
      {groupScopePreview.active && <p className="group-scope-preview-label" data-group-scope-preview={groupScopePreview.cardKind ?? undefined} role="status">PREVIEW · {groupScopePreview.label}</p>}
      <PlayerBoardView
        boardRef={playerBoardRef}
        totalPlayers={room.players.length}
        mobileSeatRingEnabled={mobileSeatRingEnabled}
        mobileSeatRingMetrics={mobileSeatRingMetrics}
        mobileSideSeatCount={mobileSideSeatCount}
        style={playerBoardStyle}
        seats={room.players.filter((player) => player.id !== room.meId).map((player) => {
          const relativeIndex = seatRelativeIndices.get(player.id) ?? 0;
          const playTargetRejection = currentPlayTargetEligibility?.rejections.find((entry) => entry.targetId === player.id);
          const selectedPlayKind = serpentMode ? "Attack" : selectedCanPlayAsAttack ? "Attack" : card?.kind ?? "Attack";
          const targetablePlayer = Boolean(
            borrowedSwordTargetSelectionActive && borrowedSwordEligibleTargetIds.includes(player.id) && player.alive
            || activeSkillTargetMode && activeSkillTargetIds.includes(player.id) && player.alive
            || triggerTargetSelection?.targetIds.includes(player.id) && triggerTargetMode
            || normalTargetSelectionActive && playTargetEligibleIds.has(player.id),
          );
          const blockedTargetCopy = playTargetRejectionCopy(
            selectedPlayKind,
            player,
            player.alive ? playTargetRejection : { targetId: player.id, code: "NOT_ELIGIBLE" },
          );
          const blockedTargetReason = blockedTargetCopy.message;
          const interactionRoles = projectInteractionSeatRoles(clientPresentation, player.id);
          return {
            totalPlayers: room.players.length,
            player: {
              id: player.id,
              name: player.name,
              hp: player.hp,
              maxHp: player.maxHp,
              alive: player.alive,
              equipmentCards: player.equipmentCards,
              judgementCards: player.judgementCards,
              isHost: player.isHost,
              isTestPlayer: player.isTestPlayer,
              isBot: player.isBot,
              botStatus: player.botStatus,
              isPublicLord: player.role === "Lord",
              displayRole: (player.alive === false || room.status === "finished")
                && (player.role === "Lord" || player.role === "Loyalist" || player.role === "Rebel" || player.role === "Spy")
                ? player.role
                : null,
            },
            viewerId: room.meId,
            playerHero: heroDefinition(player.hero),
            relativeIndex,
            mobileSeatRing: { enabled: mobileSeatRingEnabled, topCapacity: mobileSeatTopCount, boardWidth: mobileSeatRingMetrics.boardWidth, seatWidth: mobileSeatRingMetrics.seatWidth, seatHeight: mobileSeatRingMetrics.seatHeight, gap: mobileSeatRingMetrics.gap, leftInset: mobileSeatRingMetrics.leftInset, topStep: mobileSeatRingMetrics.topStep },
            isTurn: player.seat === room.turnSeat,
            isSelectedTarget: borrowedSwordTargetId === player.id || (activeSkillTargetMode ? activeSkillSelectedTargetIds.includes(player.id) : targetIds.includes(player.id) && (!normalTargetSelectionActive || playTargetEligibleIds.has(player.id))),
            isGroupPreview: groupScopePreview.affectedPlayerIds.includes(player.id),
            interactionRoles,
            targetSelectionActive,
            showSeparateInspectAffordance: !fiveSeatPhoneAttackMode,
            targetAttemptEnabled: normalTargetSelectionActive,
            targetAttemptDescription: normalTargetSelectionActive && !targetablePlayer ? blockedTargetReason : null,
            isInspected: expandedOpponentId === player.id,
            targetablePlayer,
            daqiaoDeflectionTargetMode: daqiaoDeflectionSelectionActive,
            testViewerController: Boolean(room.isTestController),
            onTarget: (trigger?: HTMLButtonElement | null) => {
              if (normalTargetSelectionActive) {
                if (!playTargetEligibleIds.has(player.id)) {
                  setLocalPlayTargetNotice({
                    roomCode: room.code,
                    viewerId: room.meId,
                    actionRevision: room.actionRevision ?? "",
                    modeKey: targetEligibilityModeKey,
                    targetId: player.id,
                    message: blockedTargetReason,
                    segments: blockedTargetCopy.segments,
                  });
                  if (fiveSeatPhoneAttackMode) openOpponentInspection(player.id, trigger);
                  return;
                }
                setLocalPlayTargetNotice(null);
                setTarget(player.id);
                targetCardDraft.clearIndex();
                openOpponentInspection(player.id, trigger);
                return;
              }
              setLocalPlayTargetNotice(null);
              if (borrowedSwordTargetSelectionActive) chooseBorrowedSwordTarget(player.id);
              else { setTarget(player.id); targetCardDraft.clearIndex(); }
              if (!daqiaoDeflectionSelectionActive) openOpponentInspection(player.id, trigger);
            },
            onInspect: (trigger?: HTMLButtonElement | null) => toggleOpponentInspection(player.id, trigger),
            onSwitchTestViewer: (playerId: string) => {
              setPrivateStealViewerSwitchPending(true);
              setPrivateDrawPresentation({ playerId, normalDraw: null });
              setHarvestDraft(null);
              setInspectOnlyHandCardId("");
              setSelected(""); setTargetIds([]); targetCardDraft.clearSelection();
              setSerpentSelected([]); setTriggerSelectedKeys([]); setTriggerChoice("");
              closeCardDetails(false); closeHeroDetails(false); closeOpponentInspection(false);
              void onSwitchTestViewer(playerId).finally(() => setPrivateStealViewerSwitchPending(false));
            },
            judgementInFlight,
            serpentSelected,
            triggerResponse,
            triggerSelectionUsesCards,
            responseDecisionReady,
            triggerCardOption,
            onToggleEquipment: (cardId: string) => setSerpentSelected((ids) => ids.includes(cardId) ? ids.filter((id) => id !== cardId) : ids.length < (triggerResponse && triggerSelectionUsesCards ? triggerSelectionMax : 2) ? [...ids, cardId] : ids),
          };
        })}
      />
      {seatCountdown?.kind === "rescue" && renderPublicCountdown(seatCountdown)}
      <PublicStageLayoutProvider roomId={room.code} scopeId={publicCardDisplayAction?.rootEventId ?? null} viewerId={room.meId} interactionId={publicCardDisplayAction?.interactionId ?? null}>
      <PublicStageView
        cardDisplay={{
          action: publicCardDisplayAction,
          enabled: publicCardDisplayEnabled,
          suppressAnnouncement: targetCardChoiceMergeActive || publicDiscardOwnsAnnouncement || suppressDuplicatePublicCardAnnouncement,
          retainHarvestHistory: retainHarvestHistoryDuringInspection,
          retainDuelHistoryDuringInspection,
          protectFirstParkedMiniature: protectPublicInteractionUpperH4,
          harvestChoiceActive: harvestPending,
          harvestPoolReadOnly: harvestReadOnlyDuringNegation,
          sourceName: rootActionSource?.name ?? null,
          targetName: rootActionTarget?.name ?? null,
          compactPlayerNamesById: compactPublicPlayerNamesById,
          roomCode: room.code,
          viewerId: room.meId,
          publicSequenceForEvent: (eventId) => publicSequenceForEvent(room.timeline, eventId),
          viewerSeat: me?.seat ?? null,
          resultReadRemainingMs: publicCardDisplayResultReadRemainingMs,
          responseHistoryOwnership: publicDisplayOwnedResponseHistory.map((response) => ({ eventId: response.eventId, cardIds: (response.cardFaces ?? [response.cardFace]).map((card) => card.id) })),
          onInspectCard: (card, trigger) => openCardDetails(card, "public-zone", trigger),
          onJourneyEventParked: reportNextOperationJourneyArrival,
          onJourneyRevealCompleted: markPublicCardJourneyRevealCompleted,
          onJourneyOwnershipChange: reportPublicCardJourneyOwnership,
          onJourneySettled: (settlementEventId) => {
            setActiveDismantleSettlement((current) => current?.eventId === settlementEventId && !current.journeySettled
              ? { ...current, journeySettled: true }
              : current);
            setActiveStealSettlement((current) => current?.eventId === settlementEventId && !current.journeySettled
              ? { ...current, journeySettled: true }
              : current);
          },
        }}
        discardAnnouncement={publicDiscardOwnsAnnouncement && latestPublicDiscardAnnouncement ? {
          announcement: latestPublicDiscardAnnouncement,
          roomCode: room.code,
          viewerId: room.meId,
        } : null}
        interactionAnnouncement={!sharedContributionAction
          && publicH4Owner?.owner === "PublicInteractionAnnouncementLayer"
          && publicInteractionNarration ? {
            narration: publicInteractionNarration,
            roomCode: room.code,
            viewerId: room.meId,
            anchorEventId: fanjianSettlementNarration ? skillEffectSettlementCandidate?.revealEvent.id : null,
            protectFirstParkedMiniature: protectPublicInteractionUpperH4,
            keepCenterAnchorClear: Boolean(fanjianSettlementNarration),
            preferredVerticalMode: fanjianSettlementNarration ? "above" : undefined,
          } : null}
        skillAnnouncement={publicH4Owner?.owner === "PublicSkillEventAnnouncementLayer" && visibleBeautyAnnouncement ? {
          announcement: visibleBeautyAnnouncement,
          roomCode: room.code,
          viewerId: room.meId,
        } : null}
        activityChip={publicActivityStatus.kind !== "none" && !targetCardChoiceMergeActive
          && !(publicActivityStatus.kind === "target-card-choice" && room.pendingTargetCard?.actorId === room.meId)
          && !lustOrderOwnsActivityBand ? {
            status: publicActivityStatus,
            roomId: room.code,
            viewerId: room.meId,
            seatLayoutKey: publicActivitySeatLayoutKey,
            harvestPoolReadOnly: harvestReadOnlyDuringNegation,
            stableLowerCenter: targetCardActivityOwnsPac,
          } : null}
        drawJourney={(() => {
          const candidate = publicDrawJourneyCandidate;
          if (!candidate || !activeEvent || activeEvent.type !== "message" || activeEvent.id !== candidate.eventId
            || activeEvent.publicSequence !== candidate.order
            || candidate.scope.roomCode !== room.code || candidate.scope.viewerId !== room.meId
            || candidate.scope.sessionEpoch !== sessionEpoch
            || candidate.scope.turnEpoch !== room.publicPresentationTurn?.epoch
            || candidate.recipientId === room.meId
            || !cursorPublicH4Fact || currentInteractionFact?.eventId !== candidate.eventId
            || currentInteractionFact.rootEventId !== candidate.rootEventId
            || currentInteractionFact.order !== candidate.order || currentInteractionFact.actorId !== candidate.recipientId
            || currentInteractionFact.category !== "EFFECT_APPLIED"
            || publicInteractionNarration?.eventId !== candidate.eventId
            || publicInteractionNarration.rootEventId !== candidate.rootEventId
            || publicInteractionNarration.publicSequence !== candidate.order
            || publicInteractionNarration.interactionId !== currentInteractionFact.identity.interactionId
            || publicH4Owner?.eventId !== candidate.eventId
            || publicH4Owner.owner !== "PublicInteractionAnnouncementLayer"
              && publicH4Owner.owner !== "PublicCardDisplay") return null;
          const outcome = currentInteractionFact.committedOutcome;
          const drawChanges = outcome?.changes ?? [];
          const drawChange = drawChanges.length === 1 ? drawChanges[0] : null;
          const sourceMatches = candidate.kind === "normal-draw"
            ? currentInteractionFact.effect?.kind === "draw_phase" && outcome?.source.kind === "phase"
              && outcome.source.label === "Draw Phase" && candidate.rootEventId === candidate.eventId
            : currentInteractionFact.effect?.kind === "draw" && currentInteractionFact.effect.label === cardDefinition("DrawTwo").name
              && outcome?.source.kind === "card" && outcome.source.label === cardDefinition("DrawTwo").name
              && activeEvent.finalResult === true && candidate.rootEventId !== candidate.eventId;
          if (!sourceMatches || drawChange?.kind !== "CARD_DRAWN" || drawChange.playerId !== candidate.recipientId
            || drawChange.fromZone !== "DECK" || drawChange.toZone !== "HAND" || drawChange.amount !== candidate.amount
            || currentInteractionFact.affectedPlayerIds.length !== 1
            || currentInteractionFact.affectedPlayerIds[0] !== candidate.recipientId) return null;
          const localActionKind = room.currentAction?.kind ?? "none";
          const higherPriorityStage = localActionKind !== "turn" && localActionKind !== "none"
            || Boolean(rescueDecisionReady || canRespond || triggerResponse || privateDistribution || privateDeckReorder
              || privateDrawVisible || targetPreviewPresentation || opponentInspectionPresentation || expandedOpponentId
              || visibleInfoCard || infoHero || room.pendingTargetCard || targetCardPickerInModal || targetCardChoiceMergeActive
              || groupScopePreview.active || harvestPending || endTurnConfirmationIsCurrent
              || activeJudgementRevealRoute || activeJudgementZoneTransition || activePublicDiscardTransition
              || activePublicHandRevealTransition || activeEquipmentZoneTransition || pendingEquipmentArrivalCardIds.size);
          return higherPriorityStage ? null : { candidate, onCancel: clearPublicDrawJourney };
        })()}
      />
      </PublicStageLayoutProvider>
      {visibleInfoCard && <CardDetailsPreview card={visibleInfoCard} context={infoCardContext} onClose={closeCardDetails} returnFocusTo={cardInfoReturnFocusRef.current} />}
      {infoHero && me && <HeroDetailsPreviewView hero={infoHero} onClose={closeHeroDetails} returnFocusTo={heroInfoReturnFocusRef.current} />}
    </section>
    <footer className="play-command">
    <LocalPlayerDock player={me} hero={localHero} selfTargetable={localDockSelfTargetable} selfTargetSelected={localDockSelfTargetSelected} onSelfTarget={onLocalDockSelfTarget} isGroupPreview={groupScopePreview.affectedPlayerIds.includes(room.meId)} interactionRoles={projectInteractionSeatRoles(clientPresentation, room.meId)} onHeroInfo={openHeroDetails} onInfoCard={(card, trigger) => openCardDetails(card, "public-zone", trigger)} equipmentSelection={localEquipmentSelection} hiddenCardIds={judgementInFlight} equipmentArrivalPendingIds={pendingEquipmentArrivalCardIds} attackResponsePrompt={Boolean(rootAction?.action === "ATTACK" && rootActionCardFace && rootAction.targetId === room.meId && room.currentAction?.kind === "response" && room.currentAction.requirement === "dodge" && room.currentAction.actorId === room.meId && canUseAction(room.currentAction, "respond"))} preserveGuidanceHeight={Boolean(activeAttackHitSettlement || attackHitSettlements.some((proof) => !processedEventIds.has(proof.eventId)) || activeGroupSettlement || clientPresentation.groupSettlements.some((proof) => !processedEventIds.has(proof.eventId)) || activeBumperHarvestSettlement || clientPresentation.bumperHarvestSettlements.some((proof) => !processedEventIds.has(proof.eventId)))}
      heroSkillControl={
        <section className="hero-skills local-hero-skills" data-hero-id={localHero?.id ?? undefined} aria-label="Available hero skills">
          {heroSkillButtons.map((skill) => {
            if (skill.passive) return <div key={skill.name} className="hero-skill-button hero-skill-passive" role="group" aria-label={`${skill.name}, passive skill`}>{skill.name}</div>;
            const turnSkillPreparation = Boolean(skill.retapToExit && room.currentAction?.kind === "turn"
              && ordinaryTurnActionAuthorized("trigger"));
            const immediateSkillCommitBlocked = Boolean(!skill.retapToExit && room.currentAction?.kind === "turn"
              && currentOperationPresentationPending);
            return <button type="button" key={skill.name} className={`hero-skill-button ${skill.active ? "active" : ""}`} aria-label={skill.name} aria-pressed={skill.active} data-precommit-owner={skill.retapToExit ? skill.name : undefined} data-next-operation-commit-block-reason={immediateSkillCommitBlocked ? activeSkillCommitGate.reason : undefined} title={skill.active && skill.retapToExit ? `${skill.description} Tap again to cancel this selection.` : skill.description} disabled={!skill.enabled || (busy && !(skill.name === "Deflection" && canActivateDaqiaoDeflectionDuringTimerStart)) || (presentationBusy && !responseDecisionReady && !skill.active && !turnSkillPreparation && !(skill.name === "Deflection" && canActivateDaqiaoDeflection)) || immediateSkillCommitBlocked} onClick={() => skill.onClick?.()}>
              {me?.hero === "diao-chan" && skill.name === "Beauty Outshining the Moon"
                ? <>
                  <span className="diao-chan-beauty-label diao-chan-beauty-label-wide">Beauty Outshining{"\n"}the Moon</span>
                  <span className="diao-chan-beauty-label diao-chan-beauty-label-compact">Beauty{"\n"}Outshining the Moon</span>
                </>
                : skill.name}
            </button>;
          })}
        </section>
      } guidance={
        <ConsoleGuidance
          decisionKind={consoleDecision.kind}
          controlsVisible={consoleDecision.controlsVisible}
          decisionCoherent={consoleDecision.coherent}
          primaryLabel={consoleDecision.primary?.label ?? null}
          primaryEnabled={Boolean(consoleDecision.primary?.enabled)}
          selectionCount={consoleDecision.selectionCount}
          localCancelVisible={consoleDecision.localCancel.visible}
          authoritativeDeclineAvailable={Boolean(consoleDecision.authoritativeDecline)}
          sharedNegationWindow={sharedNegationWindow}
          responsePresentationReady={responsePresentationReady}
          responseDecisionReady={responseDecisionReady}
          presentationBusy={presentationBusy}
          presentationBusyCauses={presentationBusyCauses}
          ordinaryTurnPlayAuthorized={ordinaryTurnPlayAuthorized}
          activeEventTimerEventId={activeEventTimerEventId}
          activeEventTimerKind={activeEventTimerKind}
          activeEquipmentJourneyClaimId={activeEquipmentJourneyClaimId}
          activeSkillSelectionBusy={activeSkillSelectionBusy}
          networkBusy={busy}
          nextOperationCommitBlockReason={nextOperationCommitBlockReason ?? null}
          pendingObligationCount={currentOperationPresentationPending ? currentTurnPacingGate.pendingObligationCount : undefined}
          lustLocalSelectionActive={lustLocalSelectionActive}
          localTargetNotice={activeLocalPlayTargetNotice ? activeLocalPlayTargetNotice.stale ? "stale" : "rejected" : undefined}
          statusVisible={!combinedChoiceTriggerOption && !borrowedSwordContinuationConsole && !lustLocalSelectionActive && !privateNegationAcknowledgement && !localWaitAlreadyPublic && !(publicActivityStatus.kind === "none" && !consoleIsDecisionActor) && !(consoleIsDecisionActor && room.currentAction?.kind === "trigger")}
          statusCopy={{ message: consoleCopyPresentation.statusText, segments: consoleCopyPresentation.statusSegments }}
          instructionVisible={!combinedChoiceTriggerOption}
          instructionCopy={{ message: consoleCopyPresentation.displayInstruction, segments: consoleCopyPresentation.instructionSegments }}
          showLustOrder={Boolean(lustTargetOrder)}
          lustCopy={consoleCopyPresentation.lustCopy ?? null}
          daqiaoDeflectionSelectionActive={daqiaoDeflectionSelectionActive}
          daqiaoDeflectionCardCount={daqiaoDeflectionCardCount}
          daqiaoDeflectionTargetCount={daqiaoDeflectionTargetCount}
          showSelectionSummary={Boolean(!negationResponseGuidance && consoleDecision.selectionSummary)}
          selectionSummary={consoleDecision.selectionSummary ?? null}
          systemMenu={<GameSystemMenu key={room.code + ":" + room.meId + ":" + sessionEpoch} onLeave={onLeave} messages={gameHistory.rows} historyMode={gameHistory.mode} historyGap={gameHistory.gap} historyEvicted={gameHistory.evicted} historyScopeKey={room.code + ":" + room.meId + ":" + sessionEpoch} messagesCollapsed={messagesCollapsed} onToggleMessages={() => setMessagesCollapsed((collapsed) => !collapsed)} onDownloadServerDiagnostics={onDownloadServerDiagnostics} />}
          invalidResponse={invalidResponseState}
        />
      }>
        {(() => {
            const multiSelectMode = room.phase === "discard" || Boolean(activeSkillSelection || serpentMode || responseSelectionMax > 1 || triggerSelectionMax > 1 || stauchnessChoiceActive);
            const responseSelectionLimit = triggerResponse && triggerSelectionUsesCards ? triggerSelection.max : responseSelectionUsesCards ? responseSelection.max : 2;
            const toggleHandCard = (item: Card) => {
              const discardSelectionAuthorized = Boolean(discardContext);
              const ordinarySelectionAuthorized = serpentMode
                ? ordinaryTurnActionAuthorized("serpent_spear_attack")
                : ordinaryTurnPlayAuthorized;
              const activeSkillSelectionAuthorized = Boolean(activeSkillSelection && ordinaryTurnActionAuthorized("trigger"));
              if (!(discardSelectionAuthorized || ordinarySelectionAuthorized || activeSkillSelectionAuthorized || responseCardSelectionReady || rescueDecisionReady)) return;
              setLocalPlayTargetNotice(null);
              setInspectOnlyHandCardId("");
              if (infoCard && infoCardContext === "private-hand") closeCardDetails(false);
              const costSelection = serpentMode || canRespond && responseSelectionUsesCards && responseSelectionMax > 1 || triggerResponse && triggerSelectionUsesCards && triggerSelectionMax > 1;
              if (room.phase === "discard") toggleDiscardCard(item.id);
              else if (stauchnessChoiceActive) {
                const key = stauchnessEligibleKeyByCardId.get(item.id);
                if (key && triggerChoice === "discard_two") {
                  setTriggerSelectedKeys((keys) => toggleHandChoiceKey(keys, key, stauchnessEligibleHandKeys, triggerChoiceHandCount));
                }
              }
              else if (activeSkillSelection) toggleActiveSkillCardSelection(item.id);
              else if (costSelection) setSerpentSelected((ids) => ids.includes(item.id) ? ids.filter((id) => id !== item.id) : ids.length < responseSelectionLimit ? [...ids, item.id] : ids);
              else { setSelected((id) => id === item.id ? "" : item.id); setTarget(""); }
              targetCardDraft.clearIndex();
            };
            const renderHandCard = (item: Card, index: number): LocalHandCardViewModel => {
              const costSelection = serpentMode || canRespond && responseSelectionUsesCards && responseSelectionMax > 1 || triggerResponse && triggerSelectionUsesCards && triggerSelectionMax > 1;
              const stauchnessKey = stauchnessEligibleKeyByCardId.get(item.id);
              const stauchnessCardSelected = Boolean(stauchnessKey && stauchnessSelectedKeys.includes(stauchnessKey));
              const stauchnessCardDisabled = stauchnessChoiceActive && (triggerChoice !== "discard_two" || !stauchnessKey
                || !stauchnessCardSelected && stauchnessSelectedKeys.length >= triggerChoiceHandCount);
              const selectedCardIds = room.phase === "discard" ? discardSelected : stauchnessChoiceActive ? stauchnessSelectedCardIds : activeSkillSelection ? activeSkillSelectedCardIds : costSelection ? serpentSelected : selected ? [selected] : [];
              const isSelected = selectedCardIds.includes(item.id);
              const singleSelected = !multiSelectMode && isSelected;
              const multiSelected = multiSelectMode && isSelected;
              const multiSelectionOrder = multiSelected ? selectedCardIds.indexOf(item.id) : -1;
              const ordinarySelectionAuthorized = serpentMode
                ? ordinaryTurnActionAuthorized("serpent_spear_attack")
                : ordinaryTurnPlayAuthorized;
              const activeSkillSelectionAuthorized = Boolean(activeSkillSelection && ordinaryTurnActionAuthorized("trigger"));
              const discardSelectionAuthorized = Boolean(discardContext);
              const maySelect = discardSelectionAuthorized || ordinarySelectionAuthorized || activeSkillSelectionAuthorized || responseCardSelectionReady || rescueDecisionReady;
              const skillModeCardDisabled = Boolean(activeSkillTargetSelection || wushengMode && !wushengEligibleCardIds.has(item.id) || longdanMode && !longdanEligibleCardIds.has(item.id) || activeSkillSelection && !activeSkillSelection.eligibleCardIds.includes(item.id));
              const discardCardDisabled = Boolean(discardContext && !isSelected && discardSelected.length >= discardContext.required);
              const cardActionDisabled = !maySelect || skillModeCardDisabled || responseCardDisabled(item) || stauchnessCardDisabled || discardCardDisabled;
              const inspectionAvailable = (room.status === "playing" || room.status === "finished") && cardActionDisabled && !isSelected;
              const inspectFocused = inspectionAvailable && inspectOnlyHandCardId === item.id;
              const actionDetailsSelected = selectedHandDetailsCard?.id === item.id;
              const detailsSelected = !multiSelectMode && actionDetailsSelected;
              const inspectionDetailsSelected = inspectFocused && !actionDetailsSelected;
              const detailsCard = actionDetailsSelected ? selectedHandDetailsCard : inspectionDetailsSelected ? item : null;
              const skillModeEligible = wushengMode && wushengEligibleCardIds.has(item.id) || longdanMode && longdanEligibleCardIds.has(item.id) || activeSkillSelection?.eligibleCardIds.includes(item.id) === true;
              return {
                item,
                selected: isSelected,
                singleSelected,
                multiSelected,
                detailsSelected,
                inspectFocused,
                cardActionDisabled,
                skillModeEligible,
                inspectionAvailable,
                inspectionDetailsSelected,
                detailsCard,
                marginLeft: index === 0 ? 0 : `${handCardLayout.step - handCardLayout.cardWidth}px`,
                ...(multiSelected ? { zIndex: 100 + Math.max(0, selectedCardIds.length - multiSelectionOrder) } : {}),
                onSelect: () => { if (!cardActionDisabled) toggleHandCard(item); },
                onInspectionToggle: () => {
                  if (inspectFocused) {
                    setInspectOnlyHandCardId("");
                    if (infoCardContext === "private-hand") closeCardDetails(false);
                  } else setInspectOnlyHandCardId(item.id);
                },
                onDetails: (trigger) => { if (detailsCard) openCardDetails(detailsCard, "private-hand", trigger); },
              };
            };
            const pendingPrivateCards = pendingPrivateHandCardIds(room.meId, room.myHand, privateHandEventsAtClock(privateHandEvents, readPrivateProofClock), {
              now: privateTransferClockTime(readPrivateProofClock, room.serverNow ?? Date.now()),
              seenTransferIds: readSeenPrivateHandTransfers(room.code, room.meId, sessionInstance),
              initialDealOnly: knownHandCards.current?.baseline.playerId !== room.meId,
            });
            const handCardsInDock = selectPrivateHandDockCards({
              hand: room.myHand,
              pendingCardIds: pendingPrivateCards,
              genericReceipts: privateDrawArrivals,
              normalDrawCardIds: normalDrawPrivateCardIds(normalDrawProofCurrent ? normalDrawPresentation : null, room.code, room.meId,
                privatePresentationNow(readPrivateProofClock), UI_TIMING.privateDraw),
            });
            return <LocalHandView
              viewerId={room.meId}
              fiveSeatPhoneAttackMode={fiveSeatPhoneAttackMode}
              rainingArrowsHasHandDodgeProvider={rainingArrowsHasHandDodgeProvider}
              railRef={handRailRef}
              onRailScroll={(rail) => { handViewportSnapshotRef.current = captureHandViewportSnapshot(rail, room.meId); }}
              layout={handCardLayout}
              overflows={handOverflows}
              centerSingleCard={handCardsInDock.length === 1}
              cards={handCardsInDock.map(renderHandCard)}
            />;
          })()}
      <div className="turn-controls" data-console-surface="local-operation" data-ordinary-play-target-selection={ordinaryPlayTargetSelection ? "true" : undefined} data-skip-visible={consoleDecline?.label === "Skip" ? "true" : undefined} aria-label="Local operation console">
        <ConsoleActionExtras
          inlineChoices={consoleInlineChoiceControls}
          triggerOptions={consoleTriggerExtraControls}
          responseOptions={consoleResponseExtraControls}
          serpentSpear={consoleSerpentSpearControl}
        />
        <ConsoleActionSlots
          borrowedSwordCancel={consoleActionSlotControls.borrowedSwordCancel}
          targetCardPickerClear={consoleActionSlotControls.targetCardPickerClear}
          triggerTargetCancel={consoleActionSlotControls.triggerTargetCancel}
          activeSkillCancel={consoleActionSlotControls.activeSkillCancel}
          ordinaryTargetCancel={consoleActionSlotControls.ordinaryTargetCancel}
          sharedDyingPeach={consoleActionSlotControls.sharedDyingPeach}
          rescuePeach={consoleActionSlotControls.rescuePeach}
          firstAid={consoleActionSlotControls.firstAid}
          borrowedSwordTarget={consoleActionSlotControls.borrowedSwordTarget}
          targetCardPicker={consoleActionSlotControls.targetCardPicker}
          triggerCards={consoleActionSlotControls.triggerCards}
          triggerTarget={consoleActionSlotControls.triggerTarget}
          activeSkill={consoleActionSlotControls.activeSkill}
          response={consoleActionSlotControls.response}
          discard={consoleActionSlotControls.discard}
          ordinaryTurn={consoleActionSlotControls.ordinaryTurn}
          rescueDecline={consoleActionSlotControls.rescueDecline}
          triggerDecline={consoleActionSlotControls.triggerDecline}
          responseDecline={consoleActionSlotControls.responseDecline}
          endTurnRef={endTurnConfirmationButtonRef}
          endTurn={consoleActionSlotControls.endTurn}
        />
      </div>
      </LocalPlayerDock>
    </footer>
  </main>;
}
