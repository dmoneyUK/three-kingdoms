import type { PresentationCardAcquisitionSettlement } from "../../../game/presentation-v2";
import type { GameEvent } from "../../room-session/room-contracts";

export type CardAcquisitionPublicPlayer = Readonly<{ id: string; name: string }>;

/** Exact lifecycle snapshot consumed by the public acquisition projection. */
export type CardAcquisitionSettlementActiveSnapshot = Readonly<{
  eventId: string;
  roomCode: string;
  rootEventId: string;
  actionRevision: string | null;
  exiting: boolean;
  journeySettled: boolean;
  h4VisibleSinceMs: number | null;
}>;

export type CardAcquisitionSettlementCandidate = {
  action: PresentationCardAcquisitionSettlement;
  rootEvent: GameEvent;
  settlementEvent: Extract<GameEvent, { type: "message" }>;
  source: CardAcquisitionPublicPlayer;
  target: CardAcquisitionPublicPlayer;
  exiting: boolean;
  journeySettled: boolean;
  h4VisibleSinceMs: number | null;
};
