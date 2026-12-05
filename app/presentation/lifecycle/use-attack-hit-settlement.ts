import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { AttackHitSettlementHoldIdentity } from "../../../game/attack-dodge-settlement-lifecycle";

export type ActiveAttackHitSettlement = {
  eventId: string;
  exiting: boolean;
  firstRenderedAt: number | null;
  lifecycle: AttackHitSettlementHoldIdentity;
};

export type ActiveAttackHitSettlementSetter = Dispatch<SetStateAction<ActiveAttackHitSettlement | null>>;

export const ATTACK_HIT_SETTLEMENT_READ_MS = 2_000;
export const ATTACK_HIT_SETTLEMENT_FADE_MS = 180;

export function useAttackHitSettlementState() {
  return useState<ActiveAttackHitSettlement | null>(null);
}

export function useAttackHitSettlementEffects({
  activeAttackHitSettlement,
  setActiveAttackHitSettlement,
  activeAttackHitSettlementEventId,
  activeAttackHitSettlementExiting,
  attackHitSettlementSuperseded,
  publicCardDisplayReady,
  onPublicCounterReadVisible,
  recordAttackHitSettlementRetirement,
  attackHitSettlementRetirementReason,
}: {
  activeAttackHitSettlement: ActiveAttackHitSettlement | null;
  setActiveAttackHitSettlement: ActiveAttackHitSettlementSetter;
  activeAttackHitSettlementEventId: string | null;
  activeAttackHitSettlementExiting: boolean;
  attackHitSettlementSuperseded: boolean;
  publicCardDisplayReady: boolean;
  onPublicCounterReadVisible: (token: string, durationMs: number, visible: boolean) => void;
  recordAttackHitSettlementRetirement: (hold: AttackHitSettlementHoldIdentity) => void;
  attackHitSettlementRetirementReason: string | null;
}) {
  useEffect(() => {
    if (!activeAttackHitSettlementEventId || activeAttackHitSettlement?.eventId !== activeAttackHitSettlementEventId
      || activeAttackHitSettlement.exiting || attackHitSettlementSuperseded) return;
    const resetVisibleHold = () => {
      if (activeAttackHitSettlement.firstRenderedAt === null) return;
      setActiveAttackHitSettlement((current) => current?.eventId === activeAttackHitSettlementEventId && !current.exiting
        ? { ...current, firstRenderedAt: null }
        : current);
    };
    if (!publicCardDisplayReady) {
      resetVisibleHold();
      return;
    }

    const hasVisibleSettlementComposition = () => {
      const display = [...document.querySelectorAll<HTMLElement>('[data-public-card-display="true"]')]
        .find((element) => element.dataset.publicCardSettlementEventId === activeAttackHitSettlementEventId);
      const primaryCard = display?.querySelector<HTMLElement>("[data-public-card-primary-card='true']");
      const cardFace = primaryCard?.querySelector<HTMLElement>(".played-card");
      const result = display?.querySelector<HTMLElement>('[data-public-card-result="ATTACK_DAMAGE_APPLIED"]');
      const visible = (element: Element | null | undefined) => {
        if (!element) return false;
        const style = window.getComputedStyle(element);
        const bounds = element.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0
          && bounds.width > 0 && bounds.height > 0;
      };
      return display?.dataset.publicCardReady === "true"
        && display.dataset.publicCardRootEventId === activeAttackHitSettlement.lifecycle.rootEventId
        && display.dataset.publicCardTargetId === activeAttackHitSettlement.lifecycle.targetId
        && display.dataset.publicCardId === activeAttackHitSettlement.lifecycle.rootCardId
        && primaryCard?.dataset.publicCardJourneyPhase === "parked"
        && visible(cardFace) && visible(result);
    };

    let frameId = 0;
    let visibleSince = activeAttackHitSettlement.firstRenderedAt;
    let visibleFrames = visibleSince === null ? 0 : 2;
    const checkVisibleHold = (now: number) => {
      const visibleComposition = hasVisibleSettlementComposition();
      if (!visibleComposition) {
        visibleSince = null;
        visibleFrames = 0;
        resetVisibleHold();
        frameId = window.requestAnimationFrame(checkVisibleHold);
        return;
      }
      visibleFrames += 1;
      if (visibleSince === null && visibleFrames >= 2) {
        visibleSince = now;
        onPublicCounterReadVisible("attack-hit:" + activeAttackHitSettlementEventId, ATTACK_HIT_SETTLEMENT_READ_MS, true);
        setActiveAttackHitSettlement((current) => current?.eventId === activeAttackHitSettlementEventId
          && current.firstRenderedAt === null
          ? { ...current, firstRenderedAt: now }
          : current);
      }
      if (visibleSince !== null && now - visibleSince >= ATTACK_HIT_SETTLEMENT_READ_MS) {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          recordAttackHitSettlementRetirement(activeAttackHitSettlement.lifecycle);
          setActiveAttackHitSettlement((current) => current?.eventId === activeAttackHitSettlementEventId ? null : current);
        } else {
          setActiveAttackHitSettlement((current) => current?.eventId === activeAttackHitSettlementEventId
            ? { ...current, exiting: true }
            : current);
        }
        return;
      }
      frameId = window.requestAnimationFrame(checkVisibleHold);
    };
    frameId = window.requestAnimationFrame(checkVisibleHold);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
    // Keep the predecessor dependency contract; useState dispatch is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAttackHitSettlement, activeAttackHitSettlementEventId, attackHitSettlementSuperseded, onPublicCounterReadVisible, recordAttackHitSettlementRetirement, publicCardDisplayReady]);

  useEffect(() => {
    if (!activeAttackHitSettlementExiting || !activeAttackHitSettlementEventId
      || activeAttackHitSettlement?.eventId !== activeAttackHitSettlementEventId) return;
    const timer = window.setTimeout(() => {
      recordAttackHitSettlementRetirement(activeAttackHitSettlement.lifecycle);
      setActiveAttackHitSettlement((current) => current?.eventId === activeAttackHitSettlementEventId ? null : current);
    }, ATTACK_HIT_SETTLEMENT_FADE_MS);
    return () => window.clearTimeout(timer);
    // Keep the predecessor dependency contract; useState dispatch is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAttackHitSettlement, activeAttackHitSettlementExiting, activeAttackHitSettlementEventId, recordAttackHitSettlementRetirement]);

  useEffect(() => {
    if (!activeAttackHitSettlement || !attackHitSettlementRetirementReason) return;
    // The candidate is already hidden by the render-time retirement reason;
    // persist that identity without causing a cascading state update here.
    recordAttackHitSettlementRetirement(activeAttackHitSettlement.lifecycle);
  }, [activeAttackHitSettlement, attackHitSettlementRetirementReason, recordAttackHitSettlementRetirement]);
}
