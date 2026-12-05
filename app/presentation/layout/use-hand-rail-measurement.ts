import { useLayoutEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import type { Card } from "../../../game/model";

export type HandViewportCardPosition = { id: string; index: number; left: number; center: number; visible: boolean };
export type HandViewportSnapshot = {
  viewerId: string | null;
  handKey: string;
  anchorId: string | null;
  anchorIndex: number;
  cards: HandViewportCardPosition[];
};

export type HandRailMeasurementState = {
  handRailRef: RefObject<HTMLDivElement | null>;
  handViewportSnapshotRef: MutableRefObject<HandViewportSnapshot | null>;
  handRailWidth: number;
  setHandRailWidth: Dispatch<SetStateAction<number>>;
  handCardFaceWidth: number;
  setHandCardFaceWidth: Dispatch<SetStateAction<number>>;
};

export function useHandRailMeasurementState(): HandRailMeasurementState {
  const handRailRef = useRef<HTMLDivElement | null>(null);
  const handViewportSnapshotRef = useRef<HandViewportSnapshot | null>(null);
  const [handRailWidth, setHandRailWidth] = useState(0);
  const [handCardFaceWidth, setHandCardFaceWidth] = useState(68);
  return { handRailRef, handViewportSnapshotRef, handRailWidth, setHandRailWidth, handCardFaceWidth, setHandCardFaceWidth };
}

export function calculateHandCardStep(handRailWidth: number, cardsOrCount: number | readonly string[], cardWidth = 68) {
  const count = typeof cardsOrCount === "number" ? cardsOrCount : cardsOrCount.length;
  if (count <= 1 || handRailWidth <= 0) return cardWidth;
  const naturalStep = (handRailWidth - cardWidth) / (count - 1);
  return Math.min(cardWidth, Math.max(cardWidth * 0.75, naturalStep));
}

export function useHandRailMetricsEffect(state: HandRailMeasurementState, viewerId: string) {
  useLayoutEffect(() => {
    const rail = state.handRailRef.current;
    if (!rail) return;
    const updateMetrics = () => {
      state.setHandRailWidth(rail.clientWidth);
      const faceWidth = Number.parseFloat(window.getComputedStyle(rail).getPropertyValue("--hand-card-face-width"));
      if (Number.isFinite(faceWidth) && faceWidth > 0) state.setHandCardFaceWidth(faceWidth);
    };
    updateMetrics();
    window.addEventListener("resize", updateMetrics);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateMetrics);
    observer?.observe(rail);
    const shell = rail.closest<HTMLElement>(".game-shell");
    if (shell) observer?.observe(shell);
    return () => {
      window.removeEventListener("resize", updateMetrics);
      observer?.disconnect();
    };
    // The original measurement lifecycle is viewer-scoped; rail refs and state dispatchers are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerId]);
}

export function useHandRailLayout(hand: readonly Card[], handRailWidth: number, handCardFaceWidth: number) {
  const handCardKey = hand.map((item) => item.id).join("|");
  const handCardLayout = useMemo(() => ({
    cardWidth: handCardFaceWidth,
    step: calculateHandCardStep(handRailWidth, handCardKey ? handCardKey.split("|") : [], handCardFaceWidth),
    measured: handRailWidth > 0,
  }), [handRailWidth, handCardFaceWidth, handCardKey]);
  const handOverflows = handRailWidth > 0 && hand.length > 1
    && handCardLayout.cardWidth + (hand.length - 1) * handCardLayout.step > handRailWidth + 1;
  return { handCardKey, handCardLayout, handOverflows };
}

export function captureHandViewportSnapshot(rail: HTMLElement, viewerId: string | null): HandViewportSnapshot {
  const viewport = rail.getBoundingClientRect();
  const cards = Array.from(rail.querySelectorAll<HTMLElement>("[data-hand-card-id]")).map((slot, index) => {
    const bounds = slot.getBoundingClientRect();
    return {
      id: slot.dataset.handCardId ?? "",
      index,
      left: bounds.left - viewport.left,
      center: (bounds.left + bounds.right) / 2 - viewport.left,
      visible: bounds.left < viewport.right && bounds.right > viewport.left,
    };
  });
  const viewportCenter = viewport.width / 2;
  const anchor = cards
    .filter((card) => card.visible)
    .map((card) => ({ card, distance: Math.abs(card.center - viewportCenter) }))
    .sort((left, right) => left.distance - right.distance || left.card.index - right.card.index)[0]?.card ?? null;
  return {
    viewerId,
    handKey: cards.map((card) => card.id).join("|"),
    anchorId: anchor?.id ?? null,
    anchorIndex: anchor?.index ?? 0,
    cards,
  };
}

export function useHandViewportAnchorEffect(state: HandRailMeasurementState, viewerId: string, handCardKey: string) {
  const { handRailRef, handViewportSnapshotRef } = state;
  useLayoutEffect(() => {
    const rail = handRailRef.current;
    if (!rail) return;
    const previous = handViewportSnapshotRef.current;
    if (previous && previous.viewerId === viewerId && previous.handKey !== handCardKey) {
      const currentIds = new Set(handCardKey ? handCardKey.split("|") : []);
      const nearestByIndex = (cards: HandViewportCardPosition[]) => cards
        .filter((card) => currentIds.has(card.id))
        .sort((left, right) => Math.abs(left.index - previous.anchorIndex) - Math.abs(right.index - previous.anchorIndex) || left.index - right.index)[0];
      const anchor = previous.anchorId && currentIds.has(previous.anchorId)
        ? previous.cards.find((card) => card.id === previous.anchorId)
        : nearestByIndex(previous.cards.filter((card) => card.visible)) ?? nearestByIndex(previous.cards);
      const slot = anchor && Array.from(rail.querySelectorAll<HTMLElement>("[data-hand-card-id]"))
        .find((element) => element.dataset.handCardId === anchor.id);
      if (anchor && slot) {
        const viewport = rail.getBoundingClientRect();
        restoreHandViewportAnchor(rail, slot.getBoundingClientRect().left - (viewport.left + anchor.left));
      }
    }
    handViewportSnapshotRef.current = captureHandViewportSnapshot(rail, viewerId);
    // The original anchor lifecycle is keyed only by viewer and card identity/order.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handCardKey, viewerId]);
}

export function useHandSelectedCardRevealEffect(state: HandRailMeasurementState, selected: string, viewerId: string) {
  const { handRailRef } = state;
  useLayoutEffect(() => {
    const rail = handRailRef.current;
    const selectedCard = rail?.querySelector<HTMLElement>(".card-slot.single-selected");
    if (!rail || !selectedCard) return;
    const viewport = rail.getBoundingClientRect();
    const cardBounds = selectedCard.getBoundingClientRect();
    if (cardBounds.left < viewport.left) restoreHandViewportAnchor(rail, cardBounds.left - viewport.left);
    else if (cardBounds.right > viewport.right) restoreHandViewportAnchor(rail, cardBounds.right - viewport.right);
    // The original selected-card reveal lifecycle is keyed only by viewer and selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, viewerId]);
}

function restoreHandViewportAnchor(rail: HTMLElement, delta: number) {
  rail.scrollLeft += delta;
}
