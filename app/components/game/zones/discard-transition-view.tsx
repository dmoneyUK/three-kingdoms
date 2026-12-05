"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { GameEvent } from "../../../room-session/room-contracts";
import type { Player } from "../player-types";
import { CardFace } from "../../../card-face";
import { eventCards } from "../../../presentation/projection/event-helpers";
import { PUBLIC_DISCARD_HANDOFF_MS } from "../../../../game/public-discard-handoff";
import type { PublicDiscardTransitionRoute } from "../../../public-discard-transition";
import { centerRelativeToTable, findAnchor, findEquipmentSlotAnchor, publicResultNominalCenter } from "./zone-view-geometry";
import { layoutPublicResultCards } from "../../../public-result-layout";

export function PublicDiscardCardTransition({ event, route, players, myTableIndex, onPresented }: {
  event: GameEvent;
  route: PublicDiscardTransitionRoute;
  players: Player[];
  myTableIndex: number;
  onPresented: (route: PublicDiscardTransitionRoute) => void;
}) {
  const items = useMemo(() => {
    const cardsById = new Map(eventCards(event).map((card) => [card.id, card]));
    return route.transitions.flatMap((transition) => {
      const card = cardsById.get(transition.physicalCardId);
      return card ? [{ transition, card }] : [];
    });
  }, [event, route.transitions]);
  const revealRefs = useRef(new Map<string, HTMLDivElement>());
  const groupRef = useRef<HTMLDivElement>(null);
  const completedRef = useRef<{ claimId: string; cardIds: Set<string> }>({ claimId: route.claimId, cardIds: new Set() });
  const latestPresentationRef = useRef({ route, onPresented });

  useEffect(() => {
    latestPresentationRef.current = { route, onPresented };
  }, [onPresented, route]);

  useEffect(() => {
    let retired = false;
    const retire = () => {
      if (retired) return;
      retired = true;
      const current = latestPresentationRef.current;
      current.onPresented(current.route);
    };
    const fallback = window.setTimeout(retire, PUBLIC_DISCARD_HANDOFF_MS);
    const visibilityChanged = () => {
      if (document.visibilityState !== "visible") retire();
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      window.clearTimeout(fallback);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [route.claimId]);

  useLayoutEffect(() => {
    completedRef.current = { claimId: route.claimId, cardIds: new Set() };
  }, [route.claimId]);

  useLayoutEffect(() => {
    const table = Array.from(revealRefs.current.values())[0]?.closest<HTMLElement>(".play-table");
    const shell = table?.closest<HTMLElement>(".game-shell");
    if (!table || !shell) return;
    const localPlayerId = players[myTableIndex]?.id;
    const discard = findAnchor(shell, "data-discard-anchor", "true");
    const sources = items.map(({ transition, card }) => {
      if (transition.from.zone === "EQUIPMENT") {
        return transition.from.slot ? findEquipmentSlotAnchor(shell, transition.from.ownerId, transition.from.slot) : null;
      }
      if (transition.from.zone === "JUDGEMENT") {
        return findAnchor(shell, "data-judgement-id", card.id)
          ?? findAnchor(shell, "data-player-anchor", transition.from.ownerId);
      }
      return transition.from.ownerId === localPlayerId
        ? findAnchor(shell, "data-hand-card-id", card.id)
          ?? findAnchor(shell, "data-card-origin-anchor", transition.from.ownerId)
          ?? findAnchor(shell, "data-player-anchor", transition.from.ownerId)
        : findAnchor(shell, "data-player-anchor", transition.from.ownerId);
    });
    const measure = () => {
      const preferredCenter = publicResultNominalCenter(table);
      const layout = preferredCenter
        ? layoutPublicResultCards(items.length, { width: table.clientWidth, height: table.clientHeight }, preferredCenter) : null;
      if (groupRef.current) groupRef.current.dataset.publicDiscardLayout = layout ? `${layout.rows}-rows` : "blocked";
      items.forEach(({ card }, itemIndex) => {
        const reveal = revealRefs.current.get(card.id);
        const placement = layout?.placements[itemIndex];
        if (!reveal) return;
        if (!layout || !placement) {
          reveal.style.visibility = "hidden";
          return;
        }
        reveal.style.visibility = "visible";
        const source = sources[itemIndex];
        const origin = source ? centerRelativeToTable(table, source) : { x: table.clientWidth / 2, y: table.clientHeight / 2 };
        const destination = discard ? centerRelativeToTable(table, discard) : { x: table.clientWidth / 2, y: table.clientHeight / 2 };
        reveal.style.setProperty("--origin-x", `${origin.x}px`);
        reveal.style.setProperty("--origin-y", `${origin.y}px`);
        reveal.style.setProperty("--discard-reveal-x", `${placement.centerX}px`);
        reveal.style.setProperty("--discard-reveal-y", `${placement.centerY}px`);
        reveal.style.setProperty("--discard-card-width", `${layout.cardWidth}px`);
        reveal.style.setProperty("--discard-card-height", `${layout.cardHeight}px`);
        reveal.style.setProperty("--discard-x", `${destination.x}px`);
        reveal.style.setProperty("--discard-y", `${destination.y}px`);
      });
    };
    measure();
    const blockedFallback = window.requestAnimationFrame(() => {
      if (groupRef.current?.dataset.publicDiscardLayout === "blocked") {
        latestPresentationRef.current.onPresented(latestPresentationRef.current.route);
      }
    });
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(table);
    if (discard) resizeObserver.observe(discard);
    sources.forEach((source) => { if (source) resizeObserver.observe(source); });
    window.addEventListener("resize", measure);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", measure);
      window.cancelAnimationFrame(blockedFallback);
    };
  }, [items, myTableIndex, players]);

  if (items.length !== route.transitions.length) return null;
  return <div ref={groupRef} className="table-resolution-layer public-zone-transition-layer public-discard-transition-group" role="status" aria-label="Public discarded cards">
    {items.map(({ card }) => <div
      ref={(node) => { if (node) revealRefs.current.set(card.id, node); else revealRefs.current.delete(card.id); }}
      className="active-table-reveal direct-discard public-discard-neutral"
      data-settlement-event-id={event.id}
      data-public-zone-transition-event-id={route.eventId}
      data-public-zone-transition-card-id={card.id}
      data-public-zone-transition-destination="DISCARD"
      key={`${route.claimId}:${card.id}`}
      onAnimationEnd={(animation) => {
        if (animation.target !== animation.currentTarget || animation.animationName !== "revealedCardsToDiscard") return;
        if (completedRef.current.claimId !== route.claimId) completedRef.current = { claimId: route.claimId, cardIds: new Set() };
        if (completedRef.current.cardIds.has(card.id)) return;
        completedRef.current.cardIds.add(card.id);
        if (completedRef.current.cardIds.size === items.length) onPresented(route);
      }}><div><CardFace card={card} settlementCardId={card.id} /></div>
    </div>)}
  </div>;
}
