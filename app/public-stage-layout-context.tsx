"use client";

import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { fixedPublicActivityBand, fixedPublicH4Band, fixedPublicStationaryLane, measurePublicElementAtWidth, measuredPublicH4PaintRect, publicStageH4Geometry, publicStationaryCardPlacement } from "./public-upper-anchor";
import { isAttackDodgeUxTraceActive, recordAttackDodgeUxTrace } from "./attack-dodge-ux-trace";
import {
  calculatePublicStageLayout,
  publicStageBandClearance,
  publicStageCoordinateFromTableLocal,
  publicStageFailedRevealMatchesScene,
  publicStageHasVisibleAreaAfterForegroundOverlay,
  publicStageRevealNeedsOwnedRemeasure,
  publicStageRectToTableLocal,
  publicStageSceneMatchesCard,
  type PublicStageLayout,
  type PublicStagePhase,
  type PublicStageRect,
  type PublicStageStationarySurface,
  type PublicStageTableCoordinateSpace,
} from "../game/public-stage-layout";

export type SharedPublicStageLayout = {
  layout: PublicStageLayout;
  revealReady: boolean;
  primaryEventId: string;
  primaryCardId: string;
  primaryOffset: { left: number; top: number };
  announcementEventId: string;
  announcementCopyKey: string;
  announcementAnchorEventId: string | null;
  tableRect: PublicStageRect;
};

const PublicStageLayoutContext = createContext<SharedPublicStageLayout | null>(null);
const PublicStageCoordinateContext = createContext<PublicStageTableCoordinateSpace | null>(null);
// Publish the measured scene synchronously with its DOM generation marker.
// React context remains the render subscription; scheduled consumers may read
// this same commit before that subscription has rerendered.
const committedLayouts = new WeakMap<HTMLElement, SharedPublicStageLayout>();
export function committedPublicStageLayout(table: HTMLElement): SharedPublicStageLayout | null {
  return committedLayouts.get(table) ?? null;
}

export function usePublicStageLayout() {
  return useContext(PublicStageLayoutContext);
}

export function usePublicStageCoordinates() {
  return useContext(PublicStageCoordinateContext);
}

export function publicStageCoordinateSpaceForTable(table: HTMLElement): PublicStageTableCoordinateSpace | null {
  const rect = table.getBoundingClientRect();
  const width = table.offsetWidth;
  const height = table.offsetHeight;
  if (rect.width <= 0 || rect.height <= 0 || width <= 0 || height <= 0) return null;
  return {
    originLeft: rect.left,
    originTop: rect.top,
    borderLeft: table.clientLeft,
    borderTop: table.clientTop,
    scaleX: rect.width / width,
    scaleY: rect.height / height,
  };
}

function sameCoordinateSpace(left: PublicStageTableCoordinateSpace | null, right: PublicStageTableCoordinateSpace | null) {
  if (!left || !right) return left === right;
  return [left.originLeft - right.originLeft, left.originTop - right.originTop,
    left.borderLeft - right.borderLeft, left.borderTop - right.borderTop,
    left.scaleX - right.scaleX, left.scaleY - right.scaleY].every((value) => Math.abs(value) < 0.25);
}

function rectOf(element: Element): PublicStageRect {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

export function visibleForMeasure(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== "none" && rect.width > 0 && rect.height > 0;
}

/** Measures the real union used by both shared placement and frame rendering.
 * The panel's box alone is insufficient when title/material children overflow
 * because of font metrics, transforms, or responsive wrapping. */
export function publicEffectFrameVisualFootprint(primary: HTMLElement): {
  rect: PublicStageRect;
  primaryOffset: { left: number; top: number };
} | null {
  const panels = [...primary.querySelectorAll<HTMLElement>(".public-card-effect-frame-panel")]
    .filter(visibleForMeasure);
  if (panels.length !== 1) return null;
  const panel = panels[0];
  const eventId = primary.dataset.publicCardJourneyEventId ?? "";
  const journeyCardIds = (primary.dataset.publicCardJourneyCardIds ?? "").split(",").filter(Boolean);
  const materialCardIds = (panel.dataset.publicCardFrameMaterialCardIds ?? "").split(",").filter(Boolean);
  const materialNodes = [...panel.querySelectorAll<HTMLElement>("[data-public-card-effect-frame-card-id]")];
  const titleNodes = [...panel.querySelectorAll<HTMLElement>(".public-card-effect-frame-title")];
  const renderedMaterialIds = materialNodes.map((element) => element.dataset.publicCardEffectFrameCardId ?? "");
  const materialCount = Number(panel.dataset.publicCardFrameMaterialCount);
  if (!eventId || panel.dataset.publicCardFrameCardEventId !== eventId
    || journeyCardIds.length === 0
    || materialCount !== materialCardIds.length || materialCount !== materialNodes.length
    || titleNodes.length !== 1 || !visibleForMeasure(titleNodes[0])
    || materialNodes.some((element) => !visibleForMeasure(element))
    || materialCardIds.some((id, index) => id !== journeyCardIds[index] || id !== renderedMaterialIds[index])) return null;
  const elements = [panel,
    ...panel.querySelectorAll<HTMLElement>([
      ".public-card-effect-frame-title",
      ".public-card-effect-frame-material",
      ".public-card-effect-frame-materials",
      ".public-card-effect-frame-count",
      "[data-public-card-effect-frame-card-id]",
    ].join(",")),
  ].filter(visibleForMeasure);
  if (elements.length === 0) return null;
  const rects = elements.map((element) => element.getBoundingClientRect());
  const rect = {
    left: Math.min(...rects.map((item) => item.left)),
    top: Math.min(...rects.map((item) => item.top)),
    right: Math.max(...rects.map((item) => item.right)),
    bottom: Math.max(...rects.map((item) => item.bottom)),
  };
  if (![rect.left, rect.top, rect.right, rect.bottom].every(Number.isFinite)
    || rect.right <= rect.left || rect.bottom <= rect.top) return null;
  const primaryRect = primary.getBoundingClientRect();
  if (primaryRect.width <= 0 || primaryRect.height <= 0) return null;
  return { rect, primaryOffset: { left: rect.left - primaryRect.left, top: rect.top - primaryRect.top } };
}

function visibleObstacle(element: HTMLElement): boolean {
  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) !== 0
    && visibleForMeasure(element);
}

export function roundedRect(rect: PublicStageRect) {
  return [rect.left, rect.top, rect.right, rect.bottom].map((value) => Math.round(value * 2) / 2);
}

function sameSnapshot(left: SharedPublicStageLayout | null, right: SharedPublicStageLayout | null) {
  return left === right || Boolean(left && right && JSON.stringify(left) === JSON.stringify(right));
}

function setData(element: HTMLElement, key: string, value: string | undefined) {
  if (value === undefined) {
    if (element.hasAttribute(key)) element.removeAttribute(key);
  } else if (element.getAttribute(key) !== value) {
    element.setAttribute(key, value);
  }
}

function clearCountdownLayoutMetadata(table: HTMLElement) {
  table.querySelectorAll<HTMLElement>(".visible-countdown").forEach((countdown) => {
    setData(countdown, "data-public-stage-layout-identity", undefined);
    setData(countdown, "data-public-stage-layout-protected-rect", undefined);
  });
}

const PROTECTED_SELECTORS = [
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
  ".card-pool-target-stage",
  ".battlefield-choice-stage",
  ".local-player-dock",
  ".local-hand-rail",
  ".local-hand",
  ".console-guidance",
].join(",");

