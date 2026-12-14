import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { PresentationCardAcquisitionSettlement } from "../../../game/presentation-v2";
import {
  publicDismantleSettlementRetirementKey,
} from "../../../game/public-target-card-settlement-lifecycle";
import type { CardAcquisitionSettlementCandidate } from "../projection/acquisition-types";
import type { GameEvent, PrivateStealParticipantResult } from "../../room-session/room-contracts";
import { privateStealParticipantScope, privateStealResultWasSeen } from "./private-acquisition-seen";
import { INTERACTION_SETTLEMENT_FADE_MS } from "./use-group-settlement";

export type DismantleSettlementLifecycleState = {
  eventId: string;
  roomCode: string;
  rootEventId: string;
  actionRevision: string | null;
  turnSeat: number;
  sourceSeat: number;
  publicSequence: number;
  exiting: boolean;
  journeySettled: boolean;
  h4VisibleSinceMs: number | null;
};

export type ActiveCardAcquisitionSettlementState = {
  eventId: string;
  roomCode: string;
  rootEventId: string;
  actionRevision: string | null;
  privateResultScope?: string;
  exiting: boolean;
  journeySettled: boolean;
  h4VisibleSinceMs: number | null;
};

export type TargetCardSettlementOutcome = "DISMANTLE_RESOLVED" | "STEAL_RESOLVED" | "RETALIATION_RESOLVED";
export type TargetCardSettlementActiveState = DismantleSettlementLifecycleState | ActiveCardAcquisitionSettlementState;
type StateSetter<T> = Dispatch<SetStateAction<T | null>>;
type SetterRef<T> = { current: StateSetter<T> };

export const PUBLIC_TARGET_CARD_SETTLEMENT_READ_MS = 3_000;

export function useTargetCardSettlementState() {
  const [activeDismantleSettlement, setActiveDismantleSettlement] = useState<DismantleSettlementLifecycleState | null>(null);
  const retiredDismantleSettlementIds = useRef(new Set<string>());
  const [activeStealSettlement, setActiveStealSettlement] = useState<ActiveCardAcquisitionSettlementState | null>(null);
  const setActiveDismantleSettlementRef = useRef(setActiveDismantleSettlement);
  const setActiveStealSettlementRef = useRef(setActiveStealSettlement);
  return {
    activeDismantleSettlement,
    setActiveDismantleSettlement,
    retiredDismantleSettlementIds,
    activeStealSettlement,
    setActiveStealSettlement,
    setActiveDismantleSettlementRef,
    setActiveStealSettlementRef,
  };
}

