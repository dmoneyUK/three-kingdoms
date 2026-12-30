"use client";

import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { PublicStageTableCoordinateSpace, PublicStageRect } from "../../../game/public-stage-layout";
import { publicStageRectFromTableLocal, publicStageRectToTableLocal } from "../../../game/public-stage-layout";
import { publicStageCoordinateSpaceForTable, usePublicStageCoordinates } from "../../public-stage-layout-context";
import { publicStationaryCardPlacement } from "../../public-upper-anchor";
import {
  MOVE_DURATION_MS,
  PUBLIC_CARD_RECT_MOTION_CLASS,
  publicCardRectMotionStyle,
} from "./journey-utils";
import type { CardRect } from "./contracts";
import type { PublicDrawJourney } from "../projection/public-draw-journey";
import { ConcealedCardBack, concealedCardBackStyleVariables } from "../../concealed-card-back";
import { layoutPublicResultCards, type PublicResultLayout } from "../../public-result-layout";

type LocalRect = { left: number; top: number; right: number; bottom: number };
type DrawVisual = {
  rect: CardRect;
  backWidth: string;
  backHeight: string;
  backGap: string;
  phase: "reveal" | "move";
};
type DrawJourneyGeometry = {
  table: HTMLElement;
  coordinates: PublicStageTableCoordinateSpace;
  h4: HTMLElement;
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
type DrawCancellationReason =
  | "unmounted" | "reduced-motion-or-hidden" | "viewport-or-visibility-change"
  | "measurement-unavailable" | "geometry-changed" | "coordinates-changed"
  | "priority-stage" | "invalid-layout" | "invalid-endpoint" | "completed";
type DrawCancellationDetails = {
  root?: HTMLElement | null;
  initial?: DrawJourneyGeometry | null;
  measured?: DrawJourneyGeometry | null;
  coordinateChanged?: boolean;
};
type DrawDiagnosticWindow = Window & {
  __ux3PublicDrawCancellationProbe?: (sample: unknown) => void;
};
export type TestStationaryRect = (input: { candidate: PublicDrawJourney; table: HTMLElement; coordinates: PublicStageTableCoordinateSpace }) => PublicStageRect | null;

const REVEAL_HOLD_MS = 800;
const MAX_MEASURE_FRAMES = 3;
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

// The browser harness opts in before mounting. Production builds never emit this
// diagnostic, and the sample contains no cards, private state, or room tokens.
function reportDrawCancellation(eventId: string, reason: DrawCancellationReason, details: DrawCancellationDetails) {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return;
  const report = (window as DrawDiagnosticWindow).__ux3PublicDrawCancellationProbe;
  if (typeof report !== "function") return;
  try {
    const root = details.root ?? null;
    const table = root?.closest<HTMLElement>(".play-table") ?? null;
    const prioritySelectors = [
      ".card-pool-target-stage", ".battlefield-choice-stage", ".end-turn-confirmation-stage",
      ".interaction-stage-dying", ".dying-handoff-compact", ".private-draw-stage",
      "[data-private-hand-arrival-stage='true']", ".private-card-distribution-dialog",
      ".private-deck-reorder-dialog", ".mandatory-choice-dialog", ".harvest-choice-stage",
      ".local-player-dock[data-attack-response-prompt='true']", "[data-end-turn-confirmation='true']",
    ];
    const rect = (value: PublicStageRect) => [value.left, value.top, value.right, value.bottom]
      .map((coordinate) => Math.round(coordinate * 10) / 10);
    const geometry = (value: DrawJourneyGeometry | null | undefined) => value ? {
      stationary: rect(value.stationaryClientRect), target: rect(value.targetClientRect),
      stationaryLocal: rect(value.stationaryLocalRect), targetLocal: rect(value.targetLocalRect),
      targetScale: Math.round(value.targetScale * 1000) / 1000,
    } : null;
    report({
      eventId, reason, phase: root?.dataset.publicDrawJourneyPhase ?? null,
      connected: root?.isConnected ?? false, visibility: document.visibilityState,
      reducedMotion: reducedMotionRequested(),
      priority: prioritySelectors.filter((selector) => [...(table?.querySelectorAll<HTMLElement>(selector) ?? [])].some(visibleElement)),
      detailsOpen: [...document.querySelectorAll<HTMLElement>(".card-details-panel, .hero-details-panel")].some(visibleElement),
      initial: geometry(details.initial), measured: geometry(details.measured),
      sameTable: details.initial && details.measured ? details.initial.table === details.measured.table : null,
      sameH4: details.initial && details.measured ? details.initial.h4 === details.measured.h4 : null,
      sameRecipient: details.initial && details.measured ? details.initial.recipientAnchor === details.measured.recipientAnchor : null,
      coordinateChanged: details.coordinateChanged ?? null,
    });
  } catch {
    // Diagnostics must never change the journey's cancellation behavior.
  }
}

function rectOf(element: Element): PublicStageRect {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

function validRect(rect: PublicStageRect | null): rect is PublicStageRect {
  return Boolean(rect && [rect.left, rect.top, rect.right, rect.bottom].every(Number.isFinite)
    && rect.right > rect.left && rect.bottom > rect.top);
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

function localRectToCardRect(rect: LocalRect): CardRect {
  return { left: rect.left, top: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top };
}

function destinationCardRect(geometry: DrawJourneyGeometry): CardRect | null {
  const width = geometry.groupWidth * geometry.targetScale;
  const height = geometry.groupHeight * geometry.targetScale;
  const rect = {
    left: geometry.targetLocalCenter.x - width / 2,
    top: geometry.targetLocalCenter.y - height / 2,
    width,
    height,
  };
  const epsilon = 0.5;
  return [rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)
    && rect.width > 0 && rect.height > 0
    && rect.left >= geometry.targetLocalRect.left - epsilon
    && rect.top >= geometry.targetLocalRect.top - epsilon
    && rect.left + rect.width <= geometry.targetLocalRect.right + epsilon
    && rect.top + rect.height <= geometry.targetLocalRect.bottom + epsilon
    ? rect : null;
}

function proportionPercent(value: number, total: number): string | null {
  if (!Number.isFinite(value) || !Number.isFinite(total) || value < 0 || total <= 0) return null;
  return `${Number((value / total * 100).toFixed(6))}%`;
}

function drawInterrupted(root: HTMLElement, geometry: DrawJourneyGeometry): boolean {
  if (!root.isConnected || !geometry.table.isConnected || !geometry.recipientAnchor.isConnected || !geometry.h4.isConnected) return true;
  const activePriorityStage = [...geometry.table.querySelectorAll<HTMLElement>(ACTIVE_DRAW_PRIORITY_SELECTOR)]
    .some(visibleElement);
  const floatingDetails = [...document.querySelectorAll<HTMLElement>(".card-details-panel, .hero-details-panel")]
    .some(visibleElement);
  return activePriorityStage || floatingDetails;
}

function drawEndpointIsValid(root: HTMLElement, geometry: DrawJourneyGeometry): boolean {
  const expectedLocal = destinationCardRect(geometry);
  if (!expectedLocal) return false;
  const expectedClient = publicStageRectFromTableLocal({
    left: expectedLocal.left,
    top: expectedLocal.top,
    right: expectedLocal.left + expectedLocal.width,
    bottom: expectedLocal.top + expectedLocal.height,
  }, geometry.coordinates);
  const actual = rectOf(root);
  if (!expectedClient || !validRect(actual)) return false;
  const epsilon = 2;
  const target = geometry.targetClientRect;
  return Math.abs(actual.left - expectedClient.left) <= epsilon
    && Math.abs(actual.top - expectedClient.top) <= epsilon
    && Math.abs(actual.right - expectedClient.right) <= epsilon
    && Math.abs(actual.bottom - expectedClient.bottom) <= epsilon
    && actual.left >= target.left - epsilon && actual.top >= target.top - epsilon
    && actual.right <= target.right + epsilon && actual.bottom <= target.bottom + epsilon;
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
  const targetWidth = targetLocalRect.right - targetLocalRect.left;
  const targetHeight = targetLocalRect.bottom - targetLocalRect.top;
  const groupWidth = stationaryLocalRect.right - stationaryLocalRect.left;
  const groupHeight = stationaryLocalRect.bottom - stationaryLocalRect.top;
  const targetScale = Math.min(1, targetWidth / groupWidth, targetHeight / groupHeight);
  if (!Number.isFinite(targetScale) || targetScale <= 0) return null;
  const geometry: DrawJourneyGeometry = {
    table,
    coordinates,
    h4,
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
  if (!destinationCardRect(geometry)) return null;
  return geometry;
}

function sameGeometry(left: DrawJourneyGeometry, right: DrawJourneyGeometry): boolean {
  return left.table === right.table
    && left.h4 === right.h4
    && left.recipientAnchor === right.recipientAnchor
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
  const [visual, setVisual] = useState<DrawVisual | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(false);
  const coordinatesRef = useRef(coordinates);
  const frameIdRef = useRef<number | null>(null);
  const disposeAttemptRef = useRef<(() => void) | null>(null);
  const candidateRef = useRef(candidate);
  const cancelCallbackRef = useRef(onCancel);
  useLayoutEffect(() => {
    coordinatesRef.current = coordinates;
    candidateRef.current = candidate;
    cancelCallbackRef.current = onCancel;
  }, [candidate, coordinates, onCancel]);

  const cancel = useCallback((reason: DrawCancellationReason, details: DrawCancellationDetails = {}) => {
    if (cancelledRef.current) return;
    const active = candidateRef.current;
    if (active) reportDrawCancellation(active.eventId, reason, { ...details, root: details.root ?? rootRef.current });
    cancelledRef.current = true;
    disposeAttemptRef.current?.();
    disposeAttemptRef.current = null;
    if (mountedRef.current) {
      setCancelled(true);
      setVisual(null);
    }
    if (active) cancelCallbackRef.current(active);
  }, []);

  const scopeKey = JSON.stringify([candidate.scope.roomCode, candidate.scope.viewerId,
    candidate.scope.sessionEpoch, candidate.scope.turnEpoch, candidate.eventId,
    candidate.rootEventId, candidate.recipientId, candidate.order, candidate.amount, candidate.kind]);

  const setRoot = useCallback((node: HTMLDivElement | null) => {
    const previousRoot = rootRef.current;
    rootRef.current = node;
    if (node) {
      mountedRef.current = true;
      return;
    }
    if (mountedRef.current) {
      mountedRef.current = false;
      cancel("unmounted", { root: previousRoot });
    }
  }, [cancel]);

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    if (cancelledRef.current) return;
    if (reducedMotionRequested() || document.visibilityState === "hidden") {
      cancel("reduced-motion-or-hidden");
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
    const onInvalidatingChange = () => cancel("viewport-or-visibility-change");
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
        cancel("reduced-motion-or-hidden", { initial: initialGeometry });
        return;
      }
      const measurement = measure();
      const details = { initial: initialGeometry, measured: measurement?.geometry };
      if (!measurement || !initialGeometry) {
        cancel("measurement-unavailable", details);
        return;
      }
      if (!sameGeometry(initialGeometry, measurement.geometry)) {
        cancel("geometry-changed", details);
        return;
      }
      if (measurement.coordinateSignature !== initialCoordinateSignature) {
        cancel("coordinates-changed", { ...details, coordinateChanged: true });
        return;
      }
      if (drawInterrupted(root, measurement.geometry)) {
        cancel("priority-stage", details);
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
        else cancel("measurement-unavailable");
        return;
      }
      const geometry = measurement.geometry;
      initialGeometry = geometry;
      initialCoordinateSignature = measurement.coordinateSignature;
      const backWidth = proportionPercent(geometry.cardWidth, geometry.groupWidth);
      const backHeight = proportionPercent(geometry.cardHeight, geometry.groupHeight);
      const backGap = proportionPercent(geometry.cardGap, geometry.groupWidth);
      if (backWidth === null || backHeight === null || backGap === null) {
        cancel("invalid-layout", { initial: geometry, measured: geometry });
        return;
      }
      if (drawInterrupted(root, geometry)) {
        cancel("priority-stage", { initial: geometry, measured: geometry });
        return;
      }
      setVisual({
        rect: localRectToCardRect(geometry.stationaryLocalRect),
        backWidth,
        backHeight,
        backGap,
        phase: "reveal",
      });
      schedule(() => {
        if (disposed || cancelledRef.current || reducedMotionRequested() || document.visibilityState === "hidden") {
          cancel("reduced-motion-or-hidden", { initial: geometry });
          return;
        }
        const firstPaintMeasurement = measure();
        const firstPaintDetails = { initial: geometry, measured: firstPaintMeasurement?.geometry };
        if (!firstPaintMeasurement) {
          cancel("measurement-unavailable", firstPaintDetails);
          return;
        }
        if (!sameGeometry(geometry, firstPaintMeasurement.geometry)) {
          cancel("geometry-changed", firstPaintDetails);
          return;
        }
        if (initialCoordinateSignature !== firstPaintMeasurement.coordinateSignature) {
          cancel("coordinates-changed", { ...firstPaintDetails, coordinateChanged: true });
          return;
        }
        if (drawInterrupted(root, firstPaintMeasurement.geometry)) {
          cancel("priority-stage", firstPaintDetails);
          return;
        }
        schedule(checkDuringJourney);
        scheduleTimer(() => {
          if (cancelledRef.current || reducedMotionRequested() || document.visibilityState === "hidden") {
            cancel("reduced-motion-or-hidden", { initial: geometry });
            return;
          }
          const beforeMoveMeasurement = measure();
          const beforeMoveDetails = { initial: geometry, measured: beforeMoveMeasurement?.geometry };
          if (!beforeMoveMeasurement) {
            cancel("measurement-unavailable", beforeMoveDetails);
            return;
          }
          if (!sameGeometry(geometry, beforeMoveMeasurement.geometry)) {
            cancel("geometry-changed", beforeMoveDetails);
            return;
          }
          if (initialCoordinateSignature !== beforeMoveMeasurement.coordinateSignature) {
            cancel("coordinates-changed", { ...beforeMoveDetails, coordinateChanged: true });
            return;
          }
          if (drawInterrupted(root, beforeMoveMeasurement.geometry)) {
            cancel("priority-stage", beforeMoveDetails);
            return;
          }
          const beforeMove = beforeMoveMeasurement.geometry;
          const destination = destinationCardRect(beforeMove);
          if (!destination) {
            cancel("invalid-layout", beforeMoveDetails);
            return;
          }
          const backWidth = proportionPercent(beforeMove.cardWidth * beforeMove.targetScale, destination.width);
          const backHeight = proportionPercent(beforeMove.cardHeight * beforeMove.targetScale, destination.height);
          const backGap = proportionPercent(beforeMove.cardGap * beforeMove.targetScale, destination.width);
          if (backWidth === null || backHeight === null || backGap === null) {
            cancel("invalid-layout", beforeMoveDetails);
            return;
          }
          setVisual({
            rect: destination,
            backWidth,
            backHeight,
            backGap,
            phase: "move",
          });
          schedule(checkDuringJourney);
          scheduleTimer(() => {
            const completedMeasurement = measure();
            const completedDetails = { initial: geometry, measured: completedMeasurement?.geometry };
            if (!completedMeasurement) {
              cancel("measurement-unavailable", completedDetails);
              return;
            }
            if (!sameGeometry(geometry, completedMeasurement.geometry)) {
              cancel("geometry-changed", completedDetails);
              return;
            }
            if (initialCoordinateSignature !== completedMeasurement.coordinateSignature) {
              cancel("coordinates-changed", { ...completedDetails, coordinateChanged: true });
              return;
            }
            if (drawInterrupted(root, completedMeasurement.geometry)) {
              cancel("priority-stage", completedDetails);
              return;
            }
            if (!drawEndpointIsValid(root, completedMeasurement.geometry)) {
              cancel("invalid-endpoint", completedDetails);
              return;
            }
            cancel("completed", completedDetails);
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
    className={`public-draw-journey ${PUBLIC_CARD_RECT_MOTION_CLASS}`}
    hidden
    aria-hidden="true"
    {...(!cancelled ? {
      "data-public-draw-journey-event-id": candidate.eventId,
      "data-public-draw-journey-recipient-id": candidate.recipientId,
    } : {})}
  />;
  const style: CSSProperties = {
    ...concealedCardBackStyleVariables,
    ...publicCardRectMotionStyle(visual.rect, visual.phase === "move" ? MOVE_DURATION_MS : 0),
    "--concealed-card-back-width": visual.backWidth,
    "--concealed-card-back-height": visual.backHeight,
    "--concealed-card-back-gap": visual.backGap,
    position: "absolute",
    display: "flex",
    gap: "var(--concealed-card-back-gap)",
    zIndex: 12,
    pointerEvents: "none",
  };
  return <div
    ref={setRoot}
    className={`public-draw-journey ${PUBLIC_CARD_RECT_MOTION_CLASS}`}
    aria-hidden="true"
    data-public-draw-journey-event-id={candidate.eventId}
    data-public-draw-journey-recipient-id={candidate.recipientId}
    data-public-draw-journey-phase={visual.phase}
    style={style}
  >
    {Array.from({ length: candidate.amount }, (_, index) => <ConcealedCardBack key={index} backRole="draw" />)}
  </div>;
}
