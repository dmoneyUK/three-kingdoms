import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { cardDefinition } from "../../../game/cards";
import type { PublicJudgementPresentation } from "../../../game/public-judgement-presentation";
import type { PublicPresentationEvent } from "../../../game/presentation-semantics";
import { appendUniqueEvents, eventCards, eventImportance, retainsAtPlayer } from "../projection/event-helpers";
import { coalesceLinkedJudgementActivationQueue, coalescePresentationQueue } from "../../public-presentation-routing";
import { recordAttackDodgeUxTrace } from "../../attack-dodge-ux-trace";
import type { GameEvent, Room } from "../../room-session/room-contracts";

type QueueSetter<T> = Dispatch<SetStateAction<T>>;

type PendingSelfTargetActionWindowInput = Pick<Room,
  | "pendingTargetCard"
  | "pendingNegation"
  | "pendingDuel"
  | "pendingAttack"
  | "pendingGreenDragon"
  | "pendingRockCleaving"
  | "pendingFrostSword"
  | "pendingGroup"
  | "players"
  | "timeline"
>;

export function pendingSelfTargetActionWindow(room: PendingSelfTargetActionWindowInput): GameEvent[] {
  const sourceId = room.pendingTargetCard?.sourceId ?? room.pendingNegation?.sourceId ?? room.pendingDuel?.sourceId ?? room.pendingAttack?.sourceId ?? room.pendingGreenDragon?.sourceId ?? room.pendingRockCleaving?.sourceId ?? room.pendingFrostSword?.sourceId ?? room.pendingGroup?.sourceId;
  const source = room.players.find((player) => player.id === sourceId);
  if (!source) return [];
  const expectedName = room.pendingTargetCard ? cardDefinition(room.pendingTargetCard.cardKind).name : room.pendingNegation?.cardName ?? (room.pendingDuel ? "Duel" : room.pendingGroup ? room.pendingGroup.cardKind === "SkyPiercingHalberdAttack" ? "Attack" : cardDefinition(room.pendingGroup.cardKind).name : room.pendingAttack || room.pendingGreenDragon || room.pendingRockCleaving ? "Attack" : null);
  const sequenceStartCardId = room.pendingGreenDragon?.sequenceStartCardId || room.pendingRockCleaving?.sequenceStartCardId || room.pendingAttack?.sequenceStartCardId;
  const initiatingIndex = [...room.timeline].map((event, index) => ({ event, index })).reverse().find(({ event }) => sequenceStartCardId
    ? eventCards(event).some((card) => card.id === sequenceStartCardId)
    : event.type === "card" && event.action !== "gain" && event.action !== "reveal" && event.player === source.name && (!expectedName || cardDefinition(event.card.kind).name === expectedName))?.index ?? -1;
  if (initiatingIndex < 0) return [];
  return room.timeline.slice(initiatingIndex).filter((event) => event.presentation !== false);
}

export function timelineEventsFrom(timeline: readonly GameEvent[], startId: string): GameEvent[] {
  const startIndex = timeline.findIndex((event) => event.id === startId);
  return startIndex < 0 ? [] : timeline.slice(startIndex).filter((event) => event.presentation !== false);
}

export function usePublicEventQueueState() {
  const [eventQueue, setEventQueue] = useState<GameEvent[]>([]);
  const [activeEvent, setActiveEvent] = useState<GameEvent | null>(null);
  return { eventQueue, setEventQueue, activeEvent, setActiveEvent };
}

export function useQueuedPublicH4FactsState() {
  const [queuedPublicH4Facts, setQueuedPublicH4Facts] = useState<Map<string, PublicPresentationEvent>>(() => new Map());
  return { queuedPublicH4Facts, setQueuedPublicH4Facts };
}

export function usePresentedPublicEventIdsState(timeline: readonly GameEvent[]) {
  const [presentedEventIds, setPresentedEventIds] = useState<Set<string>>(() => new Set(timeline.map((event) => event.id)));
  return { presentedEventIds, setPresentedEventIds };
}

export function usePublicSelfTargetWindowState(initialEvents: GameEvent[], timeline: readonly GameEvent[]) {
  const [selfTargetWindowEvents, setSelfTargetWindowEvents] = useState<GameEvent[]>(initialEvents);
  const [selfTargetWindowClosing, setSelfTargetWindowClosing] = useState(false);
  const [selfTargetWindowStartId, setSelfTargetWindowStartId] = useState(initialEvents[0]?.id ?? "");
  const selfTargetWindowRevision = useRef(0);
  const [processedTimelineKey, setProcessedTimelineKey] = useState(() => timeline.map((event) => event.id).join("|"));
  return {
    selfTargetWindowEvents,
    setSelfTargetWindowEvents,
    selfTargetWindowClosing,
    setSelfTargetWindowClosing,
    selfTargetWindowStartId,
    setSelfTargetWindowStartId,
    selfTargetWindowRevision,
    processedTimelineKey,
    setProcessedTimelineKey,
  };
}