export function usePrivateStealSettlementReactivation({
  activePrivateStealParticipantResult,
  privateStealViewerSwitchPending,
  roomCode,
  viewerId,
  actionRevision,
  serverNow,
  cardAcquisitionSettlements,
  timeline,
  stealSettlementCandidate,
  setActiveStealSettlementRef,
}: {
  activePrivateStealParticipantResult: PrivateStealParticipantResult | null;
  privateStealViewerSwitchPending: boolean;
  roomCode: string;
  viewerId: string;
  actionRevision: string | undefined;
  serverNow: number | undefined;
  cardAcquisitionSettlements: PresentationCardAcquisitionSettlement[] | undefined;
  timeline: GameEvent[];
  stealSettlementCandidate: CardAcquisitionSettlementCandidate | null;
  setActiveStealSettlementRef: SetterRef<ActiveCardAcquisitionSettlementState>;
}) {
  useEffect(() => {
    const result = activePrivateStealParticipantResult;
    if (privateStealViewerSwitchPending || !result || result.viewerId !== viewerId || result.roomCode !== roomCode
      || (serverNow ?? Date.now()) > result.eligibleUntil
      || result.role === "TAKER" && (viewerId !== result.sourceId || !result.transferId)
      || result.role === "FORMER_OWNER" && viewerId !== result.targetId
      || privateStealResultWasSeen(privateStealParticipantScope(result))) return;
    const settlements = cardAcquisitionSettlements?.filter((candidate) => candidate.eventId === result.settlementEventId) ?? [];
    const settlement = settlements.length === 1 ? settlements[0] : null;
    const rootEvents = timeline.filter((event) => event.id === result.rootEventId);
    const settlementEvents = timeline.filter((event) => event.id === result.settlementEventId);
    const rootEvent = rootEvents.length === 1 ? rootEvents[0] : null;
    const settlementEvent = settlementEvents.length === 1 ? settlementEvents[0] : null;
    if (!settlement || settlement.semantics !== "PROVEN"
      || settlement.outcome !== (settlement.acquisitionKind === "RETALIATION" ? "RETALIATION_RESOLVED" : "STEAL_RESOLVED")
      || (result.acquisitionKind ?? "STEAL") !== settlement.acquisitionKind
      || settlement.sourceZone !== "hand" || settlement.rootEventId !== result.rootEventId
      || settlement.rootResolutionId !== result.rootResolutionId || settlement.sourceId !== result.sourceId
      || settlement.targetId !== result.targetId || settlement.affectedCardFace
      || !rootEvent || rootEvent.presentation === false || typeof rootEvent.privateToPlayerId === "string"
      || rootEvent.resolutionId !== result.rootResolutionId
      || settlementEvent?.type !== "message" || settlementEvent.finalResult !== true
      || settlementEvent.presentation === false || typeof settlementEvent.privateToPlayerId === "string") return;
    if (settlement.acquisitionKind === "STEAL") {
      if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.card.kind !== "Steal"
        || settlementEvent.publicStealSettlement?.semantics !== "PROVEN"
        || settlementEvent.publicStealSettlement.rootEventId !== result.rootEventId
        || settlementEvent.publicStealSettlement.rootResolutionId !== result.rootResolutionId
        || settlementEvent.publicStealSettlement.sourceId !== result.sourceId
        || settlementEvent.publicStealSettlement.targetId !== result.targetId
        || settlementEvent.publicStealSettlement.sourceZone !== "hand") return;
    } else {
      const proof = settlementEvent.publicCardAcquisitionSettlement;
      if (proof?.semantics !== "PROVEN" || proof.acquisitionKind !== "RETALIATION"
        || proof.rootEventId !== result.rootEventId || proof.rootResolutionId !== result.rootResolutionId
        || proof.sourceId !== result.sourceId || proof.targetId !== result.targetId || proof.sourceZone !== "hand"
        || proof.affectedCardFace !== undefined) return;
    }
    setActiveStealSettlementRef.current((current) => {
      const privateResultScope = privateStealParticipantScope(result);
      if (current?.eventId === result.settlementEventId && !current.exiting) {
        if (current.roomCode !== roomCode || current.rootEventId !== result.rootEventId
          || current.actionRevision !== (actionRevision ?? null)) return current;
        const journeySettled = settlement.acquisitionKind === "STEAL" || current.journeySettled;
        if (current.privateResultScope === privateResultScope && current.journeySettled === journeySettled) return current;
        return {
          ...current,
          privateResultScope,
          journeySettled,
          h4VisibleSinceMs: current.privateResultScope === privateResultScope ? current.h4VisibleSinceMs : null,
        };
      }
      return {
        eventId: result.settlementEventId,
        roomCode: result.roomCode,
        rootEventId: result.rootEventId,
        actionRevision: actionRevision ?? null,
        privateResultScope,
        exiting: false,
        journeySettled: settlement.acquisitionKind === "STEAL",
        h4VisibleSinceMs: null,
      };
    });
    // Stable native state dispatch is read through its ref to preserve the predecessor dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePrivateStealParticipantResult, privateStealViewerSwitchPending, actionRevision, roomCode, viewerId,
    cardAcquisitionSettlements, serverNow, timeline,
    stealSettlementCandidate?.action.eventId, stealSettlementCandidate?.journeySettled]);
}

