import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { INTERACTION_SETTLEMENT_FADE_MS } from "./use-group-settlement";

export type HarvestSettlementLifecycleState = { eventId: string; exiting: boolean };
export type HarvestSettlementLifecycleSetter = Dispatch<SetStateAction<HarvestSettlementLifecycleState | null>>;

export const HARVEST_SETTLEMENT_READ_MS = 600;
export const HARVEST_SETTLEMENT_REDUCED_READ_MS = 120;

export function useHarvestSettlementState() {
  const [activeBumperHarvestSettlement, setActiveBumperHarvestSettlement] = useState<HarvestSettlementLifecycleState | null>(null);
  return [activeBumperHarvestSettlement, setActiveBumperHarvestSettlement] as const;
}

export function useHarvestSettlementEffects({
  activeBumperHarvestSettlement,
  activeBumperHarvestSettlementEventId,
  activeBumperHarvestSettlementExiting,
  publicCardDisplayReady,
  setActiveBumperHarvestSettlementRef,
}: {
  activeBumperHarvestSettlement: HarvestSettlementLifecycleState | null;
  activeBumperHarvestSettlementEventId: string | null;
  activeBumperHarvestSettlementExiting: boolean;
  publicCardDisplayReady: boolean;
  setActiveBumperHarvestSettlementRef: { current: HarvestSettlementLifecycleSetter };
}) {
  useEffect(() => {
    if (!activeBumperHarvestSettlementEventId || !publicCardDisplayReady
      || activeBumperHarvestSettlement?.eventId !== activeBumperHarvestSettlementEventId || activeBumperHarvestSettlement.exiting) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      setActiveBumperHarvestSettlementRef.current((current) => current?.eventId === activeBumperHarvestSettlementEventId
        ? reducedMotion ? null : { ...current, exiting: true }
        : current);
    }, reducedMotion ? HARVEST_SETTLEMENT_REDUCED_READ_MS : HARVEST_SETTLEMENT_READ_MS - INTERACTION_SETTLEMENT_FADE_MS);
    return () => window.clearTimeout(timer);
    // This ref stores the native stable useState dispatch; preserve the predecessor dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBumperHarvestSettlement?.eventId, activeBumperHarvestSettlement?.exiting, activeBumperHarvestSettlementEventId, publicCardDisplayReady]);

  useEffect(() => {
    if (!activeBumperHarvestSettlementExiting || !activeBumperHarvestSettlementEventId
      || activeBumperHarvestSettlement?.eventId !== activeBumperHarvestSettlementEventId) return;
    const timer = window.setTimeout(() => setActiveBumperHarvestSettlementRef.current((current) => current?.eventId === activeBumperHarvestSettlementEventId ? null : current), INTERACTION_SETTLEMENT_FADE_MS);
    return () => window.clearTimeout(timer);
    // This ref stores the native stable useState dispatch; preserve the predecessor dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBumperHarvestSettlement?.eventId, activeBumperHarvestSettlementExiting, activeBumperHarvestSettlementEventId]);
}
