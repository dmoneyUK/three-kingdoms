import { useEffect, type Dispatch, type SetStateAction } from "react";

export type ActiveSkillEffectSettlement = { eventId: string; exiting: boolean };

export function useSkillEffectSettlementRead(input: {
  settlement: ActiveSkillEffectSettlement | null;
  setSettlement: Dispatch<SetStateAction<ActiveSkillEffectSettlement | null>>;
  interactionSettlementMs: number;
  interactionSettlementReducedMs: number;
  interactionSettlementFadeMs: number;
}) {
  const {
    settlement, setSettlement, interactionSettlementMs, interactionSettlementReducedMs, interactionSettlementFadeMs,
  } = input;
  useEffect(() => {
    const settlementEventId = settlement?.eventId;
    if (!settlementEventId || settlement?.exiting) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      setSettlement((current) => current?.eventId === settlementEventId
        ? { ...current, exiting: true }
        : current);
    }, reducedMotion ? interactionSettlementReducedMs : interactionSettlementMs - interactionSettlementFadeMs);
    return () => window.clearTimeout(timer);
  }, [settlement?.eventId, settlement?.exiting, setSettlement, interactionSettlementMs,
    interactionSettlementReducedMs, interactionSettlementFadeMs]);
}
