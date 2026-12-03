"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Card } from "../../../game/model";
import { publicH4CardFaceReference } from "../../../game/public-h4-copy";
import type { CardRect, CompactPublicPlayerNames, JourneyCard, JourneyState, PublicCardDisplayAction } from "./contracts";
import { cardRectsMatch, MOVE_DURATION_MS, REVEAL_CARD, STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS } from "./journey-utils";
import { recordAttackDodgeUxTrace } from "../../attack-dodge-ux-trace";
import type { PublicCardJourneyServices } from "./runtime-contract";


type AttackDodgeJourneyLifecycle = {
  phase: "reveal" | "move" | "parked";
  revealStartedAtMs: number | null;
  revealStartedAtIso: string | null;
  revealElapsedMs: number;
  revealRemainingMs: number;
};


const attackDodgeJourneyLifecycles = new Map<string, AttackDodgeJourneyLifecycle>();

const MAX_RETAINED_ATTACK_DODGE_JOURNEYS = 256;

export function presentationNarrationForCommittedCopy<T extends { headline: string }>(
  narration: T | null | undefined,
  committedMessage: string,
  negationNarration: unknown,
): T | undefined {
  return negationNarration || !narration || committedMessage !== narration.headline ? undefined : narration;
}


function attackDodgeJourneyLifecycleKey(roomCode: string, rootEventId: string, scopeKey: string, eventId: string) {
  return `${roomCode}|${rootEventId}|${scopeKey}|${eventId}`;
}


function rememberAttackDodgeJourneyLifecycle(key: string, lifecycle: AttackDodgeJourneyLifecycle) {
  attackDodgeJourneyLifecycles.delete(key);
  attackDodgeJourneyLifecycles.set(key, lifecycle);
  while (attackDodgeJourneyLifecycles.size > MAX_RETAINED_ATTACK_DODGE_JOURNEYS) {
    const oldestKey = attackDodgeJourneyLifecycles.keys().next().value;
    if (!oldestKey) break;
    attackDodgeJourneyLifecycles.delete(oldestKey);
  }
}


function journeyGeometryMatches(left: JourneyState, right: JourneyState) {
  return left.scopeKey === right.scopeKey
    && cardRectsMatch(left.center, right.center)
    && left.cards.length === right.cards.length
    && left.cards.every((card, index) => {
      const other = right.cards[index];
      return card.eventId === other.eventId
        && card.phase === other.phase
        && cardRectsMatch(card.rect, other.rect)
        && cardRectsMatch(card.target, other.target);
    });
}


function withFirstQueuedAttackDodgeReveal(cards: JourneyCard[], center: CardRect): JourneyCard[] {
  if (cards.some((card) => card.phase === "reveal" || card.phase === "move")) return cards;
  const firstQueuedIndex = cards.findIndex((card) => card.phase === "queued");
  if (firstQueuedIndex < 0) return cards;
  return cards.map((card, index) => index === firstQueuedIndex
    ? {
      ...card,
      phase: "reveal" as const,
      rect: center,
      revealStartedAtMs: null,
      revealStartedAtIso: null,
      revealElapsedMs: 0,
      revealRemainingMs: STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
    }
    : card);
}


