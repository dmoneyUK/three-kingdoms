import type { PresentationCardAcquisitionSettlement } from "../../../game/presentation-v2";
import type { GameEvent } from "../../room-session/room-contracts";
import type { Player } from "../../components/game/player-types";

export type CardAcquisitionSettlementCandidate = {
  action: PresentationCardAcquisitionSettlement;
  rootEvent: GameEvent;
  settlementEvent: Extract<GameEvent, { type: "message" }>;
  source: Player;
  target: Player;
  exiting: boolean;
  journeySettled: boolean;
  h4VisibleSinceMs: number | null;
};
