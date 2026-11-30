"use client";

import { useLayoutEffect, useRef } from "react";
import { tableLocalPublicCorridorWidth } from "./public-corridor";
import { publicStageRectFromTableLocal, publicStageRectToTableLocal } from "../game/public-stage-layout";
import type { PublicActivityStatus } from "../game/public-activity";
import { VerifiedPlayerCopy } from "./verified-player-copy";
import { isAttackDodgeUxTraceActive, recordAttackDodgeUxTrace } from "./attack-dodge-ux-trace";
import {
  committedPublicStageLayout,
  canPlaceRetainedPublicActivity,
  publicStageLayoutCandidateMatchesElement,
  sharedPublicStageMatchesElement,
  publicStageCoordinateSpaceForTable,
  usePublicStageLayout,
  type SharedPublicStageLayout,
} from "./public-stage-layout-context";

const SAFE_OBSTACLES = [
  ".opponent-player-card[data-player-anchor]",
  ".player-square",
  ".player-board-status",
  ".visible-countdown",
  ".stage-system-cluster",
  ".hero-focus",
  ".opponent-inspection-floating-shell",
  ".card-details-panel",
  ".hero-details-panel",
  ".interaction-stage-dying",
  ".dying-handoff-compact",
  ".public-card-display-journey-copy",
  ".target-card-picker-panel",
  ".public-card-journey-card",
  ".public-card-duel-parked-card",
  ".effect-notice",
  ".turn-notice",
  ".played-card-stage .played-card",
  ".game-event-stage > div",
  ".harvest-choice-stage > div",
  ".harvest-choice-panel",
  ".victory-banner",
  ".table-resolution-layer .played-card",
  "[data-public-frame]",
  ".local-player-dock",
  ".local-hand-rail",
  ".local-hand",
  ".console-guidance",
  "[data-public-activity-hit-target='true']",
].join(",");
const EXTERNAL_ACTION_OBSTACLES = ".local-player-dock, .local-hand-rail, .local-hand, .console-guidance, [data-public-activity-hit-target='true']";

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type ProtectedRect = Rect & { sources: string[]; ids: string[] };
export type ActivitySceneIdentity = {
  scopeId: string;
  interactionId: string | null;
  eventId: string;
  cardId: string;
  phase: string;
};

export function shouldRetainPublicActivityPlacement(input: {
  previousVisible: boolean;
  previousRoomId?: string;
  roomId: string;
  previousViewerId?: string;
  viewerId: string;
  status: string;
  previousScene?: ActivitySceneIdentity | null;
  currentScene: ActivitySceneIdentity | null;
  previousRectMatchesCurrentSize: boolean;
  geometrySafe: boolean;
}): boolean {
  const sameScene = Boolean(input.previousScene && input.currentScene
    && sameActivityScene(input.previousScene, input.currentScene));
  return input.previousVisible
    && input.previousRoomId === input.roomId
    && input.previousViewerId === input.viewerId
    && Boolean(input.status.trim())
    && sameScene
    && input.previousRectMatchesCurrentSize
    && input.geometrySafe;
}

type PlacementMemory = {
  inputKey: string;
  reuseKey: string;
  geometryEpoch: number;
  rect: Rect | null;
  visible: boolean;
  layout: string;
  reason: string;
  traceCount: number;
  lastTraceSignature: string;
  compact: boolean;
  activeRevealKey: string | null;
  roomId?: string;
  viewerId?: string;
  scene?: ActivitySceneIdentity | null;
};

type SharedPlacementMemory = {
  roomId: string;
  viewerId: string;
  shared: SharedPublicStageLayout;
};

const ACTIVITY_CHIP_GAP = 2;
const ACTIVE_REVEAL_PAC_GAP = 8;
const CANDIDATE_EPSILON = 0.5;

export function fixedLowerActivityEdge(tableBottom: number, viewportBottom: number, consoleTop?: number) {
  if (Number.isFinite(consoleTop)) return Math.min(consoleTop!, viewportBottom);
  return Math.min(tableBottom - 8, viewportBottom - 8);
}

function intersects(left: Rect, right: Rect, gap = 6): boolean {
  return left.left < right.right + gap && left.right + gap > right.left
    && left.top < right.bottom + gap && left.bottom + gap > right.top;
}

