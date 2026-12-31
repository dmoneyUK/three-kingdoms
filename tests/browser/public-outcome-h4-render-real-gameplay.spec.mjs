import { expect, test } from "@playwright/test";

// D22.14-R6 logical-case coverage map; controlled failures stay out of the clean gameplay flows.
// 01 draw H4, 02 Duel/PAC reflow, 03 HP-loss H4, 04 Attack/Dodge, 06 DrawTwo/Negation,
// 07 ordinary Equipment, 08 scaled Equipment, 09 paint hold/recovery + rounded-rect trace,
// 10 private Retaliation/anonymity, 11 unseen-result hold/recovery, 12 Green Dragon: Browser cases below.
// 05 H4 generation/paint fault matrix (hidden, duplicate, stale identity, anchor, disconnect):
// tests/ux3-public-journey-runtime.test.mjs — mounted PublicCardDisplay withholding and recovery.

const API = "http://127.0.0.1:3137";
const PUBLIC_DRAW_PROTECTED_GEOMETRY_SELECTOR = [
  ".opponent-player-card[data-player-anchor]", ".player-square", ".player-board-status",
  ".visible-countdown", ".stage-system-cluster", ".hero-focus", ".opponent-inspection-floating-shell",
  ".card-details-panel", ".hero-details-panel", ".interaction-stage-dying", ".dying-handoff-compact",
  ".card-pool-target-stage", ".battlefield-choice-stage", ".end-turn-confirmation-stage",
  ".local-hand-rail", ".local-hand", ".private-draw-stage", "[data-private-hand-arrival-stage='true']",
  ".private-card-distribution-dialog", ".private-deck-reorder-dialog", ".mandatory-choice-dialog",
  ".harvest-choice-stage", ".console-guidance", "[data-end-turn-confirmation='true']",
  "[data-public-activity-chip='true']",
].join(",");
const rendererFailuresByPage = new WeakMap();
const SAFE_RENDER_PROPERTIES = new Set(["map", "filter", "find", "length", "id", "kind", "some", "includes", "current", "target"]);
const PUBLIC_H4_CARD_NAMES = Object.freeze({
  Attack: "Attack",
  Dodge: "Dodge",
  DrawTwo: "Something Out of Nothing",
  Duel: "Duel",
  BumperHarvest: "Bumper Harvest",
  Negation: "Negation",
  KirinBow: "Kirin Bow",
  ZhugeCrossbow: "Zhuge Crossbow",
});

function rectsIntersect(left, right) {
  return Boolean(left && right && left[0] < right[2] && left[2] > right[0]
    && left[1] < right[3] && left[3] > right[1]);
}
const PUBLIC_CARD_CATEGORIES = Object.freeze({
  Attack: "basic",
  Dodge: "basic",
  DrawTwo: "stratagem",
  Duel: "stratagem",
  BumperHarvest: "stratagem",
  Negation: "stratagem",
  ZhugeCrossbow: "equipment",
});
const PUBLIC_CARD_FACE_NAMES = Object.freeze({
  ...PUBLIC_H4_CARD_NAMES,
  DrawTwo: "Something Out of Nothing",
  BumperHarvest: "Bumper Harvest",
});

async function beginRenderWindowObservation(page) {
  await page.evaluate(() => {
    const samples = [];
    let frame = 0;
    let stopped = false;
    const sample = () => {
      const table = document.querySelector(".play-table");
      const lostPreviouslyMountedTable = !table && samples.some((entry) => entry.table !== null);
      const journeys = [...(table?.querySelectorAll(".public-card-journey-card") ?? [])].slice(-6).map((node) => ({
        eventId: node.getAttribute("data-public-card-journey-event-id"),
        cardId: node.getAttribute("data-public-card-journey-card-id"),
        phase: node.getAttribute("data-public-card-journey-phase"),
        primary: node.getAttribute("data-public-card-primary-card") === "true",
        revealClockStarted: Boolean(node.getAttribute("data-public-card-journey-reveal-started-at")),
        layoutPending: node.getAttribute("data-public-card-journey-layout-pending"),
      }));
      const announcements = [...(table?.querySelectorAll("[data-public-card-announcement-event-id]") ?? [])].slice(-6).map((node) => ({
        eventId: node.getAttribute("data-public-card-announcement-event-id"),
        owner: node.getAttribute("data-public-h4-owner"),
        delivery: node.getAttribute("data-public-card-announcement-delivery"),
        visible: node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden"
          && getComputedStyle(node).display !== "none" && Number(getComputedStyle(node).opacity) > 0,
      }));
      const rect = (node) => {
        if (!(node instanceof HTMLElement)) return null;
        const bounds = node.getBoundingClientRect();
        return [bounds.left, bounds.top, bounds.right, bounds.bottom].map((value) => Math.round(value * 2) / 2);
      };
      samples.push({
        atMs: Math.round(performance.now()),
        gameShellPresent: Boolean(document.querySelector(".game-shell")),
        table: table ? {
          phase: table.getAttribute("data-public-stage-layout-phase"),
          status: table.getAttribute("data-public-stage-layout-status"),
          identityPresent: Boolean(table.getAttribute("data-public-stage-layout-identity")),
          rect: rect(table),
        } : null,
        journeyCount: table?.querySelectorAll(".public-card-journey-card").length ?? 0,
        journeys,
        announcements,
      });
      if (samples.length > 12) samples.shift();
      if (lostPreviouslyMountedTable) stopped = true;
      if (!stopped) frame = requestAnimationFrame(sample);
    };
    window.__ux3RenderWindowObservation = {
      read: () => samples.slice(),
      stop: () => { stopped = true; cancelAnimationFrame(frame); },
    };
    frame = requestAnimationFrame(sample);
  });
}

async function stopRenderWindowObservation(page) {
  await page.evaluate(() => window.__ux3RenderWindowObservation?.stop?.()).catch(() => {});
}

function safeRenderCallsite(frame, scriptUrls) {
  const scriptId = frame?.location?.scriptId;
  const rawUrl = typeof frame?.url === "string" && frame.url ? frame.url : scriptUrls.get(scriptId);
  if (typeof rawUrl !== "string" || !rawUrl) return null;
  let path;
  try { path = new URL(rawUrl).pathname; } catch { return null; }
  if (!path.includes("/_next/static/")) return null;
  const script = path.split("/").at(-1) ?? "";
  if (!/^[A-Za-z0-9_.~-]{1,120}\.js$/.test(script)) return null;
  const line = frame.location?.lineNumber;
  const column = frame.location?.columnNumber;
  const functionName = typeof frame.functionName === "string" && /^[A-Za-z_$][A-Za-z0-9_$]{0,79}$/.test(frame.functionName)
    ? frame.functionName : "anonymous";
  return Number.isInteger(line) && Number.isInteger(column)
    ? { script, functionName, line: line + 1, column: column + 1 }
    : null;
}

async function beginCaughtRenderCallsiteObservation(page, failures) {
  const session = await page.context().newCDPSession(page);
  const scriptUrls = new Map();
  const pendingResumes = new Set();
  session.on("Debugger.scriptParsed", (script) => scriptUrls.set(script.scriptId, script.url));
  session.on("Debugger.paused", (pause) => {
    try {
      const errorName = pause.data?.className;
      if (pause.reason === "exception" && errorName === "TypeError" && failures.caughtRenderCallsites.length < 3) {
        const frames = pause.callFrames.map((frame) => safeRenderCallsite(frame, scriptUrls))
          .filter((frame) => frame !== null).slice(0, 5);
        if (frames.length) failures.caughtRenderCallsites.push({ errorName, frames });
      }
    } finally {
      const resumed = session.send("Debugger.resume").catch(() => {});
      pendingResumes.add(resumed);
      void resumed.finally(() => pendingResumes.delete(resumed));
    }
  });
  await session.send("Debugger.enable");
  await session.send("Debugger.setPauseOnExceptions", { state: "all" });
  failures.callsiteObserver = "attached";
  return {
    stop: async () => {
      await session.send("Debugger.setPauseOnExceptions", { state: "none" }).catch(() => {});
      await Promise.all([...pendingResumes]);
      await session.send("Debugger.disable").catch(() => {});
      await session.detach().catch(() => {});
    },
  };
}

const card = (kind, id, suit = "♠", rank = "7") => ({ id, kind, suit, rank });

async function installPublicDrawJourneyObservation(page, privateCardIds = [], { positionForegroundOnPath = false } = {}) {
  await page.addInitScript(({ privateCardIds: hiddenIds, protectedGeometrySelector, positionForegroundOnPath: positionForeground }) => {
    const capture = { samples: [], cancellations: [], mutations: [], droppedMutations: 0 };
    Object.defineProperty(window, "__ux3PublicDrawJourneyCapture", { configurable: true, value: capture });
    Object.defineProperty(window, "__ux3PublicDrawCancellationProbe", {
      configurable: true,
      value: (sample) => {
        if (capture.cancellations.length < 20) capture.cancellations.push(sample);
      },
    });
    let wasMounted = false;
    let mountCycle = 0;
    let activeCycle = 0;
    let lastEventId = null;
    let lastRecipientId = null;
    let frameId = 0;
    let frames = 0;
    let positionedForeground = [];
    const restoreForeground = () => {
      for (const { element, translate, priority } of positionedForeground) {
        if (!element.isConnected) continue;
        if (translate) element.style.setProperty("translate", translate, priority);
        else element.style.removeProperty("translate");
      }
      if (positionedForeground.length) {
        capture.foregroundPlacement = { ...capture.foregroundPlacement, restored: true };
        positionedForeground = [];
      }
    };
    const roundedRect = (node) => {
      if (!(node instanceof HTMLElement)) return null;
      const rect = node.getBoundingClientRect();
      return [rect.left, rect.top, rect.right, rect.bottom].map((value) => Math.round(value * 10) / 10);
    };
    const read = () => {
      const table = document.querySelector(".play-table");
      const pending = table?.querySelector(".public-draw-journey[hidden][data-public-draw-journey-event-id]") ?? null;
      if (pending) capture.samples.push({
        eventId: pending.getAttribute("data-public-draw-journey-event-id"),
        recipientId: pending.getAttribute("data-public-draw-journey-recipient-id"),
        phase: "pending", mountCycle: mountCycle + 1,
        visibilityState: document.visibilityState,
        reducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true,
      });
      const journey = table?.querySelector(".public-draw-journey[data-public-draw-journey-event-id]:not([hidden])") ?? null;
      if (!journey) {
        if (wasMounted) {
          restoreForeground();
          capture.samples.push({ eventId: lastEventId, recipientId: lastRecipientId, phase: "absent", nodeCount: 0, mountCycle: activeCycle });
          wasMounted = false;
          frames = 0;
        }
        return;
      }
      if (!wasMounted) {
        wasMounted = true;
        activeCycle = ++mountCycle;
      }
      lastEventId = journey.getAttribute("data-public-draw-journey-event-id");
      lastRecipientId = journey.getAttribute("data-public-draw-journey-recipient-id");
      const anchors = [...(table?.querySelectorAll("[data-player-anchor]") ?? [])]
        .filter((node) => node.dataset.playerAnchor === lastRecipientId);
      const portraits = anchors.length === 1 ? [...anchors[0].querySelectorAll(".opponent-hero-portrait")] : [];
      const tableRect = table?.getBoundingClientRect();
      const style = getComputedStyle(journey);
      const gapToken = style.columnGap || style.gap;
      const gapValue = Number.parseFloat(gapToken);
      const layoutWidth = Number.parseFloat(style.width);
      const phase = journey.getAttribute("data-public-draw-journey-phase");
      const cardBacks = [...journey.querySelectorAll('[data-public-draw-back="true"]')].map((node) => {
        const backStyle = getComputedStyle(node);
        const bounds = node.getBoundingClientRect();
        return {
          className: node.className,
          ariaHidden: node.getAttribute("aria-hidden"),
          rect: roundedRect(node),
          width: bounds.width,
          height: bounds.height,
          layoutWidth: Number.parseFloat(backStyle.width),
          layoutHeight: Number.parseFloat(backStyle.height),
          borderWidth: backStyle.borderTopWidth,
          borderColor: backStyle.borderTopColor,
          borderRadius: backStyle.borderTopLeftRadius,
          backgroundImage: backStyle.backgroundImage,
          boxShadow: backStyle.boxShadow,
        };
      });
      const protectedRects = phase === "move"
        ? [...new Set([
          ...(table?.querySelectorAll(protectedGeometrySelector) ?? []),
          ...document.querySelectorAll(".card-details-panel, .hero-details-panel, .local-player-dock"),
        ])]
          .filter((node) => node instanceof HTMLElement && node.isConnected && getComputedStyle(node).display !== "none"
            && getComputedStyle(node).visibility !== "hidden" && Number(getComputedStyle(node).opacity) !== 0)
          .map((node) => ({
            kind: node.matches(".opponent-player-card[data-player-anchor]")
              ? (node.dataset.playerAnchor === lastRecipientId ? "recipient-seat" : "other-seat")
              : node.matches("[data-public-activity-chip='true']") ? "activity-chip"
                : node.matches(".local-player-dock") ? "local-player-dock"
                  : node.matches(".card-details-panel, .hero-details-panel") ? "details-panel" : "protected-control",
            rect: roundedRect(node),
          }))
        : [];
      const h4 = table?.querySelector(`[data-public-h4-event-id="${CSS.escape(lastEventId ?? "")}"]`) ?? null;
      const activityChip = table?.querySelector("[data-public-activity-chip='true']") ?? null;
      if (positionForeground && phase === "reveal" && capture.foregroundPlacement?.eventId !== lastEventId
        && table instanceof HTMLElement && anchors.length === 1 && h4 instanceof HTMLElement) {
        const tableBounds = table.getBoundingClientRect();
        const startBounds = journey.getBoundingClientRect();
        const targetBounds = anchors[0].getBoundingClientRect();
        const scaleX = tableBounds.width / table.offsetWidth;
        const scaleY = tableBounds.height / table.offsetHeight;
        if (scaleX > 0 && scaleY > 0) {
          const pathCenterX = (startBounds.left + startBounds.right + targetBounds.left + targetBounds.right) / 4;
          const pathCenterY = (startBounds.top + startBounds.bottom + targetBounds.top + targetBounds.bottom) / 4;
          const foreground = [h4, ...(activityChip instanceof HTMLElement ? [activityChip] : [])];
          const placementItems = [];
          for (const [index, element] of foreground.entries()) {
            const bounds = element.getBoundingClientRect();
            const translate = element.style.getPropertyValue("translate");
            const priority = element.style.getPropertyPriority("translate");
            const selector = index === 0 ? "h4" : "activity";
            positionedForeground.push({ element, translate, priority });
            element.style.setProperty("translate", `${(pathCenterX - (bounds.left + bounds.right) / 2) / scaleX}px ${(pathCenterY - (bounds.top + bounds.bottom) / 2) / scaleY}px`, "important");
            placementItems.push({ selector, translate, priority });
          }
          capture.foregroundPlacement = { eventId: lastEventId, items: placementItems, restored: false };
        }
      }
      capture.samples.push({
        eventId: lastEventId,
        recipientId: lastRecipientId,
        phase,
        mountCycle: activeCycle,
        backCount: journey.querySelectorAll('[data-public-draw-back="true"]').length,
        cardWidthToken: style.getPropertyValue("--concealed-card-back-width").trim(),
        cardHeightToken: style.getPropertyValue("--concealed-card-back-height").trim(),
        cardGapToken: style.getPropertyValue("--concealed-card-back-gap").trim(),
        cardWidth: cardBacks[0]?.layoutWidth ?? 0,
        cardHeight: cardBacks[0]?.layoutHeight ?? 0,
        cardGap: gapToken.endsWith("%") ? gapValue * layoutWidth / 100 : gapValue,
        layoutWidth,
        layoutHeight: Number.parseFloat(style.height),
        transitionProperty: style.transitionProperty,
        transitionDuration: style.transitionDuration,
        transitionTimingFunction: style.transitionTimingFunction,
        zIndex: Number.parseInt(style.zIndex, 10),
        h4ZIndex: h4 ? Number.parseInt(getComputedStyle(h4).zIndex, 10) : null,
        activityRect: roundedRect(activityChip),
        activityZIndex: activityChip ? Number.parseInt(getComputedStyle(activityChip).zIndex, 10) : null,
        cardBacks,
        nodeCount: table?.querySelectorAll(`[data-public-draw-journey-event-id="${CSS.escape(lastEventId ?? "")}"]`).length ?? 0,
        visible: journey.isConnected && journey.getClientRects().length > 0 && style.visibility !== "hidden"
          && style.display !== "none" && Number(style.opacity) > 0,
        ariaHidden: journey.getAttribute("aria-hidden") === "true",
        containsPrivateCardId: hiddenIds.some((id) => journey.outerHTML.includes(id)),
        hasPhysicalCardMarker: Boolean(journey.querySelector(
          "[data-public-card-journey-card-id], [data-hand-card-id], [data-equipment-id], [data-physical-card-id]",
        )),
        rect: roundedRect(journey),
        targetRect: anchors.length === 1 ? roundedRect(anchors[0]) : null,
        portraitRect: portraits.length === 1 ? roundedRect(portraits[0]) : null,
        h4Rect: roundedRect(h4),
        protectedRects,
        anchorCount: anchors.length,
        portraitCount: portraits.length,
        tableScale: table && tableRect?.width && tableRect?.height
          ? [tableRect.width / table.clientWidth, tableRect.height / table.clientHeight].map((value) => Math.round(value * 1000) / 1000)
          : null,
      });
      if (capture.samples.length > 1600) capture.samples.splice(0, capture.samples.length - 1600);
      if (!frameId && frames < 180) frameId = requestAnimationFrame(tick);
    };
    const tick = () => {
      frameId = 0;
      frames += 1;
      read();
      if (wasMounted && frames < 180 && !frameId) frameId = requestAnimationFrame(tick);
    };
    // Observe the actual DOM transitions independently of RAF sampling. A
    // removed node can be inspected even when it vanished before the next RAF.
    const phaseAttribute = "data-public-draw-journey-phase";
    const eventAttribute = "data-public-draw-journey-event-id";
    const nodeIds = new WeakMap();
    let nextNodeId = 0;
    let mutationSequence = 0;
    const lifecycleObserver = new MutationObserver((records) => {
      const observedAtMs = Math.round(performance.now() * 10) / 10;
      const attributeAt = (node, attribute, index) => {
        const later = records.find((record, next) => next > index && record.type === "attributes"
          && record.target === node && record.attributeName === attribute);
        return later ? later.oldValue : node.getAttribute(attribute);
      };
      const append = (node, index, kind, extra = {}) => {
        const eventId = attributeAt(node, eventAttribute, index) ?? extra.oldEventId;
        if (!eventId) return;
        if (!nodeIds.has(node)) nodeIds.set(node, ++nextNodeId);
        capture.mutations.push({
          eventId, node: nodeIds.get(node), kind, observedAtMs, sequence: ++mutationSequence,
          phase: attributeAt(node, phaseAttribute, index), ...extra,
        });
        if (capture.mutations.length > 512) {
          capture.mutations.shift();
          capture.droppedMutations += 1;
        }
      };
      const journeyNodes = (node) => {
        if (!(node instanceof Element)) return [];
        return [...(node.matches(".public-draw-journey") ? [node] : []),
          ...node.querySelectorAll(".public-draw-journey")];
      };
      for (const [index, record] of records.entries()) {
        if (record.type === "attributes" && record.target instanceof Element
          && record.target.matches(".public-draw-journey")) {
          if (record.attributeName === phaseAttribute) {
            append(record.target, index, "phase", { oldPhase: record.oldValue });
          } else if (record.attributeName === eventAttribute) {
            append(record.target, index, "event", { oldEventId: record.oldValue });
          }
        } else if (record.type === "childList") {
          for (const node of record.addedNodes) for (const journey of journeyNodes(node)) append(journey, index, "added");
          for (const node of record.removedNodes) for (const journey of journeyNodes(node)) append(journey, index, "removed");
        }
      }
    });
    const observer = new MutationObserver(read);
    const start = () => {
      if (!document.documentElement) return;
      lifecycleObserver.observe(document.documentElement, {
        subtree: true, childList: true, attributes: true, attributeOldValue: true,
        attributeFilter: [phaseAttribute, eventAttribute],
      });
      observer.observe(document.documentElement, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ["style", "class", "data-public-draw-journey-phase", "data-public-draw-journey-event-id", "data-public-draw-journey-recipient-id"],
      });
      read();
    };
    if (document.documentElement) start();
    else document.addEventListener("DOMContentLoaded", start, { once: true });
  }, { privateCardIds, protectedGeometrySelector: PUBLIC_DRAW_PROTECTED_GEOMETRY_SELECTOR, positionForegroundOnPath });
}

async function publicDrawJourneySamples(page) {
  return page.evaluate(() => window.__ux3PublicDrawJourneyCapture?.samples?.slice() ?? []);
}