export function admitVisiblePublicEventQueue(input: {
  activeEvent: GameEvent | null;
  eventQueue: GameEvent[];
  visible: GameEvent[];
  immediatelyPresented: Set<string>;
  judgements: readonly PublicJudgementPresentation[];
  queuedPublicH4Facts: ReadonlyMap<string, PublicPresentationEvent>;
  projectedPublicH4FactsById: ReadonlyMap<string, PublicPresentationEvent>;
  optimisticPlay: boolean;
  selfTargetWindowRevision: { current: number };
  setQueuedPublicH4Facts: QueueSetter<Map<string, PublicPresentationEvent>>;
  setPresentedEventIds: QueueSetter<Set<string>>;
  setSelfTargetWindowClosing: QueueSetter<boolean>;
  setActiveEvent: QueueSetter<GameEvent | null>;
  setEventQueue: QueueSetter<GameEvent[]>;
  setSelfTargetWindowEvents: QueueSetter<GameEvent[]>;
}) {
  const linkedJudgementActivations = input.judgements.flatMap((presentation) =>
    presentation.activationEventId ? [{ activationEventId: presentation.activationEventId, originalEventId: presentation.judgementId }] : []);
  const resolutionQueue = coalescePresentationQueue(input.eventQueue, input.visible, new Set([
    ...input.queuedPublicH4Facts.keys(), ...input.projectedPublicH4FactsById.keys(),
  ]));
  const coalescedJudgementQueue = coalesceLinkedJudgementActivationQueue(
    input.activeEvent, resolutionQueue, input.visible, linkedJudgementActivations,
  );
  const newlyQueuedFacts = coalescedJudgementQueue.incoming.flatMap((event) => {
    const fact = input.projectedPublicH4FactsById.get(event.id);
    return fact ? [[event.id, fact] as const] : [];
  });
  if (newlyQueuedFacts.length) input.setQueuedPublicH4Facts((current) => {
    const next = new Map(current);
    newlyQueuedFacts.forEach(([eventId, fact]) => next.set(eventId, fact));
    return next;
  });
  const retiredIds = coalescedJudgementQueue.retiredActivationEventIds;
  if (input.immediatelyPresented.size || retiredIds.length) {
    input.setPresentedEventIds((ids) => new Set([...ids, ...input.immediatelyPresented, ...retiredIds]));
  }
  if (retiredIds.length) {
    const retiredActivationIds = new Set(retiredIds);
    input.setQueuedPublicH4Facts((current) => {
      if (![...retiredActivationIds].some((eventId) => current.has(eventId))) return current;
      const next = new Map(current);
      retiredActivationIds.forEach((eventId) => next.delete(eventId));
      return next;
    });
  }
  if (!input.visible.length && !retiredIds.length) return;
  if (input.visible.length) {
    input.setSelfTargetWindowClosing(false);
    const cardsArrived = input.visible.some((event) => eventCards(event).length > 0);
    if (cardsArrived) input.selfTargetWindowRevision.current += 1;
  }
  const latestResolutionId = input.visible.map((event) => event.resolutionId).filter(Boolean).at(-1);
  const clearStaleActiveEvent = Boolean(input.visible.length && latestResolutionId && input.activeEvent?.resolutionId
    && input.activeEvent.resolutionId !== latestResolutionId && eventImportance(input.activeEvent) === "informational"
    && !input.queuedPublicH4Facts.has(input.activeEvent.id));
  if (clearStaleActiveEvent) input.setActiveEvent(null);
  const nextQueue = [...coalescedJudgementQueue.queue];
  let nextActiveEvent = clearStaleActiveEvent ? null : coalescedJudgementQueue.activeEvent;
  if (!input.optimisticPlay && !nextActiveEvent && nextQueue.length) nextActiveEvent = nextQueue.shift() ?? null;
  if (clearStaleActiveEvent || nextActiveEvent?.id !== input.activeEvent?.id) input.setActiveEvent(nextActiveEvent);
  if (nextActiveEvent && nextActiveEvent.id !== input.activeEvent?.id && retainsAtPlayer(nextActiveEvent)) {
    input.setSelfTargetWindowEvents((events) => appendUniqueEvents(events, [nextActiveEvent!]));
  }
  input.setEventQueue(nextQueue);
}