export function PublicStageLayoutProvider({
  roomId,
  scopeId,
  viewerId,
  interactionId,
  children,
}: {
  roomId: string;
  scopeId: string | null;
  viewerId: string;
  interactionId: string | null;
  children: ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<SharedPublicStageLayout | null>(null);
  const [coordinateState, setCoordinateState] = useState<{
    scopeId: string | null;
    value: PublicStageTableCoordinateSpace | null;
  }>({ scopeId: null, value: null });
  const snapshotRef = useRef<SharedPublicStageLayout | null>(null);
  const generationRef = useRef({ sceneKey: "", geometrySignature: "", generation: 0 });
  const movePathRef = useRef<{ sceneKey: string; rect: PublicStageRect } | null>(null);
  const revealAnchorRef = useRef<{ sceneKey: string; tableKey: string; leftLocal: number; topLocal: number } | null>(null);
  const traceSignatureRef = useRef("");
  const revealReadinessTraceRef = useRef("");
  const unavailableObservationKeyRef = useRef("");

  useLayoutEffect(() => {
    const table = scopeId
      ? [...document.querySelectorAll<HTMLElement>(".play-table")]
        .find((candidate) => candidate.dataset.publicStageLayoutScope === scopeId) ?? null
      : null;
    if (!table) return;
    const refreshCoordinateSpace = () => {
      const next = publicStageCoordinateSpaceForTable(table);
      setCoordinateState((current) => current.scopeId === scopeId && sameCoordinateSpace(current.value, next)
        ? current
        : { scopeId, value: next });
    };
    const coordinateResizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refreshCoordinateSpace);
    coordinateResizeObserver?.observe(table);
    const initialCoordinateFrame = coordinateResizeObserver ? 0 : window.requestAnimationFrame(refreshCoordinateSpace);
    window.addEventListener("resize", refreshCoordinateSpace);
    window.addEventListener("orientationchange", refreshCoordinateSpace);
    let frame = 0;
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);

    const clear = (reason?: string, details: {
      phase?: string;
      eventId?: string;
      cardId?: string;
      primaryCount?: number;
      h4Count?: number;
      rects?: Record<string, number[] | null>;
    } = {}) => {
      if (snapshotRef.current && canRetainPublicStageLayout(table, snapshotRef.current)) return;
      resizeObserver?.disconnect();
      unavailableObservationKeyRef.current = "";
      generationRef.current = { ...generationRef.current, sceneKey: "", geometrySignature: "" };
      movePathRef.current = null;
      clearCountdownLayoutMetadata(table);
      snapshotRef.current = null;
      committedLayouts.delete(table);
      setData(table, "data-public-stage-layout-identity", undefined);
      if (reason && scopeId && roomId && viewerId) {
        const rects = Object.fromEntries(Object.entries(details.rects ?? {}).slice(0, 6).map(([key, value]) => [
          key.slice(0, 32), Array.isArray(value) ? value.slice(0, 4).filter(Number.isFinite) : null,
        ]));
        setData(table, "data-public-stage-layout-status", "unavailable");
        setData(table, "data-public-stage-layout-phase", details.phase?.toLowerCase());
        setData(table, "data-public-stage-layout-failure", JSON.stringify({
          reason: reason.slice(0, 80), roomId: roomId.slice(0, 120), rootEventId: scopeId.slice(0, 160),
          scopeId: scopeId.slice(0, 160), interactionId: interactionId?.slice(0, 160) ?? null,
          eventId: details.eventId?.slice(0, 160) ?? null, cardId: details.cardId?.slice(0, 160) ?? null,
          viewerId: viewerId.slice(0, 160), phase: details.phase?.toUpperCase() ?? null,
          generation: generationRef.current.generation,
          primaryCount: Number.isFinite(details.primaryCount) ? Math.max(0, Math.trunc(details.primaryCount!)) : null,
          h4Count: Number.isFinite(details.h4Count) ? Math.max(0, Math.trunc(details.h4Count!)) : null,
          rects,
        }).slice(0, 2400));
      } else {
        setData(table, "data-public-stage-layout-status", undefined);
        setData(table, "data-public-stage-layout-phase", undefined);
        setData(table, "data-public-stage-layout-failure", undefined);
      }
      setSnapshot((current) => current === null ? current : null);
    };

    const observeUnavailableGeometry = (key: string, elements: readonly (HTMLElement | null | undefined)[]) => {
      if (!resizeObserver || unavailableObservationKeyRef.current === key) return;
      resizeObserver.disconnect();
      for (const element of new Set(elements.filter((candidate): candidate is HTMLElement => Boolean(candidate?.isConnected)))) {
        resizeObserver.observe(element);
      }
      unavailableObservationKeyRef.current = key;
    };

    const measure = () => {
      frame = 0;
      refreshCoordinateSpace();
      if (!scopeId || !roomId || !viewerId) {
        clear();
        return;
      }
      const display = [...table.querySelectorAll<HTMLElement>(
        '.public-card-display[data-public-card-display="true"]',
      )].find((candidate) => candidate.dataset.publicCardRootEventId === scopeId
        && (!interactionId || candidate.dataset.publicCardInteractionId === interactionId)
        && candidate.dataset.publicCardViewerId === viewerId
        && candidate.dataset.publicCardLayoutViewerId === viewerId);
      if (!display) {
        clear("DISPLAY_MISSING");
        return;
      }

      const primaryCards = [...display.querySelectorAll<HTMLElement>(
        '.public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="reveal"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="move"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="parked"]',
      )].filter((card) => (card.dataset.publicCardJourneyPhase !== "reveal"
          || ["reveal", "duel-reveal"].includes(card.dataset.publicCardJourneySize ?? ""))
        && visibleForMeasure(card));
      if (primaryCards.length !== 1) {
        clear("PRIMARY_COUNT", { primaryCount: primaryCards.length });
        return;
      }
      const primary = primaryCards[0];
      const phaseName = primary.dataset.publicCardJourneyPhase?.toUpperCase();
      if (phaseName !== "REVEAL" && phaseName !== "MOVE" && phaseName !== "PARKED") {
        clear("PRIMARY_PHASE_INVALID", { eventId: primary.dataset.publicCardJourneyEventId, cardId: primary.dataset.publicCardJourneyCardId });
        return;
      }
      const phase = phaseName as PublicStagePhase;
      const protectedGeometryElements = phase === "REVEAL"
        ? []
        : [...document.querySelectorAll<HTMLElement>(PROTECTED_SELECTORS)];
      if (display.dataset.publicCardLayoutPending === "true" && phase !== "REVEAL") {
        clear("DISPLAY_LAYOUT_PENDING", { phase, eventId: primary.dataset.publicCardJourneyEventId, cardId: primary.dataset.publicCardJourneyCardId });
        return;
      }
      const eventId = primary.dataset.publicCardJourneyEventId ?? "";
      const cardId = primary.dataset.publicCardJourneyCardId ?? "";
      const cardSceneKey = JSON.stringify([roomId, scopeId, interactionId, eventId, cardId, viewerId]);
      const primaryRect = primary.getBoundingClientRect();
      if (!eventId || !cardId || primaryRect.width <= 0 || primaryRect.height <= 0) {
        clear("PRIMARY_IDENTITY_OR_RECT", { phase, eventId, cardId,
          rects: { primary: roundedRect(rectOf(primary)) } });
        return;
      }

      const framePanels = phase === "REVEAL"
        ? [...primary.querySelectorAll<HTMLElement>(".public-card-effect-frame-panel")].filter(visibleForMeasure)
        : [];
      const frameFootprint = framePanels.length === 1 ? publicEffectFrameVisualFootprint(primary) : null;
      if (framePanels.length > 0 && !frameFootprint) {
        observeUnavailableGeometry(JSON.stringify([roomId, scopeId, interactionId, eventId, cardId, viewerId, "frame-footprint"]), [
          table, display, primary, ...framePanels,
          ...display.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']"),
          table.querySelector<HTMLElement>("[data-public-activity-chip='true']"),
          ...protectedGeometryElements,
        ]);
        setData(table, "data-public-stage-layout-status", "unavailable");
        setData(table, "data-public-stage-layout-phase", phase.toLowerCase());
        setData(table, "data-public-stage-layout-identity", undefined);
        setData(table, "data-public-stage-layout-failure", JSON.stringify({
          reason: framePanels.length === 1 ? "EFFECT_FRAME_FOOTPRINT_UNAVAILABLE" : "MULTIPLE_EFFECT_FRAME_PANELS",
          roomId, rootEventId: scopeId, scopeId, interactionId, eventId, cardId, viewerId, phase,
          generation: generationRef.current.generation,
        }));
        snapshotRef.current = null;
        committedLayouts.delete(table);
        setSnapshot((current) => current === null ? current : null);
        return;
      }
      const visualPrimary = frameFootprint
        ? frameFootprint.rect
        : { left: primaryRect.left, top: primaryRect.top, right: primaryRect.right, bottom: primaryRect.bottom };
      const primaryOffset = frameFootprint?.primaryOffset
        ?? { left: visualPrimary.left - primaryRect.left, top: visualPrimary.top - primaryRect.top };

      const announcements = [...display.querySelectorAll<HTMLElement>("[data-public-card-announcement='true']")]
        .filter((announcement) => announcement.dataset.publicCardAnnouncementEventId === eventId
          || announcement.dataset.publicCardAnnouncementAnchorEventId === eventId
          || (display.dataset.publicCardKind === "BumperHarvest"
            && Boolean(interactionId)
            && announcement.dataset.publicCardStagePrimaryEventId === eventId));
      const chip = table.querySelector<HTMLElement>("[data-public-activity-chip='true']");
      const announcement = announcements.length === 1 ? announcements[0] : null;
      if (announcements.length > 1 || phase !== "REVEAL" && !announcement) {
        clear("H4_AMBIGUOUS_OR_REQUIRED_H4_MISSING", { phase, eventId, cardId,
          primaryCount: primaryCards.length, h4Count: announcements.length,
          rects: { primary: roundedRect(rectOf(primary)) } });
        return;
      }
      if (phase !== "REVEAL" && !chip) {
        clear("PAC_BAND_UNMEASURABLE", { phase, eventId, cardId, h4Count: announcements.length,
          rects: { primary: roundedRect(rectOf(primary)) } });
        return;
      }
      if (frameFootprint && !announcement) {
        observeUnavailableGeometry(JSON.stringify([roomId, scopeId, interactionId, eventId, cardId, viewerId, "public-bands"]), [
          table, display, primary, announcement, chip,
          ...protectedGeometryElements,
        ]);
        setData(table, "data-public-stage-layout-status", "unavailable");
        setData(table, "data-public-stage-layout-phase", phase.toLowerCase());
        setData(table, "data-public-stage-layout-identity", undefined);
        setData(table, "data-public-stage-layout-failure", JSON.stringify({
          reason: "EFFECT_FRAME_PUBLIC_BANDS_UNAVAILABLE",
          roomId, rootEventId: scopeId, scopeId, interactionId, eventId, cardId, viewerId, phase,
          frame: roundedRect(frameFootprint.rect),
          hasMatchingH4: Boolean(announcement),
          pac: chip ? roundedRect(rectOf(chip)) : null,
        }));
        snapshotRef.current = null;
        committedLayouts.delete(table);
        setSnapshot((current) => current === null ? current : null);
        return;
      }
      const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
      if (!consoleGuidance || !visibleObstacle(consoleGuidance)) {
        clear("CONSOLE_UNMEASURABLE", { phase, eventId, cardId, h4Count: announcements.length,
          rects: { primary: roundedRect(rectOf(primary)), h4: announcement ? roundedRect(rectOf(announcement)) : null } });
        return;
      }
      const consoleBounds = rectOf(consoleGuidance);
      const measuredH4Band = fixedPublicH4Band(table);
      const h4Band = measuredH4Band ?? (() => {
        const bounds = rectOf(table);
        const left = bounds.left + 8;
        const width = Math.max(1, bounds.right - bounds.left - 16);
        const top = bounds.top + 8;
        return { left, top, right: left + width, bottom: top + 52, width, height: 52 };
      })();
      let pacBand = fixedPublicActivityBand(table, consoleGuidance, chip);
      if (!pacBand && phase === "REVEAL") {
        const tableBand = rectOf(table);
        const width = Math.max(1, Math.min(340, tableBand.width - 16));
        const height = 52;
        const left = tableBand.left + (tableBand.width - width) / 2;
        const bottom = consoleBounds.top;
        pacBand = { left, top: bottom - height, right: left + width, bottom, width, height };
      }
      if (!pacBand) {
        clear("PAC_BAND_UNMEASURABLE", { phase, eventId, cardId, h4Count: announcements.length,
          rects: { primary: roundedRect(rectOf(primary)), console: roundedRect(consoleBounds), h4: roundedRect(rectOf(announcement!)) } });
        return;
      }
      // Measure clones at canonical widths so React-owned H4/PAC nodes are
      // never temporarily restyled. With no copy mounted, reserve geometry only.
      const measuredAnnouncement = announcement
        ? measurePublicElementAtWidth(table, announcement, h4Band.width)
        : null;
      const measuredFullActivity = chip
        ? measurePublicElementAtWidth(table, chip, pacBand.width)
        : null;
      pacBand = fixedPublicActivityBand(table, consoleGuidance, chip, measuredFullActivity?.height ?? 0) ?? pacBand;
      const announcementRect = new DOMRect(h4Band.left, h4Band.top, h4Band.width,
        measuredAnnouncement?.height ?? h4Band.height);
      const activityHeight = measuredFullActivity?.height ?? pacBand.height;
      const activityRect = new DOMRect(pacBand.left, pacBand.bottom - activityHeight, pacBand.width, activityHeight);
      const measuredSize = (rect: { width: number; height: number }) => ({ width: rect.width, height: rect.height });
      if (announcementRect.width <= 0 || announcementRect.height <= 0
        || activityRect.width <= 0 || activityRect.height <= 0) {
        clear("H4_OR_PAC_DIMENSION_INVALID", { phase, eventId, cardId, h4Count: announcements.length,
          rects: { primary: roundedRect(rectOf(primary)), h4: roundedRect({ left: announcementRect.left, top: announcementRect.top,
            right: announcementRect.right, bottom: announcementRect.bottom }), pac: roundedRect({ left: activityRect.left,
            top: activityRect.top, right: activityRect.right, bottom: activityRect.bottom }) } });
        return;
      }

      const tableBounds = rectOf(table);
      const tableCoordinates = publicStageCoordinateSpaceForTable(table);
      if (!tableCoordinates) {
        clear("TABLE_COORDINATE_UNAVAILABLE", { phase, eventId, cardId, h4Count: announcements.length,
          rects: { table: roundedRect(tableBounds), primary: roundedRect(rectOf(primary)) } });
        return;
      }
      const localRect = (rect: PublicStageRect) => publicStageRectToTableLocal(rect, tableCoordinates) ?? rect;
      const tableLocalBounds = localRect(tableBounds);
      const viewport = tableBounds;
      const stationarySurface: PublicStageStationarySurface = phase === "REVEAL" && frameFootprint
        ? "effect-frame" : "card";
      const h4Geometry = publicStageH4Geometry(h4Band, {
        left: announcementRect.left,
        top: announcementRect.top,
        right: announcementRect.right,
        bottom: announcementRect.bottom,
      });
      const upperH4 = {
        ...h4Geometry,
        gap: publicStageBandClearance(stationarySurface),
      };
      const harvestPoolWrapper = [...table.querySelectorAll<HTMLElement>(".battlefield-choice-stage")]
        .find((element) => element.dataset.harvestRootEventId === scopeId) ?? null;
      const harvestPoolPanel = harvestPoolWrapper?.querySelector<HTMLElement>(".harvest-choice-panel") ?? null;
      const harvestRootPoolOverlap = Boolean(phase === "MOVE" && harvestPoolWrapper && harvestPoolPanel && visibleObstacle(harvestPoolPanel)
        && display.dataset.publicCardKind === "BumperHarvest"
        && display.dataset.publicCardHarvestActive === "true"
        && display.dataset.publicCardRootEventId === scopeId
        && display.dataset.publicCardRootCardId === cardId
        && display.dataset.publicCardInteractionId === interactionId
        && primary.dataset.publicCardJourneyRole === "root"
        && primary.dataset.publicCardJourneyEventId === scopeId
        && primary.dataset.publicCardJourneyCardId === cardId
        && phase === "MOVE");
      const obstacles = protectedGeometryElements
        .filter((element) => element !== primary && element !== announcement && element !== chip
          && !(harvestRootPoolOverlap && element === harvestPoolWrapper)
          && !primary.contains(element) && (!announcement || !announcement.contains(element)) && (!chip || !chip.contains(element))
          && visibleObstacle(element))
        .map((element, index) => ({
          id: harvestRootPoolOverlap && element === harvestPoolPanel
            ? "harvest-choice-panel"
            : element.dataset.playerAnchor || element.id || String(element.className).slice(0, 48) + ":" + index,
          rect: rectOf(element),
        }));
      if (harvestRootPoolOverlap && harvestPoolPanel && !obstacles.some(({ id }) => id === "harvest-choice-panel")) {
        obstacles.push({ id: "harvest-choice-panel", rect: rectOf(harvestPoolPanel) });
      }
      const cardSize = { width: visualPrimary.right - visualPrimary.left, height: visualPrimary.bottom - visualPrimary.top };
      const measuredCardRect = { left: visualPrimary.left, top: visualPrimary.top, right: visualPrimary.right, bottom: visualPrimary.bottom };
      const phaseRects = phase === "REVEAL" ? undefined : {
        card: rectOf(primary),
        activity: chip ? rectOf(chip) : {
          left: pacBand.left, top: pacBand.top, right: pacBand.right, bottom: pacBand.bottom,
        },
        ...(phase === "MOVE" ? { announcement: rectOf(announcement!) } : {}),
      };
      let moveTarget: PublicStageRect | null = null;
      let movePath: PublicStageRect | null = null;
      if (phase === "MOVE") {
        const targetValues = ["Left", "Top", "Width", "Height"].map((suffix) => Number(primary.dataset[`publicCardJourneyTarget${suffix}`]));
        if (targetValues.some((value) => !Number.isFinite(value)) || targetValues[2] <= 0 || targetValues[3] <= 0) {
          setData(table, "data-public-stage-layout-status", "unavailable");
          setData(table, "data-public-stage-layout-phase", phase.toLowerCase());
          setData(table, "data-public-stage-layout-identity", undefined);
          setData(table, "data-public-stage-layout-failure", JSON.stringify({ reason: "MOVE_TARGET_UNPROVEN", card: roundedRect(measuredCardRect) }));
          snapshotRef.current = null;
          setSnapshot((current) => current === null ? current : null);
          return;
        }
        const [left, top, width, height] = targetValues;
        const target = {
          left,
          top,
          right: left + width,
          bottom: top + height,
        };
        moveTarget = target;
        if (movePathRef.current?.sceneKey !== cardSceneKey) {
          const previous = snapshotRef.current;
          const previousReveal = previous?.layout.scene.phase === "REVEAL"
            && previous.layout.scene.roomId === roomId
            && previous.layout.scene.scopeId === scopeId
            && previous.layout.scene.interactionId === interactionId
            && previous.layout.scene.eventId === eventId
            && previous.layout.scene.cardId === cardId
            && previous.layout.scene.viewerId === viewerId
            ? previous.layout.card
            : phaseRects!.card;
          movePathRef.current = {
            sceneKey: cardSceneKey,
            rect: {
              left: Math.min(previousReveal.left, target.left),
              top: Math.min(previousReveal.top, target.top),
              right: Math.max(previousReveal.right, target.right),
              bottom: Math.max(previousReveal.bottom, target.bottom),
            },
          };
        }
        movePath = movePathRef.current.rect;
        obstacles.push({ id: "primary-card-move-path", rect: movePath });
        const previous = snapshotRef.current;
        if (previous?.layout.scene.roomId === roomId
          && previous.layout.scene.scopeId === scopeId
          && previous.layout.scene.interactionId === interactionId
          && previous.layout.scene.eventId === eventId
          && previous.layout.scene.cardId === cardId
          && previous.layout.scene.viewerId === viewerId
          && ["REVEAL", "MOVE"].includes(previous.layout.scene.phase)) {
          phaseRects!.announcement = previous.layout.announcement;
        }
      } else {
        movePathRef.current = null;
      }
      const sceneKey = JSON.stringify([roomId, scopeId, interactionId, eventId, cardId, viewerId, phase]);
      const signatureCardRect = phase === "MOVE" && movePath ? movePath : measuredCardRect;
      const localSignatureCardRect = localRect(signatureCardRect);
      const signatureCardSize = phase === "MOVE" && moveTarget
        ? { width: moveTarget.right - moveTarget.left, height: moveTarget.bottom - moveTarget.top }
        : cardSize;
      const localSignatureCardSize = {
        width: signatureCardSize.width / tableCoordinates.scaleX,
        height: signatureCardSize.height / tableCoordinates.scaleY,
      };
      const geometrySignature = JSON.stringify({
        phase,
        viewport: roundedRect(tableLocalBounds),
        table: roundedRect(tableLocalBounds),
        consoleGuidance: roundedRect(localRect(consoleBounds)),
        upperH4: upperH4 ? {
          reserve: localRect(upperH4.reserve),
          gap: upperH4.gap,
          overlapPolicy: upperH4.overlapPolicy,
        } : null,
        primary: localSignatureCardSize,
        // A passive REVEAL retains its fixed nominal anchor across paint and
        // unrelated component changes.
        primaryRect: phase === "REVEAL" ? null : roundedRect(localSignatureCardRect),
        primaryOffset: phase === "MOVE" ? { left: 0, top: 0 } : {
          left: primaryOffset.left / tableCoordinates.scaleX,
          top: primaryOffset.top / tableCoordinates.scaleY,
        },
        // Copy growth is paint-only: it must not change the fixed card anchor
        // or mint a second physical-card generation.
        announcement: upperH4 ? {
          width: h4Band.width / tableCoordinates.scaleX,
          height: h4Band.height / tableCoordinates.scaleY,
        } : {
          width: announcementRect.width / tableCoordinates.scaleX,
          height: announcementRect.height / tableCoordinates.scaleY,
        },
        // PAC copy is an independently painted layer. Its wrapping/size must
        // not mint a new reveal generation or restart a card's lifecycle.
        activity: phase === "REVEAL" ? null : {
          width: activityRect.width / tableCoordinates.scaleX,
          height: activityRect.height / tableCoordinates.scaleY,
        },
        obstacles: phase === "REVEAL" ? [] : obstacles.map(({ id, rect }) => [id, roundedRect(localRect(rect))])
          .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
      });
      const generationState = generationRef.current;
      const generation = generationState.generation + Number(
        generationState.sceneKey !== sceneKey || generationState.geometrySignature !== geometrySignature,
      );
      const nextGeneration = Math.max(1, generation);
      generationRef.current = { sceneKey, geometrySignature, generation: nextGeneration };

      const scene = { semantics: "PROVEN" as const, roomId, scopeId, interactionId, eventId, cardId, viewerId, phase, generation: nextGeneration };
      const frameOffset = Number(framePanels[0]?.dataset.publicCardFramePreferredLaneTopOffset ?? 0);
      const preferredTopOffset = stationarySurface === "effect-frame" && Number.isFinite(frameOffset) ? frameOffset : 0;
      const nominalLane = fixedPublicStationaryLane(table, tableCoordinates);
      const nominalPlacement = publicStationaryCardPlacement(table, cardSize, tableCoordinates, preferredTopOffset);
      const revealAnchorGeometryKey = JSON.stringify([
        table.offsetWidth, table.offsetHeight,
        nominalLane?.h4Reserve, nominalLane?.pacReserve,
        cardSize.width / tableCoordinates.scaleX, cardSize.height / tableCoordinates.scaleY,
        preferredTopOffset,
      ]);
      if (phase === "REVEAL" && (revealAnchorRef.current?.sceneKey !== cardSceneKey
        || revealAnchorRef.current?.tableKey !== revealAnchorGeometryKey)) {
        revealAnchorRef.current = nominalPlacement ? {
          sceneKey: cardSceneKey,
          tableKey: revealAnchorGeometryKey,
          leftLocal: nominalPlacement.tableLocalRect.left,
          topLocal: nominalPlacement.tableLocalRect.top,
        } : null;
      }
      const canonicalRevealAnchor = phase === "REVEAL"
        ? revealAnchorRef.current?.sceneKey === cardSceneKey && revealAnchorRef.current?.tableKey === revealAnchorGeometryKey
          ? {
            left: publicStageCoordinateFromTableLocal(revealAnchorRef.current.leftLocal, "x", tableCoordinates) ?? Number.NaN,
            top: publicStageCoordinateFromTableLocal(revealAnchorRef.current.topLocal, "y", tableCoordinates) ?? Number.NaN,
          }
          : { left: Number.NaN, top: Number.NaN }
        : visualPrimary;
      const result = calculatePublicStageLayout({
        scene,
        viewport,
        table: tableBounds,
        preferredCard: {
          left: canonicalRevealAnchor.left,
          top: canonicalRevealAnchor.top,
        },
        card: cardSize,
        upperH4,
        announcement: measuredSize(announcementRect),
        activity: measuredSize(activityRect),
        activityBottom: consoleBounds.top,
        obstacles,
        stationarySurface,
        fixedBands: phase === "REVEAL" ? { h4: h4Geometry, pac: pacBand } : undefined,
        phaseRects,
      });
      if (result.status !== "placed") {
        if (snapshotRef.current && canRetainPublicStageLayout(table, snapshotRef.current)) return;
        observeUnavailableGeometry(JSON.stringify([roomId, scopeId, interactionId, eventId, cardId, viewerId, phase]), [
          table, display, primary, announcement, chip,
          ...protectedGeometryElements,
        ]);
        if (isAttackDodgeUxTraceActive()) {
          const signature = `${eventId}:${viewerId}:${phase}:${result.reason}`;
          if (signature !== traceSignatureRef.current) {
            traceSignatureRef.current = signature;
            recordAttackDodgeUxTrace("public-stage-layout-transition", {
              reason: result.reason, rootEventId: scopeId, eventId, publicCardId: cardId,
              viewerId, layoutViewerId: display.dataset.publicCardLayoutViewerId, phase,
              generation: nextGeneration, identity: snapshotRef.current?.layout.identity ?? null,
              candidate: roundedRect(visualPrimary), lastSafe: snapshotRef.current?.layout ?? null,
              blockers: obstacles.map(({ id, rect }) => ({ id, rect: roundedRect(rect) })),
            });
          }
        }
        generationRef.current = { ...generationRef.current, sceneKey: "", geometrySignature: "" };
        clearCountdownLayoutMetadata(table);
        setData(table, "data-public-stage-layout-status", "unavailable");
        setData(table, "data-public-stage-layout-phase", phase.toLowerCase());
        setData(table, "data-public-stage-layout-identity", undefined);
        setData(table, "data-public-stage-layout-failure", JSON.stringify({
          reason: result.reason,
          roomId, rootEventId: scopeId, scopeId, interactionId, eventId, cardId, viewerId, phase,
          stationarySurface,
          bandClearance: publicStageBandClearance(stationarySurface),
          h4Reserve: roundedRect(h4Band),
          pacReserve: roundedRect(pacBand),
          availableLaneHeight: Math.max(0, pacBand.top - h4Band.bottom),
          requiredLaneHeight: cardSize.height + 2 * publicStageBandClearance(stationarySurface),
          actualTopClearance: visualPrimary.top - h4Band.bottom,
          actualBottomClearance: pacBand.top - visualPrimary.bottom,
          viewport: roundedRect(viewport),
          table: roundedRect(tableBounds),
          consoleGuidance: roundedRect(consoleBounds),
          primary: roundedRect(visualPrimary),
          announcement: roundedRect(announcementRect),
          activity: chip ? roundedRect(rectOf(chip)) : null,
          obstacles: obstacles.map(({ id, rect }) => ({ id, rect: roundedRect(rect) })),
        }));
        snapshotRef.current = null;
        committedLayouts.delete(table);
        setSnapshot((current) => current === null ? current : null);
        return;
      }

      if (isAttackDodgeUxTraceActive()) {
        const signature = `${eventId}:${viewerId}:${phase}:${result.layout.identity}`;
        if (signature !== traceSignatureRef.current) {
          traceSignatureRef.current = signature;
          recordAttackDodgeUxTrace("public-stage-layout-transition", {
            reason: "placed", rootEventId: scopeId, eventId, publicCardId: cardId,
            viewerId, layoutViewerId: display.dataset.publicCardLayoutViewerId,
            phase, generation: result.layout.generation, identity: result.layout.identity,
            variant: result.layout.variant, announcement: result.layout.announcement,
            activity: result.layout.activity, card: result.layout.card,
          });
        }
      }
      const revealReady = phase !== "REVEAL" || (!frameFootprint && !announcement) || (() => {
        if (frameFootprint && !announcement) return false;
        const cardReady = !frameFootprint || (
          Math.abs(visualPrimary.left - result.layout.card.left) <= 1
          && Math.abs(visualPrimary.top - result.layout.card.top) <= 1
          && Math.abs(visualPrimary.right - result.layout.card.right) <= 1
          && Math.abs(visualPrimary.bottom - result.layout.card.bottom) <= 1
        );
        if (!cardReady) return false;
        if (!announcement) return true;
        const style = window.getComputedStyle(announcement);
        const rect = measuredPublicH4PaintRect(announcement);
        return Boolean(rect) && style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
      })();
      if (phase === "REVEAL" && frameFootprint && !revealReady && isAttackDodgeUxTraceActive()) {
        const signature = JSON.stringify([eventId, viewerId, result.layout.identity, Boolean(announcement), revealReady,
          announcement ? window.getComputedStyle(announcement).visibility : "missing"]);
        if (signature !== revealReadinessTraceRef.current) {
          revealReadinessTraceRef.current = signature;
          recordAttackDodgeUxTrace("public-stage-reveal-readiness", {
            reason: !announcement ? "missing-matching-h4"
              : !measuredPublicH4PaintRect(announcement) ? "matching-h4-not-painted"
                : "frame-not-at-canonical-anchor",
            eventId, viewerId, identity: result.layout.identity,
            frame: roundedRect(frameFootprint.rect), target: result.layout.card,
            h4Visible: Boolean(announcement && measuredPublicH4PaintRect(announcement)),
            pacVisible: Boolean(chip && visibleObstacle(chip)),
            pacActual: chip && visibleObstacle(chip) ? roundedRect(rectOf(chip)) : null,
            pacTarget: result.layout.activity,
          });
        }
      }
      const next: SharedPublicStageLayout = {
        layout: result.layout,
        revealReady,
        primaryEventId: eventId,
        primaryCardId: cardId,
        primaryOffset,
        announcementEventId: announcement?.dataset.publicCardAnnouncementEventId ?? "",
        announcementCopyKey: announcement?.dataset.publicCardAnnouncementCopyKey ?? "",
        announcementAnchorEventId: announcement?.dataset.publicCardAnnouncementAnchorEventId || null,
        tableRect: tableBounds,
      };
      const protectedRectByValue = new Set(result.layout.protectedRects.map(({ rect }) => JSON.stringify(roundedRect(rect))));
      table.querySelectorAll<HTMLElement>(".visible-countdown").forEach((countdown) => {
        const measured = JSON.stringify(roundedRect(rectOf(countdown)));
        if (!visibleObstacle(countdown) || !protectedRectByValue.has(measured)) {
          setData(countdown, "data-public-stage-layout-identity", undefined);
          setData(countdown, "data-public-stage-layout-protected-rect", undefined);
          return;
        }
        setData(countdown, "data-public-stage-layout-identity", result.layout.identity);
        setData(countdown, "data-public-stage-layout-protected-rect", measured);
      });
      committedLayouts.set(table, next);
      setData(table, "data-public-stage-layout-status", `shared-${phase.toLowerCase()}`);
      setData(table, "data-public-stage-layout-phase", phase.toLowerCase());
      setData(table, "data-public-stage-layout-variant", result.layout.variant);
      setData(table, "data-public-stage-layout-identity", result.layout.identity);
      setData(table, "data-public-stage-layout-failure", undefined);
      unavailableObservationKeyRef.current = "";
      snapshotRef.current = next;
      setSnapshot((current) => sameSnapshot(current, next) ? current : next);
      resizeObserver?.disconnect();
      for (const element of [table, display, ...(phase === "MOVE" ? [] : [primary]), announcement, chip,
        ...protectedGeometryElements]
        .filter((candidate): candidate is HTMLElement => Boolean(candidate))) resizeObserver?.observe(element);
    };
    function schedule() {
      if (frame) return;
      frame = window.requestAnimationFrame(measure);
    }

    const ownedGeometryElement = (target: Node): HTMLElement | null => {
      const element = target instanceof HTMLElement ? target : target.parentElement;
      return element?.closest<HTMLElement>(
        '.public-card-journey-card[data-public-card-primary-card="true"], [data-public-card-announcement="true"], [data-public-activity-chip="true"]',
      ) ?? null;
    };
    const isUnavailableCurrentRevealGeometry = (target: Node) => {
      const element = ownedGeometryElement(target);
      if (!element) return false;
      let failure: {
        phase?: string; roomId?: string; rootEventId?: string; scopeId?: string;
        interactionId?: string | null; eventId?: string; cardId?: string; viewerId?: string;
      } | null = null;
      try {
        failure = JSON.parse(table.dataset.publicStageLayoutFailure ?? "null") as typeof failure;
      } catch {
        return false;
      }
      if (!failure?.eventId || !failure.cardId || !publicStageFailedRevealMatchesScene({
        failure,
        scene: { roomId, scopeId, interactionId, eventId: failure.eventId, cardId: failure.cardId, viewerId, phase: "REVEAL" },
      })) return false;
      if (element.matches('[data-public-activity-chip="true"]')) {
        return element === table.querySelector<HTMLElement>('[data-public-activity-chip="true"]');
      }
      const display = element.closest<HTMLElement>(".public-card-display");
      if (!display || display.dataset.publicCardRootEventId !== scopeId
        || (display.dataset.publicCardInteractionId ?? null) !== interactionId
        || display.dataset.publicCardViewerId !== viewerId
        || display.dataset.publicCardLayoutViewerId !== viewerId) return false;
      if (element.matches('.public-card-journey-card[data-public-card-primary-card="true"]')) {
        return element.dataset.publicCardJourneyEventId === failure.eventId
          && element.dataset.publicCardJourneyCardId === failure.cardId
          && element.dataset.publicCardJourneyPhase === "reveal";
      }
      return element.matches('[data-public-card-announcement="true"]')
        && (element.dataset.publicCardAnnouncementEventId === failure.eventId
          || element.dataset.publicCardAnnouncementAnchorEventId === failure.eventId);
    };
    const isPendingCurrentRevealPlacement = (target: Node) => {
      const pending = snapshotRef.current;
      const scene = pending?.layout.scene;
      const element = ownedGeometryElement(target);
      if (!pending || !scene || !element) return false;
      const identityMatches = scene.roomId === roomId && scene.scopeId === scopeId
        && (scene.interactionId ?? null) === interactionId && scene.viewerId === viewerId;
      if (!publicStageRevealNeedsOwnedRemeasure({
        phase: scene.phase,
        revealReady: pending.revealReady,
        identityMatches,
      })) return false;

      if (element.matches('[data-public-activity-chip="true"]')) {
        return element === table.querySelector<HTMLElement>('[data-public-activity-chip="true"]');
      }
      const display = element.closest<HTMLElement>(".public-card-display");
      if (!display || display.dataset.publicCardRootEventId !== scene.scopeId
        || (display.dataset.publicCardInteractionId ?? null) !== (scene.interactionId ?? null)
        || display.dataset.publicCardViewerId !== scene.viewerId
        || display.dataset.publicCardLayoutViewerId !== scene.viewerId) return false;
      if (element.matches('.public-card-journey-card[data-public-card-primary-card="true"]')) {
        return element.dataset.publicCardJourneyEventId === pending.primaryEventId
          && element.dataset.publicCardJourneyCardId === pending.primaryCardId
          && element.dataset.publicCardJourneyPhase === "reveal";
      }
      return element.dataset.publicCardAnnouncementEventId === pending.primaryEventId
        || element.dataset.publicCardAnnouncementAnchorEventId === pending.primaryEventId;
    };
    const mutationObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver((records) => {
      if (records.some((record) => {
        if (record.type === "attributes" && record.target === table
          && ["data-public-stage-layout-status", "data-public-stage-layout-phase", "data-public-stage-layout-identity", "data-public-stage-layout-failure"].includes(record.attributeName ?? "")) return false;
        if (record.type === "attributes" && record.attributeName?.startsWith("data-public-stage-layout-")
          && record.target !== table) return false;
        const passiveReveal = Boolean(table.querySelector<HTMLElement>(
          '.public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="reveal"]',
        ));
        if (passiveReveal) {
          const target = record.target instanceof HTMLElement ? record.target : record.target.parentElement;
          const ownedCardGeometry = target ? ownedGeometryElement(target) : null;
          const sameDisplayChildList = record.type === "childList" && record.target instanceof HTMLElement
            && record.target.matches('.public-card-display[data-public-card-display="true"]')
            && record.target.dataset.publicCardRootEventId === scopeId
            && record.target.dataset.publicCardViewerId === viewerId
            && record.target.dataset.publicCardLayoutViewerId === viewerId
            && (record.target.dataset.publicCardInteractionId ?? null) === interactionId;
          const isTableGeometry = record.target === table && record.type === "attributes";
          if (!ownedCardGeometry && !sameDisplayChildList && !isTableGeometry) return false;
        }
        if (record.type === "attributes" && record.attributeName === "style" && ownedGeometryElement(record.target)) {
          // The first shared layout moves the real card and H4 to the measured
          // target. Re-measure that same proven REVEAL once those React-owned
          // styles land, otherwise revealReady can stay false forever because
          // the measurement observer intentionally ignores owned style writes.
          return isPendingCurrentRevealPlacement(record.target) || isUnavailableCurrentRevealGeometry(record.target);
        }
        return true;
      })) schedule();
    });
    mutationObserver?.observe(table, { attributes: true, childList: true, characterData: true, subtree: true });
    const onResize = () => schedule();
    window.addEventListener("resize", onResize);
    // Browser zoom/pan changes the client-to-table conversion and the client
    // coordinates returned in the shared snapshot. Re-measure those values,
    // but keep reveal identity/generation keyed only to table-local geometry.
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener("resize", onResize);
    visualViewport?.addEventListener("scroll", onResize);
    measure();
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      if (initialCoordinateFrame) window.cancelAnimationFrame(initialCoordinateFrame);
      coordinateResizeObserver?.disconnect();
      window.removeEventListener("resize", refreshCoordinateSpace);
      window.removeEventListener("orientationchange", refreshCoordinateSpace);
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      unavailableObservationKeyRef.current = "";
      clearCountdownLayoutMetadata(table);
      committedLayouts.delete(table);
      window.removeEventListener("resize", onResize);
      visualViewport?.removeEventListener("resize", onResize);
      visualViewport?.removeEventListener("scroll", onResize);
      setData(table, "data-public-stage-layout-status", undefined);
      setData(table, "data-public-stage-layout-phase", undefined);
      setData(table, "data-public-stage-layout-failure", undefined);
      setData(table, "data-public-stage-layout-identity", undefined);
    };
  }, [interactionId, roomId, scopeId, viewerId]);

  const currentSnapshot = snapshot?.layout.scene.roomId === roomId
    && snapshot.layout.scene.scopeId === scopeId
    && snapshot.layout.scene.viewerId === viewerId
    && snapshot.layout.scene.interactionId === interactionId
    ? snapshot : null;
  const currentCoordinateSpace = coordinateState.scopeId === scopeId ? coordinateState.value : null;
  return <PublicStageCoordinateContext.Provider value={currentCoordinateSpace}>
    <PublicStageLayoutContext.Provider value={currentSnapshot}>{children}</PublicStageLayoutContext.Provider>
  </PublicStageCoordinateContext.Provider>;
}


