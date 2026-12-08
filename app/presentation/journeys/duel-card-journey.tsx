"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Card } from "../../../game/model";
import type { CardRect, CompactPublicPlayerNames, JourneyCard, PublicCardDisplayAction, SeatHistoryCardParking } from "./contracts";
import { cardRectsMatch, DUEL_REVEAL_CARD, DUEL_REVEAL_HOLD_MS, MOVE_DURATION_MS, STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS } from "./journey-utils";
import { isAttackDodgeUxTraceActive, recordAttackDodgeUxTrace } from "../../attack-dodge-ux-trace";
import type { PublicCardJourneyServices } from "./runtime-contract";



type DuelJourneyEvent = Pick<JourneyCard,
  "eventId" | "actorId" | "actorName" | "cardFace" | "cardFaces" | "ariaLabel" | "publicNotice"
  | "publicNoticeSegments" | "publicNoticeCompact" | "publicCardEffectFrame" | "role" | "semanticLabel" | "globalOrdinal"
>;

type DuelJourneyPhase = "queued" | "reveal" | "move" | "parked";

type DuelJourneyCard = DuelJourneyEvent & {
  phase: DuelJourneyPhase;
  rect: CardRect;
  target: CardRect;
  parkingSide: SeatHistoryCardParking["side"];
  revealStartedAtMs: number | null;
  revealStartedAtIso: string | null;
  revealElapsedMs: number;
  revealRemainingMs: number;
  moveStartedAtMs: number | null;
  layoutPending: boolean;
  layoutChangeReason: string;
};

type DuelJourneyState = {
  scopeKey: string;
  viewerId: string;
  viewerSeat: number | null;
  cards: DuelJourneyCard[];
  center: CardRect | null;
  suppressTransitions: boolean;
  layoutPending: boolean;
};


function duelJourneyEvents(action: PublicCardDisplayAction, sourceName: string | null): DuelJourneyEvent[] {
  const events: DuelJourneyEvent[] = [];
  if (action.cardFace && sourceName) events.push({
    eventId: action.rootEventId,
    actorId: action.sourceId,
    actorName: sourceName,
    cardFace: action.cardFace,
    cardFaces: [action.cardFace],
    ...(action.publicCardEffectFrame?.eventId === action.rootEventId ? { publicCardEffectFrame: action.publicCardEffectFrame } : {}),
    ...(action.publicNoticeEventId === action.rootEventId && action.publicNotice ? {
      publicNotice: action.publicNotice,
      ...(action.publicNoticeSegments ? { publicNoticeSegments: action.publicNoticeSegments } : {}),
      ...(action.publicNoticeCompact ? { publicNoticeCompact: action.publicNoticeCompact } : {}),
    } : {}),
    ariaLabel: action.ariaLabel,
    role: "root",
    globalOrdinal: 1,
  });
  for (const response of action.responses ?? []) {
    const cardFaces = response.cardFaces ?? (response.cardFace ? [response.cardFace] : []);
    if (!cardFaces.length || !Number.isInteger(response.ordinal) || !response.ordinal || response.ordinal < 1) continue;
    events.push({
      eventId: response.eventId,
      actorId: response.actorId,
      actorName: response.actorName,
      cardFace: cardFaces[0],
      cardFaces,
      ...(response.publicCardEffectFrame ? { publicCardEffectFrame: response.publicCardEffectFrame } : {}),
      ...(response.publicNotice ? { publicNotice: response.publicNotice } : {}),
      ...(response.publicNoticeSegments ? { publicNoticeSegments: response.publicNoticeSegments } : {}),
      ...(response.publicNoticeCompact ? { publicNoticeCompact: response.publicNoticeCompact } : {}),
      ariaLabel: response.ariaLabel,
      role: "response",
      globalOrdinal: response.ordinal + 1,
      ...(response.semanticLabel ? { semanticLabel: response.semanticLabel } : {}),
    });
  }
  return events.sort((a, b) => (a.globalOrdinal ?? 0) - (b.globalOrdinal ?? 0));
}


function duelParkingTargets(events: readonly DuelJourneyEvent[], seatHistoryCardParking: PublicCardJourneyServices["seatHistoryCardParking"], existing: readonly DuelJourneyCard[] = []) {
  const priorById = new Map(existing.map((card) => [card.eventId, card]));
  const occupied: CardRect[] = [];
  const actorCounts = new Map<string, number>();
  const targets = new Map<string, SeatHistoryCardParking>();
  for (const event of events) {
    const previous = priorById.get(event.eventId);
    if (previous) {
      targets.set(event.eventId, { rect: previous.target, side: previous.parkingSide });
      occupied.push(previous.target);
      actorCounts.set(event.actorId, (actorCounts.get(event.actorId) ?? 0) + 1);
      continue;
    }
    const actorIndex = actorCounts.get(event.actorId) ?? 0;
    const target = seatHistoryCardParking(event.actorId, actorIndex, occupied);
    if (target) {
      targets.set(event.eventId, target);
      occupied.push(target.rect);
    }
    actorCounts.set(event.actorId, actorIndex + 1);
  }
  return targets;
}


function withFirstQueuedDuelReveal(cards: DuelJourneyCard[], center: CardRect, reason: string) {
  if (cards.some((card) => card.phase === "reveal" || card.phase === "move")) return cards;
  const next = cards.findIndex((card) => card.phase === "queued");
  if (next < 0) return cards;
  return cards.map((card, index) => index === next
    ? { ...card, phase: "reveal", rect: center, revealStartedAtMs: null, revealStartedAtIso: null, layoutChangeReason: reason }
    : card);
}


/**
 * A Duel's validated public event history is rendered once, with each card
 * parked in a fixed seat-front slot computed from its actual author anchor.
 */