async function assertObservedPublicDrawJourney({ observerPage, actorPage, eventId, recipientId, amount, privateCardIds = [], expectScaledTable = false }) {
  try {
    await expect.poll(async () => {
      const samples = await publicDrawJourneySamples(observerPage);
      const matching = samples.filter((sample) => sample.eventId === eventId);
      return matching.some((sample) => sample.phase === "reveal");
    }, { timeout: 15_000, intervals: [100, 200, 400] }).toBe(true);
  } catch (error) {
    const diagnostic = await observerPage.evaluate((expectedEventId) => {
      const rect = (node) => {
        if (!(node instanceof HTMLElement)) return null;
        const bounds = node.getBoundingClientRect();
        return [bounds.left, bounds.top, bounds.right, bounds.bottom].map((value) => Math.round(value * 10) / 10);
      };
      const table = document.querySelector(".play-table");
      const matching = (selector, idAttribute) => [...(table?.querySelectorAll(selector) ?? [])]
        .filter((node) => node.getAttribute(idAttribute) === expectedEventId)
        .map((node) => ({
          eventId: node.getAttribute(idAttribute),
          phase: node.getAttribute("data-public-draw-journey-phase"),
          owner: node.getAttribute("data-public-h4-owner"),
          sequence: node.getAttribute("data-public-h4-public-sequence"),
          hidden: node.hasAttribute("hidden"),
          visible: node.isConnected && node.getClientRects().length > 0
            && getComputedStyle(node).display !== "none" && getComputedStyle(node).visibility !== "hidden",
          rect: rect(node),
        }));
      const tableRect = rect(table);
      const dockGuidance = document.querySelector(".local-player-dock .console-guidance");
      return {
        capturePresent: Boolean(window.__ux3PublicDrawJourneyCapture),
        visibilityState: document.visibilityState,
        reducedMotion: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true,
        matchingSamples: window.__ux3PublicDrawJourneyCapture?.samples?.filter((sample) => sample.eventId === expectedEventId).slice(-30) ?? [],
        mutations: window.__ux3PublicDrawJourneyCapture?.mutations?.filter((entry) =>
          entry.eventId === expectedEventId || entry.oldEventId === expectedEventId).slice(-80) ?? [],
        droppedMutations: window.__ux3PublicDrawJourneyCapture?.droppedMutations ?? 0,
        journeyMarkers: matching(".public-draw-journey[data-public-draw-journey-event-id]", "data-public-draw-journey-event-id"),
        h4Markers: matching("[data-public-h4-event-id]", "data-public-h4-event-id"),
        announcementMarkers: matching("[data-public-card-announcement-event-id]", "data-public-card-announcement-event-id"),
        table: table ? { rect: tableRect, clientWidth: table.clientWidth, clientHeight: table.clientHeight } : null,
        dockGuidance: dockGuidance ? { rect: rect(dockGuidance), visible: dockGuidance.getClientRects().length > 0 } : null,
        anchors: [...(table?.querySelectorAll("[data-player-anchor]") ?? [])].map((node) => ({
          recipientId: node.getAttribute("data-player-anchor"),
          portraitCount: node.querySelectorAll(".opponent-hero-portrait").length,
          rect: rect(node),
        })),
        activePhysicalJourneys: [...(table?.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']") ?? [])]
          .map((node) => ({ eventId: node.getAttribute("data-public-card-journey-event-id"), phase: node.getAttribute("data-public-card-journey-phase") })),
      };
    }, eventId);
    throw new Error(`Public draw first-divergence probe: ${JSON.stringify(diagnostic)}; ${error.message}`);
  }
  await expect.poll(() => observerPage.evaluate((expectedEventId) => {
    const placement = window.__ux3PublicDrawJourneyCapture?.foregroundPlacement;
    return placement?.eventId === expectedEventId ? placement.items : null;
  }, eventId), { timeout: 5_000, intervals: [50, 100, 200] }).not.toBeNull();
  const foregroundStyle = await observerPage.evaluate(() => window.__ux3PublicDrawJourneyCapture?.foregroundPlacement ?? null);
  expect(foregroundStyle?.eventId).toBe(eventId);
  try {
    await expect.poll(async () => {
      const samples = await publicDrawJourneySamples(observerPage);
      const matching = samples.filter((sample) => sample.eventId === eventId);
      return [matching.some((sample) => sample.phase === "reveal"), matching.some((sample) => sample.phase === "move"),
        matching.some((sample) => sample.phase === "absent")];
    }, { timeout: 15_000, intervals: [100, 200, 400] }).toEqual([true, true, true]);
  } catch (error) {
    const diagnostic = await observerPage.evaluate((expectedEventId) => {
      const table = document.querySelector(".play-table");
      const draw = table?.querySelector(`.public-draw-journey[data-public-draw-journey-event-id="${CSS.escape(expectedEventId)}"]`);
      return {
        matchingSamples: window.__ux3PublicDrawJourneyCapture?.samples?.filter((sample) => sample.eventId === expectedEventId).slice(-30) ?? [],
        mutations: window.__ux3PublicDrawJourneyCapture?.mutations?.filter((entry) =>
          entry.eventId === expectedEventId || entry.oldEventId === expectedEventId).slice(-80) ?? [],
        droppedMutations: window.__ux3PublicDrawJourneyCapture?.droppedMutations ?? 0,
        cancellations: window.__ux3PublicDrawJourneyCapture?.cancellations?.filter((sample) => sample.eventId === expectedEventId) ?? [],
        draw: draw ? { phase: draw.getAttribute("data-public-draw-journey-phase"), hidden: draw.hasAttribute("hidden"),
          connected: draw.isConnected, backCount: draw.querySelectorAll('[data-public-draw-back="true"]').length } : null,
        h4: table?.querySelector(`[data-public-h4-event-id="${CSS.escape(expectedEventId)}"]`)?.getAttribute("style") ?? null,
        activity: table?.querySelector("[data-public-activity-chip='true']")?.getAttribute("style") ?? null,
      };
    }, eventId);
    throw new Error(`Public draw move/absence first-divergence probe: ${JSON.stringify(diagnostic)}; ${error.message}`);
  }
  const samples = (await publicDrawJourneySamples(observerPage)).filter((sample) => sample.eventId === eventId);
  const revealed = samples.find((sample) => sample.phase === "reveal");
  const moveSamples = samples.filter((sample) => sample.phase === "move");
  const finalMove = moveSamples.at(-1);
  expect(revealed, "the observer saw the public reveal phase").toBeTruthy();
  expect(finalMove, "the observer saw the public move phase").toBeTruthy();
  expect(revealed.recipientId).toBe(recipientId);
  expect(new Set(samples.filter((sample) => sample.phase !== "absent").map((sample) => sample.mountCycle)).size)
    .toBe(1);
  expect(revealed.backCount).toBe(amount);
  expect(revealed.tableScale).toBeTruthy();
  expect(revealed.cardWidthToken.endsWith("%")).toBe(true);
  expect(revealed.cardHeightToken.endsWith("%")).toBe(true);
  expect(revealed.cardGapToken.endsWith("%")).toBe(true);
  expect(revealed.cardBacks).toHaveLength(amount);
  for (const back of revealed.cardBacks) {
    expect(back.className).toBe("concealed-card-back public-draw-journey-back");
    expect(back.ariaHidden).toBe("true");
    expect(back.borderWidth).toBe("1px");
    expect(back.borderColor).toBe("rgb(217, 220, 224)");
    expect(back.borderRadius).toBe("6px");
    expect(back.backgroundImage).toContain("card-back-bg.webp");
    expect(back.boxShadow).not.toBe("none");
    const width = back.layoutWidth;
    const height = back.layoutHeight;
    expect(width).toBeGreaterThanOrEqual(42);
    expect(width).toBeLessThanOrEqual(90);
    expect(height).toBeCloseTo(width * (156 / 108), 0);
  }
  expect(new Set(revealed.cardBacks.map((back) => JSON.stringify([
    back.borderWidth, back.borderColor, back.borderRadius, back.backgroundImage, back.boxShadow,
  ]))).size).toBe(1);
  expect(revealed.nodeCount).toBe(1);
  expect(revealed.visible).toBe(true);
  expect(revealed.ariaHidden).toBe(true);
  expect(revealed.containsPrivateCardId).toBe(false);
  expect(revealed.anchorCount).toBe(1);
  expect(revealed.portraitCount).toBe(1);
  expect(revealed.targetRect).toBeTruthy();
  expect(revealed.rect).toBeTruthy();
  expect(revealed.h4Rect).toBeTruthy();
  if (expectScaledTable) {
    expect(Math.abs(revealed.tableScale[0] - 1), "the real observer table has a measured non-unit horizontal scale").toBeGreaterThan(0.05);
    expect(Math.abs(revealed.tableScale[1] - 1), "the real observer table has a measured non-unit vertical scale").toBeGreaterThan(0.05);
    expect(revealed.layoutWidth).toBeCloseTo(amount * revealed.cardWidth + (amount - 1) * revealed.cardGap, 0);
    expect(revealed.layoutHeight).toBeCloseTo(revealed.cardHeight, 0);
  }
  expect(revealed.hasPhysicalCardMarker).toBe(false);
  expect(finalMove.hasPhysicalCardMarker).toBe(false);
  expect(finalMove.containsPrivateCardId).toBe(false);
  const [startLeft, startTop, startRight, startBottom] = revealed.rect;
  const [targetLeft, targetTop, targetRight, targetBottom] = revealed.targetRect;
  const startCenter = { x: (startLeft + startRight) / 2, y: (startTop + startBottom) / 2 };
  const targetCenter = { x: (targetLeft + targetRight) / 2, y: (targetTop + targetBottom) / 2 };
  const route = { x: targetCenter.x - startCenter.x, y: targetCenter.y - startCenter.y };
  const routeLengthSquared = route.x * route.x + route.y * route.y;
  const projected = moveSamples.map((sample) => {
    const [left, top, right, bottom] = sample.rect;
    const center = { x: (left + right) / 2, y: (top + bottom) / 2 };
    const t = ((center.x - startCenter.x) * route.x + (center.y - startCenter.y) * route.y) / routeLengthSquared;
    const nearest = { x: startCenter.x + route.x * t, y: startCenter.y + route.y * t };
    const perpendicular = Math.hypot(center.x - nearest.x, center.y - nearest.y);
    return { sample, t, perpendicular, width: right - left, height: bottom - top };
  });
  const movementEvidence = moveSamples.slice(-24).map((sample) => ({
    rect: sample.rect, targetRect: sample.targetRect, h4Rect: sample.h4Rect,
    activityRect: sample.activityRect, protectedRects: sample.protectedRects, tableScale: sample.tableScale,
  }));
  expect(moveSamples.length, `the real Draw path must be sampled throughout its MOVE; ${JSON.stringify(movementEvidence)}`).toBeGreaterThan(5);
  expect(projected.every(({ t, perpendicular }) => t >= -0.03 && t <= 1.03 && perpendicular <= 3),
    `the group follows the straight start-to-seat segment; ${JSON.stringify(movementEvidence)}`).toBe(true);
  expect(projected.every((point, index) => index === 0 || point.t + 0.03 >= projected[index - 1].t),
    "the path advances monotonically toward the measured recipient").toBe(true);
  expect(projected.every((point, index) => index === 0
    || point.width <= projected[index - 1].width + 2 && point.height <= projected[index - 1].height + 2),
  "the anonymous group shrinks monotonically while moving").toBe(true);
  expect(moveSamples.some((sample) => sample.h4Rect && rectsIntersect(sample.rect, sample.h4Rect)),
    `the real Draw path passes under its H4 copy; ${JSON.stringify(movementEvidence)}`).toBe(true);
  if (foregroundStyle.items.some(({ selector }) => selector === "activity")) {
    expect(moveSamples.some((sample) => sample.activityRect && rectsIntersect(sample.rect, sample.activityRect)),
      `the real Draw path passes under its public activity chip; ${JSON.stringify(movementEvidence)}`).toBe(true);
  }
  const revealWidth = startRight - startLeft;
  const revealHeight = startBottom - startTop;
  const [left, top, right, bottom] = finalMove.rect;
  const finalWidth = right - left;
  const finalHeight = bottom - top;
  const scaleX = finalWidth / revealWidth;
  const scaleY = finalHeight / revealHeight;
  expect(scaleX).toBeGreaterThan(0);
  expect(scaleX).toBeLessThan(1);
  expect(Math.abs(scaleX - scaleY), "both table-local axes shrink by one uniform positive scale").toBeLessThan(0.02);
  const targetWidth = targetRight - targetLeft;
  const targetHeight = targetBottom - targetTop;
  const expectedUniformScale = Math.min(1, targetWidth / revealWidth, targetHeight / revealHeight);
  expect(finalWidth).toBeCloseTo(revealWidth * expectedUniformScale, 0);
  expect(finalHeight).toBeCloseTo(revealHeight * expectedUniformScale, 0);
  const h4Crossings = moveSamples.filter((sample) => sample.h4Rect && rectsIntersect(sample.rect, sample.h4Rect));
  expect(h4Crossings.every((sample) => sample.zIndex < sample.h4ZIndex), "H4 keeps its foreground stacking above the backs").toBe(true);
  if (foregroundStyle.items.some(({ selector }) => selector === "activity")) {
    const activityCrossings = moveSamples.filter((sample) => sample.activityRect && rectsIntersect(sample.rect, sample.activityRect));
    expect(activityCrossings.length).toBeGreaterThan(0);
    expect(activityCrossings.every((sample) => sample.zIndex < sample.activityZIndex), "PAC keeps its foreground stacking above the backs").toBe(true);
  }
  expect(finalMove.transitionProperty.split(",").slice(0, 4).map((value) => value.trim()))
    .toEqual(["left", "top", "width", "height"]);
  expect(finalMove.transitionDuration.split(",").slice(0, 4).map((value) => {
    const duration = value.trim();
    return Math.round(Number.parseFloat(duration) * (duration.endsWith("ms") ? 1 : 1000));
  })).toEqual([380, 380, 380, 380]);
  expect(finalMove.transitionTimingFunction.replaceAll(" ", ""))
    .toContain("cubic-bezier(0.2,0.7,0.2,1)");
  expect(finalMove.zIndex).toBeLessThan(finalMove.h4ZIndex);
  if (foregroundStyle.items.some(({ selector }) => selector === "activity")) {
    expect(finalMove.zIndex).toBeLessThan(finalMove.activityZIndex);
  }
  const delta = Math.hypot((left + right - targetLeft - targetRight) / 2, (top + bottom - targetTop - targetBottom) / 2);
  expect(delta, `the anonymous group reaches the measured recipient seat; first-divergence geometry=${JSON.stringify({ delta, movementEvidence })}`)
    .toBeLessThan(2);
  expect(right - left).toBeLessThanOrEqual(targetRight - targetLeft + 1);
  expect(bottom - top).toBeLessThanOrEqual(targetBottom - targetTop + 1);
  const stationary = revealed.rect;
  const h4 = revealed.h4Rect;
  expect(stationary[2] <= h4[0] || stationary[0] >= h4[2] || stationary[3] <= h4[1] || stationary[1] >= h4[3], "the stationary cards do not overlap H4").toBe(true);
  for (const privateCardId of privateCardIds) {
    await expect(observerPage.locator(".game-shell")).not.toContainText(privateCardId);
  }
  await expect(observerPage.locator(`[data-public-draw-journey-event-id="${eventId}"]`)).toHaveCount(0);
  await expect(actorPage.locator(`[data-public-draw-journey-event-id="${eventId}"]`)).toHaveCount(0);
  const actorSamples = await publicDrawJourneySamples(actorPage);
  expect(actorSamples.some((sample) => sample.eventId === eventId)).toBe(false);
  await observerPage.evaluate(({ items, eventId: expectedEventId }) => {
    const table = document.querySelector(".play-table");
    for (const { selector, translate, priority } of items) {
      const element = selector === "h4"
        ? table?.querySelector(`[data-public-h4-event-id="${CSS.escape(expectedEventId)}"]`)
        : table?.querySelector("[data-public-activity-chip='true']");
      if (!(element instanceof HTMLElement)) continue;
      if (translate) element.style.setProperty("translate", translate, priority);
      else element.style.removeProperty("translate");
    }
  }, foregroundStyle);
}

async function seedNormalPlayRoom(request, playerHands, deck = []) {
  const seeded = await request.post(`${API}/__test/seed-playing-game`, {
    data: {
      phase: "play",
      turnSeat: 0,
      deck,
      players: playerHands.map((player, seat) => ({
        role: ["Lord", "Loyalist", "Rebel", "Renegade"][seat],
        hero: ["cao-cao", "liu-bei", "sun-quan", "simayi"][seat],
        hp: 4,
        maxHp: 4,
        hand: [],
        ...player,
      })),
    },
  });
  expect(seeded.ok()).toBeTruthy();
  return seeded.json();
}

async function openPlayer(page, room, index, { trace = true, viewport = { width: 440, height: 894 } } = {}) {
  const player = room.players[index];
  await page.setViewportSize(viewport);
  await page.addInitScript(({ code, token, name, trace, viewport }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
    if (!trace) {
      sessionStorage.removeItem("wtk.game-ux-trace.active.v2");
      sessionStorage.removeItem("wtk.game-ux-trace.document.v2");
      return;
    }
    sessionStorage.setItem("wtk.game-ux-trace.active.v2", "true");
    sessionStorage.setItem("wtk.game-ux-trace.document.v2", JSON.stringify({
      schema: "wtk-game-ux-trace", version: 2, startedAt: new Date().toISOString(),
      traceId: "ux3-hotfix-public-journey", environment: {
        buildSha: "browser-smoke", userAgent: navigator.userAgent,
        viewport: { ...viewport, devicePixelRatio: 1 }, visualViewport: null, reducedMotion: false,
      }, activeSession: null, droppedEntryCount: 0, entries: [], lifecycleEntries: [],
    }));
  }, { code: room.code, token: player.token, name: player.name, trace, viewport });
  await page.goto(`${API}/`);
  await expect(page.locator(".game-shell")).toBeVisible();
  await expect(page.locator(".game-shell")).toHaveAttribute("data-current-action-actor-id", room.players[0].id);
  await expect(page.locator(`.local-player-dock[data-player-anchor="${player.id}"]`)).toBeVisible();
  if (!trace) {
    // The app resumes its per-page trace on mount; keep trace persistence disabled for this viewer's gameplay assertions.
    const traceStorage = await page.evaluate(() => {
      const traceKeys = new Set([
        "wtk.game-ux-trace.active.v2",
        "wtk.game-ux-trace.document.v2",
        "wtk.attack-dodge-ux-trace.document.v1",
      ]);
      const storage = window.sessionStorage;
      const originalSetItem = Storage.prototype.setItem;
      for (const key of traceKeys) storage.removeItem(key);
      Storage.prototype.setItem = function setItem(key, value) {
        if (this === storage && traceKeys.has(key)) return;
        originalSetItem.call(this, key, value);
      };
      return {
        active: storage.getItem("wtk.game-ux-trace.active.v2"),
        document: storage.getItem("wtk.game-ux-trace.document.v2"),
      };
    });
    expect(traceStorage).toEqual({ active: null, document: null });
  }
  return player;
}

function watchRendererFailures(page) {
  const failures = { pageErrors: 0, pageErrorDetails: [], boundaryErrors: 0, boundaryDetails: [], pendingBoundaryDetails: [],
    callsiteObserver: "not-attached", caughtRenderCallsites: [] };
  rendererFailuresByPage.set(page, failures);
  page.on("pageerror", (error) => {
    failures.pageErrors += 1;
    if (failures.pageErrorDetails.length < 3) {
      const safeMessage = String(error?.message ?? "unknown page error")
        .replace(/https?:\/\/\S+/g, "[redacted-url]")
        .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[redacted-token]")
        .slice(0, 240);
      failures.pageErrorDetails.push({ name: String(error?.name ?? "Error").slice(0, 80), message: safeMessage });
    }
  });
  page.on("console", (message) => {
    if (message.type() !== "error" || !message.text().includes("[GameRoom render failure]")) return;
    failures.boundaryErrors += 1;
    const diagnostic = message.args()[1];
    if (!diagnostic || failures.boundaryDetails.length >= 3) return;
    failures.pendingBoundaryDetails.push(diagnostic.jsonValue().then((value) => {
      if (!value || typeof value !== "object") return;
      failures.boundaryDetails.push({
        category: value.category === "react-render" ? value.category : null,
        errorName: typeof value.errorName === "string" ? value.errorName.slice(0, 48) : null,
        property: typeof value.property === "string" && SAFE_RENDER_PROPERTIES.has(value.property) ? value.property : null,
        fingerprint: typeof value.fingerprint === "string" && /^[a-f0-9]{8}$/.test(value.fingerprint) ? value.fingerprint : null,
        phase: typeof value.phase === "string" && /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/.test(value.phase) ? value.phase : null,
        status: typeof value.status === "string" && /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/.test(value.status) ? value.status : null,
        currentActionKind: typeof value.currentActionKind === "string" && /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/.test(value.currentActionKind) ? value.currentActionKind : null,
        requirement: typeof value.requirement === "string" && /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/.test(value.requirement) ? value.requirement : null,
        revisionFingerprint: typeof value.revisionFingerprint === "string" && /^[a-f0-9]{8}$/.test(value.revisionFingerprint) ? value.revisionFingerprint : null,
        viewerSeat: Number.isInteger(value.viewerSeat) && value.viewerSeat >= 0 && value.viewerSeat <= 7 ? value.viewerSeat : null,
        buildSha: typeof value.buildSha === "string" && /^[a-f0-9]{7,40}$/i.test(value.buildSha) ? value.buildSha : null,
        components: Array.isArray(value.components) ? value.components.slice(0, 12)
          .filter((entry) => typeof entry === "string" && /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(entry)) : [],
      });
    }).catch(() => {}));
  });
  return failures;
}

async function assertNoRendererFailure(page, failures) {
  await Promise.all(failures.pendingBoundaryDetails);
  await expect(page.getByText("GAME SCREEN ERROR", { exact: true })).toHaveCount(0);
  expect(failures.pageErrors, JSON.stringify(failures.pageErrorDetails)).toBe(0);
  expect(failures.boundaryErrors, JSON.stringify(failures.boundaryDetails)).toBe(0);
  const lifecycleFailure = await page.evaluate(() => {
    try {
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return Boolean(trace?.lifecycleEntries?.some((entry) => entry.stage === "game-room-render-failure"));
    } catch {
      return true;
    }
  });
  expect(lifecycleFailure).toBe(false);
}

async function installPrivateResultSeenWriteTracker(page) {
  await page.evaluate(() => {
    const prefix = `${encodeURIComponent("wtk:private-acquisition-result:v1")}:`;
    const storage = window.sessionStorage;
    const originalSetItem = Storage.prototype.setItem;
    window.__ux3PrivateResultSeenWrites = [];
    const trackedSetItem = function (key, value) {
      if (this === storage && typeof key === "string" && key.startsWith(prefix)) {
        window.__ux3PrivateResultSeenWrites.push(key);
      }
      return originalSetItem.call(this, key, value);
    };
    Storage.prototype.setItem = trackedSetItem;
    window.__ux3RestorePrivateResultSeenWriteTracker = () => {
      if (Storage.prototype.setItem === trackedSetItem) Storage.prototype.setItem = originalSetItem;
      delete window.__ux3RestorePrivateResultSeenWriteTracker;
    };
  });
}

async function restorePrivateResultSeenWriteTracker(page) {
  await page.evaluate(() => window.__ux3RestorePrivateResultSeenWriteTracker?.()).catch(() => {});
}

async function expectRevealClockStarted(page, journey, eventId) {
  try {
    await expect(journey).toHaveAttribute("data-public-card-journey-reveal-started-at", /.+/, { timeout: 15_000 });
  } catch (error) {
    const snapshot = await page.evaluate((expectedEventId) => {
      const table = document.querySelector(".play-table");
      const card = [...(table?.querySelectorAll(".public-card-journey-card[data-public-card-journey-event-id]") ?? [])]
        .find((element) => element.getAttribute("data-public-card-journey-event-id") === expectedEventId);
      const copies = [...document.querySelectorAll("[data-public-card-announcement-event-id]")]
        .filter((element) => element.getAttribute("data-public-card-announcement-event-id") === expectedEventId);
      const rect = (element) => {
        if (!(element instanceof HTMLElement)) return null;
        const bounds = element.getBoundingClientRect();
        return [bounds.left, bounds.top, bounds.right, bounds.bottom].map((value) => Math.round(value * 2) / 2);
      };
      return {
        provider: { status: table?.getAttribute("data-public-stage-layout-status") ?? null,
          phase: table?.getAttribute("data-public-stage-layout-phase") ?? null },
        journey: card ? { phase: card.getAttribute("data-public-card-journey-phase"),
          size: card.getAttribute("data-public-card-journey-size"), readiness: card.getAttribute("data-public-card-reveal-readiness"),
          clockStarted: Boolean(card.getAttribute("data-public-card-journey-reveal-started-at")), rect: rect(card) } : null,
        h4: copies.map((copy) => ({ owner: copy.getAttribute("data-public-h4-owner"),
          delivery: copy.getAttribute("data-public-card-announcement-delivery"),
          visible: getComputedStyle(copy).visibility !== "hidden" && getComputedStyle(copy).display !== "none"
            && Number(getComputedStyle(copy).opacity) > 0, rect: rect(copy) })),
      };
    }, eventId);
    throw new Error(`Reveal clock did not start: ${JSON.stringify(snapshot)}; ${error.message}`);
  }
}

async function captureLiveRevealGeometry(page, eventId, cardId) {
  let sample = null;
  try {
    await expect.poll(async () => {
      sample = await page.evaluate(({ eventId, cardId }) => {
        const table = document.querySelector(".play-table");
        const card = [...(table?.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']") ?? [])]
          .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId
            && element.getAttribute("data-public-card-journey-card-id") === cardId);
        if (!table || !card) return null;
        const face = card.querySelector(".played-card");
        const tableRect = table.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        const style = getComputedStyle(card);
        const faceStyle = face ? getComputedStyle(face) : null;
        const faceRect = face?.getBoundingClientRect();
        const scaleX = tableRect.width / table.offsetWidth;
        const scaleY = tableRect.height / table.offsetHeight;
        const identity = table.getAttribute("data-public-stage-layout-identity");
        const primaryIdentity = card.getAttribute("data-public-stage-layout-identity");
        const visible = style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0
          && cardRect.width > 0 && cardRect.height > 0 && face && faceStyle?.display !== "none"
          && faceStyle?.visibility !== "hidden" && Number(faceStyle?.opacity) > 0
          && faceRect.width > 0 && faceRect.height > 0;
        const round = (value) => Math.round(value * 2) / 2;
        return {
          eventId: card.getAttribute("data-public-card-journey-event-id"),
          cardId: card.getAttribute("data-public-card-journey-card-id"),
          phase: card.getAttribute("data-public-card-journey-phase"),
          clockStarted: Boolean(card.getAttribute("data-public-card-journey-reveal-started-at")),
          identity, primaryIdentity, visible,
          tableScale: { x: scaleX, y: scaleY },
          clientRect: [cardRect.left, cardRect.top, cardRect.right, cardRect.bottom].map(round),
          localRect: [(cardRect.left - tableRect.left) / scaleX - table.clientLeft,
            (cardRect.top - tableRect.top) / scaleY - table.clientTop,
            (cardRect.right - tableRect.left) / scaleX - table.clientLeft,
            (cardRect.bottom - tableRect.top) / scaleY - table.clientTop].map(round),
          css: { left: Number.parseFloat(style.left), top: Number.parseFloat(style.top),
            width: Number.parseFloat(style.width), height: Number.parseFloat(style.height) },
        };
      }, { eventId, cardId });
      return Boolean(sample?.phase === "reveal" && sample.clockStarted && sample.visible
        && sample.identity && sample.identity === sample.primaryIdentity);
    }, { timeout: 15_000, intervals: [50, 100, 250, 500], message: "Capture the visible first-paint geometry in its live shared generation" })
      .toBe(true);
    return sample;
  } catch (error) {
    throw new Error(`No live first-paint geometry was captured: ${JSON.stringify(sample)}; ${error.message}`);
  }
}

async function persistedFirstPaintTrace(page, eventId) {
  let trace = null;
  try {
    await expect.poll(async () => {
      trace = await page.evaluate((expectedEventId) => {
        const entries = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null")?.entries ?? [];
        return entries.findLast((entry) => entry.stage === "public-stage-reveal-first-paint"
          && entry.data?.eventId === expectedEventId && entry.data?.reason === "paint-enabled-clock-started")?.data ?? null;
      }, eventId);
      return Boolean(trace);
    }, { message: "Wait for the exact first-paint entry to reach sessionStorage" }).toBe(true);
  } catch (error) {
    throw new Error(`First-paint trace was not persisted for the committed event: ${JSON.stringify({ found: Boolean(trace) })}; ${error.message}`);
  }
  return trace;
}

async function installAttackRevealProofProbe(page) {
  await page.evaluate(() => {
    const samples = [];
    const firstFullSizeRevealByEvent = {};
    const capture = () => {
      for (const h4 of document.querySelectorAll("[data-public-h4-event-id]")) {
        const eventId = h4.getAttribute("data-public-h4-event-id");
        if (!eventId) continue;
        const journey = [...document.querySelectorAll(".public-card-journey-card[data-public-card-journey-event-id]")]
          .find((candidate) => candidate.getAttribute("data-public-card-journey-event-id") === eventId);
        if (!journey) continue;
        const h4Rect = h4.getBoundingClientRect();
        let h4Painted = h4.isConnected && h4.getClientRects().length > 0
          && h4Rect.width > 0 && h4Rect.height > 0;
        for (let current = h4; h4Painted && current instanceof HTMLElement; current = current.parentElement) {
          const style = getComputedStyle(current);
          h4Painted = style.display !== "none" && style.visibility !== "hidden" && style.visibility !== "collapse"
            && Number(style.opacity) > 0 && style.contentVisibility !== "hidden";
        }
        const cardRect = journey.getBoundingClientRect();
        const sample = {
          eventId,
          phase: journey.getAttribute("data-public-card-journey-phase"),
          size: journey.getAttribute("data-public-card-journey-size"),
          readiness: journey.getAttribute("data-public-card-reveal-readiness"),
          revealStarted: Boolean(journey.getAttribute("data-public-card-journey-reveal-started-at")),
          width: Math.round(cardRect.width * 10) / 10,
          height: Math.round(cardRect.height * 10) / 10,
          h4EventId: h4.getAttribute("data-public-card-announcement-event-id"),
          h4Owner: h4.getAttribute("data-public-h4-owner"),
          h4Delivery: h4.getAttribute("data-public-card-announcement-delivery"),
          h4Painted,
        };
        if (!firstFullSizeRevealByEvent[eventId] && sample.phase === "reveal" && sample.size === "reveal"
          && sample.readiness === "ready" && sample.revealStarted
          && Math.abs(sample.width - 90) < 1 && Math.abs(sample.height - 135) < 1
          && sample.h4EventId === eventId && sample.h4Owner === "PublicCardDisplay"
          && sample.h4Delivery === "VISIBLE" && sample.h4Painted) {
          firstFullSizeRevealByEvent[eventId] = sample;
          const eventIds = Object.keys(firstFullSizeRevealByEvent);
          if (eventIds.length > 16) delete firstFullSizeRevealByEvent[eventIds[0]];
        }
        const serialized = JSON.stringify(sample);
        if (samples.at(-1) !== serialized) samples.push(serialized);
        if (samples.length > 96) samples.shift();
      }
    };
    const observer = new MutationObserver(capture);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: [
      "data-public-card-journey-phase", "data-public-card-journey-size", "data-public-card-reveal-readiness",
      "data-public-card-journey-reveal-started-at", "data-public-card-announcement-delivery",
      "data-public-card-announcement-event-id", "data-public-h4-event-id", "data-public-h4-owner",
    ] });
    capture();
    let active = true;
    let frame = 0;
    const recordFrame = () => {
      capture();
      if (active) frame = window.requestAnimationFrame(recordFrame);
    };
    frame = window.requestAnimationFrame(recordFrame);
    window.__ux3AttackRevealProof = { samples, firstFullSizeRevealByEvent, capture, stop: () => {
      active = false;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    } };
  });
}

async function assertFirstFullSizeAttackReveal(page, eventId) {
  let proof = null;
  try {
    await expect.poll(async () => {
      proof = await page.evaluate((expectedEventId) => {
        window.__ux3AttackRevealProof?.capture?.();
        const probe = window.__ux3AttackRevealProof;
        const journey = [...document.querySelectorAll(".public-card-journey-card[data-public-card-journey-event-id]")]
          .find((candidate) => candidate.getAttribute("data-public-card-journey-event-id") === expectedEventId);
        const h4 = [...document.querySelectorAll("[data-public-h4-event-id]")]
          .find((candidate) => candidate.getAttribute("data-public-h4-event-id") === expectedEventId);
        return {
          installed: Boolean(probe),
          firstReveal: probe?.firstFullSizeRevealByEvent?.[expectedEventId] ?? null,
          matchingSamples: (probe?.samples ?? []).map((sample) => JSON.parse(sample))
            .filter((sample) => sample.eventId === expectedEventId).slice(-8),
          currentJourney: journey ? { phase: journey.getAttribute("data-public-card-journey-phase"),
            size: journey.getAttribute("data-public-card-journey-size"),
            readiness: journey.getAttribute("data-public-card-reveal-readiness"),
            revealStarted: journey.getAttribute("data-public-card-journey-reveal-started-at") } : null,
          currentH4: h4 ? { owner: h4.getAttribute("data-public-h4-owner"),
            delivery: h4.getAttribute("data-public-card-announcement-delivery") } : null,
        };
      }, eventId);
      return Boolean(proof?.firstReveal);
    }, { timeout: 20_000, intervals: [50, 100, 250, 500] }).toBe(true);
  } catch (error) {
    throw new Error(`The real actor/responder centre reveal was not observed for event ${eventId}: ${JSON.stringify(proof)}; ${error.message}`);
  }
}

async function startPacSafeReflowCapture(page, { eventId, cardId, viewerId }) {
  return page.evaluate(({ eventId, cardId, viewerId }) => {
    const table = document.querySelector(".play-table");
    const pac = table?.querySelector("[data-public-activity-chip='true']");
    if (!table || !pac) throw new Error("PAC safe-reflow capture requires the existing table and PAC");
    const initialPrimary = [...table.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']")]
      .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId
        && element.getAttribute("data-public-card-journey-card-id") === cardId);
    if (!initialPrimary) throw new Error("PAC safe-reflow capture requires the matching committed primary card");
    const rect = (element) => {
      if (!element) return null;
      const bounds = element.getBoundingClientRect();
      const round = (value) => Math.round(value * 100) / 100;
      return { left: round(bounds.left), top: round(bounds.top), right: round(bounds.right), bottom: round(bounds.bottom),
        width: round(bounds.width), height: round(bounds.height) };
    };
    const generation = (identity) => {
      if (!identity) return null;
      try {
        const parts = JSON.parse(identity);
        const value = Array.isArray(parts) ? parts[parts.length - 1] : null;
        return Number.isSafeInteger(value) ? value : null;
      } catch {
        return null;
      }
    };
    const snapshot = () => {
      const primary = [...table.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']")]
        .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId
          && element.getAttribute("data-public-card-journey-card-id") === cardId);
      const display = primary?.closest(".public-card-display");
      const announcements = [...table.querySelectorAll("[data-public-card-announcement='true']")]
        .filter((element) => element.getAttribute("data-public-card-announcement-event-id") === eventId);
      const h4 = announcements.length === 1 ? announcements[0] : null;
      const consoleGuidance = document.querySelector(".local-player-dock .console-guidance");
      const pacRect = rect(pac);
      const tableRect = rect(table);
      const consoleRect = rect(consoleGuidance);
      const scaleX = tableRect && table.offsetWidth ? tableRect.width / table.offsetWidth : null;
      const scaleY = tableRect && table.offsetHeight ? tableRect.height / table.offsetHeight : null;
      const localRect = pacRect && tableRect && scaleX && scaleY ? {
        left: (pacRect.left - tableRect.left) / scaleX - table.clientLeft,
        top: (pacRect.top - tableRect.top) / scaleY - table.clientTop,
      } : null;
      const pacStyle = getComputedStyle(pac);
      const h4Style = h4 ? getComputedStyle(h4) : null;
      const tableIdentity = table.getAttribute("data-public-stage-layout-identity");
      const primaryIdentity = primary?.getAttribute("data-public-stage-layout-identity") ?? null;
      const pacIdentity = pac.getAttribute("data-public-stage-layout-identity");
      return {
        pacLayout: pac.getAttribute("data-public-activity-layout"),
        pacIdentityPresent: Boolean(pacIdentity), pacIdentityAbsent: pacIdentity === null,
        pacIdentityMatchesTable: Boolean(pacIdentity && pacIdentity === tableIdentity),
        pacGeneration: generation(pacIdentity),
        pacVisible: pacStyle.display !== "none" && pacStyle.visibility !== "hidden"
          && Number(pacStyle.opacity) > 0 && pacRect?.width > 0 && pacRect?.height > 0,
        pacSameNode: pac === window.__ux3PacRetainedNode, pacRect, localRect,
        styled: { left: Number.parseFloat(pac.style.left), top: Number.parseFloat(pac.style.top) },
        pacTransition: { property: pacStyle.transitionProperty, duration: pacStyle.transitionDuration, delay: pacStyle.transitionDelay },
        tableStatus: table.getAttribute("data-public-stage-layout-status"),
        tablePhase: table.getAttribute("data-public-stage-layout-phase"), tableGeneration: generation(tableIdentity),
        primaryFound: Boolean(primary), primaryMatchesExpected: Boolean(primary),
        primaryPhase: primary?.getAttribute("data-public-card-journey-phase") ?? null,
        primaryGeneration: generation(primaryIdentity), primaryRect: rect(primary),
        tablePrimaryIdentityMatches: Boolean(tableIdentity && tableIdentity === primaryIdentity),
        tableScopeMatchesDisplayRoot: Boolean(table.dataset.publicStageLayoutScope
          && table.dataset.publicStageLayoutScope === display?.getAttribute("data-public-card-root-event-id")),
        viewerMatches: display?.getAttribute("data-public-card-viewer-id") === viewerId
          && display?.getAttribute("data-public-card-layout-viewer-id") === viewerId,
        h4Count: announcements.length,
        h4EventMatches: h4?.getAttribute("data-public-card-announcement-event-id") === eventId,
        h4Visible: Boolean(h4 && h4Style && h4Style.display !== "none" && h4Style.visibility !== "hidden"
          && Number(h4Style.opacity) > 0 && rect(h4)?.width > 0 && rect(h4)?.height > 0),
        h4Rect: rect(h4), tableRect, consoleRect,
      };
    };
    const samples = [];
    let previous = "";
    const capture = () => {
      const sample = snapshot();
      if (sample.pacLayout !== "shared-safe-reflow") return null;
      const serialized = JSON.stringify(sample);
      if (serialized !== previous) {
        previous = serialized;
        samples.push(sample);
        if (samples.length > 6) samples.shift();
      }
      return sample;
    };
    const observer = new MutationObserver(capture);
    observer.observe(pac, { attributes: true, attributeFilter: ["data-public-activity-layout", "data-public-stage-layout-identity"] });
    observer.observe(table, { attributes: true, attributeFilter: ["data-public-stage-layout-identity", "data-public-stage-layout-phase", "data-public-stage-layout-status"] });
    observer.observe(initialPrimary, { attributes: true, attributeFilter: ["data-public-stage-layout-identity", "data-public-card-journey-phase"] });
    if (initialPrimary.parentElement) observer.observe(initialPrimary.parentElement, { childList: true });
    window.__ux3PacSafeReflowCapture = { samples, sample: capture, stop: () => observer.disconnect() };
    capture();
  }, { eventId, cardId, viewerId });
}

async function assertScaledRetainedPacReflow(page, { eventId, publicCardId, viewerId, consoleOffset = -14, expectTrace = true }) {
  const pac = page.locator(".play-table [data-public-activity-chip='true']");
  const consoleGuidance = page.locator(".local-player-dock .console-guidance");
  const originalConsoleTransform = await consoleGuidance.evaluate((element) => element.style.transform);
  await expect(pac).toBeVisible();
  expect(await pac.getAttribute("data-public-activity-kind")).not.toBe("turn");
  await expect(pac).toHaveAttribute("data-public-activity-layout", /^shared-/);
  await pac.evaluate((chip) => { window.__ux3PacRetainedNode = chip; });
  await expect.poll(() => page.locator(".play-table").getAttribute("data-public-stage-layout-phase"),
    { timeout: 15_000 }).toBe("parked");
  const tableGeometry = await page.evaluate(async (expectedEventId) => {
    const table = document.querySelector(".play-table");
    const consoleGuidance = document.querySelector(".local-player-dock .console-guidance");
    if (!(table instanceof HTMLElement) || !(consoleGuidance instanceof HTMLElement)) throw new Error("PAC reflow anchors are missing");
    const primary = [...table.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']")]
      .find((element) => element.getAttribute("data-public-card-journey-event-id") === expectedEventId);
    if (!(primary instanceof HTMLElement) || primary.dataset.publicCardJourneyPhase !== "parked") {
      throw new Error("PAC retained reflow requires the actual parked primary event");
    }
    table.style.transformOrigin = "top left";
    table.style.transform = "translate(6px, 4px) scale(0.98)";
    window.dispatchEvent(new Event("resize"));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const bounds = table.getBoundingClientRect();
    return { left: bounds.left, top: bounds.top, scaleX: bounds.width / table.offsetWidth, scaleY: bounds.height / table.offsetHeight };
  }, eventId);
  expect(tableGeometry.left).not.toBe(0);
  expect(tableGeometry.top).not.toBe(0);
  expect(tableGeometry.scaleX).not.toBeCloseTo(1, 2);
  expect(tableGeometry.scaleY).not.toBeCloseTo(1, 2);
  let sharedGeneration = null;
  try {
    await expect.poll(async () => {
      sharedGeneration = await page.evaluate((expectedEventId) => {
    const table = document.querySelector(".play-table");
    const primary = [...(table?.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']") ?? [])]
      .find((element) => element.getAttribute("data-public-card-journey-event-id") === expectedEventId);
        const pac = table?.querySelector("[data-public-activity-chip='true']");
        const tableIdentity = table?.getAttribute("data-public-stage-layout-identity");
        const primaryIdentity = primary?.getAttribute("data-public-stage-layout-identity");
        const pacIdentity = pac?.getAttribute("data-public-stage-layout-identity");
        return { status: table?.getAttribute("data-public-stage-layout-status"),
          phase: table?.getAttribute("data-public-stage-layout-phase"), tableIdentity, primaryIdentity, pacIdentity,
          primaryEvent: primary?.getAttribute("data-public-card-journey-event-id"),
          primaryPhase: primary?.getAttribute("data-public-card-journey-phase"),
          pacLayout: pac?.getAttribute("data-public-activity-layout"),
          displayRoot: table?.querySelector(".public-card-display")?.getAttribute("data-public-card-root-event-id"),
          layoutViewerId: table?.querySelector(".public-card-display")?.getAttribute("data-public-card-layout-viewer-id"),
          coherentGeneration: Boolean(tableIdentity && tableIdentity === primaryIdentity && tableIdentity === pacIdentity) };
      }, eventId);
      return sharedGeneration?.status === "shared-parked" && sharedGeneration.phase === "parked"
        && sharedGeneration.coherentGeneration;
    }, { timeout: 15_000 }).toBe(true);
  } catch (error) {
    throw new Error(`PAC retained-layout generation did not settle coherently: ${JSON.stringify(sharedGeneration)}; ${error.message}`);
  }
  await expect(pac).toHaveAttribute("data-public-activity-layout", "shared-parked");
  await startPacSafeReflowCapture(page, { eventId, cardId: publicCardId, viewerId });
  const reflowSamples = [];
  let reflowSample = null;
  let trace = null;
  let geometry = null;
  try {
    await consoleGuidance.evaluate((consoleElement, offset) => {
      consoleElement.style.transform = `translateY(${offset}px)`;
    }, consoleOffset);
    try {
      await expect.poll(async () => {
        const capture = await page.evaluate(() => {
          const observer = window.__ux3PacSafeReflowCapture;
          const current = observer?.sample?.() ?? null;
          return { latest: current ?? observer?.samples.at(-1) ?? null, samples: observer?.samples ?? [] };
        });
        reflowSample = capture.latest;
        reflowSamples.splice(0, reflowSamples.length, ...capture.samples);
        return reflowSample;
      }, { timeout: 10_000, intervals: [50, 100, 250, 500],
        message: "Capture one atomic safe-reflow sample with no shared PAC identity" }).toMatchObject({
        pacLayout: "shared-safe-reflow",
        pacIdentityPresent: false,
        pacIdentityAbsent: true,
        pacIdentityMatchesTable: false,
        pacGeneration: null,
        pacVisible: true,
        pacSameNode: true,
        primaryMatchesExpected: true,
        primaryPhase: "parked",
        primaryGeneration: expect.any(Number),
        tablePhase: "parked",
        tableGeneration: expect.any(Number),
        tablePrimaryIdentityMatches: true,
        tableScopeMatchesDisplayRoot: true,
        viewerMatches: true,
        h4Count: 1,
        h4EventMatches: true,
        h4Visible: true,
      });
    } catch (error) {
      throw new Error(`PAC safe-reflow failed its atomic identity/sample predicate: ${JSON.stringify(reflowSamples)}; ${error.message}`);
    }
    if (expectTrace) {
      let tracePair = null;
      try {
        await expect.poll(async () => {
          tracePair = await page.evaluate((expected) => {
            const traceDocument = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
            const trace = traceDocument?.entries?.findLast((entry) => entry.stage === "public-activity-shared-transition"
              && entry.data?.reason === "same-scene-safe-reflow" && entry.data?.eventId === expected.eventId)?.data ?? null;
            const capture = window.__ux3PacSafeReflowCapture;
            const current = capture?.sample?.() ?? null;
            const samples = capture?.samples ?? [];
            const rect = trace?.rect;
            const traceRectFinite = Boolean(rect && [rect.left, rect.top, rect.right, rect.bottom].every(Number.isFinite));
            const candidateSamples = current ? [current] : samples;
            const comparisons = candidateSamples.map((sample) => {
              const deltas = traceRectFinite && sample.pacRect ? Object.fromEntries(
                ["left", "top", "right", "bottom"].map((edge) => [edge, Math.abs(rect[edge] - sample.pacRect[edge])]),
              ) : null;
              return { sample, deltas, edgesMatch: Boolean(deltas && Object.values(deltas).every((delta) => delta < 2)) };
            });
            const validSample = (sample) => sample?.pacLayout === "shared-safe-reflow" && sample.pacIdentityAbsent
              && sample.pacVisible && sample.pacSameNode && sample.primaryMatchesExpected
              && sample.primaryPhase === "parked" && sample.tablePhase === "parked"
              && sample.tablePrimaryIdentityMatches && sample.tableScopeMatchesDisplayRoot && sample.viewerMatches
              && sample.h4Count === 1 && sample.h4EventMatches && sample.h4Visible;
            const aligned = comparisons.find((comparison) => comparison.edgesMatch && validSample(comparison.sample)) ?? null;
            const validTrace = trace?.reason === "same-scene-safe-reflow" && trace.eventId === expected.eventId
              && trace.publicCardId === expected.cardId && trace.viewerId === expected.viewerId;
            return { trace, sample: aligned?.sample ?? current ?? samples.at(-1) ?? null,
              comparisons: comparisons.map(({ sample, deltas, edgesMatch }) => ({
                pacLayout: sample.pacLayout, tableGeneration: sample.tableGeneration,
                primaryGeneration: sample.primaryGeneration, pacRect: sample.pacRect, pacTransition: sample.pacTransition,
                pacIdentityAbsent: sample.pacIdentityAbsent, pacVisible: sample.pacVisible, pacSameNode: sample.pacSameNode,
                primaryPhase: sample.primaryPhase, primaryMatchesExpected: sample.primaryMatchesExpected,
                tablePhase: sample.tablePhase, tablePrimaryIdentityMatches: sample.tablePrimaryIdentityMatches,
                tableScopeMatchesDisplayRoot: sample.tableScopeMatchesDisplayRoot, viewerMatches: sample.viewerMatches,
                h4Count: sample.h4Count, h4EventMatches: sample.h4EventMatches, h4Visible: sample.h4Visible,
                deltas, edgesMatch,
              })),
              matches: Boolean(validTrace && traceRectFinite && aligned && validSample(aligned.sample)) };
          }, { eventId, cardId: publicCardId, viewerId });
          if (tracePair?.sample) {
            reflowSample = tracePair.sample;
            reflowSamples.splice(0, reflowSamples.length, ...tracePair.comparisons.map(({ pacRect, tableGeneration, primaryGeneration }) => ({
              pacRect, tableGeneration, primaryGeneration,
            })));
          }
          return tracePair?.matches === true;
        }, { timeout: 5_000, intervals: [50, 100, 250, 500], message: "Same-event PAC trace and safe-reflow DOM geometry agree" }).toBe(true);
        trace = tracePair.trace;
      } catch (error) {
        throw new Error(`PAC safe-reflow trace/DOM evidence did not converge: ${JSON.stringify(tracePair)}; ${error.message}`);
      }
    } else {
      expect(await page.evaluate(() => sessionStorage.getItem("wtk.game-ux-trace.document.v2"))).toBeNull();
    }
    geometry = {
      sameNode: reflowSample.pacSameNode,
      client: reflowSample.pacRect,
      local: reflowSample.localRect,
      styled: reflowSample.styled,
    };
    expect(geometry.sameNode, JSON.stringify(geometry)).toBe(true);
    expect(Math.abs(geometry.client.bottom - reflowSample.consoleRect.top)).toBeLessThan(2);
    if (expectTrace) expect(trace?.rect).toMatchObject({ left: expect.any(Number), top: expect.any(Number), right: expect.any(Number), bottom: expect.any(Number) });
    expect(Math.abs(geometry.local.left - geometry.styled.left)).toBeLessThan(2);
    expect(Math.abs(geometry.local.top - geometry.styled.top)).toBeLessThan(2);
  } finally {
    await page.evaluate(() => {
      window.__ux3PacSafeReflowCapture?.stop();
      delete window.__ux3PacSafeReflowCapture;
    });
    await consoleGuidance.evaluate((element, transform) => { element.style.transform = transform; }, originalConsoleTransform);
  }
  await expect(pac).toHaveAttribute("data-public-activity-layout", "shared-parked", { timeout: 10_000 });
  await assertCurrentPacGeneration(page, { eventId, cardId: publicCardId, phase: "parked", viewerId });
  return { tableGeometry, geometry, trace, reflowSample };
}

async function assertCurrentPacGeneration(page, { eventId, cardId, phase, viewerId }) {
  const transitions = [];
  let previous = "";
  try {
    await expect.poll(async () => {
      const sample = await page.evaluate(({ eventId, cardId, phase, viewerId }) => {
        const table = document.querySelector(".play-table");
        const primary = [...(table?.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']") ?? [])]
          .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId
            && element.getAttribute("data-public-card-journey-card-id") === cardId);
        const display = primary?.closest(".public-card-display");
        const pac = table?.querySelector("[data-public-activity-chip='true']");
        const rect = pac?.getBoundingClientRect();
        const style = pac ? getComputedStyle(pac) : null;
        const pacVisible = Boolean(pac && rect && style && style.display !== "none" && style.visibility !== "hidden"
          && Number(style.opacity) > 0 && rect.width > 0 && rect.height > 0);
        const tableIdentity = table?.getAttribute("data-public-stage-layout-identity") ?? null;
        const primaryIdentity = primary?.getAttribute("data-public-stage-layout-identity") ?? null;
        const pacIdentity = pac?.getAttribute("data-public-stage-layout-identity") ?? null;
        const currentViewerId = display?.getAttribute("data-public-card-viewer-id") ?? null;
        const layoutViewerId = display?.getAttribute("data-public-card-layout-viewer-id") ?? null;
        const scopeId = display?.getAttribute("data-public-card-root-event-id") ?? null;
        const tableScope = table?.getAttribute("data-public-stage-layout-scope") ?? null;
        return {
          table: { scopeId: tableScope, status: table?.getAttribute("data-public-stage-layout-status") ?? null,
            phase: table?.getAttribute("data-public-stage-layout-phase") ?? null, identity: tableIdentity },
          primary: { scopeId, viewerId: currentViewerId, layoutViewerId,
            eventId: primary?.getAttribute("data-public-card-journey-event-id") ?? null,
            cardId: primary?.getAttribute("data-public-card-journey-card-id") ?? null,
            phase: primary?.getAttribute("data-public-card-journey-phase") ?? null, identity: primaryIdentity },
          pac: { layout: pac?.getAttribute("data-public-activity-layout") ?? null,
            identity: pacIdentity, visible: pacVisible },
          coherent: Boolean(tableIdentity && tableIdentity === primaryIdentity && tableIdentity === pacIdentity
            && tableScope && tableScope === scopeId
            && primary?.getAttribute("data-public-card-journey-event-id") === eventId
            && primary?.getAttribute("data-public-card-journey-card-id") === cardId
            && primary?.getAttribute("data-public-card-journey-phase") === phase
            && table?.getAttribute("data-public-stage-layout-phase") === phase
            && table?.getAttribute("data-public-stage-layout-status") === `shared-${phase}`
            && pac?.getAttribute("data-public-activity-layout") === `shared-${phase}`
            && currentViewerId === viewerId && layoutViewerId === viewerId && pacVisible),
        };
      }, { eventId, cardId, phase, viewerId });
      const serialized = JSON.stringify(sample);
      if (serialized !== previous) {
        previous = serialized;
        transitions.push(sample);
        if (transitions.length > 6) transitions.shift();
      }
      return sample.coherent;
    }, { message: "Current table, primary and visible PAC must share one live event/phase generation" }).toBe(true);
  } catch (error) {
    throw new Error(`PAC generation did not converge to a current shared sample: ${JSON.stringify(transitions)}; ${error.message}`);
  }
}

async function stateFor(request, room, player, diagnosticPhase = "room-state") {
  const phase = diagnosticPhase === "after-private-draw-hold" ? diagnosticPhase : "room-state";
  let response;
  try {
    response = await request.get(`${API}/api/rooms?code=${room.code}&token=${player.token}`);
  } catch (error) {
    const failureKind = error?.name === "TimeoutError" ? "timeout" : "network failure";
    throw new Error(`[${phase}] room-state request failed (${failureKind})`);
  }
  const status = Number.isInteger(response.status()) ? response.status() : 0;
  expect(response.ok(), `[${phase}] room-state request returned HTTP ${status}`).toBeTruthy();
  return response.json();
}

function countRoomGetPolls(page, roomCode) {
  let count = 0;
  const listener = (request) => {
    if (request.method() !== "GET") return;
    try {
      const url = new URL(request.url());
      if (url.pathname === "/api/rooms" && url.searchParams.get("code") === roomCode) count += 1;
    } catch { /* Ignore non-URL requests. */ }
  };
  page.on("request", listener);
  return {
    get count() { return count; },
    stop() { page.off("request", listener); },
  };
}

async function beginPublicH4OwnerSampler(page) {
  await page.evaluate(() => {
    const samples = [];
    const read = () => [...document.querySelectorAll(".play-table [data-public-h4-event-id]")]
      .filter((node) => node.getClientRects().length > 0
        && getComputedStyle(node).visibility !== "hidden"
        && getComputedStyle(node).display !== "none"
        && Number(getComputedStyle(node).opacity) > 0)
      .map((node) => ({
        eventId: node.getAttribute("data-public-h4-event-id"),
        owner: node.getAttribute("data-public-h4-owner"),
        text: (node.innerText ?? "").trim(),
      }));
    const timer = setInterval(() => {
      samples.push({ atMs: Math.round(performance.now()), owners: read() });
      if (samples.length > 500) samples.shift();
    }, 100);
    window.__ux3T5PublicH4Sampler = {
      read: () => samples.slice(),
      stop: () => clearInterval(timer),
    };
  });
}

async function privateArrivalSurface(page, cardIds) {
  const stage = page.locator('[data-private-hand-arrival-stage="true"]');
  if (await stage.isVisible()) return "stage";
  const railCounts = await Promise.all(cardIds.map((cardId) => page.locator(`.local-hand-rail [data-hand-card-id="${cardId}"]`).count()));
  return railCounts.every((count) => count === 1) ? "hand" : "pending";
}

async function assertCommittedPhysicalJourney(page, event, physicalCard, actorName, { announcementActorName = actorName } = {}) {
  const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${physicalCard.id}"]`);
  try {
    await expect(journey).toHaveCount(1, { timeout: 20_000 });
  } catch (error) {
    const diagnostic = await page.evaluate(({ eventId, cardId }) => {
      const table = document.querySelector(".play-table");
      const shell = document.querySelector(".game-shell");
      const appRoots = [...document.body.children].slice(0, 5).map((node) => ({
        tag: node.tagName.toLowerCase(), id: node.id || null,
        className: typeof node.className === "string" ? node.className.slice(0, 120) : null,
      }));
      const alerts = [...document.querySelectorAll('[role="alert"]')].slice(0, 4).map((node) => ({
        tag: node.tagName.toLowerCase(), role: node.getAttribute("role"),
        className: typeof node.className === "string" ? node.className.slice(0, 120) : null,
        textLength: node.textContent?.length ?? 0,
      }));
      let sessionPresent = null;
      try { sessionPresent = Boolean(localStorage.getItem("three-realms-session")); } catch { sessionPresent = null; }
      let entries = [];
      try {
        const traceDocument = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
        entries = Array.isArray(traceDocument?.entries) ? traceDocument.entries : [];
      } catch { entries = []; }
      const pipeline = entries.findLast((entry) => entry.stage === "pipeline-state")?.data ?? null;
      const journeys = [...(table?.querySelectorAll(".public-card-journey-card") ?? [])].slice(-12).map((node) => ({
        eventId: node.getAttribute("data-public-card-journey-event-id"),
        cardId: node.getAttribute("data-public-card-journey-card-id"),
        cardIds: node.getAttribute("data-public-card-journey-card-ids"),
        phase: node.getAttribute("data-public-card-journey-phase"),
        role: node.getAttribute("data-public-card-journey-role"),
        primary: node.getAttribute("data-public-card-primary-card") === "true",
      }));
      const h4 = [...(table?.querySelectorAll("[data-public-card-announcement-event-id]") ?? [])]
        .filter((node) => node.getAttribute("data-public-card-announcement-event-id") === eventId)
        .map((node) => ({ delivery: node.getAttribute("data-public-card-announcement-delivery"),
          visible: node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden" }));
      return {
        expected: { eventId, cardId },
        page: { path: location.pathname, readyState: document.readyState,
          gameShellPresent: Boolean(shell), gameShellCount: document.querySelectorAll(".game-shell").length,
          gameShellClass: shell?.className ?? null,
          gameShellStatus: shell?.getAttribute("data-room-status") ?? shell?.getAttribute("data-status") ?? null,
          currentActionActorPresent: Boolean(shell?.getAttribute("data-current-action-actor-id")),
          sessionPresent, appRoots, alerts },
        table: table ? { scope: table.getAttribute("data-public-stage-layout-scope"),
          phase: table.getAttribute("data-public-stage-layout-phase"), status: table.getAttribute("data-public-stage-layout-status"),
          identity: table.getAttribute("data-public-stage-layout-identity") } : null,
        journeys, h4,
        renderWindowObservation: window.__ux3RenderWindowObservation?.read?.() ?? [],
        pipeline: pipeline ? {
          currentAction: pipeline.currentAction,
          interaction: pipeline.presentation?.interaction ?? null,
          validatedTimelineEvents: pipeline.presentation?.validatedTimelineEvents ?? [],
          publicCardDisplay: pipeline.publicCardDisplay ? {
            eventId: pipeline.publicCardDisplay.eventId, publicCardId: pipeline.publicCardDisplay.publicCardId,
            rootEventId: pipeline.publicCardDisplay.rootEventId, rootCardId: pipeline.publicCardDisplay.rootCardId,
            candidateRendererKind: pipeline.publicCardDisplay.candidateRendererKind,
            candidateMotionType: pipeline.publicCardDisplay.candidateMotionType,
            enabled: pipeline.publicCardDisplay.enabled, ready: pipeline.publicCardDisplay.ready,
            responseEvents: pipeline.publicCardDisplay.responseEvents,
            journeyOwnership: pipeline.publicCardDisplay.journeyOwnership,
          } : null,
        } : null,
      };
    }, { eventId: event.id, cardId: physicalCard.id }).catch((diagnosticError) => ({ diagnosticReadError: diagnosticError.name ?? "Error" }));
    const rendererFailures = rendererFailuresByPage.get(page);
    if (rendererFailures) {
      await Promise.all(rendererFailures.pendingBoundaryDetails);
      diagnostic.rendererFailures = {
        pageErrorCount: rendererFailures.pageErrors,
        pageErrors: rendererFailures.pageErrorDetails.map(({ name, message }) => ({
          name,
          kind: /network|fetch|connection|proxyworker/i.test(message) ? "network"
            : /undefined|null|cannot read|not a function/i.test(message) ? "runtime-value"
              : /render|react|component/i.test(message) ? "render" : "other",
        })),
        boundaryErrorCount: rendererFailures.boundaryErrors,
        boundaries: rendererFailures.boundaryDetails,
        callsiteObserver: rendererFailures.callsiteObserver,
        caughtRenderCallsites: rendererFailures.caughtRenderCallsites,
      };
    }
    throw new Error(`Committed public Journey was not rendered: ${JSON.stringify(diagnostic)}; ${error.message}`);
  }
  await expect(journey).toBeVisible();
  const effectFrame = journey.locator(".public-card-effect-frame-panel");
  if (await effectFrame.count()) {
    const framedPhysicalFace = effectFrame.locator(`.public-card-effect-frame-material [data-public-card-effect-frame-card-id="${physicalCard.id}"]`);
    await expect(framedPhysicalFace).toHaveCount(1);
    await expect(framedPhysicalFace).toBeVisible();
    await assertCardRankSuitCornerAnchor(framedPhysicalFace, `Effect Frame material ${physicalCard.kind}`);
  } else {
    const journeyFace = journey.locator(":scope > .played-card, :scope > .public-card-duel-physical-group > .public-card-duel-physical-face > .played-card");
    await expect(journeyFace).toHaveCount(1);
    await expect(journeyFace).toBeVisible();
    await assertCardRankSuitCornerAnchor(journeyFace, `committed ${physicalCard.kind} face`);
  }
  const h4 = page.locator(`[data-public-card-announcement-event-id="${event.id}"]`);
  await expect(h4).toHaveCount(1, { timeout: 20_000 });
  try {
    await expect(h4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE", { timeout: 10_000 });
    await expect(h4).toBeVisible();
  } catch (error) {
    const diagnostic = await page.evaluate((eventId) => {
      const table = document.querySelector(".play-table");
      const journey = [...(table?.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']") ?? [])]
        .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId);
      const h4Copies = [...document.querySelectorAll("[data-public-card-announcement-event-id]")]
        .filter((element) => element.getAttribute("data-public-card-announcement-event-id") === eventId);
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return {
        table: table ? { status: table.getAttribute("data-public-stage-layout-status"),
          phase: table.getAttribute("data-public-stage-layout-phase"),
          identity: table.getAttribute("data-public-stage-layout-identity") } : null,
        journey: journey ? {
          phase: journey.getAttribute("data-public-card-journey-phase"),
          layoutPending: journey.getAttribute("data-public-card-journey-layout-pending"),
          identity: journey.getAttribute("data-public-stage-layout-identity"),
          revealStarted: Boolean(journey.getAttribute("data-public-card-journey-reveal-started-at")),
          client: (() => { const rect = journey.getBoundingClientRect(); return [rect.left, rect.top, rect.right, rect.bottom]; })(),
        } : null,
        h4Copies: h4Copies.slice(0, 2).map((copy) => ({
          delivery: copy.getAttribute("data-public-card-announcement-delivery"),
          owner: copy.getAttribute("data-public-h4-owner"),
          visible: copy.isConnected && copy.getClientRects().length > 0 && getComputedStyle(copy).visibility !== "hidden",
        })),
        revealFailures: trace?.entries?.filter((entry) => entry.stage === "public-stage-reveal-first-paint"
          && entry.data?.eventId === eventId).slice(-4).map((entry) => ({
            reason: entry.data?.reason ?? null,
            h4Visible: entry.data?.h4Visible ?? null,
            timerStatus: entry.data?.timerStatus ?? null,
          })) ?? [],
      };
    }, event.id);
    diagnostic.pageErrors = rendererFailuresByPage.get(page)?.pageErrorDetails ?? [];
    throw new Error(`Physical Journey H4 did not reach visible delivery: ${JSON.stringify(diagnostic)}; ${error.message}`);
  }
  await expect(h4).toContainText(announcementActorName);
  await expect(page.locator(`[data-public-h4-event-id="${event.id}"]`)).toBeVisible();
  return journey;
}

async function assertExactPlayedCardH4Face(page, event, physicalCard, actorName) {
  const cardName = PUBLIC_H4_CARD_NAMES[physicalCard.kind];
  expect(cardName, `the Browser regression defines the canonical H4 name for ${physicalCard.kind}`).toBeTruthy();
  const expectedFace = `[${physicalCard.rank}${physicalCard.suit} ${cardName}]`;
  const h4 = page.locator(`[data-public-card-announcement-event-id="${event.id}"]`);
  try {
    await expect(h4).toHaveCount(1, { timeout: 20_000 });
    await expect(h4).toBeVisible();
    const renderedCopy = h4.locator("b");
    await expect(renderedCopy).toContainText(expectedFace);
    await expect(renderedCopy).toContainText(actorName);
    const visibleText = (await renderedCopy.innerText()).replace(/\s+/g, " ").trim();
    expect(await renderedCopy.getAttribute("aria-label")).toBe(visibleText);
    return visibleText;
  } catch (error) {
    const diagnostic = await page.evaluate((eventId) => {
      const fingerprint = (value) => {
        let hash = 2166136261;
        for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
        return (hash >>> 0).toString(16).padStart(8, "0");
      };
      const copies = [...document.querySelectorAll("[data-public-card-announcement='true']")];
      const exactCopies = copies.filter((copy) => copy.getAttribute("data-public-card-announcement-event-id") === eventId);
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      const traceRows = (trace?.entries ?? []).filter((entry) => entry.stage === "h4-public-announcement-placement"
        && (entry.data?.responseCopyEvidence?.selectedEventId === eventId
          || entry.data?.responseCopyEvidence?.responseEventId === eventId
          || entry.data?.h4EventCopyKey?.includes(eventId)));
      return {
        expectedEventId: eventId,
        selectedActionEventId: exactCopies[0]?.getAttribute("data-public-card-copy-selected-event-id") ?? null,
        responseEventId: exactCopies[0]?.getAttribute("data-public-card-copy-response-event-id") ?? null,
        settlementEventId: exactCopies[0]?.getAttribute("data-public-card-copy-settlement-event-id") ?? null,
        counterReadEventId: exactCopies[0]?.getAttribute("data-public-card-copy-counter-read-event-id") ?? null,
        actorMatches: exactCopies[0]?.getAttribute("data-public-card-copy-actor-matches") ?? null,
        facePresent: exactCopies[0]?.getAttribute("data-public-card-copy-face-present") ?? null,
        faceKindMatches: exactCopies[0]?.getAttribute("data-public-card-copy-face-kind-matches") ?? null,
        faceValid: exactCopies[0]?.getAttribute("data-public-card-copy-face-valid") ?? null,
        formatterBranch: exactCopies[0]?.getAttribute("data-public-card-copy-formatter-branch") ?? null,
        markerMatches: exactCopies[0]?.getAttribute("data-public-card-copy-marker-matches") ?? null,
        narration: exactCopies[0] ? {
          eventId: exactCopies[0].getAttribute("data-public-card-announcement-event-id"),
          latestCommittedEventId: exactCopies[0].getAttribute("data-public-negation-latest-event-id"),
          phase: exactCopies[0].getAttribute("data-public-negation-phase"),
          effectState: exactCopies[0].getAttribute("data-public-negation-effect-state"),
        } : null,
        chosenCopy: exactCopies.slice(0, 2).map((copy) => ({
          owner: copy.getAttribute("data-public-h4-owner"),
          eventId: copy.getAttribute("data-public-card-announcement-event-id"),
          delivery: copy.getAttribute("data-public-card-announcement-delivery"),
          visible: copy.isConnected && copy.getClientRects().length > 0 && getComputedStyle(copy).visibility !== "hidden",
          copySource: copy.getAttribute("data-public-card-copy-source"),
          responseCopyStatus: copy.getAttribute("data-public-card-response-copy-status"),
          inputFingerprint: copy.getAttribute("data-public-card-copy-input-fingerprint"),
          narrationFingerprint: copy.getAttribute("data-public-card-copy-narration-fingerprint"),
          resolvedFingerprint: copy.getAttribute("data-public-card-copy-resolved-fingerprint"),
          renderedFingerprint: copy.getAttribute("data-public-card-copy-rendered-fingerprint"),
          measuredFingerprint: copy.getAttribute("data-public-card-copy-measured-fingerprint"),
          visibleTextFingerprint: fingerprint(copy.querySelector("b")?.innerText ?? ""),
        })),
        h4Owners: copies.slice(0, 8).map((copy) => ({
          eventId: copy.getAttribute("data-public-card-announcement-event-id"),
          owner: copy.getAttribute("data-public-h4-owner"),
          visible: copy.isConnected && copy.getClientRects().length > 0 && getComputedStyle(copy).visibility !== "hidden",
        })),
        trace: traceRows.slice(-4).map((entry) => ({
          eventId: entry.data?.responseCopyEvidence?.selectedEventId
            ?? entry.data?.responseCopyEvidence?.responseEventId ?? null,
          responseCopyEvidence: entry.data?.responseCopyEvidence ?? null,
          narrationEventMatches: entry.data?.narrationEventMatches ?? null,
          narrationLatestCommittedMatches: entry.data?.narrationLatestCommittedMatches ?? null,
          copySource: entry.data?.h4CopySource ?? null,
          responseCopyStatus: entry.data?.responseCopyStatus ?? null,
          inputFingerprint: entry.data?.h4InputTextVersion ?? null,
          narrationFingerprint: entry.data?.h4NarrationTextVersion ?? null,
          resolvedFingerprint: entry.data?.h4ResolvedTextVersion ?? null,
          renderedFingerprint: entry.data?.h4TextVersion ?? null,
        })),
      };
    }, event.id);
    throw new Error(`Exact physical H4 copy failed with first-divergence evidence: ${JSON.stringify(diagnostic)}; ${error.message}`);
  }
}

async function assertCommittedH4PlayerSegments(page, eventId, expectedPlayerIds) {
  const h4 = page.locator(`[data-public-card-announcement-event-id="${eventId}"]`);
  await expect(h4).toHaveCount(1);
  expect(await h4.locator(".public-h4-player").evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-public-player-id"))),
  `the visible H4 for ${eventId} keeps its exact committed actor/target player spans`)
    .toEqual(expectedPlayerIds);
}

async function assertCardRankSuitCornerAnchor(face, label) {
  const geometry = await face.evaluate((cardFace) => {
    const badge = cardFace.querySelector(":scope > .card-rank-suit");
    if (!(badge instanceof HTMLElement)) return null;
    const faceStyle = getComputedStyle(cardFace);
    const badgeStyle = getComputedStyle(badge);
    const faceRect = cardFace.getBoundingClientRect();
    const badgeRect = badge.getBoundingClientRect();
    const scaleX = cardFace.offsetWidth > 0 ? faceRect.width / cardFace.offsetWidth : 1;
    const scaleY = cardFace.offsetHeight > 0 ? faceRect.height / cardFace.offsetHeight : 1;
    return {
      rootPosition: faceStyle.position,
      badgePosition: badgeStyle.position,
      left: badgeStyle.left,
      top: badgeStyle.top,
      right: badgeStyle.right,
      bottom: badgeStyle.bottom,
      margin: badgeStyle.margin,
      transform: badgeStyle.transform,
      translate: badgeStyle.translate,
      containingBlockIsFace: badge.offsetParent === cardFace,
      localLeft: (badgeRect.left - faceRect.left) / scaleX - Number.parseFloat(faceStyle.borderLeftWidth || "0"),
      localTop: (badgeRect.top - faceRect.top) / scaleY - Number.parseFloat(faceStyle.borderTopWidth || "0"),
    };
  });
  expect(geometry, `${label} mounts the shared CardRankSuit leaf`).toBeTruthy();
  expect(geometry.rootPosition, `${label} is the badge containing block`).not.toBe("static");
  expect(geometry.badgePosition, `${label} uses the shared absolute anchor`).toBe("absolute");
  expect(geometry.left).toBe("0px");
  expect(geometry.top).toBe("0px");
  expect(geometry.margin).toBe("0px");
  expect(geometry.translate).toBe("none");
  expect(geometry.containingBlockIsFace, `${label} anchors to its actual physical CardFace`).toBe(true);
  expect(Math.abs(geometry.localLeft), `${label} badge begins at the inner left border`).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.localTop), `${label} badge begins at the inner top border`).toBeLessThanOrEqual(1);
}

async function assertCanonicalCardMarkGeometry(face, label) {
  const geometry = await face.evaluate((cardFace) => {
    const badge = cardFace.querySelector(":scope > .card-rank-suit");
    const name = cardFace.querySelector(":scope > .card-name-mark");
    if (!(badge instanceof HTMLElement) || !(name instanceof HTMLElement)) return null;
    const faceRect = cardFace.getBoundingClientRect();
    const faceStyle = getComputedStyle(cardFace);
    const badgeRect = badge.getBoundingClientRect();
    const badgeStyle = getComputedStyle(badge);
    const scaleX = cardFace.offsetWidth > 0 ? faceRect.width / cardFace.offsetWidth : 1;
    const scaleY = cardFace.offsetHeight > 0 ? faceRect.height / cardFace.offsetHeight : 1;
    const suit = badge.querySelector(".card-rank-suit-glyph");
    const rankRange = document.createRange();
    rankRange.selectNodeContents(badge.firstChild);
    const rankRect = rankRange.getBoundingClientRect();
    const nameRange = document.createRange();
    nameRange.selectNodeContents(name);
    const nameRects = [...nameRange.getClientRects()].map((rect) => ({
      left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
    }));
    return {
      contentWidth: cardFace.clientWidth
        - Number.parseFloat(faceStyle.paddingLeft) - Number.parseFloat(faceStyle.paddingRight),
      badgeWidth: badgeRect.width / scaleX,
      badgeHeight: badgeRect.height / scaleY,
      rankFontSize: Number.parseFloat(badgeStyle.fontSize),
      suitFontSize: suit ? Number.parseFloat(getComputedStyle(suit).fontSize) : null,
      rankBelowSuit: Boolean(suit) && rankRect.bottom <= suit.getBoundingClientRect().top + 1,
      direction: badgeStyle.flexDirection,
      clipPath: badgeStyle.clipPath.replace(/\s+/g, ""),
      borderWidth: Number.parseFloat(badgeStyle.borderTopWidth),
      borderRadius: Number.parseFloat(badgeStyle.borderBottomRightRadius),
      padding: [badgeStyle.paddingTop, badgeStyle.paddingRight, badgeStyle.paddingBottom].map(Number.parseFloat),
      background: badgeStyle.backgroundColor,
      color: badgeStyle.color,
      borderColor: badgeStyle.borderTopColor,
      rankText: badge.firstChild?.textContent?.trim() ?? "",
      nameRects,
      badgeRect: { left: badgeRect.left, top: badgeRect.top, right: badgeRect.right, bottom: badgeRect.bottom },
      nameClipped: name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1,
    };
  });
  expect(geometry, `${label} has a real rank/suit badge and name`).toBeTruthy();
  expect(Math.abs(geometry.badgeWidth - geometry.contentWidth * .25), `${label} badge width is 25% of its face content`).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.badgeHeight - geometry.contentWidth / 3), `${label} badge height is one third of its face content`).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.rankFontSize - geometry.contentWidth * 10.5 / 90), `${label} rank scales with the face`).toBeLessThanOrEqual(.5);
  expect(Math.abs(geometry.suitFontSize - geometry.contentWidth * 9 / 90), `${label} suit scales with the face`).toBeLessThanOrEqual(.5);
  expect(geometry.direction, `${label} uses the canonical vertical rank/suit order`).toBe("column");
  expect(geometry.rankBelowSuit, `${label} places the suit below the full rank`).toBe(true);
  expect(geometry.clipPath, `${label} keeps the central shield shape`).toBe("polygon(0px0px,100%0px,100%78%,50%100%,0px78%)");
  expect(Math.abs(geometry.borderWidth - geometry.contentWidth * 1.5 / 90), `${label} border scales with the face within local CSS-pixel rounding`).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.borderRadius - geometry.contentWidth * 7.5 / 90), `${label} corner radius scales with the face`).toBeLessThanOrEqual(.5);
  expect(Math.abs(geometry.padding[0] - geometry.contentWidth * 1.5 / 90), `${label} top padding scales with the face`).toBeLessThanOrEqual(.5);
  expect(Math.abs(geometry.padding[1] - geometry.contentWidth * 1.5 / 90), `${label} side padding scales with the face`).toBeLessThanOrEqual(.5);
  expect(Math.abs(geometry.padding[2] - geometry.contentWidth * 4.5 / 90), `${label} tail padding scales with the face`).toBeLessThanOrEqual(.5);
  expect(geometry.nameClipped, `${label} keeps its genuine card name visible`).toBe(false);
  expect(geometry.nameRects.some((rect) => rect.left < geometry.badgeRect.right
    && rect.right > geometry.badgeRect.left
    && rect.top < geometry.badgeRect.bottom
    && rect.bottom > geometry.badgeRect.top), `${label} title text does not intersect the badge`).toBe(false);
  if (await face.evaluate((node) => node.classList.contains("red-suit"))) {
    const redBackground = geometry.background.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
    expect(redBackground, `${label} keeps the canonical translucent red shield`).toBeTruthy();
    expect(redBackground.slice(1, 4).map(Number)).toEqual([33, 9, 16]);
    expect(Math.abs(Number(redBackground[4]) - 230 / 255), `${label} red alpha matches #e6 within computed-style serialization rounding`).toBeLessThanOrEqual(1 / 255);
    expect(geometry.color).toBe("rgb(255, 109, 125)");
    expect(geometry.borderColor).toBe("rgba(0, 0, 0, 0)");
  } else {
    expect(geometry.background).toBe("rgb(244, 245, 247)");
    expect(geometry.color).toBe("rgb(22, 24, 28)");
    expect(geometry.borderColor).toBe("rgb(247, 249, 255)");
  }
  return geometry;
}

async function installCardRankSuitMoveProbe(page, cardId) {
  await page.evaluate((observedCardId) => {
    const samples = [];
    let frame = 0;
    let stopped = false;
    const sample = () => {
      const journey = [...document.querySelectorAll(".public-card-journey-card")]
        .find((node) => node.getAttribute("data-public-card-journey-card-id") === observedCardId);
      if (journey?.getAttribute("data-public-card-journey-phase") === "move") {
        const face = journey.querySelector(":scope > .played-card, :scope > .public-card-duel-physical-group > .public-card-duel-physical-face > .played-card");
        const badge = face?.querySelector(":scope > .card-rank-suit");
        if (face instanceof HTMLElement && badge instanceof HTMLElement) {
          const faceStyle = getComputedStyle(face);
          const badgeStyle = getComputedStyle(badge);
          const faceRect = face.getBoundingClientRect();
          const badgeRect = badge.getBoundingClientRect();
          const scaleX = face.offsetWidth > 0 ? faceRect.width / face.offsetWidth : 1;
          const scaleY = face.offsetHeight > 0 ? faceRect.height / face.offsetHeight : 1;
          const contentWidth = face.clientWidth
            - Number.parseFloat(faceStyle.paddingLeft) - Number.parseFloat(faceStyle.paddingRight);
          samples.push({
            eventId: journey.getAttribute("data-public-card-journey-event-id"),
            cardId: journey.getAttribute("data-public-card-journey-card-id"),
            phase: journey.getAttribute("data-public-card-journey-phase"),
            facePosition: faceStyle.position,
            badgePosition: badgeStyle.position,
            left: badgeStyle.left,
            top: badgeStyle.top,
            containingBlockIsFace: badge.offsetParent === face,
            localLeft: (badgeRect.left - faceRect.left) / scaleX - Number.parseFloat(faceStyle.borderLeftWidth || "0"),
            localTop: (badgeRect.top - faceRect.top) / scaleY - Number.parseFloat(faceStyle.borderTopWidth || "0"),
            contentWidth,
            badgeWidth: badgeRect.width / scaleX,
            badgeHeight: badgeRect.height / scaleY,
            direction: badgeStyle.flexDirection,
          });
          if (samples.length > 256) samples.shift();
        }
      }
      if (!stopped) frame = requestAnimationFrame(sample);
    };
    window.__ux3CardRankSuitMoveProbe = {
      read: () => samples.slice(),
      stop: () => { stopped = true; cancelAnimationFrame(frame); },
    };
    frame = requestAnimationFrame(sample);
  }, cardId);
}

async function assertCardRankSuitMoveProbe(page, eventId, cardId, label) {
  const samples = await page.evaluate(() => {
    const probe = window.__ux3CardRankSuitMoveProbe;
    probe?.stop?.();
    return probe?.read?.() ?? [];
  });
  const moveSamples = samples.filter((sample) => sample.phase === "move");
  expect(moveSamples.length, `${label} is measured while the committed Journey moves`).toBeGreaterThan(0);
  expect(moveSamples.every((sample) => sample.eventId === eventId && sample.cardId === cardId
    && sample.facePosition !== "static" && sample.badgePosition === "absolute"
    && sample.left === "0px" && sample.top === "0px" && sample.containingBlockIsFace
    && Math.abs(sample.localLeft) <= 1 && Math.abs(sample.localTop) <= 1
    && Math.abs(sample.badgeWidth - sample.contentWidth * .25) <= 1
    && Math.abs(sample.badgeHeight - sample.contentWidth / 3) <= 1
    && sample.direction === "column"),
  `${label} keeps the same proportional badge, vertical order and anchor throughout MOVE`).toBe(true);
}

async function assertFullPublicJourneyCardFace(page, eventId, card) {
  const face = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${eventId}"] > .played-card`);
  await expect(face).toHaveAttribute("data-card-face-density", "full");
  await expect(face.locator(":scope > strong")).toHaveCount(1);
  await expect(face.locator(":scope > strong")).toHaveText(`${PUBLIC_CARD_CATEGORIES[card.kind]} card`);
  await expect(face.locator(":scope > .card-rank-suit")).toContainText(`${card.rank}${card.suit}`);
  await expect(face.locator(":scope > .card-name-mark")).toContainText(PUBLIC_CARD_FACE_NAMES[card.kind]);
  await assertCardRankSuitCornerAnchor(face, `full ${card.kind} reveal`);
  await assertCanonicalCardMarkGeometry(face, `full ${card.kind} reveal`);
}

async function assertPublicMiniatureCardFace(page, event, card, { inspect = false } = {}) {
  const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${card.id}"]`);
  await expect(journey).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 20_000 });
  await expect(journey).toHaveAttribute("data-public-card-journey-size", "thumbnail");
  const faces = journey.locator('.played-card[data-card-face-density="miniature"]');
  await expect(faces).toHaveCount(1);
  let latestTypographyMetrics = null;
  try {
    await expect.poll(async () => {
      latestTypographyMetrics = await faces.evaluate((face) => {
        const name = face.querySelector(":scope > .card-name-mark");
        const badge = face.querySelector(":scope > .card-rank-suit");
        const glyph = badge?.querySelector(".card-rank-suit-glyph");
        if (!name || !badge || !glyph) return { compact: false, reason: "missing-name-or-shared-badge" };
        const faceRect = face.getBoundingClientRect();
        const badgeRect = badge.getBoundingClientRect();
        const fontSizes = [name].map((node) => Number.parseFloat(getComputedStyle(node).fontSize));
        return {
          compact: fontSizes.every((size) => size <= 8)
            && badgeRect.height <= faceRect.height / 4 + 0.5,
          fontSizes,
          face: { width: faceRect.width, height: faceRect.height },
          badge: {
            width: badgeRect.width,
            height: badgeRect.height,
            direction: getComputedStyle(badge).flexDirection,
            padding: getComputedStyle(badge).padding,
            minHeight: getComputedStyle(badge).minHeight,
          },
        };
      });
      return latestTypographyMetrics;
    }, { timeout: 3_000, intervals: [50, 100, 150] }).toEqual(expect.objectContaining({ compact: true }));
  } catch (error) {
    throw new Error(`Miniature card typography did not settle to the compact contract: ${JSON.stringify(latestTypographyMetrics)}; ${error.message}`);
  }
  await expect(faces.locator(":scope > strong")).toHaveCount(0);
  expect(await faces.locator(":scope > .card-name-mark").evaluate((name) => name.textContent.replace(/\u00ad/g, "")))
    .toBe(PUBLIC_CARD_FACE_NAMES[card.kind]);
  await expect(faces.locator(":scope > .card-rank-suit")).toContainText(`${card.rank}${card.suit}`);
  const geometry = await faces.evaluate((face) => {
    const rect = (node) => {
      const value = node.getBoundingClientRect();
      return { left: value.left, top: value.top, right: value.right, bottom: value.bottom, width: value.width, height: value.height };
    };
    const name = face.querySelector(":scope > .card-name-mark");
    const badge = face.querySelector(":scope > .card-rank-suit");
    const suit = badge?.querySelector(".card-rank-suit-glyph");
    if (!name || !badge || !suit) return null;
    const faceRect = rect(face);
    const nameRect = rect(name);
    const badgeRect = rect(badge);
    return {
      faceRect, nameRect, badgeRect,
      nameFontSize: Number.parseFloat(getComputedStyle(name).fontSize),
      rankFontSize: Number.parseFloat(getComputedStyle(badge).fontSize),
      suitFontSize: Number.parseFloat(getComputedStyle(suit).fontSize),
      nameLineRects: (() => {
        const range = document.createRange();
        range.selectNodeContents(name);
        return range.getClientRects().length;
      })(),
      nameClipped: name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1,
      nameBelowBadge: nameRect.top >= badgeRect.bottom - 0.5,
      nameInsideFace: nameRect.left >= faceRect.left - 0.5 && nameRect.right <= faceRect.right + 0.5
        && nameRect.top >= faceRect.top - 0.5 && nameRect.bottom <= faceRect.bottom + 0.5,
      anchorPosition: getComputedStyle(badge).position,
      compactResponse: face.closest("[data-public-card-compact-response='true']") !== null,
      badgeText: badge.textContent.replace(/\s+/g, "").trim(),
      nameText: name.textContent.replace(/\u00ad/g, "").replace(/\s+/g, " ").trim(),
    };
  });
  expect(geometry, "the real thumbnail exposes measurable title and rank/suit geometry").toBeTruthy();
  expect(geometry.badgeRect.width).toBeGreaterThan(0);
  expect(geometry.nameRect.width).toBeGreaterThan(0);
  expect(geometry.badgeText).toBe(`${card.rank}${card.suit}`);
  expect(geometry.nameText).toBe(PUBLIC_CARD_FACE_NAMES[card.kind]);
  expect(geometry.nameFontSize).toBeGreaterThanOrEqual(5);
  expect(geometry.nameFontSize).toBeLessThanOrEqual(8);
  expect(geometry.nameClipped, `${card.kind} miniature name is not clipped`).toBe(false);
  expect(geometry.nameBelowBadge, `${card.kind} miniature name sits below the badge`).toBe(true);
  expect(geometry.nameInsideFace, `${card.kind} miniature name stays inside the card`).toBe(true);
  await assertCardRankSuitCornerAnchor(faces, `parked ${card.kind} miniature`);
  if (["Attack", "Dodge", "Peach"].includes(card.kind)) {
    expect(geometry.nameLineRects, `${card.kind} stays on one line rather than splitting its word`).toBe(1);
  }
  await assertCanonicalCardMarkGeometry(faces, `parked ${card.kind} miniature`);
  expect(geometry.nameRect.left).toBeGreaterThanOrEqual(geometry.faceRect.left - 0.5);
  expect(geometry.nameRect.right).toBeLessThanOrEqual(geometry.faceRect.right + 0.5);
  const badgesOverlapName = geometry.nameRect.left < geometry.badgeRect.right
    && geometry.nameRect.right > geometry.badgeRect.left
    && geometry.nameRect.top < geometry.badgeRect.bottom
    && geometry.nameRect.bottom > geometry.badgeRect.top;
  expect(badgesOverlapName, "the name and rank/suit badge occupy separate painted regions").toBe(false);

  const h4 = page.locator(`[data-public-card-announcement-event-id="${event.id}"]`);
  await expect(h4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE");
  await expect(h4).toHaveAttribute("data-public-h4-owner", "PublicCardDisplay");
  await expect(page.locator(`[data-public-h4-event-id="${event.id}"]`)).toBeVisible();
  if (inspect) {
    await expect(journey).toHaveAttribute("data-public-card-inspectable", "true");
    await journey.click();
    const details = page.locator(`.card-details-panel[data-card-details-card-id="${card.id}"]`);
    await expect(details).toBeVisible();
    await page.getByRole("button", { name: "Close card details" }).click();
    await expect(details).toHaveCount(0);
    await expect(h4).toHaveAttribute("data-public-card-announcement-event-id", event.id);
    await expect(h4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE");
    await expect(page.locator(`[data-public-h4-event-id="${event.id}"]`)).toBeVisible();
  }
}

async function assertParkedAttackMatchesLocalEquipmentFace(page, attackId, equipmentId) {
  const attackSelector = `.public-card-journey-card[data-public-card-journey-card-id="${attackId}"][data-public-card-journey-phase="parked"] > .played-card`;
  const equipmentSelector = `[data-equipment-id="${equipmentId}"] > .played-card`;
  const attackFace = page.locator(`${attackSelector}[data-card-face-density="miniature"]`);
  const equipmentFace = page.locator(`${equipmentSelector}[data-card-face-density="miniature"]`);
  await expect(attackFace).toHaveCount(1, { timeout: 20_000 });
  await expect(equipmentFace).toHaveCount(1);
  await expect(attackFace.locator(":scope > strong")).toHaveCount(0);
  await expect(equipmentFace.locator(":scope > strong")).toHaveCount(0);
  await expect.poll(() => equipmentFace.evaluate((face) => {
    const name = face.querySelector(":scope > .card-name-mark");
    const badge = face.querySelector(":scope > .card-rank-suit");
    const suit = badge?.querySelector(".card-rank-suit-glyph");
    if (!name || !badge || !suit) return false;
    const faceStyle = getComputedStyle(face);
    const contentWidth = face.clientWidth
      - Number.parseFloat(faceStyle.paddingLeft || "0")
      - Number.parseFloat(faceStyle.paddingRight || "0");
    const nameSize = Number.parseFloat(getComputedStyle(name).fontSize);
    const rankSize = Number.parseFloat(getComputedStyle(badge).fontSize);
    const suitSize = Number.parseFloat(getComputedStyle(suit).fontSize);
    return nameSize >= 5 && nameSize <= 8
      && Math.abs(rankSize - contentWidth * 10.5 / 90) <= 1
      && Math.abs(suitSize - contentWidth * 9 / 90) <= 1;
  }), { timeout: 3_000, intervals: [50, 100, 150] })
    .toBe(true);
  const metrics = await page.evaluate(({ attackSelector: attackPath, equipmentSelector: equipmentPath }) => {
    const faces = [document.querySelector(attackPath), document.querySelector(equipmentPath)];
    if (faces.some((face) => !(face instanceof HTMLElement))) return null;
    const sizeOf = (face) => {
      const style = getComputedStyle(face);
      const width = Number.parseFloat(style.width);
      const horizontalBorder = Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth);
      const horizontalPadding = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
      const contentWidth = style.boxSizing === "border-box" ? width - horizontalBorder - horizontalPadding : width;
      return { width, horizontalBorder, horizontalPadding, contentWidth };
    };
    const actualSizes = faces.map(sizeOf);
    const sharedContentWidth = Math.min(...actualSizes.map((size) => size.contentWidth));
    const measuredNodes = faces.flatMap((face) => [face, ...face.querySelectorAll(
      ".card-name-mark, .card-rank-suit, .card-rank-suit-glyph",
    )]);
    const originalStyles = measuredNodes.map((node) => [node, node.getAttribute("style")]);
    try {
      for (const [face, size] of faces.map((face) => [face, sizeOf(face)])) {
        face.style.setProperty("width", `${sharedContentWidth + size.horizontalBorder + size.horizontalPadding}px`, "important");
      }
      for (const node of measuredNodes) node.style.setProperty("transition", "none", "important");
    } catch {
      for (const [node, style] of originalStyles) {
        if (style === null) node.removeAttribute("style");
        else node.setAttribute("style", style);
      }
      return null;
    }
    const read = (face) => {
      if (!(face instanceof HTMLElement)) return null;
      const name = face.querySelector(":scope > .card-name-mark");
      const badge = face.querySelector(":scope > .card-rank-suit");
      const suit = badge?.querySelector(".card-rank-suit-glyph");
      if (!name || !badge || !suit) return null;
      const faceRect = face.getBoundingClientRect();
      const cssContentWidth = sizeOf(face).contentWidth;
      const nameRect = name.getBoundingClientRect();
      const badgeRect = badge.getBoundingClientRect();
      return {
        width: faceRect.width,
        contentWidth: cssContentWidth,
        padding: getComputedStyle(face).padding,
        nameFontSize: getComputedStyle(name).fontSize,
        nameLineHeight: getComputedStyle(name).lineHeight,
        rankFontSize: getComputedStyle(badge).fontSize,
        suitFontSize: getComputedStyle(suit).fontSize,
        nameBelowBadge: nameRect.top >= badgeRect.bottom - 0.5,
        nameClipped: name.scrollWidth > name.clientWidth + 1 || name.scrollHeight > name.clientHeight + 1,
        nameLineRects: (() => {
          const range = document.createRange();
          range.selectNodeContents(name);
          return range.getClientRects().length;
        })(),
      };
    };
    const result = {
      actualWidths: actualSizes.map((size) => size.width),
      actualContentWidths: actualSizes.map((size) => size.contentWidth),
      sharedContentWidth,
      attack: read(faces[0]),
      equipment: read(faces[1]),
    };
    for (const [node, style] of originalStyles) {
      if (style === null) node.removeAttribute("style");
      else node.setAttribute("style", style);
    }
    return result;
  }, { attackSelector, equipmentSelector });
  expect(metrics.attack).toBeTruthy();
  expect(metrics.equipment).toBeTruthy();
  expect(metrics.actualWidths.every((width) => width >= 28 && width <= 36), "both actual phone faces use the compact slot footprint").toBe(true);
  expect(Math.abs(metrics.actualWidths[0] - metrics.actualWidths[1]), "outer journey and equipment slots can differ by wrapper borders").toBeLessThanOrEqual(2.5);
  expect(metrics.actualContentWidths.every((width) => width >= 24 && width <= 34), "both actual phone faces expose a compact text area").toBe(true);
  expect(metrics.attack.contentWidth).toBeCloseTo(metrics.sharedContentWidth, 2);
  expect(metrics.equipment.contentWidth).toBeCloseTo(metrics.sharedContentWidth, 2);
  for (const key of ["padding", "nameFontSize", "nameLineHeight", "rankFontSize", "suitFontSize"]) {
    expect(metrics.attack[key], `shared miniature ${key} matches at equal CSS-local width`).toBe(metrics.equipment[key]);
  }
  expect(metrics.attack.nameLineRects, "10♠ Attack occupies one unbroken line").toBe(1);
  expect(metrics.attack.nameClipped).toBe(false);
  expect(metrics.equipment.nameClipped).toBe(false);
  expect(metrics.attack.nameBelowBadge).toBe(true);
  expect(metrics.equipment.nameBelowBadge).toBe(true);
}

async function postAcceptedAction(request, room, player, action) {
  const response = await request.post(`${API}/api/rooms`, {
    data: { ...action, code: room.code, token: player.token },
  });
  if (!response.ok()) {
    const payload = await response.json().catch(() => null);
    const message = typeof payload?.error === "string" ? payload.error : "No safe server error message was returned.";
    throw new Error(`Authoritative ${action.action ?? "action"} POST failed with HTTP ${response.status()}: ${message}`);
  }
  return response.json();
}

async function settleNegationWindow(request, room, actingPlayer, windowId) {
  const held = await request.post(`${API}/__test/negation-window-clock`, {
    data: { code: room.code, windowId, mode: "expire" },
  });
  expect(held.ok()).toBeTruthy();
  await postAcceptedAction(request, room, actingPlayer, { action: "advance_timers" });
}

test("a committed public draw is rendered as exactly one visible React H4 for every player", async ({ page, request }) => {
  test.setTimeout(90_000);
  const drawnCards = [
    { id: "h4-visible-private-card-a", kind: "Attack", suit: "♠", rank: "7" },
    { id: "h4-visible-private-card-b", kind: "Dodge", suit: "♥", rank: "8" },
  ];
  const seeded = await request.post(`${API}/__test/seed-playing-game`, {
    data: {
      phase: "draw",
      turnSeat: 0,
      deck: drawnCards,
      players: [
        { name: "H4 DRAWER", role: "Lord", hero: "guan-yu", hp: 4, maxHp: 4, hand: [] },
        { name: "H4 OBSERVER", role: "Loyalist", hero: "simayi", hp: 4, maxHp: 4, hand: [] },
        { name: "H4 THIRD", role: "Rebel", hero: "zhao-yun", hp: 4, maxHp: 4, hand: [] },
        { name: "H4 FOURTH", role: "Renegade", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [] },
      ],
    },
  });
  if (!seeded.ok()) throw new Error(`H4 room seed failed: ${await seeded.text()}`);
  const room = await seeded.json();
  const actor = room.players[0];
  const viewerPages = [];
  for (const viewer of room.players.slice(1)) {
    const viewerPage = await page.context().newPage();
    await installPublicDrawJourneyObservation(viewerPage, drawnCards.map((drawn) => drawn.id), { positionForegroundOnPath: true });
    await openPlayer(viewerPage, room, room.players.indexOf(viewer), { trace: false });
    viewerPages.push({ player: viewer, page: viewerPage });
  }
  await viewerPages[0].page.locator(".play-table").evaluate((table) => {
    table.style.transformOrigin = "top left";
    table.style.transform = "translate(8px, 6px) scale(.82, 1.12)";
    window.dispatchEvent(new Event("resize"));
  });
  const scaledObserverTable = await viewerPages[0].page.locator(".play-table").evaluate((table) => {
    const rect = table.getBoundingClientRect();
    return [rect.width / table.clientWidth, rect.height / table.clientHeight];
  });
  expect(scaledObserverTable[0]).toBeCloseTo(0.82, 2);
  expect(scaledObserverTable[1]).toBeCloseTo(1.12, 2);
  const firstObserverRoomPolls = countRoomGetPolls(viewerPages[0].page, room.code);

  const actorStateResponse = await request.get(`${API}/api/rooms?code=${room.code}&token=${actor.token}`);
  expect(actorStateResponse.ok()).toBeTruthy();
  const actorState = await actorStateResponse.json();
  expect(actorState.currentAction.legalActions).toContain("draw");
  await page.setViewportSize({ width: 440, height: 894 });
  await installPublicDrawJourneyObservation(page);
  const actorRoomPolls = countRoomGetPolls(page, room.code);
  await openPlayer(page, room, 0);
  await expect.poll(async () => (await stateFor(request, room, actor)).myHand.map((heldCard) => heldCard.id), {
    timeout: 20_000, intervals: [100, 250, 500],
  }).toEqual(expect.arrayContaining(drawnCards.map((drawn) => drawn.id)));
  const committedActorState = await stateFor(request, room, actor);
  const committedActorHandIds = committedActorState.myHand.map((heldCard) => heldCard.id);
  expect(committedActorHandIds).toEqual(expect.arrayContaining(drawnCards.map((drawn) => drawn.id)));
  const committedEvent = committedActorState.timeline.find((event) =>
    event.publicFact?.committedOutcome?.changes?.some((change) =>
      change.kind === "CARD_DRAWN" && change.playerId === actor.id));
  expect(committedEvent, "the server response contains the persisted public draw result").toBeTruthy();
  expect(committedEvent.publicFact.committedOutcome.changes).toEqual([
    { kind: "CARD_DRAWN", playerId: actor.id, amount: 2, fromZone: "DECK", toZone: "HAND" },
  ]);

  const eventId = committedEvent.id;
  const privateStage = page.locator(`[data-normal-draw-event-id="${eventId}"]`);
  await expect(privateStage).toBeVisible({ timeout: 15_000 });
  await expect(privateStage.locator(".private-draw-row > .played-card")).toHaveCount(drawnCards.length);
  for (const drawn of drawnCards) await expect(page.locator(`[data-hand-card-id="${drawn.id}"]`)).toHaveCount(0);
  const pollsAtStage = actorRoomPolls.count;
  await expect.poll(() => actorRoomPolls.count, { timeout: 12_000, intervals: [100, 250, 500] }).toBeGreaterThanOrEqual(pollsAtStage + 2);
  await expect(privateStage).toHaveCount(0, { timeout: 10_000 });
  for (const drawn of drawnCards) {
    await expect(page.locator(`[data-hand-card-id="${drawn.id}"]`)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(`[data-hand-card-id="${drawn.id}"] .game-card`)).toBeEnabled();
  }
  await expect(page.locator(`[data-public-draw-journey-event-id="${eventId}"]`)).toHaveCount(0);
  const afterHold = await stateFor(request, room, actor, "after-private-draw-hold");
  expect(afterHold.myHand.map((heldCard) => heldCard.id)).toEqual(committedActorHandIds);
  expect(afterHold.currentAction.legalActions).toContain("play_card");
  const pollsAfterHold = actorRoomPolls.count;
  await expect.poll(() => actorRoomPolls.count, { timeout: 12_000, intervals: [100, 250, 500] }).toBeGreaterThanOrEqual(pollsAfterHold + 2);
  for (const drawn of drawnCards) await expect(page.locator(`[data-hand-card-id="${drawn.id}"]`)).toHaveCount(1);

  viewerPages.push({ player: actor, page });

  const viewerCopies = await Promise.all(viewerPages.map(async ({ player: viewer, page: viewerPage }, index) => {
    const h4 = viewerPage.locator(`[data-public-card-announcement-event-id="${eventId}"]`);
    const renderedH4 = viewerPage.locator(`[data-public-h4-event-id="${eventId}"]`);
    const owner = viewerPage.locator(`.public-interaction-event-announcement[data-public-interaction-event-id="${eventId}"]`);
    await expect(owner).toHaveCount(1, { timeout: 15_000 });
    await expect(owner).toBeVisible();
    await expect(h4).toHaveCount(1);
    await expect(h4).toBeVisible();
    await expect(renderedH4).toHaveCount(1);
    await expect(renderedH4).toBeVisible();
    await expect(renderedH4).toHaveAttribute("data-public-h4-owner", "PublicInteractionAnnouncementLayer");
    await expect(renderedH4).toHaveAttribute("data-public-h4-public-sequence", String(committedEvent.publicSequence));
    await expect(h4).toHaveAttribute("role", "status");
    await expect(h4).toHaveAttribute("aria-live", "polite");
    await expect(h4).toContainText(actor.name);
    await expect(h4).toContainText("drew 2 cards");
    await expect(viewerPage.locator('[data-public-card-announcement="true"]:visible')).toHaveCount(1);
    let visibleCopy = await h4.innerText();

    for (const card of drawnCards) {
      await expect(h4).not.toContainText(card.id);
      if (viewer.id !== actor.id) {
        await expect(viewerPage.locator(`[data-hand-card-id="${card.id}"]`)).toHaveCount(0);
        await expect(viewerPage.locator(".game-shell")).not.toContainText(card.id);
      }
    }

    if (viewer.id === actor.id) {
      for (const drawn of drawnCards) await expect(viewerPage.locator(`[data-hand-card-id="${drawn.id}"] .game-card`)).toBeEnabled();
    }

    if (index === 1) {
      await viewerPage.reload();
      const retainedH4 = viewerPage.locator(`[data-public-card-announcement-event-id="${eventId}"]`);
      const retainedOwner = viewerPage.locator(`[data-public-h4-event-id="${eventId}"]`);
      await expect(retainedH4).toBeVisible();
      await expect(retainedOwner).toHaveCount(1);
      await expect(retainedOwner).toHaveAttribute("data-public-h4-public-sequence", String(committedEvent.publicSequence));
      await expect(retainedH4).toContainText("drew 2 cards");
      await expect(viewerPage.locator('[data-public-card-announcement="true"]:visible')).toHaveCount(1);
      await expect(viewerPage.locator(`[data-public-draw-journey-event-id="${eventId}"]`)).toHaveCount(0);
      expect(await publicDrawJourneySamples(viewerPage), "rejoin does not replay an already-seen draw journey").toEqual([]);
      visibleCopy = await retainedH4.innerText();
    }
    return visibleCopy;
  }));
  expect(new Set(viewerCopies).size, "actor and three observers receive identical public H4 copy").toBe(1);
  await assertObservedPublicDrawJourney({
    observerPage: viewerPages[0].page, actorPage: page, eventId, recipientId: actor.id, amount: 2,
    privateCardIds: drawnCards.map((drawn) => drawn.id), expectScaledTable: true,
  });
  const pollsAfterJourney = firstObserverRoomPolls.count;
  await expect.poll(() => firstObserverRoomPolls.count, { timeout: 12_000, intervals: [100, 250, 500] })
    .toBeGreaterThanOrEqual(pollsAfterJourney + 2);
  const repeatedPollSamples = (await publicDrawJourneySamples(viewerPages[0].page)).filter((sample) => sample.eventId === eventId);
  expect(new Set(repeatedPollSamples.map((sample) => sample.mountCycle)).size, "later room polls do not replay the same journey").toBe(1);
  await expect(viewerPages[0].page.locator(`[data-public-draw-journey-event-id="${eventId}"]`)).toHaveCount(0);
  firstObserverRoomPolls.stop();
  actorRoomPolls.stop();
});

test("real DrawTwo gain renders both exact private receipts and returns them to the Hand rail", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const drawTwo = card("DrawTwo", "ux3-hand-drawtwo-root", "♦", "Q");
  const gained = [
    card("Attack", "ux3-hand-drawtwo-gain-a", "♠", "4"),
    card("Dodge", "ux3-hand-drawtwo-gain-b", "♥", "J"),
  ];
  const room = await seedNormalPlayRoom(request, [
    { name: "HAND DRAWTWO OWNER", hand: [drawTwo] },
    { name: "HAND DRAWTWO SECOND", hand: [] },
    { name: "HAND DRAWTWO THIRD", hand: [] },
    { name: "HAND DRAWTWO OBSERVER", hand: [] },
  ], gained);
  const observerPage = await browser.newPage();
  await installPublicDrawJourneyObservation(page);
  await installPublicDrawJourneyObservation(observerPage, gained.map((drawn) => drawn.id), { positionForegroundOnPath: true });
  const actorPolls = countRoomGetPolls(page, room.code);
  try {
    const actor = await openPlayer(page, room, 0);
    const observer = await openPlayer(observerPage, room, 3, { trace: false });
    const before = await stateFor(request, room, actor);
    expect(before.currentAction.legalActions).toContain("play_card");
    const played = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: drawTwo.id });
    const rootEvent = played.room.timeline.find((event) => event.type === "card" && event.card?.id === drawTwo.id);
    expect(rootEvent).toBeTruthy();
    if (played.room.currentAction?.negationWindowId) {
      await settleNegationWindow(request, room, actor, played.room.currentAction.negationWindowId);
    }
    const committed = await stateFor(request, room, actor);
    const committedIds = committed.myHand.map((heldCard) => heldCard.id);
    expect([...committedIds].sort()).toEqual(gained.map((drawn) => drawn.id).sort());
    expect(committed.currentAction.legalActions).toContain("play_card");
    const committedDrawResult = committed.timeline.find((event) => event.type === "message"
      && event.publicFact?.committedOutcome?.changes?.some((change) => change.kind === "CARD_DRAWN"));
    expect(committedDrawResult, "the DrawTwo result is a persisted public draw count").toBeTruthy();
    const matchingRoots = committed.timeline.filter((event) => event.type === "card" && event.id === rootEvent.id);
    expect(matchingRoots, "the committed result links one exact public DrawTwo root").toHaveLength(1);
    const committedRoot = matchingRoots[0];
    expect(committedRoot.action).toBe("play");
    expect(committedRoot.card).toMatchObject({ id: drawTwo.id, kind: "DrawTwo" });
    expect(committedRoot.actorId, "the real route does not synthesize a root actor for this proof").toBeUndefined();
    expect(committedRoot.publicFact, "the real route supplies no mocked root fact").toBeUndefined();
    expect(committedRoot.publicSequence).toBeLessThan(committedDrawResult.publicSequence);
    expect(committedDrawResult.finalResult).toBe(true);
    expect(committedDrawResult.actorId).toBe(actor.id);
    expect(committedDrawResult.resolutionId).toBe(committedRoot.resolutionId);
    expect(committedDrawResult.publicFact).toMatchObject({
      semantics: "PROVEN", visibility: "PUBLIC",
      rootEventId: committedRoot.id, actorId: actor.id,
      category: "EFFECT_APPLIED", affectedPlayerIds: [actor.id],
    });
    expect(committedDrawResult.publicFact.committedOutcome.source).toMatchObject({
      kind: "card", label: PUBLIC_H4_CARD_NAMES.DrawTwo,
    });
    expect(committedDrawResult.publicFact.committedOutcome.changes).toEqual([
      { kind: "CARD_DRAWN", playerId: actor.id, amount: 2, fromZone: "DECK", toZone: "HAND" },
    ]);
    await assertObservedPublicDrawJourney({
      observerPage, actorPage: page, eventId: committedDrawResult.id, recipientId: actor.id, amount: 2,
      privateCardIds: gained.map((drawn) => drawn.id),
    });

    const stage = page.locator('[data-private-hand-arrival-stage="true"]');
    const gainedIds = gained.map((drawn) => drawn.id);
    await expect.poll(() => privateArrivalSurface(page, gainedIds), {
      timeout: 20_000, intervals: [100, 250, 500],
    }).toMatch(/^(stage|hand)$/);
    const firstSurface = await privateArrivalSurface(page, gainedIds);
    if (firstSurface === "stage") {
      await expect(stage).toHaveAttribute("data-private-hand-arrival-card-count", String(gained.length));
      await expect(stage.locator(".private-draw-row > .played-card")).toHaveCount(gained.length);
    } else {
      await expect(stage).toHaveCount(0);
    }
    for (const drawn of gained) {
      await expect(page.locator(`[data-hand-card-id="${drawn.id}"]`)).toHaveCount(firstSurface === "stage" ? 0 : 1);
      await expect(observerPage.locator(`[data-hand-card-id="${drawn.id}"]`)).toHaveCount(0);
      await expect(observerPage.locator(".game-shell")).not.toContainText(drawn.id);
    }
    const pollsAtArrival = actorPolls.count;
    await expect.poll(() => actorPolls.count, { timeout: 12_000, intervals: [100, 250, 500] }).toBeGreaterThanOrEqual(pollsAtArrival + 2);
    await expect(stage).toHaveCount(0, { timeout: 10_000 });
    const returnedIds = await page.locator(".local-hand-rail [data-hand-card-id]").evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-hand-card-id")));
    expect([...returnedIds].sort()).toEqual(gained.map((drawn) => drawn.id).sort());
    const readsAfterReturn = actorPolls.count;
    await expect.poll(() => actorPolls.count, { timeout: 12_000, intervals: [100, 250, 500] }).toBeGreaterThanOrEqual(readsAfterReturn + 2);
    for (const drawn of gained) {
      await expect(page.locator(`[data-hand-card-id="${drawn.id}"]`)).toHaveCount(1);
      await expect(page.locator(`[data-hand-card-id="${drawn.id}"] .game-card`)).toBeEnabled();
    }
    expect((await stateFor(request, room, actor)).myHand.map((heldCard) => heldCard.id).sort())
      .toEqual(gained.map((drawn) => drawn.id).sort());
    const observerState = await stateFor(request, room, observer);
    for (const drawn of gained) {
      expect(observerState.myHand.some((heldCard) => heldCard.id === drawn.id)).toBe(false);
      expect(JSON.stringify(observerState)).not.toContain(drawn.id);
    }
  } finally {
    actorPolls.stop();
    await observerPage.close();
  }
});

