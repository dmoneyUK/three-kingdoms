import type { CSSProperties, Ref } from "react";
import type { MobileSeatRingMetrics } from "../../layout/mobile-seat-ring";
import { OpponentPlayerCard, type OpponentPlayerCardProps } from "./opponent-player-card";

export type PlayerBoardViewProps = {
  boardRef: Ref<HTMLDivElement>;
  totalPlayers: number;
  mobileSeatRingEnabled: boolean;
  mobileSeatRingMetrics: MobileSeatRingMetrics;
  mobileSideSeatCount: number;
  style: CSSProperties | undefined;
  seats: readonly OpponentPlayerCardProps[];
};

export function PlayerBoardView({ boardRef, totalPlayers, mobileSeatRingEnabled, mobileSeatRingMetrics, mobileSideSeatCount, style, seats }: PlayerBoardViewProps) {
  return <div ref={boardRef} className="player-board" aria-label="Players" data-player-count={totalPlayers} data-seat-topology={totalPlayers >= 5 ? "side-column" : "top-row"} data-mobile-top-ring={mobileSeatRingEnabled ? "true" : undefined} data-mobile-top-capacity={mobileSeatRingEnabled ? mobileSeatRingMetrics.topCapacity : undefined} data-mobile-side-count={mobileSeatRingEnabled ? mobileSideSeatCount : undefined} data-measured-board-width={mobileSeatRingEnabled ? mobileSeatRingMetrics.boardWidth : undefined} style={style}>
    {seats.map((seat) => <OpponentPlayerCard key={`square-${seat.player.id}`} {...seat} />)}
  </div>;
}
