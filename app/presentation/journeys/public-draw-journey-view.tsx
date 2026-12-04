"use client";

import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { PublicStageTableCoordinateSpace, PublicStageRect } from "../../../game/public-stage-layout";
import { publicStageRectToTableLocal } from "../../../game/public-stage-layout";
import { publicStageCoordinateSpaceForTable, usePublicStageCoordinates } from "../../public-stage-layout-context";
import { publicStationaryCardPlacement } from "../../public-upper-anchor";
import { MOVE_DURATION_MS } from "./journey-utils";
import type { PublicDrawJourney } from "../projection/public-draw-journey";

type LocalRect = { left: number; top: number; right: number; bottom: number };
type DrawJourneyGeometry = {
  table: HTMLElement;
  stationaryClientRect: PublicStageRect;
  stationaryLocalRect: LocalRect;
  targetClientRect: PublicStageRect;
  targetLocalRect: LocalRect;
  targetLocalCenter: { x: number; y: number };
  targetScale: number;
};
export type TestStationaryRect = (input: { candidate: PublicDrawJourney; table: HTMLElement; coordinates: PublicStageTableCoordinateSpace }) => PublicStageRect | null;

const CARD_WIDTH = 26;
const CARD_HEIGHT = 39;
const CARD_GAP = 4;
const REVEAL_HOLD_MS = 800;
const MAX_MEASURE_FRAMES = 3;
const PROTECTED_STAGE_SELECTOR = [
  ".opponent-player-card[data-player-anchor]", ".player-square", ".player-board-status",
  ".visible-countdown", ".stage-system-cluster", ".hero-focus", ".opponent-inspection-floating-shell",
  ".card-details-panel", ".hero-details-panel", ".interaction-stage-dying", ".dying-handoff-compact",
  ".card-pool-target-stage", ".battlefield-choice-stage", ".end-turn-confirmation-stage",
  ".local-hand-rail", ".local-hand", ".private-draw-stage", "[data-private-hand-arrival-stage='true']",
  ".private-card-distribution-dialog", ".private-deck-reorder-dialog", ".mandatory-choice-dialog",
  ".harvest-choice-stage", ".console-guidance", "[data-end-turn-confirmation='true']",
  "[data-public-activity-chip='true']",
].join(",");
const ACTIVE_PHYSICAL_JOURNEY_SELECTOR = [
  ".public-card-journey-card[data-public-card-primary-card='true'][data-public-card-journey-phase='reveal']",
  ".public-card-journey-card[data-public-card-primary-card='true'][data-public-card-journey-phase='move']",
].join(",");

export type PublicDrawJourneyViewProps = {
  candidate: PublicDrawJourney;
  onCancel: (candidate: PublicDrawJourney) => void;
  /** Private mounted-view seam; GameRoom never provides this value. */
  coordinateSpace?: PublicStageTableCoordinateSpace | null;
  /** Private mounted-view seam for deterministic geometry tests; production uses the shared lane solver. */
  stationaryRectForTest?: TestStationaryRect;
};

function visibleElement(element: HTMLElement): boolean {
  if (!element.isConnected) return false;
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) !== 0
    && rect.width > 0 && rect.height > 0;
}

