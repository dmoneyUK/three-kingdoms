import { useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { EMPTY_MOBILE_SEAT_RING_METRICS, isMobileSeatRingEnabled, sameMobileSeatRingMetrics, subscribeMobileSeatRingMeasurements, type MobileSeatRingMetrics } from "../../layout/mobile-seat-ring";

export type PlayerBoardMeasurementState = {
  playerBoardRef: RefObject<HTMLDivElement | null>;
  mobileSeatRingMetrics: MobileSeatRingMetrics;
  setMobileSeatRingMetrics: Dispatch<SetStateAction<MobileSeatRingMetrics>>;
};

export function usePlayerBoardMeasurementState(): PlayerBoardMeasurementState {
  const playerBoardRef = useRef<HTMLDivElement | null>(null);
  const [mobileSeatRingMetrics, setMobileSeatRingMetrics] = useState<MobileSeatRingMetrics>(EMPTY_MOBILE_SEAT_RING_METRICS);
  return { playerBoardRef, mobileSeatRingMetrics, setMobileSeatRingMetrics };
}

export function usePlayerBoardMeasurementEffect(state: PlayerBoardMeasurementState, isPhoneViewport: boolean, roomCode: string, viewerId: string, totalPlayers: number) {
  useLayoutEffect(() => {
    const supportedMobileRing = isMobileSeatRingEnabled(isPhoneViewport, totalPlayers);
    const resetMetrics = () => state.setMobileSeatRingMetrics((current) => sameMobileSeatRingMetrics(current, EMPTY_MOBILE_SEAT_RING_METRICS)
      ? current
      : EMPTY_MOBILE_SEAT_RING_METRICS);
    if (!supportedMobileRing) {
      resetMetrics();
      return;
    }
    const board = state.playerBoardRef.current;
    if (!board) return;
    return subscribeMobileSeatRingMeasurements({
      board,
      totalPlayers,
      onMetrics: (next) => state.setMobileSeatRingMetrics((current) => sameMobileSeatRingMetrics(current, next) ? current : next),
    });
    // The effect retains its original viewport, room, viewer and seat-count lifecycle. Ref and dispatch identities are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPhoneViewport, roomCode, viewerId, totalPlayers]);
}
