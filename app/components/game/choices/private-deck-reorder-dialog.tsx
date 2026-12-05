"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type * as React from "react";
import { cardDefinition } from "../../../../game/cards";
import type { Card } from "../../../../game/model";
import { CardPoolDecisionFooter, CardPoolMiniFace } from "../../../card-pool-panel";

type DeckZone = "top" | "bottom";
type DeckArrangement = Record<DeckZone, string[]>;
type DeckDrag = {
  pointerId: number;
  pointerType: string;
  cardId: string;
  fromZone: DeckZone;
  fromIndex: number;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  width: number;
  height: number;
  left: number;
  top: number;
  active: boolean;
  targetZone: DeckZone | null;
  insertionIndex: number | null;
  touchScrollAxis?: "x" | "y";
  scrolling?: boolean;
  sourceElement: HTMLElement;
};
type DeckEdgeScroll = { row: HTMLElement; zone: DeckZone; direction: -1 | 1; pointerId: number };

const DECK_ZONES: readonly DeckZone[] = ["top", "bottom"];
const DECK_ZONE_LABELS: Readonly<Record<DeckZone, string>> = {
  top: "Top of Deck",
  bottom: "Bottom of Deck",
};

export function insertDeckCard(arrangement: DeckArrangement, cardId: string, destination: DeckZone, insertionIndex: number): DeckArrangement {
  const source = DECK_ZONES.find((zone) => arrangement[zone].includes(cardId));
  if (!source) return arrangement;
  const sourceIndex = arrangement[source].indexOf(cardId);
  if (source === destination && sourceIndex === insertionIndex) return arrangement;
  const next: DeckArrangement = { top: [...arrangement.top], bottom: [...arrangement.bottom] };
  next[source].splice(sourceIndex, 1);
  const target = next[destination];
  target.splice(Math.max(0, Math.min(insertionIndex, target.length)), 0, cardId);
  return next;
}

export function zoneInsertionIndex(row: HTMLElement, cardId: string, pointerX: number): number {
  const items = [...row.querySelectorAll<HTMLElement>("[data-deck-card-id]")].filter((item) => item.dataset.deckCardId !== cardId);
  for (let index = 0; index < items.length; index += 1) {
    const bounds = items[index].getBoundingClientRect();
    if (pointerX < bounds.left + bounds.width / 2) return index;
  }
  return items.length;
}