function rectOf(element: Element): PublicStageRect {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

function validRect(rect: PublicStageRect | null): rect is PublicStageRect {
  return Boolean(rect && [rect.left, rect.top, rect.right, rect.bottom].every(Number.isFinite)
    && rect.right > rect.left && rect.bottom > rect.top);
}

function overlaps(left: PublicStageRect, right: PublicStageRect): boolean {
  return left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
}

function reducedMotionRequested(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function drawJourneyGeometry(
  candidate: PublicDrawJourney,
  root: HTMLElement,
  coordinates: PublicStageTableCoordinateSpace,
  stationaryRectForTest?: TestStationaryRect,
): DrawJourneyGeometry | null {
  const table = root.closest<HTMLElement>(".play-table");
  if (!table?.isConnected || table.clientWidth <= 0 || table.clientHeight <= 0) return null;

  const h4Matches = [...table.querySelectorAll<HTMLElement>("[data-public-h4-event-id]")]
    .filter((element) => element.dataset.publicH4EventId === candidate.eventId && visibleElement(element));
  if (h4Matches.length !== 1) return null;
  const h4 = h4Matches[0];

  const activePhysicalJourney = [...table.querySelectorAll<HTMLElement>(ACTIVE_PHYSICAL_JOURNEY_SELECTOR)]
    .some(visibleElement);
  if (activePhysicalJourney) return null;

  const anchors = [...table.querySelectorAll<HTMLElement>("[data-player-anchor]")]
    .filter((element) => element.dataset.playerAnchor === candidate.recipientId);
  if (anchors.length !== 1 || !anchors[0].classList.contains("opponent-player-card")) return null;
  const portraits = [...anchors[0].querySelectorAll<HTMLElement>(".opponent-hero-portrait")];
  if (portraits.length !== 1 || !visibleElement(portraits[0])) return null;
  const targetClientRect = rectOf(portraits[0]);
  const targetLocalRect = publicStageRectToTableLocal(targetClientRect, coordinates);
  if (!validRect(targetLocalRect)) return null;

  const width = candidate.amount * CARD_WIDTH + (candidate.amount - 1) * CARD_GAP;
  const stationaryClientRect = stationaryRectForTest
    ? stationaryRectForTest({ candidate, table, coordinates })
    : publicStationaryCardPlacement(table, { width, height: CARD_HEIGHT }, coordinates)?.clientRect ?? null;
  if (!validRect(stationaryClientRect)) return null;
  const stationaryLocalRect = publicStageRectToTableLocal(stationaryClientRect, coordinates);
  if (!validRect(stationaryLocalRect)) return null;
  if (stationaryLocalRect.right - stationaryLocalRect.left < width - 1
    || stationaryLocalRect.bottom - stationaryLocalRect.top < CARD_HEIGHT - 1) return null;

  const h4Rect = rectOf(h4);
  if (overlaps(stationaryClientRect, h4Rect)) return null;
  const activityChips = [...table.querySelectorAll<HTMLElement>("[data-public-activity-chip='true']")]
    .filter(visibleElement);
  if (activityChips.length > 1 || activityChips.some((element) => overlaps(stationaryClientRect, rectOf(element)))) return null;
  const protectedElements = [...table.querySelectorAll<HTMLElement>(PROTECTED_STAGE_SELECTOR)]
    .filter((element) => element !== h4 && !activityChips.includes(element) && visibleElement(element));
  if (protectedElements.some((element) => overlaps(stationaryClientRect, rectOf(element)))) return null;
  const dock = document.querySelector<HTMLElement>(".local-player-dock");
  if (dock && visibleElement(dock) && overlaps(stationaryClientRect, rectOf(dock))) return null;

  const targetWidth = targetLocalRect.right - targetLocalRect.left;
  const targetHeight = targetLocalRect.bottom - targetLocalRect.top;
  const targetScale = Math.min(1, targetWidth / width, targetHeight / CARD_HEIGHT);
  if (!Number.isFinite(targetScale) || targetScale <= 0) return null;
  return {
    table,
    stationaryClientRect,
    stationaryLocalRect,
    targetClientRect,
    targetLocalRect,
    targetLocalCenter: {
      x: (targetLocalRect.left + targetLocalRect.right) / 2,
      y: (targetLocalRect.top + targetLocalRect.bottom) / 2,
    },
    targetScale,
  };
}

function sameGeometry(left: DrawJourneyGeometry, right: DrawJourneyGeometry): boolean {
  return left.table === right.table
    && left.stationaryClientRect.left === right.stationaryClientRect.left
    && left.stationaryClientRect.top === right.stationaryClientRect.top
    && left.stationaryClientRect.right === right.stationaryClientRect.right
    && left.stationaryClientRect.bottom === right.stationaryClientRect.bottom
    && left.targetClientRect.left === right.targetClientRect.left
    && left.targetClientRect.top === right.targetClientRect.top
    && left.targetClientRect.right === right.targetClientRect.right
    && left.targetClientRect.bottom === right.targetClientRect.bottom;
}

export function PublicDrawJourneyView({
  candidate,
  onCancel,
  coordinateSpace: coordinateSpaceOverride,
  stationaryRectForTest,
}: PublicDrawJourneyViewProps) {
  const contextCoordinates = usePublicStageCoordinates();
  const coordinates = coordinateSpaceOverride === undefined ? contextCoordinates : coordinateSpaceOverride;
  const [visual, setVisual] = useState<{ rect: LocalRect; transform: string; phase: "reveal" | "move" } | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cancelledRef = useRef(false);
  const startedRef = useRef(false);
  const mountedRef = useRef(false);
  const initialGeometryRef = useRef<DrawJourneyGeometry | null>(null);
  const coordinateSignatureRef = useRef("");
  const rafIdsRef = useRef<number[]>([]);
  const timerIdsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const candidateRef = useRef(candidate);
  const cancelCallbackRef = useRef(onCancel);
  useLayoutEffect(() => {
    candidateRef.current = candidate;
    cancelCallbackRef.current = onCancel;
  }, [candidate, onCancel]);

  const cancel = useCallback(() => {
    if (cancelledRef.current) return;
    cancelledRef.current = true;
    setCancelled(true);
    if (mountedRef.current) setVisual(null);
    const active = candidateRef.current;
    if (active) cancelCallbackRef.current(active);
  }, []);

  const scopeKey = JSON.stringify([candidate.scope.roomCode, candidate.scope.viewerId,
    candidate.scope.sessionEpoch, candidate.scope.turnEpoch, candidate.eventId,
    candidate.rootEventId, candidate.recipientId, candidate.order, candidate.amount, candidate.kind]);
  const coordinateSignature = coordinates ? JSON.stringify(coordinates) : "";

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    if (startedRef.current) {
      if (coordinateSignatureRef.current !== coordinateSignature) {
        cancel();
      }
      return;
    }
    if (cancelledRef.current) return;
    if (initialGeometryRef.current && coordinateSignatureRef.current !== coordinateSignature) {
      cancel();
      return;
    }
    if (reducedMotionRequested() || document.visibilityState === "hidden") {
      cancel();
      return;
    }

    const root = rootRef.current;
    if (!root) return;
    let attempts = 0;
    let disposed = false;
    const schedule = (callback: FrameRequestCallback) => {
      const id = window.requestAnimationFrame(callback);
      rafIdsRef.current.push(id);
    };
    const onInvalidatingChange = () => cancel();
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    window.addEventListener("resize", onInvalidatingChange);
    window.addEventListener("orientationchange", onInvalidatingChange);
    window.visualViewport?.addEventListener("resize", onInvalidatingChange);
    window.visualViewport?.addEventListener("scroll", onInvalidatingChange);
    document.addEventListener("visibilitychange", onInvalidatingChange);
    media?.addEventListener?.("change", onInvalidatingChange);

    const removeListeners = () => {
      window.removeEventListener("resize", onInvalidatingChange);
      window.removeEventListener("orientationchange", onInvalidatingChange);
      window.visualViewport?.removeEventListener("resize", onInvalidatingChange);
      window.visualViewport?.removeEventListener("scroll", onInvalidatingChange);
      document.removeEventListener("visibilitychange", onInvalidatingChange);
      media?.removeEventListener?.("change", onInvalidatingChange);
    };

    const measure = () => {
      const table = root.closest<HTMLElement>(".play-table");
      const measuredCoordinates = coordinates ?? (table ? publicStageCoordinateSpaceForTable(table) : null);
      if (!measuredCoordinates) return null;
      const geometry = drawJourneyGeometry(candidate, root, measuredCoordinates, stationaryRectForTest);
      return geometry ? { geometry, coordinateSignature: JSON.stringify(measuredCoordinates) } : null;
    };
    const attemptReveal = () => {
      if (disposed || cancelledRef.current) return;
      const measurement = measure();
      if (!measurement) {
        attempts += 1;
        if (attempts < MAX_MEASURE_FRAMES) schedule(attemptReveal);
        else { removeListeners(); cancel(); }
        return;
      }
      const geometry = measurement.geometry;
      initialGeometryRef.current = geometry;
      coordinateSignatureRef.current = measurement.coordinateSignature;
      setVisual({
        rect: geometry.stationaryLocalRect,
        transform: "translate3d(0, 0, 0) scale(1)",
        phase: "reveal",
      });
      schedule(() => {
        if (disposed || cancelledRef.current || reducedMotionRequested() || document.visibilityState === "hidden") {
          removeListeners();
          cancel();
          return;
        }
        const firstPaintMeasurement = measure();
        if (!firstPaintMeasurement || !sameGeometry(geometry, firstPaintMeasurement.geometry)
          || coordinateSignatureRef.current !== firstPaintMeasurement.coordinateSignature) {
          removeListeners();
          cancel();
          return;
        }
        startedRef.current = true;
        const hold = setTimeout(() => {
          if (cancelledRef.current || reducedMotionRequested() || document.visibilityState === "hidden") {
            removeListeners();
            cancel();
            return;
          }
          const beforeMoveMeasurement = measure();
          if (!beforeMoveMeasurement || !sameGeometry(geometry, beforeMoveMeasurement.geometry)
            || coordinateSignatureRef.current !== beforeMoveMeasurement.coordinateSignature) {
            removeListeners();
            cancel();
            return;
          }
          const beforeMove = beforeMoveMeasurement.geometry;
          const dx = beforeMove.targetLocalCenter.x - (beforeMove.stationaryLocalRect.left + beforeMove.stationaryLocalRect.right) / 2;
          const dy = beforeMove.targetLocalCenter.y - (beforeMove.stationaryLocalRect.top + beforeMove.stationaryLocalRect.bottom) / 2;
          setVisual({
            rect: beforeMove.stationaryLocalRect,
            transform: `translate3d(${dx}px, ${dy}px, 0) scale(${beforeMove.targetScale})`,
            phase: "move",
          });
          const move = setTimeout(() => {
            removeListeners();
            cancel();
          }, MOVE_DURATION_MS);
          timerIdsRef.current.push(move);
        }, REVEAL_HOLD_MS);
        timerIdsRef.current.push(hold);
      });
    };
    schedule(attemptReveal);
    return () => {
      disposed = true;
      removeListeners();
    };
  }, [cancel, candidate, coordinateSignature, coordinates, scopeKey, stationaryRectForTest]);

  useLayoutEffect(() => () => {
    rafIdsRef.current.forEach((id) => window.cancelAnimationFrame(id));
    timerIdsRef.current.forEach((id) => clearTimeout(id));
    if (startedRef.current) cancel();
  }, [cancel]);

  if (!visual) return <div
    ref={rootRef}
    className="public-draw-journey"
    hidden
    aria-hidden="true"
    {...(!cancelled ? {
      "data-public-draw-journey-event-id": candidate.eventId,
      "data-public-draw-journey-recipient-id": candidate.recipientId,
    } : {})}
  />;
  const width = candidate.amount * CARD_WIDTH + (candidate.amount - 1) * CARD_GAP;
  const style: CSSProperties = {
    position: "absolute",
    left: visual.rect.left,
    top: visual.rect.top,
    width,
    height: CARD_HEIGHT,
    display: "flex",
    gap: CARD_GAP,
    zIndex: 12,
    pointerEvents: "none",
    transformOrigin: "center center",
    transform: visual.transform,
    transition: visual.phase === "move" ? `transform ${MOVE_DURATION_MS}ms ease-in-out` : "none",
  };
  return <div
    ref={rootRef}
    className="public-draw-journey"
    aria-hidden="true"
    data-public-draw-journey-event-id={candidate.eventId}
    data-public-draw-journey-recipient-id={candidate.recipientId}
    data-public-draw-journey-phase={visual.phase}
    style={style}
  >
    {Array.from({ length: candidate.amount }, (_, index) => <span
      key={index}
      className="public-draw-journey-back"
      data-public-draw-back="true"
      aria-hidden="true"
    />)}
  </div>;
}
