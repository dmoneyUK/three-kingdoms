"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Card } from "../../../game/model";
import { publicH4CardFaceReference } from "../../../game/public-h4-copy";
import { publicStageJourneyPhaseReady, publicStageJourneyTargetReady, publicStageRevealCanRetire, publicStageVisibleHoldCanComplete, checkpointPublicStageVisibleHold } from "../../../game/public-stage-layout";
import { parkedCardSize } from "../../public-upper-anchor";
import type { CardRect, CompactPublicPlayerNames, JourneyCard, PublicCardDisplayAction, PublicCardDisplayMotion, PublicCardDisplayResponseNode, SeatHistoryCardParkingOptions } from "./contracts";
import { cardRectsMatch, hasExactZoneTransitionClaim, HARVEST_MOBILE_RESPONSE_CARD, MOVE_DURATION_MS, REVEAL_CARD, rectsOverlap, STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS } from "./journey-utils";
import { isAttackDodgeUxTraceActive, recordAttackDodgeUxTrace } from "../../attack-dodge-ux-trace";
import { roundedRect, usePublicStageLayout, visibleForMeasure } from "../../public-stage-layout-context";
import type { PublicCardJourneyServices } from "./runtime-contract";



function withFirstQueuedSingleTargetReveal(cards: SingleTargetJourneyCard[], center: CardRect | null) {
  if (!center || cards.some((card) => card.phase === "reveal" || card.phase === "move")) return cards;
  const firstQueuedIndex = cards.findIndex((card) => card.phase === "queued");
  if (firstQueuedIndex < 0) return cards;
  return cards.map((card, index) => index === firstQueuedIndex
    ? { ...card, phase: "reveal" as const, rect: center }
    : card);
}


function singleTargetJourneyEvents(action: PublicCardDisplayAction, sourceName: string | null): JourneyCard[] {
  const events: JourneyCard[] = [];
  const frame = action.publicCardEffectFrame?.eventId === action.rootEventId
    ? action.publicCardEffectFrame : null;
  const frameMaterials = frame?.materials ?? [];
  const frameOwnerId = frameMaterials[0]?.ownerId ?? null;
  const frameOwnerIsConsistent = frameMaterials.length > 0
    && frameMaterials.every((material) => material.ownerId === frameOwnerId)
    && frameOwnerId !== null;
  const frameCards = frameOwnerIsConsistent ? frameMaterials.map((material) => material.card) : [];
  const frameActorId = frameOwnerIsConsistent ? frameOwnerId : action.sourceId;
  const frameActorName = frameOwnerIsConsistent
    ? frameMaterials[0]?.ownerName ?? (frameActorId === action.sourceId ? sourceName : "")
    : sourceName;
  const rootCards = frameCards.length ? frameCards : action.cardFace ? [action.cardFace] : [];
  const parkedPublicEffectMaterial = frame?.effectId === "kirin_bow_damage_about_to_apply"
    ? frame.materials.find((material) => material.card.id === rootCards[0]?.id && material.ownerId === frameActorId)
    : undefined;
  if (rootCards.length && frameActorName) events.push({
    eventId: action.rootEventId,
    actorId: frameActorId,
    actorName: frameActorName,
    cardFace: rootCards[0],
    cardFaces: rootCards,
    ...(parkedPublicEffectMaterial ? { parkedPublicEffect: {
      placement: "above-pac" as const,
      ownerId: frameActorId,
      cardId: parkedPublicEffectMaterial.card.id,
      title: frame!.title,
    } } : {}),
    ariaLabel: action.ariaLabel,
    role: "root",
    globalOrdinal: 1,
    phase: "parked",
    rect: { left: 0, top: 0, ...parkedCardSize() },
    target: { left: 0, top: 0, ...parkedCardSize() },
  });
  const responseByEventId = new Map<string, PublicCardDisplayResponseNode>();
  for (const response of action.responseHistory ?? []) responseByEventId.set(response.eventId, response);
  for (const response of action.responses ?? []) {
    const prior = responseByEventId.get(response.eventId);
    responseByEventId.set(response.eventId, prior
      ? { ...response, ordinal: prior.ordinal ?? response.ordinal }
      : response);
  }
  for (const response of responseByEventId.values()) {
    const cardFaces = response.cardFaces ?? (response.cardFace ? [response.cardFace] : []);
    if (!cardFaces.length || !Number.isInteger(response.ordinal) || !response.ordinal || response.ordinal < 1) continue;
    events.push({
      eventId: response.eventId,
      actorId: response.actorId,
      actorName: response.actorName,
      cardFace: cardFaces[0],
      cardFaces,
      ariaLabel: response.ariaLabel,
      semanticLabel: response.semanticLabel,
      role: "response",
      globalOrdinal: response.ordinal + 1,
      phase: "parked",
      rect: { left: 0, top: 0, ...parkedCardSize() },
      target: { left: 0, top: 0, ...parkedCardSize() },
    });
  }
  return events.sort((left, right) => (left.globalOrdinal ?? 0) - (right.globalOrdinal ?? 0));
}


type SingleTargetJourneyMotion = Extract<PublicCardDisplayMotion, { type: "negation" | "single-target" | "group-root" | "lust-cost" | "zone-transition" }>;


function singleTargetJourneyMotion(motion: PublicCardDisplayMotion | undefined): SingleTargetJourneyMotion | null {
  return motion?.type === "negation" || motion?.type === "single-target"
    || motion?.type === "group-root" || motion?.type === "lust-cost" || motion?.type === "zone-transition"
    ? motion
    : null;
}


function singleTargetParkingOptions(
  action: PublicCardDisplayAction,
  event: JourneyCard,
  harvestPoolVisible: boolean,
  extendNegationChainCollisionSlots = action.showNegationChainOrdinals === true,
  viewerId?: string,
): SeatHistoryCardParkingOptions {
  const harvest = action.cardFace?.kind === "BumperHarvest";
  const compactHarvestMini = harvest
    && typeof window !== "undefined" && window.matchMedia("(max-width: 520px)").matches;
  return {
    extendNegationChainCollisionSlots,
    // This measures the destination of an already-proven physical history
    // card, not the enlarged live reveal. The public status paints above it.
    allowStatusOverParked: Boolean(event.eventId && event.cardFace.id),
    ...(action.publicCardEffectFrame?.effectId === "hua_tuo_prodigal_healer" ? { avoidAuthorSeat: true } : {}),
    // All parked Harvest history (root and committed responses) uses the
    // same footprint. The 90×135 reveal remains a separate live phase.
    cardSize: compactHarvestMini ? HARVEST_MOBILE_RESPONSE_CARD : parkedCardSize(),
    ...(event.parkedPublicEffect?.placement === "above-pac"
      && event.parkedPublicEffect.cardId === event.cardFace.id
      && event.parkedPublicEffect.ownerId === event.actorId
      && event.actorId === viewerId
      ? { placeKirinMaterialAbovePacReserve: true, anchorLocalHero: true, preferLocalAuthorDock: true,
        protectInteractionControls: true, preserveAuthorControls: true, parkedEffectLabel: event.parkedPublicEffect.title }
      : {}),
    ...(harvest ? {
      anchorLocalHero: true,
      avoidAuthorSeat: event.role !== "response",
      protectInteractionControls: true,
      allowHarvestPoolOverlap: harvestPoolVisible,
      allowAuthorPortraitEdgeOverlap: event.role === "response",
      preserveAuthorControls: event.role === "response",
      keepHarvestResponseNearAuthor: event.role === "response",
    } : {}),
  };
}


function preserveGroupRootJourneyEvents(
  incoming: readonly JourneyCard[],
  previous: readonly SingleTargetJourneyCard[],
): JourneyCard[] {
  const incomingIds = new Set(incoming.map((event) => event.eventId));
  const root = incoming.filter((event) => event.role === "root");
  const newResponses = incoming.filter((event) => event.role !== "root");
  const retained = previous.filter((event) => !incomingIds.has(event.eventId));
  return [...root, ...retained, ...newResponses].sort((left, right) =>
    (left.globalOrdinal ?? 0) - (right.globalOrdinal ?? 0));
}


