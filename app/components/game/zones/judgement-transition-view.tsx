"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { Card } from "../../../../game/model";
import type { Player } from "../player-types";
import { CardFace } from "../../../card-face";
import type { GameEvent } from "../../../room-session/room-contracts";
import { publicJudgementTransitionUsesExistingRevealOwner, type PublicJudgementRevealRoute } from "../../../public-judgement-transition";
import type { PublicPresentationRoute } from "../../../public-presentation-routing";
import { stationaryBattlefieldCardRect } from "../../../public-card-display";
import { centerRelativeToTable, findAnchor } from "./zone-view-geometry";

function measurePublicJudgementSafeCentre(table: HTMLElement, reveal: HTMLElement): boolean {
  const face = reveal.querySelector<HTMLElement>(".played-card");
  if (!face || face.offsetWidth <= 0 || face.offsetHeight <= 0) {
    reveal.dataset.publicRevealGeometrySafe = "false";
    return false;
  }
  const safe = stationaryBattlefieldCardRect({ width: face.offsetWidth, height: face.offsetHeight });
  if (!safe) {
    reveal.dataset.publicRevealGeometrySafe = "false";
    return false;
  }
  const tableRect = table.getBoundingClientRect();
  const x = safe.left + safe.width / 2 - tableRect.left;
  const y = safe.top + safe.height / 2 - tableRect.top;
  reveal.style.setProperty("--judgement-center-x", `${x}px`);
  reveal.style.setProperty("--judgement-center-y", `${y}px`);
  reveal.style.setProperty("--public-reveal-x", `${x}px`);
  reveal.style.setProperty("--public-reveal-y", `${y}px`);
  reveal.dataset.publicRevealPositioned = "true";
  reveal.dataset.publicRevealGeometrySafe = "true";
  return true;
}

function observePublicJudgementSafeCentre(table: HTMLElement, reveal: HTMLElement): () => void {
  let scheduledFrame = 0;
  const observedGeometry = new Set<HTMLElement>();
  const geometrySelector = [
    "[data-public-card-announcement='true']", ".opponent-player-card[data-player-anchor]", ".player-square",
    ".player-board-status", ".visible-countdown", ".stage-system-cluster", ".public-activity-chip",
    ".opponent-inspection-floating-shell", ".card-details-panel", ".hero-details-panel",
    ".interaction-stage-dying", ".dying-handoff-compact", ".card-pool-target-stage", ".battlefield-choice-stage",
    ".local-player-dock", ".local-hand-rail", ".local-hand", ".console-guidance",
  ].join(", ");
  const measure = () => {
    scheduledFrame = 0;
    measurePublicJudgementSafeCentre(table, reveal);
  };
  function scheduleMeasure() {
    if (!scheduledFrame) scheduledFrame = window.requestAnimationFrame(measure);
  }
  const resizeObserver = new ResizeObserver(() => {
    measurePublicJudgementSafeCentre(table, reveal);
    scheduleMeasure();
  });
  const syncObservedGeometry = () => {
    const current = new Set(Array.from(table.querySelectorAll<HTMLElement>(geometrySelector)));
    for (const element of observedGeometry) {
      if (!current.has(element)) resizeObserver.unobserve(element);
    }
    for (const element of current) {
      if (!observedGeometry.has(element)) resizeObserver.observe(element);
    }
    observedGeometry.clear();
    for (const element of current) observedGeometry.add(element);
  };
  const mutationObserver = new MutationObserver((mutations) => {
    if (mutations.every((mutation) => mutation.target === reveal || reveal.contains(mutation.target))) return;
    syncObservedGeometry();
    measurePublicJudgementSafeCentre(table, reveal);
    scheduleMeasure();
  });
  mutationObserver.observe(table, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-public-card-announcement-positioned", "data-public-card-announcement-fixed-upper", "class", "style", "data-side-column", "data-side-row", "data-player-anchor"],
  });
  resizeObserver.observe(table);
  resizeObserver.observe(reveal);
  const face = reveal.querySelector<HTMLElement>(".played-card");
  if (face) resizeObserver.observe(face);
  syncObservedGeometry();
  scheduleMeasure();
  window.addEventListener("resize", scheduleMeasure);
  window.visualViewport?.addEventListener("resize", scheduleMeasure);
  window.visualViewport?.addEventListener("scroll", scheduleMeasure);
  return () => {
    mutationObserver.disconnect();
    resizeObserver.disconnect();
    window.removeEventListener("resize", scheduleMeasure);
    window.visualViewport?.removeEventListener("resize", scheduleMeasure);
    window.visualViewport?.removeEventListener("scroll", scheduleMeasure);
    if (scheduledFrame) window.cancelAnimationFrame(scheduledFrame);
  };
}