test("real Duel response keeps PAC safe through scaled same-scene reflow", async ({ page, browser, request }) => {
  test.setTimeout(100_000);
  const duel = card("Duel", "ux3-hotfix-pac-duel", "♣", "A");
  const targetAttack = card("Attack", "ux3-hotfix-pac-target-attack", "♥", "8");
  const ownerAttack = card("Attack", "ux3-postmerge-duel-owner-attack", "♦", "10");
  const targetAttackAgain = card("Attack", "ux3-postmerge-duel-target-attack-again", "♣", "6");
  const room = await seedNormalPlayRoom(request, [
    { name: "PAC DUEL OWNER", hand: [duel, ownerAttack] },
    { name: "PAC DUEL TARGET", hand: [targetAttack, targetAttackAgain] },
    { name: "PAC DUEL THIRD", hand: [] },
    { name: "PAC DUEL OBSERVER", hand: [] },
  ]);
  const observerPage = await browser.newPage();
  const ownerFailures = watchRendererFailures(page);
  const observerFailures = watchRendererFailures(observerPage);
  let ownerRoomPolls = null;
  let ownerCallsiteObservation = null;
  try {
    const owner = await openPlayer(page, room, 0);
    ownerRoomPolls = countRoomGetPolls(page, room.code);
    const observer = await openPlayer(observerPage, room, 3, { trace: false });
    await Promise.all([beginRenderWindowObservation(page), beginRenderWindowObservation(observerPage)]);
    const played = await postAcceptedAction(request, room, owner, { action: "play_card", cardId: duel.id, targetId: room.players[1].id });
    const event = played.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === duel.id);
    expect(event).toBeTruthy();
    const duelOpeningCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, event, duel, owner.name),
      assertExactPlayedCardH4Face(observerPage, event, duel, owner.name),
    ]);
    expect(new Set(duelOpeningCopies).size, "actor and observer hear the same opening Duel face before a response").toBe(1);
    for (const copy of duelOpeningCopies) {
      expect(copy).toContain(`targeting ${room.players[1].name}.`);
    }
    await Promise.all([
      assertCommittedH4PlayerSegments(page, event.id, [owner.id, room.players[1].id]),
      assertCommittedH4PlayerSegments(observerPage, event.id, [owner.id, room.players[1].id]),
    ]);
    await Promise.all([assertFullPublicJourneyCardFace(page, event.id, duel),
      assertFullPublicJourneyCardFace(observerPage, event.id, duel)]);
    const committedAction = played.room.currentAction;
    const committedActorSeat = room.players.findIndex((player) => player.id === committedAction?.actorId);
    expect(committedAction?.kind).toBe("response");
    expect(committedActorSeat).toBeGreaterThanOrEqual(0);
    if (committedAction.negationWindowId) {
      await settleNegationWindow(request, room, owner, committedAction.negationWindowId);
    }
    // The opening play first passes through its real Negation window. Read the
    // exact committed Duel cursor after that window has closed, before either
    // Duel participant submits a response, so this is the genuine zero-response
    // root projection rather than an unavailable pre-exchange snapshot.
    const zeroResponseState = await stateFor(request, room, owner);
    const openingExchange = zeroResponseState.presentationSnapshot?.duelExchange;
    expect(openingExchange).toMatchObject({
      semantics: "PROVEN",
      root: {
        eventId: event.id,
        resolutionId: event.resolutionId,
        sourceId: owner.id,
        targetId: room.players[1].id,
        cardKind: "Duel",
      },
      responseCount: 0,
      responses: [],
    });
    const targetResponse = await stateFor(request, room, room.players[1]);
    expect(targetResponse.currentAction).toMatchObject({ kind: "response", actorId: room.players[1].id });
    expect(targetResponse.currentAction.legalActions).toContain("respond");
    expect(targetResponse.currentAction.options.find((option) => option.providerId === "card")?.selection?.eligibleCardIds)
      .toContain(targetAttack.id);
    const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${duel.id}"]`);
    await expect(journey).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 20_000 });
    const ownerReflow = await assertScaledRetainedPacReflow(page, {
      eventId: event.id, publicCardId: duel.id, viewerId: owner.id,
    });
    expect(ownerReflow.trace.reason).toBe("same-scene-safe-reflow");
    const observerReflow = await assertScaledRetainedPacReflow(observerPage, {
      eventId: event.id, publicCardId: duel.id, viewerId: observer.id, expectTrace: false,
    });
    expect(observerReflow.trace).toBeNull();
    await assertPublicMiniatureCardFace(page, event, duel, { inspect: true });
    await assertPublicMiniatureCardFace(observerPage, event, duel);
    await assertCommittedPhysicalJourney(page, event, duel, owner.name);
    await assertCommittedPhysicalJourney(observerPage, event, duel, owner.name);
    ownerCallsiteObservation = await beginCaughtRenderCallsiteObservation(page, ownerFailures);
    const answered = await postAcceptedAction(request, room, room.players[1], {
      action: "respond", providerId: "card", cardId: targetAttack.id,
    });
    const attackEvent = answered.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === targetAttack.id);
    expect(attackEvent).toBeTruthy();
    const attackResponseProof = answered.room.presentationSnapshot?.duelExchange?.responses
      .find((response) => response.responseEventId === attackEvent.id);
    expect(attackResponseProof).toMatchObject({
      responseEventId: attackEvent.id,
      responseResolutionId: attackEvent.resolutionId,
      rootEventId: event.id,
      rootResolutionId: event.resolutionId,
      interactionId: openingExchange.interactionId,
      rootFrameId: openingExchange.rootFrameId,
      responseActorId: room.players[1].id,
      decisionActorId: room.players[1].id,
      sourceId: room.players[1].id,
      targetId: owner.id,
      ordinal: 1,
      responseCardKind: "Attack",
    });
    expect(attackResponseProof).not.toHaveProperty("responseCardIds");
    expect(attackEvent.card).toMatchObject({ id: targetAttack.id, kind: "Attack" });
    const duelAttackCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, attackEvent, targetAttack, room.players[1].name),
      assertExactPlayedCardH4Face(observerPage, attackEvent, targetAttack, room.players[1].name),
    ]);
    expect(new Set(duelAttackCopies).size, "Duel actors and observer hear the same exact response Attack face").toBe(1);
    for (const copy of duelAttackCopies) {
      expect(copy).toContain(`in the Duel against ${owner.name}.`);
    }
    await Promise.all([
      assertCommittedH4PlayerSegments(page, attackEvent.id, [room.players[1].id, owner.id]),
      assertCommittedH4PlayerSegments(observerPage, attackEvent.id, [room.players[1].id, owner.id]),
    ]);
    await Promise.all([assertFullPublicJourneyCardFace(page, attackEvent.id, targetAttack),
      assertFullPublicJourneyCardFace(observerPage, attackEvent.id, targetAttack)]);
    await assertCommittedPhysicalJourney(page, attackEvent, targetAttack, room.players[1].name);
    await assertCommittedPhysicalJourney(observerPage, attackEvent, targetAttack, room.players[1].name);
    const ownerResponse = await stateFor(request, room, owner);
    expect(ownerResponse.currentAction).toMatchObject({ kind: "response", actorId: owner.id, requirement: "attack" });
    expect(ownerResponse.currentAction.legalActions).toContain("decline_response");

    const ownerAnswered = await postAcceptedAction(request, room, owner, {
      action: "respond", providerId: "card", cardId: ownerAttack.id,
    });
    const ownerAttackEvent = ownerAnswered.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === ownerAttack.id);
    expect(ownerAttackEvent).toBeTruthy();
    const secondResponseProof = ownerAnswered.room.presentationSnapshot?.duelExchange?.responses
      .find((response) => response.responseEventId === ownerAttackEvent.id);
    expect(secondResponseProof).toMatchObject({
      responseEventId: ownerAttackEvent.id,
      responseResolutionId: ownerAttackEvent.resolutionId,
      rootEventId: event.id,
      rootResolutionId: event.resolutionId,
      interactionId: openingExchange.interactionId,
      rootFrameId: openingExchange.rootFrameId,
      responseActorId: owner.id,
      decisionActorId: owner.id,
      sourceId: owner.id,
      targetId: room.players[1].id,
      ordinal: 2,
      responseCardKind: "Attack",
    });
    const ownerAttackCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, ownerAttackEvent, ownerAttack, owner.name),
      assertExactPlayedCardH4Face(observerPage, ownerAttackEvent, ownerAttack, owner.name),
    ]);
    expect(new Set(ownerAttackCopies).size, "the second committed response stays identical for both viewers").toBe(1);
    for (const copy of ownerAttackCopies) {
      expect(copy).toContain(`in the Duel against ${room.players[1].name}.`);
    }
    await Promise.all([
      assertCommittedH4PlayerSegments(page, ownerAttackEvent.id, [owner.id, room.players[1].id]),
      assertCommittedH4PlayerSegments(observerPage, ownerAttackEvent.id, [owner.id, room.players[1].id]),
    ]);
    await Promise.all([assertFullPublicJourneyCardFace(page, ownerAttackEvent.id, ownerAttack),
      assertFullPublicJourneyCardFace(observerPage, ownerAttackEvent.id, ownerAttack)]);
    await assertCommittedPhysicalJourney(page, ownerAttackEvent, ownerAttack, owner.name);
    await assertCommittedPhysicalJourney(observerPage, ownerAttackEvent, ownerAttack, owner.name);

    const targetResponseAgain = await stateFor(request, room, room.players[1]);
    expect(targetResponseAgain.currentAction).toMatchObject({ kind: "response", actorId: room.players[1].id, requirement: "attack" });
    expect(targetResponseAgain.currentAction.options.find((option) => option.providerId === "card")?.selection?.eligibleCardIds)
      .toContain(targetAttackAgain.id);
    const targetAnsweredAgain = await postAcceptedAction(request, room, room.players[1], {
      action: "respond", providerId: "card", cardId: targetAttackAgain.id,
    });
    const targetAttackAgainEvent = targetAnsweredAgain.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === targetAttackAgain.id);
    expect(targetAttackAgainEvent).toBeTruthy();
    const thirdResponseProof = targetAnsweredAgain.room.presentationSnapshot?.duelExchange?.responses
      .find((response) => response.responseEventId === targetAttackAgainEvent.id);
    expect(thirdResponseProof).toMatchObject({
      responseEventId: targetAttackAgainEvent.id,
      responseResolutionId: targetAttackAgainEvent.resolutionId,
      rootEventId: event.id,
      rootResolutionId: event.resolutionId,
      interactionId: openingExchange.interactionId,
      rootFrameId: openingExchange.rootFrameId,
      responseActorId: room.players[1].id,
      decisionActorId: room.players[1].id,
      sourceId: room.players[1].id,
      targetId: owner.id,
      ordinal: 3,
      responseCardKind: "Attack",
    });
    const targetAttackAgainCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, targetAttackAgainEvent, targetAttackAgain, room.players[1].name),
      assertExactPlayedCardH4Face(observerPage, targetAttackAgainEvent, targetAttackAgain, room.players[1].name),
    ]);
    expect(new Set(targetAttackAgainCopies).size, "the third committed response stays identical for both viewers").toBe(1);
    for (const copy of targetAttackAgainCopies) {
      expect(copy).toContain(`in the Duel against ${owner.name}.`);
    }
    await Promise.all([
      assertCommittedH4PlayerSegments(page, targetAttackAgainEvent.id, [room.players[1].id, owner.id]),
      assertCommittedH4PlayerSegments(observerPage, targetAttackAgainEvent.id, [room.players[1].id, owner.id]),
    ]);
    await Promise.all([assertFullPublicJourneyCardFace(page, targetAttackAgainEvent.id, targetAttackAgain),
      assertFullPublicJourneyCardFace(observerPage, targetAttackAgainEvent.id, targetAttackAgain)]);
    await assertCommittedPhysicalJourney(page, targetAttackAgainEvent, targetAttackAgain, room.players[1].name);
    await assertCommittedPhysicalJourney(observerPage, targetAttackAgainEvent, targetAttackAgain, room.players[1].name);

    await postAcceptedAction(request, room, owner, { action: "decline_response" });
    const damageTrigger = await stateFor(request, room, owner);
    expect(damageTrigger.currentAction).toMatchObject({
      kind: "trigger",
      actorId: owner.id,
      triggerEvent: "damage_suffered",
    });
    expect(damageTrigger.currentAction.triggerOptions.map((option) => option.effectId)).toContain("cao_cao_jianxiong");
    const resolvedDamageTrigger = await postAcceptedAction(request, room, owner, {
      action: "trigger", providerId: "cao_cao_jianxiong",
    });
    expect(resolvedDamageTrigger.room.myHand.map((heldCard) => heldCard.id)).toContain(duel.id);
    const ownerHandIds = resolvedDamageTrigger.room.myHand.map((heldCard) => heldCard.id);
    const acquisitionStage = page.locator('[data-private-hand-arrival-stage="true"]');
    const acquiredFace = acquisitionStage.locator(".private-draw-row > .played-card");
    await expect.poll(() => privateArrivalSurface(page, [duel.id]), {
      timeout: 20_000, intervals: [100, 250, 500],
    }).toMatch(/^(stage|hand)$/);
    const firstSurface = await privateArrivalSurface(page, [duel.id]);
    if (firstSurface === "stage") {
      await expect(acquisitionStage).toHaveAttribute("data-private-hand-arrival-card-count", "1");
      await expect(acquiredFace).toBeVisible();
      await expect(page.locator(`[data-hand-card-id="${duel.id}"]`)).toHaveCount(0);
    } else {
      await expect(acquisitionStage).toHaveCount(0);
      await expect(page.locator(`[data-hand-card-id="${duel.id}"]`)).toHaveCount(1);
    }
    await expect(observerPage.locator('[data-private-hand-arrival-stage="true"]')).toHaveCount(0);
    await expect(observerPage.locator(`[data-hand-card-id="${duel.id}"]`)).toHaveCount(0);
    await expect(observerPage.locator(".game-shell")).not.toContainText(duel.id);
    const pollsAtArrival = ownerRoomPolls.count;
    await expect.poll(() => ownerRoomPolls.count, { timeout: 12_000, intervals: [100, 250, 500] }).toBeGreaterThanOrEqual(pollsAtArrival + 2);
    await expect(page.locator('[data-private-hand-arrival-stage="true"]')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator(`.local-hand-rail [data-hand-card-id="${duel.id}"]`)).toHaveCount(1, { timeout: 10_000 });
    const returnedOwnerHandIds = await page.locator(".local-hand-rail [data-hand-card-id]").evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-hand-card-id")));
    expect(new Set(returnedOwnerHandIds)).toEqual(new Set(ownerHandIds));
    const pollsAfterReturn = ownerRoomPolls.count;
    await expect.poll(() => ownerRoomPolls.count, { timeout: 12_000, intervals: [100, 250, 500] }).toBeGreaterThanOrEqual(pollsAfterReturn + 2);
    await expect(page.locator(`.local-hand-rail [data-hand-card-id="${duel.id}"]`)).toHaveCount(1);
    const continued = await stateFor(request, room, owner);
    expect(continued.currentAction.actorId).toBe(owner.id);
    expect(continued.currentAction.legalActions).toContain("end_turn");
    const ended = await postAcceptedAction(request, room, owner, { action: "end_turn" });
    expect(ended.room.turnSeat).toBe(1);
    await assertNoRendererFailure(page, ownerFailures);
    await assertNoRendererFailure(observerPage, observerFailures);
  } finally {
    await ownerCallsiteObservation?.stop?.();
    await Promise.all([stopRenderWindowObservation(page), stopRenderWindowObservation(observerPage)]);
    await observerPage.close();
    ownerRoomPolls?.stop();
  }
});