export function SingleTargetCardJourney({
  services,
  action,
  enabled,
  suppressAnnouncement = false,
  retainHarvestHistory = false,
  protectFirstParkedMiniature = false,
  responseHistoryOwnership = [],
  harvestChoiceActive,
  harvestPoolReadOnly,
  sourceName,
  targetName,
  compactPlayerNamesById,
  roomCode,
  viewerId,
  publicSequenceForEvent,
  onInspectCard,
  onJourneySettled,
  onJourneyEventParked,
  onJourneyRevealCompleted,
  onJourneyOwnershipChange,
}: {
  services: PublicCardJourneyServices;
  action: PublicCardDisplayAction;
  enabled: boolean;
  suppressAnnouncement?: boolean;
  retainHarvestHistory?: boolean;
  protectFirstParkedMiniature?: boolean;
  responseHistoryOwnership?: readonly { eventId: string; cardIds: readonly string[] }[];
  harvestChoiceActive: boolean;
  harvestPoolReadOnly: boolean;
  sourceName: string | null;
  targetName: string | null;
  compactPlayerNamesById: CompactPublicPlayerNames;
  roomCode: string;
  viewerId: string;
  publicSequenceForEvent?: (eventId: string) => number | undefined;
  onInspectCard?: (card: Card, trigger: HTMLButtonElement) => void;
  onJourneySettled?: (settlementEventId: string) => void;
  onJourneyEventParked?: (eventId: string, equipmentClaim?: NonNullable<PublicCardDisplayAction["zoneTransition"]>) => void;
  onJourneyRevealCompleted?: (eventId: string, physicalCardId: string) => void;
  onJourneyOwnershipChange?: (
    roomCode: string,
    actionKey: string,
    ownerViewerId: string,
    scopeGeneration: string,
    ready: boolean,
    cards: readonly { eventId: string; cardIds: readonly string[] }[],
  ) => void;
}) {
  const {
    PublicCardAnnouncement,
    PublicJourneyCard,
    actorParkedCard,
    battlefieldCenterCard,
    battlefieldLustCostCard,
    battlefieldLustDuelAnnouncementAnchor,
    battlefieldPublicEffectFrame,
    battlefieldPublicEffectFrameCard,
    committedPublicStageLayout,
    committedEquipmentSlotTarget,
    directParkPublicJourneyOnPhone,
    effectFramePrimaryRectFromSharedLayout,
    hasPaintedLargePublicCard,
    observeUntilPublicCardFirstPaint,
    publicAnnouncementGeometryKey,
    publicCardAnnouncementCopy,
    publicCardAnnouncementCopyKey,
    publicCardAnnouncementLifecycleStage,
    publicCardAnnouncementPlacementKey,
    publicCardCommittedFactCopy,
    publicCardJourneyOwnershipIdentity,
    publicEffectFrameVisualFootprint,
    publicNegationNarrationOwnsCopy,
    publicSettlementCardFaceId,
    publicStageCoordinateSpaceForTable,
    publicStageRectToTableLocal,
    publicStageRejectedEffectFrame,
    publicVisibleHoldPaintIdentity,
    publicVisibleHoldPolicyFor,
    renderedJourneyCardRect,
    seatHistoryCardParking,
    seatHistoryParkingProtectedSelectors,
  } = services;
  const motion = singleTargetJourneyMotion(action.motion);
  const isBumperHarvest = action.cardFace?.kind === "BumperHarvest";
  const showNegationChainOrdinals = Boolean(action.showNegationChainOrdinals
    && action.interactionId
    && (motion?.type === "negation" || motion?.type === "single-target"));
  const harvestPoolVisible = isBumperHarvest && (harvestPoolReadOnly || harvestChoiceActive);
  const harvestRootPoolVisible = harvestPoolReadOnly && isBumperHarvest;
  const harvestPoolAboveRoot = harvestPoolVisible;
  const historyOnly = Boolean(retainHarvestHistory && isBumperHarvest && !enabled);
  const responseHistoryEventIds = new Set((action.responseHistory ?? []).map((response) => response.eventId));
  const activeResponseEventIds = new Set((action.responses ?? []).map((response) => response.eventId));
  const responseHistoryOwnershipByEventId = new Map(responseHistoryOwnership.map((response) => [response.eventId, new Set(response.cardIds)]));
  const scopeKey = motion?.scopeKey ?? action.rootEventId;
  const ownershipIdentity = publicCardJourneyOwnershipIdentity(action, roomCode);
  // The shared measured layout is the final placement authority for a proven
  // complete Effect Frame. A later successful shared measurement must be able
  // to recover an earlier local no-fit result without weakening its identity.
  const sharedPublicStage = usePublicStageLayout();
  const [journey, setJourney] = useState<SingleTargetJourneyState>({ scopeKey: "", viewerId: "", harvestPoolReadOnly: false, showNegationChainOrdinals: false, cards: [], center: null, suppressTransitions: false, layoutPending: false });
  const retainSingleTargetJourney = motion?.type === "single-target"
    && (action.cardKind === "Steal" || action.cardKind === "Dismantle")
    && journey.scopeKey === scopeKey
    && journey.cards.some((card) => card.role === "root" && card.eventId === action.rootEventId
      && card.cardFace.id === action.cardFace?.id && card.actorId === action.sourceId);
  const journeyEnabled = (enabled || historyOnly || retainSingleTargetJourney)
    && (motion?.type !== "zone-transition" || hasExactZoneTransitionClaim(action, action.rootEventId, action.cardFace?.id ?? ""));
  const journeyRef = useRef(journey);
  const actionRef = useRef(action);
  const sourceNameRef = useRef(sourceName);
  const viewerIdRef = useRef(viewerId);
  const mountedRef = useRef(false);
  const enabledRef = useRef(journeyEnabled);
  const documentVisibleRef = useRef(true);
  const [documentVisible, setDocumentVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  const notifiedSettlementEventIdRef = useRef<string | null>(null);
  const parkedNotifiedEventIdsRef = useRef(new Set<string>());
  const completedRevealNotifiedKeysRef = useRef(new Set<string>());
  const traceSignaturesRef = useRef(new Map<string, string>());
  const parkingFailureSignaturesRef = useRef(new Map<string, string>());
  const notifyRevealCompletedOnce = useCallback((eventId: string, physicalCardId: string) => {
    const completionKey = `${roomCode}\u001f${viewerId}\u001f${eventId}\u001f${physicalCardId}`;
    if (completedRevealNotifiedKeysRef.current.has(completionKey)) return;
    completedRevealNotifiedKeysRef.current.add(completionKey);
    if (completedRevealNotifiedKeysRef.current.size > 500) {
      const oldest = completedRevealNotifiedKeysRef.current.values().next().value;
      if (oldest) completedRevealNotifiedKeysRef.current.delete(oldest);
    }
    if (actionRef.current.motion?.type !== "zone-transition") onJourneyRevealCompleted?.(eventId, physicalCardId);
  }, [onJourneyRevealCompleted, roomCode, viewerId]);
  const placementFailureReporter = useCallback((event: JourneyCard): SeatHistoryCardParkingOptions => {
    const currentAction = actionRef.current;
    const harvestFailure = isBumperHarvest && (event.role === "root" || event.role === "response");
    const singleTargetRootFailure = event.role === "root"
      && (currentAction.cardKind === "Steal" || currentAction.cardKind === "Dismantle");
    const committedEffectFrameFailure = Boolean(event.parkedPublicEffect
      && event.parkedPublicEffect.cardId === event.cardFace.id
      && event.parkedPublicEffect.ownerId === event.actorId);
    return {
      onPlacementFailure: harvestFailure || singleTargetRootFailure || committedEffectFrameFailure
        ? (detail: Record<string, unknown>) => {
          const currentViewerId = viewerIdRef.current;
          const latestAction = actionRef.current;
          const key = `${currentViewerId}:${event.eventId}`;
          const signature = JSON.stringify(detail);
          if (parkingFailureSignaturesRef.current.get(key) === signature) return;
          parkingFailureSignaturesRef.current.set(key, signature);
          recordAttackDodgeUxTrace(harvestFailure ? "harvest-history-parking-failure"
            : singleTargetRootFailure ? "single-target-root-parking-failure" : "public-effect-frame-parking-failure", {
            interactionId: latestAction.interactionId ?? null,
            rootEventId: latestAction.rootEventId,
            eventId: event.eventId,
            publicActorId: event.actorId,
            publicViewerId: currentViewerId,
            publicCardId: event.cardFace.id,
            ...detail,
          });
        }
        : undefined,
    };
  }, [isBumperHarvest]);
  const incoming = singleTargetJourneyEvents(action, sourceName);
  const journeyEvents = motion?.type === "group-root" && journey.scopeKey === scopeKey
    ? preserveGroupRootJourneyEvents(incoming, journey.cards)
    : incoming;
  const eventSignature = journeyEvents.map((event) => `${event.eventId}:${event.actorId}:${event.cardFace.id}`).join(",");
  const publicEffectFrameSignature = action.publicCardEffectFrame
    ? JSON.stringify([
      action.publicCardEffectFrame.effectId,
      action.publicCardEffectFrame.eventId,
      action.publicCardEffectFrame.title,
      action.publicCardEffectFrame.materials.map(({ card, ownerId }) => [card.id, ownerId]),
    ])
    : "";
  const freshSignature = motion?.freshEventIds.join(",") ?? "";

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useLayoutEffect(() => {
    actionRef.current = action;
    sourceNameRef.current = sourceName;
    viewerIdRef.current = viewerId;
  }, [action, sourceName, viewerId]);
  useLayoutEffect(() => {
    journeyRef.current = journey;
  }, [journey]);
  useLayoutEffect(() => {
    enabledRef.current = journeyEnabled;
    documentVisibleRef.current = documentVisible;
  }, [documentVisible, journeyEnabled]);
  useEffect(() => {
    const updateVisibility = () => setDocumentVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", updateVisibility);
    updateVisibility();
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useLayoutEffect(() => {
    const currentAction = actionRef.current;
    const currentMotion = singleTargetJourneyMotion(currentAction.motion);
    const currentSourceName = sourceNameRef.current;
    if (!journeyEnabled || !currentMotion || !currentSourceName) return;
    const previous = journeyRef.current;
    const stationaryCenter = battlefieldCenterCard(REVEAL_CARD);
    const sharedFrameCenter = currentAction.publicCardEffectFrame
      ? effectFramePrimaryRectFromSharedLayout(sharedPublicStage, {
        roomId: roomCode,
        rootEventId: currentAction.rootEventId,
        interactionId: currentAction.interactionId,
        eventId: currentAction.publicCardEffectFrame.eventId,
        cardId: currentAction.publicCardEffectFrame.materials[0]?.card.id ?? "",
        viewerId: viewerIdRef.current,
      })
      : null;
    const sharedFrameRejected = Boolean(currentAction.publicCardEffectFrame
      && publicStageRejectedEffectFrame(currentAction.publicCardEffectFrame, {
        roomId: roomCode,
        rootEventId: currentAction.rootEventId,
        interactionId: currentAction.interactionId,
        viewerId: viewerIdRef.current,
      }));
    const center = sharedFrameCenter ?? (currentAction.publicCardEffectFrame
      ? sharedFrameRejected ? null : battlefieldPublicEffectFrameCard(currentAction.publicCardEffectFrame)
      : currentMotion.type === "lust-cost" && currentAction.lustCostFrame
        ? battlefieldLustCostCard()
        : currentMotion.type === "zone-transition"
          ? battlefieldCenterCard(REVEAL_CARD, { stationarySurface: "card" })
          : stationaryCenter);
    const sameInteraction = previous.scopeKey === scopeKey;
    const pendingCenter = center ?? (sameInteraction ? previous.center : null);
    if (!pendingCenter) return;
    const frameCenterUnavailable = center === null && journeyEvents.length > 0;
    const viewerChanged = sameInteraction && previous.viewerId !== viewerId;
    const hasNegationChainParking = currentAction.showNegationChainOrdinals === true
      || journeyEvents.some((event) => event.role === "response" && (event.globalOrdinal ?? 0) > 1);
    const ordinalLayoutChanged = sameInteraction && previous.showNegationChainOrdinals !== hasNegationChainParking;
    const harvestLayoutChanged = sameInteraction && previous.harvestPoolReadOnly !== harvestPoolReadOnly;
    const priorById = new Map(previous.cards.map((card) => [card.eventId, card]));
    const fresh = new Set(currentMotion.freshEventIds);
    const latestFreshEventId = [...journeyEvents].reverse()
      .find((event) => fresh.has(event.eventId))?.eventId ?? null;
    const latestFreshResponseEventId = [...journeyEvents].reverse()
      .find((event) => event.role === "response" && fresh.has(event.eventId) && !priorById.has(event.eventId))?.eventId ?? null;
    const occupied: CardRect[] = [];
    const measuredRectsByActor = new Map<string, CardRect[]>();
    const actorIndexes = new Map<string, number>();
    const measuredTargetEventIds = new Set<string>();
    const cards = journeyEvents.map((event) => {
      const old = priorById.get(event.eventId);
      const parkedPublicEffect = event.parkedPublicEffect
        ?? (old?.parkedPublicEffect?.cardId === event.cardFace.id ? old.parkedPublicEffect : undefined);
      const parkingEvent = parkedPublicEffect
        ? { ...event, actorId: parkedPublicEffect.ownerId, parkedPublicEffect }
        : event;
      const actorIndex = actorIndexes.get(parkingEvent.actorId) ?? 0;
      actorIndexes.set(parkingEvent.actorId, actorIndex + 1);
      const localAuthor = parkingEvent.actorId === viewerId
        && (currentAction.cardKind === "Steal" || currentAction.cardKind === "Dismantle");
      const parkingOptions = {
        ...singleTargetParkingOptions(action, parkingEvent, harvestPoolAboveRoot, hasNegationChainParking, viewerId),
        ...(parkingEvent.actorId === viewerId ? { preferLocalAuthorDock: true } : {}),
        ...(localAuthor ? { anchorLocalHero: true, protectInteractionControls: true, protectSingleTargetControls: true } : {}),
        sameAuthorRects: measuredRectsByActor.get(parkingEvent.actorId) ?? [],
        ...placementFailureReporter(event),
      };
      const measuredTarget = currentAction.zoneTransition
        ? committedEquipmentSlotTarget(currentAction, event)
        : (old && !viewerChanged && !harvestLayoutChanged && !ordinalLayoutChanged && !hasNegationChainParking && !previous.layoutPending && !parkingOptions.protectInteractionControls
        ? old.target
        : seatHistoryCardParking(parkingEvent.actorId, actorIndex, occupied, parkingOptions)?.rect
          ?? (!parkingOptions.protectInteractionControls
            ? actorParkedCard(parkingEvent.actorId, actorIndex, parkingEvent.actorId === viewerId)
            : null));
      const parkedSize = parkingOptions.cardSize ?? parkedCardSize();
      // Retain the last real author target while a same-viewer measurement is
      // pending. A first-time missing target remains an unproven centre-sized
      // placeholder and is never treated as a valid parked position.
      const target = measuredTarget ?? old?.target ?? { left: pendingCenter.left, top: pendingCenter.top, ...parkedSize };
      if (measuredTarget) {
        parkingFailureSignaturesRef.current.delete(`${viewerIdRef.current}:${event.eventId}`);
        measuredTargetEventIds.add(event.eventId);
        occupied.push(measuredTarget);
        measuredRectsByActor.set(parkingEvent.actorId, [...(measuredRectsByActor.get(parkingEvent.actorId) ?? []), measuredTarget]);
      }
      if (old && !viewerChanged) {
        const now = performance.now();
        const moveTargetChanged = old.phase === "move" && Boolean(measuredTarget) && !cardRectsMatch(old.target, target);
        const moveElapsedMs = old.phase === "move" && old.moveStartedAtMs != null
          ? Math.max(0, now - old.moveStartedAtMs)
          : 0;
        const moveRemainingMs = old.phase === "move"
          ? Math.max(0, (old.moveRemainingMs ?? MOVE_DURATION_MS) - moveElapsedMs)
          : old.moveRemainingMs;
        if (old.awaitingParkingTarget && measuredTarget) {
          const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const directPark = directParkPublicJourneyOnPhone(currentAction, event.role, true);
          return {
            ...event,
            ...old,
            parkedPublicEffect,
            actorName: event.actorName,
            cardFace: event.cardFace,
            ariaLabel: event.ariaLabel,
            semanticLabel: event.semanticLabel,
            phase: reducedMotion || directPark ? "parked" : "move",
            rect: target,
            target,
            revealStartedAtMs: null,
            revealRemainingMs: 0,
            moveStartedAtMs: reducedMotion || directPark ? null : now,
            moveRemainingMs: reducedMotion || directPark ? 0 : MOVE_DURATION_MS,
            awaitingParkingTarget: false,
            parkingTargetViewerId: viewerId,
            layoutPending: false,
            layoutChangeReason: directPark ? "author-parking-anchor-recovered-direct-phone-parking"
              : reducedMotion ? "four-second-reveal-complete-reduced-motion" : "author-parking-anchor-recovered",
          };
        }
        if (latestFreshResponseEventId && event.eventId !== latestFreshResponseEventId && old.phase === "reveal") {
          const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const directPark = directParkPublicJourneyOnPhone(currentAction, event.role, Boolean(measuredTarget));
          return {
            ...event,
            ...old,
            parkedPublicEffect,
            actorName: event.actorName,
            cardFace: event.cardFace,
            ariaLabel: event.ariaLabel,
            semanticLabel: event.semanticLabel,
            phase: reducedMotion || directPark || !measuredTarget ? "parked" : "move",
            rect: target,
            moveStartedAtMs: reducedMotion || directPark || !measuredTarget ? null : now,
            moveRemainingMs: reducedMotion || directPark || !measuredTarget ? 0 : MOVE_DURATION_MS,
            awaitingParkingTarget: false,
            revealStartedAtMs: null,
            revealRemainingMs: 0,
            target,
            parkingTargetViewerId: measuredTarget ? viewerId : old.parkingTargetViewerId,
            layoutPending: !measuredTarget,
            layoutChangeReason: !measuredTarget ? "author-parking-unavailable-awaiting-remeasure"
              : directPark ? "interrupted-response-direct-phone-parking"
                : reducedMotion ? "interrupted-response-reduced-motion" : "interrupted-by-new-committed-response",
          };
        }
        return {
          ...event,
          ...old,
          parkedPublicEffect,
          actorName: event.actorName,
          cardFace: event.cardFace,
          ariaLabel: event.ariaLabel,
          semanticLabel: event.semanticLabel,
          rect: moveTargetChanged ? target
            : old.phase === "move" && !measuredTarget ? renderedJourneyCardRect(old.eventId) ?? old.rect
              : old.phase === "parked" ? target : old.phase === "reveal" ? center ?? old.rect : old.rect,
          target,
          parkingTargetViewerId: measuredTarget ? viewerId : old.parkingTargetViewerId,
          ...(old.phase === "move" && !measuredTarget ? {
            moveStartedAtMs: null,
            moveRemainingMs,
          } : moveTargetChanged ? {
            moveStartedAtMs: now,
            moveRemainingMs,
            layoutChangeReason: "move-rebased-to-updated-author-target",
          } : {}),
          layoutPending: !measuredTarget,
          ...(moveTargetChanged || old.phase === "move" && !measuredTarget ? {}
            : { layoutChangeReason: measuredTarget ? old.layoutChangeReason : "author-parking-unavailable-awaiting-remeasure" }),
        };
      }
      if (old && viewerChanged) {
        const phase: SingleTargetJourneyPhase = old.phase;
        return {
          ...event,
          ...old,
          parkedPublicEffect,
          actorName: event.actorName,
          cardFace: event.cardFace,
          ariaLabel: event.ariaLabel,
          semanticLabel: event.semanticLabel,
          phase,
          rect: phase === "parked" ? target : phase === "reveal" ? center ?? old.rect : old.rect,
          target,
          parkingTargetViewerId: measuredTarget ? viewerId : old.parkingTargetViewerId,
          moveStartedAtMs: phase === "move" && measuredTarget
            ? old.moveStartedAtMs ?? performance.now()
            : phase === "move" ? null : old.moveStartedAtMs,
          layoutPending: !measuredTarget,
          layoutChangeReason: measuredTarget ? "viewer-switch" : "viewer-switch-awaiting-author-anchor",
        };
      }
      const phase: SingleTargetJourneyPhase = !old && fresh.has(event.eventId) && event.eventId === latestFreshEventId ? "reveal" : "parked";
      return {
        ...event,
        phase,
        rect: phase === "parked" ? target : center ?? pendingCenter,
        target,
        parkingTargetViewerId: measuredTarget ? viewerId : undefined,
        revealStartedAtMs: null,
        revealStartedAtIso: null,
        revealElapsedMs: 0,
        revealRemainingMs: STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
        moveStartedAtMs: null,
        layoutPending: !measuredTarget,
        layoutChangeReason: phase === "reveal"
          ? "public-event-committed"
          : !measuredTarget
            ? "author-parking-unavailable-awaiting-remeasure"
          : latestFreshResponseEventId && event.eventId !== latestFreshResponseEventId
            ? "superseded-by-newer-committed-response"
            : "public-event-restored",
      };
    });
    const framePlacementUnavailable = frameCenterUnavailable && cards.some((card) =>
      card.eventId === currentAction.publicCardEffectFrame?.eventId && card.phase === "reveal");
    const presentationCards = framePlacementUnavailable
      ? cards.map((card) => card.eventId === currentAction.publicCardEffectFrame?.eventId && card.phase === "reveal"
        ? { ...card, layoutPending: true, layoutChangeReason: "public-effect-frame-awaiting-h4-safe-geometry" }
        : card)
      : cards;
    const layoutPending = framePlacementUnavailable || center === null
      || presentationCards.some((card) => !measuredTargetEventIds.has(card.eventId));
    const presentedCards = historyOnly
      ? presentationCards.map((card) => ({
        ...card,
        phase: "parked" as const,
        rect: card.target,
        revealStartedAtMs: null,
        revealRemainingMs: 0,
        moveStartedAtMs: null,
        layoutChangeReason: card.layoutPending ? "inspector-history-retained-awaiting-author-anchor" : "inspector-history-retained",
      }))
      : viewerChanged || !center ? presentationCards : withFirstQueuedSingleTargetReveal(presentationCards, center);
    const next: SingleTargetJourneyState = {
      scopeKey,
      viewerId,
      harvestPoolReadOnly,
      showNegationChainOrdinals: hasNegationChainParking,
      cards: presentedCards,
      center: center ?? (framePlacementUnavailable ? pendingCenter : null),
      suppressTransitions: viewerChanged || harvestLayoutChanged || ordinalLayoutChanged || hasNegationChainParking || previous.suppressTransitions,
      layoutPending,
      framePlacementUnavailable,
    };
    journeyRef.current = next;
    setJourney(next);
  }, [enabled, journeyEnabled, historyOnly, harvestChoiceActive, harvestPoolAboveRoot, harvestRootPoolVisible, harvestPoolReadOnly, action.showNegationChainOrdinals, scopeKey, eventSignature, publicEffectFrameSignature, freshSignature, viewerId, sharedPublicStage?.layout.identity, sharedPublicStage?.revealReady, placementFailureReporter]);

  useEffect(() => {
    if (!journey.suppressTransitions || journey.scopeKey !== scopeKey) return;
    const frame = window.requestAnimationFrame(() => setJourney((current) => {
      if (current.scopeKey !== scopeKey || !current.suppressTransitions) return current;
      const next = { ...current, suppressTransitions: false };
      journeyRef.current = next;
      return next;
    }));
    return () => window.cancelAnimationFrame(frame);
  }, [journey.layoutPending, journey.scopeKey, journey.suppressTransitions, scopeKey]);

  const activeCard = journey.cards.find((card) => card.phase === "reveal")
    ?? [...journey.cards].reverse().find((card) => card.phase === "move")
    ?? null;
  const activeEventId = activeCard?.eventId
    ?? [...journey.cards].reverse().find((card) => card.phase !== "queued")?.eventId
    ?? action.rootEventId;
  const primaryJourneyCard = journey.cards.find((card) => card.eventId === activeEventId);
  const primaryNonRevealTargetReady = Boolean(primaryJourneyCard
    && (primaryJourneyCard.phase === "move" || primaryJourneyCard.phase === "parked")
    && !primaryJourneyCard.layoutPending
    && publicStageJourneyTargetReady({
      viewerId,
      targetViewerId: primaryJourneyCard.parkingTargetViewerId,
      target: {
        left: primaryJourneyCard.target.left,
        top: primaryJourneyCard.target.top,
        right: primaryJourneyCard.target.left + primaryJourneyCard.target.width,
        bottom: primaryJourneyCard.target.top + primaryJourneyCard.target.height,
      },
    }));
  // The latest H4 fact can be a pick without owning a physical card Journey.
  // Associate it with this viewer's proven root/response only for stage layout.
  const harvestStagePrimaryEventId = harvestPoolVisible
    && action.cardKind === "BumperHarvest" && Boolean(action.interactionId)
    && journey.scopeKey === scopeKey && journey.viewerId === viewerId
    && journey.cards.some((card) => card.role === "root"
      && card.eventId === action.rootEventId && card.actorId === action.sourceId
      && card.cardFace.id === action.cardFace?.id)
    && primaryJourneyCard && primaryJourneyCard.eventId === activeEventId
    && incoming.some((card) => card.eventId === primaryJourneyCard.eventId
      && card.actorId === primaryJourneyCard.actorId && card.cardFace.id === primaryJourneyCard.cardFace.id)
    ? primaryJourneyCard.eventId
    : undefined;
  // Shared H4/PAC placement belongs to the current primary card. An unrelated
  // older parked author's unmeasured Seat may keep that one miniature hidden,
  // but it must not make an otherwise measured current public stage disappear.
  const primaryStageGeometryReady = primaryJourneyCard?.phase === "reveal"
    ? journey.center !== null
    : primaryNonRevealTargetReady;
  const sharedStageLayoutPending = !primaryJourneyCard || primaryJourneyCard.layoutPending || !primaryStageGeometryReady;
  const activePhase = activeCard?.phase ?? null;
  useEffect(() => {
    if (!journeyEnabled || !documentVisible || journey.scopeKey !== scopeKey || !activeCard || !activePhase) return;
    const timers = journey.cards.flatMap((card) => {
      if (card.phase === "reveal" && card.revealStartedAtMs != null) {
        const delay = Math.max(0, (card.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS)
          - Math.max(0, performance.now() - card.revealStartedAtMs));
        return [window.setTimeout(() => {
          if (!mountedRef.current) return;
          const current = journeyRef.current;
          const completedCard = current.cards.find((candidate) => candidate.eventId === card.eventId);
          if (current.scopeKey !== scopeKey || current.viewerId !== viewerIdRef.current || current.viewerId !== viewerId
            || !completedCard || completedCard.phase !== "reveal"
            || completedCard.revealStartedAtMs !== card.revealStartedAtMs) return;
          const latestAction = actionRef.current;
          const visibleHoldPolicy = publicVisibleHoldPolicyFor(latestAction, roomCode, current.viewerId,
            completedCard.eventId, completedCard.cardFace.id);
          const visibleHoldClaim = Boolean(latestAction.visibleHoldPolicy
            && latestAction.visibleHoldPolicy.identity.eventId === completedCard.eventId
            && latestAction.visibleHoldPolicy.identity.cardId === completedCard.cardFace.id);
          if (visibleHoldClaim && !visibleHoldPolicy) return;
          const requiresVisibleH4Hold = Boolean(visibleHoldPolicy);
          const completesAtVisibleHold = visibleHoldPolicy?.completion.kind === "CENTRE_RETIRE";
          const expectedFrame = latestAction.publicCardEffectFrame?.eventId === completedCard.eventId
            ? latestAction.publicCardEffectFrame : undefined;
          const paintIdentity = visibleHoldPolicy
            ? publicVisibleHoldPaintIdentity(visibleHoldPolicy)
            : expectedFrame ? { roomId: roomCode, rootEventId: latestAction.rootEventId,
              interactionId: latestAction.interactionId, viewerId: current.viewerId } : undefined;
          const currentPaintEnabled = hasPaintedLargePublicCard(completedCard.eventId, REVEAL_CARD,
            expectedFrame, paintIdentity);
          const safePainted = currentPaintEnabled && document.visibilityState === "visible" && documentVisibleRef.current;
          const now = performance.now();
          const visibleHoldComplete = requiresVisibleH4Hold && publicStageVisibleHoldCanComplete({
            remainingMs: completedCard.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
            startedAtMs: completedCard.revealStartedAtMs ?? null,
            nowMs: now,
            safePainted,
          });
          const canRetireReveal = publicStageRevealCanRetire({
            phase: "REVEAL",
            layoutPending: completesAtVisibleHold ? false : completedCard.layoutPending === true,
            safePainted,
            viewerId: current.viewerId,
            parkingTargetViewerId: completedCard.parkingTargetViewerId,
            parkingTarget: completedCard.target,
            requireParkingTarget: !completesAtVisibleHold,
          });
          if (completesAtVisibleHold && visibleHoldComplete && canRetireReveal) {
            notifyRevealCompletedOnce(completedCard.eventId, completedCard.cardFace.id);
            return;
          }
          setJourney((current) => {
            const currentCard = current.cards.find((candidate) => candidate.eventId === card.eventId);
            if (current.scopeKey !== scopeKey || !currentCard || currentCard.phase !== "reveal"
              || currentCard.revealStartedAtMs !== card.revealStartedAtMs) return current;
            const currentCanRetireReveal = publicStageRevealCanRetire({
              phase: "REVEAL",
              layoutPending: completesAtVisibleHold ? false : currentCard.layoutPending === true,
              safePainted,
              viewerId: current.viewerId,
              parkingTargetViewerId: currentCard.parkingTargetViewerId,
              parkingTarget: currentCard.target,
              requireParkingTarget: !completesAtVisibleHold,
            });
            if (!currentCanRetireReveal || requiresVisibleH4Hold && !visibleHoldComplete) {
              const visibleHoldCheckpoint = requiresVisibleH4Hold ? checkpointPublicStageVisibleHold({
                elapsedMs: currentCard.revealElapsedMs ?? 0,
                remainingMs: currentCard.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
                startedAtMs: currentCard.revealStartedAtMs ?? null,
                nowMs: now,
              }) : null;
              const cards = current.cards.map((candidate) => candidate.eventId === card.eventId
                ? {
                  ...candidate,
                  revealStartedAtMs: null,
                  revealElapsedMs: visibleHoldCheckpoint?.elapsedMs
                    ?? (candidate.revealElapsedMs ?? 0) + Math.max(0, now - (candidate.revealStartedAtMs ?? now)),
                  revealRemainingMs: visibleHoldCheckpoint?.remainingMs ?? 0,
                  awaitingParkingTarget: !completesAtVisibleHold && safePainted && currentCard.layoutPending,
                  layoutPending: candidate.layoutPending || !safePainted
                    || !completesAtVisibleHold && safePainted && candidate.parkingTargetViewerId !== current.viewerId,
                  layoutChangeReason: !safePainted ? requiresVisibleH4Hold
                    ? "visible-hold-paused-awaiting-matching-frame-and-h4"
                    : "reveal-complete-awaiting-safe-effect-frame-paint"
                    : completesAtVisibleHold ? "visible-hold-paused-awaiting-completion-check"
                      : "reveal-complete-awaiting-safe-author-slot",
                }
                : candidate);
              const next = { ...current, cards };
              journeyRef.current = next;
              return next;
            }
            const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            const directPark = directParkPublicJourneyOnPhone(actionRef.current, currentCard.role,
              !currentCard.layoutPending && currentCard.target.width > 0 && currentCard.target.height > 0);
            const shouldMove = !reducedMotion && !currentCard.layoutPending && !directPark;
            const cards = current.cards.map((candidate) => candidate.eventId === card.eventId
              ? {
                ...candidate,
                phase: shouldMove ? "move" as const : "parked" as const,
                rect: candidate.target,
                revealStartedAtMs: null,
                revealElapsedMs: (candidate.revealElapsedMs ?? 0) + Math.max(0, now - (candidate.revealStartedAtMs ?? now)),
                revealRemainingMs: 0,
                moveStartedAtMs: shouldMove ? now : null,
                moveRemainingMs: shouldMove ? MOVE_DURATION_MS : undefined,
                awaitingParkingTarget: false,
                layoutChangeReason: currentCard.layoutPending ? "reveal-complete-awaiting-seat-anchor"
                  : directPark ? "four-second-reveal-complete-direct-phone-parking"
                    : reducedMotion ? "four-second-reveal-complete-reduced-motion" : "four-second-reveal-complete",
              }
              : candidate);
            const next = { ...current, cards };
            journeyRef.current = next;
            return next;
          });
          if (canRetireReveal) {
            notifyRevealCompletedOnce(completedCard.eventId, completedCard.cardFace.id);
          }
        }, delay)];
      }
      if (card.phase === "move") {
        if (card.layoutPending) return [];
        if (card.moveStartedAtMs == null) {
          const now = performance.now();
          setJourney((current) => {
            if (current.scopeKey !== scopeKey) return current;
            const cards = current.cards.map((candidate) => candidate.eventId === card.eventId
              && candidate.phase === "move" && candidate.moveStartedAtMs == null && !candidate.layoutPending
              ? {
                ...candidate,
                rect: candidate.target,
                moveStartedAtMs: now,
                moveRemainingMs: (candidate.moveRemainingMs ?? 0) > 0 ? candidate.moveRemainingMs : MOVE_DURATION_MS,
              }
              : candidate);
            const next = { ...current, cards };
            journeyRef.current = next;
            return next;
          });
          return [];
        }
        const startedAt = card.moveStartedAtMs;
        const delay = Math.max(0, (card.moveRemainingMs ?? MOVE_DURATION_MS) - Math.max(0, performance.now() - startedAt));
        return [window.setTimeout(() => {
          if (!mountedRef.current) return;
          setJourney((current) => {
            const currentCard = current.cards.find((candidate) => candidate.eventId === card.eventId);
            if (current.scopeKey !== scopeKey || !currentCard || currentCard.phase !== "move") return current;
            const cards = current.cards.map((candidate) => candidate.eventId === card.eventId
              ? { ...candidate, phase: "parked" as const, rect: candidate.target, moveStartedAtMs: null, moveRemainingMs: 0, layoutChangeReason: "380ms-seat-parking-complete" }
              : candidate);
            const next = { ...current, cards };
            journeyRef.current = next;
            return next;
          });
        }, delay)];
      }
      return [];
    });
    const initialHoldAction = actionRef.current;
    const initialHoldPolicy = publicVisibleHoldPolicyFor(initialHoldAction, roomCode, viewerId,
      initialHoldAction.rootEventId, initialHoldAction.cardFace?.id ?? "");
    const initialHoldCard = initialHoldPolicy
      ? journey.cards.find((card) => card.eventId === initialHoldAction.rootEventId
        && card.cardFace.id === initialHoldAction.cardFace?.id && card.phase === "reveal")
      : null;
    const initialHoldStartedAtMs = initialHoldCard?.revealStartedAtMs ?? null;
    const holdTable = initialHoldCard ? document.querySelector<HTMLElement>(".play-table") : null;
    const pauseVisibleHoldIfUnpainted = () => {
      const latestAction = actionRef.current;
      if (!initialHoldCard) return;
      const current = journeyRef.current;
      const card = current.scopeKey === scopeKey ? current.cards.find((candidate) => candidate.eventId === latestAction.rootEventId
        && candidate.cardFace.id === latestAction.cardFace?.id && candidate.phase === "reveal") : null;
      if (!card || card.revealStartedAtMs == null || card.revealStartedAtMs !== initialHoldStartedAtMs) return;
      const visibleHoldPolicy = publicVisibleHoldPolicyFor(latestAction, roomCode, current.viewerId,
        card.eventId, card.cardFace.id);
      const visibleHoldClaim = Boolean(latestAction.visibleHoldPolicy
        && latestAction.visibleHoldPolicy.identity.eventId === card.eventId
        && latestAction.visibleHoldPolicy.identity.cardId === card.cardFace.id);
      if (!visibleHoldClaim) return;
      const expectedFrame = visibleHoldPolicy?.identity.frame ? latestAction.publicCardEffectFrame : undefined;
      const painted = Boolean(visibleHoldPolicy && hasPaintedLargePublicCard(card.eventId, REVEAL_CARD, expectedFrame,
        publicVisibleHoldPaintIdentity(visibleHoldPolicy)));
      if (painted && document.visibilityState === "visible" && documentVisibleRef.current) return;
      const now = performance.now();
      setJourney((latest) => {
        const currentCard = latest.scopeKey === scopeKey ? latest.cards.find((candidate) => candidate.eventId === card.eventId
          && candidate.cardFace.id === card.cardFace.id && candidate.phase === "reveal") : null;
        if (!currentCard || currentCard.revealStartedAtMs == null
          || currentCard.revealStartedAtMs !== initialHoldStartedAtMs) return latest;
        const checkpoint = checkpointPublicStageVisibleHold({
          elapsedMs: currentCard.revealElapsedMs ?? 0,
          remainingMs: currentCard.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
          startedAtMs: currentCard.revealStartedAtMs,
          nowMs: now,
        });
        const next = { ...latest, cards: latest.cards.map((candidate) => candidate.eventId === currentCard.eventId
          ? { ...candidate, revealStartedAtMs: null, revealElapsedMs: checkpoint.elapsedMs,
            revealRemainingMs: checkpoint.remainingMs, layoutChangeReason: "visible-hold-paused-until-matching-frame-and-h4-return" }
          : candidate) };
        journeyRef.current = next;
        return next;
      });
    };
    const holdMutationObserver = initialHoldCard && holdTable && typeof MutationObserver !== "undefined"
      ? new MutationObserver(pauseVisibleHoldIfUnpainted) : null;
    if (initialHoldCard && holdTable && initialHoldCard.revealStartedAtMs != null) {
      holdMutationObserver?.observe(holdTable, {
        attributes: true,
        attributeFilter: ["style", "class", "data-public-stage-layout-status", "data-public-stage-layout-identity",
          "data-public-card-announcement-delivery", "data-public-card-announcement-positioned", "data-public-card-journey-layout-pending"],
        childList: true,
        subtree: true,
      });
    }
    const holdResizeObserver = initialHoldCard && holdTable && typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(pauseVisibleHoldIfUnpainted) : null;
    if (initialHoldCard && holdTable && initialHoldCard.revealStartedAtMs != null) {
      holdResizeObserver?.observe(holdTable);
      for (const element of holdTable.querySelectorAll<HTMLElement>(`[data-public-card-journey-event-id]`)) {
        if (element.dataset.publicCardJourneyEventId === initialHoldCard.eventId) holdResizeObserver?.observe(element);
      }
      for (const element of holdTable.querySelectorAll<HTMLElement>(`[data-public-card-announcement='true']`)) {
        if (element.dataset.publicCardAnnouncementEventId === initialHoldCard.eventId) holdResizeObserver?.observe(element);
      }
    }
    if (initialHoldCard?.revealStartedAtMs != null) {
      document.addEventListener("visibilitychange", pauseVisibleHoldIfUnpainted);
      window.addEventListener("resize", pauseVisibleHoldIfUnpainted);
    }
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      holdMutationObserver?.disconnect();
      holdResizeObserver?.disconnect();
      if (initialHoldCard?.revealStartedAtMs != null) {
        document.removeEventListener("visibilitychange", pauseVisibleHoldIfUnpainted);
        window.removeEventListener("resize", pauseVisibleHoldIfUnpainted);
      }
      const latestAction = actionRef.current;
      const current = journeyRef.current;
      const visibleHoldPolicy = publicVisibleHoldPolicyFor(latestAction, roomCode, current.viewerId,
        latestAction.rootEventId, latestAction.cardFace?.id ?? "");
      const visibleHoldClaim = Boolean(latestAction.visibleHoldPolicy
        && latestAction.visibleHoldPolicy.identity.eventId === latestAction.rootEventId
        && latestAction.visibleHoldPolicy.identity.cardId === latestAction.cardFace?.id);
      const visibleHoldCard = visibleHoldClaim
        ? current.cards.find((card) => card.eventId === latestAction.rootEventId
          && card.cardFace.id === latestAction.cardFace?.id && card.phase === "reveal")
        : null;
      const visibleHoldFrame = visibleHoldPolicy?.identity.frame ? latestAction.publicCardEffectFrame : undefined;
      const visibleHoldPainted = Boolean(visibleHoldCard && visibleHoldPolicy
        && hasPaintedLargePublicCard(visibleHoldCard.eventId, REVEAL_CARD, visibleHoldFrame,
          publicVisibleHoldPaintIdentity(visibleHoldPolicy)));
      const shouldPause = !enabledRef.current || !documentVisibleRef.current || document.visibilityState !== "visible"
        || Boolean(visibleHoldCard && !visibleHoldPainted);
      if (!shouldPause) return;
      if (current.scopeKey !== scopeKey) return;
      const now = performance.now();
      let changed = false;
      const cards = current.cards.map((card) => {
        if (card.phase === "reveal" && card.revealStartedAtMs != null) {
          changed = true;
          const isVisibleHold = Boolean(latestAction.visibleHoldPolicy
            && latestAction.visibleHoldPolicy.identity.eventId === card.eventId
            && latestAction.visibleHoldPolicy.identity.cardId === card.cardFace.id);
          const checkpoint = isVisibleHold ? checkpointPublicStageVisibleHold({
            elapsedMs: card.revealElapsedMs ?? 0,
            remainingMs: card.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
            startedAtMs: card.revealStartedAtMs,
            nowMs: now,
          }) : null;
          const elapsed = Math.max(0, now - card.revealStartedAtMs);
          return {
            ...card,
            revealStartedAtMs: null,
            revealElapsedMs: checkpoint?.elapsedMs ?? (card.revealElapsedMs ?? 0) + elapsed,
            revealRemainingMs: checkpoint?.remainingMs ?? Math.max(0, (card.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS) - elapsed),
            layoutChangeReason: isVisibleHold ? "visible-hold-paused-until-matching-frame-and-h4-return" : card.layoutChangeReason,
          };
        }
        if (card.phase === "move") {
          changed = true;
          const elapsed = card.moveStartedAtMs == null ? 0 : Math.max(0, now - card.moveStartedAtMs);
          const painted = renderedJourneyCardRect(card.eventId);
          return {
            ...card,
            rect: painted ?? card.rect,
            moveStartedAtMs: null,
            moveRemainingMs: Math.max(0, (card.moveRemainingMs ?? MOVE_DURATION_MS) - elapsed),
            layoutChangeReason: "view-hidden-or-temporarily-disabled",
          };
        }
        return card;
      });
      if (!changed) return;
      const next = { ...current, cards };
      journeyRef.current = next;
      if (mountedRef.current) setJourney(next);
    };
  }, [journeyEnabled, documentVisible, journey.cards, journey.scopeKey, scopeKey, activeCard?.eventId, activePhase,
    roomCode, viewerId, action.publicCardEffectFrame?.eventId, action.zoneTransition?.claimId, action.rootEventId,
    action.interactionId, action.visibleHoldPolicy,
    sharedPublicStage?.layout.identity, sharedPublicStage?.revealReady, notifyRevealCompletedOnce]);

  useEffect(() => {
    if (!journeyEnabled || !documentVisible || journey.scopeKey !== scopeKey || !journey.center || !activeCard || activeCard.phase !== "reveal"
      || activeCard.revealStartedAtMs != null || activeCard.awaitingParkingTarget) return;
    let lastFailureSignature = "";
    const table = document.querySelector<HTMLElement>(".play-table");
    const checkFirstPaint = () => {
      const latestAction = actionRef.current;
      const expectedFrame = latestAction.publicCardEffectFrame?.eventId === activeCard.eventId
        ? latestAction.publicCardEffectFrame : undefined;
      const visibleHoldPolicy = publicVisibleHoldPolicyFor(latestAction, roomCode, viewerIdRef.current,
        activeCard.eventId, activeCard.cardFace.id);
      const visibleHoldClaim = Boolean(latestAction.visibleHoldPolicy
        && latestAction.visibleHoldPolicy.identity.eventId === activeCard.eventId
        && latestAction.visibleHoldPolicy.identity.cardId === activeCard.cardFace.id);
      if (visibleHoldClaim && !visibleHoldPolicy) return false;
      const paintIdentity = visibleHoldPolicy
        ? publicVisibleHoldPaintIdentity(visibleHoldPolicy)
        : expectedFrame ? { roomId: roomCode, rootEventId: latestAction.rootEventId,
          interactionId: latestAction.interactionId, viewerId: viewerIdRef.current } : undefined;
      let failureReason = "card-face-not-paint-enabled";
      const safePainted = hasPaintedLargePublicCard(activeCard.eventId, REVEAL_CARD, expectedFrame,
        paintIdentity, (reason) => { failureReason = reason; });
      if (!documentVisibleRef.current || document.visibilityState !== "visible") return false;
      if (!safePainted) {
        const shared = table ? committedPublicStageLayout(table) : null;
        const primary = table ? [...table.querySelectorAll<HTMLElement>("[data-public-card-journey-event-id]")]
          .find((candidate) => candidate.dataset.publicCardJourneyEventId === activeCard.eventId) : null;
        const footprint = primary && expectedFrame ? publicEffectFrameVisualFootprint(primary) : null;
        const clientRect = primary?.getBoundingClientRect() ?? null;
        const coordinateSpace = table ? services.publicStageCoordinateSpaceForTable(table) : null;
        const localRect = clientRect && coordinateSpace ? services.publicStageRectToTableLocal({
          left: clientRect.left, top: clientRect.top, right: clientRect.right, bottom: clientRect.bottom,
        }, coordinateSpace) : null;
        const announcement = shared && table ? [...table.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']")]
          .find((candidate) => candidate.dataset.publicCardAnnouncementEventId === shared.announcementEventId
            && (candidate.dataset.publicCardAnnouncementCopyKey ?? "") === shared.announcementCopyKey) : null;
        const activity = table?.querySelector<HTMLElement>("[data-public-activity-chip='true']") ?? null;
        const activityStyle = activity ? window.getComputedStyle(activity) : null;
        const activityRect = activity?.getBoundingClientRect();
        const signature = JSON.stringify([failureReason, shared?.layout.identity ?? null, shared?.revealReady ?? false,
          primary?.style.visibility ?? null, footprint?.rect ?? null, announcement?.style.visibility ?? null]);
        if (isAttackDodgeUxTraceActive() && signature !== lastFailureSignature) {
          lastFailureSignature = signature;
          recordAttackDodgeUxTrace("public-stage-reveal-first-paint", {
            reason: failureReason,
            eventId: activeCard.eventId,
            viewerId: viewerIdRef.current,
            sharedIdentity: shared?.layout.identity ?? null,
            revealReady: shared?.revealReady ?? false,
            frame: footprint?.rect ?? (primary ? roundedRect(primary.getBoundingClientRect()) : null),
            clientRect: clientRect ? roundedRect(clientRect) : null,
            localRect: localRect ? roundedRect(localRect) : null,
            tableScale: coordinateSpace ? { x: coordinateSpace.scaleX, y: coordinateSpace.scaleY } : null,
            target: shared?.layout.card ?? null,
            h4Visible: Boolean(announcement && visibleForMeasure(announcement)),
            pacVisible: Boolean(activity && activityStyle && activityRect && activityStyle.display !== "none"
              && activityStyle.visibility !== "hidden" && Number(activityStyle.opacity) > 0),
            pacActual: activity && activityStyle && activityRect && activityStyle.display !== "none"
              && activityStyle.visibility !== "hidden" && Number(activityStyle.opacity) > 0 ? roundedRect(activityRect) : null,
            pacTarget: shared?.layout.activity ?? null,
            timerStatus: activeCard.revealStartedAtMs === null ? "not-started" : "running",
            remainingMs: activeCard.revealRemainingMs ?? null,
          });
        }
        return false;
      }
      const startedAt = performance.now();
      const startedAtIso = new Date().toISOString();
      setJourney((current) => {
        const card = current.cards.find((candidate) => candidate.eventId === activeCard.eventId);
        if (current.scopeKey !== scopeKey || !card || card.phase !== "reveal" || card.revealStartedAtMs != null || card.awaitingParkingTarget) return current;
        const cards = current.cards.map((candidate) => candidate.eventId === card.eventId
          ? { ...candidate, revealStartedAtMs: startedAt, revealStartedAtIso: candidate.revealStartedAtIso ?? startedAtIso, layoutChangeReason: "centre-card-presented" }
          : candidate);
        const next = { ...current, cards };
        journeyRef.current = next;
        return next;
      });
      if (isAttackDodgeUxTraceActive()) {
        const shared = table ? committedPublicStageLayout(table) : null;
        const primary = table ? [...table.querySelectorAll<HTMLElement>("[data-public-card-primary-card='true']")]
          .find((candidate) => candidate.dataset.publicCardJourneyEventId === activeCard.eventId
            && candidate.dataset.publicCardJourneyCardId === activeCard.cardFace.id) : null;
        const clientRect = primary?.getBoundingClientRect() ?? null;
        const coordinateSpace = table ? services.publicStageCoordinateSpaceForTable(table) : null;
        const localRect = clientRect && coordinateSpace ? services.publicStageRectToTableLocal({
          left: clientRect.left, top: clientRect.top, right: clientRect.right, bottom: clientRect.bottom,
        }, coordinateSpace) : null;
        recordAttackDodgeUxTrace("public-stage-reveal-first-paint", {
          reason: "paint-enabled-clock-started", eventId: activeCard.eventId, viewerId: viewerIdRef.current,
          sharedIdentity: shared?.layout.identity ?? null,
          target: shared?.layout.card ?? null,
          clientRect: clientRect ? roundedRect(clientRect) : null,
          localRect: localRect ? roundedRect(localRect) : null,
          tableScale: coordinateSpace ? { x: coordinateSpace.scaleX, y: coordinateSpace.scaleY } : null,
          timerStatus: "start-requested", remainingMs: activeCard.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
        });
      }
      return true;
    };
    return observeUntilPublicCardFirstPaint(table, checkFirstPaint);
  }, [journeyEnabled, documentVisible, journey.center, journey.scopeKey, scopeKey, activeCard?.eventId, activeCard?.phase,
    activeCard?.revealStartedAtMs, activeCard?.awaitingParkingTarget, action.publicCardEffectFrame?.eventId,
    action.rootEventId, action.interactionId, roomCode, viewerId, sharedPublicStage?.layout.identity, sharedPublicStage?.revealReady]);

  const hasLocalKirinMaterialParking = journey.cards.some((card) => card.actorId === viewerId
    && card.parkedPublicEffect?.placement === "above-pac");

  useLayoutEffect(() => {
    if (!journeyEnabled || journey.scopeKey !== scopeKey) return;
    let resizeFrame = 0;
    let previousSampleSignature = "";
    let committedLayoutSignature = "";
    let pendingLayoutSignature = "";
    let stableFrames = 0;
    let sampledFrames = 0;
    let layoutObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let announcementObserver: MutationObserver | null = null;
    let placementRetryTimer = 0;
    let placementRetryAttempts = 0;
    const watchesKirinAnnouncement = action.publicCardEffectFrame?.effectId === "kirin_bow_damage_about_to_apply"
      || hasLocalKirinMaterialParking;
    const parkingSelectors = () => {
      const action = actionRef.current;
      if (action.zoneTransition) return ["[data-player-equipment-slot-owner][data-slot]"];
      const isSingleTarget = action.cardKind === "Steal" || action.cardKind === "Dismantle";
      const selectors = seatHistoryParkingProtectedSelectors({
        protectInteractionControls: isSingleTarget,
        protectSingleTargetControls: isSingleTarget,
      });
      return watchesKirinAnnouncement ? [...selectors, ".public-activity-chip"] : selectors;
    };
    const layoutElements = () => [...new Set([
      document.querySelector<HTMLElement>(".play-table"),
      document.querySelector<HTMLElement>(".player-board"),
      ...document.querySelectorAll<HTMLElement>("[data-player-anchor]"),
      ...(actionRef.current.zoneTransition
        ? [...document.querySelectorAll<HTMLElement>("[data-player-equipment-slot-owner][data-slot]")]
        : []),
      ...(isBumperHarvest || watchesKirinAnnouncement
        ? [...document.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']")] : []),
      ...parkingSelectors().flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)]),
    ].filter((element): element is HTMLElement => Boolean(element)))];
    const readLayoutSignature = () => {
      const table = document.querySelector<HTMLElement>(".play-table");
      const coordinates = table ? publicStageCoordinateSpaceForTable(table) : null;
      return [
        table?.clientWidth ?? 0,
        table?.clientHeight ?? 0,
        ...layoutElements().flatMap((element) => {
          const rect = element.getBoundingClientRect();
          const local = coordinates ? publicStageRectToTableLocal(rect, coordinates) : null;
          const geometry = local ?? rect;
          return [element.dataset.playerAnchor ?? "", element.dataset.playerEquipmentSlotOwner ?? "", element.dataset.slot ?? "", element.className, element.dataset.sideColumn ?? "",
            geometry.left, geometry.top, geometry.right - geometry.left, geometry.bottom - geometry.top]
            .map((value) => typeof value === "number" ? Math.round(value * 2) / 2 : value);
        }),
      ].join(":");
    };
    committedLayoutSignature = readLayoutSignature();
    const observeLayout = () => { for (const element of layoutElements()) layoutObserver?.observe(element); };
    const reflow = (force = false) => {
      const requestedSignature = readLayoutSignature();
      if (!force && (requestedSignature === committedLayoutSignature || requestedSignature === pendingLayoutSignature)) return;
      pendingLayoutSignature = requestedSignature;
      window.cancelAnimationFrame(resizeFrame);
      stableFrames = 0;
      sampledFrames = 0;
      previousSampleSignature = "";
      const measureWhenSettled = () => {
        const layoutSignature = readLayoutSignature();
        if (layoutSignature !== pendingLayoutSignature) {
          pendingLayoutSignature = layoutSignature;
          stableFrames = 0;
          previousSampleSignature = "";
        }
        stableFrames = layoutSignature === previousSampleSignature ? stableFrames + 1 : 0;
        previousSampleSignature = layoutSignature;
        sampledFrames += 1;
        if (stableFrames < 1 && sampledFrames < 120) {
          resizeFrame = window.requestAnimationFrame(measureWhenSettled);
          return;
        }
        resizeFrame = 0;
        const current = journeyRef.current;
        if (current.scopeKey !== scopeKey) return;
        const currentAction = actionRef.current;
        const currentMotion = singleTargetJourneyMotion(currentAction.motion);
        const stationaryCenter = battlefieldCenterCard(REVEAL_CARD);
        const sharedFrameCenter = currentAction.publicCardEffectFrame
          ? effectFramePrimaryRectFromSharedLayout(sharedPublicStage, {
            roomId: roomCode,
            rootEventId: currentAction.rootEventId,
            interactionId: currentAction.interactionId,
            eventId: currentAction.publicCardEffectFrame.eventId,
            cardId: currentAction.publicCardEffectFrame.materials[0]?.card.id ?? "",
            viewerId: viewerIdRef.current,
          })
          : null;
        const sharedFrameRejected = Boolean(currentAction.publicCardEffectFrame
          && publicStageRejectedEffectFrame(currentAction.publicCardEffectFrame, {
            roomId: roomCode,
            rootEventId: currentAction.rootEventId,
            interactionId: currentAction.interactionId,
            viewerId: viewerIdRef.current,
          }));
        const center = sharedFrameCenter ?? (currentAction.publicCardEffectFrame
          ? sharedFrameRejected ? null : battlefieldPublicEffectFrameCard(currentAction.publicCardEffectFrame)
        : currentMotion?.type === "lust-cost" && currentAction.lustCostFrame
            ? battlefieldLustCostCard()
          : currentMotion?.type === "zone-transition"
            ? battlefieldCenterCard(REVEAL_CARD, { stationarySurface: "card" })
            : stationaryCenter);
        const framePlacementUnavailable = center === null && current.cards.some((card) => card.phase === "reveal");
        const pendingCenter = center ?? current.center;
        if (!pendingCenter) return;
        const occupied: CardRect[] = [];
        const measuredRectsByActor = new Map<string, CardRect[]>();
        const actorIndexes = new Map<string, number>();
        const measuredTargets = new Map<string, CardRect>();
        const revealPaintResults = new Map<string, boolean>();
        const cards = current.cards.map((card) => {
          const actorIndex = actorIndexes.get(card.actorId) ?? 0;
          actorIndexes.set(card.actorId, actorIndex + 1);
          const localAuthor = card.actorId === viewerIdRef.current
            && (currentAction.cardKind === "Steal" || currentAction.cardKind === "Dismantle");
          const parkingOptions = {
            ...singleTargetParkingOptions(currentAction, card, harvestPoolAboveRoot, undefined, viewerIdRef.current),
            ...(card.actorId === viewerIdRef.current ? { preferLocalAuthorDock: true } : {}),
            ...(localAuthor ? { anchorLocalHero: true, protectInteractionControls: true, protectSingleTargetControls: true } : {}),
            sameAuthorRects: measuredRectsByActor.get(card.actorId) ?? [],
            ...placementFailureReporter(card),
          };
          const measuredTarget = currentAction.zoneTransition
            ? committedEquipmentSlotTarget(currentAction, card)
            : seatHistoryCardParking(card.actorId, actorIndex, occupied, parkingOptions)?.rect;
          const parkedSize = parkingOptions.cardSize ?? parkedCardSize();
          const renderedRect = card.phase === "move" ? renderedJourneyCardRect(card.eventId) : null;
          const target = measuredTarget
            ?? (card.phase === "move" ? renderedRect ?? card.rect : { left: card.target.left, top: card.target.top, ...parkedSize });
          if (measuredTarget) {
            parkingFailureSignaturesRef.current.delete(`${viewerIdRef.current}:${card.eventId}`);
            measuredTargets.set(card.eventId, measuredTarget);
            occupied.push(measuredTarget);
            measuredRectsByActor.set(card.actorId, [...(measuredRectsByActor.get(card.actorId) ?? []), measuredTarget]);
          }
          const now = performance.now();
          const moveElapsedMs = card.moveStartedAtMs == null ? 0 : Math.max(0, now - card.moveStartedAtMs);
          const moveRemainingMs = card.phase === "move"
            ? Math.max(0, (card.moveRemainingMs ?? MOVE_DURATION_MS) - moveElapsedMs)
            : card.moveRemainingMs;
          const expectedFrame = currentAction.publicCardEffectFrame?.eventId === card.eventId
            ? currentAction.publicCardEffectFrame : undefined;
          const visibleHoldPolicy = card.phase === "reveal"
            ? publicVisibleHoldPolicyFor(currentAction, roomCode, viewerIdRef.current, card.eventId, card.cardFace.id)
            : null;
          const visibleHoldClaim = card.phase === "reveal" && Boolean(currentAction.visibleHoldPolicy
            && currentAction.visibleHoldPolicy.identity.eventId === card.eventId
            && currentAction.visibleHoldPolicy.identity.cardId === card.cardFace.id);
          const paintIdentity = visibleHoldPolicy
            ? publicVisibleHoldPaintIdentity(visibleHoldPolicy)
            : expectedFrame ? { roomId: roomCode, rootEventId: currentAction.rootEventId,
              interactionId: currentAction.interactionId, viewerId: viewerIdRef.current } : undefined;
          const safeRevealPainted = card.phase === "reveal" && visibleHoldClaim && !visibleHoldPolicy
            ? false : card.phase === "reveal"
            ? hasPaintedLargePublicCard(card.eventId, REVEAL_CARD, expectedFrame, paintIdentity)
            : true;
          if (card.phase === "reveal") revealPaintResults.set(card.eventId, safeRevealPainted);
          const phaseReady = publicStageJourneyPhaseReady({
            phase: card.phase === "move" ? "MOVE" : card.phase === "parked" ? "PARKED" : "REVEAL",
            viewerId: viewerIdRef.current,
            targetViewerId: measuredTarget ? viewerIdRef.current : null,
            target: measuredTarget ? {
              left: measuredTarget.left,
              top: measuredTarget.top,
              right: measuredTarget.left + measuredTarget.width,
              bottom: measuredTarget.top + measuredTarget.height,
            } : null,
            revealCenterAvailable: card.phase !== "reveal" || center !== null && !framePlacementUnavailable,
            revealPainted: safeRevealPainted,
          });
          const waitingRevealWithTarget = card.phase === "reveal" && card.awaitingParkingTarget
            && Boolean(measuredTarget) && center !== null && !framePlacementUnavailable && safeRevealPainted;
          const reducedMotion = waitingRevealWithTarget && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          return {
            ...card,
            parkingTargetViewerId: measuredTarget ? viewerIdRef.current : card.parkingTargetViewerId,
            phase: waitingRevealWithTarget ? reducedMotion ? "parked" as const : "move" as const : card.phase,
            target,
            rect: waitingRevealWithTarget ? target
            : card.phase === "reveal" ? center ?? card.rect
              : card.phase === "move" ? measuredTarget ? target : renderedRect ?? card.rect
                : measuredTarget ? target : card.rect,
            moveStartedAtMs: card.phase !== "move" ? card.moveStartedAtMs
              : measuredTarget ? now
                : null,
            moveRemainingMs: card.phase !== "move" ? card.moveRemainingMs
              : moveRemainingMs,
            ...(waitingRevealWithTarget ? {
              awaitingParkingTarget: false,
              moveStartedAtMs: reducedMotion ? null : now,
              moveRemainingMs: reducedMotion ? 0 : MOVE_DURATION_MS,
            } : {}),
            layoutPending: !phaseReady,
            layoutChangeReason: waitingRevealWithTarget
              ? reducedMotion ? "four-second-reveal-complete-reduced-motion" : "author-parking-anchor-recovered"
              : measuredTarget ? "viewport-resize-author-anchor-measured" : "author-parking-unavailable-awaiting-remeasure",
          };
        });
        const layoutPending = cards.some((card) => card.layoutPending);
        if (layoutPending && sampledFrames < 8) {
          resizeFrame = window.requestAnimationFrame(measureWhenSettled);
          return;
        }
        committedLayoutSignature = layoutSignature;
        pendingLayoutSignature = "";
        const unchanged = Boolean(current.center && center && cardRectsMatch(current.center, center))
          && cards.length === current.cards.length
          && current.layoutPending === layoutPending
          && cards.every((card, index) => card.eventId === current.cards[index].eventId
            && card.phase === current.cards[index].phase
            && cardRectsMatch(card.rect, current.cards[index].rect)
            && cardRectsMatch(card.target, current.cards[index].target));
        if (unchanged) return;
        const next = {
          ...current,
          center: center ?? (framePlacementUnavailable ? pendingCenter : null),
          cards: framePlacementUnavailable ? cards.map((card) => card.eventId === currentAction.publicCardEffectFrame?.eventId
            && card.phase === "reveal"
            ? { ...card, layoutPending: true, layoutChangeReason: "public-effect-frame-awaiting-h4-safe-geometry" }
            : card) : cards,
          suppressTransitions: true,
          layoutPending,
          framePlacementUnavailable,
        };
        journeyRef.current = next;
        setJourney(next);
        for (const card of current.cards) {
          const nextCard = next.cards.find((candidate) => candidate.eventId === card.eventId);
          const expectedFrame = currentAction.publicCardEffectFrame?.eventId === card.eventId
            ? currentAction.publicCardEffectFrame : undefined;
          const revealHoldComplete = card.phase === "reveal" && card.awaitingParkingTarget
            && (card.revealRemainingMs ?? STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS) <= 0
            && (card.revealElapsedMs ?? 0) >= STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS - 1;
          if (!revealHoldComplete || !nextCard || nextCard.layoutPending
            || nextCard.phase !== "move" && nextCard.phase !== "parked") continue;
          const safelyPainted = expectedFrame ? revealPaintResults.get(card.eventId) === true : true;
          if (safelyPainted) notifyRevealCompletedOnce(card.eventId, card.cardFace.id);
        }
      };
      resizeFrame = window.requestAnimationFrame(measureWhenSettled);
    };
    if (journey.layoutPending) {
      const schedulePlacementRetry = () => {
        placementRetryTimer = window.setTimeout(() => {
          const latest = journeyRef.current;
          if (latest.scopeKey !== scopeKey || !latest.layoutPending || placementRetryAttempts >= 5) return;
          placementRetryAttempts += 1;
          reflow(true);
          if (placementRetryAttempts < 5) schedulePlacementRetry();
        }, 2400);
      };
      schedulePlacementRetry();
    }
    layoutObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => reflow());
    observeLayout();
    const shell = document.querySelector<HTMLElement>(".game-shell");
    mutationObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver((records) => {
      const relevantSelectors = ["[data-player-anchor]", "[data-equipment-id]", ...parkingSelectors(),
        ...(watchesKirinAnnouncement ? ["[data-public-card-announcement='true']"] : [])];
      const containsRelevantLayout = (node: Node) => node instanceof Element
        && (relevantSelectors.some((selector) => node.matches(selector) || Boolean(node.querySelector(selector))));
      if (records.some((record) => record.type === "attributes"
        ? record.target instanceof Element && containsRelevantLayout(record.target)
        : [...record.addedNodes, ...record.removedNodes].some(containsRelevantLayout))) {
        observeLayout();
        reflow();
      }
    });
    if (shell) mutationObserver?.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-player-anchor", "class", "style", "hidden"] });
    if ((isBumperHarvest || watchesKirinAnnouncement) && typeof MutationObserver !== "undefined") {
      const announcementLayoutSignature = () => [...document.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']")]
        .map((element) => {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          return [style.display, style.visibility, rect.left, rect.top, rect.width, rect.height]
            .map((value) => typeof value === "number" ? Math.round(value * 2) / 2 : value)
            .join(":");
        }).join("|");
      let previousAnnouncementSignature = announcementLayoutSignature();
      announcementObserver = new MutationObserver(() => {
        const nextSignature = announcementLayoutSignature();
        if (nextSignature === previousAnnouncementSignature) return;
        previousAnnouncementSignature = nextSignature;
        reflow();
      });
      for (const announcement of document.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']")) {
        announcementObserver.observe(announcement, { attributes: true, attributeFilter: ["style"] });
      }
    }
    return () => {
      layoutObserver?.disconnect();
      mutationObserver?.disconnect();
      announcementObserver?.disconnect();
      window.cancelAnimationFrame(resizeFrame);
      window.clearTimeout(placementRetryTimer);
    };
  }, [action.publicCardEffectFrame?.effectId, journeyEnabled, harvestChoiceActive, harvestPoolAboveRoot, harvestRootPoolVisible, harvestPoolReadOnly, isBumperHarvest, journey.layoutPending, journey.scopeKey, hasLocalKirinMaterialParking, scopeKey, sharedPublicStage?.layout.identity, sharedPublicStage?.revealReady, placementFailureReporter, notifyRevealCompletedOnce]);

  const currentCard = activeCard ?? journey.cards.find((card) => card.eventId === activeEventId) ?? null;
  const allParked = !journey.layoutPending && journey.cards.length > 0 && journey.cards.every((card) => card.phase === "parked");
  // A viewer switch changes the seat projection before the layout effect has
  // measured the new author's anchor. Never paint a previous viewer's card
  // coordinates against the new roster, even for one rendered frame.
  const viewerLayoutPending = journey.scopeKey === scopeKey && journey.viewerId !== viewerId;
  const publicCopyViewerGeometryReady = journey.scopeKey === scopeKey
    && journey.viewerId === viewerId
    && (primaryJourneyCard?.phase === "move" || primaryJourneyCard?.phase === "parked"
      ? primaryNonRevealTargetReady : journey.center !== null);
  useLayoutEffect(() => {
    const historyCards = [...document.querySelectorAll<HTMLElement>(".public-card-display-journey.is-harvest-history-passive [data-public-card-harvest-history-parked='true']")];
    for (const card of historyCards) {
      card.style.removeProperty("--harvest-inspector-peek-x");
      card.style.removeProperty("--harvest-inspector-peek-y");
      delete card.dataset.publicCardHarvestHistoryPeek;
    }
    if (!historyOnly) return;
    const inspector = document.querySelector<HTMLElement>(".opponent-inspection-floating-shell");
    const inspectorRect = inspector?.getBoundingClientRect();
    if (!inspectorRect || inspectorRect.width <= 0 || inspectorRect.height <= 0) return;
    const protectedRects = [...document.querySelectorAll<HTMLElement>([
      ".opponent-player-card", ".player-square", ".visible-countdown", ".stage-system-cluster",
      ".public-activity-chip", ".harvest-choice-panel", ".public-card-display-journey-copy",
      ".local-player-dock", ".local-hand-rail", ".test-view-switch-button", ".opponent-seat-inspect-button",
      ".opponent-player-name-strip", ".opponent-status-equipment-strip", ".opponent-hp-chip",
    ].join(", "))]
      .filter((element) => element !== inspector && !inspector.contains(element))
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
    const intersectionArea = (first: DOMRect | { left: number; top: number; width: number; height: number }, second: DOMRect) =>
      Math.max(0, Math.min(first.left + first.width, second.right) - Math.max(first.left, second.left))
      * Math.max(0, Math.min(first.top + first.height, second.bottom) - Math.max(first.top, second.top));
    for (const card of historyCards) {
      const rect = card.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || intersectionArea(rect, inspectorRect) <= 0) continue;
      const leftFirst = rect.left + rect.width / 2 < inspectorRect.left + inspectorRect.width / 2;
      const aboveFirst = rect.top + rect.height / 2 < inspectorRect.top + inspectorRect.height / 2;
      const offsets = [
        ...(leftFirst ? [{ x: -8, y: 0 }, { x: 8, y: 0 }] : [{ x: 8, y: 0 }, { x: -8, y: 0 }]),
        ...(aboveFirst ? [{ x: 0, y: -8 }, { x: 0, y: 8 }] : [{ x: 0, y: 8 }, { x: 0, y: -8 }]),
      ];
      const baseVisibleArea = rect.width * rect.height - intersectionArea(rect, inspectorRect);
      const best = offsets.map((offset) => ({
        ...offset,
        rect: { left: rect.left + offset.x, top: rect.top + offset.y, width: rect.width, height: rect.height },
      })).filter(({ rect: candidate }) => candidate.left >= 2 && candidate.top >= 2
        && candidate.left + candidate.width <= window.innerWidth - 2
        && candidate.top + candidate.height <= window.innerHeight - 2
        && protectedRects.every((obstacle) => !rectsOverlap(candidate, obstacle, 1)))
        .map((candidate) => ({ ...candidate, visibleArea: rect.width * rect.height - intersectionArea(candidate.rect, inspectorRect) }))
        .sort((first, second) => second.visibleArea - first.visibleArea)[0];
      if (!best || best.visibleArea <= baseVisibleArea + 1) continue;
      card.style.setProperty("--harvest-inspector-peek-x", `${best.x}px`);
      card.style.setProperty("--harvest-inspector-peek-y", `${best.y}px`);
      card.dataset.publicCardHarvestHistoryPeek = `${best.x},${best.y}`;
    }
    return () => {
      for (const card of historyCards) {
        card.style.removeProperty("--harvest-inspector-peek-x");
        card.style.removeProperty("--harvest-inspector-peek-y");
        delete card.dataset.publicCardHarvestHistoryPeek;
      }
    };
  }, [historyOnly, journey.cards, viewerId]);
  useEffect(() => {
    if (!journeyEnabled || journey.scopeKey !== scopeKey) return;
    for (const card of journey.cards) {
      if (card.phase !== "parked" || card.layoutPending || parkedNotifiedEventIdsRef.current.has(card.eventId)) continue;
      parkedNotifiedEventIdsRef.current.add(card.eventId);
      onJourneyEventParked?.(card.eventId,
        action.zoneTransition?.eventId === card.eventId ? action.zoneTransition : undefined);
    }
  }, [journeyEnabled, journey.cards, journey.layoutPending, journey.scopeKey, onJourneyEventParked, scopeKey]);
  useEffect(() => {
    if (!journeyEnabled || journey.scopeKey !== scopeKey) return;
    const record = () => {
      const elements = [...document.querySelectorAll<HTMLElement>("[data-public-card-journey-event-id]")];
      for (const card of journey.cards) {
        if (card.phase === "queued") continue;
        const element = elements.find((candidate) => candidate.dataset.publicCardJourneyEventId === card.eventId);
        const rect = element?.getBoundingClientRect();
        const actorAnchors = [...document.querySelectorAll<HTMLElement>("[data-player-anchor]")]
          .filter((candidate) => candidate.dataset.playerAnchor === card.actorId);
        const playerAnchor = actorAnchors.find((candidate) => candidate.classList.contains("local-player-dock"))
          ?? actorAnchors.find((candidate) => {
            const anchorRect = candidate.getBoundingClientRect();
            return anchorRect.width > 0 && anchorRect.height > 0;
          });
        const anchor = playerAnchor?.querySelector<HTMLElement>(".local-hero-card, .opponent-hero-target, .opponent-hero-card") ?? playerAnchor;
        const anchorBounds = anchor?.getBoundingClientRect();
        const anchorRect = anchorBounds ? {
          left: Math.round(anchorBounds.left * 10) / 10,
          top: Math.round(anchorBounds.top * 10) / 10,
          width: Math.round(anchorBounds.width * 10) / 10,
          height: Math.round(anchorBounds.height * 10) / 10,
        } : null;
        const actualCardRect = rect && (!card.layoutPending || card.phase === "reveal") ? {
          left: Math.round(rect.left * 10) / 10,
          top: Math.round(rect.top * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        } : null;
        const targetParkingRect = card.layoutPending ? null : {
          left: Math.round(card.target.left * 10) / 10,
          top: Math.round(card.target.top * 10) / 10,
          width: card.target.width,
          height: card.target.height,
        };
        const revealElapsedMs = card.phase === "reveal" && card.revealStartedAtMs != null
          ? (card.revealElapsedMs ?? 0) + Math.max(0, performance.now() - card.revealStartedAtMs)
          : card.revealElapsedMs ?? 0;
        const roundedElapsedMs = Math.round(revealElapsedMs);
        const pendingLayout = Boolean(card.layoutPending || viewerLayoutPending);
        const signature = JSON.stringify([card.phase, actualCardRect, targetParkingRect, viewerId, journey.viewerId, anchorRect, pendingLayout, card.revealStartedAtIso, roundedElapsedMs, card.layoutChangeReason]);
        if (traceSignaturesRef.current.get(card.eventId) === signature) continue;
        traceSignaturesRef.current.set(card.eventId, signature);
        recordAttackDodgeUxTrace("public-card-journey", {
          rendererKind: "single-target-journey",
          motionType: motion?.type ?? null,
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
          layoutViewerId: journey.viewerId,
          anchorId: playerAnchor?.dataset.playerAnchor ?? null,
          anchorKind: playerAnchor?.classList.contains("local-player-dock") ? "local-hero" : playerAnchor ? "opponent-seat" : null,
          anchorRect,
          pendingLayout,
          cardLayoutPending: Boolean(card.layoutPending),
          publicCardId: card.cardFace.id,
          interactionTargetId: action.targetId,
          cardKind: card.cardFace.kind,
          visualPhase: card.phase.toUpperCase(),
          cardRect: actualCardRect,
          actualCardRect,
          targetParkingRect,
          revealStartedAt: card.revealStartedAtIso ?? null,
          revealElapsedMs: roundedElapsedMs,
          layoutChangeReason: card.layoutChangeReason ?? (card.phase === "reveal"
            ? "full-size-centre-reveal"
            : card.phase === "move" ? "four-second-reveal-complete" : "seat-parking-complete"),
        });
      }
    };
    record();
    if (!journey.cards.some((card) => card.phase === "reveal" || card.phase === "move")) return;
    const interval = window.setInterval(record, 500);
    return () => window.clearInterval(interval);
  }, [action.targetId, journeyEnabled, journey.cards, journey.layoutPending, journey.scopeKey, journey.viewerId, scopeKey, viewerId, viewerLayoutPending]);
  const currentPublicCard = currentCard?.cardFace ?? action.cardFace ?? null;
  const groupRootStageOwnsCopy = motion?.type === "group-root" && !action.phaseNotice?.includes("NEGATION");
  const groupRootCenterIsStillOccupied = motion?.type === "group-root"
    && journey.cards.some((card) => card.phase === "reveal" || card.phase === "move");
  const announcementAnchorCard = groupRootStageOwnsCopy
    ? journey.cards.find((card) => card.eventId === action.rootEventId) ?? currentCard
    : currentCard;
  const dismantleSettlementAnnouncementEventId = action.settlement?.outcome === "DISMANTLE_RESOLVED"
    ? action.settlement.eventId
    : null;
  const announcementEventId = groupRootStageOwnsCopy
    ? action.settlement?.eventId ?? action.rootEventId
    : dismantleSettlementAnnouncementEventId ?? activeEventId;
  const publicEffectFrameOwnsAnnouncementAnchor = (action.publicCardEffectFrame?.effectId === "hua_tuo_prodigal_healer"
    || action.publicCardEffectFrame?.effectId === "hua_tuo_first_aid"
    || action.publicCardEffectFrame?.effectId === "gan_ning_qixi"
    || action.publicCardEffectFrame?.effectId === "yue_jin_dauntless"
    || action.publicCardEffectFrame?.effectId === "lady_gan_divine_wisdom"
    || action.publicCardEffectFrame?.effectId === "sun_quan_zhiheng"
    || action.publicCardEffectFrame?.effectId === "sun_shangxiang_betrothment"
    || Boolean(publicVisibleHoldPolicyFor(action, roomCode, viewerId, action.rootEventId, action.cardFace?.id ?? ""))
    || action.publicCardEffectFrame?.effectId === "serpent_spear_attack") && motion?.type !== "lust-cost";
  const currentNotice = groupRootStageOwnsCopy
    ? action.ariaLabel
    : currentCard?.ariaLabel ?? action.publicNotice ?? action.ariaLabel;
  const announcementCopy = publicCardAnnouncementCopy(
    action,
    currentNotice,
    groupRootStageOwnsCopy ? sourceName : currentCard?.actorName ?? sourceName,
    groupRootStageOwnsCopy ? action.sourceId : currentCard?.actorId ?? action.sourceId,
    sourceName,
    targetName,
    compactPlayerNamesById,
    announcementEventId,
  );
  const negationNarration = action.publicNegationNarration;
  const negationNarrationOwnsCopy = publicNegationNarrationOwnsCopy(action);
  const committedFactCopy = publicCardCommittedFactCopy(action, announcementCopy);
  const interactionNarrationOwnsCopy = Boolean(action.publicInteractionNarration
    && committedFactCopy.message === action.publicInteractionNarration.headline);
  const dismantleFaceCopy = committedFactCopy.dismantleCardFace;
  const displayedAnnouncementEventId = dismantleFaceCopy?.settlementEventId
    ?? negationNarration?.eventId ?? action.publicInteractionNarration?.eventId ?? announcementEventId;
  const markedResponseId = committedFactCopy.responseEventId;
  const matchedCurrentResponseNodes = markedResponseId
    ? action.responses?.filter((response) => response.eventId === markedResponseId) ?? []
    : [];
  const matchedCurrentResponse = matchedCurrentResponseNodes.length === 1 ? matchedCurrentResponseNodes[0] : null;
  const resolvedResponseCopy = markedResponseId && !dismantleFaceCopy
    && markedResponseId === displayedAnnouncementEventId
    && action.publicCounterRead?.eventId === markedResponseId && !action.publicCounterRead.exiting
    && currentCard?.eventId === markedResponseId && matchedCurrentResponse
    && currentCard.actorId === matchedCurrentResponse.actorId
    && currentCard.cardFace.id === matchedCurrentResponse.cardFace?.id
    ? {
      eventId: markedResponseId!,
      message: committedFactCopy.message,
      segments: committedFactCopy.segments,
      compactMessage: committedFactCopy.compactMessage,
      accessibleLabel: committedFactCopy.accessibleLabel,
    }
    : undefined;
  const responseCopyEvidence = action.publicCounterRead ? {
    selectedEventId: currentCard?.eventId ?? announcementEventId,
    responseEventId: matchedCurrentResponse?.eventId ?? null,
    settlementEventId: action.settlement?.eventId ?? null,
    counterReadEventId: action.publicCounterRead.eventId,
    actorMatches: matchedCurrentResponse ? currentCard?.actorId === matchedCurrentResponse.actorId : false,
    facePresent: Boolean(matchedCurrentResponse?.cardFace?.id),
    faceKindMatches: matchedCurrentResponse?.cardFace?.kind === "Negation",
    faceValid: Boolean(matchedCurrentResponse?.cardFace && publicH4CardFaceReference(matchedCurrentResponse.cardFace)),
    formatterBranch: committedFactCopy.responseEventId ? "negation-proof-copy" as const : "fallback" as const,
    markerMatches: Boolean(committedFactCopy.responseEventId && committedFactCopy.responseEventId === displayedAnnouncementEventId),
  } : undefined;
  const announcement = committedFactCopy.message;
  const compactAnnouncement = committedFactCopy.compactMessage;
  useEffect(() => {
    const settlementEventId = action.settlement?.eventId;
    if (!journeyEnabled || journey.scopeKey !== scopeKey || !allParked || !settlementEventId
      || notifiedSettlementEventIdRef.current === settlementEventId) return;
    notifiedSettlementEventIdRef.current = settlementEventId;
    onJourneySettled?.(settlementEventId);
  }, [action.settlement?.eventId, allParked, journeyEnabled, journey.scopeKey, onJourneySettled, scopeKey]);
  const ownershipCards = [
    ...journey.cards.filter((card) => card.phase !== "queued").map((card) => ({
    eventId: card.eventId,
    cardIds: (card.cardFaces ?? [card.cardFace]).map((face) => face.id).sort(),
    })),
  ].sort((left, right) => left.eventId.localeCompare(right.eventId));
  const ownershipCardsSignature = JSON.stringify(ownershipCards);
  const ownershipScopeKey = Boolean(sourceName) && journey.scopeKey === scopeKey
    && ownershipCards.length > 0
    ? [ownershipIdentity, scopeKey].join("\u001f")
    : null;
  const ownershipScopeGeneration = ownershipScopeKey ? [ownershipScopeKey, viewerId].join("\u001f") : null;
  const lastPublishedOwnershipRef = useRef<{ generation: string; signature: string } | null>(null);
  useLayoutEffect(() => {
    if (!ownershipScopeKey || !ownershipScopeGeneration) return;
    const previous = lastPublishedOwnershipRef.current;
    if (previous?.generation === ownershipScopeGeneration && previous.signature === ownershipCardsSignature) return;
    lastPublishedOwnershipRef.current = { generation: ownershipScopeGeneration, signature: ownershipCardsSignature };
    // Ownership is a semantic event/card fact. Geometry can temporarily be
    // pending without changing the Journey owner.
    onJourneyOwnershipChange?.(roomCode, ownershipIdentity, viewerId, ownershipScopeGeneration, true, ownershipCards);
  }, [onJourneyOwnershipChange, ownershipCards, ownershipCardsSignature, ownershipIdentity, ownershipScopeGeneration, ownershipScopeKey, roomCode, viewerId]);
  useLayoutEffect(() => {
    if (!ownershipScopeKey || !ownershipScopeGeneration) return;
    return () => {
      if (lastPublishedOwnershipRef.current?.generation !== ownershipScopeGeneration) return;
      lastPublishedOwnershipRef.current = null;
      onJourneyOwnershipChange?.(roomCode, ownershipIdentity, viewerId, ownershipScopeGeneration, false, []);
    };
  }, [onJourneyOwnershipChange, ownershipIdentity, ownershipScopeGeneration, ownershipScopeKey, roomCode, viewerId]);
  if (!journeyEnabled || !sourceName || journey.scopeKey !== scopeKey
    || !journey.center && !journey.framePlacementUnavailable && !primaryNonRevealTargetReady) return null;
  return <section
    className={`public-card-display public-card-display-journey${harvestPoolAboveRoot ? " is-harvest-pool-active" : ""}${historyOnly ? " is-harvest-history-passive" : ""}${showNegationChainOrdinals ? " is-negation-chain-ordinal" : ""}${action.settlement?.exiting || action.publicCounterRead?.exiting ? " is-exiting" : ""}${journey.suppressTransitions ? " is-reflowing" : ""}${journey.layoutPending ? " is-layout-pending" : ""}${viewerLayoutPending ? " is-viewer-layout-pending" : ""}`}
    data-public-card-display="true"
    data-public-card-renderer-kind="single-target-journey"
    data-public-card-ready="true"
    data-public-card-action-key={action.key}
    data-public-card-room-id={roomCode}
    data-public-card-interaction-id={action.interactionId ?? undefined}
    data-public-card-motion={motion?.type ?? "single-target"}
    data-public-card-kind={action.cardKind}
    data-public-card-viewer-id={viewerId}
    data-public-card-layout-pending={sharedStageLayoutPending || viewerLayoutPending ? "true" : "false"}
    data-public-card-effect-frame-placement={journey.framePlacementUnavailable ? "no-fit-awaiting-safe-geometry" : undefined}
    data-public-card-layout-viewer-id={journey.viewerId || undefined}
    data-public-card-harvest-active={harvestRootPoolVisible ? "true" : undefined}
    data-public-card-harvest-history-passive={historyOnly ? "true" : undefined}
    data-public-card-ordinal-context={showNegationChainOrdinals ? "negation-chain" : undefined}
    data-public-card-event-id={activeEventId}
    data-public-card-root-event-id={action.rootEventId}
    data-public-card-root-card-id={action.cardFace?.id}
    data-public-card-id={currentPublicCard?.id}
    data-public-card-actor-id={currentCard?.actorId ?? action.sourceId}
    data-public-card-source-id={action.sourceId}
    data-public-card-target-id={action.targetId ?? undefined}
    data-public-card-negation-outcome={(motion?.type === "negation" || showNegationChainOrdinals) && allParked ? action.settlement?.outcome : undefined}
    data-public-card-settlement-outcome={allParked ? action.settlement?.outcome : undefined}
    data-public-card-settlement-event-id={action.settlement?.eventId}
    data-public-card-settlement-source-zone={allParked ? action.settlement?.targetCardMovement?.sourceZone : undefined}
    data-public-card-settlement-destination-zone={allParked ? action.settlement?.targetCardMovement?.destinationZone : undefined}
    data-public-card-settlement-affected-card-owner-id={allParked ? action.settlement?.targetCardMovement?.affectedCardOwnerId ?? "none" : undefined}
    data-public-card-settlement-destination-owner-id={allParked ? action.settlement?.targetCardMovement?.destinationOwnerId ?? "none" : undefined}
    data-public-card-settlement-card-id={allParked ? publicSettlementCardFaceId(action, dismantleFaceCopy) : undefined}
  >
    {journey.cards.filter((card) => card.phase !== "queued").map((card) => {
      const isCurrent = card.eventId === activeEventId;
      const responseHistoryOwnedCardIds = responseHistoryOwnershipByEventId.get(card.eventId);
      const responseCardIds = card.cardFaces ?? [card.cardFace];
      const responseHistoryOwnershipAcknowledged = Boolean(responseHistoryOwnedCardIds
        && responseCardIds.length > 0
        && responseCardIds.every((face) => responseHistoryOwnedCardIds.has(face.id)));
      const responseHistoryOwnerPending = isBumperHarvest
        && card.role === "response"
        && responseHistoryEventIds.has(card.eventId)
        && !activeResponseEventIds.has(card.eventId)
        && !responseHistoryOwnershipAcknowledged;
      const singleTargetRoot = motion?.type === "single-target"
        && (action.cardKind === "Steal" || action.cardKind === "Dismantle")
        && card.role === "root"
        && card.eventId === action.rootEventId
        && card.actorId === action.sourceId
        && card.cardFace.id === action.cardFace?.id;
      const authorReservation = singleTargetRoot && card.parkingTargetViewerId === viewerId
        ? card.target
        : null;
      return <PublicJourneyCard
        key={card.eventId}
        card={card}
        sharedStageIdentity={{ roomId: roomCode, scopeId: action.rootEventId, interactionId: action.interactionId, viewerId }}
        visualPlacementUnavailable={Boolean(journey.framePlacementUnavailable
          && card.eventId === action.publicCardEffectFrame?.eventId && card.phase === "reveal")}
        parkingTargetKnown={!card.layoutPending}
        preservePendingParking={Boolean(singleTargetRoot && card.phase === "parked" && card.layoutPending
          && card.parkingTargetViewerId === viewerId && !viewerLayoutPending)}
        authorReservation={authorReservation}
        onInspectCard={historyOnly ? undefined : onInspectCard}
        size={card.rect.width < REVEAL_CARD.width ? "thumbnail" : "reveal"}
        className={`${isCurrent ? "is-current" : "is-prior"}${responseHistoryOwnerPending ? " is-response-history-owner-pending" : ""}`}
        primary={isCurrent}
        showOrdinal={showNegationChainOrdinals || isBumperHarvest && card.phase === "parked"}
        ordinalContext={showNegationChainOrdinals ? "negation-chain" : undefined}
        harvestHistory={isBumperHarvest}
        passive={historyOnly}
        harvestRootParked={(harvestRootPoolVisible || harvestChoiceActive && isBumperHarvest)
          && card.role === "root" && card.phase === "parked"}
        lustCostFrame={action.motion?.type === "lust-cost" && card.role === "root" ? action.lustCostFrame : undefined}
        zoneTransition={hasExactZoneTransitionClaim(action, card.eventId, card.cardFace.id) ? action.zoneTransition : undefined}
        publicCardEffectFrame={card.role === "root" && card.eventId === action.publicCardEffectFrame?.eventId
          ? action.publicCardEffectFrame : undefined}
        visibleHoldPolicy={card.phase === "reveal"
          ? publicVisibleHoldPolicyFor(action, roomCode, viewerId, card.eventId, card.cardFace.id) ?? undefined
          : undefined}
        parkedEffectLabel={card.actorId === viewerId ? card.parkedPublicEffect?.title : undefined}
      />;
    })}
    <ol className="duel-public-card-history-accessible" aria-label={showNegationChainOrdinals ? "Chronological Negation chain history" : "Chronological public card history"}>
      {incoming.map((event) => <li key={event.eventId} value={showNegationChainOrdinals || isBumperHarvest ? event.globalOrdinal : undefined}>
        {showNegationChainOrdinals
          ? `Negation chain step ${event.globalOrdinal}: ${event.ariaLabel}`
          : isBumperHarvest ? `Public card event ${event.globalOrdinal}: ${event.ariaLabel}` : event.ariaLabel}
      </li>)}
    </ol>
    {!historyOnly && !suppressAnnouncement && <PublicCardAnnouncement
      stagePrimaryEventId={harvestStagePrimaryEventId}
      h4Owner="PublicCardDisplay"
      h4PublicSequence={negationNarration?.publicSequence ?? action.publicInteractionNarration?.publicSequence}
      publicSequenceForEvent={publicSequenceForEvent}
      eventId={dismantleFaceCopy?.settlementEventId ?? negationNarration?.eventId ?? action.publicInteractionNarration?.eventId ?? (motion?.type === "lust-cost" && action.lustCostFrame ? action.lustCostFrame.activationEventId : announcementEventId)}
      pendingVisibleHoldPolicy={activeCard?.phase === "reveal" && displayedAnnouncementEventId === activeCard.eventId
        ? publicVisibleHoldPolicyFor(action, roomCode, viewerId, activeCard.eventId, activeCard.cardFace.id)
        : undefined}
      eventCopyKey={publicCardAnnouncementCopyKey(
        action,
        displayedAnnouncementEventId,
        negationNarration?.actorId ?? action.publicInteractionNarration?.actorId ?? (groupRootStageOwnsCopy ? action.sourceId : currentCard?.actorId ?? action.sourceId),
        roomCode,
      )}
      announcementIdentity={action.publicAnnouncementIdentity}
      geometryKey={publicAnnouncementGeometryKey(roomCode, viewerId)}
      copyLifecycleStage={publicCardAnnouncementLifecycleStage(action)}
      placementKey={`${publicCardAnnouncementPlacementKey(action)}${harvestPoolVisible ? ":harvest-public-pool" : ""}`}
      viewerLayoutKey={harvestPoolVisible ? "public-harvest" : viewerId}
      anchorEventId={harvestPoolVisible || groupRootStageOwnsCopy
        ? null
        : dismantleFaceCopy ? activeEventId
          : publicEffectFrameOwnsAnnouncementAnchor ? null : activeEventId}
      phase={harvestPoolVisible || publicEffectFrameOwnsAnnouncementAnchor ? "static" : announcementAnchorCard?.phase ?? "static"}
      message={announcement}
      segments={committedFactCopy.segments}
      compactMessage={compactAnnouncement}
      accessibleLabel={committedFactCopy.accessibleLabel}
      resolvedResponseCopy={resolvedResponseCopy}
      responseCopyEvidence={responseCopyEvidence}
      dismantleCardFace={dismantleFaceCopy}
      supportingMessage={dismantleFaceCopy || !negationNarrationOwnsCopy ? undefined : negationNarration?.supportingMessage}
      compactSupportingMessage={dismantleFaceCopy || !negationNarrationOwnsCopy ? undefined : negationNarration?.compactSupportingMessage}
      presentationNarration={dismantleFaceCopy || !interactionNarrationOwnsCopy ? undefined : action.publicInteractionNarration}
      negationNarration={dismantleFaceCopy || !negationNarrationOwnsCopy ? undefined : negationNarration}
      fallbackCardRect={journey.framePlacementUnavailable ? null : harvestPoolVisible
        ? journey.center
      : motion?.type === "lust-cost" && journey.center
        ? battlefieldLustDuelAnnouncementAnchor(journey.center)
        : publicEffectFrameOwnsAnnouncementAnchor && journey.center && action.publicCardEffectFrame
          ? battlefieldPublicEffectFrame(journey.center, action.publicCardEffectFrame)
        : motion?.type === "group-root" && !groupRootCenterIsStillOccupied ? undefined : journey.center}
      phaseNotice={negationNarration || action.publicInteractionNarration ? undefined : action.phaseNotice}
      outcome={allParked ? action.settlement?.outcome : undefined}
      negationWaiting={Boolean(!dismantleFaceCopy && (negationNarration || !action.publicInteractionNarration && action.phaseNotice?.includes("NEGATION")))}
      stableCenterAnchor={motion?.type === "lust-cost"}
      keepCenterAnchorClear={publicEffectFrameOwnsAnnouncementAnchor && !journey.framePlacementUnavailable}
      stableHarvestAnchor={harvestPoolVisible}
      protectFirstParkedMiniature={protectFirstParkedMiniature}
      // The banner validates current-viewer geometry independently; thumbnail
      // parking must not hide this separately placeable public announcement.
      ignoreJourneyLayoutPending
      viewerGeometryReady={publicCopyViewerGeometryReady}
      preferredVerticalMode={harvestPoolVisible || publicEffectFrameOwnsAnnouncementAnchor ? "above" : motion?.type === "lust-cost" ? "below" : undefined}
    />}
  </section>;
}

type SingleTargetJourneyPhase = "queued" | "reveal" | "move" | "parked";

type SingleTargetJourneyCard = Omit<JourneyCard, "phase"> & {
  phase: SingleTargetJourneyPhase;
};

type SingleTargetJourneyState = {
  scopeKey: string;
  viewerId: string;
  harvestPoolReadOnly: boolean;
  showNegationChainOrdinals: boolean;
  cards: SingleTargetJourneyCard[];
  center: CardRect | null;
  suppressTransitions: boolean;
  layoutPending: boolean;
  framePlacementUnavailable?: boolean;
};
