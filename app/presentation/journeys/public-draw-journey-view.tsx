"use client";

import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { PublicStageTableCoordinateSpace, PublicStageRect } from "../../../game/public-stage-layout";
import { publicStageRectToTableLocal } from "../../../game/public-stage-layout";
import { publicStageCoordinateSpaceForTable, usePublicStageCoordinates } from "../../public-stage-layout-context";
import { publicStationaryCardPlacement } from "../../public-upper-anchor";
import { MOVE_DURATION_MS } from "./journey-utils";
import type { PublicDrawJourney } from "../projection/public-draw-journey";
import { ConcealedCardBack, concealedCardBackStyleVariables } from "../../concealed-card-back";
import { layoutPublicResultCards, type PublicResultLayout } from "../../public-result-layout";

type LocalRect = { left: number; top: number; right: number; bottom: number };
type DrawJourneyGeometry = {
  table: HTMLElement;
  h4: HTMLElement;
  activityChips: readonly HTMLElement[];
  recipientAnchor: HTMLElement;
  cardWidth: number;
  cardHeight: number;
  cardGap: number;
  groupWidth: number;
  groupHeight: number;
  stationaryClientRect: PublicStageRect;
  stationaryLocalRect: LocalRect;
  targetClientRect: PublicStageRect;
  targetLocalRect: LocalRect;
  targetLocalCenter: { x: number; y: number };
  targetScale: number;
};
export type TestStationaryRect = (input: { candidate: PublicDrawJourney; table: HTMLElement; coordinates: PublicStageTableCoordinateSpace }) => PublicStageRect | null;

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
const ACTIVE_DRAW_PRIORITY_SELECTOR = [
  ".card-pool-target-stage", ".battlefield-choice-stage", ".end-turn-confirmation-stage",
  ".interaction-stage-dying", ".dying-handoff-compact", ".private-draw-stage",
  "[data-private-hand-arrival-stage='true']", ".private-card-distribution-dialog",
  ".private-deck-reorder-dialog", ".mandatory-choice-dialog", ".harvest-choice-stage",
  ".local-player-dock[data-attack-response-prompt='true']", "[data-end-turn-confirmation='true']",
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

function overlapsOnlyWithin(left: PublicStageRect, outer: PublicStageRect, allowed: PublicStageRect): boolean {
  const intersection = {
    left: Math.max(left.left, outer.left),
    top: Math.max(left.top, outer.top),
    right: Math.min(left.right, outer.right),
    bottom: Math.min(left.bottom, outer.bottom),
  };
  return intersection.right <= intersection.left || intersection.bottom <= intersection.top
    || intersection.left >= allowed.left - 0.5 && intersection.top >= allowed.top - 0.5
      && intersection.right <= allowed.right + 0.5 && intersection.bottom <= allowed.bottom + 0.5;
}

function resultGroupRect(layout: PublicResultLayout): LocalRect {
  return {
    left: Math.min(...layout.placements.map(({ centerX }) => centerX - layout.cardWidth / 2)),
    top: Math.min(...layout.placements.map(({ centerY }) => centerY - layout.cardHeight / 2)),
    right: Math.max(...layout.placements.map(({ centerX }) => centerX + layout.cardWidth / 2)),
    bottom: Math.max(...layout.placements.map(({ centerY }) => centerY + layout.cardHeight / 2)),
  };
}

function resultGroupGap(layout: PublicResultLayout): number {
  if (layout.columns < 2) return 0;
  return layout.placements[1].centerX - layout.placements[0].centerX - layout.cardWidth;
}

function layoutForDraw(
  candidate: PublicDrawJourney,
  table: HTMLElement,
  coordinates: PublicStageTableCoordinateSpace,
  stationaryRectForTest?: TestStationaryRect,
): { layout: PublicResultLayout; localRect: LocalRect; clientRect: PublicStageRect } | null {
  const bounds = { width: table.clientWidth, height: table.clientHeight };
  const options = { maxCardWidth: 90, minCardWidth: 42 };
  const provisional = layoutPublicResultCards(candidate.amount, bounds, {
    centerX: bounds.width / 2,
    centerY: bounds.height / 2,
  }, options);
  if (!provisional) return null;
  const provisionalRect = resultGroupRect(provisional);

  let clientRect: PublicStageRect | null;
  let expectedLocalRect: LocalRect | null;
  if (stationaryRectForTest) {
    clientRect = stationaryRectForTest({ candidate, table, coordinates });
    expectedLocalRect = validRect(clientRect) ? publicStageRectToTableLocal(clientRect, coordinates) : null;
  } else {
    const placement = publicStationaryCardPlacement(table, {
      width: (provisionalRect.right - provisionalRect.left) * coordinates.scaleX,
      height: (provisionalRect.bottom - provisionalRect.top) * coordinates.scaleY,
    }, coordinates);
    clientRect = placement?.clientRect ?? null;
    expectedLocalRect = placement?.tableLocalRect ?? null;
  }
  if (!validRect(clientRect) || !validRect(expectedLocalRect)) return null;
  const preferredCenter = {
    centerX: (expectedLocalRect.left + expectedLocalRect.right) / 2,
    centerY: (expectedLocalRect.top + expectedLocalRect.bottom) / 2,
  };
  const layout = layoutPublicResultCards(candidate.amount, bounds, preferredCenter, options);
  if (!layout) return null;
  const localRect = resultGroupRect(layout);
  if (localRect.left < 8 || localRect.top < 0
    || localRect.right > table.clientWidth - 8 || localRect.bottom > table.clientHeight) return null;
  if (Math.abs(localRect.left - expectedLocalRect.left) >= 1
    || Math.abs(localRect.top - expectedLocalRect.top) >= 1
    || Math.abs(localRect.right - expectedLocalRect.right) >= 1
    || Math.abs(localRect.bottom - expectedLocalRect.bottom) >= 1) return null;
  return { layout, localRect, clientRect };
}

function reducedMotionRequested(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function sameRect(left: PublicStageRect, right: PublicStageRect): boolean {
  return [left.left - right.left, left.top - right.top, left.right - right.right, left.bottom - right.bottom]
    .every((difference) => Math.abs(difference) < 0.25);
}

function coordinateSpaceSignature(space: PublicStageTableCoordinateSpace): string {
  return JSON.stringify([space.originLeft, space.originTop, space.borderLeft, space.borderTop, space.scaleX, space.scaleY]);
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
  const recipientAnchor = anchors[0];
  if (!visibleElement(recipientAnchor)) return null;
  const targetClientRect = rectOf(recipientAnchor);
  const targetLocalRect = publicStageRectToTableLocal(targetClientRect, coordinates);
  if (!validRect(targetLocalRect)) return null;

  const resultLayout = layoutForDraw(candidate, table, coordinates, stationaryRectForTest);
  if (!resultLayout) return null;
  const stationaryClientRect = resultLayout.clientRect;
  const stationaryLocalRect = resultLayout.localRect;
  const activityChips = [...table.querySelectorAll<HTMLElement>("[data-public-activity-chip='true']")]
    .filter(visibleElement);

  const targetWidth = targetLocalRect.right - targetLocalRect.left;
  const targetHeight = targetLocalRect.bottom - targetLocalRect.top;
  const groupWidth = stationaryLocalRect.right - stationaryLocalRect.left;
  const groupHeight = stationaryLocalRect.bottom - stationaryLocalRect.top;
  const targetScale = Math.min(1, targetWidth / groupWidth, targetHeight / groupHeight);
  if (!Number.isFinite(targetScale) || targetScale <= 0) return null;
  return {
    table,
    h4,
    activityChips,
    recipientAnchor,
    cardWidth: resultLayout.layout.cardWidth,
    cardHeight: resultLayout.layout.cardHeight,
    cardGap: resultGroupGap(resultLayout.layout),
    groupWidth,
    groupHeight,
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

function paintedDrawRectIsSafe(
  root: HTMLElement,
  geometry: DrawJourneyGeometry,
  phase: "reveal" | "move",
): boolean {
  const activePriorityStage = [...geometry.table.querySelectorAll<HTMLElement>(ACTIVE_DRAW_PRIORITY_SELECTOR)]
    .filter(visibleElement);
  const floatingDetails = [...document.querySelectorAll<HTMLElement>(".card-details-panel, .hero-details-panel")]
    .filter(visibleElement);
  if (activePriorityStage.length > 0 || floatingDetails.length > 0) return false;
  if (phase === "reveal") return true;

  const paintedRect = rectOf(root);
  if (!validRect(paintedRect)) return false;

  const protectedElements = [...geometry.table.querySelectorAll<HTMLElement>(PROTECTED_STAGE_SELECTOR)]
    .filter((element) => element !== geometry.h4 && !geometry.activityChips.includes(element) && visibleElement(element));
  for (const element of protectedElements) {
    const elementRect = rectOf(element);
    if (element === geometry.recipientAnchor) {
      if (phase === "move" && overlapsOnlyWithin(paintedRect, elementRect, geometry.targetClientRect)) continue;
      if (overlaps(paintedRect, elementRect)) return false;
      continue;
    }
    if (overlaps(paintedRect, elementRect)) return false;
  }

  // H4 and PAC keep their existing foreground ownership above these passive backs.
  const dock = document.querySelector<HTMLElement>(".local-player-dock");
  return !dock || !visibleElement(dock) || !overlaps(paintedRect, rectOf(dock));
}

function sameGeometry(left: DrawJourneyGeometry, right: DrawJourneyGeometry): boolean {
  return left.table === right.table
    && sameRect(left.stationaryClientRect, right.stationaryClientRect)
    && sameRect(left.stationaryLocalRect, right.stationaryLocalRect)
    && sameRect(left.targetClientRect, right.targetClientRect)
    && sameRect(left.targetLocalRect, right.targetLocalRect)
    && Math.abs(left.targetScale - right.targetScale) < 0.005;
}

export function PublicDrawJourneyView({
  candidate,
  onCancel,
  coordinateSpace: coordinateSpaceOverride,
  stationaryRectForTest,
}: PublicDrawJourneyViewProps) {
  const contextCoordinates = usePublicStageCoordinates();
  const coordinates = coordinateSpaceOverride === undefined ? contextCoordinates : coordinateSpaceOverride;
  const [visual, setVisual] = useState<{
    rect: LocalRect;
    cardWidth: number;
    cardHeight: number;
    cardGap: number;
    transform: string;
    transition: string;
    phase: "reveal" | "move";
  } | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(false);
  const coordinatesRef = useRef(coordinates);
  const frameIdRef = useRef<number | null>(null);
  const disposeAttemptRef = useRef<(() => void) | null>(null);
  const phaseRef = useRef<"reveal" | "move" | null>(null);
  const candidateRef = useRef(candidate);
  const cancelCallbackRef = useRef(onCancel);
  useLayoutEffect(() => {
    coordinatesRef.current = coordinates;
    candidateRef.current = candidate;
    cancelCallbackRef.current = onCancel;
  }, [candidate, coordinates, onCancel]);

  const cancel = useCallback(() => {
    if (cancelledRef.current) return;
    cancelledRef.current = true;
    phaseRef.current = null;
    disposeAttemptRef.current?.();
    disposeAttemptRef.current = null;
    if (mountedRef.current) {
      setCancelled(true);
      setVisual(null);
    }
    const active = candidateRef.current;
    if (active) cancelCallbackRef.current(active);
  }, []);

  const scopeKey = JSON.stringify([candidate.scope.roomCode, candidate.scope.viewerId,
    candidate.scope.sessionEpoch, candidate.scope.turnEpoch, candidate.eventId,
    candidate.rootEventId, candidate.recipientId, candidate.order, candidate.amount, candidate.kind]);

  const setRoot = useCallback((node: HTMLDivElement | null) => {
    rootRef.current = node;
    if (node) {
      mountedRef.current = true;
      return;
    }
    if (mountedRef.current) {
      mountedRef.current = false;
      cancel();
    }
  }, [cancel]);

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    if (cancelledRef.current) return;
    if (reducedMotionRequested() || document.visibilityState === "hidden") {
      cancel();
      return;
    }

    const root = rootRef.current;
    if (!root) return;
    let attempts = 0;
    let disposed = false;
    let initialGeometry: DrawJourneyGeometry | null = null;
    let initialCoordinateSignature = "";
    const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
    const schedule = (callback: FrameRequestCallback) => {
      if (disposed || cancelledRef.current || frameIdRef.current !== null) return;
      const id = window.requestAnimationFrame((time) => {
        frameIdRef.current = null;
        callback(time);
      });
      frameIdRef.current = id;
    };
    const scheduleTimer = (callback: () => void, delay: number) => {
      const id = setTimeout(() => {
        pendingTimers.delete(id);
        if (!disposed && !cancelledRef.current) callback();
      }, delay);
      pendingTimers.add(id);
    };
    const onInvalidatingChange = () => cancel();
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    window.addEventListener("resize", onInvalidatingChange);
    window.addEventListener("orientationchange", onInvalidatingChange);
    window.visualViewport?.addEventListener("resize", onInvalidatingChange);
    window.visualViewport?.addEventListener("scroll", onInvalidatingChange);
    document.addEventListener("visibilitychange", onInvalidatingChange);
    media?.addEventListener?.("change", onInvalidatingChange);

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      phaseRef.current = null;
      if (frameIdRef.current !== null) {
        window.cancelAnimationFrame(frameIdRef.current);
        frameIdRef.current = null;
      }
      pendingTimers.forEach((id) => clearTimeout(id));
      pendingTimers.clear();
      window.removeEventListener("resize", onInvalidatingChange);
      window.removeEventListener("orientationchange", onInvalidatingChange);
      window.visualViewport?.removeEventListener("resize", onInvalidatingChange);
      window.visualViewport?.removeEventListener("scroll", onInvalidatingChange);
      document.removeEventListener("visibilitychange", onInvalidatingChange);
      media?.removeEventListener?.("change", onInvalidatingChange);
    };
    disposeAttemptRef.current = cleanup;

    const measure = () => {
      const table = root.closest<HTMLElement>(".play-table");
      const currentCoordinates = coordinatesRef.current;
      const measuredCoordinates = currentCoordinates ?? (table ? publicStageCoordinateSpaceForTable(table) : null);
      if (!measuredCoordinates) return null;
      const geometry = drawJourneyGeometry(candidate, root, measuredCoordinates, stationaryRectForTest);
      return geometry ? { geometry, coordinateSignature: coordinateSpaceSignature(measuredCoordinates) } : null;
    };
    const checkDuringJourney = () => {
      if (disposed || cancelledRef.current) return;
      if (reducedMotionRequested() || document.visibilityState === "hidden") {
        cancel();
        return;
      }
      const measurement = measure();
      if (!measurement || !initialGeometry
        || !sameGeometry(initialGeometry, measurement.geometry)
        || measurement.coordinateSignature !== initialCoordinateSignature
        || !paintedDrawRectIsSafe(root, measurement.geometry, phaseRef.current ?? "reveal")) {
        cancel();
        return;
      }
      schedule(checkDuringJourney);
    };
    const attemptReveal = () => {
      if (disposed || cancelledRef.current) return;
      const measurement = measure();
      if (!measurement) {
        attempts += 1;
        if (attempts < MAX_MEASURE_FRAMES) schedule(attemptReveal);
        else cancel();
        return;
      }
      const geometry = measurement.geometry;
      initialGeometry = geometry;
      initialCoordinateSignature = measurement.coordinateSignature;
      phaseRef.current = "reveal";
      setVisual({
        rect: geometry.stationaryLocalRect,
        cardWidth: geometry.cardWidth,
        cardHeight: geometry.cardHeight,
        cardGap: geometry.cardGap,
        transform: "translate3d(0, 0, 0) scale(1)",
        transition: "none",
        phase: "reveal",
      });
      schedule(() => {
        if (disposed || cancelledRef.current || reducedMotionRequested() || document.visibilityState === "hidden") {
          cancel();
          return;
        }
        const firstPaintMeasurement = measure();
        if (!firstPaintMeasurement || !sameGeometry(geometry, firstPaintMeasurement.geometry)
          || initialCoordinateSignature !== firstPaintMeasurement.coordinateSignature
          || !paintedDrawRectIsSafe(root, firstPaintMeasurement.geometry, "reveal")) {
          cancel();
          return;
        }
        schedule(checkDuringJourney);
        scheduleTimer(() => {
          if (cancelledRef.current || reducedMotionRequested() || document.visibilityState === "hidden") {
            cancel();
            return;
          }
          const beforeMoveMeasurement = measure();
          if (!beforeMoveMeasurement || !sameGeometry(geometry, beforeMoveMeasurement.geometry)
            || initialCoordinateSignature !== beforeMoveMeasurement.coordinateSignature
            || !paintedDrawRectIsSafe(root, beforeMoveMeasurement.geometry, "reveal")) {
            cancel();
            return;
          }
          const beforeMove = beforeMoveMeasurement.geometry;
          const dx = beforeMove.targetLocalCenter.x - (beforeMove.stationaryLocalRect.left + beforeMove.stationaryLocalRect.right) / 2;
          const dy = beforeMove.targetLocalCenter.y - (beforeMove.stationaryLocalRect.top + beforeMove.stationaryLocalRect.bottom) / 2;
          const axisAlignmentDurationMs = Math.floor(MOVE_DURATION_MS / 2);
          const alignmentTransform = Math.abs(dx) >= Math.abs(dy)
            ? `translate3d(0px, ${dy}px, 0) scale(${beforeMove.targetScale})`
            : `translate3d(${dx}px, 0px, 0) scale(${beforeMove.targetScale})`;
          phaseRef.current = "move";
          setVisual({
            rect: beforeMove.stationaryLocalRect,
            cardWidth: beforeMove.cardWidth,
            cardHeight: beforeMove.cardHeight,
            cardGap: beforeMove.cardGap,
            transform: alignmentTransform,
            transition: `transform ${axisAlignmentDurationMs}ms ease-in-out`,
            phase: "move",
          });
          schedule(checkDuringJourney);
          scheduleTimer(() => {
            setVisual({
              rect: beforeMove.stationaryLocalRect,
              cardWidth: beforeMove.cardWidth,
              cardHeight: beforeMove.cardHeight,
              cardGap: beforeMove.cardGap,
              transform: `translate3d(${dx}px, ${dy}px, 0) scale(${beforeMove.targetScale})`,
              transition: `transform ${MOVE_DURATION_MS - axisAlignmentDurationMs}ms ease-in-out`,
              phase: "move",
            });
          }, axisAlignmentDurationMs);
          scheduleTimer(() => {
            cancel();
          }, MOVE_DURATION_MS);
        }, REVEAL_HOLD_MS);
      });
    };
    schedule(attemptReveal);
    return () => {
      cleanup();
      if (disposeAttemptRef.current === cleanup) disposeAttemptRef.current = null;
    };
  }, [cancel, candidate, scopeKey, stationaryRectForTest]);

  if (!visual) return <div
    ref={setRoot}
    className="public-draw-journey"
    hidden
    aria-hidden="true"
    {...(!cancelled ? {
      "data-public-draw-journey-event-id": candidate.eventId,
      "data-public-draw-journey-recipient-id": candidate.recipientId,
    } : {})}
  />;
  const width = visual.rect.right - visual.rect.left;
  const height = visual.rect.bottom - visual.rect.top;
  const style: CSSProperties = {
    ...concealedCardBackStyleVariables,
    "--concealed-card-back-width": `${visual.cardWidth}px`,
    "--concealed-card-back-height": `${visual.cardHeight}px`,
    "--concealed-card-back-gap": `${visual.cardGap}px`,
    position: "absolute",
    left: visual.rect.left,
    top: visual.rect.top,
    width,
    height,
    display: "flex",
    gap: visual.cardGap,
    zIndex: 12,
    pointerEvents: "none",
    transformOrigin: "center center",
    transform: visual.transform,
    transition: visual.transition,
  };
  return <div
    ref={setRoot}
    className="public-draw-journey"
    aria-hidden="true"
    data-public-draw-journey-event-id={candidate.eventId}
    data-public-draw-journey-recipient-id={candidate.recipientId}
    data-public-draw-journey-phase={visual.phase}
    style={style}
  >
    {Array.from({ length: candidate.amount }, (_, index) => <ConcealedCardBack key={index} backRole="draw" />)}
  </div>;
}
