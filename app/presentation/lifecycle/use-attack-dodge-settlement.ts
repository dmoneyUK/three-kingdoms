import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  persistRetiredAttackDodgeComposition,
  type AttackDodgePublicActionEvent,
  type AttackDodgeSettlementHoldIdentity,
  type AttackDodgeSettlementSupersessionReason,
} from "../../../game/attack-dodge-settlement-lifecycle";
import type { PresentationAttackDodgeResponse } from "../../../game/presentation-v2";
import { recordAttackDodgeUxTrace } from "../../attack-dodge-ux-trace";
import type { AttackDodgeResponseCandidate } from "../projection/attack-dodge";
import type { PublicCardDisplayAction } from "../journeys/contracts";

export type ActiveAttackDodgeSettlement = {
  eventId: string;
  proof: PresentationAttackDodgeResponse;
  action: PublicCardDisplayAction;
  lifecycle: AttackDodgeSettlementHoldIdentity;
  instance: string | null;
  sessionEpoch: number;
  phase: "reading" | "exiting" | "complete";
  remainingMs: number;
};

export type ActiveAttackDodgeSettlementSetter = Dispatch<SetStateAction<ActiveAttackDodgeSettlement | null>>;
export type AttackDodgeSettlementCapturedSnapshotSetter = Dispatch<SetStateAction<ReadonlySet<string>>>;

export const ATTACK_DODGE_SETTLEMENT_READ_MS = 2_000;
export const ATTACK_DODGE_SETTLEMENT_FADE_MS = 180;

export function useAttackDodgeSettlementState() {
  const [activeAttackDodgeSettlement, setActiveAttackDodgeSettlement] = useState<ActiveAttackDodgeSettlement | null>(null);
  const attackDodgeSettlementCapturedEventIds = useRef(new Set<string>());
  const [attackDodgeSettlementCapturedEventIdsSnapshot, setAttackDodgeSettlementCapturedEventIdsSnapshot] = useState<ReadonlySet<string>>(() => new Set());
  const attackDodgeSettlementRetirementLoggedEventIds = useRef(new Set<string>());
  return {
    activeAttackDodgeSettlement,
    setActiveAttackDodgeSettlement,
    attackDodgeSettlementCapturedEventIds,
    attackDodgeSettlementCapturedEventIdsSnapshot,
    setAttackDodgeSettlementCapturedEventIdsSnapshot,
    attackDodgeSettlementRetirementLoggedEventIds,
  };
}

type RetiredAttackDodgeComposition = {
  roomCode: string; instance?: string | null; sessionEpoch?: number; eventIds: Set<string>; cardIds: Set<string>;
};

function sameRetirementScope(composition: RetiredAttackDodgeComposition, roomCode: string, instance: string | null, sessionEpoch: number) {
  return composition.roomCode === roomCode && (composition.instance ?? null) === instance
    && (composition.sessionEpoch ?? 0) === sessionEpoch;
}

function captureKey(roomCode: string, instance: string | null, sessionEpoch: number, eventId: string) {
  return instance === null ? eventId : JSON.stringify([roomCode, instance, sessionEpoch, eventId]);
}

function persistAttackDodgeSettlementRetirement(held: ActiveAttackDodgeSettlement): RetiredAttackDodgeComposition {
  let storage: Storage | null = null;
  try {
    if (typeof window !== "undefined") storage = window.localStorage;
  } catch { /* In-memory retirement remains available when persistent storage is blocked. */ }
  const eventIds = [held.lifecycle.rootEventId, held.lifecycle.responseEventId];
  const cardIds = [held.action.cardFace?.id, ...(held.action.publicCardEffectFrame?.materials.map(({ card }) => card.id) ?? []), held.action.response?.cardFace?.id]
    .filter((id): id is string => Boolean(id));
  const persisted = persistRetiredAttackDodgeComposition(storage, held.lifecycle.roomCode, eventIds, cardIds, held.instance);
  return { roomCode: held.lifecycle.roomCode, instance: held.instance, sessionEpoch: held.sessionEpoch,
    eventIds: new Set(persisted.eventIds), cardIds: new Set(persisted.cardIds) };
}