export function DuelCardJourney({
  services,
  action,
  enabled,
  suppressAnnouncement = false,
  retainHistoryDuringInspection = false,
  sourceName,
  targetName,
  compactPlayerNamesById,
  roomCode,
  viewerId,
  publicSequenceForEvent,
  viewerSeat,
  resultReadRemainingMs,
  onInspectCard,
  onJourneyEventParked,
}: {
  services: PublicCardJourneyServices;
  action: PublicCardDisplayAction;
  enabled: boolean;
  suppressAnnouncement?: boolean;
  retainHistoryDuringInspection?: boolean;
  sourceName: string | null;
  targetName: string | null;
  compactPlayerNamesById: CompactPublicPlayerNames;
  roomCode: string;
  viewerId: string;
  publicSequenceForEvent?: (eventId: string) => number | undefined;
  viewerSeat: number | null;
  resultReadRemainingMs: number | null;
  onInspectCard?: (card: Card, trigger: HTMLButtonElement) => void;
  onJourneyEventParked?: (eventId: string) => void;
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
    hasPaintedLargePublicCard,
    observeUntilPublicCardFirstPaint,
    publicAnnouncementGeometryKey,
    publicCardAnnouncementCopy,
    publicCardAnnouncementCopyKey,
    publicCardAnnouncementLifecycleStage,
    publicCardAnnouncementPlacementKey,
    publicCardCommittedFactCopy,
    publicStageCoordinateSpaceForTable,
    publicStageRectToTableLocal,
    seatHistoryCardParking,
  } = services;
  const scopeKey = action.motion?.type === "duel" || action.motion?.type === "lust-duel" ? action.motion.scopeKey : action.rootEventId;
  const [journey, setJourney] = useState<DuelJourneyState>({ scopeKey: "", viewerId: "", viewerSeat: null, cards: [], center: null, suppressTransitions: false, layoutPending: false });
  const [settledLustFrameViewerKey, setSettledLustFrameViewerKey] = useState("");
  const [expiredLustSettlementEventId, setExpiredLustSettlementEventId] = useState<string | null>(null);
  const [firstVisibleLustSettlement, setFirstVisibleLustSettlement] = useState<{ eventId: string; visibleAt: number } | null>(null);
  const journeyRef = useRef(journey);
  const journeyDisplayRef = useRef<HTMLElement | null>(null);
  const paintedLustSettlementRef = useRef<{ eventId: string; visibleAt: number } | null>(null);
  const actionRef = useRef(action);
  const sourceNameRef = useRef(sourceName);
  const mountedRef = useRef(false);
  const enabledRef = useRef(enabled);
  const documentVisibleRef = useRef(true);
  const [documentVisible, setDocumentVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  const traceSignaturesRef = useRef(new Map<string, string>());
  const parkedNotifiedEventIdsRef = useRef(new Set<string>());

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
  useEffect(() => {
    const settlement = action.motion?.type === "lust-duel" ? action.settlement : undefined;
    if (!settlement || !enabled || journey.scopeKey !== scopeKey) return;
    const display = journeyDisplayRef.current;
    if (!display) return;
    let firstFrame = 0;
    let secondFrame = 0;
    const copyIsPaintedVisible = () => {
      const copy = display.querySelector<HTMLElement>("[data-public-card-announcement='true']");
      if (!copy || display.dataset.publicCardSettlementEventId !== settlement.eventId
        || copy.dataset.publicCardAnnouncementPositioned !== "true"
        || copy.dataset.publicCardAnnouncementFallback === "true"
        || copy.dataset.publicCardResult !== settlement.outcome
        || document.visibilityState !== "visible") return false;
      for (let element: HTMLElement | null = copy; element; element = element.parentElement) {
        const style = window.getComputedStyle(element);
        if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) <= 0) return false;
        if (element === display) break;
      }
      const rect = copy.getBoundingClientRect();
      const table = display.closest<HTMLElement>(".play-table");
      const tableRect = table?.getBoundingClientRect();
      return Boolean(tableRect && rect.width > 0 && rect.height > 0
        && rect.right > tableRect.left && rect.left < tableRect.right
        && rect.bottom > tableRect.top && rect.top < tableRect.bottom);
    };
    const recordFirstPaint = () => {
      if (paintedLustSettlementRef.current?.eventId === settlement.eventId || !copyIsPaintedVisible()) return;
      const visibleAt = performance.now();
      const firstVisible = { eventId: settlement.eventId, visibleAt };
      paintedLustSettlementRef.current = firstVisible;
      setFirstVisibleLustSettlement(firstVisible);
      observer.disconnect();
    };
    const schedulePaintCheck = () => {
      if (firstFrame || secondFrame) return;
      firstFrame = window.requestAnimationFrame(() => {
        firstFrame = 0;
        secondFrame = window.requestAnimationFrame(() => {
          secondFrame = 0;
          recordFirstPaint();
        });
      });
    };
    const observer = new MutationObserver(schedulePaintCheck);
    observer.observe(display, {
      attributes: true,
      attributeFilter: ["class", "data-public-card-layout-pending", "data-public-card-announcement-positioned", "data-public-card-announcement-fallback", "data-public-card-result", "style"],
      childList: true,
      subtree: true,
    });
    schedulePaintCheck();
    document.addEventListener("visibilitychange", schedulePaintCheck);
    window.addEventListener("resize", schedulePaintCheck);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", schedulePaintCheck);
      window.removeEventListener("resize", schedulePaintCheck);
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [action.motion?.type, action.settlement?.eventId, action.settlement?.outcome, enabled, journey.scopeKey, scopeKey]);
  useEffect(() => {
    const settlement = action.motion?.type === "lust-duel" ? action.settlement : undefined;
    const firstVisible = firstVisibleLustSettlement;
    if (!settlement || firstVisible?.eventId !== settlement.eventId
      || settlement.eventId === expiredLustSettlementEventId) return;
    const remainingMs = Math.max(0, 2000 - Math.max(0, performance.now() - firstVisible.visibleAt));
    const timer = window.setTimeout(() => setExpiredLustSettlementEventId(settlement.eventId), remainingMs);
    return () => window.clearTimeout(timer);
  }, [action.motion?.type, action.settlement?.eventId, expiredLustSettlementEventId, firstVisibleLustSettlement]);

  const incoming = duelJourneyEvents(action, sourceName);
  const responseSignature = incoming.map((event) => `${event.eventId}:${event.globalOrdinal ?? 0}:${event.publicCardEffectFrame?.eventId ?? ""}:${event.publicCardEffectFrame?.materials.map(({ card }) => card.id).join(",") ?? ""}`).join(";");
  const freshSignature = action.motion?.type === "duel" || action.motion?.type === "lust-duel" ? [...action.motion.freshEventIds].join(",") : "";
  const historyOnly = !enabled && retainHistoryDuringInspection;
  const journeyEnabled = enabled || historyOnly;
  useLayoutEffect(() => {
    const currentAction = actionRef.current;
    const currentMotion = currentAction.motion;
    const currentSourceName = sourceNameRef.current;
    if (!journeyEnabled || currentMotion?.type !== "duel" && currentMotion?.type !== "lust-duel" || !currentSourceName) return;

    const events = duelJourneyEvents(currentAction, currentSourceName);
    const fresh = new Set(currentMotion.freshEventIds);
    const latestFreshEvent = [...events].reverse().find((event) => fresh.has(event.eventId) && event.cardFace) ?? null;
    const latestFreshFrame = latestFreshEvent?.publicCardEffectFrame;
    const lustRootIsCurrent = latestFreshEvent?.role === "root"
      || (!latestFreshEvent && events.at(-1)?.role === "root");
    const center = latestFreshFrame
      ? battlefieldPublicEffectFrameCard(latestFreshFrame)
      : currentAction.publicCardEffectFrame && currentMotion.type === "lust-duel" && lustRootIsCurrent
      ? battlefieldPublicEffectFrameCard(currentAction.publicCardEffectFrame)
      : currentMotion.type === "lust-duel" && currentAction.lustCostFrame && lustRootIsCurrent
        ? battlefieldLustCostCard()
        : battlefieldCenterCard(DUEL_REVEAL_CARD);
    const previous = journeyRef.current;
    const sameInteraction = previous.scopeKey === scopeKey;
    const stationaryCenter = center ?? (sameInteraction ? previous.center : null);
    if (!stationaryCenter) return;
    const viewerChanged = sameInteraction && previous.viewerId !== viewerId;
    const preserveTargets = sameInteraction && !viewerChanged;
    const priorById = new Map(previous.cards.map((card) => [card.eventId, card]));
    const latestFreshEventId = latestFreshEvent?.eventId ?? null;
    const targets = duelParkingTargets(events, seatHistoryCardParking, preserveTargets ? previous.cards : []);
    const measuredTargetEventIds = new Set(targets.keys());
    const cards = events.flatMap((event) => {
      const old = priorById.get(event.eventId);
      const target = targets.get(event.eventId) ?? {
        rect: old?.target ?? stationaryCenter,
        side: old?.parkingSide ?? "top" as const,
      };
      if (old && preserveTargets) {
        const updated: DuelJourneyCard = {
          ...old,
          actorName: event.actorName,
          cardFace: event.cardFace,
          cardFaces: event.cardFaces,
          ariaLabel: event.ariaLabel,
          publicNotice: event.publicNotice,
          publicNoticeSegments: event.publicNoticeSegments,
          publicNoticeCompact: event.publicNoticeCompact,
          publicCardEffectFrame: event.publicCardEffectFrame,
          semanticLabel: event.semanticLabel,
          globalOrdinal: event.globalOrdinal,
          layoutPending: old.phase === "parked" && !actorParkedCard(event.actorId),
        };
        if (latestFreshEventId && old.eventId !== latestFreshEventId && old.phase === "reveal") {
          const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const measuredTarget = actorParkedCard(event.actorId);
          const elapsed = old.revealStartedAtMs == null ? 0 : Math.max(0, performance.now() - old.revealStartedAtMs);
          return [{
            ...updated,
            phase: !measuredTarget || reducedMotion ? "parked" : "move",
            rect: target.rect,
            target: target.rect,
            parkingSide: target.side,
            revealStartedAtMs: null,
            revealElapsedMs: (old.revealElapsedMs ?? 0) + elapsed,
            moveStartedAtMs: !measuredTarget || reducedMotion ? null : performance.now(),
            revealRemainingMs: 0,
            layoutPending: !measuredTarget,
            layoutChangeReason: "interrupted-by-new-committed-response",
          }];
        }
        return [updated];
      }
      if (old && viewerChanged) {
        const phase: DuelJourneyPhase = old.phase === "move" ? "parked" : old.phase;
        const hasMeasuredTarget = measuredTargetEventIds.has(event.eventId);
        return [{
          ...event,
          phase,
          rect: phase === "parked" ? target.rect : phase === "reveal" ? stationaryCenter : old.rect,
          target: target.rect,
          parkingSide: target.side,
          revealStartedAtMs: old.revealStartedAtMs,
          revealStartedAtIso: old.revealStartedAtIso,
          revealElapsedMs: old.revealElapsedMs ?? 0,
          revealRemainingMs: old.revealRemainingMs,
          moveStartedAtMs: null,
          layoutPending: phase === "parked" && !hasMeasuredTarget,
          layoutChangeReason: "viewer-switch",
        }];
      }
      const phase = fresh.has(event.eventId) && event.eventId === latestFreshEventId ? "reveal" as const : "parked" as const;
      const hasMeasuredTarget = measuredTargetEventIds.has(event.eventId);
      return [{
        ...event,
        phase,
        rect: phase === "reveal" ? stationaryCenter : target.rect,
        target: target.rect,
        parkingSide: target.side,
        revealStartedAtMs: null,
        revealStartedAtIso: null,
        revealElapsedMs: 0,
        revealRemainingMs: STANDARD_PUBLIC_CARD_REVEAL_HOLD_MS,
        moveStartedAtMs: null,
        layoutPending: phase === "parked" && !hasMeasuredTarget,
        layoutChangeReason: phase === "reveal" ? "public-event-committed" : viewerChanged ? "viewer-switch" : "public-event-restored",
      }];
    }).sort((a, b) => (a.globalOrdinal ?? 0) - (b.globalOrdinal ?? 0));
    const cardsWithReveal = viewerChanged ? cards : withFirstQueuedDuelReveal(cards, stationaryCenter, "public-event-committed");
    const layoutPending = cardsWithReveal.some((card) => card.layoutPending);
    const next: DuelJourneyState = {
      scopeKey,
      viewerId,
      viewerSeat,
      cards: cardsWithReveal,
      center: stationaryCenter,
      suppressTransitions: viewerChanged || previous.suppressTransitions || previous.layoutPending || layoutPending,
      layoutPending,
    };
    journeyRef.current = next;
    setJourney(next);
  }, [journeyEnabled, scopeKey, responseSignature, freshSignature, viewerId, viewerSeat]);

  const activeCard = journey.cards.find((card) => card.phase === "reveal")
    ?? [...journey.cards].reverse().find((card) => card.phase === "move")
    ?? null;
  const activeCardEventId = activeCard?.eventId ?? null;
  const activeCardPhase = activeCard?.phase ?? null;
  const activeCardRevealStartedAtMs = activeCard?.revealStartedAtMs ?? null;
  useEffect(() => {
    if (!enabled || !documentVisible || journey.scopeKey !== scopeKey || !activeCardEventId || activeCardPhase !== "reveal" || activeCardRevealStartedAtMs !== null) return;
    let lastFailureReason = "";
    const table = document.querySelector<HTMLElement>(".play-table");
    return observeUntilPublicCardFirstPaint(table, () => {
      let failureReason = "card-face-not-paint-enabled";
      const painted = hasPaintedLargePublicCard(activeCardEventId, DUEL_REVEAL_CARD, undefined, undefined,
        (reason) => { failureReason = reason; });
      if (!documentVisibleRef.current || document.visibilityState !== "visible") return false;
      if (!painted) {
        if (isAttackDodgeUxTraceActive() && failureReason !== lastFailureReason) {
          lastFailureReason = failureReason;
          recordAttackDodgeUxTrace("public-stage-reveal-first-paint", {
            reason: failureReason, eventId: activeCardEventId, timerStatus: "not-started", revealKind: "duel",
          });
        }
        return false;
      }
      const startedAtMs = performance.now();
      const startedAtIso = new Date().toISOString();
      setJourney((current) => {
        const card = current.cards.find((candidate) => candidate.eventId === activeCardEventId);
        if (current.scopeKey !== scopeKey || !card || card.phase !== "reveal" || card.revealStartedAtMs !== null) return current;
        const next = {
          ...current,
          cards: current.cards.map((candidate) => candidate.eventId === card.eventId
            ? { ...candidate, revealStartedAtMs: startedAtMs, revealStartedAtIso: startedAtIso, layoutChangeReason: "centre-card-presented" }
            : candidate),
        };
        journeyRef.current = next;
        return next;
      });
      if (isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("public-stage-reveal-first-paint", {
        reason: "paint-enabled-clock-started", eventId: activeCardEventId, timerStatus: "start-requested", revealKind: "duel",
      });
      return true;
    });
  }, [enabled, documentVisible, scopeKey, journey.scopeKey, activeCardEventId, activeCardPhase, activeCardRevealStartedAtMs]);

  const timerEventId = activeCard?.eventId ?? null;
  const timerPhase = activeCard?.phase ?? null;
  const revealStartedAtMs = activeCard?.revealStartedAtMs ?? null;
  useEffect(() => {
    if (!enabled || !documentVisible || journey.scopeKey !== scopeKey || !timerEventId || timerPhase !== "reveal" || revealStartedAtMs === null) return;
    const activeCardSnapshot = journey.cards.find((card) => card.eventId === timerEventId);
    const delay = Math.max(0, (activeCardSnapshot?.revealRemainingMs ?? DUEL_REVEAL_HOLD_MS)
      - (performance.now() - revealStartedAtMs));
    const timer = window.setTimeout(() => {
      if (!mountedRef.current) return;
      setJourney((current) => {
        const card = current.cards.find((candidate) => candidate.eventId === timerEventId);
        if (current.scopeKey !== scopeKey || !card || card.phase !== "reveal") return current;
        const now = performance.now();
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const cards = current.cards.map((candidate) => candidate.eventId === timerEventId
          ? {
            ...candidate,
            phase: !reducedMotion && !current.layoutPending ? "move" as const : "parked" as const,
            rect: candidate.target,
            revealElapsedMs: (candidate.revealElapsedMs ?? 0) + Math.max(0, now - (candidate.revealStartedAtMs ?? now)),
            revealStartedAtMs: null,
            revealRemainingMs: 0,
            moveStartedAtMs: !reducedMotion && !current.layoutPending ? now : null,
            layoutChangeReason: current.layoutPending ? "reveal-complete-awaiting-seat-anchor"
              : reducedMotion ? "four-second-reveal-complete-reduced-motion" : "four-second-reveal-complete",
          }
          : candidate);
        const next = { ...current, cards };
        journeyRef.current = next;
        return next;
      });
    }, delay);
    return () => {
      window.clearTimeout(timer);
      const shouldPause = !enabledRef.current || !documentVisibleRef.current || document.visibilityState !== "visible";
      if (!shouldPause) return;
      const current = journeyRef.current;
      if (current.scopeKey !== scopeKey) return;
      const card = current.cards.find((candidate) => candidate.eventId === timerEventId);
      if (!card || card.phase !== "reveal" || card.revealStartedAtMs !== revealStartedAtMs) return;
      const elapsed = Math.max(0, performance.now() - revealStartedAtMs);
      const cards = current.cards.map((candidate) => candidate.eventId === timerEventId
        ? {
          ...candidate,
          revealStartedAtMs: null,
          revealElapsedMs: (candidate.revealElapsedMs ?? 0) + elapsed,
          revealRemainingMs: Math.max(0, (candidate.revealRemainingMs ?? DUEL_REVEAL_HOLD_MS) - elapsed),
        }
        : candidate);
      const next = { ...current, cards };
      journeyRef.current = next;
      if (mountedRef.current) setJourney(next);
    };
  }, [enabled, documentVisible, scopeKey, journey.scopeKey, timerEventId, timerPhase, revealStartedAtMs]);

  const duelMovingSignature = journey.cards.filter((card) => card.phase === "move")
    .map((card) => `${card.eventId}:${card.moveStartedAtMs ?? ""}`).join("|");
  useEffect(() => {
    if (!enabled || !documentVisible || journey.scopeKey !== scopeKey || !duelMovingSignature) return;
    const timers = journey.cards.filter((card) => card.phase === "move").map((card) => {
      const startedAt = card.moveStartedAtMs ?? performance.now();
      const delay = Math.max(0, MOVE_DURATION_MS - Math.max(0, performance.now() - startedAt));
      return window.setTimeout(() => {
        if (!mountedRef.current) return;
        setJourney((current) => {
          const moving = current.cards.find((candidate) => candidate.eventId === card.eventId);
          if (current.scopeKey !== scopeKey || !moving || moving.phase !== "move") return current;
          const cards = current.cards.map((candidate) => candidate.eventId === card.eventId
            ? { ...candidate, phase: "parked" as const, rect: candidate.target, moveStartedAtMs: null, layoutChangeReason: "380ms-seat-parking-complete" }
            : candidate);
          const next = { ...current, cards };
          journeyRef.current = next;
          return next;
        });
      }, delay);
    });
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      const shouldPark = !enabledRef.current || !documentVisibleRef.current || document.visibilityState !== "visible";
      if (!shouldPark) return;
      const current = journeyRef.current;
      if (current.scopeKey !== scopeKey || !current.cards.some((card) => card.phase === "move")) return;
      const cards = current.cards.map((card) => card.phase === "move"
        ? { ...card, phase: "parked" as const, rect: card.target, moveStartedAtMs: null, layoutChangeReason: "view-hidden-or-temporarily-disabled" }
        : card);
      const next = { ...current, cards };
      journeyRef.current = next;
      if (mountedRef.current) setJourney(next);
    };
  }, [enabled, documentVisible, duelMovingSignature, journey.scopeKey, journey.cards, scopeKey]);

  useEffect(() => {
    if (!enabled || journey.layoutPending || journey.scopeKey !== scopeKey) return;
    for (const card of journey.cards) {
      if (card.phase !== "parked" || parkedNotifiedEventIdsRef.current.has(card.eventId)) continue;
      parkedNotifiedEventIdsRef.current.add(card.eventId);
      onJourneyEventParked?.(card.eventId);
    }
  }, [enabled, journey.cards, journey.layoutPending, journey.scopeKey, onJourneyEventParked, scopeKey]);

  useLayoutEffect(() => {
    if (!journeyEnabled || journey.scopeKey !== scopeKey) return;
    let frame = 0;
    let attempts = 0;
    let stableFrames = 0;
    let previousLayout = "";
    const measureSettledLustFrame = () => {
      attempts += 1;
      const layoutElements = [
        document.querySelector<HTMLElement>(".play-table"),
        ...document.querySelectorAll<HTMLElement>("[data-player-anchor]"),
      ].filter((element): element is HTMLElement => Boolean(element));
      const layout = [window.innerWidth, window.innerHeight, ...layoutElements.flatMap((element) => {
        const rect = element.getBoundingClientRect();
        return [rect.left, rect.top, rect.width, rect.height].map((value) => Math.round(value * 2) / 2);
      })].join(":");
      stableFrames = layout === previousLayout ? stableFrames + 1 : 0;
      previousLayout = layout;
      if ((layoutElements.length < 2 || stableFrames < 2) && attempts < 30) {
        frame = window.requestAnimationFrame(measureSettledLustFrame);
        return;
      }

      const currentAction = actionRef.current;
      const currentMotion = currentAction.motion;
      if (currentMotion?.type !== "lust-duel" || !currentAction.lustCostFrame) return;
      const events = duelJourneyEvents(currentAction, sourceNameRef.current);
      const fresh = new Set(currentMotion.freshEventIds);
      const latestFreshEvent = [...events].reverse().find((event) => fresh.has(event.eventId) && event.cardFace);
      const lastEvent = events.at(-1);
      const currentRootEvent = latestFreshEvent?.role === "root"
        ? latestFreshEvent
        : !latestFreshEvent && lastEvent?.role === "root" ? lastEvent : null;
      if (!currentRootEvent) return;
      const center = currentAction.publicCardEffectFrame
        ? battlefieldPublicEffectFrameCard(currentAction.publicCardEffectFrame)
        : battlefieldLustCostCard();
      setSettledLustFrameViewerKey(`${scopeKey}:${viewerId}`);
      setJourney((current) => {
        if (current.scopeKey !== scopeKey || !current.cards.some((card) => card.eventId === currentRootEvent.eventId && card.phase === "reveal")) return current;
        if (current.center && cardRectsMatch(current.center, center)) return current;
        const cards = current.cards.map((card) => card.eventId === currentRootEvent.eventId && card.phase === "reveal"
          ? { ...card, rect: center, layoutChangeReason: "settled-lust-cost-frame-layout" }
          : card);
        const next = { ...current, center, cards, suppressTransitions: true };
        journeyRef.current = next;
        return next;
      });
    };
    frame = window.requestAnimationFrame(measureSettledLustFrame);
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [action.lustCostFrame?.activationEventId, action.motion?.type, journeyEnabled, freshSignature, journey.scopeKey, scopeKey, viewerId]);

  useLayoutEffect(() => {
    if (!journeyEnabled || journey.scopeKey !== scopeKey) return;
    let resizeFrame = 0;
    let sampledFrames = 0;
    let stableFrames = 0;
    let layoutRun = 0;
    let previousLayout = "";
    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    const observedElements = new WeakSet<Element>();
    let committedLayoutSignature = "";
    const readLayoutSignature = () => {
      const elements = [
        document.querySelector<HTMLElement>(".play-table"),
        document.querySelector<HTMLElement>(".player-board"),
        document.querySelector<HTMLElement>(".local-player-dock"),
        ...document.querySelectorAll<HTMLElement>("[data-player-anchor]"),
      ].filter((element): element is HTMLElement => Boolean(element));
      const table = elements.find((element) => element.matches(".play-table")) ?? null;
      const coordinates = table ? publicStageCoordinateSpaceForTable(table) : null;
      return [table?.clientWidth ?? 0, table?.clientHeight ?? 0,
        ...elements.flatMap((element) => {
          const rect = element.getBoundingClientRect();
          const local = coordinates ? publicStageRectToTableLocal(rect, coordinates) : null;
          const geometry = local ?? rect;
          return [element.dataset.playerAnchor ?? "", element.className,
            geometry.left, geometry.top, geometry.right, geometry.bottom]
            .map((value) => typeof value === "number" ? Math.round(value * 2) / 2 : value);
        })].join(":");
    };
    committedLayoutSignature = readLayoutSignature();
    const observeLayout = () => {
      const elements = [
        document.querySelector<HTMLElement>(".play-table"),
        document.querySelector<HTMLElement>(".player-board"),
        document.querySelector<HTMLElement>(".local-player-dock"),
        ...document.querySelectorAll<HTMLElement>("[data-player-anchor]"),
      ];
      for (const element of elements) {
        if (!element || observedElements.has(element)) continue;
        observedElements.add(element);
        resizeObserver?.observe(element);
      }
    };
    const markLayoutPending = () => setJourney((current) => {
      if (current.scopeKey !== scopeKey || current.layoutPending) return current;
      const next: DuelJourneyState = {
        ...current,
        suppressTransitions: true,
        layoutPending: true,
        cards: current.cards.map((card) => card.phase === "move"
          ? { ...card, phase: "parked", rect: card.target, moveStartedAtMs: null, layoutPending: true, layoutChangeReason: "layout-epoch-pending" }
          : card.phase === "parked" ? { ...card, layoutPending: true, layoutChangeReason: "layout-epoch-pending" } : card),
      };
      journeyRef.current = next;
      return next;
    });
    const repositionAfterLayoutSettles = () => {
      const requestedSignature = readLayoutSignature();
      if (requestedSignature === committedLayoutSignature) return;
      committedLayoutSignature = requestedSignature;
      const currentLayoutRun = ++layoutRun;
      window.cancelAnimationFrame(resizeFrame);
      sampledFrames = 0;
      stableFrames = 0;
      previousLayout = "";
      markLayoutPending();
      const measure = () => {
        if (currentLayoutRun !== layoutRun) return;
        sampledFrames += 1;
        const signature = readLayoutSignature();
        stableFrames = signature === previousLayout ? stableFrames + 1 : 0;
        previousLayout = signature;
        if (stableFrames < 2 && sampledFrames < 120) {
          resizeFrame = window.requestAnimationFrame(measure);
          return;
        }
        resizeFrame = 0;
        committedLayoutSignature = signature;
        const currentAction = actionRef.current;
        const currentMotion = currentAction.motion;
        const events = duelJourneyEvents(currentAction, sourceNameRef.current);
        const fresh = new Set(currentMotion?.type === "duel" || currentMotion?.type === "lust-duel" ? currentMotion.freshEventIds : []);
        const latestFreshEvent = [...events].reverse().find((event) => fresh.has(event.eventId) && event.cardFace) ?? null;
        const latestFreshFrame = latestFreshEvent?.publicCardEffectFrame;
        const lustRootIsCurrent = latestFreshEvent?.role === "root"
          || (!latestFreshEvent && events.at(-1)?.role === "root");
        const center = latestFreshFrame
          ? battlefieldPublicEffectFrameCard(latestFreshFrame)
          : currentAction.publicCardEffectFrame && currentMotion?.type === "lust-duel" && lustRootIsCurrent
          ? battlefieldPublicEffectFrameCard(currentAction.publicCardEffectFrame)
          : currentMotion?.type === "lust-duel" && currentAction.lustCostFrame && lustRootIsCurrent
            ? battlefieldLustCostCard()
            : battlefieldCenterCard(DUEL_REVEAL_CARD);
        const targets = duelParkingTargets(events, seatHistoryCardParking);
        setJourney((current) => {
          if (current.scopeKey !== scopeKey || currentLayoutRun !== layoutRun) return current;
          const cards = current.cards.map((card) => {
            const target = targets.get(card.eventId);
            const phase = card.phase === "move" ? "parked" as const : card.phase;
            return {
              ...card,
              phase,
              target: target?.rect ?? card.target,
              parkingSide: target?.side ?? card.parkingSide,
              rect: phase === "reveal" ? center : phase === "parked" && target ? target.rect : card.rect,
              moveStartedAtMs: phase === "parked" ? null : card.moveStartedAtMs,
              layoutPending: phase === "parked" && !target,
              layoutChangeReason: "viewport-or-seat-anchor-reflow",
            };
          });
          const layoutPending = cards.some((card) => card.layoutPending);
          const next: DuelJourneyState = { ...current, cards, center, suppressTransitions: true, layoutPending };
          journeyRef.current = next;
          return next;
        });
        if (currentLayoutRun === layoutRun && sampledFrames < 120 && events.some((event) => !targets.has(event.eventId))) {
          resizeFrame = window.requestAnimationFrame(measure);
        }
      };
      resizeFrame = window.requestAnimationFrame(measure);
    };
    resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(repositionAfterLayoutSettles);
    observeLayout();
    const shell = document.querySelector<HTMLElement>(".game-shell");
    mutationObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver((records) => {
      const hasAnchorChange = records.some((record) => record.type === "attributes"
        || [...record.addedNodes, ...record.removedNodes].some((node) => node instanceof Element
          && (node.matches("[data-player-anchor]") || Boolean(node.querySelector("[data-player-anchor]")))));
      if (!hasAnchorChange) return;
      observeLayout();
      repositionAfterLayoutSettles();
    });
    if (shell) mutationObserver?.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-player-anchor"] });
    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.cancelAnimationFrame(resizeFrame);
    };
  }, [journeyEnabled, journey.scopeKey, scopeKey]);

  useEffect(() => {
    if (!journey.suppressTransitions || journey.layoutPending || journey.scopeKey !== scopeKey) return;
    const frame = window.requestAnimationFrame(() => setJourney((current) => {
      if (current.scopeKey !== scopeKey || current.layoutPending || !current.suppressTransitions) return current;
      const next = { ...current, suppressTransitions: false };
      journeyRef.current = next;
      return next;
    }));
    return () => window.cancelAnimationFrame(frame);
  }, [journey.layoutPending, journey.suppressTransitions, journey.scopeKey, scopeKey]);

  const latestResponse = action.responses?.at(-1) ?? null;
  const activeEvent = activeCard
    ?? [...journey.cards].reverse().find((card) => card.phase !== "queued")
    ?? journey.cards.find((card) => card.eventId === action.rootEventId)
    ?? null;
  const activeEventId = activeEvent?.eventId ?? action.rootEventId;
  const activePublicEffectFrame = activeEvent?.publicCardEffectFrame
    ?? (activeEventId === action.publicCardEffectFrame?.eventId ? action.publicCardEffectFrame : undefined);
  const announcementEventId = activePublicEffectFrame ? activeEventId
    : action.publicInteractionNarration?.eventId ?? action.publicNoticeEventId ?? activeEventId;
  const currentPublicCard = activeEvent?.cardFace ?? latestResponse?.cardFace ?? action.cardFace ?? null;
  const activeActorId = activeEvent?.actorId ?? latestResponse?.actorId ?? action.sourceId;
  const activeMessage = activeEvent?.publicNotice ?? activeEvent?.ariaLabel ?? latestResponse?.publicNotice ?? latestResponse?.ariaLabel ?? action.publicNotice ?? action.ariaLabel;
  const activeAnnouncementAction = activePublicEffectFrame ? {
    ...action,
    publicCardEffectFrame: activePublicEffectFrame,
    publicNotice: activeEvent?.publicNotice ?? latestResponse?.publicNotice ?? activeMessage,
    publicNoticeSegments: activeEvent?.publicNoticeSegments ?? latestResponse?.publicNoticeSegments,
    publicNoticeCompact: activeEvent?.publicNoticeCompact ?? latestResponse?.publicNoticeCompact,
    publicNoticeEventId: activeEventId,
    ariaLabel: activeMessage,
    publicInteractionNarration: action.publicInteractionNarration?.eventId === activeEventId
      ? action.publicInteractionNarration : undefined,
  } : action;
  const announcementCopy = publicCardAnnouncementCopy(activeAnnouncementAction, activeMessage, activeEvent?.actorName ?? latestResponse?.actorName ?? sourceName, activeActorId, sourceName, targetName, compactPlayerNamesById, announcementEventId);
  const negationNarration = action.publicNegationNarration;
  const committedFactCopy = publicCardCommittedFactCopy(activeAnnouncementAction, announcementCopy);
  const announcement = committedFactCopy.message;
  const compactAnnouncement = committedFactCopy.compactMessage;
  const parkedHistoryCards = journey.cards.filter((card) => card.phase === "parked");
  const viewerLayoutPending = journey.scopeKey === scopeKey && journey.viewerId !== viewerId;

  useEffect(() => {
    if (!enabled || journey.scopeKey !== scopeKey) return;
    const record = () => {
      const elements = [...document.querySelectorAll<HTMLElement>("[data-public-card-journey-event-id]")];
      for (const card of journey.cards) {
        if (card.phase === "queued") continue;
        const element = elements.find((candidate) => candidate.dataset.publicCardJourneyEventId === card.eventId);
        const rect = element?.getBoundingClientRect();
        const actualRect = rect ? {
          left: Math.round(rect.left * 10) / 10,
          top: Math.round(rect.top * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        } : card.rect;
        const targetRect = {
          left: Math.round(card.target.left * 10) / 10,
          top: Math.round(card.target.top * 10) / 10,
          width: card.target.width,
          height: card.target.height,
        };
        const revealElapsedMs = Math.round((card.revealElapsedMs ?? 0) + (card.phase === "reveal" && card.revealStartedAtMs !== null
          ? Math.max(0, performance.now() - card.revealStartedAtMs)
          : 0));
        const signature = JSON.stringify([card.phase, actualRect, targetRect, viewerId, card.layoutChangeReason, card.revealStartedAtIso, revealElapsedMs]);
        if (traceSignaturesRef.current.get(card.eventId) === signature) continue;
        traceSignaturesRef.current.set(card.eventId, signature);
        recordAttackDodgeUxTrace("public-card-journey", {
          rendererKind: "duel-journey",
          motionType: action.motion?.type ?? null,
          interactionId: action.interactionId ?? null,
          rootEventId: action.rootEventId,
          rootFrameId: action.rootFrameId ?? null,
          checkpointId: action.checkpointId ?? null,
          presentationRevision: action.presentationRevision ?? null,
          revealDurationMs: DUEL_REVEAL_HOLD_MS,
          moveDurationMs: MOVE_DURATION_MS,
          eventId: card.eventId,
          publicActorId: card.actorId,
          publicViewerId: viewerId,
          publicCardId: card.cardFace.id,
          interactionTargetId: action.targetId,
          viewerSeat,
          cardKind: card.cardFace.kind,
          visualPhase: card.phase.toUpperCase(),
          actualCardRect: actualRect,
          targetParkingRect: targetRect,
          revealStartedAt: card.revealStartedAtIso,
          revealElapsedMs,
          layoutChangeReason: card.layoutChangeReason,
        });
      }
    };
    record();
    if (!journey.cards.some((card) => card.phase === "reveal" || card.phase === "move")) return;
    const interval = window.setInterval(record, 500);
    return () => window.clearInterval(interval);
  }, [action.targetId, enabled, scopeKey, journey.scopeKey, journey.cards, viewerId, viewerSeat]);

  const lustSettlementExpired = action.motion?.type === "lust-duel" && action.settlement
    && action.settlement.eventId === expiredLustSettlementEventId;
  const awaitingLustFrameLayout = action.motion?.type === "lust-duel" && Boolean(action.lustCostFrame)
    && incoming.at(-1)?.role === "root" && settledLustFrameViewerKey !== `${scopeKey}:${viewerId}`;
  if (!journeyEnabled || !sourceName || journey.scopeKey !== scopeKey
    || (!journey.center && !historyOnly)
    || lustSettlementExpired && !historyOnly
    || awaitingLustFrameLayout && !historyOnly) return null;

  if (historyOnly) {
    if (!parkedHistoryCards.length) return null;
    const latestParkedCard = parkedHistoryCards.at(-1)!;
    return <section
      className={`public-card-display public-card-display-journey is-duel-inspection-history${journey.suppressTransitions ? " is-reflowing" : ""}${journey.layoutPending ? " is-layout-pending" : ""}${viewerLayoutPending ? " is-viewer-layout-pending" : ""}`}
      data-public-card-display="true"
      data-public-card-renderer-kind="duel-journey"
      data-public-card-ready="true"
      data-public-card-inspection-history="true"
      data-public-card-motion={action.motion?.type === "lust-duel" ? "lust-duel" : "duel"}
      data-public-card-viewer-id={viewerId}
      data-public-card-layout-viewer-id={journey.viewerId || undefined}
      data-public-card-layout-pending={journey.layoutPending || viewerLayoutPending ? "true" : "false"}
      data-public-card-interaction-id={action.interactionId ?? undefined}
      data-public-card-root-frame-id={action.rootFrameId ?? undefined}
      data-public-card-checkpoint-id={action.checkpointId ?? undefined}
      data-public-card-presentation-revision={action.presentationRevision ?? undefined}
      data-public-card-event-id={latestParkedCard.eventId}
      data-public-card-root-event-id={action.rootEventId}
      data-public-card-id={latestParkedCard.cardFace.id}
      data-public-card-actor-id={latestParkedCard.actorId}
      data-public-card-source-id={action.sourceId}
      data-public-card-target-id={action.targetId ?? undefined}
      data-public-card-inspection-history-count={parkedHistoryCards.length}
    >
      {parkedHistoryCards.map((card) => <PublicJourneyCard
        key={card.eventId}
        card={card}
        size="thumbnail"
        className={`public-card-duel-parked-card is-inspection-history-card ${card.role === "root" ? "is-duel-root" : "is-duel-response"}`}
        parkingSide={card.parkingSide}
        showOrdinal
        ordinalContext="duel"
        lustCostFrame={action.motion?.type === "lust-duel" && card.role === "root" ? action.lustCostFrame : undefined}
        publicCardEffectFrame={card.publicCardEffectFrame
          ?? (card.role === "root" && card.eventId === action.publicCardEffectFrame?.eventId ? action.publicCardEffectFrame : undefined)}
      />)}
      <ol className="duel-public-card-history-accessible" aria-label="Chronological Duel card history">
        {parkedHistoryCards.map((card, index) => <li key={card.eventId} value={card.globalOrdinal ?? index + 1}>
          Duel event {card.globalOrdinal ?? index + 1}: {card.ariaLabel}
        </li>)}
      </ol>
    </section>;
  }

  return <section
    ref={journeyDisplayRef}
    className={`public-card-display public-card-display-journey${action.settlement?.exiting || action.publicCounterRead?.exiting ? " is-exiting" : ""}${journey.suppressTransitions ? " is-reflowing" : ""}${journey.layoutPending ? " is-layout-pending" : ""}${viewerLayoutPending ? " is-viewer-layout-pending" : ""}`}
    data-public-card-display="true"
    data-public-card-renderer-kind="duel-journey"
    data-public-card-ready="true"
    data-public-card-motion={action.motion?.type === "lust-duel" ? "lust-duel" : "duel"}
    data-public-card-has-activity-message={action.publicActivityMessage ? "true" : undefined}
    data-public-card-viewer-id={viewerId}
    data-public-card-layout-viewer-id={journey.viewerId || undefined}
    data-public-card-layout-pending={journey.layoutPending || viewerLayoutPending ? "true" : "false"}
    data-public-card-interaction-id={action.interactionId ?? undefined}
    data-public-card-root-frame-id={action.rootFrameId ?? undefined}
    data-public-card-checkpoint-id={action.checkpointId ?? undefined}
    data-public-card-presentation-revision={action.presentationRevision ?? undefined}
    data-public-card-event-id={activeEventId}
    data-public-card-root-event-id={action.rootEventId}
    data-public-card-id={currentPublicCard?.id}
    data-public-card-actor-id={activeActorId}
    data-public-card-source-id={action.sourceId}
    data-public-card-target-id={action.targetId ?? undefined}
    data-public-card-settlement-event-id={action.settlement?.eventId}
    data-public-card-settlement-outcome={action.settlement?.outcome}
    data-public-card-result-remaining-ms={action.settlement?.readRemainingMs ?? resultReadRemainingMs ?? undefined}
  >
    {journey.cards.filter((card) => card.phase !== "queued").map((card) => <PublicJourneyCard
      key={card.eventId}
      card={card}
      sharedStageIdentity={{ roomId: roomCode, scopeId: action.rootEventId, interactionId: action.interactionId, viewerId }}
      onInspectCard={onInspectCard}
      size={card.phase === "reveal" || card.phase === "move" && card.rect.width >= DUEL_REVEAL_CARD.width ? "duel-reveal" : "thumbnail"}
      className={`public-card-duel-parked-card ${card.phase === "parked" && card.eventId !== activeEventId ? "is-prior" : ""} ${card.eventId === activeEventId ? "is-current" : ""} ${card.role === "root" ? "is-duel-root" : "is-duel-response"}`}
      primary={card.eventId === activeEventId}
      parkingSide={card.parkingSide}
      showOrdinal
      ordinalContext="duel"
      lustCostFrame={action.motion?.type === "lust-duel" && card.role === "root" ? action.lustCostFrame : undefined}
      publicCardEffectFrame={card.publicCardEffectFrame
        ?? (card.role === "root" && card.eventId === action.publicCardEffectFrame?.eventId ? action.publicCardEffectFrame : undefined)}
    />)}
    <ol className="duel-public-card-history-accessible" aria-label="Chronological Duel card history">
      {incoming.map((event) => <li key={event.eventId} value={event.globalOrdinal}>
        Duel event {event.globalOrdinal}: {event.ariaLabel}
      </li>)}
    </ol>
    {!suppressAnnouncement && !action.suppressAnnouncement && <PublicCardAnnouncement
      eventId={negationNarration?.eventId ?? action.publicInteractionNarration?.eventId ?? (action.motion?.type === "lust-duel" && announcementEventId === action.rootEventId && activeCard?.role === "root" && action.lustCostFrame
        ? action.lustCostFrame.activationEventId : announcementEventId)}
      h4Owner="PublicCardDisplay"
      h4PublicSequence={negationNarration?.publicSequence ?? activeAnnouncementAction.publicInteractionNarration?.publicSequence}
      publicSequenceForEvent={publicSequenceForEvent}
      eventCopyKey={publicCardAnnouncementCopyKey(
        activeAnnouncementAction,
        negationNarration?.eventId ?? action.publicInteractionNarration?.eventId ?? (action.motion?.type === "lust-duel" && announcementEventId === action.rootEventId && activeCard?.role === "root" && action.lustCostFrame
          ? action.lustCostFrame.activationEventId : announcementEventId),
        negationNarration?.actorId ?? action.publicInteractionNarration?.actorId ?? activeActorId,
        roomCode,
      )}
      announcementIdentity={action.publicAnnouncementIdentity}
      geometryKey={publicAnnouncementGeometryKey(roomCode, viewerId)}
      copyLifecycleStage={publicCardAnnouncementLifecycleStage(activeAnnouncementAction)}
      // A new public response card needs a freshly measured H4 position. Reusing
      // the order caption's band can trap a longer response copy against the
      // newly centred card and hide it on short phones.
      placementKey={`${publicCardAnnouncementPlacementKey(activeAnnouncementAction)}${action.motion?.type === "lust-duel" || activePublicEffectFrame ? `:${activeEventId}` : ""}`}
      viewerLayoutKey={viewerId}
      anchorEventId={announcementEventId}
      phase={activeEvent?.phase ?? "static"}
      message={announcement}
      segments={committedFactCopy.segments}
      compactMessage={compactAnnouncement}
      accessibleLabel={committedFactCopy.accessibleLabel}
      supportingMessage={negationNarration?.supportingMessage}
      compactSupportingMessage={negationNarration?.compactSupportingMessage}
      presentationNarration={negationNarration ? undefined : activeAnnouncementAction.publicInteractionNarration}
      negationNarration={negationNarration}
      fallbackCardRect={activePublicEffectFrame && journey.center
        ? battlefieldPublicEffectFrame(journey.center, activePublicEffectFrame)
        : action.motion?.type === "lust-duel" && action.lustCostFrame
          ? battlefieldLustDuelAnnouncementAnchor(journey.center) : journey.center}
      phaseNotice={negationNarration || activeAnnouncementAction.publicInteractionNarration ? undefined : action.phaseNotice}
      outcome={action.settlement?.outcome}
      negationWaiting={Boolean(negationNarration || !action.publicInteractionNarration && action.phaseNotice?.includes("NEGATION"))}
      stableCenterAnchor={action.motion?.type === "lust-duel" || Boolean(activePublicEffectFrame)}
      keepCenterAnchorClear={action.motion?.type === "duel" || Boolean(activePublicEffectFrame)}
      protectFirstParkedMiniature={action.motion?.type === "duel"}
      preferredVerticalMode={activePublicEffectFrame ? "above" : action.motion?.type === "lust-duel" ? "below" : undefined}
      ignoreJourneyLayoutPending
      clearCenterAnchorWhenParked={action.motion?.type === "duel" && (action.publicNoticeEventId !== undefined || Boolean(activePublicEffectFrame))}
    />}
  </section>;
}