export function useRetaliationSettlementJourneyReadiness({
  activeStealSettlement,
  activeStealSettlementMustHide,
  retaliationSettlementH4Active,
  publicH4Owner,
  stealSettlementCandidate,
  setActiveStealSettlementRef,
}: {
  activeStealSettlement: ActiveCardAcquisitionSettlementState | null;
  activeStealSettlementMustHide: boolean;
  retaliationSettlementH4Active: boolean;
  publicH4Owner: { eventId: string; owner: string } | null;
  stealSettlementCandidate: CardAcquisitionSettlementCandidate | null;
  setActiveStealSettlementRef: SetterRef<ActiveCardAcquisitionSettlementState>;
}) {
  useEffect(() => {
    const settlement = stealSettlementCandidate?.action;
    const active = activeStealSettlement;
    if (settlement?.acquisitionKind !== "RETALIATION" || !active || active.eventId !== settlement.eventId
      || active.journeySettled || activeStealSettlementMustHide || !retaliationSettlementH4Active) return;
    const trySettle = () => {
      const copy = [...document.querySelectorAll<HTMLElement>("[data-public-h4-event-id]")]
        .find((element) => element.dataset.publicH4EventId === settlement.eventId
          && element.dataset.publicCardAnnouncementDelivery === "VISIBLE"
          && element.dataset.publicH4Owner === publicH4Owner?.owner);
      if (copy) {
        setActiveStealSettlementRef.current((current) => current?.eventId === settlement.eventId && !current.journeySettled
          ? { ...current, journeySettled: true }
          : current);
      }
    };
    const observer = new MutationObserver(trySettle);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ["data-public-card-announcement-delivery", "data-public-h4-owner", "style", "class"] });
    trySettle();
    return () => {
      observer.disconnect();
    };
    // Keep the original event/journey dependency contract and read the stable setter through its ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStealSettlement?.eventId, activeStealSettlement?.journeySettled, activeStealSettlementMustHide,
    publicH4Owner?.owner, retaliationSettlementH4Active, stealSettlementCandidate?.action.eventId,
    stealSettlementCandidate?.action.acquisitionKind]);
}

export function useTargetCardSettlementRetirement({
  activeDismantleSettlement,
  activeDismantleSettlementEventKey,
  activeDismantleSettlementRetirementReason,
  retiredDismantleSettlementIds,
  activeStealSettlement,
  currentPrivateStealSettlementScope,
  privateStealViewerSwitchPending,
  activeStealSettlementHasNewerH4Owner,
  activeStealSettlementHasNewerDiscardTransition,
  clientRootEventId,
  actionRevision,
  roomCode,
  setActiveDismantleSettlementRef,
  setActiveStealSettlementRef,
}: {
  activeDismantleSettlement: DismantleSettlementLifecycleState | null;
  activeDismantleSettlementEventKey: string | null;
  activeDismantleSettlementRetirementReason: string | null;
  retiredDismantleSettlementIds: { current: Set<string> };
  activeStealSettlement: ActiveCardAcquisitionSettlementState | null;
  currentPrivateStealSettlementScope: string | null;
  privateStealViewerSwitchPending: boolean;
  activeStealSettlementHasNewerH4Owner: boolean;
  activeStealSettlementHasNewerDiscardTransition: boolean;
  clientRootEventId: string | undefined;
  actionRevision: string | undefined;
  roomCode: string;
  setActiveDismantleSettlementRef: SetterRef<DismantleSettlementLifecycleState>;
  setActiveStealSettlementRef: SetterRef<ActiveCardAcquisitionSettlementState>;
}) {
  useEffect(() => {
    const liveRootEventId = clientRootEventId;
    if (activeDismantleSettlement && activeDismantleSettlementRetirementReason) {
      retiredDismantleSettlementIds.current.add(publicDismantleSettlementRetirementKey(activeDismantleSettlement));
      setActiveDismantleSettlementRef.current((current) => current?.eventId === activeDismantleSettlement.eventId
        && current.roomCode === activeDismantleSettlement.roomCode ? null : current);
    }

    if (!activeStealSettlement) return;
    const currentScope = currentPrivateStealSettlementScope;
    const canReplaceViewerOwner = Boolean(activeStealSettlement.privateResultScope && currentScope
      && currentScope !== activeStealSettlement.privateResultScope && !privateStealViewerSwitchPending
      && !privateStealResultWasSeen(currentScope));
    const privateOwnerWasRevoked = Boolean(activeStealSettlement.privateResultScope
      && currentScope !== activeStealSettlement.privateResultScope
      && !privateStealViewerSwitchPending && !canReplaceViewerOwner);
    const rootWasSuperseded = Boolean(liveRootEventId && liveRootEventId !== activeStealSettlement.rootEventId);
    const shouldRetire = activeStealSettlement.roomCode !== roomCode
      || activeStealSettlement.actionRevision !== (actionRevision ?? null)
      || activeStealSettlementHasNewerH4Owner || activeStealSettlementHasNewerDiscardTransition
      || rootWasSuperseded || privateOwnerWasRevoked;
    if (shouldRetire) {
      setActiveStealSettlementRef.current((current) => current?.eventId === activeStealSettlement.eventId ? null : current);
    }
    // Preserve the predecessor members; refs hold the stable native setters and retirement set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDismantleSettlement, activeDismantleSettlementEventKey, activeDismantleSettlementRetirementReason, activeStealSettlement,
    activeStealSettlementHasNewerH4Owner, activeStealSettlementHasNewerDiscardTransition,
    clientRootEventId, currentPrivateStealSettlementScope,
    privateStealViewerSwitchPending, actionRevision, roomCode]);
}

