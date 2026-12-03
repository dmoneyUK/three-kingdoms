import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export type GroupSettlementLifecycleState = { eventId: string; exiting: boolean };
export type GroupSettlementLifecycleSetter = Dispatch<SetStateAction<GroupSettlementLifecycleState | null>>;

export const GROUP_SETTLEMENT_READ_MS = 2_400;
export const INTERACTION_SETTLEMENT_FADE_MS = 150;

export function useGroupSettlementState() {
  const [activeGroupSettlement, setActiveGroupSettlement] = useState<GroupSettlementLifecycleState | null>(null);
  return [activeGroupSettlement, setActiveGroupSettlement] as const;
}

export function useGroupSettlementEffects({
  activeGroupSettlement,
  activeGroupSettlementEventId,
  activeGroupSettlementExiting,
  publicCardDisplayReady,
  setActiveGroupSettlementRef,
}: {
  activeGroupSettlement: GroupSettlementLifecycleState | null;
  activeGroupSettlementEventId: string | null;
  activeGroupSettlementExiting: boolean;
  publicCardDisplayReady: boolean;
  setActiveGroupSettlementRef: { current: GroupSettlementLifecycleSetter };
}) {
  useEffect(() => {
    if (!activeGroupSettlementEventId || !publicCardDisplayReady
      || activeGroupSettlement?.eventId !== activeGroupSettlementEventId || activeGroupSettlement.exiting) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      setActiveGroupSettlementRef.current((current) => current?.eventId === activeGroupSettlementEventId
        ? reducedMotion ? null : { ...current, exiting: true }
        : current);
    }, GROUP_SETTLEMENT_READ_MS - (reducedMotion ? 0 : INTERACTION_SETTLEMENT_FADE_MS));
    return () => window.clearTimeout(timer);
    // This ref stores the native stable useState dispatch; preserve the predecessor dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroupSettlement?.eventId, activeGroupSettlement?.exiting, activeGroupSettlementEventId, publicCardDisplayReady]);

  useEffect(() => {
    if (!activeGroupSettlementExiting || !activeGroupSettlementEventId
      || activeGroupSettlement?.eventId !== activeGroupSettlementEventId) return;
    const timer = window.setTimeout(() => setActiveGroupSettlementRef.current((current) => current?.eventId === activeGroupSettlementEventId ? null : current), INTERACTION_SETTLEMENT_FADE_MS);
    return () => window.clearTimeout(timer);
    // This ref stores the native stable useState dispatch; preserve the predecessor dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGroupSettlement?.eventId, activeGroupSettlementExiting, activeGroupSettlementEventId]);
}