function visibleRect(element: HTMLElement): DOMRect | null {
  if (!element.isConnected) return null;
  const style = window.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return null;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

function toTableLocalRect(table: HTMLElement, rect: Pick<DOMRect, "left" | "top" | "right" | "bottom">): Rect | null {
  const space = publicStageCoordinateSpaceForTable(table);
  const local = space ? publicStageRectToTableLocal(rect, space) : null;
  return local ? {
    left: local.left,
    top: local.top,
    right: local.right,
    bottom: local.bottom,
    width: local.right - local.left,
    height: local.bottom - local.top,
  } : null;
}

function toClientRect(table: HTMLElement, rect: Rect): Rect | null {
  const space = publicStageCoordinateSpaceForTable(table);
  const client = space ? publicStageRectFromTableLocal(rect, space) : null;
  return client ? {
    left: client.left,
    top: client.top,
    right: client.right,
    bottom: client.bottom,
    width: client.right - client.left,
    height: client.bottom - client.top,
  } : null;
}

function tableContentBounds(table: HTMLElement): Rect {
  return {
    left: 0,
    top: 0,
    right: table.clientWidth,
    bottom: table.clientHeight,
    width: table.clientWidth,
    height: table.clientHeight,
  };
}

function protectedRects(table: HTMLElement): ProtectedRect[] {
  const tableRect = table.getBoundingClientRect();
  const elements = [...document.querySelectorAll<HTMLElement>(SAFE_OBSTACLES)];
  const rectsByGeometry = new Map<string, ProtectedRect>();
  const add = (rect: Rect, source: string, alreadyLocal = false) => {
    const normalized: Rect | null = alreadyLocal ? rect : toTableLocalRect(table, rect);
    if (!normalized) return;
    const rounded = (value: number) => Math.round(value * 2) / 2;
    const key = [normalized.left, normalized.top, normalized.right, normalized.bottom].map(rounded).join(":");
    const id = `${source}@${key}`;
    const existing = rectsByGeometry.get(key);
    if (existing) {
      if (!existing.sources.includes(source)) existing.sources.push(source);
      if (!existing.ids.includes(id)) existing.ids.push(id);
      return;
    }
    rectsByGeometry.set(key, { ...normalized, sources: [source], ids: [id] });
  };
  for (const element of elements) {
    const insideTable = table.contains(element) || element.closest(".play-table") === table;
    if (!insideTable && !element.matches(EXTERNAL_ACTION_OBSTACLES)) continue;
    const passiveReveal = element.matches(".public-card-display-journey-copy, [data-public-card-announcement='true']")
      || Boolean(element.closest(".public-card-journey-card[data-public-card-journey-phase='reveal'], .public-card-journey-card[data-public-card-journey-phase='move']"));
    if (passiveReveal) continue;
    const rect = visibleRect(element);
    const parked = element.closest<HTMLElement>('[data-public-card-journey-phase="parked"]');
    const parkedRectClient = parked ? visibleRect(parked) : null;
    const parkedRect = parkedRectClient ? toTableLocalRect(table, parkedRectClient) : null;
    const parkedThumbnail = Boolean(parkedRect && parkedRect.width <= 70 && parkedRect.height <= 110);
    if (!parkedThumbnail && rect && rect.right > tableRect.left && rect.left < tableRect.right
      && rect.bottom > tableRect.top && rect.top < tableRect.bottom) {
      const classNames = typeof element.className === "string" ? element.className.trim().replace(/\s+/g, ".") : "";
      add(rect, `actual:${element.tagName.toLowerCase()}${classNames ? `.${classNames}` : ""}`);
    }

    // A projected owner anchor is a parked thumbnail, which may sit beneath
    // PAC. Still protect an unexpectedly full-sized projected destination.
    const target = {
      left: Number(element.dataset.publicCardJourneyTargetLeft),
      top: Number(element.dataset.publicCardJourneyTargetTop),
      width: Number(element.dataset.publicCardJourneyTargetWidth),
      height: Number(element.dataset.publicCardJourneyTargetHeight),
    };
    const projected = Object.values(target).every(Number.isFinite) && target.width > 0 && target.height > 0
      ? toTableLocalRect(table, {
        left: target.left, top: target.top,
        right: target.left + target.width, bottom: target.top + target.height,
      }) : null;
    if (projected && (projected.width > 70 || projected.height > 110)) {
      const classNames = typeof element.className === "string" ? element.className.trim().replace(/\s+/g, ".") : "";
      add(projected, `projected-final:${element.tagName.toLowerCase()}${classNames ? `.${classNames}` : ""}`, true);
    }
  }
  return [...rectsByGeometry.values()];
}

function currentActivitySceneIdentity(table: HTMLElement, viewerId: string): ActivitySceneIdentity | null {
  const candidates = [...table.querySelectorAll<HTMLElement>(
    '.public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="reveal"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="move"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="parked"]',
  )].flatMap((card) => {
    const display = card.closest<HTMLElement>(".public-card-display");
    if (!display || !display.dataset.publicCardRootEventId
      || display.dataset.publicCardViewerId !== viewerId
      || display.dataset.publicCardLayoutViewerId !== viewerId) return [];
    return [{
      scopeId: display.dataset.publicCardRootEventId,
      interactionId: display.dataset.publicCardInteractionId ?? null,
      eventId: card.dataset.publicCardJourneyEventId ?? "",
      cardId: card.dataset.publicCardJourneyCardId ?? "",
      phase: card.dataset.publicCardJourneyPhase,
    }];
  }).filter((candidate) => candidate.scopeId && candidate.eventId && candidate.cardId);
  const active = candidates.filter((candidate) => candidate.phase !== "parked");
  const owners = active.length > 0 ? active : candidates;
  if (owners.length !== 1) return null;
  const { scopeId, interactionId, eventId, cardId, phase } = owners[0];
  return { scopeId, interactionId, eventId, cardId, phase: phase?.toUpperCase() ?? "" };
}

function sameActivityScene(left: ActivitySceneIdentity | null | undefined, right: ActivitySceneIdentity | null) {
  return Boolean(left && right && left.scopeId === right.scopeId && left.interactionId === right.interactionId
    && left.eventId === right.eventId && left.cardId === right.cardId && left.phase === right.phase);
}

function safeCurrentActivityRect(table: HTMLElement, activity: Rect): boolean {
  const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
  const consoleClientRect = consoleGuidance ? visibleRect(consoleGuidance) : null;
  const consoleRect = consoleClientRect ? toTableLocalRect(table, consoleClientRect) : null;
  if (!consoleRect) return false;
  const tableBounds = tableContentBounds(table);
  const leftBound = tableBounds.left + 8;
  const rightBound = tableBounds.right - 8;
  const topBound = tableBounds.top + 8;
  const gapAboveConsole = consoleRect.top - activity.bottom;
  if (activity.left < leftBound || activity.right > rightBound || activity.top < topBound
    || activity.bottom > tableBounds.bottom || gapAboveConsole < -1 || gapAboveConsole > 8) return false;
  return protectedRects(table).every((obstacle) => !intersects(activity, obstacle, 0));
}

function rectSummary(rect: Rect | DOMRect | null | undefined): Rect | null {
  if (!rect) return null;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    left: round(rect.left),
    top: round(rect.top),
    right: round(rect.right),
    bottom: round(rect.bottom),
    width: round(rect.width),
    height: round(rect.height),
  };
}