test("a committed non-damage Hero HP loss is rendered as exactly one visible React H4", async ({ page, request }) => {
  const attack = { id: "h4-pan-feng-attack", kind: "Attack", suit: "♠", rank: "7" };
  const targetSecret = { id: "h4-pan-feng-target-secret", kind: "Peach", suit: "♥", rank: "8" };
  const otherSecret = { id: "h4-pan-feng-other-secret", kind: "Dodge", suit: "♣", rank: "9" };
  const seeded = await request.post(`${API}/__test/seed-playing-game`, {
    data: {
      phase: "play",
      turnSeat: 0,
      players: [
        { name: "H4 PAN FENG", role: "Lord", hero: "pan-feng", hp: 3, maxHp: 4, hand: [attack] },
        { name: "H4 TARGET", role: "Loyalist", hero: "zhao-yun", hp: 4, maxHp: 4, hand: [targetSecret] },
        { name: "H4 OBSERVER", role: "Rebel", hero: "simayi", hp: 4, maxHp: 4, hand: [] },
        { name: "H4 FOURTH", role: "Renegade", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [otherSecret] },
      ],
    },
  });
  if (!seeded.ok()) throw new Error(`H4 room seed failed: ${await seeded.text()}`);
  const room = await seeded.json();
  const actor = room.players[0];
  const target = room.players[1];
  const observer = room.players[2];

  await page.setViewportSize({ width: 440, height: 894 });
  await page.addInitScript(({ code, token, name }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
  }, { code: room.code, token: observer.token, name: observer.name });
  await page.goto(`${API}/`);
  await expect(page.locator(".game-shell")).toBeVisible();

  const attackResponse = await request.post(`${API}/api/rooms`, {
    data: { action: "play_card", code: room.code, token: actor.token, cardId: attack.id, targetId: target.id },
  });
  if (!attackResponse.ok()) throw new Error(`Pan Feng Attack failed: ${await attackResponse.text()}`);
  const dodgeResponse = await request.post(`${API}/api/rooms`, {
    data: { action: "decline_response", code: room.code, token: target.token },
  });
  if (!dodgeResponse.ok()) throw new Error(`Attack response failed: ${await dodgeResponse.text()}`);
  const committedStateResponse = await request.get(`${API}/api/rooms?code=${room.code}&token=${observer.token}`);
  expect(committedStateResponse.ok()).toBeTruthy();
  const committedState = await committedStateResponse.json();
  const lossEvent = committedState.timeline.find((event) => event.publicFact?.committedOutcome?.changes?.some((change) =>
    change.kind === "HP_LOST_TO_EFFECT" && change.playerId === actor.id));
  expect(lossEvent, "the server committed Pan Feng's actual HP loss to the public timeline").toBeTruthy();
  expect(lossEvent.publicFact.committedOutcome.changes).toEqual([
    { kind: "HP_LOST_TO_EFFECT", playerId: actor.id, amount: 1 },
  ]);

  const eventId = lossEvent.id;
  const h4 = page.locator(`[data-public-card-announcement-event-id="${eventId}"]`);
  const renderedH4 = page.locator(`[data-public-h4-event-id="${eventId}"]`);
  await expect(h4).toHaveCount(1, { timeout: 15_000 });
  await expect(h4).toBeVisible();
  await expect(renderedH4).toHaveCount(1);
  await expect(renderedH4).toBeVisible();
  await expect(renderedH4).toHaveAttribute("data-public-h4-owner", /^(PublicCardDisplay|PublicInteractionAnnouncementLayer)$/);
  await expect(renderedH4).toHaveAttribute("data-public-h4-public-sequence", String(lossEvent.publicSequence));
  await expect(h4).toHaveAttribute("role", "status");
  await expect(h4).toHaveAttribute("aria-live", "polite");
  await expect(h4).toContainText(actor.name);
  await expect(h4).toContainText("Axe of Insanity");
  await expect(h4).toContainText("lost 1 HP to an effect");
  await expect(page.locator('[data-public-card-announcement="true"]:visible')).toHaveCount(1);
  for (const secretCard of [targetSecret, otherSecret]) {
    await expect(page.locator(".game-shell")).not.toContainText(secretCard.id);
  }
});

