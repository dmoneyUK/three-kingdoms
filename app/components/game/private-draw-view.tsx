import { CardFace } from "../../card-face";
import type { Card } from "../../../game/model";

export type PrivateDrawViewProps = {
  visible: boolean;
  normalDrawVisible: boolean;
  normalDrawEventId?: string;
  roomCode: string;
  viewerId: string;
  normalDrawCards: readonly Card[];
  genericArrivals: readonly { transferId: string; card: Card }[];
};

export function PrivateDrawView({
  visible,
  normalDrawVisible,
  normalDrawEventId,
  roomCode,
  viewerId,
  normalDrawCards,
  genericArrivals,
}: PrivateDrawViewProps) {
  if (!visible) return null;

  return <div className="played-card-stage private-draw-stage" role="status" data-normal-draw-event-id={normalDrawEventId}
    data-private-hand-arrival-stage={!normalDrawVisible && genericArrivals.length > 0 ? "true" : undefined}
    data-private-hand-arrival-room-code={!normalDrawVisible && genericArrivals.length > 0 ? roomCode : undefined}
    data-private-hand-arrival-viewer-id={!normalDrawVisible && genericArrivals.length > 0 ? viewerId : undefined}
    data-private-hand-arrival-card-count={!normalDrawVisible && genericArrivals.length > 0 ? genericArrivals.length : undefined}>
    <div className="private-draw-content"><div className="private-draw-row" role="region" aria-label="Private drawn cards; scroll horizontally to view all" tabIndex={normalDrawCards.length > 3 ? 0 : undefined}>
      {normalDrawVisible
        ? normalDrawCards.map((drawn) => <CardFace card={drawn} key={drawn.id} />)
        : genericArrivals.map((arrival) => <CardFace card={arrival.card} key={arrival.transferId} />)}
    </div></div>
  </div>;
}
