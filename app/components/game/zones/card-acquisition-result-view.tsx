"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Card } from "../../../../game/model";
import { cardDefinition } from "../../../../game/cards";
import { CardFace } from "../../../card-face";
import type { PrivateStealParticipantResult } from "../../../room-session/room-contracts";
import type { CardAcquisitionSettlementCandidate } from "../../../presentation/projection/acquisition-types";
import { markPrivateStealResultSeen, privateStealParticipantScope, privateStealResultWasSeen } from "../../../presentation/lifecycle/private-acquisition-seen";
import { layoutPublicResultCards } from "../../../public-result-layout";
import { ConcealedCardBack } from "../../../concealed-card-back";
import { publicResultNominalCenter } from "./zone-view-geometry";

type PublicSettlementCardResult = {
  eventId: string;
  rootEventId: string;
  outcome: "discarded" | "obtained";
  card?: Card;
  anonymousHandBack?: boolean;
  privateResultScope?: string;
  accessibleLabel: string;
};

export function CardAcquisitionSettlementResultLayer({ roomCode, hidden, candidate, participant }: {
  roomCode: string;
  hidden: boolean;
  candidate: CardAcquisitionSettlementCandidate | null;
  participant: PrivateStealParticipantResult | null;
}) {
  const action = candidate?.action;
  const publicCardFace = action?.sourceZone === "hand" ? undefined : action?.affectedCardFace;
  if (hidden || !candidate?.journeySettled || !action || (!publicCardFace && action.sourceZone !== "hand")) return null;
  const kindLabel = action.acquisitionKind === "RETALIATION" ? "Retaliation" : "Steal";
  const privateScope = !publicCardFace && participant ? privateStealParticipantScope(participant) : undefined;
  const result: PublicSettlementCardResult = {
    eventId: action.eventId,
    rootEventId: action.rootEventId,
    outcome: "obtained",
    ...(publicCardFace ? { card: publicCardFace }
      : participant ? { card: participant.card, privateResultScope: privateScope }
        : { anonymousHandBack: true }),
    accessibleLabel: publicCardFace
      ? `${kindLabel} obtained ${cardDefinition(publicCardFace.kind).name} from ${candidate.target.name}`
      : participant?.role === "TAKER"
        ? `Private ${kindLabel} result: ${cardDefinition(participant.card.kind).name}, ${participant.card.rank} ${participant.card.suit}. The card was added to your Hand.`
        : participant?.role === "FORMER_OWNER"
          ? `Private ${kindLabel} result: ${cardDefinition(participant.card.kind).name}, ${participant.card.rank} ${participant.card.suit}. The card was taken from your Hand.`
          : `A concealed Hand card was obtained from ${candidate.target.name}`,
  };
  const key = `${roomCode}:${action.rootEventId}:${action.eventId}:${privateScope ?? "anonymous"}`;
  return <PublicSettlementCardResult key={key} result={result} />;
}

export function PublicSettlementCardResult({ result }: { result: PublicSettlementCardResult }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [initialPrivateFaceScope] = useState(() => result.privateResultScope
    && !privateStealResultWasSeen(result.privateResultScope) ? result.privateResultScope : null);
  const privateFaceVisible = Boolean(result.privateResultScope && initialPrivateFaceScope === result.privateResultScope);
  const renderedCard = result.privateResultScope ? privateFaceVisible ? result.card : undefined : result.card;
  const showAnonymousBack = result.anonymousHandBack || Boolean(result.privateResultScope && !privateFaceVisible);

  useEffect(() => {
    const scope = result.privateResultScope;
    if (!scope || !privateFaceVisible) return;
    let markedSeen = false;
    let frame = 0;
    const markWhenFirstVisible = () => {
      const card = cardRef.current;
      const bounds = card?.getBoundingClientRect();
      const style = card ? window.getComputedStyle(card) : null;
      const visible = Boolean(card && card.isConnected && card.dataset.publicResultLayout === "placed"
        && document.visibilityState === "visible" && style?.display !== "none" && style?.visibility !== "hidden"
        && Number(style?.opacity ?? 0) > 0.01 && bounds && bounds.width > 0 && bounds.height > 0
        && bounds.left >= 0 && bounds.top >= 0 && bounds.right <= window.innerWidth && bounds.bottom <= window.innerHeight);
      if (visible && !markedSeen) {
        markPrivateStealResultSeen(scope);
        markedSeen = true;
        return;
      }
      frame = window.requestAnimationFrame(markWhenFirstVisible);
    };
    frame = window.requestAnimationFrame(markWhenFirstVisible);
    return () => window.cancelAnimationFrame(frame);
  }, [privateFaceVisible, result.privateResultScope]);

  useLayoutEffect(() => {
    const cardElement = cardRef.current;
    const table = cardElement?.closest<HTMLElement>(".play-table");
    if (!cardElement || !table) return;
    const measure = () => {
      const preferredCenter = publicResultNominalCenter(table);
      const layout = preferredCenter
        ? layoutPublicResultCards(1, { width: table.clientWidth, height: table.clientHeight }, preferredCenter, {
          maxCardWidth: 90,
          minCardWidth: 42,
        })
        : null;
      const placement = layout?.placements[0];
      cardElement.dataset.publicResultLayout = layout ? "placed" : "blocked";
      cardElement.style.visibility = layout && placement ? "visible" : "hidden";
      if (!layout || !placement) return;
      cardElement.style.left = `${placement.centerX}px`;
      cardElement.style.top = `${placement.centerY}px`;
      cardElement.style.width = `${layout.cardWidth}px`;
      cardElement.style.height = `${layout.cardHeight}px`;
    };
    measure();
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(table);
    window.addEventListener("resize", measure);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [result.eventId, result.rootEventId]);

  const accessibleLabel = result.privateResultScope && !privateFaceVisible
    ? "Concealed Hand card result; identity hidden"
    : result.accessibleLabel;
  return <div className="table-resolution-layer public-result-card-layer" role="img" aria-label={accessibleLabel}>
    <div ref={cardRef}
      className="public-result-card public-discard-neutral"
      data-public-result-event-id={result.eventId}
      data-public-result-root-event-id={result.rootEventId}
      data-public-result-outcome={result.outcome}
      data-public-result-face={result.privateResultScope ? privateFaceVisible ? "private" : "anonymous-back" : renderedCard ? "public" : "anonymous-back"}
      {...(renderedCard ? { "data-public-result-card-id": renderedCard.id } : {})}
    >
      {renderedCard
        ? <CardFace card={renderedCard} settlementCardId={renderedCard.id} />
        : showAnonymousBack
          ? <ConcealedCardBack backRole="public-result" />
          : null}
    </div>
  </div>;
}