test("real four, five and six-card Hands use the same proportional rank and suit mark", async ({ page, browser, request }) => {
  test.setTimeout(60_000);
  const expectedNames = {
    DrawTwo: "Something Out of Nothing",
    Overindulgence: "Overindulgence",
    RockCleavingAxe: "Rock Cleaving Axe",
    Attack: "Attack",
    Dodge: "Dodge",
    Peach: "Peach",
  };
  const cardKinds = ["DrawTwo", "Overindulgence", "RockCleavingAxe", "Attack", "Dodge", "Peach"];
  const createHand = (size, seat) => cardKinds.slice(0, size).map((kind, index) =>
    card(kind, `ux3-t4-hand-${seat}-${index}`, ["♦", "♣", "♠", "♥", "♣", "♦"][index], ["8", "J", "5", "7", "9", "3"][index]));
  const hands = [createHand(6, 0), createHand(5, 1), createHand(4, 2)];
  const room = await seedNormalPlayRoom(request, [
    { name: "T4 SIX CARD HAND", hand: hands[0] },
    { name: "T4 FIVE CARD HAND", hand: hands[1] },
    { name: "T4 FOUR CARD HAND", hand: hands[2] },
    { name: "T4 HAND OBSERVER", hand: [] },
  ]);
  const handPages = [page, await browser.newPage(), await browser.newPage()];
  const rendererFailures = handPages.map(watchRendererFailures);
  try {
    for (const [seat, handPage] of handPages.entries()) {
      const player = await openPlayer(handPage, room, seat, { viewport: { width: 390, height: 844 } });
      const dock = handPage.locator(`.local-player-dock[data-player-anchor="${player.id}"]`);
      const physicalHand = dock.locator(".local-hand-rail .game-card");
      await expect(physicalHand).toHaveCount(hands[seat].length);
      for (const [index, heldCard] of hands[seat].entries()) {
        const face = dock.locator(`[data-hand-card-id="${heldCard.id}"] .game-card`);
        await expect(face.locator(":scope > .card-name-mark")).toHaveText(expectedNames[heldCard.kind]);
        await expect(face.locator(":scope > .card-rank-suit")).toContainText(`${heldCard.rank}${heldCard.suit}`);
        await assertCardRankSuitCornerAnchor(face, `real ${hands[seat].length}-card Hand ${heldCard.kind}`);
        await assertCanonicalCardMarkGeometry(face, `real ${hands[seat].length}-card Hand ${heldCard.kind}`);
        if (seat === 0 && index === 2) {
          await expect(face).toBeEnabled();
          await face.click();
          await expect(dock.locator(`[data-hand-card-id="${heldCard.id}"]`)).toHaveAttribute("data-card-selected", "true");
          await assertCanonicalCardMarkGeometry(face, "selected real six-card Hand Rock Cleaving Axe");
        }
      }
      await assertNoRendererFailure(handPage, rendererFailures[seat]);
    }
  } finally {
    await Promise.all(handPages.slice(1).map((handPage) => handPage.close()));
  }
});