export function useSelfTargetWindowStartEffect(input: {
  livePendingSelfTargetStartId: string;
  selfTargetWindowStartId: string;
  setSelfTargetWindowStartId: QueueSetter<string>;
}) {
  const { livePendingSelfTargetStartId, selfTargetWindowStartId, setSelfTargetWindowStartId } = input;
  useEffect(() => {
    if (!livePendingSelfTargetStartId || livePendingSelfTargetStartId === selfTargetWindowStartId) return;
    const timer = setTimeout(() => setSelfTargetWindowStartId(livePendingSelfTargetStartId), 0);
    return () => clearTimeout(timer);
    // Preserve the original GameRoom dependency list; the setter is a stable native useState dispatch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livePendingSelfTargetStartId, selfTargetWindowStartId]);
}

export function usePublicEventQueuePromotionEffect(input: {
  optimisticPlay: GameEvent | null;
  activeEvent: GameEvent | null;
  eventQueue: GameEvent[];
  setActiveEvent: QueueSetter<GameEvent | null>;
  setEventQueue: QueueSetter<GameEvent[]>;
  setSelfTargetWindowEvents: QueueSetter<GameEvent[]>;
}) {
  const { optimisticPlay, activeEvent, eventQueue, setActiveEvent, setEventQueue, setSelfTargetWindowEvents } = input;
  useEffect(() => {
    if (optimisticPlay || activeEvent || !eventQueue.length) return;
    const timer = setTimeout(() => {
      const next = eventQueue[0];
      setActiveEvent(next);
      if (retainsAtPlayer(next)) setSelfTargetWindowEvents((events) => appendUniqueEvents(events, [next]));
      setEventQueue((queue) => queue.slice(1));
    }, 0);
    return () => clearTimeout(timer);
    // Preserve the original GameRoom dependency list; all setters are stable native useState dispatches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optimisticPlay, activeEvent, eventQueue]);
}

export type PublicEventTimerTraceStatus = "scheduled" | "cancelled" | "fired" | "equipment-arrival-exempt" | "zone-transition-exempt" | "judgement-replacement-exempt";

export function useActivePublicEventTimer(input: {
  activeEventTimerEventId: string;
  activeEventTimerKind: string;
  activeEventTimerIdentity: string;
  activeEventDisplayDuration: number;
  activeEquipmentJourneyClaimId: string;
  activeJudgementReplacementKey: string;
  activeJudgementTransitionKey: string;
  activePublicDiscardTransitionKey: string;
  activePublicHandRevealTransitionKey: string;
  presentationTimerDiagnosticContextRef: { current: Record<string, unknown> };
  setQueuedPublicH4Facts: QueueSetter<Map<string, PublicPresentationEvent>>;
  setPresentedEventIds: QueueSetter<Set<string>>;
  setActiveEvent: QueueSetter<GameEvent | null>;
}) {
  const {
    activeEventTimerEventId, activeEventTimerKind, activeEventTimerIdentity, activeEventDisplayDuration,
    activeEquipmentJourneyClaimId, activeJudgementReplacementKey, activeJudgementTransitionKey,
    activePublicDiscardTransitionKey, activePublicHandRevealTransitionKey, presentationTimerDiagnosticContextRef,
    setQueuedPublicH4Facts, setPresentedEventIds, setActiveEvent,
  } = input;
  useEffect(() => {
    if (!activeEventTimerEventId) return;
    const timerContext = presentationTimerDiagnosticContextRef.current;
    const traceTimer = (status: PublicEventTimerTraceStatus) => recordAttackDodgeUxTrace("public-event-presentation-timer", {
      status,
      eventId: activeEventTimerEventId,
      eventKind: activeEventTimerKind,
      stableIdentity: activeEventTimerIdentity,
      durationMs: activeEventDisplayDuration,
      timerMode: activeEquipmentJourneyClaimId ? "equipment-arrival" : activeJudgementReplacementKey ? "judgement-replacement" : activeJudgementTransitionKey || activePublicDiscardTransitionKey || activePublicHandRevealTransitionKey ? "zone-transition" : "timed-reveal",
      equipmentJourneyClaimId: activeEquipmentJourneyClaimId || undefined,
      judgementReplacementIdentity: activeJudgementReplacementKey || undefined,
      ...timerContext,
    });
    if (activeEquipmentJourneyClaimId) {
      traceTimer("equipment-arrival-exempt");
      return;
    }
    if (activeJudgementReplacementKey) {
      traceTimer("judgement-replacement-exempt");
      return;
    }
    if (activeJudgementTransitionKey) {
      traceTimer("zone-transition-exempt");
      return;
    }
    if (activePublicDiscardTransitionKey) {
      traceTimer("zone-transition-exempt");
      return;
    }
    if (activePublicHandRevealTransitionKey) {
      traceTimer("zone-transition-exempt");
      return;
    }
    let fired = false;
    traceTimer("scheduled");
    const timer = setTimeout(() => {
      fired = true;
      traceTimer("fired");
      setQueuedPublicH4Facts((current) => {
        if (!current.has(activeEventTimerEventId)) return current;
        const next = new Map(current);
        next.delete(activeEventTimerEventId);
        return next;
      });
      setPresentedEventIds((ids) => ids.has(activeEventTimerEventId) ? ids : new Set([...ids, activeEventTimerEventId]));
      setActiveEvent((currentEvent) => currentEvent?.id === activeEventTimerEventId ? null : currentEvent);
    }, activeEventDisplayDuration);
    return () => {
      clearTimeout(timer);
      if (!fired) traceTimer("cancelled");
    };
    // Preserve the original timer dependencies; the context ref and native setters retain their identities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEventTimerEventId, activeEventTimerKind, activeEventTimerIdentity, activeEventDisplayDuration, activeEquipmentJourneyClaimId, activeJudgementReplacementKey, activeJudgementTransitionKey, activePublicDiscardTransitionKey, activePublicHandRevealTransitionKey]);
}

export function useQueuedPublicH4FactsCleanupEffect(input: {
  activeEvent: GameEvent | null;
  eventQueue: GameEvent[];
  presentedEventIds: ReadonlySet<string>;
  setQueuedPublicH4Facts: QueueSetter<Map<string, PublicPresentationEvent>>;
}) {
  const { activeEvent, eventQueue, presentedEventIds, setQueuedPublicH4Facts } = input;
  useEffect(() => {
    const pendingIds = new Set([activeEvent, ...eventQueue].flatMap((event) => event ? [event.id] : []));
    setQueuedPublicH4Facts((current) => {
      const next = new Map(current);
      for (const eventId of current.keys()) {
        if (!pendingIds.has(eventId) && presentedEventIds.has(eventId)) next.delete(eventId);
      }
      return next.size === current.size ? current : next;
    });
    // Preserve the original dependencies; the queue fact setter is a stable native useState dispatch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEvent, eventQueue, presentedEventIds]);
}

export function useSelfTargetWindowCloseGateEffect(input: {
  optimisticPlay: GameEvent | null;
  activeEvent: GameEvent | null;
  eventQueueCount: number;
  hasUnseenPresentations: boolean;
  phase: string | null;
  selfTargetWindowClosing: boolean;
  selfTargetWindowEventCount: number;
  setSelfTargetWindowClosing: QueueSetter<boolean>;
}) {
  const {
    optimisticPlay, activeEvent, eventQueueCount, hasUnseenPresentations, phase,
    selfTargetWindowClosing, selfTargetWindowEventCount, setSelfTargetWindowClosing,
  } = input;
  useEffect(() => {
    const resolutionPending = phase === "response" || phase === "dying" || phase === "resolving";
    if (optimisticPlay || activeEvent || eventQueueCount || hasUnseenPresentations || resolutionPending || selfTargetWindowClosing || !selfTargetWindowEventCount) return;
    const timer = setTimeout(() => setSelfTargetWindowClosing(true), 0);
    return () => clearTimeout(timer);
    // Preserve the original GameRoom dependency list; the setter is a stable native useState dispatch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optimisticPlay, activeEvent, eventQueueCount, hasUnseenPresentations, phase, selfTargetWindowClosing, selfTargetWindowEventCount]);
}

export function useSelfTargetWindowCloseEffect(input: {
  selfTargetWindowClosing: boolean;
  selfTargetWindowRevision: { current: number };
  closeDelayMs: number;
  setSelfTargetWindowEvents: QueueSetter<GameEvent[]>;
  setSelfTargetWindowStartId: QueueSetter<string>;
  setSelfTargetWindowClosing: QueueSetter<boolean>;
}) {
  const {
    selfTargetWindowClosing, selfTargetWindowRevision, closeDelayMs,
    setSelfTargetWindowEvents, setSelfTargetWindowStartId, setSelfTargetWindowClosing,
  } = input;
  useEffect(() => {
    if (!selfTargetWindowClosing) return;
    const closingRevision = selfTargetWindowRevision.current;
    const timer = setTimeout(() => {
      if (selfTargetWindowRevision.current !== closingRevision) {
        setSelfTargetWindowClosing(false);
        return;
      }
      setSelfTargetWindowEvents([]);
      setSelfTargetWindowStartId("");
      setSelfTargetWindowClosing(false);
    }, closeDelayMs);
    return () => clearTimeout(timer);
    // Preserve the original close-effect dependency list; its ref/setters are stable and closeDelayMs is the fixed UI timing constant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selfTargetWindowClosing]);
}