function sameRect(left: Rect | null, right: Rect | null): boolean {
  if (!left || !right) return left === right;
  return [left.left - right.left, left.top - right.top, left.right - right.right, left.bottom - right.bottom]
    .every((difference) => Math.abs(difference) <= 0.5);
}

function placeChip(
  chip: HTMLElement,
  table: HTMLElement,
  harvestPoolReadOnly: boolean,
  fixedLowerCenter: boolean,
  statusKind: PublicActivityStatus["kind"],
  statusStage: string | undefined,
  viewerId: string,
  seatLayoutKey: string,
  previousMemory: PlacementMemory | null,
): PlacementMemory {
  const tableRect = tableContentBounds(table);
  const activeFullRevealCards = [...table.querySelectorAll<HTMLElement>(
    '.public-card-journey-card[data-public-card-journey-phase="reveal"][data-public-card-journey-size="reveal"]',
  )].filter((card) => {
    const style = window.getComputedStyle(card);
    const rect = toTableLocalRect(table, card.getBoundingClientRect());
    return style.display !== "none" && style.visibility !== "hidden" && Boolean(rect && rect.width >= 70 && rect.height >= 110);
  });
  const activeRevealKey = activeFullRevealCards.map((card) =>
    `${card.dataset.publicCardJourneyEventId ?? ""}:${card.dataset.publicCardJourneyCardId ?? ""}`,
  ).sort().join("|") || null;
  const hasActiveFullReveal = activeFullRevealCards.length > 0;
  // Keep a compact label stable throughout this genuine REVEAL. This avoids
  // ResizeObserver toggling between full and compact copy on every pass.
  let compact = hasActiveFullReveal && previousMemory?.compact === true && previousMemory.activeRevealKey === activeRevealKey;
  if (compact) chip.dataset.publicActivityCompact = "true";
  else delete chip.dataset.publicActivityCompact;
  const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
  const consoleClientRect = consoleGuidance ? visibleRect(consoleGuidance) : null;
  const consoleRect = consoleClientRect ? toTableLocalRect(table, consoleClientRect) : null;
  const leftBound = tableRect.left + 8;
  const rightBound = tableRect.right - 8;
  const upperBandTop = tableRect.top + 8;
  const lowerBandTop = Math.max(tableRect.top + tableRect.height * 0.58, upperBandTop);
  // Every standalone PAC shares the measured Local Console top edge. Longer
  // copy grows upward; it never moves away from this seam to avoid an obstacle.
  const fixedLowerEdge = fixedLowerActivityEdge(tableRect.bottom, tableRect.bottom, consoleRect?.top);
  const bottom = fixedLowerEdge;
  const fixedBand = {
    top: Math.max(tableRect.top + 8, fixedLowerEdge - 112),
    bottom: fixedLowerEdge,
  };
  const fixedWidth = Math.min(340, Math.max(0, rightBound - leftBound));
  chip.style.width = `${fixedLowerCenter
    ? fixedWidth
    : tableLocalPublicCorridorWidth(table, { top: lowerBandTop, bottom }, 340, { reserveTimer: false })}px`;
  const width = chip.offsetWidth;
  let height = chip.offsetHeight;
  const placementBottom = fixedLowerEdge;
  const placementTop = fixedLowerCenter && !hasActiveFullReveal ? fixedBand.top : lowerBandTop;
  const firstTop = placementBottom - height;
  const collisionGap = hasActiveFullReveal ? ACTIVE_REVEAL_PAC_GAP : ACTIVITY_CHIP_GAP;
  const obstacles = protectedRects(table);
  const candidateRegion = {
    left: leftBound,
    top: placementTop,
    right: rightBound,
    bottom: placementBottom,
    width: Math.max(0, rightBound - leftBound),
    height: Math.max(0, placementBottom - placementTop),
  };
  const relevantObstacles = fixedLowerCenter || harvestPoolReadOnly || hasActiveFullReveal
    ? obstacles
    : obstacles.filter((obstacle) => intersects(obstacle, candidateRegion, collisionGap));
  const placementContext = {
    table: rectSummary(tableRect),
    chip: { width, height },
    statusKind,
    statusStage: statusStage ?? null,
    consoleTop: consoleRect?.top ?? null,
    harvestPoolReadOnly,
    fixedLowerCenter,
    hasActiveFullReveal,
    activeRevealKey,
    compact,
    viewerId: fixedLowerCenter ? null : viewerId,
    seatLayoutKey: fixedLowerCenter ? null : seatLayoutKey,
  };
  const obstacleSignature = relevantObstacles.map(({ left, top, right, bottom: obstacleBottom, ids }) => ({
      rect: [left, top, right, obstacleBottom].map((value) => Math.round(value * 2) / 2),
      ids: [...ids].sort(),
    })).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  const inputKey = JSON.stringify({ ...placementContext, obstacles: obstacleSignature });
  const preferredCenter = tableRect.left + tableRect.width / 2;
  const centeredCandidate = width > 0 && height > 0
    ? {
      left: preferredCenter - width / 2,
      top: firstTop,
      right: preferredCenter + width / 2,
      bottom: firstTop + height,
      width,
      height,
    }
    : null;
  const centerCollisionIds = centeredCandidate
    ? obstacles.filter((obstacle) => intersects(centeredCandidate, obstacle, collisionGap)).flatMap(({ ids }) => ids).sort()
    : [];
  const previousPlacementCollisionIds = previousMemory?.rect
    ? obstacles.filter((obstacle) => intersects(previousMemory.rect!, obstacle, collisionGap)).flatMap(({ ids }) => ids).sort()
    : [];
  const reuseKey = JSON.stringify({ placementContext, centerCollisionIds, previousPlacementCollisionIds });
  const geometryEpoch = !previousMemory ? 1
    : previousMemory.reuseKey === reuseKey ? previousMemory.geometryEpoch : previousMemory.geometryEpoch + 1;
  const diagnosticsEnabled = new URLSearchParams(window.location.search).get("publicActivityChipDiagnostics") === "1";
  const traceEnabled = diagnosticsEnabled || isAttackDodgeUxTraceActive();
  const trace = traceEnabled
    ? {
      measuredAt: performance.now(),
      table: rectSummary(tableRect),
      consoleGuidance: rectSummary(consoleRect),
      chip: { width, height },
      activityChipGap: collisionGap,
      safeBounds: { left: leftBound, right: rightBound, lowerBandTop: placementTop, bottom: placementBottom },
      obstacles: obstacles.slice(0, 64).map(({ sources, ids, ...rect }) => ({ ...rect, sources, ids })),
      candidates: [] as Array<Record<string, unknown>>,
    }
    : null;
  const finishTrace = (outcome: string, chosen?: Record<string, unknown>, reason = outcome): PlacementMemory => {
    const visibleClientRect = visibleRect(chip);
    const visible = Boolean(visibleClientRect);
    const chosenRect = rectSummary(visibleClientRect ? toTableLocalRect(table, visibleClientRect) : null);
    const chosenCollisionIds = chosenRect
      ? obstacles.filter((obstacle) => intersects(chosenRect, obstacle, collisionGap)).flatMap(({ ids }) => ids).sort()
      : [];
    const reused = outcome === "reused" || outcome === "reused:hidden";
    const decision = reused ? "reuse" : visible ? "reflow" : "hide";
    let nextMemory: PlacementMemory = {
      inputKey,
      reuseKey,
      geometryEpoch,
      rect: chosenRect,
      visible,
      layout: chip.dataset.publicActivityLayout ?? (visible ? "placed" : "hidden"),
      reason,
      traceCount: previousMemory?.traceCount ?? 0,
      lastTraceSignature: previousMemory?.lastTraceSignature ?? "",
      compact,
      activeRevealKey,
    };
    if (trace) {
      const data = {
        ...trace,
        outcome,
        chosen,
        statusKind,
        decision,
        placementReason: reason,
        geometryEpoch,
        activeFullReveal: hasActiveFullReveal,
        activeRevealKey,
        compact,
        previousRect: previousMemory?.rect ?? null,
        centeredCandidateRect: rectSummary(centeredCandidate),
        chosenRect,
        actualObstacleIds: obstacles.flatMap((obstacle) => obstacle.ids.filter((id) => id.startsWith("actual:"))).sort().slice(0, 64),
        projectedObstacleIds: obstacles.flatMap((obstacle) => obstacle.ids.filter((id) => id.startsWith("projected-final:"))).sort().slice(0, 64),
        centerCollisionIds: centeredCandidate
          ? obstacles.filter((obstacle) => intersects(centeredCandidate, obstacle, collisionGap)).flatMap(({ ids }) => ids).sort()
          : [],
        chosenCollisionIds,
        rejectedCandidates: trace.candidates.filter((candidate) => candidate.accepted === false).slice(0, 20),
        visibility: visible ? "visible" : "hidden",
      };
      const signature = JSON.stringify({ ...data, measuredAt: 0 });
      const withinTraceLimit = nextMemory.traceCount < 32;
      if (withinTraceLimit && signature !== nextMemory.lastTraceSignature) {
        if (isAttackDodgeUxTraceActive()) recordAttackDodgeUxTrace("public-activity-chip-placement", data);
        if (diagnosticsEnabled) console.info("[U13-B-G activity-chip placement]", data);
        nextMemory = { ...nextMemory, traceCount: nextMemory.traceCount + 1, lastTraceSignature: signature };
      }
    }
    return nextMemory;
  };

  if (!consoleRect) {
    chip.style.visibility = "hidden";
    chip.dataset.publicActivityLayout = "awaiting-console-anchor";
    return finishTrace("hidden:missing-console-anchor", undefined, "missing-console-anchor");
  }

  const currentClientRect = visibleRect(chip);
  const currentRect = rectSummary(currentClientRect ? toTableLocalRect(table, currentClientRect) : null);
  const currentMinTop = tableRect.top + 8;
  const currentIsSafe = currentRect && currentRect.left >= leftBound && currentRect.right <= rightBound
    && currentRect.top >= currentMinTop && currentRect.bottom <= placementBottom
    && !obstacles.some((obstacle) => intersects(currentRect, obstacle, collisionGap));
  if (previousMemory?.reuseKey === reuseKey) {
    if (previousMemory.visible && currentIsSafe && sameRect(previousMemory.rect, currentRect)) {
      return finishTrace("reused", { rect: currentRect, horizontalOffset: Math.round((currentRect.left + currentRect.width / 2 - preferredCenter) * 10) / 10 }, "same-inputs-still-safe");
    }
    if (!previousMemory.visible && !currentRect && chip.style.visibility === "hidden") {
      return finishTrace("reused:hidden", undefined, "same-inputs-still-no-safe-location");
    }
  }

  if (fixedLowerCenter) {
    const rect = {
      left: tableRect.left + (tableRect.width - width) / 2,
      top: fixedLowerEdge - height,
      right: tableRect.left + (tableRect.width + width) / 2,
      bottom: fixedLowerEdge,
      width,
      height,
    };
    const blockers = obstacles.filter((obstacle) => intersects(rect, obstacle, ACTIVITY_CHIP_GAP));
    const outOfBounds = rect.left < leftBound || rect.right > rightBound
      || rect.top < fixedBand.top || rect.bottom > bottom;
    chip.style.left = `${rect.left}px`;
    chip.style.top = `${rect.top}px`;
    chip.style.visibility = "visible";
    chip.dataset.publicActivityLayout = blockers.length || outOfBounds ? "fixed-lower-center-overlap" : "fixed-lower-center";
    chip.dataset.publicActivityPlacementBlockers = [
      ...blockers.flatMap(({ ids }) => ids),
      ...(outOfBounds ? ["fixed-lower-center-out-of-bounds"] : []),
    ].join("|") || undefined;
    return finishTrace(blockers.length || outOfBounds ? "placed:fixed-lower-center-blocked" : "placed:fixed-lower-center",
      { rect, blockers: blockers.flatMap(({ ids }) => ids), outOfBounds },
      blockers.length || outOfBounds ? "fixed-lower-center-protected-area-collision" : "fixed-lower-center");
  }

  if (width <= 0 || height <= 0 || rightBound - leftBound < width || !hasActiveFullReveal && firstTop < upperBandTop) {
    chip.style.visibility = "hidden";
    chip.dataset.publicActivityLayout = "hidden";
    return finishTrace("hidden:insufficient-safe-area", undefined, "safe-area-too-small");
  }

  const minCenter = leftBound + width / 2;
  const maxCenter = rightBound - width / 2;
  const buildPlacements = (candidateHeight: number) => {
    const candidateFirstTop = placementBottom - candidateHeight;
    const verticalSteps = [0];
    const candidates: Array<{ center: number; top: number; verticalStep: number }> = [];
    for (const verticalStep of verticalSteps) {
      const top = candidateFirstTop - verticalStep;
      const nearbyObstacles = obstacles.filter((obstacle) =>
        top < obstacle.bottom + collisionGap && top + candidateHeight + collisionGap > obstacle.top);
      const rawCenters = [preferredCenter];
      for (const obstacle of nearbyObstacles) {
        rawCenters.push(
          obstacle.left - width / 2 - collisionGap - CANDIDATE_EPSILON,
          obstacle.right + width / 2 + collisionGap + CANDIDATE_EPSILON,
        );
      }
      const centers = [...new Set(rawCenters.map((center) => Math.round(Math.max(minCenter, Math.min(maxCenter, center)) * 100) / 100))];
      for (const center of centers) candidates.push({ center, top, verticalStep });
    }
    candidates.sort((left, right) => Number(left.top < lowerBandTop) - Number(right.top < lowerBandTop)
      || Math.abs(left.center - preferredCenter) - Math.abs(right.center - preferredCenter)
      || left.verticalStep - right.verticalStep
      || left.center - right.center);
    return candidates;
  };
  let placements = buildPlacements(height);
  const hasSafePlacement = (candidateHeight: number, candidates: typeof placements) => candidates.some(({ center, top }) => {
    const candidate = { left: center - width / 2, top, right: center + width / 2, bottom: top + candidateHeight, width, height: candidateHeight };
    return obstacles.every((obstacle) => !intersects(candidate, obstacle, collisionGap));
  });
  if (hasActiveFullReveal && !compact && !hasSafePlacement(height, placements)) {
    compact = true;
    chip.dataset.publicActivityCompact = "true";
    height = chip.offsetHeight;
    placements = buildPlacements(height);
  }

  for (const placement of placements) {
    const { center, top, verticalStep } = placement;
    const candidate = {
      left: center - width / 2,
      top,
      right: center + width / 2,
      bottom: top + height,
      width,
      height,
    };
    const collisions = obstacles.filter((obstacle) => intersects(candidate, obstacle, collisionGap));
    const horizontalOffset = Math.round((center - preferredCenter) * 10) / 10;
    const candidateRecord = {
      verticalStep,
      horizontalOffset,
      rect: candidate,
      accepted: collisions.length === 0,
      collisionIds: collisions.flatMap(({ ids }) => ids).sort(),
      rejectedBy: collisions.map(({ sources, ids, ...rect }) => ({ ...rect, sources, ids })),
    };
    if (trace && trace.candidates.length < 64) trace.candidates.push(candidateRecord);
    if (collisions.length > 0) continue;
    chip.style.left = `${candidate.left}px`;
    chip.style.top = `${candidate.top}px`;
    chip.style.visibility = "visible";
    chip.dataset.publicActivityLayout = `${top < lowerBandTop ? "upper-band" : verticalStep === 0 ? "bottom" : "lower-band"}-${horizontalOffset === 0 ? "center" : horizontalOffset < 0 ? "left" : "right"}`;
    return finishTrace("placed", candidateRecord, horizontalOffset === 0
      ? "centered-slot-safe"
      : "center-blocked-minimal-translation-safe");
  }

  chip.style.visibility = "hidden";
  chip.dataset.publicActivityLayout = "hidden";
  return finishTrace("hidden:no-safe-candidate", undefined, "no-collision-free-candidate");
}