export function AttackDodgeCardJourney({
  services,
  action,
  enabled,
  sourceName,
  targetName,
  compactPlayerNamesById,
  roomCode,
  viewerId,
  publicSequenceForEvent,
  onInspectCard,
  onJourneyEventParked,
}: {
  services: PublicCardJourneyServices;
  action: PublicCardDisplayAction;
  enabled: boolean;
  sourceName: string | null;
  targetName: string | null;
  compactPlayerNamesById: CompactPublicPlayerNames;
  roomCode: string;
  viewerId: string;
  publicSequenceForEvent?: (eventId: string) => number | undefined;
  onInspectCard?: (card: Card, trigger: HTMLButtonElement) => void;
  onJourneyEventParked?: (eventId: string) => void;
}) {
  const {
    PublicCardAnnouncement,
    PublicJourneyCard,
    actorParkedCard,
    battlefieldCenterCard,
    battlefieldPublicEffectFrame,
    battlefieldPublicEffectFrameCard,
    directParkPublicJourneyOnPhone,
    hasPaintedLargePublicCard,
    isKirinBowPublicEffectFrame,
    publicAnnouncementGeometryKey,
    publicCardAnnouncementCopy,
    publicCardAnnouncementCopyKey,
    publicCardAnnouncementLifecycleStage,
    publicCardAnnouncementPlacementKey,
    publicCardCommittedFactCopy,
    publicStageCoordinateSpaceForTable,
    publicStageRectToTableLocal,
  } = services;
  const scopeKey = action.motion?.scopeKey ?? action.rootEventId;
  const [journey, setJourney] = useState<JourneyState>({ scopeKey: "", viewerId: "", cards: [], center: null, suppressTransitions: false, layoutPending: false });
  const journeyRef = useRef(journey);
  const actionRef = useRef(action);
  const sourceNameRef = useRef(sourceName);
  const mountedRef = useRef(false);
  const enabledRef = useRef(enabled);
  const documentVisibleRef = useRef(true);
  const parkedNotifiedEventIdsRef = useRef(new Set<string>());
  const traceSignaturesRef = useRef(new Map<string, string>());
  const [documentVisible, setDocumentVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  const hasAttackDodgeMotion = action.motion?.type === "attack-dodge";
  const attackDodgeMotion = action.motion?.type === "attack-dodge" ? action.motion : null;
  const eventSignature = `${action.rootEventId}|${action.response?.eventId ?? ""}|${action.deflection?.eventId ?? ""}|${attackDodgeMotion?.rootFresh ? "new-root" : "parked-root"}|${attackDodgeMotion?.responseFresh ? "new-response" : "parked-response"}|${attackDodgeMotion?.deflectionFresh ? "new-deflection" : "parked-deflection"}`;
  const latestResponse = action.response ?? null;
  const latestDeflection = action.deflection ?? null;
  const publicEffectFrameOwnsAnnouncementAnchor = Boolean(action.publicCardEffectFrame
    && [action.rootEventId, action.response?.eventId].includes(action.publicCardEffectFrame.eventId));
  const activeJourneyCard = journey.cards.find((card) => card.phase === "reveal")
    ?? [...journey.cards].reverse().find((card) => card.phase === "move")
    ?? [...journey.cards].reverse().find((card) => card.phase !== "queued")
    ?? null;
  const activeCard = activeJourneyCard?.cardFace ?? latestResponse?.cardFace ?? latestDeflection?.cardFace ?? action.cardFace ?? null;
  const activeEventId = activeJourneyCard?.eventId ?? latestResponse?.eventId ?? latestDeflection?.eventId ?? action.rootEventId;
  const activeActorId = activeJourneyCard?.actorId ?? latestResponse?.actorId ?? latestDeflection?.actorId ?? action.sourceId;
  const activeNotice = activeJourneyCard?.ariaLabel ?? latestResponse?.ariaLabel ?? latestDeflection?.publicNotice ?? action.publicNotice ?? action.ariaLabel;
  const activePhase = activeJourneyCard?.phase ?? null;
  const activeActorName = activeJourneyCard?.actorName ?? latestResponse?.actorName ?? latestDeflection?.actorName ?? sourceName;
  const activeRevealStartedAtMs = activeJourneyCard?.revealStartedAtMs ?? null;
  const activeRevealRemainingMs = activeJourneyCard?.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS;
  const settledOutcomeMessage = activeJourneyCard?.phase === "parked"
    && activeJourneyCard.eventId === action.response?.eventId
    ? action.settlement?.publicOutcomeMessage : undefined;
  const publicNarration = settledOutcomeMessage && action.publicInteractionNarration
    ? { ...action.publicInteractionNarration, headline: settledOutcomeMessage,
      compactHeadline: settledOutcomeMessage, accessibleLabel: settledOutcomeMessage }
    : action.publicInteractionNarration;
  const announcementAction = publicNarration ? { ...action, publicInteractionNarration: publicNarration } : action;
  const announcementCopy = publicCardAnnouncementCopy(announcementAction, activeNotice, activeActorName, activeActorId, sourceName, targetName, compactPlayerNamesById, activeEventId);
  const committedFactCopy = publicCardCommittedFactCopy(announcementAction, announcementCopy);
  const negationNarration = action.publicNegationNarration;
  const presentationNarration = presentationNarrationForCommittedCopy(publicNarration, committedFactCopy.message, negationNarration);
  const announcementEventId = negationNarration?.eventId ?? action.publicInteractionNarration?.eventId ?? activeEventId;
  const resolvedResponseCopy = committedFactCopy.responseEventId === announcementEventId
    && action.response?.eventId === announcementEventId && action.settlement?.eventId === announcementEventId
    && action.settlement.outcome === "ATTACK_BLOCKED_BY_DODGE" && !action.settlement.exiting
    && activeEventId === announcementEventId && activeActorId === action.response.actorId
    ? {
      eventId: announcementEventId,
      message: committedFactCopy.message,
      segments: committedFactCopy.segments,
      compactMessage: committedFactCopy.compactMessage,
      accessibleLabel: committedFactCopy.accessibleLabel,
    }
    : undefined;
  const responseCopyEvidence = action.motion?.type === "attack-dodge" ? {
    selectedEventId: activeEventId ?? null,
    responseEventId: action.response?.eventId ?? null,
    settlementEventId: action.settlement?.eventId ?? null,
    counterReadEventId: null,
    actorMatches: action.response ? activeActorId === action.response.actorId : false,
    facePresent: Boolean(action.response?.cardFace?.id),
    faceKindMatches: action.response?.cardFace?.kind === "Dodge",
    faceValid: Boolean(action.response?.cardFace && publicH4CardFaceReference(action.response.cardFace)),
    formatterBranch: committedFactCopy.responseEventId ? "attack-dodge-exact" as const : "fallback" as const,
    markerMatches: Boolean(committedFactCopy.responseEventId && committedFactCopy.responseEventId === announcementEventId),
  } : undefined;
  const announcementPhaseNotice = action.settlement || action.publicInteractionNarration || negationNarration ? undefined : action.phaseNotice;
  const announcement = committedFactCopy.message;
  const compactAnnouncement = committedFactCopy.compactMessage;

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useLayoutEffect(() => {
    actionRef.current = action;
    sourceNameRef.current = sourceName;
  }, [action, sourceName]);

  useLayoutEffect(() => {
    journeyRef.current = journey;
  }, [journey]);

  useLayoutEffect(() => {
    enabledRef.current = enabled;
    documentVisibleRef.current = documentVisible;
  }, [enabled, documentVisible]);

  useEffect(() => {
    const updateVisibility = () => setDocumentVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", updateVisibility);
    updateVisibility();
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useLayoutEffect(() => {
    const currentAction = actionRef.current;
    const currentSourceName = sourceNameRef.current;
    const motion = currentAction.motion?.type === "attack-dodge" ? currentAction.motion : null;
    if (!enabled || !motion) return;
    const publicFrameJourneyEventIds = [currentAction.rootEventId, currentAction.response?.eventId].filter(Boolean);
    const currentPublicFrame = currentAction.publicCardEffectFrame && publicFrameJourneyEventIds.includes(currentAction.publicCardEffectFrame.eventId)
      ? currentAction.publicCardEffectFrame : undefined;
    const center = currentPublicFrame
      ? battlefieldPublicEffectFrameCard(currentPublicFrame)
      : battlefieldCenterCard(REVEAL_CARD);
    const previousState = journeyRef.current;
    const sameInteraction = previousState.scopeKey === scopeKey;
    const pendingRevealCenter = center ?? (sameInteraction ? previousState.center : null);
    if (!pendingRevealCenter) return;
    const centerPlacementUnavailable = center === null && currentAction.cardFace !== undefined;
    const viewerChanged = sameInteraction && previousState.viewerId !== viewerId;
    const previous = sameInteraction ? previousState.cards : [];
    const root = currentAction.cardFace && currentSourceName ? [{
      eventId: currentAction.rootEventId,
      actorId: currentAction.physicalActorId ?? currentAction.sourceId,
      actorName: currentAction.physicalActorName ?? currentSourceName,
      cardFace: currentAction.cardFace,
      ariaLabel: currentAction.ariaLabel,
      semanticLabel: undefined,
      role: "root" as const,
      reveal: motion.rootFresh,
    }] : [];
    const response = currentAction.response?.cardFace ? [{
      eventId: currentAction.response.eventId,
      actorId: currentAction.response.actorId,
      actorName: currentAction.response.actorName,
      cardFace: currentAction.response.cardFace,
      ariaLabel: currentAction.response.ariaLabel,
      semanticLabel: currentAction.response.semanticLabel,
      role: "response" as const,
      reveal: motion.responseFresh,
    }] : [];
    const deflection = currentAction.deflection ? [{
      eventId: currentAction.deflection.eventId,
      actorId: currentAction.deflection.actorId,
      actorName: currentAction.deflection.actorName,
      cardFace: currentAction.deflection.cardFace,
      ariaLabel: currentAction.deflection.ariaLabel,
      semanticLabel: "DEFLECTION",
      role: "deflection" as const,
      reveal: motion.deflectionFresh,
    }] : [];
    const incoming = [...root, ...response, ...deflection];
    const priorEventIds = new Set(previous.map((card) => card.eventId));
    const newCommittedResponses = incoming.filter((candidate) => candidate.role !== "root"
      && candidate.reveal && !priorEventIds.has(candidate.eventId));
    const latestNewResponseEventId = newCommittedResponses.at(-1)?.eventId ?? null;
    const newestFreshEventId = [...incoming].reverse().find((candidate) => candidate.reveal)?.eventId ?? null;
    const nextCards = incoming.map((candidate) => {
      const prior = previous.find((card) => card.eventId === candidate.eventId);
      const target = actorParkedCard(candidate.actorId);
      const parkedTarget = target ?? center ?? pendingRevealCenter;
      if (prior) {
        if (viewerChanged) {
          const phase = prior.phase === "move" ? "parked" as const : prior.phase;
          return {
            ...prior,
            actorId: candidate.actorId,
            actorName: candidate.actorName,
            cardFace: candidate.cardFace,
            ariaLabel: candidate.ariaLabel,
            semanticLabel: candidate.semanticLabel,
            phase,
            target: parkedTarget,
            parkingTargetViewerId: target ? viewerId : prior.parkingTargetViewerId,
            rect: phase === "parked" ? parkedTarget : phase === "reveal" ? center ?? prior.rect : prior.rect,
            moveStartedAtMs: null,
            layoutPending: centerPlacementUnavailable && phase === "reveal" || phase === "parked" && !target,
            layoutChangeReason: "viewer-switch",
          };
        }
        if (latestNewResponseEventId && prior.eventId !== latestNewResponseEventId && prior.phase === "reveal") {
          const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const elapsed = prior.revealStartedAtMs == null ? 0 : Math.max(0, performance.now() - prior.revealStartedAtMs);
          const directPark = directParkPublicJourneyOnPhone(currentAction, prior.role, Boolean(target));
          rememberAttackDodgeJourneyLifecycle(
            attackDodgeJourneyLifecycleKey(roomCode, currentAction.rootEventId, scopeKey, prior.eventId),
            {
              phase: !target || reducedMotion || directPark ? "parked" : "move",
              revealStartedAtMs: null,
              revealStartedAtIso: prior.revealStartedAtIso ?? null,
              revealElapsedMs: (prior.revealElapsedMs ?? 0) + elapsed,
              revealRemainingMs: 0,
            },
          );
          return {
            ...prior,
            actorId: candidate.actorId,
            actorName: candidate.actorName,
            cardFace: candidate.cardFace,
            ariaLabel: candidate.ariaLabel,
            semanticLabel: candidate.semanticLabel,
            phase: !target || reducedMotion || directPark ? "parked" as const : "move" as const,
            target: parkedTarget,
            parkingTargetViewerId: target ? viewerId : prior.parkingTargetViewerId,
            rect: parkedTarget,
            revealStartedAtMs: null,
            revealElapsedMs: (prior.revealElapsedMs ?? 0) + elapsed,
            revealRemainingMs: 0,
            moveStartedAtMs: !target || reducedMotion || directPark ? null : performance.now(),
            layoutPending: !target,
            awaitingParkingTarget: false,
            layoutChangeReason: !target ? "author-parking-unavailable-awaiting-remeasure"
              : directPark ? "interrupted-response-direct-phone-parking"
                : reducedMotion ? "interrupted-response-reduced-motion" : "interrupted-by-new-committed-response",
          };
        }
        return {
          ...prior,
          actorId: candidate.actorId,
          actorName: candidate.actorName,
          cardFace: candidate.cardFace,
          ariaLabel: candidate.ariaLabel,
          semanticLabel: candidate.semanticLabel,
          target: parkedTarget,
          parkingTargetViewerId: target ? viewerId : prior.parkingTargetViewerId,
          rect: prior.phase === "parked" ? parkedTarget : prior.phase === "reveal" ? center ?? prior.rect : prior.rect,
          layoutPending: prior.phase === "parked" && !target,
        };
      }
      const selectedForCenter = newestFreshEventId === candidate.eventId;
      const showCenterReveal = candidate.reveal && selectedForCenter;
      const lifecycleKey = attackDodgeJourneyLifecycleKey(roomCode, currentAction.rootEventId, scopeKey, candidate.eventId);
      const retained = showCenterReveal ? attackDodgeJourneyLifecycles.get(lifecycleKey) : undefined;
      const retainedReveal = retained?.phase === "reveal";
      const awaitingParkingTarget = showCenterReveal && (!retained || retainedReveal) && !target;
      const phase: JourneyCard["phase"] = retainedReveal
        ? selectedForCenter || !latestNewResponseEventId ? "reveal" : "parked"
        : retained?.phase === "parked" || retained?.phase === "move"
          ? "parked"
          : showCenterReveal && selectedForCenter ? "reveal" : "parked";
      if (retained?.phase === "move") {
        rememberAttackDodgeJourneyLifecycle(lifecycleKey, { ...retained, phase: "parked", revealStartedAtMs: null, revealRemainingMs: 0 });
      }
      const next: JourneyCard = {
        eventId: candidate.eventId,
        actorId: candidate.actorId,
        actorName: candidate.actorName,
        cardFace: candidate.cardFace,
        ariaLabel: candidate.ariaLabel,
        semanticLabel: candidate.semanticLabel,
        role: candidate.role,
        phase,
        rect: phase === "reveal" ? center ?? pendingRevealCenter : parkedTarget,
        target: parkedTarget,
        parkingTargetViewerId: target ? viewerId : undefined,
        revealStartedAtMs: retainedReveal ? retained.revealStartedAtMs : retained?.revealStartedAtMs ?? null,
        revealStartedAtIso: retained?.revealStartedAtIso ?? null,
        revealElapsedMs: retained?.revealElapsedMs ?? 0,
        revealRemainingMs: retained?.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
        moveStartedAtMs: null,
        awaitingParkingTarget: awaitingParkingTarget || undefined,
        layoutPending: centerPlacementUnavailable && phase === "reveal"
          || awaitingParkingTarget || phase === "parked" && !target,
        layoutChangeReason: phase === "reveal"
          ? awaitingParkingTarget ? "public-event-committed-awaiting-author-parking-anchor" : "public-event-committed"
          : latestNewResponseEventId && candidate.role !== "root"
            ? "superseded-by-newer-committed-response"
            : retained ? "public-event-restored" : "historical-card-restored",
      };
      return next;
    });
    const presentEventIds = new Set(nextCards.map((card) => card.eventId));
    for (const previouslyProvenCard of previous) {
      if (presentEventIds.has(previouslyProvenCard.eventId)) continue;
      const measuredTarget = actorParkedCard(previouslyProvenCard.actorId);
      const target = measuredTarget ?? previouslyProvenCard.target;
      if (latestNewResponseEventId && previouslyProvenCard.phase === "reveal") {
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const elapsed = previouslyProvenCard.revealStartedAtMs == null ? 0 : Math.max(0, performance.now() - previouslyProvenCard.revealStartedAtMs);
        const directPark = directParkPublicJourneyOnPhone(currentAction, previouslyProvenCard.role, Boolean(measuredTarget));
        rememberAttackDodgeJourneyLifecycle(
          attackDodgeJourneyLifecycleKey(roomCode, currentAction.rootEventId, scopeKey, previouslyProvenCard.eventId),
          {
            phase: !measuredTarget || reducedMotion || directPark ? "parked" : "move",
            revealStartedAtMs: null,
            revealStartedAtIso: previouslyProvenCard.revealStartedAtIso ?? null,
            revealElapsedMs: (previouslyProvenCard.revealElapsedMs ?? 0) + elapsed,
            revealRemainingMs: 0,
          },
        );
        nextCards.push({
          ...previouslyProvenCard,
          phase: !measuredTarget || reducedMotion || directPark ? "parked" : "move",
          target,
          rect: target,
          revealStartedAtMs: null,
          revealElapsedMs: (previouslyProvenCard.revealElapsedMs ?? 0) + elapsed,
          revealRemainingMs: 0,
          moveStartedAtMs: !measuredTarget || reducedMotion || directPark ? null : performance.now(),
          layoutPending: !measuredTarget,
          layoutChangeReason: !measuredTarget ? "author-parking-unavailable-awaiting-remeasure"
            : directPark ? "interrupted-response-direct-phone-parking"
              : reducedMotion ? "interrupted-response-reduced-motion" : "interrupted-by-new-committed-response",
        });
      } else {
        nextCards.push({
          ...previouslyProvenCard,
          target,
          rect: previouslyProvenCard.phase === "parked" ? target : previouslyProvenCard.rect,
          layoutPending: previouslyProvenCard.phase === "parked" && !measuredTarget,
        });
      }
    }
    const roleOrder: Record<JourneyCard["role"], number> = { root: 0, response: 1, deflection: 2 };
    nextCards.sort((left, right) => roleOrder[left.role] - roleOrder[right.role]);
    const framePlacementUnavailable = centerPlacementUnavailable
      && nextCards.some((card) => card.phase === "reveal");
    const presentationCards = framePlacementUnavailable
      ? nextCards.map((card) => card.phase === "reveal"
        ? { ...card, layoutPending: true, layoutChangeReason: "fixed-public-bands-awaiting-safe-geometry" }
        : card)
      : nextCards;
    const layoutPending = framePlacementUnavailable || presentationCards.some((card) => card.layoutPending);
    const nextState: JourneyState = {
      scopeKey,
      viewerId,
      cards: presentationCards,
      center: center ?? (framePlacementUnavailable ? pendingRevealCenter : center),
      suppressTransitions: viewerChanged || previousState.suppressTransitions || previousState.layoutPending || layoutPending,
      layoutPending,
      framePlacementUnavailable,
    };
    journeyRef.current = nextState;
    setJourney(nextState);
  }, [enabled, scopeKey, eventSignature, viewerId]);

  useEffect(() => {
    if (!enabled || !documentVisible || journey.layoutPending || journey.scopeKey !== scopeKey
      || activeJourneyCard?.awaitingParkingTarget
      || journey.framePlacementUnavailable || !activeJourneyCard || activePhase !== "reveal" || activeRevealStartedAtMs !== null) return;
    let firstFrame = 0;
    let secondFrame = 0;
    const tryMarkFirstPaint = () => {
      if (!enabledRef.current || !documentVisibleRef.current || document.visibilityState !== "visible") return;
      if (!hasPaintedLargePublicCard(activeJourneyCard.eventId, REVEAL_CARD)) {
        firstFrame = window.requestAnimationFrame(tryMarkFirstPaint);
        return;
      }
      const startedAtMs = performance.now();
      const startedAtIso = new Date().toISOString();
      rememberAttackDodgeJourneyLifecycle(
        attackDodgeJourneyLifecycleKey(roomCode, action.rootEventId, scopeKey, activeJourneyCard.eventId),
        {
          phase: "reveal",
          revealStartedAtMs: startedAtMs,
          revealStartedAtIso: activeJourneyCard.revealStartedAtIso ?? startedAtIso,
          revealElapsedMs: activeJourneyCard.revealElapsedMs ?? 0,
          revealRemainingMs: activeJourneyCard.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
        },
      );
      setJourney((current) => {
        const card = current.cards.find((candidate) => candidate.eventId === activeJourneyCard.eventId);
        if (current.scopeKey !== scopeKey || !card || card.phase !== "reveal" || card.revealStartedAtMs != null) return current;
        const next = {
          ...current,
          cards: current.cards.map((candidate) => candidate.eventId === card.eventId
            ? { ...candidate, revealStartedAtMs: startedAtMs, revealStartedAtIso: candidate.revealStartedAtIso ?? startedAtIso, layoutChangeReason: "centre-card-presented" }
            : candidate),
        };
        journeyRef.current = next;
        return next;
      });
    };
    firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(tryMarkFirstPaint);
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [enabled, documentVisible, journey.framePlacementUnavailable, journey.layoutPending, journey.scopeKey, scopeKey,
    activeJourneyCard?.awaitingParkingTarget, activeJourneyCard?.eventId, activePhase, activeRevealStartedAtMs]);

  useEffect(() => {
    if (!enabled || !documentVisible || journey.scopeKey !== scopeKey || !activeJourneyCard || !activePhase) return;
    const eventId = activeJourneyCard.eventId;
    if (activePhase === "reveal" && activeRevealStartedAtMs === null) return;
    const startedAtMs = activePhase === "reveal" ? activeRevealStartedAtMs : null;
    const delay = activePhase === "reveal"
      ? Math.max(0, activeRevealRemainingMs - (performance.now() - (startedAtMs ?? performance.now())))
      : MOVE_DURATION_MS;
    const timer = window.setTimeout(() => {
      const current = journeyRef.current;
      const currentCard = current.cards.find((candidate) => candidate.eventId === eventId);
      if (current.scopeKey !== scopeKey || !currentCard || currentCard.phase !== activePhase) return;
      let cards = current.cards.map((candidate) => {
        if (candidate.eventId !== eventId) return candidate;
        if (activePhase === "reveal") {
          const visibleSegmentMs = Math.max(0, performance.now() - (startedAtMs ?? performance.now()));
          const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const directPark = directParkPublicJourneyOnPhone(actionRef.current, currentCard.role,
            !currentCard.layoutPending && currentCard.target.width > 0 && currentCard.target.height > 0);
          const shouldMove = !reducedMotion && !current.layoutPending && !directPark;
          const transitioned: JourneyCard = {
            ...candidate,
            phase: shouldMove ? "move" as const : "parked" as const,
            rect: candidate.target,
            revealStartedAtMs: null,
            revealElapsedMs: Math.max(STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS, (candidate.revealElapsedMs ?? 0) + visibleSegmentMs),
            revealRemainingMs: 0,
            moveStartedAtMs: shouldMove ? performance.now() : null,
            layoutChangeReason: shouldMove ? "four-second-reveal-complete"
              : current.layoutPending ? "reveal-complete-awaiting-seat-anchor"
                : directPark ? "four-second-reveal-complete-direct-phone-parking"
                  : "four-second-reveal-complete-reduced-motion",
          };
          rememberAttackDodgeJourneyLifecycle(attackDodgeJourneyLifecycleKey(roomCode, actionRef.current.rootEventId, scopeKey, eventId), {
            phase: transitioned.phase,
            revealStartedAtMs: null,
            revealStartedAtIso: transitioned.revealStartedAtIso ?? null,
            revealElapsedMs: transitioned.revealElapsedMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
            revealRemainingMs: 0,
          });
          return transitioned;
        }
        const parked: JourneyCard = { ...candidate, phase: "parked", rect: candidate.target, moveStartedAtMs: null, layoutChangeReason: "380ms-seat-parking-complete" };
        rememberAttackDodgeJourneyLifecycle(attackDodgeJourneyLifecycleKey(roomCode, actionRef.current.rootEventId, scopeKey, eventId), {
          phase: "parked",
          revealStartedAtMs: null,
          revealStartedAtIso: parked.revealStartedAtIso ?? null,
          revealElapsedMs: parked.revealElapsedMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
          revealRemainingMs: 0,
        });
        return parked;
      });
      if (activePhase === "move" || cards.every((card) => card.phase !== "reveal" && card.phase !== "move")) {
        if (current.center) cards = withFirstQueuedAttackDodgeReveal(cards, current.center);
      }
      const next = { ...current, cards };
      journeyRef.current = next;
      setJourney(next);
    }, delay);
    return () => {
      window.clearTimeout(timer);
      const shouldPause = !enabledRef.current || !documentVisibleRef.current || !mountedRef.current;
      if (!shouldPause) return;
      const current = journeyRef.current;
      const currentCard = current.cards.find((candidate) => candidate.eventId === eventId);
      if (current.scopeKey !== scopeKey || !currentCard) return;
      if (activePhase === "move" && currentCard.phase === "move") {
        const parked = { ...currentCard, phase: "parked" as const, rect: currentCard.target };
        rememberAttackDodgeJourneyLifecycle(attackDodgeJourneyLifecycleKey(roomCode, actionRef.current.rootEventId, scopeKey, eventId), {
          phase: "parked",
          revealStartedAtMs: null,
          revealStartedAtIso: parked.revealStartedAtIso ?? null,
          revealElapsedMs: parked.revealElapsedMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
          revealRemainingMs: 0,
        });
        if (!mountedRef.current) return;
        const next = { ...current, cards: current.cards.map((card) => card.eventId === eventId ? parked : card) };
        journeyRef.current = next;
        setJourney(next);
        return;
      }
      if (activePhase !== "reveal" || startedAtMs === null || currentCard.phase !== "reveal"
        || currentCard.revealStartedAtMs !== startedAtMs) return;
      const visibleSegmentMs = Math.max(0, performance.now() - startedAtMs);
      const nextCard = {
        ...currentCard,
        revealStartedAtMs: null,
        revealRemainingMs: Math.max(0, (currentCard.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS) - visibleSegmentMs),
        revealElapsedMs: (currentCard.revealElapsedMs ?? 0) + visibleSegmentMs,
      };
      rememberAttackDodgeJourneyLifecycle(attackDodgeJourneyLifecycleKey(roomCode, actionRef.current.rootEventId, scopeKey, eventId), {
        phase: "reveal",
        revealStartedAtMs: null,
        revealStartedAtIso: nextCard.revealStartedAtIso ?? null,
        revealElapsedMs: nextCard.revealElapsedMs ?? 0,
        revealRemainingMs: nextCard.revealRemainingMs ?? 0,
      });
      if (!mountedRef.current) return;
      const next = { ...current, cards: current.cards.map((card) => card.eventId === eventId ? nextCard : card) };
      journeyRef.current = next;
      setJourney(next);
    };
  }, [enabled, documentVisible, journey.scopeKey, scopeKey, activeJourneyCard?.eventId, activePhase, activeRevealStartedAtMs, activeRevealRemainingMs]);

  const movingCardSignature = journey.cards
    .filter((card) => card.phase === "move")
    .map((card) => `${card.eventId}:${card.moveStartedAtMs ?? ""}`)
    .join("|");
  useEffect(() => {
    if (!journey.scopeKey || journey.scopeKey !== scopeKey || !movingCardSignature) return;
    const timers = journey.cards.filter((card) => card.phase === "move").map((card) => {
      const startedAtMs = card.moveStartedAtMs ?? performance.now();
      const delay = Math.max(0, MOVE_DURATION_MS - Math.max(0, performance.now() - startedAtMs));
      return window.setTimeout(() => {
        const current = journeyRef.current;
        const currentCard = current.cards.find((candidate) => candidate.eventId === card.eventId);
        if (current.scopeKey !== scopeKey || !currentCard || currentCard.phase !== "move") return;
        const parked: JourneyCard = { ...currentCard, phase: "parked", rect: currentCard.target, moveStartedAtMs: null, layoutChangeReason: "380ms-seat-parking-complete" };
        rememberAttackDodgeJourneyLifecycle(attackDodgeJourneyLifecycleKey(roomCode, actionRef.current.rootEventId, scopeKey, card.eventId), {
          phase: "parked",
          revealStartedAtMs: null,
          revealStartedAtIso: parked.revealStartedAtIso ?? null,
          revealElapsedMs: parked.revealElapsedMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
          revealRemainingMs: 0,
        });
        const next = { ...current, cards: current.cards.map((candidate) => candidate.eventId === card.eventId ? parked : candidate) };
        journeyRef.current = next;
        setJourney(next);
      }, delay);
    });
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      const shouldPark = !enabledRef.current || !documentVisibleRef.current || !mountedRef.current;
      if (!shouldPark) return;
      const current = journeyRef.current;
      if (current.scopeKey !== scopeKey) return;
      const moving = current.cards.filter((card) => card.phase === "move");
      if (moving.length === 0) return;
      const movedIds = new Set(moving.map((card) => card.eventId));
      for (const card of moving) {
        rememberAttackDodgeJourneyLifecycle(attackDodgeJourneyLifecycleKey(roomCode, actionRef.current.rootEventId, scopeKey, card.eventId), {
          phase: "parked",
          revealStartedAtMs: null,
          revealStartedAtIso: card.revealStartedAtIso ?? null,
          revealElapsedMs: card.revealElapsedMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
          revealRemainingMs: 0,
        });
      }
      if (!mountedRef.current) return;
      const next = {
        ...current,
        cards: current.cards.map((card) => movedIds.has(card.eventId)
          ? { ...card, phase: "parked" as const, rect: card.target, moveStartedAtMs: null }
          : card),
      };
      journeyRef.current = next;
      setJourney(next);
    };
  }, [enabled, documentVisible, journey.scopeKey, movingCardSignature, roomCode, scopeKey, viewerId]);

  useEffect(() => {
    if (!enabled || journey.layoutPending || journey.scopeKey !== scopeKey) return;
    for (const card of journey.cards) {
      if (card.phase !== "parked" || parkedNotifiedEventIdsRef.current.has(card.eventId)) continue;
      parkedNotifiedEventIdsRef.current.add(card.eventId);
      onJourneyEventParked?.(card.eventId);
    }
  }, [enabled, journey.layoutPending, journey.scopeKey, journey.cards, scopeKey, onJourneyEventParked]);

  useEffect(() => {
    if (!enabled || journey.scopeKey !== scopeKey) return;
    const record = () => {
      const elements = [...document.querySelectorAll<HTMLElement>("[data-public-card-journey-event-id]")];
      for (const card of journey.cards) {
        if (card.phase === "queued") continue;
        const element = elements.find((candidate) => candidate.dataset.publicCardJourneyEventId === card.eventId);
        const bounds = element?.getBoundingClientRect();
        const actualRect = bounds ? {
          left: Math.round(bounds.left * 10) / 10,
          top: Math.round(bounds.top * 10) / 10,
          width: Math.round(bounds.width * 10) / 10,
          height: Math.round(bounds.height * 10) / 10,
        } : card.rect;
        const targetRect = { ...card.target, left: Math.round(card.target.left * 10) / 10, top: Math.round(card.target.top * 10) / 10 };
        const revealElapsedMs = card.phase === "reveal" && card.revealStartedAtMs !== null && card.revealStartedAtMs !== undefined
          ? (card.revealElapsedMs ?? 0) + Math.max(0, performance.now() - card.revealStartedAtMs)
          : card.revealElapsedMs ?? 0;
        const roundedElapsedMs = Math.round(revealElapsedMs);
        const signature = JSON.stringify([card.phase, actualRect, targetRect, viewerId, card.revealStartedAtIso, roundedElapsedMs]);
        if (traceSignaturesRef.current.get(card.eventId) === signature) continue;
        traceSignaturesRef.current.set(card.eventId, signature);
        recordAttackDodgeUxTrace("public-card-journey", {
          rendererKind: "attack-dodge-journey",
          motionType: action.motion?.type ?? null,
          interactionId: action.interactionId ?? null,
          rootEventId: action.rootEventId,
          rootFrameId: action.rootFrameId ?? null,
          checkpointId: action.checkpointId ?? null,
          presentationRevision: action.presentationRevision ?? null,
          revealDurationMs: STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
          moveDurationMs: MOVE_DURATION_MS,
          eventId: card.eventId,
          publicActorId: card.actorId,
          publicViewerId: viewerId,
          publicCardId: card.cardFace.id,
          interactionTargetId: action.targetId,
          cardKind: card.cardFace.kind,
          visualPhase: card.phase.toUpperCase(),
          actualCardRect: actualRect,
          targetParkingRect: targetRect,
          revealStartedAt: card.revealStartedAtIso ?? null,
          revealElapsedMs: roundedElapsedMs,
          layoutChangeReason: card.phase === "reveal"
            ? card.layoutChangeReason ?? "full-size-centre-reveal"
            : card.layoutChangeReason ?? (card.phase === "move" ? "four-second-reveal-complete" : "seat-parking-complete"),
        });
      }
    };
    record();
    if (!journey.cards.some((card) => card.phase === "reveal" || card.phase === "move")) return;
    const interval = window.setInterval(record, 500);
    return () => window.clearInterval(interval);
  }, [action.targetId, enabled, journey.scopeKey, journey.cards, scopeKey, viewerId]);

  useLayoutEffect(() => {
    if (!enabled || !hasAttackDodgeMotion || journey.scopeKey !== scopeKey) return;
    let observer: ResizeObserver | null = null;
    let reflowFrame = 0;
    let previousLayoutSignature = "";
    let stableLayoutFrames = 0;
    let sampledLayoutFrames = 0;
    let committedGeometrySignature = "";
    const observedAnchors = new WeakSet<Element>();
    const observePlayerAnchors = () => {
      const announcements = isKirinBowPublicEffectFrame(actionRef.current.publicCardEffectFrame)
        ? [...document.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']")]
        : [];
      [...document.querySelectorAll<HTMLElement>("[data-player-anchor]"), ...announcements].forEach((anchor) => {
        if (observedAnchors.has(anchor)) return;
        observedAnchors.add(anchor);
        observer?.observe(anchor);
      });
    };
    const reposition = () => {
      const currentAction = actionRef.current;
      const current = journeyRef.current;
      const center = currentAction.publicCardEffectFrame?.eventId === currentAction.rootEventId
        ? battlefieldPublicEffectFrameCard(currentAction.publicCardEffectFrame)
        : battlefieldCenterCard(REVEAL_CARD);
      const framePlacementUnavailable = center === null && current.cards.some((card) => card.phase === "reveal");
      const pendingCenter = center ?? current.center;
      if (!pendingCenter) return;
      const next = {
        ...current,
        center: center ?? (framePlacementUnavailable ? pendingCenter : center),
        framePlacementUnavailable,
        suppressTransitions: true,
        cards: current.cards.map((card) => {
          const target = actorParkedCard(card.actorId);
          if (target) {
            const frameNeedsSafeGeometry = framePlacementUnavailable && card.eventId === currentAction.publicCardEffectFrame?.eventId;
            const parkingTargetReady = Boolean(card.awaitingParkingTarget && center && !frameNeedsSafeGeometry);
            return {
              ...card,
              phase: card.phase === "move" ? "parked" as const : card.phase,
              target,
              parkingTargetViewerId: viewerId,
              awaitingParkingTarget: card.awaitingParkingTarget && !parkingTargetReady ? true : undefined,
              rect: card.phase === "reveal" ? center ?? card.rect : target,
              moveStartedAtMs: null,
              layoutPending: frameNeedsSafeGeometry || Boolean(card.awaitingParkingTarget && !parkingTargetReady),
              layoutChangeReason: frameNeedsSafeGeometry
                ? "public-effect-frame-awaiting-h4-safe-geometry"
                : parkingTargetReady ? "author-parking-anchor-recovered-awaiting-first-paint" : "viewport-or-seat-anchor-reflow",
            };
          }
          return {
            ...card,
            phase: card.phase === "move" ? "parked" as const : card.phase,
            awaitingParkingTarget: card.awaitingParkingTarget || undefined,
            layoutPending: framePlacementUnavailable && card.eventId === currentAction.publicCardEffectFrame?.eventId
              || Boolean(card.awaitingParkingTarget)
              || card.phase === "parked" || card.phase === "move",
            layoutChangeReason: card.awaitingParkingTarget
              ? "author-parking-anchor-unavailable-awaiting-remeasure" : "viewport-or-seat-anchor-reflow",
          };
        }),
      };
      next.layoutPending = framePlacementUnavailable || next.cards.some((card) => card.layoutPending);
      if (journeyGeometryMatches(current, next) && !current.layoutPending && !next.layoutPending) return;
      journeyRef.current = next;
      setJourney(next);
    };
    const readGeometrySignature = () => {
      const table = document.querySelector<HTMLElement>(".play-table");
      const coordinates = table ? publicStageCoordinateSpaceForTable(table) : null;
      const anchors = [
        ...document.querySelectorAll<HTMLElement>("[data-player-anchor]"),
        ...(isKirinBowPublicEffectFrame(actionRef.current.publicCardEffectFrame)
          ? [...document.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']")]
          : []),
      ];
      return [table?.clientWidth ?? 0, table?.clientHeight ?? 0,
        ...anchors.flatMap((element) => {
          const rect = element.getBoundingClientRect();
          const local = coordinates ? publicStageRectToTableLocal(rect, coordinates) : null;
          const geometry = local ?? rect;
          return [element.dataset.playerAnchor ?? "", element.className,
            geometry.left, geometry.top, geometry.right, geometry.bottom];
        })].map((value) => typeof value === "number" ? Math.round(value * 2) / 2 : value).join(":");
    };
    committedGeometrySignature = readGeometrySignature();
    const scheduleReposition = (force = false) => {
      const requestedSignature = readGeometrySignature();
      if (!force && requestedSignature === committedGeometrySignature) return;
      committedGeometrySignature = requestedSignature;
      window.cancelAnimationFrame(reflowFrame);
      const current = journeyRef.current;
      if (current.scopeKey === scopeKey && !current.layoutPending) {
        const pending: JourneyState = {
          ...current,
          suppressTransitions: true,
          layoutPending: true,
          cards: current.cards.map((card) => card.phase === "move"
            ? { ...card, phase: "parked", rect: card.target, moveStartedAtMs: null, layoutPending: true, layoutChangeReason: "layout-epoch-pending" }
            : card.phase === "parked" ? { ...card, layoutPending: true, layoutChangeReason: "layout-epoch-pending" }
            : card),
        };
        journeyRef.current = pending;
        setJourney(pending);
      }
      previousLayoutSignature = "";
      stableLayoutFrames = 0;
      sampledLayoutFrames = 0;
      const repositionAfterLayoutSettles = () => {
        const signature = readGeometrySignature();
        stableLayoutFrames = signature === previousLayoutSignature ? stableLayoutFrames + 1 : 0;
        previousLayoutSignature = signature;
        sampledLayoutFrames += 1;
        if (stableLayoutFrames < 2 && sampledLayoutFrames < 120) {
          reflowFrame = window.requestAnimationFrame(repositionAfterLayoutSettles);
          return;
        }
        reflowFrame = 0;
        committedGeometrySignature = signature;
        reposition();
      };
      reflowFrame = window.requestAnimationFrame(repositionAfterLayoutSettles);
    };
    observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => scheduleReposition());
    const shell = document.querySelector<HTMLElement>(".game-shell");
    if (shell) observer?.observe(shell);
    observePlayerAnchors();
    const mutationObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver((records) => {
      const watchesKirinAnnouncement = isKirinBowPublicEffectFrame(actionRef.current.publicCardEffectFrame);
      const containsRelevantAnchor = (node: Node) => node instanceof Element
        && (node.matches(watchesKirinAnnouncement
          ? "[data-player-anchor], [data-public-card-announcement='true']" : "[data-player-anchor]")
          || Boolean(node.querySelector(watchesKirinAnnouncement
            ? "[data-player-anchor], [data-public-card-announcement='true']" : "[data-player-anchor]")));
      const kirinAnnouncementChanged = watchesKirinAnnouncement
        && records.some((record) => record.type === "attributes"
          ? record.target instanceof Element && record.target.matches("[data-public-card-announcement='true']")
          : [...record.addedNodes, ...record.removedNodes].some(containsRelevantAnchor));
      const anchorsChanged = records.some((record) => record.type === "attributes"
        ? record.target instanceof Element && record.target.matches("[data-player-anchor]")
        : [...record.addedNodes, ...record.removedNodes].some(containsRelevantAnchor));
      if (anchorsChanged || kirinAnnouncementChanged) {
        observePlayerAnchors();
        scheduleReposition();
      }
    });
    if (shell) mutationObserver?.observe(shell, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-player-anchor", "style", "data-public-card-announcement-positioned",
        "data-public-card-announcement-fixed-upper", "data-public-card-announcement-lines"],
    });
    scheduleReposition(true);
    return () => {
      observer?.disconnect();
      mutationObserver?.disconnect();
      window.cancelAnimationFrame(reflowFrame);
    };
  }, [action.publicCardEffectFrame?.effectId, enabled, hasAttackDodgeMotion, journey.scopeKey, scopeKey]);

  useEffect(() => {
    if (!journey.suppressTransitions || journey.layoutPending || journey.scopeKey !== scopeKey) return;
    const frame = window.requestAnimationFrame(() => setJourney((current) => {
      if (current.scopeKey !== scopeKey || current.layoutPending || !current.suppressTransitions) return current;
      const next = { ...current, suppressTransitions: false };
      journeyRef.current = next;
      return next;
    }));
    return () => window.cancelAnimationFrame(frame);
  }, [journey.layoutPending, journey.scopeKey, journey.suppressTransitions, scopeKey]);

  if (!enabled || !sourceName || journey.scopeKey !== scopeKey || !journey.center && !journey.framePlacementUnavailable) return null;
  const cards = journey.cards;
  const viewerLayoutPending = journey.scopeKey === scopeKey && journey.viewerId !== viewerId;
  return <section
    className={`public-card-display public-card-display-journey${action.settlement?.exiting || action.publicCounterRead?.exiting ? " is-exiting" : ""}${journey.suppressTransitions ? " is-reflowing" : ""}${journey.layoutPending ? " is-layout-pending" : ""}${viewerLayoutPending ? " is-viewer-layout-pending" : ""}`}
    data-public-card-display="true"
    data-public-card-renderer-kind="attack-dodge-journey"
    data-public-card-ready="true"
    data-public-card-visual-phase={activePhase?.toUpperCase() ?? undefined}
    data-public-card-motion="attack-dodge"
    data-public-card-viewer-id={viewerId}
    data-public-card-layout-viewer-id={journey.viewerId || undefined}
    data-public-card-layout-pending={journey.layoutPending || viewerLayoutPending ? "true" : "false"}
    data-public-card-effect-frame-placement={journey.framePlacementUnavailable ? "no-fit-awaiting-safe-geometry" : undefined}
    data-public-card-interaction-id={action.interactionId ?? undefined}
    data-public-card-root-frame-id={action.rootFrameId ?? undefined}
    data-public-card-checkpoint-id={action.checkpointId ?? undefined}
    data-public-card-presentation-revision={action.presentationRevision ?? undefined}
    data-public-card-event-id={activeEventId}
    data-public-card-root-event-id={action.rootEventId}
    data-public-card-id={activeCard?.id}
    data-public-card-actor-id={activeActorId}
    data-public-card-active-event-kind={activeJourneyCard?.role ?? (latestResponse ? "response" : latestDeflection ? "deflection" : "root")}
    data-public-card-source-id={action.sourceId}
    data-public-card-target-id={action.targetId ?? undefined}
    data-public-card-settlement-event-id={action.settlement?.eventId}
    data-public-card-settlement-outcome={action.settlement?.outcome}
    data-public-card-deflection-event-id={latestDeflection?.eventId}
  >
    {cards.filter((card) => card.phase !== "queued").map((card) => {
      const isCurrent = card.eventId === activeEventId;
      const isHistorical = Boolean(latestResponse && card.role === "root" && card.phase === "parked");
      return <PublicJourneyCard
        key={card.eventId}
        card={card}
        sharedStageIdentity={{ roomId: roomCode, scopeId: action.rootEventId, interactionId: action.interactionId, viewerId }}
        visualPlacementUnavailable={Boolean(journey.framePlacementUnavailable
          && card.phase === "reveal"
          && (!action.publicCardEffectFrame || card.eventId === action.publicCardEffectFrame.eventId))}
        parkingTargetKnown={card.parkingTargetViewerId === viewerId && !card.awaitingParkingTarget}
        onInspectCard={onInspectCard}
        size={card.rect.width < REVEAL_CARD.width ? "thumbnail" : "reveal"}
        className={`${isCurrent ? "is-current" : ""} ${isHistorical ? "is-prior" : ""} ${card.role === "deflection" ? "is-deflection" : ""}`}
        primary={isCurrent}
        publicCardEffectFrame={card.eventId === action.publicCardEffectFrame?.eventId
          ? action.publicCardEffectFrame : undefined}
      />;
    })}
    <PublicCardAnnouncement
      eventId={announcementEventId}
      h4Owner="PublicCardDisplay"
      h4PublicSequence={negationNarration?.publicSequence ?? action.publicInteractionNarration?.publicSequence}
      publicSequenceForEvent={publicSequenceForEvent}
      eventCopyKey={publicCardAnnouncementCopyKey(action, negationNarration?.eventId ?? action.publicInteractionNarration?.eventId ?? activeEventId, negationNarration?.actorId ?? action.publicInteractionNarration?.actorId ?? activeActorId, roomCode)}
      announcementIdentity={action.publicAnnouncementIdentity}
      geometryKey={publicAnnouncementGeometryKey(roomCode, viewerId)}
      copyLifecycleStage={publicCardAnnouncementLifecycleStage(action)}
      placementKey={publicCardAnnouncementPlacementKey(action, roomCode)}
      viewerLayoutKey={viewerId}
      anchorEventId={publicEffectFrameOwnsAnnouncementAnchor ? null : activeEventId}
      phase={publicEffectFrameOwnsAnnouncementAnchor ? "static" : activeJourneyCard?.phase ?? "static"}
      message={announcement}
      segments={committedFactCopy.segments}
      compactMessage={compactAnnouncement}
      accessibleLabel={committedFactCopy.accessibleLabel}
      resolvedResponseCopy={resolvedResponseCopy}
      responseCopyEvidence={responseCopyEvidence}
      presentationNarration={presentationNarration}
      negationNarration={negationNarration}
      fallbackCardRect={journey.framePlacementUnavailable ? null : publicEffectFrameOwnsAnnouncementAnchor && journey.center && action.publicCardEffectFrame
        ? battlefieldPublicEffectFrame(journey.center, action.publicCardEffectFrame) : journey.center}
      ignoreJourneyLayoutPending
      keepCenterAnchorClear={publicEffectFrameOwnsAnnouncementAnchor && !journey.framePlacementUnavailable}
      stableCenterAnchor={publicEffectFrameOwnsAnnouncementAnchor && !journey.framePlacementUnavailable}
      preferredVerticalMode={publicEffectFrameOwnsAnnouncementAnchor ? "above" : undefined}
      phaseNotice={announcementPhaseNotice}
      outcome={action.settlement?.outcome}
      negationWaiting={Boolean(negationNarration || announcementPhaseNotice?.includes("NEGATION"))}
    />
  </section>;
}