export function useTargetCardSettlementVisibleRead({
  activeTargetCardSettlement,
  activeTargetCardSettlementEventId,
  activeTargetCardSettlementJourneySettled,
  activeTargetCardSettlementExiting,
  activeTargetCardSettlementOutcome,
  activeStealSettlementMustHide,
  publicActivityKind,
  publicCardDisplayReady,
  publicH4Owner,
  retaliationSettlementH4Active,
  roomCode,
  roomStatus,
  stealSettlementCandidate,
  publicInteractionAccessibleLabel,
  setActiveDismantleSettlementRef,
  setActiveStealSettlementRef,
}: {
  activeTargetCardSettlement: TargetCardSettlementActiveState | null;
  activeTargetCardSettlementEventId: string | null;
  activeTargetCardSettlementJourneySettled: boolean;
  activeTargetCardSettlementExiting: boolean;
  activeTargetCardSettlementOutcome: TargetCardSettlementOutcome | null;
  activeStealSettlementMustHide: boolean;
  publicActivityKind: string;
  publicCardDisplayReady: boolean;
  publicH4Owner: { eventId: string; owner: string } | null;
  retaliationSettlementH4Active: boolean;
  roomCode: string;
  roomStatus: string;
  stealSettlementCandidate: CardAcquisitionSettlementCandidate | null;
  publicInteractionAccessibleLabel: string | undefined;
  setActiveDismantleSettlementRef: SetterRef<DismantleSettlementLifecycleState>;
  setActiveStealSettlementRef: SetterRef<ActiveCardAcquisitionSettlementState>;
}) {
  useEffect(() => {
    if (!activeTargetCardSettlementEventId || !activeTargetCardSettlementJourneySettled
      || activeTargetCardSettlementOutcome !== "RETALIATION_RESOLVED" && !publicCardDisplayReady
      || activeTargetCardSettlementOutcome === "RETALIATION_RESOLVED" && !retaliationSettlementH4Active
      || activeTargetCardSettlementExiting
      || activeTargetCardSettlement?.roomCode !== roomCode
      || activeTargetCardSettlementOutcome === "STEAL_RESOLVED" && activeStealSettlementMustHide) return;
    const eventId = activeTargetCardSettlementEventId;
    const outcome = activeTargetCardSettlementOutcome;
    let visibleSinceMs = activeTargetCardSettlement.h4VisibleSinceMs;
    let visibleFrames = visibleSinceMs === null ? 0 : 2;
    let unreadableSinceMs: number | null = null;
    let frameId = 0;
    const updateVisibleSince = (next: number | null) => {
      if (outcome === "DISMANTLE_RESOLVED") {
        setActiveDismantleSettlementRef.current((current) => current?.eventId === eventId && current.h4VisibleSinceMs !== next
          ? { ...current, h4VisibleSinceMs: next }
          : current);
      } else {
        setActiveStealSettlementRef.current((current) => current?.eventId === eventId && current.h4VisibleSinceMs !== next
          ? { ...current, h4VisibleSinceMs: next }
          : current);
      }
    };
    const resetVisibleReadWhenHidden = () => {
      if (document.visibilityState === "visible") return;
      visibleSinceMs = null;
      visibleFrames = 0;
      unreadableSinceMs = null;
      updateVisibleSince(null);
    };
    const isVisibleInViewport = (element: HTMLElement | null | undefined) => {
      if (!element || !element.isConnected || document.visibilityState !== "visible") return false;
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) <= 0.01
        || rect.width <= 0 || rect.height <= 0 || rect.left < 0 || rect.top < 0
        || rect.right > window.innerWidth || rect.bottom > window.innerHeight) return false;
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const parentStyle = window.getComputedStyle(parent);
        if (parentStyle.display === "none" || parentStyle.visibility === "hidden" || Number(parentStyle.opacity) <= 0.01) return false;
        if (parent.matches('[data-public-card-display="true"]')) break;
      }
      return true;
    };
    const hasReadableH4 = () => {
      const display = outcome === "RETALIATION_RESOLVED" ? null : [...document.querySelectorAll<HTMLElement>('[data-public-card-display="true"]')]
        .find((element) => element.dataset.publicCardSettlementEventId === eventId
          && element.dataset.publicCardSettlementOutcome === outcome
          && element.dataset.publicCardReady === "true");
      const matchingCopies = outcome === "RETALIATION_RESOLVED" ? []
        : [...document.querySelectorAll<HTMLElement>('[data-public-card-announcement="true"]')]
          .filter((element) => element.dataset.publicH4EventId === eventId
            && element.dataset.publicCardAnnouncementEventId === eventId);
      const copy = outcome === "RETALIATION_RESOLVED"
        ? [...document.querySelectorAll<HTMLElement>("[data-public-h4-event-id]")]
          .find((element) => element.dataset.publicH4EventId === eventId
            && element.dataset.publicH4Owner === publicH4Owner?.owner)
        : matchingCopies.length === 1 ? matchingCopies[0] : null;
      if (outcome === "RETALIATION_RESOLVED") {
        if (!retaliationSettlementH4Active || !copy || copy.dataset.publicCardAnnouncementDelivery !== "VISIBLE"
          || copy.getAttribute("aria-label") !== publicInteractionAccessibleLabel
          || !isVisibleInViewport(copy)) return false;
      } else if (!display || !copy
        || (copy.dataset.publicCardResult !== undefined && copy.dataset.publicCardResult !== outcome)
        || copy.dataset.publicCardAnnouncementDelivery !== "VISIBLE" || !isVisibleInViewport(copy)) return false;
      const concealedHandSteal = (outcome === "STEAL_RESOLVED" || outcome === "RETALIATION_RESOLVED")
        && stealSettlementCandidate?.action.eventId === eventId
        && stealSettlementCandidate.action.sourceZone === "hand";
      if (concealedHandSteal || outcome === "RETALIATION_RESOLVED") {
        const resultCard = [...document.querySelectorAll<HTMLElement>("[data-public-result-event-id]")]
          .find((element) => element.dataset.publicResultEventId === eventId);
        if (!resultCard || resultCard.dataset.publicResultLayout !== "placed" || !isVisibleInViewport(resultCard)) return false;
      }
      const copyRect = copy.getBoundingClientRect();
      const blockingOverlay = [...document.querySelectorAll<HTMLElement>(
        ".public-activity-chip, .visible-countdown, .opponent-inspection-floating-shell, .card-details-panel, .hero-details-panel, .card-pool-target-stage",
      )].some((overlay) => {
        const rect = overlay.getBoundingClientRect();
        const style = window.getComputedStyle(overlay);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) <= 0.01 || rect.width <= 0 || rect.height <= 0) return false;
        return copyRect.left < rect.right && copyRect.right > rect.left
          && copyRect.top < rect.bottom && copyRect.bottom > rect.top;
      });
      return !blockingOverlay;
    };
    const sampleVisibleRead = (now: number) => {
      if (!hasReadableH4()) {
        if (visibleSinceMs !== null && unreadableSinceMs === null) unreadableSinceMs = now;
        frameId = window.requestAnimationFrame(sampleVisibleRead);
        return;
      }
      if (visibleSinceMs !== null && unreadableSinceMs !== null) {
        visibleSinceMs += now - unreadableSinceMs;
        unreadableSinceMs = null;
        updateVisibleSince(visibleSinceMs);
      }
      visibleFrames += 1;
      if (visibleSinceMs === null && visibleFrames >= 2) {
        visibleSinceMs = now;
        updateVisibleSince(now);
      }
      const turnReady = roomStatus === "playing" && publicActivityKind === "turn";
      const concealedHandSteal = (outcome === "STEAL_RESOLVED" || outcome === "RETALIATION_RESOLVED")
        && stealSettlementCandidate?.action.eventId === eventId
        && stealSettlementCandidate.action.sourceZone === "hand";
      const requiredReadMs = outcome === "DISMANTLE_RESOLVED" || concealedHandSteal || outcome === "RETALIATION_RESOLVED"
        ? PUBLIC_TARGET_CARD_SETTLEMENT_READ_MS
        : turnReady ? 2_000 : PUBLIC_TARGET_CARD_SETTLEMENT_READ_MS;
      if (visibleSinceMs !== null && now - visibleSinceMs >= requiredReadMs) {
        if (outcome === "DISMANTLE_RESOLVED") {
          setActiveDismantleSettlementRef.current((current) => current?.eventId === eventId ? { ...current, exiting: true } : current);
        } else {
          setActiveStealSettlementRef.current((current) => current?.eventId === eventId ? { ...current, exiting: true } : current);
        }
        return;
      }
      frameId = window.requestAnimationFrame(sampleVisibleRead);
    };
    document.addEventListener("visibilitychange", resetVisibleReadWhenHidden);
    frameId = window.requestAnimationFrame(sampleVisibleRead);
    return () => {
      document.removeEventListener("visibilitychange", resetVisibleReadWhenHidden);
      window.cancelAnimationFrame(frameId);
    };
    // Preserve the original visible-read dependency list, including its known accessible-label capture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTargetCardSettlement?.eventId, activeTargetCardSettlement?.exiting, activeTargetCardSettlement?.journeySettled,
    activeTargetCardSettlement?.h4VisibleSinceMs, activeTargetCardSettlement?.roomCode,
    activeTargetCardSettlementEventId, activeTargetCardSettlementExiting, activeTargetCardSettlementJourneySettled,
    activeTargetCardSettlementOutcome, activeStealSettlementMustHide, publicActivityKind, publicCardDisplayReady,
    publicH4Owner?.owner, retaliationSettlementH4Active, roomCode, roomStatus,
    stealSettlementCandidate?.action.eventId, stealSettlementCandidate?.action.sourceZone]);
}