export function useAttackDodgeSettlementEffects({
  activeAttackDodgeSettlement,
  setActiveAttackDodgeSettlement,
  attackDodgeSettlementCapturedEventIds,
  setAttackDodgeSettlementCapturedEventIdsSnapshot,
  attackDodgeSettlementRetirementLoggedEventIds,
  attackDodgeHoldSupersessionReason,
  roomPhase,
  roomTurnSeat,
  currentActionKind,
  currentActionTriggerEvent,
  publishRetiredAttackDodgeComposition,
  activeAttackDodgeSettlementEventId,
  publicCardDisplayReady,
  publicCardDisplayAction,
  attackDodgeDisplayCandidate,
  persistedRetiredAttackDodgeEvents,
  attackDodgeSettlementAlreadyActive,
  attackDodgePublicActions,
  roomCode,
  sessionInstance = null,
  sessionEpoch = 0,
  visibleActiveAttackDodgeSettlement,
  activeAttackDodgeSettlementReadingEventId,
  activeAttackDodgeSettlementRemainingMs,
  activeAttackDodgeSettlementExitingEventId,
  onPublicCounterReadVisible,
  retiredAttackDodgeComposition,
}: {
  activeAttackDodgeSettlement: ActiveAttackDodgeSettlement | null;
  setActiveAttackDodgeSettlement: ActiveAttackDodgeSettlementSetter;
  attackDodgeSettlementCapturedEventIds: { current: Set<string> };
  setAttackDodgeSettlementCapturedEventIdsSnapshot: AttackDodgeSettlementCapturedSnapshotSetter;
  attackDodgeSettlementRetirementLoggedEventIds: { current: Set<string> };
  attackDodgeHoldSupersessionReason: AttackDodgeSettlementSupersessionReason | null;
  roomPhase: string | null;
  roomTurnSeat: number | null;
  currentActionKind: string | null | undefined;
  currentActionTriggerEvent: string | null | undefined;
  publishRetiredAttackDodgeComposition: (composition: RetiredAttackDodgeComposition) => void;
  activeAttackDodgeSettlementEventId: string | null;
  publicCardDisplayReady: boolean;
  publicCardDisplayAction: PublicCardDisplayAction | null;
  attackDodgeDisplayCandidate: AttackDodgeResponseCandidate | null;
  persistedRetiredAttackDodgeEvents: ReadonlySet<string>;
  attackDodgeSettlementAlreadyActive: boolean;
  attackDodgePublicActions: readonly AttackDodgePublicActionEvent[];
  roomCode: string;
  sessionInstance?: string | null;
  sessionEpoch?: number;
  visibleActiveAttackDodgeSettlement: ActiveAttackDodgeSettlement | null;
  activeAttackDodgeSettlementReadingEventId: string | null;
  activeAttackDodgeSettlementRemainingMs: number | null;
  activeAttackDodgeSettlementExitingEventId: string | null;
  onPublicCounterReadVisible: (token: string, durationMs: number, visible: boolean) => void;
  retiredAttackDodgeComposition: { current: RetiredAttackDodgeComposition };
}) {
  useEffect(() => {
    const held = activeAttackDodgeSettlement;
    const reason = attackDodgeHoldSupersessionReason;
    if (!held || !reason) return;
    const key = captureKey(held.lifecycle.roomCode, held.instance, held.sessionEpoch, held.eventId);
    if (attackDodgeSettlementRetirementLoggedEventIds.current.has(key)) return;
    attackDodgeSettlementRetirementLoggedEventIds.current.add(key);
    const superseded = persistAttackDodgeSettlementRetirement(held);
    const priorComposition = retiredAttackDodgeComposition.current;
    if (sameRetirementScope(priorComposition, held.lifecycle.roomCode, held.instance, held.sessionEpoch)) {
      superseded.eventIds.forEach((eventId) => priorComposition.eventIds.add(eventId));
      superseded.cardIds.forEach((cardId) => priorComposition.cardIds.add(cardId));
      publishRetiredAttackDodgeComposition(priorComposition);
    }
    recordAttackDodgeUxTrace("attack-dodge-settlement-retired", {
      reason,
      rootEventId: held.lifecycle.rootEventId,
      responseEventId: held.lifecycle.responseEventId,
      roomPhase,
      turnSeat: roomTurnSeat,
      currentActionKind: currentActionKind ?? null,
      currentActionTriggerEvent: currentActionTriggerEvent ?? null,
    });
    // The existing composition refs and publisher are stable across renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAttackDodgeSettlement, attackDodgeHoldSupersessionReason, currentActionKind, currentActionTriggerEvent, roomPhase, roomTurnSeat, publishRetiredAttackDodgeComposition]);

  useEffect(() => {
    const action = publicCardDisplayAction;
    const proof = attackDodgeDisplayCandidate?.proof;
    if (!activeAttackDodgeSettlementEventId || !publicCardDisplayReady
      || !action?.response || action.response.eventId !== activeAttackDodgeSettlementEventId
      || !proof || proof.responseEventId !== activeAttackDodgeSettlementEventId
      || persistedRetiredAttackDodgeEvents.has(proof.rootEventId)
      || persistedRetiredAttackDodgeEvents.has(proof.responseEventId)
      || attackDodgeSettlementAlreadyActive) return;
    const key = captureKey(roomCode, sessionInstance, sessionEpoch, activeAttackDodgeSettlementEventId);
    if (attackDodgeSettlementCapturedEventIds.current.has(key)) return;
    attackDodgeSettlementCapturedEventIds.current.add(key);
    setAttackDodgeSettlementCapturedEventIdsSnapshot((current) => {
      if (current.has(activeAttackDodgeSettlementEventId)) return current;
      return new Set([...current, activeAttackDodgeSettlementEventId]);
    });
    const retired = sameRetirementScope(retiredAttackDodgeComposition.current, roomCode, sessionInstance, sessionEpoch)
      ? retiredAttackDodgeComposition.current
      : { roomCode, instance: sessionInstance, sessionEpoch, eventIds: new Set<string>(), cardIds: new Set<string>() };
    retired.eventIds.add(proof.rootEventId);
    retired.eventIds.add(proof.responseEventId);
    if (action.cardFace?.id) retired.cardIds.add(action.cardFace.id);
    if (action.response.cardFace?.id) retired.cardIds.add(action.response.cardFace.id);
    publishRetiredAttackDodgeComposition(retired);
    setActiveAttackDodgeSettlement({
      eventId: activeAttackDodgeSettlementEventId,
      proof,
      action,
      instance: sessionInstance,
      sessionEpoch,
      lifecycle: {
        roomCode,
        phase: roomPhase,
        turnSeat: roomTurnSeat,
        rootEventId: proof.rootEventId,
        responseEventId: proof.responseEventId,
        interactionId: proof.interactionId,
        rootFrameId: proof.rootFrameId,
        sourceId: proof.rootSourceId,
        targetId: proof.targetId,
        publicActionEventIds: attackDodgePublicActions.map((event) => event.eventId),
      },
      phase: "reading",
      remainingMs: ATTACK_DODGE_SETTLEMENT_READ_MS,
    });
    // The captured event ref, snapshot and shared composition remain the existing owners.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attackDodgeDisplayCandidate, attackDodgeSettlementAlreadyActive, activeAttackDodgeSettlementEventId, attackDodgePublicActions, persistedRetiredAttackDodgeEvents, roomCode, roomPhase, roomTurnSeat, publicCardDisplayAction, publicCardDisplayReady, publishRetiredAttackDodgeComposition, sessionInstance, sessionEpoch]);

  useEffect(() => {
    if (!activeAttackDodgeSettlementReadingEventId || activeAttackDodgeSettlementRemainingMs === null || !publicCardDisplayReady) return;
    const held = visibleActiveAttackDodgeSettlement;
    if (!held) return;
    const eventId = activeAttackDodgeSettlementReadingEventId;
    const remainingMs = activeAttackDodgeSettlementRemainingMs;
    let frameId = 0;
    let stableVisibleFrames = 0;
    let visibleSince: number | null = null;
    let timer: number | null = null;
    let elapsed = false;
    let cancelled = false;
    const currentHoldScope = () => sameRetirementScope(
      retiredAttackDodgeComposition.current, held.lifecycle.roomCode, held.instance, held.sessionEpoch,
    );
    const visible = (element: Element | null | undefined) => {
      if (!element) return false;
      const style = window.getComputedStyle(element);
      const bounds = element.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0
        && bounds.width > 0 && bounds.height > 0;
    };
    const hasVisibleResultCard = () => {
      const display = [...document.querySelectorAll<HTMLElement>('[data-public-card-display="true"]')]
        .find((element) => element.dataset.publicCardEventId === eventId);
      const primaryCard = display?.querySelector<HTMLElement>("[data-public-card-primary-card='true']");
      const cardFace = primaryCard?.querySelector<HTMLElement>(".played-card");
      const result = display?.querySelector<HTMLElement>('[data-public-card-result="ATTACK_BLOCKED_BY_DODGE"]');
      return display?.dataset.publicCardReady === "true"
        && display.dataset.publicCardSettlementEventId === eventId
        && display.dataset.publicCardSettlementOutcome === "ATTACK_BLOCKED_BY_DODGE"
        && display.dataset.publicCardRootEventId === held?.lifecycle.rootEventId
        && display.dataset.publicCardActorId === held?.proof.responseActorId
        && display.dataset.publicCardId === held?.action.response?.cardFace?.id
        && primaryCard?.dataset.publicCardJourneyPhase === "parked"
        && visible(cardFace) && visible(result);
    };
    const retire = () => {
      if (cancelled || !currentHoldScope()) return;
      elapsed = true;
      if (held?.eventId === eventId && held.phase === "reading") {
        const retired = persistAttackDodgeSettlementRetirement(held);
        const composition = retiredAttackDodgeComposition.current;
        if (currentHoldScope()) {
          retired.eventIds.forEach((retiredEventId) => composition.eventIds.add(retiredEventId));
          retired.cardIds.forEach((retiredCardId) => composition.cardIds.add(retiredCardId));
          publishRetiredAttackDodgeComposition(composition);
        }
      }
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setActiveAttackDodgeSettlement((current) => current?.lifecycle === held?.lifecycle && current?.eventId === eventId && current.phase === "reading"
        ? { ...current, phase: reducedMotion ? "complete" : "exiting", remainingMs: 0 }
        : current);
    };
    const checkVisibleComposition = (now: number) => {
      if (cancelled || !currentHoldScope()) return;
      if (!hasVisibleResultCard()) {
        if (visibleSince !== null) {
          const visibleMs = now - visibleSince;
          visibleSince = null;
          stableVisibleFrames = 0;
          setActiveAttackDodgeSettlement((current) => current?.lifecycle === held?.lifecycle && current?.eventId === eventId && current.phase === "reading"
            ? { ...current, remainingMs: Math.max(0, current.remainingMs - visibleMs) }
            : current);
        }
        frameId = window.requestAnimationFrame(checkVisibleComposition);
        return;
      }
      stableVisibleFrames += 1;
      if (visibleSince === null && stableVisibleFrames >= 2) {
        visibleSince = now;
        onPublicCounterReadVisible("attack-dodge:" + eventId, remainingMs, true);
        timer = window.setTimeout(retire, Math.max(0, remainingMs));
      }
      frameId = window.requestAnimationFrame(checkVisibleComposition);
    };
    frameId = window.requestAnimationFrame(checkVisibleComposition);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frameId);
      if (timer !== null) window.clearTimeout(timer);
      if (visibleSince !== null && !elapsed) {
        const visibleMs = performance.now() - visibleSince;
        setActiveAttackDodgeSettlement((current) => current?.lifecycle === held?.lifecycle && current?.eventId === eventId && current.phase === "reading"
          ? { ...current, remainingMs: Math.max(0, current.remainingMs - visibleMs) }
          : current);
      }
    };
    // Keep the predecessor read dependencies, including live card readiness and callback report.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleActiveAttackDodgeSettlement, activeAttackDodgeSettlementReadingEventId, activeAttackDodgeSettlementRemainingMs, onPublicCounterReadVisible, publicCardDisplayReady, publishRetiredAttackDodgeComposition]);

  useEffect(() => {
    if (!activeAttackDodgeSettlementExitingEventId) return;
    const eventId = activeAttackDodgeSettlementExitingEventId;
    const lifecycle = visibleActiveAttackDodgeSettlement?.lifecycle;
    const timer = window.setTimeout(() => {
      setActiveAttackDodgeSettlement((current) => current?.lifecycle === lifecycle && current?.eventId === eventId && current.phase === "exiting"
        ? { ...current, phase: "complete" }
        : current);
    }, ATTACK_DODGE_SETTLEMENT_FADE_MS);
    return () => window.clearTimeout(timer);
    // Keep the predecessor dependency contract; useState dispatch is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAttackDodgeSettlementExitingEventId, visibleActiveAttackDodgeSettlement?.lifecycle]);
}