test("real Attack and Dodge keep the committed physical Journey rendered for actor and responder", async ({ page, browser, request }) => {
  test.setTimeout(75_000);
  const attack = card("Attack", "ux3-hotfix-attack", "♠", "7");
  const dodge = card("Dodge", "ux3-hotfix-dodge", "♥", "8");
  const room = await seedNormalPlayRoom(request, [
    { name: "HOTFIX ATTACKER", hand: [attack] },
    { name: "HOTFIX DEFENDER", hand: [dodge] },
    { name: "HOTFIX THIRD", hand: [] },
    { name: "HOTFIX FOURTH", hand: [] },
  ]);
  const defenderPage = await browser.newPage();
  const attackerFailures = watchRendererFailures(page);
  const defenderFailures = watchRendererFailures(defenderPage);
  try {
    const moveViewport = { width: 521, height: 894 };
    const attacker = await openPlayer(page, room, 0, { viewport: moveViewport });
    const defender = await openPlayer(defenderPage, room, 1, { trace: false, viewport: moveViewport });
    await Promise.all([installAttackRevealProofProbe(page), installAttackRevealProofProbe(defenderPage)]);
    const attackerDock = page.locator(`.local-player-dock[data-player-anchor="${attacker.id}"]`);
    const defenderDock = defenderPage.locator(`.local-player-dock[data-player-anchor="${defender.id}"]`);
    const attackCard = attackerDock.locator(`[data-hand-card-id="${attack.id}"] .game-card`);
    const dodgeHandCard = defenderDock.locator(`[data-hand-card-id="${dodge.id}"] .game-card`);
    await Promise.all([
      assertCardRankSuitCornerAnchor(attackCard, "real Hand Attack"),
      assertCardRankSuitCornerAnchor(dodgeHandCard, "real Hand Dodge"),
      assertCanonicalCardMarkGeometry(attackCard, "real Hand Attack"),
      assertCanonicalCardMarkGeometry(dodgeHandCard, "real Hand Dodge"),
      installCardRankSuitMoveProbe(page, attack.id),
      installCardRankSuitMoveProbe(defenderPage, attack.id),
    ]);
    await expect(attackCard).toBeEnabled();
    await attackCard.click();
    await page.getByRole("button", { name: `Select ${defender.name}`, exact: true }).click({ position: { x: 8, y: 8 } });
    const confirmAttack = attackerDock.locator('[data-console-surface="local-operation"] button.primary');
    await expect(confirmAttack).toBeEnabled();
    const attackSubmission = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "play_card"
      && response.request().postDataJSON()?.cardId === attack.id);
    await confirmAttack.click();
    const attackResponse = await attackSubmission;
    expect(attackResponse.ok()).toBeTruthy();
    expect(attackResponse.request().postDataJSON()).toMatchObject({
      action: "play_card", code: room.code, token: attacker.token, cardId: attack.id, targetId: defender.id,
    });
    const played = await attackResponse.json();
    const rootEvent = played.room.timeline.find((event) => event.type === "card" && event.card?.id === attack.id);
    expect(rootEvent).toBeTruthy();
    await Promise.all([assertFirstFullSizeAttackReveal(page, rootEvent.id),
      assertFirstFullSizeAttackReveal(defenderPage, rootEvent.id)]);
    await Promise.all([assertFullPublicJourneyCardFace(page, rootEvent.id, attack),
      assertFullPublicJourneyCardFace(defenderPage, rootEvent.id, attack)]);
    const attackOpeningCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, rootEvent, attack, attacker.name),
      assertExactPlayedCardH4Face(defenderPage, rootEvent, attack, attacker.name),
    ]);
    expect(new Set(attackOpeningCopies).size, "attacker and responder hear the same exact opening Attack face").toBe(1);
    await assertCommittedPhysicalJourney(page, rootEvent, attack, attacker.name);
    await assertCommittedPhysicalJourney(defenderPage, rootEvent, attack, attacker.name);
    await assertNoRendererFailure(page, attackerFailures);
    await assertNoRendererFailure(defenderPage, defenderFailures);

    for (const viewer of [page, defenderPage]) {
      const journey = viewer.locator(`.public-card-journey-card[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-card-id="${attack.id}"]`);
      await expect(journey).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 20_000 });
      await assertCardRankSuitMoveProbe(viewer, rootEvent.id, attack.id, `Attack ${viewer === page ? "actor" : "responder"} face`);
      const pac = viewer.locator(".play-table [data-public-activity-chip='true']");
      await expect(pac).toBeVisible();
      expect(await pac.getAttribute("data-public-activity-kind")).not.toBe("turn");
      await assertCurrentPacGeneration(viewer, { eventId: rootEvent.id, cardId: attack.id, phase: "parked",
        viewerId: viewer === page ? attacker.id : defender.id });
      await assertPublicMiniatureCardFace(viewer, rootEvent, attack, { inspect: true });
    }
    const defenderState = await stateFor(request, room, defender);
    expect(defenderState.currentAction.legalActions).toContain("respond");
    await Promise.all([
      installCardRankSuitMoveProbe(page, dodge.id),
      installCardRankSuitMoveProbe(defenderPage, dodge.id),
    ]);
    const answered = await postAcceptedAction(request, room, defender, { action: "respond", providerId: "card", cardId: dodge.id });
    const responseEvent = answered.room.timeline.find((event) => event.type === "card" && event.card?.id === dodge.id);
    expect(responseEvent).toBeTruthy();
    await Promise.all([assertFirstFullSizeAttackReveal(page, responseEvent.id),
      assertFirstFullSizeAttackReveal(defenderPage, responseEvent.id)]);
    await Promise.all([assertFullPublicJourneyCardFace(page, responseEvent.id, dodge),
      assertFullPublicJourneyCardFace(defenderPage, responseEvent.id, dodge)]);
    const dodgeOpeningCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, responseEvent, dodge, defender.name),
      assertExactPlayedCardH4Face(defenderPage, responseEvent, dodge, defender.name),
    ]);
    expect(new Set(dodgeOpeningCopies).size, "attacker and responder hear the same exact physical Dodge face").toBe(1);
    for (const viewer of [page, defenderPage]) {
      const responseJourney = viewer.locator(`.public-card-journey-card[data-public-card-journey-event-id="${responseEvent.id}"][data-public-card-journey-card-id="${dodge.id}"]`);
      await expect(responseJourney).toHaveCount(1, { timeout: 20_000 });
      await expect(responseJourney.locator(".played-card")).toBeVisible();
      await expect(responseJourney).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 20_000 });
      await assertCardRankSuitMoveProbe(viewer, responseEvent.id, dodge.id, `Dodge ${viewer === page ? "actor" : "responder"} face`);
      await assertPublicMiniatureCardFace(viewer, responseEvent, dodge, { inspect: viewer === page });
      await assertNoRendererFailure(viewer, viewer === page ? attackerFailures : defenderFailures);
    }
    const afterDodge = await stateFor(request, room, attacker);
    expect(afterDodge.currentAction.actorId).toBe(attacker.id);
    expect(afterDodge.currentAction.legalActions).toContain("end_turn");
    const ended = await postAcceptedAction(request, room, attacker, { action: "end_turn" });
    expect(ended.room.turnSeat).toBe(1);
    expect(await defenderPage.evaluate(() => sessionStorage.getItem("wtk.game-ux-trace.document.v2"))).toBeNull();
  } finally {
    await Promise.all([page.evaluate(() => window.__ux3AttackRevealProof?.stop?.()).catch(() => {}),
      defenderPage.evaluate(() => window.__ux3AttackRevealProof?.stop?.()).catch(() => {})]);
    await defenderPage.close();
  }
});

test("T5 same-turn Judgement H4 never returns over later Equipment and Attack/Dodge", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const firstAttack = card("Attack", "ux3-t5-stale-judgement-root", "♠", "A");
  const secondAttack = card("Attack", "ux3-t5-stale-judgement-followup", "♣", "8");
  const kirinBow = card("KirinBow", "ux3-t5-stale-judgement-equipment", "♦", "K");
  const dodge = card("Dodge", "ux3-t5-stale-judgement-response", "♥", "7");
  const judgementCard = card("Dodge", "ux3-t5-stale-judgement-result", "♦", "9");
  const room = await seedNormalPlayRoom(request, [
    { name: "T5 TURN OWNER", hero: "zhang-fei", hand: [firstAttack, kirinBow, secondAttack] },
    { name: "T5 STAUCHNESS", hero: "xiahou-dun", hp: 3, maxHp: 3, hand: [] },
    { name: "T5 DODGE TARGET", hero: "simayi", hand: [] },
    { name: "T5 DODGE PLAYER", hero: "zhao-yun", hand: [dodge] },
  ], [judgementCard]);
  const judgeOwnerPage = await browser.newPage();
  try {
    const actor = await openPlayer(page, room, 0, { viewport: { width: 440, height: 894 } });
    const stauchnessOwner = await openPlayer(judgeOwnerPage, room, 1, { trace: false, viewport: { width: 440, height: 894 } });
    await beginPublicH4OwnerSampler(page);

    const firstPlay = await postAcceptedAction(request, room, actor, {
      action: "play_card", cardId: firstAttack.id, targetId: stauchnessOwner.id,
    });
    expect(firstPlay.room.turnSeat).toBe(actor.seat);
    const responseWindow = await stateFor(request, room, stauchnessOwner);
    expect(responseWindow.currentAction.legalActions).toContain("decline_response");
    await postAcceptedAction(request, room, stauchnessOwner, { action: "decline_response" });

    const stauchnessWindow = await stateFor(request, room, stauchnessOwner);
    expect(stauchnessWindow.currentAction.kind).toBe("trigger");
    expect(stauchnessWindow.currentAction.triggerOptions.map((option) => option.effectId)).toContain("xiahou_dun_ganglie");
    const judged = await postAcceptedAction(request, room, stauchnessOwner, {
      action: "trigger", providerId: "xiahou_dun_ganglie",
    });
    const judgement = judged.room.presentationSnapshot.publicJudgementPresentations.find((entry) => entry.purpose === "ganglie");
    expect(judgement, "the actual Stauchness action produces a canonical Judgement presentation").toBeTruthy();
    const judgementH4 = page.locator(`[data-public-h4-event-id="${judgement.eventId}"]`);
    await expect(judgementH4).toBeVisible({ timeout: 15_000 });
    await expect(judgementH4).toContainText("9♦");
    await expect(judgementH4).toContainText("Match.");
    await expect(page.locator(".play-table [data-public-card-announcement='true']:visible")).toHaveCount(1);

    const sourceDecision = await stateFor(request, room, actor);
    expect(sourceDecision.currentAction.kind).toBe("trigger");
    await postAcceptedAction(request, room, actor, {
      action: "trigger", providerId: "xiahou_dun_ganglie", choice: "take_damage",
    });

    const equipped = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: kirinBow.id });
    const equipmentEvent = equipped.room.timeline.find((event) => event.type === "card" && event.card?.id === kirinBow.id);
    expect(equipmentEvent, "the same actor turn commits the later Equipment event").toBeTruthy();
    expect(equipmentEvent.publicSequence).toBeGreaterThan(judgement.order);
    const equipmentH4 = page.locator(`[data-public-h4-event-id="${equipmentEvent.id}"]`);
    await expect(equipmentH4).toBeVisible({ timeout: 15_000 });
    await expect(equipmentH4).toContainText("Kirin Bow");
    const equipmentVisibleAt = await page.evaluate(() => Math.round(performance.now()));
    await expect(page.locator(`[data-public-h4-event-id="${judgement.eventId}"]:visible`)).toHaveCount(0);
    await expect(page.locator(".play-table [data-public-card-announcement='true']:visible")).toHaveCount(1);

    const playedFollowup = await postAcceptedAction(request, room, actor, {
      action: "play_card", cardId: secondAttack.id, targetId: room.players[3].id,
    });
    const dodgeWindow = await stateFor(request, room, room.players[3]);
    expect(dodgeWindow.currentAction.legalActions).toContain("respond");
    const answered = await postAcceptedAction(request, room, room.players[3], {
      action: "respond", providerId: "card", cardId: dodge.id,
    });
    const dodgeEvent = answered.room.timeline.find((event) => event.type === "card" && event.card?.id === dodge.id);
    expect(dodgeEvent, "the later same-turn Dodge has its own committed public event").toBeTruthy();
    expect(dodgeEvent.publicSequence).toBeGreaterThan(equipmentEvent.publicSequence);
    const dodgeH4 = page.locator(`[data-public-h4-event-id="${dodgeEvent.id}"]`);
    await expect(dodgeH4).toBeVisible({ timeout: 15_000 });
    await expect(dodgeH4).toContainText("7♥ Dodge");
    await expect(page.locator(`[data-public-h4-event-id="${judgement.eventId}"]:visible`)).toHaveCount(0);
    await expect(page.locator(".play-table [data-public-card-announcement='true']:visible")).toHaveCount(1);

    const afterDodge = await stateFor(request, room, actor);
    expect(afterDodge.currentAction.actorId).toBe(actor.id);
    expect(afterDodge.currentAction.legalActions).toContain("end_turn");
    await page.waitForTimeout(7_000);
    const samples = await page.evaluate(() => {
      window.__ux3T5PublicH4Sampler?.stop?.();
      return window.__ux3T5PublicH4Sampler?.read?.() ?? [];
    });
    expect(samples.length).toBeGreaterThan(20, "the test samples H4 after the queue and visible-event dwell settle");
    expect(samples.every((sample) => sample.owners.length <= 1), "at most one public H4 owner is visible at every sampled frame").toBe(true);
    expect(samples.some((sample) => sample.owners.some((entry) => entry.eventId === dodgeEvent.id && entry.text.includes("7♥ Dodge"))),
      "the real response event ID and copy reach the existing Browser renderer").toBe(true);
    expect(samples.filter((sample) => sample.atMs >= equipmentVisibleAt)
      .every((sample) => sample.owners.every((entry) => entry.eventId !== judgement.eventId)),
      "the old Judgement event never reappears after later same-turn semantic events").toBe(true);
    expect(playedFollowup.room.turnSeat).toBe(actor.seat, "the Attack remains inside the original actor turn");
  } finally {
    await page.evaluate(() => window.__ux3T5PublicH4Sampler?.stop?.()).catch(() => {});
    await judgeOwnerPage.close();
  }
});

test("real phone Bumper Harvest parks a compact history thumbnail with readable name and exact inspection", async ({ page, request }) => {
  const harvest = card("BumperHarvest", "ux3-visual-v2-harvest", "♥", "10");
  const room = await seedNormalPlayRoom(request, [
    { name: "VISUAL HARVEST OWNER", hand: [harvest] },
    { name: "VISUAL HARVEST TARGET", hand: [card("Attack", "ux3-visual-v2-harvest-target", "♠", "9")] },
    { name: "VISUAL HARVEST THIRD", hand: [card("Dodge", "ux3-visual-v2-harvest-third", "♦", "8")] },
    { name: "VISUAL HARVEST FOURTH", hand: [card("Peach", "ux3-visual-v2-harvest-fourth", "♣", "6")] },
  ], [
    card("Attack", "ux3-visual-v2-harvest-deck-1", "♣", "A"),
    card("Dodge", "ux3-visual-v2-harvest-deck-2", "♦", "K"),
    card("Peach", "ux3-visual-v2-harvest-deck-3", "♥", "Q"),
    card("Negation", "ux3-visual-v2-harvest-deck-4", "♠", "J"),
  ]);
  const owner = await openPlayer(page, room, 0);
  const result = await postAcceptedAction(request, room, owner, { action: "play_card", cardId: harvest.id });
  const event = result.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === harvest.id);
  expect(event).toBeTruthy();
  await assertExactPlayedCardH4Face(page, event, harvest, owner.name);
  const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${harvest.id}"]`);
  await expect(journey).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 20_000 });
  await expect(journey).toHaveAttribute("data-public-card-compact-response", "true");
  const harvestChoices = page.locator(".harvest-card-choice");
  await expect.poll(async () => await harvestChoices.count(), { timeout: 5_000 }).toBeGreaterThan(0);
  await assertCanonicalCardMarkGeometry(harvestChoices.first().locator(":scope > .played-card"), "real Harvest choice face");
  await expect(harvestChoices.first().locator(".harvest-card-info")).toHaveAccessibleName(/^Details for /);
  await assertPublicMiniatureCardFace(page, event, harvest, { inspect: true });
});