export function PrivateDeckReorderDialog({ cards, minTop, maxTop, disabled, error, onCardDetails, onSubmit }: { cards: Card[]; minTop: number; maxTop: number; disabled: boolean; error: string; onCardDetails: (card: Card, trigger: HTMLElement) => void; onSubmit: (topCardIds: string[], bottomCardIds: string[]) => void }) {
  const [arrangement, setArrangement] = useState<DeckArrangement>(() => ({ top: cards.map((card) => card.id), bottom: [] }));
  const arrangementRef = useRef(arrangement);
  const [drag, setDrag] = useState<DeckDrag | null>(null);
  const dragRef = useRef<DeckDrag | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const suppressDetailsClickRef = useRef(false);
  const suppressDetailsClickTimerRef = useRef<number | null>(null);
  const edgeScrollRef = useRef<DeckEdgeScroll | null>(null);
  const edgeScrollIntervalRef = useRef<number | null>(null);
  const [edgeScrollZone, setEdgeScrollZone] = useState<DeckZone | null>(null);
  const [focusCardId, setFocusCardId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const dialogRef = useRef<HTMLElement | null>(null);
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const previousCardRectsRef = useRef(new Map<string, { left: number; top: number; zone: string | null }>());
  const held = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  useEffect(() => {
    const cancelOnLostCapture = (event: PointerEvent) => {
      const session = dragRef.current;
      if (!session || session.pointerId !== event.pointerId) return;
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
      edgeScrollRef.current = null;
      if (edgeScrollIntervalRef.current !== null) window.clearInterval(edgeScrollIntervalRef.current);
      edgeScrollIntervalRef.current = null;
      dragRef.current = null;
      setEdgeScrollZone(null);
      setDrag(null);
    };
    document.addEventListener("lostpointercapture", cancelOnLostCapture, true);
    return () => document.removeEventListener("lostpointercapture", cancelOnLostCapture, true);
  }, []);
  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
  };
  const stopEdgeAutoScroll = () => {
    const wasActive = edgeScrollRef.current !== null;
    edgeScrollRef.current = null;
    if (edgeScrollIntervalRef.current !== null) window.clearInterval(edgeScrollIntervalRef.current);
    edgeScrollIntervalRef.current = null;
    if (wasActive) setEdgeScrollZone(null);
  };
  const releaseCapture = (session: DeckDrag) => {
    try {
      if (session.sourceElement.hasPointerCapture(session.pointerId)) session.sourceElement.releasePointerCapture(session.pointerId);
    } catch {
      // The browser may already have released capture after pointercancel.
    }
  };
  const clearDrag = (session: DeckDrag) => {
    clearHoldTimer();
    stopEdgeAutoScroll();
    if (dragRef.current?.pointerId === session.pointerId) dragRef.current = null;
    setDrag(null);
    releaseCapture(session);
  };
  const commitMove = (cardId: string, zone: DeckZone, index: number) => {
    const current = arrangementRef.current;
    const next = insertDeckCard(current, cardId, zone, index);
    if (next === current) return;
    arrangementRef.current = next;
    setArrangement(next);
    setFocusCardId(cardId);
    const card = held.get(cardId);
    const finalIndex = next[zone].indexOf(cardId);
    if (card && finalIndex >= 0) setAnnouncement(cardDefinition(card.kind).name + " moved to " + DECK_ZONE_LABELS[zone] + ", position " + (finalIndex + 1) + ".");
  };
  const locateDropTarget = (session: DeckDrag, clientX: number, clientY: number) => {
    const hit = document.elementFromPoint(clientX, clientY);
    const zoneElement = hit?.closest<HTMLElement>("[data-deck-zone]");
    if (!zoneElement || !dialogRef.current?.contains(zoneElement)) return null;
    const zone = zoneElement.dataset.deckZone as DeckZone | undefined;
    if (!zone || !DECK_ZONES.includes(zone)) return null;
    const row = zoneElement.querySelector<HTMLElement>("[data-deck-zone-items]");
    if (!row) return null;
    const bounds = row.getBoundingClientRect();
    const edgeDirection = row.scrollWidth <= row.clientWidth + 1 ? 0
      : clientX < bounds.left + 24 ? -1
        : clientX > bounds.right - 24 ? 1 : 0;
    return { zone, row, edgeDirection: edgeDirection as -1 | 0 | 1, index: zoneInsertionIndex(row, session.cardId, clientX) };
  };
  function scheduleEdgeAutoScroll(pointerId: number, row: HTMLElement, zone: DeckZone, direction: -1 | 1) {
    const activeEdge = edgeScrollRef.current;
    if (activeEdge?.pointerId === pointerId && activeEdge.row === row && activeEdge.zone === zone && activeEdge.direction === direction) return;
    stopEdgeAutoScroll();
    edgeScrollRef.current = { pointerId, row, zone, direction };
    setEdgeScrollZone(zone);
    edgeScrollIntervalRef.current = window.setInterval(() => {
      const edge = edgeScrollRef.current;
      const active = dragRef.current;
      if (!edge || edge.pointerId !== pointerId || !active || active.pointerId !== pointerId || !active.active) {
        stopEdgeAutoScroll();
        return;
      }
      const previous = edge.row.scrollLeft;
      edge.row.scrollLeft = Math.max(0, Math.min(edge.row.scrollWidth - edge.row.clientWidth, previous + edge.direction * 9));
      if (edge.row.scrollLeft === previous) {
        stopEdgeAutoScroll();
        return;
      }
      const next = {
        ...active,
        targetZone: edge.zone,
        insertionIndex: zoneInsertionIndex(edge.row, active.cardId, active.clientX),
      };
      dragRef.current = next;
      setDrag(next);
    }, 16);
  }
  function updateDragPosition(session: DeckDrag, clientX: number, clientY: number) {
    const width = Math.min(session.width, Math.max(0, window.innerWidth - 16));
    const left = Math.max(8, Math.min(clientX - width / 2, window.innerWidth - width - 8));
    let top = clientY - session.height - 18;
    if (top < 8) top = clientY + 18;
    top = Math.max(8, Math.min(top, window.innerHeight - session.height - 8));
    const target = locateDropTarget(session, clientX, clientY);
    const next = { ...session, clientX, clientY, left, top, targetZone: target?.zone ?? null, insertionIndex: target?.index ?? null };
    dragRef.current = next;
    setDrag(next);
    if (target?.edgeDirection) scheduleEdgeAutoScroll(session.pointerId, target.row, target.zone, target.edgeDirection);
    else stopEdgeAutoScroll();
  }
  const activateDrag = (session: DeckDrag) => {
    if (dragRef.current?.pointerId !== session.pointerId) return;
    const next = { ...session, active: true };
    dragRef.current = next;
    setDrag(next);
    const card = held.get(next.cardId);
    if (card) setAnnouncement("Picked up " + cardDefinition(card.kind).name + ". Move to a named zone, then release.");
  };
  const scrollTouchGesture = (session: DeckDrag, deltaX: number, deltaY: number) => {
    if (session.touchScrollAxis === "x") {
      const row = session.sourceElement.closest<HTMLElement>(".deck-reorder-card-row");
      if (row) row.scrollLeft -= deltaX;
      return;
    }
    const scroller = dialogRef.current?.querySelector<HTMLElement>(".deck-reorder-sequences");
    if (scroller) scroller.scrollTop -= deltaY;
  };
  const beginDrag = (event: ReactPointerEvent<HTMLElement>, cardId: string, zone: DeckZone, index: number) => {
    if (disabled || !event.isPrimary || event.button !== 0 || dragRef.current) return;
    const face = event.currentTarget.matches(".deck-reorder-card-face")
      ? event.currentTarget
      : event.currentTarget.querySelector<HTMLElement>(".deck-reorder-card-face");
    const faceBounds = face?.getBoundingClientRect();
    if (!faceBounds) return;
    const session: DeckDrag = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      cardId,
      fromZone: zone,
      fromIndex: index,
      startX: event.clientX,
      startY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      width: faceBounds.width,
      height: faceBounds.height,
      left: Math.max(8, event.clientX - faceBounds.width / 2),
      top: Math.max(8, event.clientY - faceBounds.height - 18),
      active: false,
      targetZone: null,
      insertionIndex: null,
      sourceElement: event.currentTarget,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    dragRef.current = session;
    if (event.pointerType === "touch") {
      holdTimerRef.current = window.setTimeout(() => activateDrag(session), 260);
    }
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const session = dragRef.current;
    if (!session || event.pointerId !== session.pointerId) return;
    if (!session.active) {
      const distance = Math.hypot(event.clientX - session.startX, event.clientY - session.startY);
      if (session.pointerType === "touch") {
        if (session.scrolling) {
          scrollTouchGesture(session, event.clientX - session.clientX, event.clientY - session.clientY);
          dragRef.current = { ...session, clientX: event.clientX, clientY: event.clientY };
          return;
        }
        if (distance > 12) {
          clearHoldTimer();
          const next = {
            ...session,
            scrolling: true,
            touchScrollAxis: Math.abs(event.clientX - session.startX) > Math.abs(event.clientY - session.startY) ? "x" as const : "y" as const,
          };
          scrollTouchGesture(next, event.clientX - session.clientX, event.clientY - session.clientY);
          dragRef.current = { ...next, clientX: event.clientX, clientY: event.clientY };
        }
        return;
      }
      if (distance < 5) return;
      activateDrag(session);
    }
    const active = dragRef.current;
    if (active?.pointerId === event.pointerId) updateDragPosition(active, event.clientX, event.clientY);
  };
  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const session = dragRef.current;
    if (!session || event.pointerId !== session.pointerId) return;
    clearHoldTimer();
    if (!cancelled && session.active) {
      suppressDetailsClickRef.current = true;
      if (suppressDetailsClickTimerRef.current !== null) window.clearTimeout(suppressDetailsClickTimerRef.current);
      suppressDetailsClickTimerRef.current = window.setTimeout(() => {
        suppressDetailsClickRef.current = false;
        suppressDetailsClickTimerRef.current = null;
      }, 0);
      const target = locateDropTarget(session, event.clientX, event.clientY);
      if (target) commitMove(session.cardId, target.zone, target.index);
      else {
        const card = held.get(session.cardId);
        if (card) setAnnouncement(cardDefinition(card.kind).name + " was not moved; its previous position is unchanged.");
      }
    }
    clearDrag(session);
  };
  const moveCardByKeyboard = (event: React.KeyboardEvent<HTMLElement>, cardId: string) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    if (disabled) return;
    const current = arrangementRef.current;
    const source = DECK_ZONES.find((candidate) => current[candidate].includes(cardId));
    if (!source) return;
    const sourceIndex = current[source].indexOf(cardId);
    let destination = source;
    let insertionIndex = sourceIndex;
    if (event.key === "ArrowLeft") {
      if (sourceIndex === 0) return;
      insertionIndex -= 1;
    } else if (event.key === "ArrowRight") {
      if (sourceIndex >= current[source].length - 1) return;
      insertionIndex += 1;
    } else {
      destination = event.key === "ArrowUp" ? "top" : "bottom";
      insertionIndex = Math.min(sourceIndex, current[destination].length);
    }
    commitMove(cardId, destination, insertionIndex);
  };
  useLayoutEffect(() => {
    arrangementRef.current = arrangement;
    const elements = [...(dialogRef.current?.querySelectorAll<HTMLElement>("[data-deck-card-id]") ?? [])];
    const previousRects = previousCardRectsRef.current;
    const nextRects = new Map<string, { left: number; top: number }>();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const element of elements) {
      const id = element.dataset.deckCardId;
      if (!id) continue;
      const bounds = element.getBoundingClientRect();
      const zone = element.closest<HTMLElement>("[data-deck-zone]")?.dataset.deckZone ?? null;
      const previous = previousRects.get(id);
      if (!reduceMotion && previous && previous.zone === zone) {
        const deltaX = previous.left - bounds.left;
        const deltaY = previous.top - bounds.top;
        // Only animate horizontal reorders in assigned strips. Animating
        // center-row recentering or vertical flow changes can paint a card
        // across a neighbouring zone and steal the next touch hit.
        if (Math.abs(deltaX) > 1 && Math.abs(deltaY) <= 1) {
          element.animate([
            { transform: "translateX(" + deltaX + "px)" },
            { transform: "translateX(0)" },
          ], { duration: 170, easing: "cubic-bezier(.2,.8,.2,1)" });
        }
      }
      nextRects.set(id, { left: bounds.left, top: bounds.top, zone });
    }
    previousCardRectsRef.current = nextRects;
    if (!focusCardId) return;
    const frame = window.requestAnimationFrame(() => {
      cardRefs.current.get(focusCardId)?.focus({ preventScroll: true });
      setFocusCardId(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [arrangement, focusCardId]);
  useEffect(() => () => {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    if (suppressDetailsClickTimerRef.current !== null) window.clearTimeout(suppressDetailsClickTimerRef.current);
    if (edgeScrollIntervalRef.current !== null) window.clearInterval(edgeScrollIntervalRef.current);
    edgeScrollIntervalRef.current = null;
    edgeScrollRef.current = null;
  }, []);
  const everyCardExactlyOnce = (() => {
    const ids = [...arrangement.top, ...arrangement.bottom];
    return ids.length === cards.length && new Set(ids).size === cards.length && cards.every((card) => ids.includes(card.id));
  })();
  const complete = arrangement.top.length >= minTop
    && arrangement.top.length <= maxTop
    && arrangement.top.length + arrangement.bottom.length === cards.length
    && everyCardExactlyOnce;
  const renderCard = (id: string, zone: DeckZone, index: number, count: number) => {
    const card = held.get(id);
    if (!card) return null;
    const name = cardDefinition(card.kind).name;
    return <article className={"deck-reorder-card" + (drag?.active && drag.cardId === id ? " is-drag-source" : "")}
      role="listitem" key={id} data-deck-card-id={id} data-deck-zone-name={zone} data-order-index={index}
      data-dragging={drag?.active && drag.cardId === id ? "true" : "false"}>
      <button ref={(node) => { if (node) cardRefs.current.set(id, node); else cardRefs.current.delete(id); }}
        type="button" className="deck-reorder-card-control" data-deck-card-control="true"
        aria-label={name + " " + card.rank + card.suit + ", " + DECK_ZONE_LABELS[zone] + ", position " + (index + 1) + " of " + count + ". Tap or press Enter to view details; hold to drag."}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Enter Space"
        onKeyDown={(event) => moveCardByKeyboard(event, id)}
        onClick={(event) => {
          if (suppressDetailsClickRef.current) {
            suppressDetailsClickRef.current = false;
            if (suppressDetailsClickTimerRef.current !== null) window.clearTimeout(suppressDetailsClickTimerRef.current);
            suppressDetailsClickTimerRef.current = null;
            event.preventDefault();
            return;
          }
          onCardDetails(card, event.currentTarget);
        }}
        onPointerDown={(event) => beginDrag(event, id, zone, index)}
        onLostPointerCapture={(event) => finishPointer(event, true)}
        onDragStart={(event) => event.preventDefault()}>
        <CardPoolMiniFace card={card} variant="compact-target" className="deck-reorder-card-face" data-deck-card-face={id}>
          <span className="deck-reorder-card-details-cue" aria-hidden="true">i</span>
        </CardPoolMiniFace>
      </button>
    </article>;
  };
  const renderZoneItems = (zone: DeckZone) => {
    const ids = arrangement[zone];
    const edgeScrollActive = Boolean(drag?.active && drag.targetZone === zone && edgeScrollZone === zone);
    const activeTarget = drag?.active && drag.targetZone === zone ? drag.insertionIndex : null;
    const visualMarkerIndex = activeTarget === null ? null
      : activeTarget + (drag && drag.fromZone === zone && drag.fromIndex <= activeTarget ? 1 : 0);
    const children: ReactNode[] = [];
    for (let index = 0; index <= ids.length; index += 1) {
      if (visualMarkerIndex === index) children.push(<span className="deck-reorder-insertion-indicator"
        data-deck-insertion-indicator="true" data-insertion-index={activeTarget ?? undefined} aria-hidden="true" key={"marker-" + zone + "-" + index} />);
      if (index < ids.length) children.push(renderCard(ids[index], zone, index, ids.length) as ReactNode);
    }
    if (!ids.length) children.push(<span className="deck-reorder-drop-placeholder" key={"empty-" + zone} aria-hidden="true" />);
    return <div className="deck-reorder-card-row" role="list" aria-label={DECK_ZONE_LABELS[zone] + " cards"}
      data-deck-zone-items="true" data-deck-reorder-sequence={zone} data-edge-scroll-active={edgeScrollActive ? "true" : "false"} key={"items-" + zone}>{children}</div>;
  };
  const renderZone = (zone: DeckZone) => {
    const ids = arrangement[zone];
    const isTarget = drag?.active && drag.targetZone === zone;
    const labelId = "stargazing-zone-" + zone;
    return <section className={"deck-reorder-group deck-reorder-zone-" + zone + (ids.length ? " has-cards" : " is-empty") + (isTarget ? " is-drop-active" : "")}
      role="group" aria-labelledby={labelId} data-deck-zone={zone} data-deck-sequence={zone} data-card-count={ids.length}
      data-drop-eligible={drag?.active ? "true" : "false"} data-drop-active={isTarget ? "true" : "false"}>
      {renderZoneItems(zone)}
      <footer className="deck-reorder-zone-label" data-deck-zone-label="true">
        <strong id={labelId}>{zone === "top" ? "TOP OF DECK" : "BOTTOM OF DECK"}</strong>
        <span aria-hidden="true">{ids.length}</span>
      </footer>
    </section>;
  };
  const cancelActiveDrag = () => {
    const session = dragRef.current;
    if (session) clearDrag(session);
  };
  return <div className="target-card-picker-overlay deck-reorder-overlay" role="presentation"
    onPointerMove={handlePointerMove} onPointerUp={(event) => finishPointer(event)} onPointerCancel={(event) => finishPointer(event, true)}
    onLostPointerCapture={(event) => finishPointer(event, true)}
    onKeyDown={(event) => { if (event.key === "Escape" && dragRef.current) { event.preventDefault(); cancelActiveDrag(); } }}>
    <section ref={dialogRef} className="target-card-picker-panel choice-trigger-panel deck-reorder-panel" role="dialog" aria-modal="false" aria-label="Stargazing deck reorder" aria-describedby="stargazing-deck-accessible-instructions">
      <header><strong id="stargazing-deck-title">STARGAZING</strong><span>Hold and drag cards to change position.</span></header>
      <p id="stargazing-deck-accessible-instructions" className="deck-reorder-sr-only">Tap a card or press Enter or Space to view its details. Hold a card for about 260 milliseconds to drag it. Use Left or Right to reorder within its zone, and Up or Down to move it between Top and Bottom. The card name, suit, zone and position are available to assistive technology.</p>
      <div className="deck-reorder-sequences">
        {renderZone("top")}
        {renderZone("bottom")}
      </div>
      <CardPoolDecisionFooter className="deck-reorder-completion" confirmAction={{
        accessibleLabel: "CONFIRM",
        disabled: disabled || !complete,
        onClick: () => onSubmit(arrangement.top, arrangement.bottom),
      }} />
      {error && <p className="error" role="alert">{error}</p>}
      <p className="deck-reorder-live" aria-live="polite" aria-atomic="true">{announcement}</p>
    </section>
    {drag?.active && held.get(drag.cardId) && <div className="deck-reorder-drag-preview" aria-hidden="true" data-deck-drag-preview={drag.cardId}
      style={{ left: drag.left, top: drag.top, width: drag.width, height: drag.height }}>
      <CardPoolMiniFace card={held.get(drag.cardId)!} variant="compact-target" className="deck-reorder-card-face" />
    </div>}
  </div>;
}
