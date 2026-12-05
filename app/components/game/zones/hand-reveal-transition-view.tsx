"use client";

import { useCallback, useLayoutEffect, useRef } from "react";
import type { CardEvent } from "../../../room-session/room-contracts";
import type { Player } from "../player-types";
import { CardFace } from "../../../card-face";
import { publicStageCoordinateSpaceForTable } from "../../../public-stage-layout-context";
import { publicStationaryCardPlacement } from "../../../public-upper-anchor";
import { isAttackDodgeUxTraceActive, recordAttackDodgeUxTrace } from "../../../attack-dodge-ux-trace";
import type { PublicHandRevealTransitionRoute } from "../../../public-hand-reveal-transition";
import { centerRelativeToTable, findAnchor } from "./zone-view-geometry";

export function PublicHandRevealCardTransition({ event, route, players, myTableIndex, claimStart, onPresented }: {
  event: CardEvent & { type: "card" };
  route: PublicHandRevealTransitionRoute;
  players: Player[];
  myTableIndex: number;
  claimStart: (route: PublicHandRevealTransitionRoute) => boolean;
  onPresented: (route: PublicHandRevealTransitionRoute) => void;
}) {
  const revealRef = useRef<HTMLDivElement>(null);
  const currentInputsRef = useRef({ players, myTableIndex, route, claimStart, onPresented });
  useLayoutEffect(() => {
    currentInputsRef.current = { players, myTableIndex, route, claimStart, onPresented };
  }, [players, myTableIndex, route, claimStart, onPresented]);
  const completedRef = useRef(false);
  const initialViewerRef = useRef(route.scope.viewerId);
  const complete = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    const current = currentInputsRef.current;
    recordAttackDodgeUxTrace("public-hand-reveal-lifecycle", { status: "completion-requested", roomCode: current.route.scope.roomCode, viewerId: current.route.scope.viewerId, eventId: current.route.eventId, physicalCardId: current.route.physicalCardId, claimId: current.route.claimId });
    current.onPresented(current.route);
  }, []);
  useLayoutEffect(() => {
    if (initialViewerRef.current === route.scope.viewerId) return;
    recordAttackDodgeUxTrace("public-hand-reveal-lifecycle", { status: "viewer-layout-interrupted", roomCode: route.scope.roomCode, viewerId: route.scope.viewerId, eventId: route.eventId, physicalCardId: route.physicalCardId, claimId: route.claimId });
    complete();
  }, [complete, route.claimId, route.eventId, route.physicalCardId, route.scope.roomCode, route.scope.viewerId]);
  useLayoutEffect(() => {
    const reveal = revealRef.current;
    const table = reveal?.closest<HTMLElement>(".play-table");
    const shell = table?.closest<HTMLElement>(".game-shell");
    if (!reveal || !table || !shell) return;
    const trace = (status: string, animation?: AnimationEvent) => {
      if (!isAttackDodgeUxTraceActive()) return;
      const current = currentInputsRef.current.route;
      const rect = (element: Element | null) => {
        if (!element) return null;
        const bounds = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, visibility: style.visibility, display: style.display };
      };
      recordAttackDodgeUxTrace("public-hand-reveal-lifecycle", {
        status, roomCode: current.scope.roomCode, viewerId: current.scope.viewerId, eventId: current.eventId, physicalCardId: current.physicalCardId, claimId: current.claimId,
        animationName: animation?.animationName, elapsed: animation?.elapsedTime, className: reveal.className,
        animations: typeof reveal.getAnimations === "function" ? reveal.getAnimations().map((item) => ({ name: "animationName" in item ? String(item.animationName) : "", state: item.playState, time: typeof item.currentTime === "number" ? item.currentTime : null })) : [],
        card: rect(reveal.querySelector(".played-card")), h4: rect(table.querySelector("[data-public-card-announcement-fixed-upper='true']")), pac: rect(table.querySelector("[data-public-activity-chip='true']")),
      });
    };
    trace("layout-setup");
    const { players: initialPlayers, myTableIndex: initialIndex } = currentInputsRef.current;
    const localPlayerId = initialPlayers[initialIndex]?.id;
    const playerAnchor = (playerId: string) => playerId === localPlayerId
      ? findAnchor(shell, "data-card-origin-anchor", playerId) ?? findAnchor(shell, "data-player-anchor", playerId)
      : findAnchor(shell, "data-player-anchor", playerId);
    const source = playerAnchor(route.sourcePlayerId);
    const destination = playerAnchor(route.destinationPlayerId);
    const measure = () => {
      const origin = source ? centerRelativeToTable(table, source) : { x: table.clientWidth / 2, y: table.clientHeight / 2 };
      const target = destination ? centerRelativeToTable(table, destination) : { x: table.clientWidth / 2, y: table.clientHeight / 2 };
      const revealCard = reveal.querySelector<HTMLElement>(".played-card");
      const revealCardStyle = revealCard ? window.getComputedStyle(revealCard) : null;
      const cardWidth = Number.parseFloat(revealCardStyle?.width ?? "") || 108;
      const cardHeight = Number.parseFloat(revealCardStyle?.height ?? "") || 156;
      const coordinates = publicStageCoordinateSpaceForTable(table);
      const placement = coordinates
        ? publicStationaryCardPlacement(table, { width: cardWidth, height: cardHeight }, coordinates)
        : null;
      if (!placement) {
        reveal.dataset.publicRevealStationaryPlacement = "unavailable";
        return false;
      }
      delete reveal.dataset.publicRevealStationaryPlacement;
      const revealCenter = {
        x: (placement.tableLocalRect.left + placement.tableLocalRect.right) / 2,
        y: (placement.tableLocalRect.top + placement.tableLocalRect.bottom) / 2,
      };

      reveal.style.setProperty("--origin-x", `${origin.x}px`);
      reveal.style.setProperty("--origin-y", `${origin.y}px`);
      reveal.style.setProperty("--hand-x", `${target.x}px`);
      reveal.style.setProperty("--hand-y", `${target.y}px`);
      reveal.style.setProperty("--public-reveal-x", `${revealCenter.x}px`);
      reveal.style.setProperty("--public-reveal-y", `${revealCenter.y}px`);
      return true;
    };
    // Let the committed H4 reach its first layout, then select one immutable
    // route before enabling the CSS animation. Polls must not retarget it.
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        if (!reveal.isConnected || completedRef.current) return;
        if (!measure()) {
          trace("no-safe-corridor");
          complete();
          return;
        }
        if (!currentInputsRef.current.claimStart(currentInputsRef.current.route)) {
          trace("duplicate-start-suppressed");
          complete();
          return;
        }
        trace("route-locked");
        reveal.classList.remove("public-hand-transfer-preflight");
      });
    });
    const initialViewport = [window.innerWidth, window.innerHeight, window.visualViewport?.width, window.visualViewport?.height];
    const settleInterrupted = () => {
      const next = [window.innerWidth, window.innerHeight, window.visualViewport?.width, window.visualViewport?.height];
      if (next.some((value, index) => value !== initialViewport[index])) complete();
    };
    const settleCancelled = (event: AnimationEvent) => {
      if (event.target === reveal && event.animationName === "revealedCardToHand") { trace("animationcancel", event); complete(); }
    };
    const traceAnimation = (event: AnimationEvent) => { if (event.target === reveal) trace(event.type, event); };
    reveal.addEventListener("animationstart", traceAnimation);
    reveal.addEventListener("animationend", traceAnimation);
    const settleHidden = () => { if (document.hidden) complete(); };
    reveal.addEventListener("animationcancel", settleCancelled);
    window.addEventListener("resize", settleInterrupted);
    window.visualViewport?.addEventListener("resize", settleInterrupted);
    document.addEventListener("visibilitychange", settleHidden);
    if (document.hidden) complete();
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
      trace("layout-cleanup");
      reveal.removeEventListener("animationstart", traceAnimation);
      reveal.removeEventListener("animationend", traceAnimation);
      reveal.removeEventListener("animationcancel", settleCancelled);
      window.removeEventListener("resize", settleInterrupted);
      window.visualViewport?.removeEventListener("resize", settleInterrupted);
      document.removeEventListener("visibilitychange", settleHidden);
      queueMicrotask(() => { if (!reveal.isConnected) complete(); });
    };
  }, [complete, route.eventId, route.physicalCardId, route.destinationPlayerId, route.sourcePlayerId]);

  return <div className="table-resolution-layer public-zone-transition-layer" role="status" aria-label="Publicly revealed card transferred to hand">
    <div ref={revealRef} className="active-table-reveal public-hand-transfer public-hand-transfer-preflight"
      data-settlement-event-id={event.id} data-public-zone-transition-event-id={route.eventId}
      data-public-zone-transition-card-id={route.physicalCardId} data-public-zone-transition-destination="HAND"
      onAnimationEnd={(animation) => {
        if (animation.target !== animation.currentTarget
          || animation.animationName !== "revealedCardToHand") return;
        complete();
      }}><div data-public-card-copy-anchor-event-id={event.id}><CardFace card={event.card} settlementCardId={route.physicalCardId} /></div></div>
  </div>;
}