export function useDismantleSettlementFade({
  activeDismantleSettlement,
  retiredDismantleSettlementIds,
  setActiveDismantleSettlementRef,
}: {
  activeDismantleSettlement: DismantleSettlementLifecycleState | null;
  retiredDismantleSettlementIds: { current: Set<string> };
  setActiveDismantleSettlementRef: SetterRef<DismantleSettlementLifecycleState>;
}) {
  useEffect(() => {
    if (!activeDismantleSettlement?.exiting) return;
    const eventId = activeDismantleSettlement.eventId;
    const identity = activeDismantleSettlement;
    const timer = window.setTimeout(() => {
      retiredDismantleSettlementIds.current.add(publicDismantleSettlementRetirementKey(identity));
      setActiveDismantleSettlementRef.current((current) => current?.eventId === eventId && current.roomCode === identity.roomCode ? null : current);
    }, INTERACTION_SETTLEMENT_FADE_MS);
    return () => window.clearTimeout(timer);
    // Preserve the original fade identity dependencies; the retirement set and setter are stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDismantleSettlement?.eventId, activeDismantleSettlement?.exiting]);
}

export function useAcquisitionSettlementFade({
  activeStealSettlement,
  setActiveStealSettlementRef,
}: {
  activeStealSettlement: ActiveCardAcquisitionSettlementState | null;
  setActiveStealSettlementRef: SetterRef<ActiveCardAcquisitionSettlementState>;
}) {
  useEffect(() => {
    if (!activeStealSettlement?.exiting) return;
    const eventId = activeStealSettlement.eventId;
    const timer = window.setTimeout(() => setActiveStealSettlementRef.current((current) => current?.eventId === eventId ? null : current), INTERACTION_SETTLEMENT_FADE_MS);
    return () => window.clearTimeout(timer);
    // Stable native dispatch remains outside the original fade dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStealSettlement?.eventId, activeStealSettlement?.exiting]);
}