export function PublicActivityChip({ status, roomId, viewerId, seatLayoutKey, harvestPoolReadOnly = false, stableLowerCenter = false }: {
  status: PublicActivityStatus;
  roomId: string;
  viewerId: string;
  seatLayoutKey: string;
  harvestPoolReadOnly?: boolean;
  stableLowerCenter?: boolean;
}) {
  const sharedPublicStage = usePublicStageLayout();
  const chipRef = useRef<HTMLDivElement>(null);
  const sharedTraceRef = useRef("");
  const placementMemoryRef = useRef<PlacementMemory | null>(null);
  const sharedPlacementMemoryRef = useRef<SharedPlacementMemory | null>(null);
  const stableLowerCenterLatchRef = useRef(false);
  const statusIdentity = JSON.stringify([
    status.kind, status.heading ?? status.text, status.stage ?? null,
  ]);

  useLayoutEffect(() => {
    const chip = chipRef.current;
    const table = chip?.closest<HTMLElement>(".play-table");
    if (!chip || !table) return;
    if (stableLowerCenter || status.kind === "target-card-choice") stableLowerCenterLatchRef.current = true;
    else if (status.kind !== "turn") stableLowerCenterLatchRef.current = false;
    const useFixedLowerCenter = stableLowerCenter || status.kind === "target-card-choice"
      || status.kind === "turn" && stableLowerCenterLatchRef.current;
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        const currentChip = chipRef.current;
        const currentTable = currentChip?.closest<HTMLElement>(".play-table");
        const currentCopyIdentity = currentChip?.textContent?.replace(/\s+/g, " ").trim() ?? "";
        const currentScene = currentTable ? currentActivitySceneIdentity(currentTable, viewerId) : null;
        // A parked card from an earlier interaction may still own the shared
        // layout context after the server has advanced to an ordinary turn.
        // The turn PAC belongs to the current phase and must not wait for that
        // stale interaction layout to become measurable again.
        const currentSharedStage = status.kind !== "turn"
          ? currentTable ? committedPublicStageLayout(currentTable) ?? sharedPublicStage : sharedPublicStage
          : null;
        if (status.kind === "turn") sharedPlacementMemoryRef.current = null;
        const retained = sharedPlacementMemoryRef.current;
        const retainedMatchesCurrentScene = Boolean(retained && currentCopyIdentity
          && retained.roomId === roomId && retained.viewerId === viewerId
          && retained.shared.layout.scene.roomId === roomId
          && retained.shared.layout.scene.viewerId === viewerId
          && currentScene && sameActivityScene(retained.shared.layout.scene, currentScene));
        const chosenSharedStage = currentChip && currentTable && currentSharedStage
          && sharedPublicStageMatchesElement(currentTable, currentSharedStage)
          ? currentSharedStage : null;
        if (currentChip && currentTable && chosenSharedStage) {
          const activityRect = chosenSharedStage.layout.activity;
          const activityLocal = toTableLocalRect(currentTable, activityRect);
          if (!activityLocal) {
            currentChip.style.visibility = "hidden";
            return;
          }
          currentChip.style.width = `${activityLocal.width}px`;
          currentChip.style.left = `${activityLocal.left}px`;
          currentChip.style.top = `${activityLocal.top}px`;
          currentChip.style.visibility = "visible";
          currentChip.dataset.publicActivityLayout = `shared-${chosenSharedStage.layout.scene.phase.toLowerCase()}`;
          currentChip.dataset.publicStageLayoutIdentity = chosenSharedStage.layout.identity;
          sharedPlacementMemoryRef.current = { roomId, viewerId, shared: chosenSharedStage };
          delete currentChip.dataset.publicActivityPlacementBlockers;
          const signature = `visible:${chosenSharedStage.layout.identity}`;
          if (signature !== sharedTraceRef.current && isAttackDodgeUxTraceActive()) {
            sharedTraceRef.current = signature;
            recordAttackDodgeUxTrace("public-activity-shared-transition", {
              reason: chosenSharedStage === retained?.shared ? "same-scene-safe-reuse" : "shared-layout",
              visible: true, rootEventId: chosenSharedStage.layout.scene.scopeId,
              eventId: chosenSharedStage.primaryEventId, publicCardId: chosenSharedStage.primaryCardId,
              viewerId, phase: chosenSharedStage.layout.scene.phase, generation: chosenSharedStage.layout.generation,
              identity: chosenSharedStage.layout.identity, rect: activityRect,
            });
          }
          return;
        }
        const sharedStageCandidate = Boolean(status.kind !== "turn" && currentChip && currentTable
          && publicStageLayoutCandidateMatchesElement(currentTable, {
            scopeId: currentTable.dataset.publicStageLayoutScope ?? "",
            viewerId,
            interactionId: sharedPublicStage?.layout.scene.interactionId,
          }));
        if (currentChip && sharedStageCandidate) {
          // A new generation may move the Console seam before its shared
          // layout commits. Re-anchor the current public PAC copy at the live
          // seam only while the same room/viewer/card scene remains proven
          // and the actual H4, Seats and controls leave it safe.
          if (retainedMatchesCurrentScene && retained && currentTable) {
            const oldActivity = toTableLocalRect(currentTable, retained.shared.layout.activity);
            const safeLeft = 8;
            const safeRight = currentTable.clientWidth - 8;
            const width = Math.min(oldActivity?.width ?? 0, safeRight - safeLeft);
            const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
            const consoleClientRect = consoleGuidance ? visibleRect(consoleGuidance) : null;
            const consoleRect = consoleClientRect ? toTableLocalRect(currentTable, consoleClientRect) : null;
            const consoleTop = consoleRect?.top;
            const height = currentChip.offsetHeight || oldActivity?.height || 0;
            if (Number.isFinite(consoleTop) && width > 0 && height > 0) {
              const left = Math.max(safeLeft, Math.min((safeLeft + safeRight - width) / 2, safeRight - width));
              const activityLocal = {
                left,
                right: left + width,
                top: consoleTop! - height,
                bottom: consoleTop!,
                width,
                height,
              };
              const activityClient = toClientRect(currentTable, activityLocal);
              if (activityClient && canPlaceRetainedPublicActivity(currentTable, retained.shared, activityClient)) {
                currentChip.style.width = `${width}px`;
                currentChip.style.left = `${activityLocal.left}px`;
                currentChip.style.top = `${activityLocal.top}px`;
                currentChip.style.visibility = "visible";
                currentChip.dataset.publicActivityLayout = "shared-safe-reflow";
                delete currentChip.dataset.publicStageLayoutIdentity;
                sharedPlacementMemoryRef.current = {
                  ...retained,
                  shared: {
                    ...retained.shared,
                  layout: { ...retained.shared.layout, activity: activityClient },
                  },
                };
                delete currentChip.dataset.publicActivityPlacementBlockers;
                const signature = `visible:retained:${retained.shared.layout.identity}:${activityClient.top}`;
                if (signature !== sharedTraceRef.current && isAttackDodgeUxTraceActive()) {
                  sharedTraceRef.current = signature;
                  recordAttackDodgeUxTrace("public-activity-shared-transition", {
                    reason: "same-scene-safe-reflow", visible: true,
                    rootEventId: retained.shared.layout.scene.scopeId,
                    eventId: retained.shared.primaryEventId, publicCardId: retained.shared.primaryCardId,
                    viewerId, phase: retained.shared.layout.scene.phase,
                    generation: retained.shared.layout.generation,
                    identity: retained.shared.layout.identity, rect: activityClient,
                  });
                }
                return;
              }
            }
          }
          const priorPlacement = placementMemoryRef.current;
          const measuredChipRect = rectSummary(currentChip.getBoundingClientRect());
          const previousRectMatchesCurrentSize = Boolean(priorPlacement?.rect && measuredChipRect
            && Math.abs(priorPlacement.rect.width - measuredChipRect.width) <= 1
            && Math.abs(priorPlacement.rect.height - measuredChipRect.height) <= 1
            && (getComputedStyle(currentChip).visibility === "hidden"
              || sameRect(priorPlacement.rect, measuredChipRect)));
          const geometrySafe = Boolean(priorPlacement?.rect
            && safeCurrentActivityRect(currentTable, priorPlacement.rect));
          const retainPreviousPlacement = Boolean(priorPlacement && currentCopyIdentity
            && shouldRetainPublicActivityPlacement({
              previousVisible: priorPlacement.visible,
              previousRoomId: priorPlacement.roomId,
              roomId,
              previousViewerId: priorPlacement.viewerId,
              viewerId,
              status: currentCopyIdentity,
              previousScene: priorPlacement.scene,
              currentScene,
              previousRectMatchesCurrentSize,
              geometrySafe,
            }));
          if (retainPreviousPlacement && priorPlacement?.rect) {
            // React may briefly restore the JSX default visibility while a
            // shared generation is being remeasured. Reapply the prior safe
            // geometry for the current public copy after the collision proof.
            currentChip.style.width = `${priorPlacement.rect.width}px`;
            currentChip.style.left = `${priorPlacement.rect.left}px`;
            currentChip.style.top = `${priorPlacement.rect.top}px`;
            currentChip.style.visibility = "visible";
            currentChip.dataset.publicActivityLayout = "shared-pending-safe-retained";
            delete currentChip.dataset.publicStageLayoutIdentity;
            delete currentChip.dataset.publicActivityPlacementBlockers;
            placementMemoryRef.current = {
              ...priorPlacement,
              scene: currentScene ?? priorPlacement.scene,
            };
            return;
          }
          // Keep the public status visible at its existing independent lower
          // anchor while a same-scene shared generation is being measured.
          // Passive H4/CardFace intersections are handled by paint order.
          sharedPlacementMemoryRef.current = null;
          const fallback = placeChip(currentChip, currentTable, harvestPoolReadOnly, useFixedLowerCenter,
            status.kind, status.stage, viewerId, seatLayoutKey, placementMemoryRef.current);
          placementMemoryRef.current = fallback;
          delete currentChip.dataset.publicStageLayoutIdentity;
          const signature = `pending-shared:${viewerId}:${currentTable?.dataset.publicStageLayoutScope ?? ""}:${fallback.visible}`;
          if (signature !== sharedTraceRef.current && isAttackDodgeUxTraceActive()) {
            sharedTraceRef.current = signature;
            recordAttackDodgeUxTrace("public-activity-shared-transition", {
              reason: fallback.visible ? "independent-anchor-while-shared-layout-pending" : "blocked-by-protected-geometry",
              visible: fallback.visible,
              rootEventId: currentTable?.dataset.publicStageLayoutScope ?? null, viewerId,
              eventId: sharedPublicStage?.primaryEventId ?? null, publicCardId: sharedPublicStage?.primaryCardId ?? null,
              phase: currentTable?.dataset.publicStageLayoutPhase ?? null,
              identity: sharedPublicStage?.layout.identity ?? null,
              actualPac: fallback.rect,
            });
          }
          return;
        }
        delete chip.dataset.publicStageLayoutIdentity;
        sharedPlacementMemoryRef.current = null;
        const placement = placeChip(
          chip,
          table,
          harvestPoolReadOnly,
          useFixedLowerCenter,
          status.kind,
          status.stage,
          viewerId,
          seatLayoutKey,
          placementMemoryRef.current,
        );
        placementMemoryRef.current = {
          ...placement,
          roomId,
          viewerId,
          scene: currentActivitySceneIdentity(table, viewerId),
        };
      });
    };
    const relevantMutation = (node: Node): boolean => {
      const element = node instanceof HTMLElement ? node : node.parentElement;
      return Boolean(element && (element.matches(SAFE_OBSTACLES)
        || element.querySelector(SAFE_OBSTACLES)
        || element.matches("[data-player-count], [data-seat-topology]")));
    };
    const tableGenerationAttributes = new Set([
      "data-public-stage-layout-scope", "data-public-stage-layout-status", "data-public-stage-layout-phase",
      "data-public-stage-layout-identity", "data-public-stage-layout-failure",
    ]);
    const primaryGenerationAttributes = new Set([
      "data-public-card-room-id", "data-public-card-root-event-id", "data-public-card-interaction-id",
      "data-public-card-viewer-id", "data-public-card-layout-viewer-id", "data-public-card-layout-pending",
      "data-public-card-journey-event-id", "data-public-card-journey-card-id", "data-public-card-journey-phase",
      "data-public-stage-layout-identity",
    ]);
    const mutationObserver = new MutationObserver((records) => {
      if (records.some((record) => {
        if (record.type === "attributes") {
          if (record.target === chip) return false;
          if (record.target === table && tableGenerationAttributes.has(record.attributeName ?? "")) return true;
          if (record.target instanceof HTMLElement
            && record.target.matches('.public-card-journey-card[data-public-card-primary-card="true"]')
            && primaryGenerationAttributes.has(record.attributeName ?? "")) return true;
          if (record.attributeName !== "class" && record.attributeName !== "style"
            && record.attributeName !== "data-public-card-journey-target-left"
            && record.attributeName !== "data-public-card-journey-target-top"
            && record.attributeName !== "data-public-card-journey-size"
            && record.attributeName !== "data-public-activity-hit-target"
            && record.attributeName !== "data-player-count" && record.attributeName !== "data-seat-topology") return false;
          if (record.attributeName !== "style") return true;
          return relevantMutation(record.target);
        }
        return [...record.addedNodes, ...record.removedNodes].some(relevantMutation);
      })) schedule();
    });
    const mutationObserverOptions: MutationObserverInit = {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        // Protected obstacles enter/leave their collision geometry through
        // state classes (for example, a centred reveal becoming a parked mini).
        "class",
        "style",
        "data-player-count",
        "data-seat-topology",
        "data-public-card-journey-target-left",
        "data-public-card-journey-target-top",
        "data-public-card-journey-phase",
        "data-public-card-journey-size",
        "data-public-card-layout-pending",
        "data-public-activity-hit-target",
        "data-public-card-room-id",
        "data-public-card-root-event-id",
        "data-public-card-interaction-id",
        "data-public-card-viewer-id",
        "data-public-card-layout-viewer-id",
        "data-public-stage-layout-scope",
        "data-public-stage-layout-status",
        "data-public-stage-layout-phase",
        "data-public-stage-layout-failure",
        "data-public-stage-layout-identity",
      ],
    };
    mutationObserver.observe(table, mutationObserverOptions);
    const externalObstacles = [...document.querySelectorAll<HTMLElement>(EXTERNAL_ACTION_OBSTACLES)];
    for (const obstacle of externalObstacles) mutationObserver.observe(obstacle, mutationObserverOptions);
    const harvestStage = table.querySelector<HTMLElement>(".harvest-choice-stage");
    const harvestPanel = harvestStage?.querySelector<HTMLElement>(".harvest-choice-panel");
    const harvestLayoutObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    if (harvestStage) harvestLayoutObserver?.observe(harvestStage, { attributes: true, attributeFilter: ["style"] });
    if (harvestPanel) harvestLayoutObserver?.observe(harvestPanel, { attributes: true, attributeFilter: ["style"] });
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resizeObserver?.observe(table);
    resizeObserver?.observe(chip);
    for (const obstacle of externalObstacles) resizeObserver?.observe(obstacle);
    if (harvestPanel) resizeObserver?.observe(harvestPanel);
    schedule();

    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      mutationObserver.disconnect();
      harvestLayoutObserver?.disconnect();
      resizeObserver?.disconnect();
    };
  }, [harvestPoolReadOnly, roomId, statusIdentity, status.kind, status.stage, status.text, stableLowerCenter, viewerId, seatLayoutKey, sharedPublicStage]);

  if (status.kind === "none") return null;

  return <div
    ref={chipRef}
    className="public-activity-chip"
    data-public-activity-chip="true"
    data-public-activity-kind={status.kind}
    data-public-activity-has-stage={status.stage ? "true" : undefined}
    data-public-activity-layout="pending"
    role="status"
    aria-live="polite"
    aria-atomic="true"
    aria-label={[status.text, status.stage].filter(Boolean).join(" ")}
    style={{ visibility: "hidden" }}
  >
    <strong data-public-activity-heading="true">
      <VerifiedPlayerCopy
        message={status.heading ?? status.text}
        segments={status.headingSegments ?? (status.heading === undefined || status.heading === status.text ? status.textSegments : undefined)}
      />
    </strong>
    {status.stage && <small data-public-activity-stage="true">
      <VerifiedPlayerCopy message={status.stage} segments={status.stageSegments} />
    </small>}
  </div>;
}