test("Attack response stays usable during reveal while the next Play and End wait for resolution", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const attack = card("Attack", "ux3-pace-follow-up-attack", "♠", "7");
  const weapon = card("ZhugeCrossbow", "ux3-pace-follow-up-equipment", "♣", "A");
  const dodge = card("Dodge", "ux3-pace-legal-dodge", "♥", "8");
  const room = await seedNormalPlayRoom(request, [
    { name: "PACE ATTACKER", hand: [attack, weapon] },
    { name: "PACE RESPONDER", hand: [dodge] },
    { name: "PACE THIRD", hand: [] },
    { name: "PACE FOURTH", hand: [] },
  ]);
  const defenderPage = await browser.newPage();
  const attackerFailures = watchRendererFailures(page);
  const defenderFailures = watchRendererFailures(defenderPage);
  const gameplayPosts = [];
  for (const viewer of [page, defenderPage]) {
    viewer.on("request", (outgoing) => {
      if (outgoing.url() !== `${API}/api/rooms` || outgoing.method() !== "POST") return;
      try {
        const payload = outgoing.postDataJSON();
        if (payload?.code === room.code && ["play_card", "respond", "end_turn", "trigger", "serpent_spear_attack"].includes(payload.action)) {
          gameplayPosts.push({ action: payload.action, cardId: payload.cardId ?? null });
        }
      } catch { /* Ignore non-JSON transport probes. */ }
    });
  }
  try {
    const attacker = await openPlayer(page, room, 0);
    const defender = await openPlayer(defenderPage, room, 1, { trace: false });
    const attackerDock = page.locator(`.local-player-dock[data-player-anchor="${attacker.id}"]`);
    const defenderDock = defenderPage.locator(`.local-player-dock[data-player-anchor="${defender.id}"]`);
    const attackCard = attackerDock.locator(`[data-hand-card-id="${attack.id}"] .game-card`);
    await attackCard.click();
    await page.getByRole("button", { name: `Select ${defender.name}`, exact: true }).click({ position: { x: 8, y: 8 } });
    const attackConfirm = attackerDock.locator('[data-console-surface="local-operation"] button.primary');
    await expect(attackConfirm).toBeEnabled();
    const attackResponsePromise = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "play_card"
      && response.request().postDataJSON()?.cardId === attack.id);
    await attackConfirm.click();
    const attackResponse = await attackResponsePromise;
    expect(attackResponse.ok()).toBeTruthy();
    const played = await attackResponse.json();
    const rootEvent = played.room.timeline.find((event) => event.type === "card" && event.card?.id === attack.id);
    expect(rootEvent).toBeTruthy();
    const defenderRootJourney = defenderPage.locator(`.public-card-journey-card[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-card-id="${attack.id}"]`);
    await expect(defenderRootJourney).toBeVisible();
    await expect(defenderRootJourney).toHaveAttribute("data-public-card-journey-phase", /^(reveal|move)$/);
    await assertExactPlayedCardH4Face(defenderPage, rootEvent, attack, attacker.name);
    await expect(defenderRootJourney).toHaveAttribute("data-public-card-journey-phase", /^(reveal|move)$/);

    const dodgeCard = defenderDock.locator(`[data-hand-card-id="${dodge.id}"] .game-card`);
    await expect(dodgeCard).toBeEnabled();
    await dodgeCard.click();
    const dodgeConfirm = defenderDock.locator('[data-console-surface="local-operation"] button.primary');
    await expect(dodgeConfirm).toBeEnabled();
    const dodgeResponsePromise = defenderPage.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "respond"
      && response.request().postDataJSON()?.cardId === dodge.id);
    await dodgeConfirm.click();
    const dodgeResponse = await dodgeResponsePromise;
    expect(dodgeResponse.ok()).toBeTruthy();
    const answered = await dodgeResponse.json();
    const responseEvent = answered.room.timeline.find((event) => event.type === "card" && event.card?.id === dodge.id);
    expect(responseEvent).toBeTruthy();
    await expect(page.locator(".game-shell")).toHaveAttribute("data-current-action-actor-id", attacker.id);

    const weaponCard = attackerDock.locator(`[data-hand-card-id="${weapon.id}"] .game-card`);
    await expect(weaponCard).toBeEnabled();
    await weaponCard.click();
    const playConfirm = attackerDock.locator('[data-console-surface="local-operation"] button.primary');
    await expect(attackerDock.locator(`[data-hand-card-id="${weapon.id}"]`)).toHaveAttribute("data-card-selected", "true");
    await expect(playConfirm).toBeDisabled();
    await expect(playConfirm).toHaveAttribute("data-next-operation-commit-block-reason", "current-operation-presentation-pending");
    expect(gameplayPosts).toEqual([{ action: "play_card", cardId: attack.id }, { action: "respond", cardId: dodge.id }]);

    // The journey owner may retire the node immediately after its actual arrival.
    // Observe the gate's public consumer state instead of waiting for ephemeral DOM.
    await expect(playConfirm).toBeEnabled({ timeout: 20_000 });
    const weaponResponsePromise = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "play_card"
      && response.request().postDataJSON()?.cardId === weapon.id);
    await playConfirm.click();
    const weaponResponse = await weaponResponsePromise;
    expect(weaponResponse.ok()).toBeTruthy();
    const equipped = await weaponResponse.json();
    const equipmentEvent = equipped.room.timeline.find((event) => event.type === "card" && event.card?.id === weapon.id);
    expect(equipmentEvent).toBeTruthy();
    const equipmentJourney = page.locator(`.public-card-journey-card[data-public-zone-transition-event-id="${equipmentEvent.id}"]`);
    await expect(equipmentJourney).toBeVisible();
    const endButton = attackerDock.locator("button.end");
    await expect(endButton).toBeDisabled();
    await expect(endButton).toHaveAttribute("data-next-operation-commit-block-reason", "current-operation-presentation-pending");
    await expect(endButton).toBeEnabled({ timeout: 20_000 });
    await endButton.click();
    const endConfirmation = page.locator('[data-end-turn-confirmation="true"]');
    await expect(endConfirmation.getByRole("button", { name: "Confirm End", exact: true })).toBeEnabled();
    const endResponsePromise = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "end_turn");
    await endConfirmation.getByRole("button", { name: "Confirm End", exact: true }).click();
    const ended = await endResponsePromise;
    expect(ended.ok()).toBeTruthy();
    expect((await ended.json()).room.turnSeat).toBe(1);
    expect(gameplayPosts).toEqual([
      { action: "play_card", cardId: attack.id },
      { action: "respond", cardId: dodge.id },
      { action: "play_card", cardId: weapon.id },
      { action: "end_turn", cardId: null },
    ]);
    await assertNoRendererFailure(page, attackerFailures);
    await assertNoRendererFailure(defenderPage, defenderFailures);
  } finally {
    await defenderPage.close();
  }
});

test("real DrawTwo and Negation keep the public physical Journey and H4 through response resolution", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  const drawTwo = card("DrawTwo", "ux3-hotfix-draw-two", "♦", "Q");
  const negation = card("Negation", "ux3-hotfix-negation", "♣", "2");
  const room = await seedNormalPlayRoom(request, [
    { name: "HOTFIX DRAWER", hand: [drawTwo] },
    { name: "HOTFIX NEGATOR", hand: [negation] },
    { name: "HOTFIX PASSER", hand: [] },
    { name: "HOTFIX OBSERVER", hand: [] },
  ], [card("Attack", "ux3-hotfix-draw-pile-a"), card("Dodge", "ux3-hotfix-draw-pile-b", "♥")]);
  const observerPage = await browser.newPage();
  await installPublicDrawJourneyObservation(page);
  await installPublicDrawJourneyObservation(observerPage);
  const sourceFailures = watchRendererFailures(page);
  const observerFailures = watchRendererFailures(observerPage);
  try {
    const source = await openPlayer(page, room, 0);
    const negator = room.players[1];
    const passer = room.players[2];
    const observer = await openPlayer(observerPage, room, 3, { trace: false });
    const played = await postAcceptedAction(request, room, source, { action: "play_card", cardId: drawTwo.id });
    const rootEvent = played.room.timeline.find((event) => event.type === "card" && event.card?.id === drawTwo.id);
    const rootWindowId = played.room.currentAction?.negationWindowId;
    expect(rootEvent).toBeTruthy();
    expect(rootWindowId).toBeTruthy();
    const drawTwoOpeningCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, rootEvent, drawTwo, source.name),
      assertExactPlayedCardH4Face(observerPage, rootEvent, drawTwo, source.name),
    ]);
    expect(new Set(drawTwoOpeningCopies).size, "actor and observer hear the exact public DrawTwo face before the effect resolves").toBe(1);
    await Promise.all([assertFullPublicJourneyCardFace(page, rootEvent.id, drawTwo),
      assertFullPublicJourneyCardFace(observerPage, rootEvent.id, drawTwo)]);
    const heldRootWindow = await request.post(`${API}/__test/negation-window-clock`, {
      data: { code: room.code, windowId: rootWindowId, mode: "hold" },
    });
    expect(heldRootWindow.ok()).toBeTruthy();
    const rootJourney = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-card-id="${drawTwo.id}"]`);
    await expect(rootJourney).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 20_000 });
    await assertPublicMiniatureCardFace(page, rootEvent, drawTwo, { inspect: true });
    await expect(page.locator(".public-draw-journey")).toHaveCount(0);
    await expect(observerPage.locator(".public-draw-journey")).toHaveCount(0);
    await assertNoRendererFailure(observerPage, observerFailures);
    await assertNoRendererFailure(page, sourceFailures);
    await assertCommittedPhysicalJourney(page, rootEvent, drawTwo, source.name);
    await assertCommittedPhysicalJourney(observerPage, rootEvent, drawTwo, source.name);
    await Promise.all([assertCurrentPacGeneration(page, { eventId: rootEvent.id, cardId: drawTwo.id, phase: "parked", viewerId: source.id }),
      assertCurrentPacGeneration(observerPage, { eventId: rootEvent.id, cardId: drawTwo.id, phase: "parked", viewerId: observer.id })]);

    const passState = await stateFor(request, room, passer);
    expect(passState.currentAction.legalActions).toContain("decline_response");
    expect(passState.currentAction.negationWindowId).toBe(rootWindowId);
    await postAcceptedAction(request, room, passer, {
      action: "decline_response", context: { windowId: passState.currentAction.negationWindowId },
    });
    const negatorState = await stateFor(request, room, negator);
    expect(negatorState.currentAction.actorId).toBe(negator.id);
    expect(negatorState.currentAction.options).toContainEqual(expect.objectContaining({ providerId: "negation_card" }));
    const answered = await postAcceptedAction(request, room, negator, {
      action: "respond", providerId: "negation_card", cardId: negation.id,
      context: { windowId: negatorState.currentAction.negationWindowId },
    });
    expect(answered.room.pendingNegation?.submitted).toBe(true);
    await settleNegationWindow(request, room, source, rootWindowId);

    const counterState = await stateFor(request, room, observer);
    const counterWindowId = counterState.currentAction?.negationWindowId;
    expect(counterWindowId).toBeTruthy();
    const heldCounterWindow = await request.post(`${API}/__test/negation-window-clock`, {
      data: { code: room.code, windowId: counterWindowId, mode: "hold" },
    });
    expect(heldCounterWindow.ok()).toBeTruthy();
    const negationEvent = counterState.timeline.find((event) => event.type === "card" && event.card?.id === negation.id);
    expect(negationEvent).toBeTruthy();
    const negationCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, negationEvent, negation, negator.name),
      assertExactPlayedCardH4Face(observerPage, negationEvent, negation, negator.name),
    ]);
    expect(new Set(negationCopies).size, "actor and observer hear the exact physical Negation face").toBe(1);
    await assertCommittedPhysicalJourney(page, negationEvent, negation, negator.name, { announcementActorName: source.name });
    await assertCommittedPhysicalJourney(observerPage, negationEvent, negation, negator.name, { announcementActorName: source.name });
    await assertNoRendererFailure(page, sourceFailures);
    await assertNoRendererFailure(observerPage, observerFailures);

    await settleNegationWindow(request, room, source, counterWindowId);
    const progressed = await stateFor(request, room, source);
    expect(progressed.pendingNegation).toBeNull();
    expect(progressed.currentAction.negationWindowId).toBeFalsy();
    expect(progressed.currentAction.actorId).toBe(source.id);
    for (const viewer of [page, observerPage]) {
      await expect(viewer.locator(".public-draw-journey")).toHaveCount(0);
      const samples = await publicDrawJourneySamples(viewer);
      expect(samples.filter((sample) => sample.phase !== "absent"), "cancelled DrawTwo produces no public draw journey").toEqual([]);
    }
    if (progressed.currentAction.legalActions.includes("end_turn")) {
      const ended = await postAcceptedAction(request, room, source, { action: "end_turn" });
      expect(ended.room.turnSeat).toBe(1);
    }
    await assertNoRendererFailure(page, sourceFailures);
    await assertNoRendererFailure(observerPage, observerFailures);
  } finally {
    await observerPage.close();
  }
});

test("real Equipment play renders its exact public claim, physical CardFace, H4, slot arrival, and Judgement miniature", async ({ page, browser, request }) => {
  test.setTimeout(75_000);
  const weapon = card("ZhugeCrossbow", "ux3-hotfix-weapon", "♣", "A");
  const judgement = card("Lightning", "ux3-hotfix-judgement", "♦", "Q");
  const room = await seedNormalPlayRoom(request, [
    { name: "HOTFIX EQUIPPER", hand: [weapon], judgement: [judgement] },
    { name: "HOTFIX EQUIPMENT TARGET", hand: [] },
    { name: "HOTFIX EQUIPMENT THIRD", hand: [] },
    { name: "HOTFIX EQUIPMENT OBSERVER", hand: [] },
  ]);
  const observerPage = await browser.newPage();
  const actorFailures = watchRendererFailures(page);
  const observerFailures = watchRendererFailures(observerPage);
  try {
    const actor = await openPlayer(page, room, 0);
    await openPlayer(observerPage, room, 3);
    const equipped = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: weapon.id });
    const equipEvent = equipped.room.timeline.find((event) => event.type === "card" && event.card?.id === weapon.id);
    expect(equipEvent).toBeTruthy();
    const ownerState = await stateFor(request, room, actor);
    expect(ownerState.players.find((player) => player.id === actor.id).equipmentCards.map((item) => item.id)).toContain(weapon.id);
    expect(ownerState.players.find((player) => player.id === actor.id).judgementCards.map((item) => item.id)).toContain(judgement.id);
    const equipmentOpeningCopies = await Promise.all([
      assertExactPlayedCardH4Face(page, equipEvent, weapon, actor.name),
      assertExactPlayedCardH4Face(observerPage, equipEvent, weapon, actor.name),
    ]);
    expect(new Set(equipmentOpeningCopies).size, "actor and observer hear the same exact public equipment face").toBe(1);

    for (const [viewer, failures] of [[page, actorFailures], [observerPage, observerFailures]]) {
      const journey = await assertCommittedPhysicalJourney(viewer, equipEvent, weapon, actor.name);
      await expect(journey).toHaveAttribute("data-public-zone-transition-event-id", equipEvent.id);
      await expect(journey).toHaveAttribute("data-public-zone-transition-card-id", weapon.id);
      await expect(journey).toHaveAttribute("data-public-zone-transition-destination", "EQUIPMENT");
      await expect(journey).toHaveAttribute("data-public-zone-transition-owner-id", actor.id);
      await expect(journey).toHaveAttribute("data-public-zone-transition-slot", "weapon");
      await expect(viewer.locator(`.public-card-journey-card[data-public-zone-transition-event-id="${equipEvent.id}"]`)).toHaveCount(1);
      await assertNoRendererFailure(viewer, failures);
      if (viewer === page) {
        const visibleH4 = page.locator(`[data-public-h4-event-id="${equipEvent.id}"]`);
        await expect(visibleH4).toHaveAttribute("data-public-h4-owner", "PublicCardDisplay");
        await expect(visibleH4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE");
        await expectRevealClockStarted(page, journey, equipEvent.id);
      }
    }
    const weaponSlot = page.locator(`[data-player-equipment-slot-owner="${actor.id}"][data-slot="weapon"]`);
    await expect(weaponSlot.locator(`[data-equipment-id="${weapon.id}"]`)).toHaveCount(1);
    const judgementFace = page.locator(`.local-player-dock[data-player-anchor="${actor.id}"] [data-judgement-id="${judgement.id}"] > .played-card`);
    await expect(judgementFace).toHaveCount(1);
    await expect(judgementFace).toHaveAttribute("data-card-face-density", "miniature");
    await expect(judgementFace.locator(":scope > strong")).toHaveCount(0);
    await expect(judgementFace.locator(":scope > .card-rank-suit")).toContainText(`${judgement.rank}${judgement.suit}`);
    await assertCardRankSuitCornerAnchor(judgementFace, "real Judgement miniature");
    await assertCanonicalCardMarkGeometry(judgementFace, "real Judgement miniature");
    const equipmentFace = weaponSlot.locator(`[data-equipment-id="${weapon.id}"] > .played-card`);
    await assertCardRankSuitCornerAnchor(equipmentFace, "real Equipment miniature");
    await assertCanonicalCardMarkGeometry(equipmentFace, "real Equipment miniature");

    const inspectedPlayerOpener = observerPage.locator(`[data-player-anchor="${actor.id}"] .opponent-hero-target`);
    await inspectedPlayerOpener.click();
    const inspector = observerPage.locator(`.interaction-stage[data-local-ui-mode="INSPECT"] .hero-focus-inspect[data-inspect-player-id="${actor.id}"]`);
    await expect(inspector).toBeVisible();
    const inspectedWeapon = inspector.locator('[aria-label="Equipment"] .opponent-inspection-equipment-card');
    const inspectedJudgement = inspector.locator('[aria-label="Judgement Zone"] .opponent-inspection-card');
    await expect(inspectedWeapon).toHaveAttribute("aria-label", "Explain Zhuge Crossbow");
    await expect(inspectedJudgement).toHaveAttribute("aria-label", "Explain Lightning");
    for (const [button, label] of [[inspectedWeapon, "Inspector equipment"], [inspectedJudgement, "Inspector judgement"]]) {
      const miniatureFace = button.locator(":scope > .played-card");
      await expect(miniatureFace).toHaveAttribute("data-card-face-density", "miniature");
      await expect(miniatureFace.locator(":scope > strong")).toHaveCount(0);
      await assertCardRankSuitCornerAnchor(miniatureFace, label);
      await assertCanonicalCardMarkGeometry(miniatureFace, label);
    }
    await inspectedWeapon.click();
    await expect(inspector.locator("[data-inspector-card-detail='true'] .hero-focus-inspect-card-name")).toHaveText("Zhuge Crossbow");
    expect(ownerState.currentAction.legalActions).toContain("end_turn");
    const ended = await postAcceptedAction(request, room, actor, { action: "end_turn" });
    expect(ended.room.turnSeat).toBe(1);
  } finally {
    await observerPage.close();
  }
});

test("next legal card stays prepared during real Equipment arrival and commits once after completion", async ({ page, request }) => {
  test.setTimeout(75_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const weapon = card("ZhugeCrossbow", "ux3-pace-equipment", "♣", "A");
  const attack = card("Attack", "ux3-pace-follow-up-attack", "♠", "7");
  const room = await seedNormalPlayRoom(request, [
    { name: "PACE EQUIPMENT OWNER", hand: [weapon, attack] },
    { name: "PACE ATTACK TARGET", hand: [] },
    { name: "PACE THIRD PLAYER", hand: [] },
    { name: "PACE FOURTH PLAYER", hand: [] },
  ]);
  const failures = watchRendererFailures(page);
  const roomActionPosts = [];
  page.on("request", (outgoing) => {
    if (outgoing.url() !== `${API}/api/rooms` || outgoing.method() !== "POST") return;
    try {
      const payload = outgoing.postDataJSON();
      if (payload?.code === room.code && ["play_card", "respond", "end_turn", "trigger", "serpent_spear_attack"].includes(payload.action)) {
        roomActionPosts.push(payload);
      }
    } catch { /* Non-JSON transport probes are not gameplay actions. */ }
  });

  const actor = await openPlayer(page, room, 0);
  const dock = page.locator(`.local-player-dock[data-player-anchor="${actor.id}"]`);
  const localOperation = dock.locator('[data-console-surface="local-operation"]');
  const weaponCard = dock.locator(`[data-hand-card-id="${weapon.id}"] .game-card`);
  await expect(weaponCard).toBeEnabled();
  await weaponCard.click();
  const confirm = localOperation.locator("button.primary");
  await expect(confirm).toBeEnabled();
  const equipmentSubmission = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
    && response.request().method() === "POST"
    && response.request().postDataJSON()?.action === "play_card"
    && response.request().postDataJSON()?.cardId === weapon.id);
  await confirm.click();
  const equipmentResponse = await equipmentSubmission;
  expect(equipmentResponse.ok()).toBeTruthy();
  const equipped = await equipmentResponse.json();
  const equipmentEvent = equipped.room.timeline.find((event) => event.type === "card" && event.card?.id === weapon.id);
  expect(equipmentEvent).toBeTruthy();
  const equipmentJourney = page.locator(`.public-card-journey-card[data-public-zone-transition-event-id="${equipmentEvent.id}"]`);
  await expect(equipmentJourney).toBeVisible();
  await expect(equipmentJourney).toHaveAttribute("data-public-zone-transition-destination", "EQUIPMENT");

  const attackCard = dock.locator(`[data-hand-card-id="${attack.id}"] .game-card`);
  await expect(attackCard).toBeEnabled();
  await attackCard.click();
  await expect(dock.locator(`[data-hand-card-id="${attack.id}"]`)).toHaveAttribute("data-card-selected", "true");
  const targetButton = page.getByRole("button", { name: `Select ${room.players[1].name}`, exact: true });
  await targetButton.click({ position: { x: 8, y: 8 } });
  const playTable = page.locator(".play-table");
  await expect(playTable).toHaveAttribute("data-pace-foreground-priority", "true");
  await expect(playTable).toHaveAttribute("data-pace-inspector-requested", "true");
  await expect(playTable).toHaveAttribute("data-pace-inspector-deferred", "true");
  await expect(playTable).toHaveAttribute("data-pace-inspector-mounted", "false");
  await expect(playTable).toHaveAttribute("data-pace-root-blocked", "false");
  await expect(playTable).toHaveAttribute("data-pace-public-display-enabled", "true");
  await expect(equipmentJourney).toBeVisible();
  await expect(confirm).toBeDisabled();
  await expect(confirm).toHaveAttribute("data-next-operation-commit-block-reason", "current-operation-presentation-pending");
  const endButton = dock.locator("button.end");
  await expect(endButton).toBeDisabled();
  expect(roomActionPosts.map((payload) => payload.cardId)).toEqual([weapon.id]);

  // Journey retirement is owner-controlled; the gate re-enabling is the stable
  // observable proof that the actual presentation obligation completed.
  try {
    await expect(confirm).toBeEnabled({ timeout: 20_000 });
  } catch (error) {
    const diagnostic = await page.evaluate((eventId) => {
      const journey = [...document.querySelectorAll(".public-card-journey-card")]
        .find((item) => item.getAttribute("data-public-zone-transition-event-id") === eventId);
      return {
        pending: [...document.querySelectorAll("[data-next-operation-pending-obligations]")]
          .map((item) => item.getAttribute("data-next-operation-pending-obligations")),
        arbitration: (() => {
          const stage = document.querySelector(".play-table");
          if (!stage) return null;
          const attributes = [
            "current-action-kind", "owner-motion", "owner-claim-present", "pending-journey-count", "pending-obligation-count",
            "owner-obligation-kinds", "owner-current-scope", "owner-root-match", "owner-event-match", "owner-claim-match",
            "owner-generation-match", "owner-active-event-match", "owner-queue-event-match",
            "owner-cursor-event-match", "owner-fresh", "owner-seen", "owner-retired", "owner-route-result",
            "target-preview-requested", "inspector-requested", "inspector-deferred", "inspector-mounted",
            "expanded-opponent-requested", "group-preview-requested", "target-card-picker-modal", "foreground-priority",
            "root-blocked", "root-block-reason", "public-display-enabled", "event-read-pending", "journey-arrival-pending",
            "last-park-result", "last-park-reason", "last-park-owner", "last-park-retired", "last-journey-report-accepted",
          ];
          return Object.fromEntries(attributes.map((name) => [name,
            stage.getAttribute(`data-pace-${name}`)]));
        })(),
        journey: journey ? {
          phase: journey.getAttribute("data-public-card-journey-phase"),
          role: journey.getAttribute("data-public-card-journey-role"),
          layoutPending: journey.getAttribute("data-public-card-journey-layout-pending"),
          layoutReason: journey.getAttribute("data-public-card-journey-layout-reason"),
          revealReadiness: journey.getAttribute("data-public-card-reveal-readiness"),
        } : null,
        displays: [...document.querySelectorAll('[data-public-card-display="true"]')].map((item) => ({
          motion: item.getAttribute("data-public-card-motion"),
          layoutPending: item.getAttribute("data-public-card-layout-pending"),
          eventIdPresent: Boolean(item.getAttribute("data-public-card-event-id")),
        })),
      };
    }, equipmentEvent.id).catch(() => ({ unavailable: true }));
    if (error instanceof Error) error.message = `${error.message}\nPACE_GATE_DIAGNOSTIC=${JSON.stringify(diagnostic)}`;
    throw error;
  }
  const weaponSlot = page.locator(`[data-player-equipment-slot-owner="${actor.id}"][data-slot="weapon"]`);
  await expect(weaponSlot.locator(`[data-equipment-id="${weapon.id}"]`)).toHaveCount(1);
  await expect(playTable).toHaveAttribute("data-pace-last-park-result", "accepted");
  await expect(playTable).toHaveAttribute("data-pace-last-park-owner", "equipment");
  await expect(playTable).toHaveAttribute("data-pace-last-park-retired", "true");
  await expect(playTable).toHaveAttribute("data-pace-last-journey-report-accepted", "true");
  await expect(endButton).toBeEnabled({ timeout: 20_000 });
  await endButton.click();
  const endConfirmation = page.locator('[data-end-turn-confirmation="true"]');
  await expect(endConfirmation).toBeVisible();
  await expect(endConfirmation.getByRole("button", { name: "Confirm End", exact: true })).toBeEnabled();
  await endConfirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(endConfirmation).toHaveCount(0);
  await expect(dock.locator(`[data-hand-card-id="${attack.id}"]`)).toHaveAttribute("data-card-selected", "true");
  const attackSubmission = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
    && response.request().method() === "POST"
    && response.request().postDataJSON()?.action === "play_card"
    && response.request().postDataJSON()?.cardId === attack.id);
  await confirm.click();
  const attackResponse = await attackSubmission;
  expect(attackResponse.ok()).toBeTruthy();
  expect(attackResponse.request().postDataJSON()).toMatchObject({
    action: "play_card", code: room.code, token: actor.token, cardId: attack.id, targetId: room.players[1].id,
  });
  expect(roomActionPosts.map((payload) => payload.cardId)).toEqual([weapon.id, attack.id]);
  const attackResult = await attackResponse.json();
  expect(attackResult.room.currentAction.kind).toBe("response");
  const attackEvent = attackResult.room.timeline.find((event) => event.type === "card" && event.card?.id === attack.id);
  expect(attackEvent).toBeTruthy();
  await assertPublicMiniatureCardFace(page, attackEvent, attack);
  await assertParkedAttackMatchesLocalEquipmentFace(page, attack.id, weapon.id);
  await assertNoRendererFailure(page, failures);
});

test("an active-skill draft stays selectable but its Confirm waits for Equipment arrival", async ({ page, request }) => {
  test.setTimeout(75_000);
  const weapon = card("ZhugeCrossbow", "ux3-pace-skill-equipment", "♣", "A");
  const cost = card("Peach", "ux3-pace-equilibrium-cost", "♥", "6");
  const room = await seedNormalPlayRoom(request, [
    { name: "PACE SUN QUAN", hero: "sun-quan", hand: [weapon, cost] },
    { name: "PACE SKILL TARGET", hand: [] },
    { name: "PACE SKILL THIRD", hand: [] },
    { name: "PACE SKILL FOURTH", hand: [] },
  ], [card("Dodge", "ux3-pace-equilibrium-draw", "♠", "9")]);
  const failures = watchRendererFailures(page);
  const gameplayPosts = [];
  page.on("request", (outgoing) => {
    if (outgoing.url() !== `${API}/api/rooms` || outgoing.method() !== "POST") return;
    try {
      const payload = outgoing.postDataJSON();
      if (payload?.code === room.code && ["play_card", "respond", "end_turn", "trigger", "serpent_spear_attack"].includes(payload.action)) {
        gameplayPosts.push(payload);
      }
    } catch { /* Ignore non-JSON transport probes. */ }
  });
  const actor = await openPlayer(page, room, 0);
  const dock = page.locator(`.local-player-dock[data-player-anchor="${actor.id}"]`);
  const localOperation = dock.locator('[data-console-surface="local-operation"]');
  const weaponCard = dock.locator(`[data-hand-card-id="${weapon.id}"] .game-card`);
  await weaponCard.click();
  const playConfirm = localOperation.locator("button.primary");
  const equipSubmission = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
    && response.request().method() === "POST"
    && response.request().postDataJSON()?.action === "play_card"
    && response.request().postDataJSON()?.cardId === weapon.id);
  await playConfirm.click();
  const equipResponse = await equipSubmission;
  expect(equipResponse.ok()).toBeTruthy();
  const equipped = await equipResponse.json();
  const equipmentEvent = equipped.room.timeline.find((event) => event.type === "card" && event.card?.id === weapon.id);
  expect(equipmentEvent).toBeTruthy();
  const equipmentJourney = page.locator(`.public-card-journey-card[data-public-zone-transition-event-id="${equipmentEvent.id}"]`);
  await expect(equipmentJourney).toBeVisible();

  const skillButton = dock.getByRole("button", { name: "Equilibrium", exact: true });
  await expect(skillButton).toBeEnabled();
  await skillButton.click();
  const costCard = dock.locator(`[data-hand-card-id="${cost.id}"] .game-card`);
  await expect(costCard).toBeEnabled();
  await costCard.click();
  await expect(dock.locator(`[data-hand-card-id="${cost.id}"]`)).toHaveAttribute("data-card-selected", "true");
  const skillConfirm = localOperation.locator("button.primary");
  await expect(skillConfirm).toBeDisabled();
  await expect(skillConfirm).toHaveAttribute("data-next-operation-commit-block-reason", "current-operation-presentation-pending");
  expect(gameplayPosts.map(({ action, cardId }) => ({ action, cardId: cardId ?? null })))
    .toEqual([{ action: "play_card", cardId: weapon.id }]);

  // Do not depend on a Journey DOM node which can retire at completion.
  await expect(skillConfirm).toBeEnabled({ timeout: 20_000 });
  await expect(dock.locator(`[data-hand-card-id="${cost.id}"]`)).toHaveAttribute("data-card-selected", "true");
  const skillSubmission = page.waitForResponse((response) => response.url() === `${API}/api/rooms`
    && response.request().method() === "POST"
    && response.request().postDataJSON()?.action === "trigger"
    && response.request().postDataJSON()?.providerId === "sun_quan_zhiheng");
  await skillConfirm.click();
  const skillResponse = await skillSubmission;
  expect(skillResponse.ok()).toBeTruthy();
  expect(skillResponse.request().postDataJSON()).toMatchObject({
    action: "trigger", code: room.code, token: actor.token, providerId: "sun_quan_zhiheng", cardIds: [cost.id],
  });
  expect(gameplayPosts.map(({ action, cardId, providerId }) => ({ action, cardId: cardId ?? null, providerId: providerId ?? null })))
    .toEqual([
      { action: "play_card", cardId: weapon.id, providerId: null },
      { action: "trigger", cardId: null, providerId: "sun_quan_zhiheng" },
    ]);
  await assertNoRendererFailure(page, failures);
});

test("real Equipment stays full-size under a scaled table and reaches its legal slot", async ({ page, request }) => {
  const weapon = card("ZhugeCrossbow", "ux3-hotfix-scaled-equipment", "♣", "A");
  const room = await seedNormalPlayRoom(request, [
    { name: "SCALED EQUIPMENT OWNER", hand: [weapon] },
    { name: "SCALED EQUIPMENT SECOND", hand: [] },
    { name: "SCALED EQUIPMENT THIRD", hand: [] },
    { name: "SCALED EQUIPMENT FOURTH", hand: [] },
  ]);
  const failures = watchRendererFailures(page);
  try {
    const actor = await openPlayer(page, room, 0);
    const legal = await stateFor(request, room, actor);
    expect(legal.currentAction.actorId).toBe(actor.id);
    expect(legal.currentAction.legalActions).toContain("play_card");
    const tableScale = await page.locator(".play-table").evaluate((table) => {
      table.style.transformOrigin = "top left";
      table.style.transform = "translate(7px, 5px) scale(.96)";
      const rect = table.getBoundingClientRect();
      return { left: rect.left, top: rect.top, scaleX: rect.width / table.offsetWidth,
        scaleY: rect.height / table.offsetHeight };
    });
    expect(tableScale.scaleX).toBeCloseTo(0.96, 2);
    expect(tableScale.scaleY).toBeCloseTo(0.96, 2);
    expect(tableScale.left).toBeGreaterThan(0);
    expect(tableScale.top).toBeGreaterThan(0);

    const committed = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: weapon.id });
    const event = committed.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === weapon.id);
    expect(event).toBeTruthy();
    const live = await captureLiveRevealGeometry(page, event.id, weapon.id);
    const journey = await assertCommittedPhysicalJourney(page, event, weapon, actor.name);
    await expectRevealClockStarted(page, journey, event.id);
    const firstPaint = await persistedFirstPaintTrace(page, event.id);
    expect(live.tableScale.x).toBeCloseTo(0.96, 2);
    expect(live.tableScale.y).toBeCloseTo(0.96, 2);
    expect(live.css.width).toBeCloseTo(90, 0);
    expect(live.css.height).toBeCloseTo(135, 0);
    expect(live.localRect[2] - live.localRect[0]).toBeCloseTo(90, 0);
    expect(live.localRect[3] - live.localRect[1]).toBeCloseTo(135, 0);
    expect(Math.abs(live.localRect[0] - live.css.left)).toBeLessThan(2);
    expect(Math.abs(live.localRect[1] - live.css.top)).toBeLessThan(2);
    expect(firstPaint.sharedIdentity).toBe(live.identity);
    expect(firstPaint.tableScale?.x).toBeCloseTo(0.96, 2);
    expect(firstPaint.tableScale?.y).toBeCloseTo(0.96, 2);
    expect(firstPaint.clientRect).toHaveLength(4);
    expect(firstPaint.localRect).toHaveLength(4);
    expect(firstPaint.target).toMatchObject({ left: expect.any(Number), top: expect.any(Number),
      right: expect.any(Number), bottom: expect.any(Number) });
    const edges = ["left", "top", "right", "bottom"];
    for (const [index, edge] of edges.entries()) {
      expect(Math.abs(firstPaint.clientRect[index] - live.clientRect[index])).toBeLessThanOrEqual(0.5);
      expect(Math.abs(firstPaint.localRect[index] - live.localRect[index])).toBeLessThanOrEqual(1);
      expect(Math.abs(firstPaint.target[edge] - live.clientRect[index])).toBeLessThanOrEqual(1);
    }
    expect(firstPaint.localRect[2] - firstPaint.localRect[0]).toBeCloseTo(90, 0);
    expect(firstPaint.localRect[3] - firstPaint.localRect[1]).toBeCloseTo(135, 0);
    const arrival = page.locator(`[data-player-equipment-slot-owner="${actor.id}"][data-slot="weapon"] [data-equipment-id="${weapon.id}"]`);
    await expect(arrival).toHaveCount(1, { timeout: 20_000 });
    const state = await stateFor(request, room, actor);
    expect(state.currentAction.legalActions).toContain("end_turn");
    const ended = await postAcceptedAction(request, room, actor, { action: "end_turn" });
    expect(ended.room.turnSeat).toBe(1);
    await assertNoRendererFailure(page, failures);
  } finally {
    await page.close();
  }
});

test("real Equipment H4 paint hold pauses safely and recovers after a CSS-only fault", async ({ page, request }) => {
  test.setTimeout(75_000);
  const weapon = card("ZhugeCrossbow", "ux3-hotfix-rounded-fallback-weapon", "♣", "A");
  const room = await seedNormalPlayRoom(request, [
    { name: "TRACE FALLBACK OWNER", hand: [weapon] },
    { name: "TRACE FALLBACK SECOND", hand: [] },
    { name: "TRACE FALLBACK THIRD", hand: [] },
    { name: "TRACE FALLBACK FOURTH", hand: [] },
  ]);
  const failures = watchRendererFailures(page);
  try {
    const actor = await openPlayer(page, room, 0);
    const legal = await stateFor(request, room, actor);
    expect(legal.currentAction.actorId).toBe(actor.id);
    expect(legal.currentAction.legalActions).toContain("play_card");
    const hiddenH4Style = await page.addStyleTag({ content: "[data-public-card-announcement-event-id] { visibility: hidden !important; transition: none !important; animation: none !important; }" });
    const committed = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: weapon.id });
    const event = committed.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === weapon.id);
    expect(event).toBeTruthy();
    const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${weapon.id}"]`);
    const h4 = page.locator(`[data-public-card-announcement-event-id="${event.id}"]`);
    await expect(h4).toHaveCount(1, { timeout: 20_000 });
    await expect(h4).toHaveCSS("visibility", "hidden");
    await expect(journey).toHaveAttribute("data-public-card-journey-phase", "reveal");
    await page.waitForTimeout(4_250);
    expect(await journey.getAttribute("data-public-card-journey-reveal-started-at")).toBeNull();
    const failureEvidence = await page.evaluate((eventId) => {
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return trace?.entries?.findLast((entry) => entry.stage === "public-stage-reveal-first-paint"
        && entry.data?.eventId === eventId && entry.data?.timerStatus === "not-started")?.data ?? null;
    }, event.id);
    expect(failureEvidence?.reason).toBe("matching-h4-not-paint-enabled");
    expect(failureEvidence?.frame).toHaveLength(4);
    expect(failureEvidence.frame.every((value) => Number.isFinite(value) && Math.round(value * 2) / 2 === value)).toBe(true);
    expect(failureEvidence.clientRect).toHaveLength(4);
    expect(failureEvidence.localRect).toHaveLength(4);
    expect(failureEvidence.tableScale?.x).toEqual(expect.any(Number));
    expect(failureEvidence.target).toBeTruthy();

    await hiddenH4Style.evaluate((style) => style.remove());
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    await expect(h4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE", { timeout: 15_000 });
    await expectRevealClockStarted(page, journey, event.id);
    await expect(journey).toHaveAttribute("data-public-card-journey-phase", /^(move|parked)$/, { timeout: 20_000 });
    const state = await stateFor(request, room, actor);
    expect(state.players.find((player) => player.id === actor.id).equipmentCards.map((item) => item.id)).toContain(weapon.id);
    const arrival = page.locator(`[data-player-equipment-slot-owner="${actor.id}"][data-slot="weapon"] [data-equipment-id="${weapon.id}"]`);
    await expect(arrival).toHaveCount(1);
    expect(state.currentAction.legalActions).toContain("end_turn");
    await assertNoRendererFailure(page, failures);
  } finally {
    await page.close();
  }
});