function JudgementCardFace({ card }: { card: Card }) {
  return <CardFace card={card} settlementCardId={card.id} />;
}

export function PublicJudgementOriginalReveal({ event, route }: {
  event: Extract<GameEvent, { type: "card" }>;
  route: PublicJudgementRevealRoute;
}) {
  const revealRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const reveal = revealRef.current;
    const table = reveal?.closest<HTMLElement>(".play-table");
    if (!reveal || !table) return;
    return observePublicJudgementSafeCentre(table, reveal);
  }, [event.card.id, event.id, route.claimId]);
  if (event.id !== route.eventId || event.card.id !== route.physicalCardId) return null;
  return <div className="table-resolution-layer public-judgement-reveal-layer" role="status" aria-label="Public Judgement card revealed">
    <div ref={revealRef} className="active-table-reveal public-judgement-original-reveal" key={route.claimId}
      data-public-card-owner={route.claimedBy}
      data-public-judgement-reveal-event-id={route.eventId}
      data-public-judgement-reveal-card-id={route.physicalCardId}
      data-public-judgement-reveal-sequence={route.publicSequence}>
      <div><JudgementCardFace card={event.card} /></div>
    </div>
  </div>;
}

export function PublicJudgementCardTransition({ event, card, route, players, myTableIndex, skipCentralRevealAfterPriorRead, onPresented }: {
  event: GameEvent;
  card: Card;
  route: Extract<PublicPresentationRoute, { kind: "zone-transition" }>;
  players: Player[];
  myTableIndex: number;
  skipCentralRevealAfterPriorRead: boolean;
  onPresented: (route: Extract<PublicPresentationRoute, { kind: "zone-transition" }>) => void;
}) {
  const revealRef = useRef<HTMLDivElement>(null);
  const silentlyRetiredClaimId = useRef<string | null>(null);
  const arrivingInJudgement = route.destination === "JUDGEMENT";
  const alreadyShownFromDeck = publicJudgementTransitionUsesExistingRevealOwner(route);
  const alreadyShownFromPriorOwner = skipCentralRevealAfterPriorRead;
  const sourceOwnerId = route.from?.ownerId ?? "";
  useEffect(() => {
    if (!alreadyShownFromPriorOwner || event.id !== route.eventId || silentlyRetiredClaimId.current === route.claimId) return;
    let retired = false;
    const shell = document.querySelector<HTMLElement>(".game-shell");
    const table = shell?.querySelector<HTMLElement>(".play-table");
    const destination = () => shell ? findAnchor(shell, "data-judgement-id", card.id) : null;
    const retireWhenAttached = () => {
      if (retired) return;
      const anchor = destination();
      const rect = anchor?.getBoundingClientRect();
      const owner = anchor?.closest<HTMLElement>("[data-player-anchor]");
      const style = anchor ? window.getComputedStyle(anchor) : null;
      if (!anchor || !rect || rect.width <= 0 || rect.height <= 0 || style?.display === "none"
        || style?.visibility === "hidden" || owner?.dataset.playerAnchor !== route.ownerId) return;
      retired = true;
      silentlyRetiredClaimId.current = route.claimId;
      onPresented(route);
    };
    retireWhenAttached();
    if (retired) return;
    const mutationObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(retireWhenAttached);
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(retireWhenAttached);
    mutationObserver?.observe(shell ?? document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    if (table) resizeObserver?.observe(table);
    const currentDestination = destination();
    if (currentDestination) resizeObserver?.observe(currentDestination);
    window.addEventListener("resize", retireWhenAttached);
    return () => {
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener("resize", retireWhenAttached);
    };
  }, [alreadyShownFromPriorOwner, card.id, event.id, onPresented, route]);
  useLayoutEffect(() => {
    const reveal = revealRef.current;
    const table = reveal?.closest<HTMLElement>(".play-table");
    const shell = table?.closest<HTMLElement>(".game-shell");
    if (!reveal || !table || !shell) return;
    const localPlayerId = players[myTableIndex]?.id;
    const source = route.from?.zone === "DECK"
      ? findAnchor(shell, "data-draw-anchor", "true")
      : route.from?.zone === "JUDGEMENT"
        ? findAnchor(shell, "data-judgement-id", card.id) ?? (sourceOwnerId ? findAnchor(shell, "data-player-anchor", sourceOwnerId) : null)
        : sourceOwnerId === localPlayerId
          ? findAnchor(shell, "data-card-origin-anchor", sourceOwnerId) ?? findAnchor(shell, "data-player-anchor", sourceOwnerId)
          : sourceOwnerId ? findAnchor(shell, "data-player-anchor", sourceOwnerId) : null;
    const destination = arrivingInJudgement
      ? findAnchor(shell, "data-judgement-id", card.id)
      : findAnchor(shell, "data-discard-anchor", "true");
    const face = reveal.querySelector<HTMLElement>(".played-card");
    if (!face) return;
    const measure = () => {
      const origin = source ? centerRelativeToTable(table, source) : { x: table.clientWidth / 2, y: table.clientHeight / 2 };
      reveal.style.setProperty("--origin-x", origin.x + "px");
      reveal.style.setProperty("--origin-y", origin.y + "px");
      const point = destination ? centerRelativeToTable(table, destination) : { x: table.clientWidth / 2, y: table.clientHeight / 2 };
      if (arrivingInJudgement) {
        reveal.style.setProperty("--judgement-x", point.x + "px");
        reveal.style.setProperty("--judgement-y", point.y + "px");
        if (destination) {
          const rect = destination.getBoundingClientRect();
          reveal.style.setProperty("--judgement-scale-x", String(rect.width / face.offsetWidth));
          reveal.style.setProperty("--judgement-scale-y", String(rect.height / face.offsetHeight));
        }
      } else {
        reveal.style.setProperty("--discard-x", point.x + "px");
        reveal.style.setProperty("--discard-y", point.y + "px");
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    if (source) observer.observe(source);
    if (destination) observer.observe(destination);
    const stopSafeCentreObservation = arrivingInJudgement
      ? observePublicJudgementSafeCentre(table, reveal)
      : () => {};
    return () => {
      observer.disconnect();
      stopSafeCentreObservation();
    };
  }, [arrivingInJudgement, card.id, myTableIndex, players, route.destination, route.from, sourceOwnerId]);

  useEffect(() => {
    if (!(alreadyShownFromDeck || alreadyShownFromPriorOwner) || event.id !== route.eventId || silentlyRetiredClaimId.current === route.claimId) return;
    if (alreadyShownFromPriorOwner) return;
    silentlyRetiredClaimId.current = route.claimId;
    onPresented(route);
  }, [alreadyShownFromDeck, alreadyShownFromPriorOwner, event.id, onPresented, route]);

  if (alreadyShownFromDeck || alreadyShownFromPriorOwner) return null;

  const expectedAnimation = arrivingInJudgement ? "judgementCardToZone" : "revealedCardsToDiscard";
  const isPublicJudgementDiscard = route.from?.zone === "JUDGEMENT" && route.destination === "DISCARD";
  return <div className="table-resolution-layer public-zone-transition-layer" role="status">
    <div ref={revealRef} className={`active-table-reveal ${arrivingInJudgement ? "judgement-flight" : "direct-discard"}${isPublicJudgementDiscard ? " public-discard-neutral" : ""}`}
      data-settlement-event-id={event.id} data-public-zone-transition-event-id={route.eventId}
      data-public-zone-transition-card-id={route.physicalCardId} data-public-zone-transition-destination={route.destination}
      data-public-reveal-positioned="false" data-public-reveal-geometry-safe="false"
      key={route.claimId} onAnimationEnd={(animation) => {
        if (animation.target !== animation.currentTarget || animation.animationName !== expectedAnimation) return;
        onPresented(route);
      }}><div><JudgementCardFace card={card} /></div></div>
  </div>;
}