/** Retain only the same committed event/viewer with a valid live card footprint.
 * Passive REVEAL ignores surrounding overlay intersections. */
export function canRetainPublicStageLayout(table: HTMLElement, shared: SharedPublicStageLayout): boolean {
  const scene = shared.layout.scene;
  if (table.dataset.publicStageLayoutScope !== scene.scopeId) return false;
  const cards = [...table.querySelectorAll<HTMLElement>('.public-card-journey-card[data-public-card-primary-card="true"]')];
  const card = cards.find((el) => el.dataset.publicCardJourneyEventId === shared.primaryEventId
    && el.dataset.publicCardJourneyCardId === shared.primaryCardId);
  const display = card?.closest<HTMLElement>('.public-card-display');
  if (!card || !display || display.dataset.publicCardRootEventId !== scene.scopeId
    || display.dataset.publicCardViewerId !== scene.viewerId
    || display.dataset.publicCardLayoutViewerId !== scene.viewerId
    || (display.dataset.publicCardInteractionId ?? null) !== scene.interactionId) return false;
  const h4 = [...display.querySelectorAll<HTMLElement>('[data-public-card-announcement="true"]')]
    .find((el) => el.dataset.publicCardAnnouncementEventId === shared.announcementEventId
      && (el.dataset.publicCardAnnouncementCopyKey ?? "") === shared.announcementCopyKey);
  const pac = table.querySelector<HTMLElement>('[data-public-activity-chip="true"]');
  const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
  const effectFrameReveal = scene.phase === "REVEAL"
    && Boolean(card.querySelector(".public-card-effect-frame-panel"));
  const passiveReveal = scene.phase === "REVEAL";
  if ((!h4 && effectFrameReveal) || !consoleGuidance || !visibleObstacle(consoleGuidance)) return false;
  const pacBand = fixedPublicActivityBand(table, consoleGuidance, pac);
  const h4Band = fixedPublicH4Band(table);
  if (!passiveReveal && (!pac || !pacBand || !h4Band)) return false;
  const h4Rect = h4 ? measuredPublicH4PaintRect(h4) : null;
  if (!passiveReveal && h4 && !h4Rect) return false;
  const pacRect = pac ? rectOf(pac) : null;
  const rects = passiveReveal ? [] : [...(h4Rect ? [h4Rect] : []), ...(pacRect ? [pacRect] : [])];
  const saved = [shared.layout.announcement, shared.layout.activity];
  const intersects = (a: PublicStageRect, b: PublicStageRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const within = (r: PublicStageRect, bounds: PublicStageRect) => r.left >= bounds.left - 1 && r.right <= bounds.right + 1 && r.top >= bounds.top - 1 && r.bottom <= bounds.bottom + 1;
  const liveBounds = rectOf(table);
  const consoleBounds = rectOf(consoleGuidance);
  const pacVisibleAndSafe = passiveReveal || !pac || visibleObstacle(pac)
    && Math.abs(pacRect.bottom - consoleBounds.top) <= 2
    && pacRect.left >= liveBounds.left - 1 && pacRect.right <= liveBounds.right + 1
    && pacRect.top >= Math.max(liveBounds.top, pacBand.top) - 1 && pacRect.bottom <= consoleBounds.top + 2
    && pacRect.left >= pacBand.left - 1 && pacRect.right <= pacBand.right + 1;
  const pacReserveMatches = passiveReveal ? true : pac
    ? [pacRect.left - saved[1].left, pacRect.top - saved[1].top,
      (pacRect.right - pacRect.left) - (saved[1].right - saved[1].left),
      (pacRect.bottom - pacRect.top) - (saved[1].bottom - saved[1].top)].every((value) => Math.abs(value) <= 1)
    : Math.abs(pacBand.left - saved[1].left) <= 1
      && Math.abs(pacBand.right - saved[1].right) <= 1
      && Math.abs(pacBand.bottom - saved[1].bottom) <= 2
      && pacBand.top <= saved[1].top + 1;
  const h4Matches = passiveReveal ? true : h4Rect ? [h4Rect.left - saved[0].left, h4Rect.top - saved[0].top,
    (h4Rect.right - h4Rect.left) - (saved[0].right - saved[0].left),
    (h4Rect.bottom - h4Rect.top) - (saved[0].bottom - saved[0].top)].every((value) => Math.abs(value) <= 1) : true;
  const currentFrame = effectFrameReveal ? publicEffectFrameVisualFootprint(card) : null;
  const revealForegroundOverlay = scene.phase === "REVEAL" || scene.phase === "MOVE";
  const currentPrimary = currentFrame?.rect ?? rectOf(card);
  const retainedFrameClearance = !effectFrameReveal || Boolean(currentFrame
    && Math.abs(currentFrame.rect.left - shared.layout.card.left) <= 1
    && Math.abs(currentFrame.rect.top - shared.layout.card.top) <= 1
    && Math.abs(currentFrame.rect.right - shared.layout.card.right) <= 1
    && Math.abs(currentFrame.rect.bottom - shared.layout.card.bottom) <= 1);
  const finitePrimary = [currentPrimary.left, currentPrimary.top, currentPrimary.right, currentPrimary.bottom]
    .every(Number.isFinite) && currentPrimary.right > currentPrimary.left && currentPrimary.bottom > currentPrimary.top;
  const obstacles = passiveReveal ? [] : [...document.querySelectorAll<HTMLElement>(PROTECTED_SELECTORS)]
    .filter((el) => el !== card && el !== h4 && el !== pac && !card.contains(el) && visibleObstacle(el))
    .map(rectOf);
  const primaryInsideSafeScene = passiveReveal ? finitePrimary : within(currentPrimary, liveBounds)
    && currentPrimary.bottom <= Math.min(liveBounds.bottom, consoleBounds.top)
    && (!pacRect || !intersects(currentPrimary, pacRect))
    && (!h4Rect || (revealForegroundOverlay
      ? publicStageHasVisibleAreaAfterForegroundOverlay(currentPrimary, h4Rect)
      : !intersects(currentPrimary, h4Rect)));
  if (!passiveReveal && (h4Rect && (!within(h4Rect, liveBounds)
    || h4Rect.bottom > Math.min(liveBounds.bottom, consoleBounds.top)) || !pacVisibleAndSafe
    || Math.abs(pacBand!.bottom - consoleBounds.top) > 2
    || !h4Matches || !pacReserveMatches
    || h4Rect && pacRect && intersects(h4Rect, pacRect)) || !retainedFrameClearance) return false;
  if (effectFrameReveal && currentFrame && !revealForegroundOverlay) obstacles.push(currentFrame.rect);
  if (!revealForegroundOverlay && card.dataset.publicCardJourneyPhase !== 'parked') {
    obstacles.push(rectOf(card));
    card.querySelectorAll<HTMLElement>('.public-card-effect-frame-panel').forEach((el) => {
      if (visibleForMeasure(el)) obstacles.push(rectOf(el));
    });
  }
  return primaryInsideSafeScene
    && !rects.some((rect) => obstacles.some((obstacle) => intersects(rect, obstacle)))
    && !obstacles.some((obstacle) => intersects(currentPrimary, obstacle));
}

/**
 * Allow PAC to keep the same proven scene while its lower edge is reflowed to
 * the live Console. This is intentionally separate from retaining a complete
 * shared layout: the card/H4 geometry may need a new generation, while the
 * prior PAC can remain visible if its current destination is still safe.
 */
export function canPlaceRetainedPublicActivity(
  table: HTMLElement,
  shared: SharedPublicStageLayout,
  activity: PublicStageRect,
): boolean {
  const scene = shared.layout.scene;
  if (table.dataset.publicStageLayoutScope !== scene.scopeId) return false;
  const card = [...table.querySelectorAll<HTMLElement>(
    '.public-card-journey-card[data-public-card-primary-card="true"]',
  )].find((el) => el.dataset.publicCardJourneyEventId === shared.primaryEventId
    && el.dataset.publicCardJourneyCardId === shared.primaryCardId);
  const display = card?.closest<HTMLElement>(".public-card-display");
  if (!card || !display || display.dataset.publicCardRootEventId !== scene.scopeId
    || display.dataset.publicCardViewerId !== scene.viewerId
    || display.dataset.publicCardLayoutViewerId !== scene.viewerId
    || (display.dataset.publicCardInteractionId ?? null) !== scene.interactionId) return false;

  // A newer active card in this interaction owns the stage now. Never keep a
  // prior card's PAC placement across that real semantic handoff.
  const activeCards = [...table.querySelectorAll<HTMLElement>(
    '.public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="reveal"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="move"]',
  )].filter((candidate) => {
    const owner = candidate.closest<HTMLElement>(".public-card-display");
    return owner?.dataset.publicCardRootEventId === scene.scopeId
      && owner.dataset.publicCardViewerId === scene.viewerId
      && owner.dataset.publicCardLayoutViewerId === scene.viewerId
      && (!scene.interactionId || owner.dataset.publicCardInteractionId === scene.interactionId);
  });
  if (activeCards.some((candidate) => candidate !== card)) return false;

  const h4 = [...display.querySelectorAll<HTMLElement>('[data-public-card-announcement="true"]')]
    .find((el) => el.dataset.publicCardAnnouncementEventId === shared.announcementEventId
      && (el.dataset.publicCardAnnouncementCopyKey ?? "") === shared.announcementCopyKey);
  const pac = table.querySelector<HTMLElement>('[data-public-activity-chip="true"]');
  const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
  if ((!h4 || !pac) && scene.phase !== "REVEAL" || !consoleGuidance || !visibleObstacle(consoleGuidance)) return false;
  const passiveReveal = scene.phase === "REVEAL";

  const tableBounds = rectOf(table);
  const h4Bounds = h4 ? rectOf(h4) : shared.layout.announcement;
  const consoleBounds = rectOf(consoleGuidance);
  const activityBounds = activity;
  const intersects = (left: PublicStageRect, right: PublicStageRect) => left.left < right.right
    && left.right > right.left && left.top < right.bottom && left.bottom > right.top;
  const activityInsideStageCorridor = activityBounds.left >= tableBounds.left + 1
    && activityBounds.right <= tableBounds.right - 1
    && activityBounds.top >= tableBounds.top + 1
    && activityBounds.bottom <= Math.min(tableBounds.bottom, consoleBounds.top) + 1;
  const h4InsideTable = h4Bounds.left >= tableBounds.left - 1 && h4Bounds.right <= tableBounds.right + 1
    && h4Bounds.top >= tableBounds.top - 1 && h4Bounds.bottom <= tableBounds.bottom + 1;
  if (!activityInsideStageCorridor || !passiveReveal && (!h4InsideTable
    || Math.abs(activityBounds.bottom - consoleBounds.top) > 2
    || intersects(h4Bounds, activityBounds))) return false;

  const obstacles = [...document.querySelectorAll<HTMLElement>(PROTECTED_SELECTORS)]
    .filter((element) => element !== card && element !== h4 && element !== pac
      && !card.contains(element) && visibleObstacle(element))
    .map(rectOf);
  if (!passiveReveal && card.dataset.publicCardJourneyPhase !== "parked") {
    obstacles.push(rectOf(card));
    card.querySelectorAll<HTMLElement>(".public-card-effect-frame-panel").forEach((element) => {
      if (visibleForMeasure(element)) obstacles.push(rectOf(element));
    });
  }
  return !obstacles.some((obstacle) => intersects(activityBounds, obstacle));
}

export function sharedPublicStageMatchesElement(table: HTMLElement, shared: SharedPublicStageLayout): boolean {
  if (table.dataset.publicStageLayoutIdentity !== shared.layout.identity
    || table.dataset.publicStageLayoutPhase !== shared.layout.scene.phase.toLowerCase()) return false;
  const h4 = shared.announcementEventId ? [...table.querySelectorAll<HTMLElement>('[data-public-card-announcement="true"]')]
    .find((el) => el.dataset.publicCardAnnouncementEventId === shared.announcementEventId
      && (el.dataset.publicCardAnnouncementCopyKey ?? "") === shared.announcementCopyKey) : null;
  const pac = table.querySelector<HTMLElement>('[data-public-activity-chip="true"]');
  const consoleGuidance = document.querySelector<HTMLElement>(".local-player-dock .console-guidance");
  if (!consoleGuidance || !visibleObstacle(consoleGuidance)
    || shared.layout.scene.phase !== "REVEAL" && (!h4 || !pac)) return false;
  const consoleTop = consoleGuidance.getBoundingClientRect().top;
  // Validate generation ownership before consumers apply the published rects.
  // Requiring the H4/PAC to already match those rects here deadlocks first
  // placement: the consumers hide both elements until this predicate succeeds.
  if (shared.layout.scene.phase !== "REVEAL" && Math.abs(shared.layout.activity.bottom - consoleTop) > 2
    || h4 && (h4.dataset.publicCardAnnouncementEventId !== shared.announcementEventId
      || (h4.dataset.publicCardAnnouncementCopyKey ?? "") !== shared.announcementCopyKey)) return false;
  return [...table.querySelectorAll<HTMLElement>(
    '.public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="reveal"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="move"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="parked"]',
  )].some((card) => card.dataset.publicCardJourneyEventId === shared.primaryEventId
    && card.dataset.publicCardJourneyCardId === shared.primaryCardId
    && card.dataset.publicCardJourneyPhase?.toUpperCase() === shared.layout.scene.phase
    && card.dataset.publicStageLayoutIdentity === shared.layout.identity
    && (shared.layout.scene.phase !== "REVEAL" || ["reveal", "duel-reveal"].includes(card.dataset.publicCardJourneySize ?? ""))
    && (() => {
      const display = card.closest<HTMLElement>(".public-card-display");
      return Boolean(display
        && display.dataset.publicCardLayoutViewerId === shared.layout.scene.viewerId
        && publicStageSceneMatchesCard(shared.layout.scene, {
          roomId: shared.layout.scene.roomId,
          scopeId: display.dataset.publicCardRootEventId ?? "",
          interactionId: display.dataset.publicCardInteractionId ?? null,
          eventId: card.dataset.publicCardJourneyEventId ?? "",
          cardId: card.dataset.publicCardJourneyCardId ?? "",
          viewerId: display.dataset.publicCardViewerId ?? "",
          phase: shared.layout.scene.phase,
        })
        && (shared.layout.scene.phase === "REVEAL" || display.dataset.publicCardLayoutPending !== "true"));
    })());
}

export function publicStageLayoutCandidateMatchesElement(table: HTMLElement, criteria: {
  scopeId: string;
  viewerId: string;
  interactionId?: string | null;
  eventIds?: readonly string[];
}): boolean {
  if (!criteria.scopeId || table.dataset.publicStageLayoutScope !== criteria.scopeId) return false;
  const eventIds = criteria.eventIds ? new Set(criteria.eventIds.filter(Boolean)) : null;
  return [...table.querySelectorAll<HTMLElement>(
    '.public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="reveal"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="move"], .public-card-journey-card[data-public-card-primary-card="true"][data-public-card-journey-phase="parked"]',
  )].some((card) => {
    const display = card.closest<HTMLElement>(".public-card-display");
    return Boolean(display
      && (!eventIds || eventIds.has(card.dataset.publicCardJourneyEventId ?? ""))
      && display.dataset.publicCardRootEventId === criteria.scopeId
      && display.dataset.publicCardViewerId === criteria.viewerId
      && display.dataset.publicCardLayoutViewerId === criteria.viewerId
      && (criteria.interactionId === undefined || criteria.interactionId === null
        || display.dataset.publicCardInteractionId === criteria.interactionId));
  });
}