test("real Retaliation presents the taker's card privately and keeps observer copy anonymous", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const attack = card("Attack", "ux3-hotfix-private-retaliation-attack", "♠", "7");
  const acquiredCard = card("Peach", "ux3-hotfix-private-retaliation-face", "♦", "9");
  const room = await seedNormalPlayRoom(request, [
    { name: "HOTFIX PRIVATE SOURCE", hand: [attack, acquiredCard] },
    { name: "HOTFIX PRIVATE SECOND", hand: [] },
    { name: "HOTFIX PRIVATE OBSERVER", hand: [] },
    { name: "HOTFIX PRIVATE SIMA YI", hero: "simayi", hand: [] },
  ]);
  const targetPage = await browser.newPage();
  const sourcePage = await browser.newPage();
  const observerPage = await browser.newPage();
  const targetFailures = watchRendererFailures(targetPage);
  const sourceFailures = watchRendererFailures(sourcePage);
  const observerFailures = watchRendererFailures(observerPage);
  let targetRoomPolls = null;
  try {
    const source = await openPlayer(sourcePage, room, 0);
    const observer = await openPlayer(observerPage, room, 2);
    const target = await openPlayer(targetPage, room, 3);
    targetRoomPolls = countRoomGetPolls(targetPage, room.code);
    await installPrivateResultSeenWriteTracker(targetPage);

    await postAcceptedAction(request, room, source, { action: "play_card", cardId: attack.id, targetId: target.id });
    await postAcceptedAction(request, room, target, { action: "decline_response" });
    const triggerState = await stateFor(request, room, target);
    expect(triggerState.currentAction).toMatchObject({ kind: "trigger", actorId: target.id });
    expect(triggerState.currentAction.triggerOptions.find((option) => option.effectId === "sima_yi_fankui")?.selection?.eligibleKeys)
      .toContain("hand:0");
    const committed = await postAcceptedAction(request, room, target, {
      action: "trigger", providerId: "sima_yi_fankui", cardKeys: ["hand:0"],
    });
    const settlement = committed.room.timeline.find((event) =>
      event.publicCardAcquisitionSettlement?.acquisitionKind === "RETALIATION");
    expect(settlement).toBeTruthy();
    const participant = (await stateFor(request, room, target)).privateStealParticipantResult;
    expect(participant).toMatchObject({ acquisitionKind: "RETALIATION", role: "TAKER", viewerId: target.id,
      settlementEventId: settlement.id, physicalCardId: acquiredCard.id, card: acquiredCard });
    const formerOwner = (await stateFor(request, room, source)).privateStealParticipantResult;
    expect(formerOwner).toMatchObject({ role: "FORMER_OWNER", viewerId: source.id,
      settlementEventId: settlement.id, physicalCardId: acquiredCard.id, card: acquiredCard });

    const scope = ["wtk:private-acquisition-result:v1", room.code, target.id, settlement.id, "TAKER", acquiredCard.id]
      .map((part) => encodeURIComponent(part)).join(":");
    const targetResult = targetPage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(targetResult).toHaveAttribute("data-public-result-face", "private", { timeout: 20_000 });
    await expect(targetResult).toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    await expect(targetResult).toBeVisible();
    const committedTargetState = await stateFor(request, room, target);
    const committedTargetHandIds = committedTargetState.myHand.map((heldCard) => heldCard.id);
    expect(committedTargetHandIds).toEqual([acquiredCard.id]);
    // This transfer is intentionally owned by the private participant-result route,
    // which omits it from generic pending receipts while the authoritative Hand is current.
    await expect(targetPage.locator(`.local-hand-rail [data-hand-card-id="${acquiredCard.id}"]`)).toHaveCount(1);
    await expect.poll(() => targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBe("1");
    expect(await targetPage.evaluate((key) => window.__ux3PrivateResultSeenWrites.filter((entry) => entry === key).length, scope)).toBe(1);

    const observerResult = observerPage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(observerResult).toHaveAttribute("data-public-result-face", "anonymous-back", { timeout: 15_000 });
    await expect(observerResult).not.toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    const observerAccessibleResult = observerResult.locator("xpath=..");
    const anonymousCopy = `A concealed Hand card was obtained from ${source.name}`;
    await expect(observerAccessibleResult).toHaveAttribute("aria-label", anonymousCopy);
    const observerResultEvidence = await observerAccessibleResult.evaluate((wrapper) => {
      const result = wrapper.querySelector("[data-public-result-event-id]");
      return {
        label: wrapper.getAttribute("aria-label"),
        face: result?.getAttribute("data-public-result-face") ?? null,
        cardId: result?.getAttribute("data-public-result-card-id") ?? null,
        hasFace: Boolean(wrapper.querySelector(".played-card")),
        hasPrivateScope: wrapper.querySelector("[data-private-result-scope]") !== null,
      };
    });
    expect(observerResultEvidence).toMatchObject({ label: anonymousCopy, face: "anonymous-back", cardId: null,
      hasFace: false, hasPrivateScope: false });
    expect(JSON.stringify(observerResultEvidence)).not.toContain(scope);
    expect(JSON.stringify(observerResultEvidence)).not.toContain(JSON.stringify(acquiredCard));
    const observerState = await stateFor(request, room, observer);
    expect(observerState.privateStealParticipantResult).toBeNull();
    expect(JSON.stringify(observerState)).not.toContain(acquiredCard.id);
    expect(JSON.stringify(observerState)).not.toContain(scope);
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBe("1");
    const pollsAtResult = targetRoomPolls.count;
    await expect.poll(() => targetRoomPolls.count, { timeout: 12_000, intervals: [100, 250, 500] }).toBeGreaterThanOrEqual(pollsAtResult + 2);
    await expect(targetResult).toHaveCount(0, { timeout: 10_000 });
    await expect(targetPage.locator(`.local-hand-rail [data-hand-card-id="${acquiredCard.id}"]`)).toHaveCount(1, { timeout: 10_000 });
    const returnedTargetHandIds = await targetPage.locator(".local-hand-rail [data-hand-card-id]").evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-hand-card-id")));
    expect(returnedTargetHandIds).toEqual(committedTargetHandIds);
    const pollsAfterReturn = targetRoomPolls.count;
    await expect.poll(() => targetRoomPolls.count, { timeout: 12_000, intervals: [100, 250, 500] }).toBeGreaterThanOrEqual(pollsAfterReturn + 2);
    await expect(targetPage.locator(`.local-hand-rail [data-hand-card-id="${acquiredCard.id}"]`)).toHaveCount(1);
    await targetPage.reload();
    await expect(targetPage.locator(".game-shell")).toBeVisible();
    await expect(targetPage.locator(`.local-player-dock[data-player-anchor="${target.id}"]`)).toBeVisible();
    await expect(targetPage.locator(`[data-public-result-event-id="${settlement.id}"]`)).toHaveCount(0);
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBe("1",
      "a real authenticated reload keeps the seen marker without replaying the private result");

    await assertNoRendererFailure(targetPage, targetFailures);
    await assertNoRendererFailure(sourcePage, sourceFailures);
    await assertNoRendererFailure(observerPage, observerFailures);
  } finally {
    await restorePrivateResultSeenWriteTracker(targetPage);
    targetRoomPolls?.stop();
    await Promise.all([targetPage.close(), sourcePage.close(), observerPage.close()]);
  }
});

test("Retaliation does not mark the real result seen until test CSS releases its first paint", async ({ page, request }) => {
  const attack = card("Attack", "ux3-hotfix-retaliation-hidden-attack", "♠", "7");
  const acquiredCard = card("Peach", "ux3-hotfix-retaliation-hidden-face", "♦", "9");
  const room = await seedNormalPlayRoom(request, [
    { name: "HIDDEN RETALIATION SOURCE", hand: [attack, acquiredCard] },
    { name: "HIDDEN RETALIATION SECOND", hand: [] },
    { name: "HIDDEN RETALIATION THIRD", hand: [] },
    { name: "HIDDEN RETALIATION SIMA YI", hero: "simayi", hand: [] },
  ]);
  const failures = watchRendererFailures(page);
  try {
    const target = await openPlayer(page, room, 3);
    const source = room.players[0];
    const hiddenStyle = await page.addStyleTag({ content:
      "[data-public-result-event-id] { transition: none !important; animation: none !important; opacity: 0 !important; }" });
    expect(await hiddenStyle.evaluate((style) => style.isConnected)).toBe(true);
    await installPrivateResultSeenWriteTracker(page);
    await postAcceptedAction(request, room, source, { action: "play_card", cardId: attack.id, targetId: target.id });
    await postAcceptedAction(request, room, target, { action: "decline_response" });
    const triggerState = await stateFor(request, room, target);
    expect(triggerState.currentAction).toMatchObject({ kind: "trigger", actorId: target.id });
    const committed = await postAcceptedAction(request, room, target, {
      action: "trigger", providerId: "sima_yi_fankui", cardKeys: ["hand:0"],
    });
    const settlement = committed.room.timeline.find((event) =>
      event.publicCardAcquisitionSettlement?.acquisitionKind === "RETALIATION");
    expect(settlement).toBeTruthy();
    expect(triggerState.currentAction.triggerOptions.find((option) => option.effectId === "sima_yi_fankui")?.selection?.eligibleKeys)
      .toContain("hand:0");
    const scope = ["wtk:private-acquisition-result:v1", room.code, target.id, settlement.id, "TAKER", acquiredCard.id]
      .map((part) => encodeURIComponent(part)).join(":");
    const result = page.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(result).toHaveAttribute("data-public-result-face", "private", { timeout: 20_000 });
    await expect(result).toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    await expect(result).toHaveAttribute("data-public-result-layout", "placed");
    expect(await result.evaluate((element) => ({ connected: element.isConnected,
      opacity: getComputedStyle(element).opacity,
      visible: getComputedStyle(element).display !== "none" && getComputedStyle(element).visibility !== "hidden"
        && Number(getComputedStyle(element).opacity) > 0 }))).toEqual({ connected: true, opacity: "0", visible: false });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate((key) => sessionStorage.getItem(key), scope)).toBeNull();
    expect(await page.evaluate(() => window.__ux3PrivateResultSeenWrites.length)).toBe(0);

    await hiddenStyle.evaluate((style) => style.remove());
    await expect.poll(() => result.evaluate((element) => Number(getComputedStyle(element).opacity)))
      .toBeGreaterThan(0.01);
    await expect(result).toBeVisible();
    await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key), scope)).toBe("1");
    expect(await page.evaluate((key) => window.__ux3PrivateResultSeenWrites.filter((entry) => entry === key).length, scope)).toBe(1);
    await assertNoRendererFailure(page, failures);
  } finally {
    await restorePrivateResultSeenWriteTracker(page);
    await page.close();
  }
});

test("real Green Dragon Blade Effect Frame renders and advances both legal players", async ({ page, browser, request }) => {
  test.setTimeout(100_000);
  const weapon = card("GreenDragonBlade", "ux3-hotfix-frame-weapon", "♠", "5");
  const firstAttack = card("Attack", "ux3-hotfix-frame-first-attack", "♦", "8");
  const followUpAttack = card("Attack", "ux3-hotfix-frame-follow-up", "♥", "Q");
  const firstDodge = card("Dodge", "ux3-hotfix-frame-first-dodge", "♣", "6");
  const followUpDodge = card("Dodge", "ux3-hotfix-frame-follow-up-dodge", "♣", "8");
  const privateMarker = card("Peach", "ux3-hotfix-private-hand-marker", "♦", "3");
  const room = await seedNormalPlayRoom(request, [
    { name: "HOTFIX FRAME OWNER", hand: [weapon, firstAttack, followUpAttack] },
    { name: "HOTFIX FRAME TARGET", hand: [firstDodge, followUpDodge] },
    { name: "HOTFIX FRAME OBSERVER", hand: [privateMarker] },
    { name: "HOTFIX FRAME FOURTH", hand: [] },
  ]);
  const targetPage = await browser.newPage();
  const ownerFailures = watchRendererFailures(page);
  const targetFailures = watchRendererFailures(targetPage);
  try {
    const owner = await openPlayer(page, room, 0);
    const target = await openPlayer(targetPage, room, 1);
    const initialOwnerState = await stateFor(request, room, owner);
    expect(initialOwnerState.currentAction).toMatchObject({ kind: "turn", actorId: owner.id });
    expect(initialOwnerState.currentAction.legalActions).toContain("play_card");
    const equipped = await postAcceptedAction(request, room, owner, { action: "play_card", cardId: weapon.id });
    expect(equipped.room.players.find((player) => player.id === owner.id).equipmentCards).toContainEqual(weapon);
    const first = await postAcceptedAction(request, room, owner, { action: "play_card", cardId: firstAttack.id, targetId: target.id });
    const firstEvent = first.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === firstAttack.id);
    expect(firstEvent).toBeTruthy();
    const firstResponse = await stateFor(request, room, target);
    expect(firstResponse.currentAction).toMatchObject({ kind: "response", actorId: target.id, requirement: "dodge" });
    expect(firstResponse.currentAction.legalActions).toContain("respond");
    expect(firstResponse.currentAction.options.find((option) => option.providerId === "card")?.selection?.eligibleCardIds)
      .toContain(firstDodge.id);
    await postAcceptedAction(request, room, target, { action: "respond", providerId: "card", cardId: firstDodge.id });

    const triggerState = await stateFor(request, room, owner);
    expect(triggerState.currentAction).toMatchObject({ kind: "trigger", actorId: owner.id });
    expect(triggerState.currentAction.triggerOptions.map((option) => option.effectId)).toContain("green_dragon_blade_attack_dodged");
    const followed = await postAcceptedAction(request, room, owner, {
      action: "trigger", providerId: "green_dragon_blade_attack_dodged", cardId: followUpAttack.id,
    });
    const event = followed.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === followUpAttack.id);
    expect(event).toBeTruthy();
    expect(event.publicCardEffects).toContainEqual(expect.objectContaining({
      semantics: "PROVEN", effectId: "green_dragon_blade_attack_dodged", effectClass: "EFFECT",
      activationOwnerId: owner.id, targetId: target.id, outcome: "FOLLOW_UP_ATTACK_PLAYED",
      materials: [{ cardId: followUpAttack.id, ownerId: owner.id, fromZone: "HAND", toZone: "DISCARD" }],
    }));

    const ownerJourney = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${followUpAttack.id}"]`);
    const ownerFrame = page.locator(`[data-public-card-frame-effect-id="green_dragon_blade_attack_dodged"][data-public-card-frame-card-event-id="${event.id}"]`);
    const targetFrame = targetPage.locator(`[data-public-card-frame-effect-id="green_dragon_blade_attack_dodged"][data-public-card-frame-card-event-id="${event.id}"]`);
    await expect(ownerFrame).toHaveCount(1, { timeout: 20_000 });
    await expect(targetFrame).toBeVisible({ timeout: 20_000 });
    await expect(ownerFrame).toBeVisible();
    await expect(ownerFrame.locator(".public-card-effect-frame-title")).toBeVisible();
    const frameMaterial = ownerFrame.locator(`.public-card-effect-frame-material [data-public-card-effect-frame-card-id="${followUpAttack.id}"]`);
    await expect(frameMaterial).toHaveCount(1);
    await expect(frameMaterial).toBeVisible();
    await assertCardRankSuitCornerAnchor(frameMaterial, "real Effect Frame physical material");
    await expect(ownerJourney).toHaveAttribute("data-public-card-journey-phase", "reveal");
    await expectRevealClockStarted(page, ownerJourney, event.id);
    await assertCommittedPhysicalJourney(page, event, followUpAttack, owner.name);
    await assertCommittedPhysicalJourney(targetPage, event, followUpAttack, owner.name);
    await expect(ownerJourney).toHaveAttribute("data-public-card-journey-phase", /^(move|parked)$/, { timeout: 20_000 });
    const followUpResponse = await stateFor(request, room, target);
    expect(followUpResponse.currentAction).toMatchObject({ kind: "response", actorId: target.id, requirement: "dodge" });
    expect(followUpResponse.currentAction.legalActions).toContain("respond");
    expect(followUpResponse.currentAction.options.find((option) => option.providerId === "card")?.selection?.eligibleCardIds)
      .toContain(followUpDodge.id);
    await assertNoRendererFailure(page, ownerFailures);
    await assertNoRendererFailure(targetPage, targetFailures);

    const targetDodge = await postAcceptedAction(request, room, target, { action: "respond", providerId: "card", cardId: followUpDodge.id });
    expect(targetDodge.room.currentAction.actorId).toBe(owner.id);
    const ended = await postAcceptedAction(request, room, owner, { action: "end_turn" });
    expect(ended.room.turnSeat).toBe(1);
    await assertNoRendererFailure(page, ownerFailures);
    await assertNoRendererFailure(targetPage, targetFailures);

    const trace = await page.evaluate(() => JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null"));
    expect(trace.entries.some((entry) => entry.stage === "public-stage-reveal-first-paint"
      && entry.data?.eventId === event.id && entry.data?.reason === "paint-enabled-clock-started")).toBe(true);
    expect(JSON.stringify(trace)).not.toContain(privateMarker.id);
    expect(JSON.stringify(trace)).not.toContain(owner.token);
  } finally {
    await targetPage.close();
  }
});
