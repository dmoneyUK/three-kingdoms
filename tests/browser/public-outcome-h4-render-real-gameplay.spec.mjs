import { expect, test } from "@playwright/test";

const API = "http://127.0.0.1:3137";
const rendererFailuresByPage = new WeakMap();

const card = (kind, id, suit = "♠", rank = "7") => ({ id, kind, suit, rank });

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

async function openPlayer(page, room, index, { trace = true } = {}) {
  const player = room.players[index];
  await page.setViewportSize({ width: 440, height: 894 });
  await page.addInitScript(({ code, token, name, trace }) => {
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
        viewport: { width: 440, height: 894, devicePixelRatio: 1 }, visualViewport: null, reducedMotion: false,
      }, activeSession: null, droppedEntryCount: 0, entries: [], lifecycleEntries: [],
    }));
  }, { code: room.code, token: player.token, name: player.name, trace });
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
  const failures = { pageErrors: 0, pageErrorDetails: [], boundaryErrors: 0 };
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
    if (message.type() === "error" && message.text().includes("[GameRoom render failure]")) failures.boundaryErrors += 1;
  });
  return failures;
}

async function assertNoRendererFailure(page, failures) {
  await expect(page.getByText("GAME SCREEN ERROR", { exact: true })).toHaveCount(0);
  expect(failures.pageErrors, JSON.stringify(failures.pageErrorDetails)).toBe(0);
  expect(failures.boundaryErrors).toBe(0);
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

async function installPublicLayoutDiagnosticProbe(page) {
  await page.evaluate(() => {
    window.__ux3PublicLayoutProbe?.stop?.();
    const ring = [];
    let previous = "";
    const short = (value, max = 160) => typeof value === "string" ? value.slice(0, max) : null;
    const rect = (element) => {
      if (!(element instanceof HTMLElement) || !element.isConnected) return null;
      const bounds = element.getBoundingClientRect();
      if (![bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isFinite)) return null;
      return [bounds.left, bounds.top, bounds.right, bounds.bottom].map((value) => Math.round(value * 2) / 2);
    };
    const paint = (element) => {
      if (!(element instanceof HTMLElement) || !element.isConnected || element.getClientRects().length === 0) return false;
      for (let current = element; current; current = current.parentElement) {
        const style = getComputedStyle(current);
        if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse"
          || Number(style.opacity) <= 0 || style.contentVisibility === "hidden") return false;
      }
      return true;
    };
    const safeFailure = (table) => {
      try {
        const source = JSON.parse(table?.getAttribute("data-public-stage-layout-failure") ?? "null");
        if (!source || typeof source !== "object") return null;
        const safeRect = (value) => {
          if (Array.isArray(value)) return value.slice(0, 4).filter(Number.isFinite);
          if (!value || typeof value !== "object") return null;
          const edges = [value.left, value.top, value.right, value.bottom];
          return edges.every(Number.isFinite) ? edges.map((number) => Math.round(number * 2) / 2) : null;
        };
        return {
          reason: short(source.reason, 80), phase: short(source.phase, 16), eventId: short(source.eventId),
          cardId: short(source.cardId), generation: Number.isFinite(source.generation) ? source.generation : null,
          primaryCount: Number.isFinite(source.primaryCount) ? source.primaryCount : null,
          h4Count: Number.isFinite(source.h4Count) ? source.h4Count : null,
          rects: source.rects && typeof source.rects === "object"
            ? Object.fromEntries(Object.entries(source.rects).slice(0, 6).map(([key, value]) => [short(key, 32), safeRect(value)])) : null,
          blockers: Array.isArray(source.blockers) ? source.blockers.slice(0, 12).map((entry) => short(entry?.id ?? entry, 96)) : null,
        };
      } catch { return { parseError: true }; }
    };
    const safeTraceRect = (value) => {
      if (Array.isArray(value)) {
        const edges = value.slice(0, 4);
        return edges.length === 4 && edges.every(Number.isFinite) ? edges.map((number) => Math.round(number * 2) / 2) : null;
      }
      if (!value || typeof value !== "object") return null;
      const edges = [value.left, value.top, value.right, value.bottom];
      return edges.every(Number.isFinite) ? edges.map((number) => Math.round(number * 2) / 2) : null;
    };
    const safeTraceLayout = (value) => value && typeof value === "object" ? {
      identity: short(value.identity), card: safeTraceRect(value.card),
      announcement: safeTraceRect(value.announcement), activity: safeTraceRect(value.activity),
    } : null;
    const safeTraceBlockers = (value) => Array.isArray(value) ? value.slice(0, 12).map((entry) => ({
      id: short(entry?.id ?? entry, 96), rect: safeTraceRect(entry?.rect),
    })) : null;
    const traceTail = () => {
      try {
        const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
        const stages = new Set(["public-card-journey", "public-stage-layout-transition", "public-stage-reveal-readiness",
          "public-stage-reveal-first-paint", "public-activity-shared-transition"]);
        const keys = ["reason", "eventId", "publicCardId", "rootEventId", "phase", "generation", "identity",
          "layoutChangeReason", "h4Visible", "timerStatus", "candidate", "lastSafe", "blockers", "rect", "frame", "target"];
        return (trace?.entries ?? []).filter((entry) => stages.has(entry.stage)).slice(-10).map((entry) => ({
          stage: short(entry.stage, 64), data: Object.fromEntries(keys.filter((key) => entry.data?.[key] !== undefined).flatMap((key) => {
            const value = entry.data[key];
            if (["candidate", "rect", "frame", "target"].includes(key)) return [[key, safeTraceRect(value)]];
            if (key === "lastSafe") return [[key, safeTraceLayout(value)]];
            if (key === "blockers") return [[key, safeTraceBlockers(value)]];
            if (["reason", "eventId", "publicCardId", "rootEventId", "phase", "identity", "layoutChangeReason", "timerStatus"].includes(key)) {
              return typeof value === "string" ? [[key, short(value, 160)]] : [];
            }
            if (key === "generation") return Number.isFinite(value) ? [[key, value]] : [];
            return typeof value === "boolean" ? [[key, value]] : [];
          })),
        }));
      } catch { return []; }
    };
    const capture = () => {
      const table = document.querySelector(".play-table");
      const display = table?.querySelector(".public-card-display[data-public-card-display='true']") ?? null;
      const primary = [...(display?.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']") ?? [])]
        .slice(0, 4).map((element) => ({
          eventId: short(element.getAttribute("data-public-card-journey-event-id")),
          cardId: short(element.getAttribute("data-public-card-journey-card-id")),
          phase: short(element.getAttribute("data-public-card-journey-phase"), 16),
          layoutPending: short(element.getAttribute("data-public-card-journey-layout-pending"), 8),
          reason: short(element.getAttribute("data-public-card-journey-layout-reason"), 100),
          layoutIdentity: short(element.getAttribute("data-public-stage-layout-identity")),
          revealStarted: Boolean(element.getAttribute("data-public-card-journey-reveal-started-at")), rect: rect(element),
        }));
      const h4 = [...(display?.querySelectorAll("[data-public-card-announcement='true']") ?? [])]
        .slice(0, 8).map((element) => ({
          eventId: short(element.getAttribute("data-public-card-announcement-event-id")),
          h4EventId: short(element.getAttribute("data-public-h4-event-id")), owner: short(element.getAttribute("data-public-h4-owner"), 64),
          copyKey: short(element.getAttribute("data-public-card-announcement-copy-key")),
          delivery: short(element.getAttribute("data-public-card-announcement-delivery"), 32), painted: paint(element), rect: rect(element),
        }));
      const pac = table?.querySelector("[data-public-activity-chip='true']") ?? null;
      const protectedSelectors = [
        ["player-anchor", ".opponent-player-card[data-player-anchor], .player-square[data-player-anchor]"],
        ["countdown", ".visible-countdown"], ["console", ".console-guidance"], ["target-pool", ".card-pool-target-stage"],
        ["choice-stage", ".battlefield-choice-stage"], ["dock", ".local-player-dock"],
      ];
      const protectedRects = protectedSelectors.flatMap(([kind, selector]) =>
        [...document.querySelectorAll(selector)].slice(0, 8).map((element) => ({ kind, rect: rect(element) })));
      const record = {
        at: Math.round(performance.now()),
        table: table ? {
          scope: short(table.getAttribute("data-public-stage-layout-scope")), status: short(table.getAttribute("data-public-stage-layout-status"), 40),
          phase: short(table.getAttribute("data-public-stage-layout-phase"), 16), identity: short(table.getAttribute("data-public-stage-layout-identity")),
          failure: safeFailure(table), rect: rect(table),
        } : null,
        display: display ? {
          rootEventId: short(display.getAttribute("data-public-card-root-event-id")),
          interactionId: short(display.getAttribute("data-public-card-interaction-id")),
          viewerId: short(display.getAttribute("data-public-card-viewer-id")),
          layoutViewerId: short(display.getAttribute("data-public-card-layout-viewer-id")),
          layoutPending: short(display.getAttribute("data-public-card-layout-pending"), 8),
        } : null,
        primary, h4,
        pac: pac ? { kind: short(pac.getAttribute("data-public-activity-kind"), 40), layout: short(pac.getAttribute("data-public-activity-layout"), 48),
          blockers: short(pac.getAttribute("data-public-activity-placement-blockers"), 240), rect: rect(pac) } : null,
        consoleRect: rect(document.querySelector(".local-player-dock .console-guidance")),
        boardRect: rect(document.querySelector(".player-board")), protectedRects: protectedRects.slice(0, 24), trace: traceTail(),
      };
      const signature = JSON.stringify(record);
      if (signature !== previous) {
        previous = signature;
        ring.push(record);
        if (ring.length > 64) ring.shift();
      }
    };
    const observer = new MutationObserver(() => capture());
    const target = document.body ?? document.documentElement;
    if (target) observer.observe(target, { subtree: true, childList: true, attributes: true, attributeFilter: [
      "style", "data-public-card-journey-phase", "data-public-card-journey-layout-pending", "data-public-card-journey-layout-reason",
      "data-public-card-journey-reveal-started-at", "data-public-card-primary-card", "data-public-stage-layout-scope",
      "data-public-stage-layout-status", "data-public-stage-layout-phase", "data-public-stage-layout-failure",
      "data-public-stage-layout-identity", "data-public-card-layout-viewer-id", "data-public-card-layout-pending",
      "data-public-card-root-event-id", "data-public-card-interaction-id", "data-public-card-viewer-id",
      "data-public-card-announcement-event-id", "data-public-card-announcement-copy-key", "data-public-card-announcement-delivery",
      "data-public-h4-event-id", "data-public-h4-owner", "data-public-activity-layout", "data-public-activity-kind",
      "data-public-activity-placement-blockers",
    ] });
    capture();
    window.__ux3PublicLayoutProbe = { ring, stop: () => observer.disconnect() };
  });
}

async function stopPublicLayoutDiagnosticProbe(page) {
  await page.evaluate(() => window.__ux3PublicLayoutProbe?.stop?.()).catch(() => {});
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
  await page.locator(".local-player-dock .console-guidance").evaluate((consoleGuidance, offset) => {
    consoleGuidance.style.transform = `translateY(${offset}px)`;
  }, consoleOffset);
  await expect(pac).toHaveAttribute("data-public-activity-layout", "shared-safe-reflow", { timeout: 10_000 });
  if (expectTrace) {
    await expect.poll(async () => page.evaluate((expectedEventId) => {
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return trace?.entries?.findLast((entry) => entry.stage === "public-activity-shared-transition"
        && entry.data?.reason === "same-scene-safe-reflow" && entry.data?.eventId === expectedEventId)?.data ?? null;
    }, eventId)).toMatchObject({ reason: "same-scene-safe-reflow", eventId, publicCardId, viewerId });
  } else {
    expect(await page.evaluate(() => sessionStorage.getItem("wtk.game-ux-trace.document.v2"))).toBeNull();
  }
  const geometry = await pac.evaluate((chip) => {
    const table = chip.closest(".play-table");
    const tableRect = table.getBoundingClientRect();
    const chipRect = chip.getBoundingClientRect();
    const scaleX = tableRect.width / table.offsetWidth;
    const scaleY = tableRect.height / table.offsetHeight;
    return {
      sameNode: chip === window.__ux3PacRetainedNode,
      client: { left: chipRect.left, top: chipRect.top, right: chipRect.right, bottom: chipRect.bottom },
      local: { left: (chipRect.left - tableRect.left) / scaleX - table.clientLeft, top: (chipRect.top - tableRect.top) / scaleY - table.clientTop },
      styled: { left: Number.parseFloat(chip.style.left), top: Number.parseFloat(chip.style.top) },
    };
  });
  expect(geometry.sameNode, JSON.stringify(geometry)).toBe(true);
  const trace = expectTrace ? await page.evaluate((expectedEventId) => {
    const entries = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null")?.entries ?? [];
    return entries.findLast((entry) => entry.stage === "public-activity-shared-transition"
      && entry.data?.reason === "same-scene-safe-reflow" && entry.data?.eventId === expectedEventId)?.data ?? null;
  }, eventId) : null;
  if (expectTrace) {
    expect(trace?.rect).toMatchObject({ left: expect.any(Number), top: expect.any(Number), right: expect.any(Number), bottom: expect.any(Number) });
    for (const edge of ["left", "top", "right", "bottom"]) expect(Math.abs(trace.rect[edge] - geometry.client[edge])).toBeLessThan(2);
  }
  expect(Math.abs(geometry.local.left - geometry.styled.left)).toBeLessThan(2);
  expect(Math.abs(geometry.local.top - geometry.styled.top)).toBeLessThan(2);
  const retainedIdentity = await pac.getAttribute("data-public-stage-layout-identity");
  expect(retainedIdentity).toBeTruthy();
  const display = page.locator(".public-card-display[data-public-card-display='true']");
  const layoutViewerId = await display.getAttribute("data-public-card-layout-viewer-id");
  expect(layoutViewerId, "the retained shared scene is tied to the authenticated viewer").toBe(viewerId);
  await display.evaluate((element) => { element.dataset.publicCardLayoutViewerId = "stale-viewer"; });
  await expect.poll(() => pac.getAttribute("data-public-stage-layout-identity")).not.toBe(retainedIdentity);
  await consoleGuidance.evaluate((element, transform) => { element.style.transform = transform; }, originalConsoleTransform);
  await display.evaluate((element, viewerId) => { element.dataset.publicCardLayoutViewerId = viewerId; }, layoutViewerId);
  await expect(pac).toHaveAttribute("data-public-activity-layout", "shared-parked", { timeout: 10_000 });
  return { tableGeometry, geometry, trace, retainedIdentity };
}

async function stateFor(request, room, player) {
  const response = await request.get(`${API}/api/rooms?code=${room.code}&token=${player.token}`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function assertCommittedPhysicalJourney(page, event, physicalCard, actorName, { announcementActorName = actorName } = {}) {
  const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${physicalCard.id}"]`);
  await expect(journey).toHaveCount(1, { timeout: 20_000 });
  await expect(journey).toBeVisible();
  await expect(journey.locator(".played-card")).toBeVisible();
  const h4 = page.locator(`[data-public-card-announcement-event-id="${event.id}"]`);
  await expect(h4).toHaveCount(1, { timeout: 20_000 });
  try {
    await expect(h4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE", { timeout: 10_000 });
    await expect(h4).toBeVisible();
  } catch (error) {
    const diagnostic = await page.evaluate((eventId) => {
      const journey = [...document.querySelectorAll(".public-card-journey-card")]
        .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId);
      const h4Copies = [...document.querySelectorAll("[data-public-card-announcement-event-id]")]
        .filter((element) => element.getAttribute("data-public-card-announcement-event-id") === eventId);
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return {
        journey: journey ? {
          phase: journey.getAttribute("data-public-card-journey-phase"),
          layoutPending: journey.getAttribute("data-public-card-journey-layout-pending"),
          revealStarted: Boolean(journey.getAttribute("data-public-card-journey-reveal-started-at")),
        } : null,
        h4Copies: h4Copies.map((copy) => ({
          delivery: copy.getAttribute("data-public-card-announcement-delivery"),
          positioned: copy.getAttribute("data-public-card-announcement-positioned"),
          placement: copy.getAttribute("data-public-card-announcement-placement"),
          stability: copy.getAttribute("data-public-card-announcement-stability"),
          visible: copy.getClientRects().length > 0 && getComputedStyle(copy).visibility !== "hidden",
        })),
        revealFailures: trace?.entries?.filter((entry) => entry.stage === "public-stage-reveal-first-paint")
          .slice(-5).map((entry) => ({
            reason: entry.data?.reason ?? null,
            h4Visible: entry.data?.h4Visible ?? null,
            timerStatus: entry.data?.timerStatus ?? null,
          })) ?? [],
        observedTransitions: window.__ux3PublicLayoutProbe?.ring?.filter((entry) =>
          entry.primary?.some((candidate) => candidate.eventId === eventId)
          || entry.h4?.some((candidate) => candidate.eventId === eventId || candidate.h4EventId === eventId)
          || entry.table?.failure?.eventId === eventId).slice(-16) ?? [],
      };
    }, event.id);
    diagnostic.pageErrors = rendererFailuresByPage.get(page)?.pageErrorDetails ?? [];
    throw new Error(`Physical Journey H4 did not reach visible delivery: ${JSON.stringify(diagnostic)}; ${error.message}`);
  }
  await expect(h4).toContainText(announcementActorName);
  await expect(page.locator(`[data-public-h4-event-id="${event.id}"]`)).toBeVisible();
  return journey;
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

async function corruptNextPublicH4(page, mode) {
  await page.addStyleTag({ content: `
    [data-ux3-hotfix-h4-case="hidden"] { visibility: hidden !important; }
    [data-ux3-hotfix-h4-case="opacity-zero"] { opacity: 0 !important; }
    [data-ux3-hotfix-h4-case="display-none"] { display: none !important; }
    [data-ux3-hotfix-h4-hidden-ancestor="true"] { opacity: 0 !important; }
    [data-ux3-hotfix-h4-duplicate-visible="true"] { display: block !important; visibility: visible !important; opacity: 1 !important; }
  ` });
  await page.evaluate((caseName) => {
    let applied = false;
    const apply = (element) => {
      if (applied || !(element instanceof HTMLElement) || !element.matches("[data-public-h4-event-id]")) return;
      if (element.dataset.publicH4Owner !== "PublicCardDisplay") return;
      applied = true;
      window.__ux3HotfixH4MutationApplied = caseName;
      window.__ux3HotfixH4MutationBackup = {
        element,
        parent: element.parentNode,
        nextSibling: element.nextSibling,
        wrapper: null,
        clone: null,
        owner: element.dataset.publicH4Owner,
        eventId: element.dataset.publicH4EventId,
        announcementEventId: element.dataset.publicCardAnnouncementEventId,
      };
      switch (caseName) {
        case "hidden":
        case "opacity-zero":
        case "display-none":
          element.dataset.ux3HotfixH4Case = caseName;
          break;
        case "hidden-ancestor": {
          const wrapper = document.createElement("span");
          wrapper.dataset.ux3HotfixH4HiddenAncestor = "true";
          element.parentElement?.insertBefore(wrapper, element);
          wrapper.append(element);
          window.__ux3HotfixH4MutationBackup.wrapper = wrapper;
          break;
        }
        case "disconnected":
          element.remove();
          break;
        case "duplicate":
        case "duplicate-visible": {
          const duplicate = element.cloneNode(true);
          if (duplicate instanceof HTMLElement) {
            duplicate.dataset.publicCardAnnouncementDelivery = "VISIBLE";
            if (caseName === "duplicate-visible") duplicate.dataset.ux3HotfixH4DuplicateVisible = "true";
            else duplicate.style.visibility = "hidden";
          }
          element.closest(".public-card-display")?.append(duplicate);
          window.__ux3HotfixH4MutationBackup.clone = duplicate;
          break;
        }
        case "wrong-owner":
          element.dataset.publicH4Owner = "WrongOwner";
          break;
        case "wrong-event":
          element.dataset.publicH4EventId = "wrong-event";
          break;
        default:
          throw new Error(`Unknown H4 mutation case: ${caseName}`);
      }
      observer.disconnect();
    };
    const observer = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof HTMLElement) {
          apply(node);
          node.querySelectorAll("[data-public-h4-event-id]").forEach(apply);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }, mode);
}

async function restoreCorruptedPublicH4(page, mode) {
  await page.evaluate((caseName) => {
    const backup = window.__ux3HotfixH4MutationBackup;
    if (!backup) throw new Error(`No reversible H4 mutation was recorded for ${caseName}`);
    const { element, parent, nextSibling, wrapper, clone, owner, eventId, announcementEventId } = backup;
    if (caseName === "disconnected" && !element.isConnected && parent?.isConnected) {
      const reactReplacementExists = [...document.querySelectorAll("[data-public-card-announcement-event-id]")]
        .some((candidate) => candidate !== element
          && candidate.getAttribute("data-public-card-announcement-event-id") === announcementEventId);
      if (!reactReplacementExists) parent.insertBefore(element, nextSibling?.parentNode === parent ? nextSibling : null);
    }
    if (caseName === "hidden-ancestor" && wrapper?.isConnected) wrapper.replaceWith(element);
    if (caseName === "duplicate" || caseName === "duplicate-visible") clone?.remove();
    if (caseName === "wrong-owner") element.dataset.publicH4Owner = owner;
    if (caseName === "wrong-event") element.dataset.publicH4EventId = eventId;
    delete element.dataset.ux3HotfixH4Case;
    delete window.__ux3HotfixH4MutationBackup;
  }, mode);
}

async function hideNextPublicH4AtOpaqueAncestor(page) {
  await page.addStyleTag({ content: '[data-ux3-hotfix-h4-opaque-ancestor="true"] { opacity: 0 !important; }' });
  await page.evaluate(() => {
    const priorEventIds = new Set([...document.querySelectorAll("[data-public-h4-event-id]")]
      .map((element) => element.getAttribute("data-public-h4-event-id")));
    const state = { applied: false, eventId: null, element: null, wrapper: null, observer: null };
    const apply = (element) => {
      if (state.applied || !(element instanceof HTMLElement) || !element.matches("[data-public-h4-event-id]")) return;
      const eventId = element.getAttribute("data-public-h4-event-id");
      if (!eventId || priorEventIds.has(eventId) || element.getAttribute("data-public-h4-owner") !== "PublicCardDisplay") return;
      const parent = element.parentElement;
      if (!parent) return;
      const wrapper = document.createElement("div");
      wrapper.dataset.ux3HotfixH4OpaqueAncestor = "true";
      parent.insertBefore(wrapper, element);
      wrapper.append(element);
      state.applied = true;
      state.eventId = eventId;
      state.element = element;
      state.wrapper = wrapper;
      state.observer?.disconnect();
    };
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes" && record.target instanceof HTMLElement) apply(record.target);
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          apply(node);
          node.querySelectorAll("[data-public-h4-event-id]").forEach(apply);
        }
        if (state.applied) return;
      }
    });
    state.observer = observer;
    observer.observe(document.body, { subtree: true, childList: true, attributes: true,
      attributeFilter: ["data-public-h4-event-id", "data-public-card-announcement-event-id"] });
    window.__ux3GreenDragonH4Gate = state;
  });
}

async function restorePublicH4OpaqueAncestor(page) {
  await page.evaluate(() => {
    const state = window.__ux3GreenDragonH4Gate;
    state?.observer?.disconnect();
    if (state?.wrapper?.isConnected && state.element?.parentElement === state.wrapper) state.wrapper.replaceWith(state.element);
    document.querySelector('[data-ux3-hotfix-h4-opaque-ancestor="true"]')?.removeAttribute("data-ux3-hotfix-h4-opaque-ancestor");
    document.querySelectorAll("style").forEach((style) => {
      if (style.textContent?.includes('[data-ux3-hotfix-h4-opaque-ancestor="true"]')) style.remove();
    });
    delete window.__ux3GreenDragonH4Gate;
  }).catch(() => {});
}

test("a committed public draw is rendered as exactly one visible React H4 for every player", async ({ page, request }) => {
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
  const viewers = room.players;

  const actorStateResponse = await request.get(`${API}/api/rooms?code=${room.code}&token=${actor.token}`);
  expect(actorStateResponse.ok()).toBeTruthy();
  const actorState = await actorStateResponse.json();
  expect(actorState.currentAction.legalActions).toContain("draw");
  const drawResponse = await request.post(`${API}/api/rooms`, {
    data: { action: "draw", code: room.code, token: actor.token },
  });
  if (!drawResponse.ok()) throw new Error(`Committed draw failed: ${await drawResponse.text()}`);
  const drawResult = await drawResponse.json();
  const committedEvent = drawResult.room.timeline.find((event) =>
    event.publicFact?.committedOutcome?.changes?.some((change) =>
      change.kind === "CARD_DRAWN" && change.playerId === actor.id));
  expect(committedEvent, "the server response contains the persisted public draw result").toBeTruthy();
  expect(committedEvent.publicFact.committedOutcome.changes).toEqual([
    { kind: "CARD_DRAWN", playerId: actor.id, amount: 2, fromZone: "DECK", toZone: "HAND" },
  ]);

  await page.setViewportSize({ width: 440, height: 894 });
  const viewerPages = [];
  for (const viewer of viewers) {
    const viewerPage = viewerPages.length === 0 ? page : await page.context().newPage();
    if (viewerPages.length > 0) await viewerPage.setViewportSize({ width: 440, height: 894 });
    await viewerPage.addInitScript(({ code, token, name }) => {
      localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
    }, { code: room.code, token: viewer.token, name: viewer.name });
    await viewerPage.goto(`${API}/`);
    await expect(viewerPage.locator(".game-shell")).toBeVisible();
    viewerPages.push({ player: viewer, page: viewerPage });
  }

  const eventId = committedEvent.id;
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

    if (index === 1) {
      await viewerPage.reload();
      const retainedH4 = viewerPage.locator(`[data-public-card-announcement-event-id="${eventId}"]`);
      const retainedOwner = viewerPage.locator(`[data-public-h4-event-id="${eventId}"]`);
      await expect(retainedH4).toBeVisible();
      await expect(retainedOwner).toHaveCount(1);
      await expect(retainedOwner).toHaveAttribute("data-public-h4-public-sequence", String(committedEvent.publicSequence));
      await expect(retainedH4).toContainText("drew 2 cards");
      await expect(viewerPage.locator('[data-public-card-announcement="true"]:visible')).toHaveCount(1);
      visibleCopy = await retainedH4.innerText();
    }
    return visibleCopy;
  }));
  expect(new Set(viewerCopies).size, "actor and three observers receive identical public H4 copy").toBe(1);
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
    const attacker = await openPlayer(page, room, 0);
    const defender = await openPlayer(defenderPage, room, 1, { trace: false });
    await Promise.all([installPublicLayoutDiagnosticProbe(page), installPublicLayoutDiagnosticProbe(defenderPage),
      installAttackRevealProofProbe(page), installAttackRevealProofProbe(defenderPage)]);
    const attackerDock = page.locator(`.local-player-dock[data-player-anchor="${attacker.id}"]`);
    const attackCard = attackerDock.locator(`[data-hand-card-id="${attack.id}"] .game-card`);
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
    await assertCommittedPhysicalJourney(page, rootEvent, attack, attacker.name);
    await assertCommittedPhysicalJourney(defenderPage, rootEvent, attack, attacker.name);
    await assertNoRendererFailure(page, attackerFailures);
    await assertNoRendererFailure(defenderPage, defenderFailures);

    for (const viewer of [page, defenderPage]) {
      const journey = viewer.locator(`.public-card-journey-card[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-card-id="${attack.id}"]`);
      await expect(journey).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 20_000 });
      const pac = viewer.locator(".play-table [data-public-activity-chip='true']");
      await expect(pac).toBeVisible();
      expect(await pac.getAttribute("data-public-activity-kind")).not.toBe("turn");
      await expect(pac).toHaveAttribute("data-public-activity-layout", /^shared-/);
    }
    const defenderState = await stateFor(request, room, defender);
    expect(defenderState.currentAction.legalActions).toContain("respond");
    const answered = await postAcceptedAction(request, room, defender, { action: "respond", providerId: "card", cardId: dodge.id });
    const responseEvent = answered.room.timeline.find((event) => event.type === "card" && event.card?.id === dodge.id);
    expect(responseEvent).toBeTruthy();
    await Promise.all([assertFirstFullSizeAttackReveal(page, responseEvent.id),
      assertFirstFullSizeAttackReveal(defenderPage, responseEvent.id)]);
    for (const viewer of [page, defenderPage]) {
      const responseJourney = viewer.locator(`.public-card-journey-card[data-public-card-journey-event-id="${responseEvent.id}"][data-public-card-journey-card-id="${dodge.id}"]`);
      await expect(responseJourney).toHaveCount(1, { timeout: 20_000 });
      await expect(responseJourney.locator(".played-card")).toBeVisible();
      await assertNoRendererFailure(viewer, viewer === page ? attackerFailures : defenderFailures);
    }
    const afterDodge = await stateFor(request, room, attacker);
    expect(afterDodge.currentAction.actorId).toBe(attacker.id);
    expect(afterDodge.currentAction.legalActions).toContain("end_turn");
    const ended = await postAcceptedAction(request, room, attacker, { action: "end_turn" });
    expect(ended.room.turnSeat).toBe(1);
    expect(await defenderPage.evaluate(() => sessionStorage.getItem("wtk.game-ux-trace.document.v2"))).toBeNull();
  } finally {
    await Promise.all([stopPublicLayoutDiagnosticProbe(page), stopPublicLayoutDiagnosticProbe(defenderPage),
      page.evaluate(() => window.__ux3AttackRevealProof?.stop?.()).catch(() => {}),
      defenderPage.evaluate(() => window.__ux3AttackRevealProof?.stop?.()).catch(() => {})]);
    await defenderPage.close();
  }
});

test("shared-layout H4 placement waits for the current primary generation and wakes on its commit", async ({ page, request }) => {
  test.setTimeout(75_000);
  const weapon = card("ZhugeCrossbow", "ux3-hotfix-generation-weapon", "♣", "A");
  const room = await seedNormalPlayRoom(request, [
    { name: "GENERATION OWNER", hand: [weapon] },
    { name: "GENERATION SECOND", hand: [] },
    { name: "GENERATION THIRD", hand: [] },
    { name: "GENERATION FOURTH", hand: [] },
  ]);
  const failures = watchRendererFailures(page);
  try {
    const actor = await openPlayer(page, room, 0);
    await page.evaluate(() => {
      const gate = { caught: false, primary: null, identity: null, tableIdentity: null, tableStatus: null };
      const holdPublishedGeneration = () => {
        const table = document.querySelector(".play-table");
        const primary = table?.querySelector(".public-card-journey-card[data-public-card-primary-card='true']");
        const tableIdentity = table?.getAttribute("data-public-stage-layout-identity");
        const tableStatus = table?.getAttribute("data-public-stage-layout-status");
        const identity = primary?.getAttribute("data-public-stage-layout-identity");
        if (!(primary instanceof HTMLElement) || !tableIdentity || !tableStatus?.startsWith("shared-") || !identity) return;
        gate.caught = true;
        gate.primary = primary;
        gate.identity = identity;
        gate.tableIdentity = tableIdentity;
        gate.tableStatus = tableStatus;
        primary.removeAttribute("data-public-stage-layout-identity");
        observer.disconnect();
      };
      const observer = new MutationObserver(holdPublishedGeneration);
      observer.observe(document.body, { subtree: true, attributes: true,
        attributeFilter: ["data-public-stage-layout-identity", "data-public-stage-layout-status"] });
      window.__ux3GenerationGate = gate;
    });
    const committed = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: weapon.id });
    const event = committed.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === weapon.id);
    expect(event).toBeTruthy();
    const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${weapon.id}"]`);
    const h4 = page.locator(`[data-public-h4-owner="PublicCardDisplay"][data-public-h4-event-id="${event.id}"]`);
    await expect(journey).toHaveCount(1, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => window.__ux3GenerationGate?.caught ?? false)).toBe(true);
    const publication = await page.evaluate(() => ({
      caught: window.__ux3GenerationGate.caught,
      tableIdentity: window.__ux3GenerationGate.tableIdentity,
      tableStatus: window.__ux3GenerationGate.tableStatus,
      primaryIdentity: window.__ux3GenerationGate.identity,
      primaryIdentityHeld: !window.__ux3GenerationGate.primary.hasAttribute("data-public-stage-layout-identity"),
    }));
    expect(publication).toMatchObject({ caught: true, tableStatus: expect.stringMatching(/^shared-/),
      primaryIdentityHeld: true });
    expect(publication.tableIdentity).toBeTruthy();
    expect(publication.primaryIdentity).toBe(publication.tableIdentity);
    await expect(h4).not.toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE");
    await expect(h4).not.toBeVisible();

    const assertStillPending = async () => {
      await expect.poll(async () => h4.getAttribute("data-public-card-announcement-delivery")).not.toBe("VISIBLE");
      await expect(h4).not.toBeVisible();
    };
    await page.evaluate(() => {
      const gate = window.__ux3GenerationGate;
      gate.primary.setAttribute("data-public-stage-layout-identity", `${gate.identity}:stale`);
    });
    await assertStillPending();
    await page.evaluate(() => {
      const gate = window.__ux3GenerationGate;
      gate.primary.setAttribute("data-public-card-journey-event-id", "stale-public-event");
      gate.primary.setAttribute("data-public-stage-layout-identity", gate.identity);
    });
    await assertStillPending();
    await page.evaluate(() => {
      const gate = window.__ux3GenerationGate;
      gate.primary.setAttribute("data-public-card-journey-event-id", "restored-public-event");
      gate.primary.removeAttribute("data-public-stage-layout-identity");
    });
    await page.evaluate((eventId) => {
      const gate = window.__ux3GenerationGate;
      gate.primary.setAttribute("data-public-card-journey-event-id", eventId);
    }, event.id);
    await assertStillPending();

    const display = page.locator(".public-card-display[data-public-card-display='true']");
    const layoutViewerId = await display.getAttribute("data-public-card-layout-viewer-id");
    expect(layoutViewerId).toBe(actor.id);
    await display.evaluate((element) => { element.dataset.publicCardLayoutViewerId = "stale-viewer"; });
    await assertStillPending();
    await display.evaluate((element, viewerId) => { element.dataset.publicCardLayoutViewerId = viewerId; }, layoutViewerId);
    await assertStillPending();

    await journey.evaluate((element) => {
      element.style.display = "none";
      window.dispatchEvent(new Event("resize"));
    });
    await assertStillPending();
    await expect.poll(() => page.locator(".play-table").getAttribute("data-public-stage-layout-status")).toBe("unavailable");
    const earlyClearFailureText = await page.locator(".play-table").getAttribute("data-public-stage-layout-failure");
    const earlyClearFailure = JSON.parse(earlyClearFailureText ?? "null");
    expect(earlyClearFailure).toMatchObject({ reason: "PRIMARY_COUNT", roomId: room.code, viewerId: actor.id });
    expect((earlyClearFailureText ?? "").length).toBeLessThanOrEqual(2_400);
    await journey.evaluate((element) => {
      element.style.display = "";
      window.dispatchEvent(new Event("resize"));
    });
    await expect.poll(() => page.locator(".play-table").getAttribute("data-public-stage-layout-status")).toMatch(/^shared-/);
    await expect.poll(async () => journey.getAttribute("data-public-stage-layout-identity")).toBeTruthy();
    const restoredGeneration = await page.evaluate(() => ({
      table: document.querySelector(".play-table")?.getAttribute("data-public-stage-layout-identity"),
      primary: document.querySelector(".public-card-journey-card[data-public-card-primary-card='true']")
        ?.getAttribute("data-public-stage-layout-identity"),
    }));
    expect(restoredGeneration.primary).toBe(restoredGeneration.table);
    await expect(h4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE", { timeout: 15_000 });
    await expect(h4).toBeVisible();
    await expect(journey).toHaveAttribute("data-public-card-journey-phase", "reveal");
    await expect(journey).toHaveAttribute("data-public-card-journey-reveal-started-at", /.+/, { timeout: 15_000 });
    await expect(journey).toHaveAttribute("data-public-card-reveal-readiness", "ready");
    await expect(h4).toHaveAttribute("data-public-card-announcement-event-id", event.id);
    await assertNoRendererFailure(page, failures);

    await page.evaluate(() => {
      const table = document.querySelector(".play-table");
      const display = document.querySelector(".public-card-display[data-public-card-display='true']");
      const primary = display?.querySelector(".public-card-journey-card[data-public-card-primary-card='true']");
      const announcement = display?.querySelector("[data-public-card-announcement='true']");
      if (!(table instanceof HTMLElement) || !(display instanceof HTMLElement)
        || !(primary instanceof HTMLElement) || !(announcement instanceof HTMLElement)) {
        throw new Error("mounted H4 consumer nodes are unavailable for cleanup verification");
      }
      window.__ux3GenerationCleanupNodes = { table, display, primary, announcement };
    });
    await page.locator(".stage-system-menu-trigger").click();
    page.once("dialog", (dialog) => { void dialog.accept(); });
    await page.locator(".stage-system-exit").click();
    await expect(page.locator(".game-shell")).toHaveCount(0, { timeout: 10_000 });
    const cleanupSnapshot = await page.evaluate(() => {
      const nodes = window.__ux3GenerationCleanupNodes;
      if (!nodes) throw new Error("the mounted H4 consumer nodes were not retained for cleanup verification");
      const snapshot = () => ({
        delivery: nodes.announcement.getAttribute("data-public-card-announcement-delivery"),
        announcementStyle: nodes.announcement.getAttribute("style"),
        status: nodes.table.getAttribute("data-public-stage-layout-status"),
        identity: nodes.table.getAttribute("data-public-stage-layout-identity"),
        primaryPhase: nodes.primary.getAttribute("data-public-card-journey-phase"),
        primaryIdentity: nodes.primary.getAttribute("data-public-stage-layout-identity"),
        layoutPending: nodes.display.getAttribute("data-public-card-layout-pending"),
      });
      nodes.table.setAttribute("data-public-stage-layout-status", "shared-stale-after-unmount");
      nodes.table.setAttribute("data-public-stage-layout-identity", "stale-after-unmount");
      nodes.primary.setAttribute("data-public-card-journey-phase", "parked");
      nodes.primary.setAttribute("data-public-stage-layout-identity", "stale-after-unmount");
      nodes.display.setAttribute("data-public-card-layout-pending", "false");
      window.dispatchEvent(new Event("resize"));
      const afterMutation = snapshot();
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve({
        afterMutation, afterUnmountFrames: snapshot(),
        disconnected: !nodes.table.isConnected && !nodes.display.isConnected
          && !nodes.primary.isConnected && !nodes.announcement.isConnected,
      }))));
    });
    expect(cleanupSnapshot.disconnected).toBe(true);
    expect(cleanupSnapshot.afterUnmountFrames).toEqual(cleanupSnapshot.afterMutation,
      "the unmounted placement consumer has no scheduled late write after stale generation mutations");
  } finally {
    await page.evaluate(() => window.__ux3GenerationGate?.primary?.removeAttribute("data-public-stage-layout-identity")).catch(() => {});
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
    const heldRootWindow = await request.post(`${API}/__test/negation-window-clock`, {
      data: { code: room.code, windowId: rootWindowId, mode: "hold" },
    });
    expect(heldRootWindow.ok()).toBeTruthy();
    const rootJourney = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-card-id="${drawTwo.id}"]`);
    await expect(rootJourney).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 20_000 });
    const pacReflow = await assertScaledRetainedPacReflow(page, {
      eventId: rootEvent.id, publicCardId: drawTwo.id, viewerId: source.id,
    });
    expect(pacReflow.trace.reason).toBe("same-scene-safe-reflow");
    const pacTraceOff = await assertScaledRetainedPacReflow(observerPage, {
      eventId: rootEvent.id, publicCardId: drawTwo.id, viewerId: observer.id, expectTrace: false,
    });
    expect(pacTraceOff.trace).toBeNull();
    await assertNoRendererFailure(observerPage, observerFailures);
    await assertNoRendererFailure(page, sourceFailures);
    await assertCommittedPhysicalJourney(page, rootEvent, drawTwo, source.name);
    await assertCommittedPhysicalJourney(observerPage, rootEvent, drawTwo, source.name);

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
    await assertCommittedPhysicalJourney(page, negationEvent, negation, negator.name, { announcementActorName: source.name });
    await assertCommittedPhysicalJourney(observerPage, negationEvent, negation, negator.name, { announcementActorName: source.name });
    await assertNoRendererFailure(page, sourceFailures);
    await assertNoRendererFailure(observerPage, observerFailures);

    await settleNegationWindow(request, room, source, counterWindowId);
    const progressed = await stateFor(request, room, source);
    expect(progressed.pendingNegation).toBeNull();
    expect(progressed.currentAction.negationWindowId).toBeFalsy();
    expect(progressed.currentAction.actorId).toBe(source.id);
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

test("real Equipment play renders its exact public claim, physical CardFace, H4, and slot arrival", async ({ page, browser, request }) => {
  test.setTimeout(75_000);
  const weapon = card("ZhugeCrossbow", "ux3-hotfix-weapon", "♣", "A");
  const room = await seedNormalPlayRoom(request, [
    { name: "HOTFIX EQUIPPER", hand: [weapon] },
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
    const scaledTables = await Promise.all([page, observerPage].map((viewer) => viewer.evaluate(async () => {
      const table = document.querySelector(".play-table");
      if (!(table instanceof HTMLElement)) throw new Error("the mounted play table is unavailable for client-space H4 verification");
      table.style.transformOrigin = "top left";
      table.style.transform = "translate(13px, 9px) scale(0.96)";
      window.dispatchEvent(new Event("resize"));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const bounds = table.getBoundingClientRect();
      return { left: bounds.left, top: bounds.top, scaleX: bounds.width / table.offsetWidth, scaleY: bounds.height / table.offsetHeight };
    })));
    for (const geometry of scaledTables) {
      expect(geometry.left).not.toBe(0);
      expect(geometry.top).not.toBe(0);
      expect(geometry.scaleX).not.toBeCloseTo(1, 2);
      expect(geometry.scaleY).not.toBeCloseTo(1, 2);
    }
    const equipped = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: weapon.id });
    const equipEvent = equipped.room.timeline.find((event) => event.type === "card" && event.card?.id === weapon.id);
    expect(equipEvent).toBeTruthy();
    const ownerState = await stateFor(request, room, actor);
    expect(ownerState.players.find((player) => player.id === actor.id).equipmentCards.map((item) => item.id)).toContain(weapon.id);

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
        try {
          await expect(journey).toHaveAttribute("data-public-card-journey-reveal-started-at", /.+/);
        } catch (error) {
          const paintState = await page.evaluate((eventId) => {
            const table = document.querySelector(".play-table");
            const primary = [...(table?.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']") ?? [])]
              .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId);
            const copies = [...document.querySelectorAll("[data-public-h4-event-id]")]
              .filter((element) => element.getAttribute("data-public-h4-event-id") === eventId);
            let failure = null;
            try { failure = JSON.parse(table?.getAttribute("data-public-stage-layout-failure") ?? "null"); }
            catch { failure = { parseError: true }; }
            const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
            const rect = (element) => {
              if (!(element instanceof HTMLElement)) return null;
              const bounds = element.getBoundingClientRect();
              return [bounds.left, bounds.top, bounds.right, bounds.bottom].map((value) => Math.round(value * 2) / 2);
            };
            return {
              table: table ? { status: table.getAttribute("data-public-stage-layout-status"),
                phase: table.getAttribute("data-public-stage-layout-phase"),
                identity: table.getAttribute("data-public-stage-layout-identity"), failure } : null,
              display: table?.querySelector(".public-card-display") ? {
                layoutViewerId: table.querySelector(".public-card-display").getAttribute("data-public-card-layout-viewer-id"),
                rootEventId: table.querySelector(".public-card-display").getAttribute("data-public-card-root-event-id"),
                layoutPending: table.querySelector(".public-card-display").getAttribute("data-public-card-layout-pending"),
              } : null,
              journey: primary ? { phase: primary.getAttribute("data-public-card-journey-phase"),
                size: primary.getAttribute("data-public-card-journey-size"),
                readiness: primary.getAttribute("data-public-card-reveal-readiness"),
                layoutPending: primary.getAttribute("data-public-card-journey-layout-pending"),
                revealStartedAt: primary.getAttribute("data-public-card-journey-reveal-started-at"),
                identity: primary.getAttribute("data-public-stage-layout-identity"), rect: rect(primary) } : null,
              h4: copies.map((element) => ({ owner: element.getAttribute("data-public-h4-owner"),
                delivery: element.getAttribute("data-public-card-announcement-delivery"),
                positioned: element.getAttribute("data-public-card-announcement-positioned"),
                identity: element.getAttribute("data-public-stage-layout-identity"), rect: rect(element),
                ancestorOpacity: getComputedStyle(element.parentElement).opacity })),
              pac: table?.querySelector("[data-public-activity-chip='true']") ? {
                identity: table.querySelector("[data-public-activity-chip='true']").getAttribute("data-public-stage-layout-identity"),
                layout: table.querySelector("[data-public-activity-chip='true']").getAttribute("data-public-activity-layout"),
                rect: rect(table.querySelector("[data-public-activity-chip='true']")),
              } : null,
              firstPaint: trace?.entries?.filter((entry) => entry.stage === "public-stage-reveal-first-paint"
                && entry.data?.eventId === eventId).slice(-8).map((entry) => ({ reason: entry.data?.reason ?? null,
                timerStatus: entry.data?.timerStatus ?? null, h4Visible: entry.data?.h4Visible ?? null,
                geometry: entry.data?.frame ?? entry.data?.candidate ?? entry.data?.lastSafe ?? null })) ?? [],
            };
          }, equipEvent.id);
          throw new Error(`Equipment reveal clock did not start with its matching visible H4: ${JSON.stringify(paintState)}; ${error.message}`);
        }
      }
    }
    const weaponSlot = page.locator(`[data-player-equipment-slot-owner="${actor.id}"][data-slot="weapon"]`);
    await expect(weaponSlot.locator(`[data-equipment-id="${weapon.id}"]`)).toHaveCount(1);
    expect(ownerState.currentAction.legalActions).toContain("end_turn");
    const ended = await postAcceptedAction(request, room, actor, { action: "end_turn" });
    expect(ended.room.turnSeat).toBe(1);
  } finally {
    await observerPage.close();
  }
});

test("trace-active equipment consumer records the rounded primary-rect fallback while H4 is hidden", async ({ page, request }) => {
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
    await corruptNextPublicH4(page, "hidden");
    const committed = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: weapon.id });
    const event = committed.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === weapon.id);
    expect(event).toBeTruthy();
    const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${weapon.id}"]`);
    await expect(journey).toHaveCount(1, { timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => window.__ux3HotfixH4MutationApplied ?? null)).toBe("hidden");
    await expect.poll(async () => page.evaluate((eventId) => {
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return trace?.entries?.filter((entry) => entry.stage === "public-stage-reveal-first-paint"
        && entry.data?.eventId === eventId && entry.data?.frame != null
        && entry.data?.reason !== "paint-enabled-clock-started").slice(-1)[0] ?? null;
    }, event.id)).not.toBeNull();
    const diagnostic = await page.evaluate((eventId) => {
      const entries = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null")?.entries ?? [];
      const entry = entries.findLast((candidate) => candidate.stage === "public-stage-reveal-first-paint"
        && candidate.data?.eventId === eventId && candidate.data?.frame != null
        && candidate.data?.reason !== "paint-enabled-clock-started");
      return entry ? { reason: entry.data.reason, frame: entry.data.frame,
        timerStatus: entry.data.timerStatus, eventId: entry.data.eventId } : null;
    }, event.id);
    expect(diagnostic?.reason).toEqual(expect.any(String));
    expect(diagnostic.frame).toHaveLength(4);
    expect(diagnostic.frame.every((value) => Number.isFinite(value) && Math.round(value * 2) / 2 === value)).toBe(true);
    await expect(journey).toHaveAttribute("data-public-card-journey-phase", "reveal");
    expect(await journey.getAttribute("data-public-card-journey-reveal-started-at")).toBeNull();
    await restoreCorruptedPublicH4(page, "hidden");
    const h4 = page.locator(`[data-public-h4-owner="PublicCardDisplay"][data-public-h4-event-id="${event.id}"]`);
    await expect(h4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE", { timeout: 15_000 });
    await expect(journey).toHaveAttribute("data-public-card-journey-reveal-started-at", /.+/, { timeout: 15_000 });
    await expect(journey).toHaveAttribute("data-public-card-journey-phase", /^(move|parked)$/, { timeout: 20_000 });
    await assertNoRendererFailure(page, failures);
  } finally {
    await page.close();
  }
});

test("Retaliation private result waits for its first visible frame and stays anonymous to observers", async ({ browser, request }) => {
  test.setTimeout(120_000);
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
  try {
    await targetPage.addInitScript(() => {
      const hiddenResults = new Set();
      const originalOpacity = new WeakMap();
      const hideResult = (element) => {
        if (!(element instanceof HTMLElement) || !element.matches("[data-public-result-event-id]")) return;
        if (!originalOpacity.has(element)) originalOpacity.set(element, {
          value: element.style.getPropertyValue("opacity"),
          priority: element.style.getPropertyPriority("opacity"),
        });
        element.dataset.ux3PrivateResultHidden = "true";
        element.style.setProperty("opacity", "0", "important");
        hiddenResults.add(element);
      };
      const scan = (root) => {
        if (root instanceof HTMLElement) hideResult(root);
        if (root instanceof Document || root instanceof HTMLElement || root instanceof DocumentFragment) {
          root.querySelectorAll?.("[data-public-result-event-id]").forEach(hideResult);
        }
      };
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === "attributes" && record.target instanceof HTMLElement) hideResult(record.target);
          for (const node of record.addedNodes) scan(node);
        }
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true,
        attributeFilter: ["data-public-result-event-id"] });
      scan(document);
      window.__ux3PrivateResultVisibility = {
        hide: () => scan(document),
        reveal: () => {
          observer.disconnect();
          for (const element of hiddenResults) {
            const previous = originalOpacity.get(element);
            delete element.dataset.ux3PrivateResultHidden;
            if (previous?.value) element.style.setProperty("opacity", previous.value, previous.priority);
            else element.style.removeProperty("opacity");
          }
          hiddenResults.clear();
        },
      };
      window.__ux3PrivateResultSeenWrites ??= [];
      if (!Storage.prototype.setItem.__ux3PrivateResultTracker) {
        const originalSetItem = Storage.prototype.setItem;
        const trackedSetItem = function (key, value) {
          if (key.startsWith("wtk:private-acquisition-result:v1:")) window.__ux3PrivateResultSeenWrites.push(key);
          return originalSetItem.call(this, key, value);
        };
        trackedSetItem.__ux3PrivateResultTracker = true;
        Storage.prototype.setItem = trackedSetItem;
      }
    });
    const source = await openPlayer(sourcePage, room, 0, { trace: false });
    const observer = await openPlayer(observerPage, room, 2);
    const target = await openPlayer(targetPage, room, 3, { trace: false });

    await postAcceptedAction(request, room, source, { action: "play_card", cardId: attack.id, targetId: target.id });
    await postAcceptedAction(request, room, target, { action: "decline_response" });
    const triggerState = await stateFor(request, room, target);
    expect(triggerState.currentAction).toMatchObject({ kind: "trigger", actorId: target.id });
    const retaliation = triggerState.currentAction.triggerOptions.find((option) => option.effectId === "sima_yi_fankui");
    expect(retaliation?.selection?.eligibleKeys).toContain("hand:0");
    const committed = await postAcceptedAction(request, room, target, {
      action: "trigger", providerId: "sima_yi_fankui", cardKeys: ["hand:0"],
    });
    const settlement = committed.room.timeline.find((event) =>
      event.publicCardAcquisitionSettlement?.acquisitionKind === "RETALIATION");
    expect(settlement).toBeTruthy();
    const targetProjection = await stateFor(request, room, target);
    const participant = targetProjection.privateStealParticipantResult;
    expect(participant).toMatchObject({
      acquisitionKind: "RETALIATION", role: "TAKER", viewerId: target.id,
      settlementEventId: settlement.id, physicalCardId: acquiredCard.id, card: acquiredCard,
    });
    const scope = ["wtk:private-acquisition-result:v1", room.code, target.id, settlement.id, "TAKER", acquiredCard.id]
      .map((part) => encodeURIComponent(part)).join(":");
    const targetResult = targetPage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(targetResult).toHaveAttribute("data-public-result-layout", "placed", { timeout: 20_000 });
    await expect(targetResult).toHaveAttribute("data-public-result-face", "private");
    await expect(targetResult).toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    expect(await targetResult.evaluate((element) => getComputedStyle(element).opacity)).toBe("0");
    await targetPage.waitForTimeout(250);
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBeNull();
    expect(await targetPage.evaluate(() => window.__ux3PrivateResultSeenWrites)).toEqual([],
      "repeated invisible frames must not mark the participant result as seen");
    await assertNoRendererFailure(targetPage, targetFailures);

    await targetPage.locator(".stage-system-menu-trigger").click();
    targetPage.once("dialog", (dialog) => { void dialog.accept(); });
    await targetPage.locator(".stage-system-exit").click();
    await expect(targetPage.locator(".game-shell")).toHaveCount(0, { timeout: 10_000 });
    await targetPage.waitForTimeout(250);
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBeNull();
    expect(await targetPage.evaluate(() => window.__ux3PrivateResultSeenWrites)).toEqual([],
      "unmounting an invisible real settlement cancels its pending first-paint callback");

    await targetPage.reload();
    await expect(targetPage.locator(".game-shell")).toBeVisible();
    const rejoinedHiddenResult = targetPage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(rejoinedHiddenResult).toHaveAttribute("data-public-result-face", "private", { timeout: 20_000 });
    await expect(rejoinedHiddenResult).toHaveAttribute("data-public-result-layout", "placed");
    expect(await rejoinedHiddenResult.evaluate((element) => getComputedStyle(element).opacity)).toBe("0");
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBeNull();
    expect(await targetPage.evaluate(() => window.__ux3PrivateResultSeenWrites)).toEqual([],
      "rejoin while hidden still does not consume the taker's first presentation");

    const observerResult = observerPage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(observerResult).toHaveAttribute("data-public-result-face", "anonymous-back", { timeout: 15_000 });
    await expect(observerResult).not.toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    const observerH4 = observerPage.locator(`[data-public-h4-event-id="${settlement.id}"]`);
    await expect(observerH4).toContainText(`A concealed Hand card was obtained from ${target.name}`);
    const observerLeaks = await observerPage.evaluate(({ eventId, cardId, cardName, rank, suit, scopeKey }) => {
      const result = [...document.querySelectorAll("[data-public-result-event-id]")]
        .find((element) => element.getAttribute("data-public-result-event-id") === eventId);
      const surface = result?.closest(".public-result-card-layer");
      const surfaceNodes = surface ? [surface, ...surface.querySelectorAll("*")] : [];
      const attributes = surfaceNodes.flatMap((element) => [...element.attributes].map((attribute) => attribute.value));
      const labels = surfaceNodes.map((element) => element.getAttribute("aria-label")).filter(Boolean);
      const resultText = [surface?.textContent ?? "", ...labels].join(" ");
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return {
      text: document.body.innerText.includes(cardId),
      accessibility: [...document.querySelectorAll("[aria-label]")].some((element) => element.getAttribute("aria-label")?.includes(cardId)),
      hasPrivateFace: Boolean(surface?.querySelector(".played-card")),
      resultMarkers: { cardId: attributes.some((value) => value.includes(cardId)), scope: attributes.some((value) => value.includes(scopeKey)),
        cardName: resultText.includes(cardName), rank: resultText.includes(rank), suit: resultText.includes(suit) },
      publicResultCardIds: [...document.querySelectorAll(".public-result-card[data-public-result-card-id]")]
        .map((element) => element.getAttribute("data-public-result-card-id")),
      traceEnabled: Boolean(trace), traceHasPrivateCard: JSON.stringify(trace).includes(cardId),
    }; }, { eventId: settlement.id, cardId: acquiredCard.id, cardName: "Peach", rank: acquiredCard.rank,
      suit: acquiredCard.suit, scopeKey: scope });
    expect(observerLeaks).toEqual({ text: false, accessibility: false, hasPrivateFace: false,
      resultMarkers: { cardId: false, scope: false, cardName: false, rank: false, suit: false },
      publicResultCardIds: [], traceEnabled: true, traceHasPrivateCard: false });
    const observerProjection = await stateFor(request, room, observer);
    expect(observerProjection.privateStealParticipantResult).toBeNull();
    expect(JSON.stringify(observerProjection)).not.toContain(acquiredCard.id);
    await assertNoRendererFailure(observerPage, observerFailures);

    const formerOwnerProjection = await stateFor(request, room, source);
    expect(formerOwnerProjection.privateStealParticipantResult).toMatchObject({
      role: "FORMER_OWNER", viewerId: source.id, settlementEventId: settlement.id,
      physicalCardId: acquiredCard.id, card: acquiredCard,
    });
    const sourceResult = sourcePage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(sourceResult).toHaveAttribute("data-public-result-face", "private");
    await expect(sourceResult).toHaveAttribute("data-public-result-card-id", acquiredCard.id);

    await expect(targetResult).toHaveAttribute("data-public-result-face", "private");
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBeNull();
    await targetPage.evaluate(() => window.__ux3PrivateResultVisibility?.reveal?.());
    await expect.poll(() => targetResult.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThan(0.01);
    await expect(targetResult).toBeVisible();
    await expect.poll(() => targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBe("1");
    await targetPage.waitForTimeout(180);
    expect(await targetPage.evaluate((key) => window.__ux3PrivateResultSeenWrites.filter((entry) => entry === key).length, scope)).toBe(1,
      "the exact taker scope is marked once, on its first visible placed frame");
    await expect(sourcePage.locator(`[data-public-result-event-id="${settlement.id}"]`))
      .toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    await assertNoRendererFailure(targetPage, targetFailures);
    await assertNoRendererFailure(sourcePage, sourceFailures);

    expect(await targetPage.evaluate((key) => window.__ux3PrivateResultSeenWrites.filter((entry) => entry === key).length, scope)).toBe(1);
    await targetPage.reload();
    await expect(targetPage.locator(".game-shell")).toBeVisible();
    await targetPage.evaluate(() => window.__ux3PrivateResultVisibility?.reveal?.());
    const rejoinedSeenResult = targetPage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(rejoinedSeenResult).toHaveAttribute("data-public-result-face", "anonymous-back", { timeout: 20_000 });
    await expect(rejoinedSeenResult).not.toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBe("1",
      "the normal authenticated rejoin retains the exact scoped seen marker and cannot replay the private face");
    expect(await targetPage.evaluate((key) => window.__ux3PrivateResultSeenWrites.filter((entry) => entry === key).length, scope)).toBe(0,
      "rejoin does not write the private-result seen marker a second time");
  } finally {
    await Promise.all([targetPage.close(), sourcePage.close(), observerPage.close()]);
  }
});

test("visible-H4 equipment holds fail closed for unsafe paint, identity, connection, or duplicates", async ({ browser, request }) => {
  test.setTimeout(180_000);
  const cases = ["hidden", "opacity-zero", "display-none", "hidden-ancestor", "disconnected", "duplicate", "duplicate-visible", "wrong-owner", "wrong-event"];
  const browserContext = await browser.newContext();
  try {
  for (const [index, mode] of cases.entries()) {
    await test.step(mode, async () => {
      const page = await browserContext.newPage();
      const weapon = card("ZhugeCrossbow", `ux3-hotfix-h4-${mode}`, "♣", "A");
      const privateCard = card("Peach", `ux3-hotfix-private-${mode}`, "♥", "9");
      try {
        const room = await seedNormalPlayRoom(request, [
          { name: `H4 CHECK ${index}`, hand: [weapon, privateCard] },
          { name: "H4 CHECK TARGET", hand: [] },
          { name: "H4 CHECK THIRD", hand: [] },
          { name: "H4 CHECK FOURTH", hand: [] },
        ]);
        const failures = watchRendererFailures(page);
        const actor = await openPlayer(page, room, 0);
        await corruptNextPublicH4(page, mode);
        const committed = await postAcceptedAction(request, room, actor, { action: "play_card", cardId: weapon.id });
        const event = committed.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === weapon.id);
        expect(event, "the server accepted the actual equipment action").toBeTruthy();
        const journey = page.locator(`.public-card-journey-card[data-public-card-journey-event-id="${event.id}"][data-public-card-journey-card-id="${weapon.id}"]`);
        await expect(journey).toHaveCount(1, { timeout: 20_000 });
        await expect.poll(() => page.evaluate(() => window.__ux3HotfixH4MutationApplied ?? null)).toBe(mode);
        await expect(journey).toHaveAttribute("data-public-zone-transition-event-id", event.id);
        await expect(journey).toHaveAttribute("data-public-zone-transition-card-id", weapon.id);
        await expect(journey).toHaveAttribute("data-public-zone-transition-destination", "EQUIPMENT");
        await expect(journey).toHaveAttribute("data-public-zone-transition-owner-id", actor.id);
        await expect(journey).toHaveAttribute("data-public-zone-transition-slot", "weapon");

        if (mode === "duplicate" || mode === "duplicate-visible") {
          await expect(page.locator(`[data-public-h4-event-id="${event.id}"]`)).toHaveCount(2);
        } else if (mode === "disconnected") {
          await expect(page.locator(`[data-public-card-announcement-event-id="${event.id}"]`)).toHaveCount(0);
        } else if (mode === "wrong-owner") {
          await expect(page.locator(`[data-public-card-announcement-event-id="${event.id}"]`)).toHaveAttribute("data-public-h4-owner", "WrongOwner");
        } else if (mode === "wrong-event") {
          await expect(page.locator(`[data-public-card-announcement-event-id="${event.id}"]`)).toHaveAttribute("data-public-h4-event-id", "wrong-event");
        }

        await expect(journey).toHaveAttribute("data-public-card-journey-phase", "reveal");
        await page.waitForTimeout(4_250);
        await expect(journey).toHaveAttribute("data-public-card-journey-phase", "reveal");
        expect(await journey.getAttribute("data-public-card-journey-reveal-started-at")).toBeNull();
        const heldH4State = await page.evaluate((eventId) => {
          const table = document.querySelector(".play-table");
          const copies = [...document.querySelectorAll("[data-public-card-announcement-event-id]")]
            .filter((element) => element.getAttribute("data-public-card-announcement-event-id") === eventId);
          const details = copies.map((element) => {
            const rect = element.getBoundingClientRect();
            let paintEnabled = element.isConnected && rect.width > 0 && rect.height > 0;
            for (let ancestor = element; paintEnabled && ancestor instanceof HTMLElement; ancestor = ancestor.parentElement) {
              const style = getComputedStyle(ancestor);
              paintEnabled = style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
            }
            return {
              owner: element.getAttribute("data-public-h4-owner"),
              h4EventId: element.getAttribute("data-public-h4-event-id"),
              delivery: element.getAttribute("data-public-card-announcement-delivery"),
              copyKey: element.getAttribute("data-public-card-announcement-copy-key"),
              paintEnabled,
              rect: [rect.left, rect.top, rect.right, rect.bottom].map((value) => Math.round(value * 2) / 2),
            };
          });
          const journey = [...document.querySelectorAll(".public-card-journey-card")]
            .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId);
          let providerFailure = null;
          try { providerFailure = JSON.parse(table?.getAttribute("data-public-stage-layout-failure") ?? "null"); } catch { providerFailure = { parseError: true }; }
          const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
          const firstPaint = trace?.entries?.filter((entry) => entry.stage === "public-stage-reveal-first-paint"
            && entry.data?.eventId === eventId).slice(-6).map((entry) => ({
            reason: entry.data?.reason ?? null, h4Visible: entry.data?.h4Visible ?? null,
            timerStatus: entry.data?.timerStatus ?? null,
          })) ?? [];
          return {
            copyCount: copies.length, validVisibleCount: details.filter((copy) => copy.owner === "PublicCardDisplay"
              && copy.h4EventId === eventId && copy.paintEnabled).length,
            copies: details,
            provider: { scope: table?.getAttribute("data-public-stage-layout-scope") ?? null,
              status: table?.getAttribute("data-public-stage-layout-status") ?? null,
              phase: table?.getAttribute("data-public-stage-layout-phase") ?? null,
              identity: table?.getAttribute("data-public-stage-layout-identity") ?? null, failure: providerFailure },
            journey: journey ? { phase: journey.getAttribute("data-public-card-journey-phase"),
              layoutPending: journey.getAttribute("data-public-card-journey-layout-pending"),
              revealStarted: Boolean(journey.getAttribute("data-public-card-journey-reveal-started-at")) } : null,
            firstPaint,
          };
        }, event.id);
        expect(heldH4State.journey, JSON.stringify(heldH4State)).toMatchObject({ phase: "reveal", revealStarted: false });
        expect(heldH4State.copyCount, JSON.stringify(heldH4State)).toBe(mode === "disconnected" ? 0
          : mode === "duplicate" || mode === "duplicate-visible" ? 2 : 1);
        await assertNoRendererFailure(page, failures);
        const trace = await page.evaluate(() => JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null"));
        expect(JSON.stringify(trace)).not.toContain(actor.token);
        expect(JSON.stringify(trace)).not.toContain(privateCard.id);
        if (mode === "duplicate" || mode === "duplicate-visible") {
          await expect(page.locator(`[data-public-h4-event-id="${event.id}"]`)).toHaveCount(2,
            "both matching copies remain present for the full protected interval");
        }
        await restoreCorruptedPublicH4(page, mode);
        const restoredH4 = page.locator(`[data-public-card-announcement-event-id="${event.id}"]`);
        await expect(restoredH4).toHaveCount(1);
        await expect(restoredH4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE", { timeout: 10_000 });
        await expect(journey).toHaveAttribute("data-public-card-journey-reveal-started-at", /.+/, { timeout: 10_000 });
        await expect(journey).toHaveAttribute("data-public-card-journey-phase", /^(move|parked)$/, { timeout: 20_000 });
        const recovered = await stateFor(request, room, actor);
        const equippedIds = recovered.players.find((player) => player.id === actor.id).equipmentCards.map((item) => item.id);
        expect(equippedIds.filter((id) => id === weapon.id)).toHaveLength(1, "the physical card arrives exactly once");
        const weaponSlot = page.locator(`[data-player-equipment-slot-owner="${actor.id}"][data-slot="weapon"]`);
        await expect(weaponSlot.locator(`[data-equipment-id="${weapon.id}"]`)).toHaveCount(1);
        expect(recovered.currentAction.actorId).toBe(actor.id);
        expect(recovered.currentAction.legalActions).toContain("end_turn");
        const ended = await postAcceptedAction(request, room, actor, { action: "end_turn" });
        expect(ended.room.turnSeat).toBe(1, "the recovered equipment Journey leaves the next legal action available");
      } finally {
        await page.close();
      }
    });
  }
  } finally {
    await browserContext.close();
  }
});

test("real Green Dragon Blade Effect Frame waits for hidden-ancestor paint, then progresses for actor and target", async ({ page, browser, request }) => {
  test.setTimeout(100_000);
  const weapon = card("GreenDragonBlade", "ux3-hotfix-frame-weapon", "♠", "5");
  const firstAttack = card("Attack", "ux3-hotfix-frame-first-attack", "♦", "8");
  const followUpAttack = card("Attack", "ux3-hotfix-frame-follow-up", "♥", "Q");
  const firstDodge = card("Dodge", "ux3-hotfix-frame-first-dodge", "♣", "6");
  const followUpDodge = card("Dodge", "ux3-hotfix-frame-follow-up-dodge", "♣", "8");
  const unusedPrivateCard = card("Peach", "ux3-hotfix-private-hand-marker", "♦", "3");
  const room = await seedNormalPlayRoom(request, [
    { name: "HOTFIX FRAME OWNER", hand: [weapon, firstAttack, followUpAttack] },
    { name: "HOTFIX FRAME TARGET", hand: [firstDodge, followUpDodge] },
    { name: "HOTFIX FRAME OBSERVER", hand: [unusedPrivateCard] },
    { name: "HOTFIX FRAME FOURTH", hand: [] },
  ]);
  const targetPage = await browser.newPage();
  const ownerFailures = watchRendererFailures(page);
  const targetFailures = watchRendererFailures(targetPage);
  try {
    const owner = await openPlayer(page, room, 0);
    const target = await openPlayer(targetPage, room, 1);
    const equipped = await postAcceptedAction(request, room, owner, { action: "play_card", cardId: weapon.id });
    expect(equipped.room.players.find((player) => player.id === owner.id).equipmentCards).toContainEqual(weapon);
    await postAcceptedAction(request, room, owner, { action: "play_card", cardId: firstAttack.id, targetId: target.id });
    await postAcceptedAction(request, room, target, { action: "respond", providerId: "card", cardId: firstDodge.id });

    const triggerState = await stateFor(request, room, owner);
    expect(triggerState.currentAction).toMatchObject({ kind: "trigger", actorId: owner.id });
    expect(triggerState.currentAction.triggerOptions.map((option) => option.effectId)).toContain("green_dragon_blade_attack_dodged");
    await hideNextPublicH4AtOpaqueAncestor(page);

    const followed = await postAcceptedAction(request, room, owner, {
      action: "trigger", providerId: "green_dragon_blade_attack_dodged", cardId: followUpAttack.id,
    });
    const event = followed.room.timeline.find((entry) => entry.type === "card" && entry.card?.id === followUpAttack.id);
    expect(event).toBeTruthy();
    await expect.poll(() => page.evaluate(() => window.__ux3GreenDragonH4Gate?.eventId ?? null)).toBe(event.id);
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
    await expect(ownerJourney).toHaveCount(1);
    await expect(ownerFrame).toBeVisible();
    await expect(ownerFrame.locator(".public-card-effect-frame-title")).toBeVisible();
    await expect(ownerFrame.locator(`[data-public-card-effect-frame-card-id="${followUpAttack.id}"]`)).toBeVisible();
    const h4 = page.locator(`[data-public-h4-owner="PublicCardDisplay"][data-public-h4-event-id="${event.id}"]`);
    await expect(h4).toHaveCSS("opacity", "1");
    const ancestorPaint = await h4.evaluate((element) => {
      const wrapper = element.closest('[data-ux3-hotfix-h4-opaque-ancestor="true"]');
      return { wrappedOnlyH4: wrapper?.children.length === 1 && wrapper.firstElementChild === element,
        h4Opacity: getComputedStyle(element).opacity, ancestorOpacity: wrapper ? getComputedStyle(wrapper).opacity : null };
    });
    expect(ancestorPaint).toEqual({ wrappedOnlyH4: true, h4Opacity: "1", ancestorOpacity: "0" });
    expect(await ownerJourney.getAttribute("data-public-card-journey-reveal-started-at")).toBeNull();
    await page.waitForTimeout(4_200);
    const heldFrameProof = await page.evaluate((eventId) => {
      const rect = (element) => {
        if (!(element instanceof HTMLElement)) return null;
        const bounds = element.getBoundingClientRect();
        return [bounds.left, bounds.top, bounds.right, bounds.bottom].map((value) => Math.round(value * 2) / 2);
      };
      const h4 = [...document.querySelectorAll("[data-public-h4-owner='PublicCardDisplay'][data-public-h4-event-id]")]
        .find((element) => element.getAttribute("data-public-h4-event-id") === eventId);
      const journey = [...document.querySelectorAll(".public-card-journey-card")]
        .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId);
      const frame = journey?.querySelector(".public-card-effect-frame-panel");
      const table = document.querySelector(".play-table");
      const display = document.querySelector(".public-card-display");
      let providerFailure = null;
      try { providerFailure = JSON.parse(table?.getAttribute("data-public-stage-layout-failure") ?? "null"); }
      catch { providerFailure = { parseError: true }; }
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return {
        journey: journey ? { phase: journey.getAttribute("data-public-card-journey-phase"),
          size: journey.getAttribute("data-public-card-journey-size"),
          revealStartedAt: journey.getAttribute("data-public-card-journey-reveal-started-at"),
          rect: rect(journey) } : null,
        h4: h4 ? { delivery: h4.getAttribute("data-public-card-announcement-delivery"),
          opacity: getComputedStyle(h4).opacity, ancestorOpacity: getComputedStyle(h4.parentElement).opacity, rect: rect(h4) } : null,
        frame: frame ? { rect: rect(frame), title: rect(frame.querySelector(".public-card-effect-frame-title")),
          materials: [...frame.querySelectorAll("[data-public-card-effect-frame-card-id]")].map((material) => ({
            eventCardId: material.getAttribute("data-public-card-effect-frame-card-id"), rect: rect(material),
          })) } : null,
        provider: { status: table?.getAttribute("data-public-stage-layout-status") ?? null,
          phase: table?.getAttribute("data-public-stage-layout-phase") ?? null, failure: providerFailure },
        app: { gameShellPresent: Boolean(document.querySelector(".game-shell")),
          screenErrorPresent: Boolean(document.querySelector(".game-screen-error")),
          displayRootEventId: display?.getAttribute("data-public-card-root-event-id") ?? null,
          displayViewerId: display?.getAttribute("data-public-card-viewer-id") ?? null,
          layoutViewerId: display?.getAttribute("data-public-card-layout-viewer-id") ?? null,
          visiblePrimaryEvents: [...(table?.querySelectorAll(".public-card-journey-card[data-public-card-primary-card='true']") ?? [])]
            .map((element) => ({ eventId: element.getAttribute("data-public-card-journey-event-id"),
              phase: element.getAttribute("data-public-card-journey-phase"),
              identity: element.getAttribute("data-public-stage-layout-identity") })) },
        observedReasons: trace?.entries?.filter((entry) => entry.data?.eventId === eventId
          && ["public-stage-reveal-first-paint", "public-stage-layout-transition", "public-stage-reveal-readiness"].includes(entry.stage))
          .slice(-8).map((entry) => ({ stage: entry.stage, reason: entry.data?.reason ?? null,
            phase: entry.data?.phase ?? null, geometry: entry.data?.frame ?? entry.data?.candidate ?? entry.data?.lastSafe ?? null })) ?? [],
      };
    }, event.id);
    heldFrameProof.rendererFailures = { pageErrors: ownerFailures.pageErrors,
      boundaryErrors: ownerFailures.boundaryErrors, details: ownerFailures.pageErrorDetails };
    await expect(ownerJourney, `the real effect frame and held reveal diagnostics: ${JSON.stringify(heldFrameProof)}`).toHaveCount(1);
    await expect(ownerJourney).toHaveAttribute("data-public-card-journey-phase", "reveal");
    expect(await ownerJourney.getAttribute("data-public-card-journey-reveal-started-at")).toBeNull();
    const hiddenH4Diagnostics = await page.evaluate((eventId) => {
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      const h4 = [...document.querySelectorAll("[data-public-h4-owner='PublicCardDisplay'][data-public-h4-event-id]")]
        .find((element) => element.getAttribute("data-public-h4-event-id") === eventId);
      const journey = [...document.querySelectorAll(".public-card-journey-card")]
        .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId);
      const rect = (element) => {
        if (!element) return null;
        const bounds = element.getBoundingClientRect();
        return [bounds.left, bounds.top, bounds.right, bounds.bottom].map((value) => Math.round(value * 2) / 2);
      };
      const table = document.querySelector(".play-table");
      let providerFailure = null;
      try { providerFailure = JSON.parse(table?.getAttribute("data-public-stage-layout-failure") ?? "null"); } catch { providerFailure = { parseError: true }; }
      const entries = trace?.entries?.filter((entry) => entry.data?.eventId === eventId
        && ["public-stage-reveal-first-paint", "public-stage-layout-transition", "public-stage-reveal-readiness"].includes(entry.stage)) ?? [];
      return {
        h4: h4 ? { owner: h4.getAttribute("data-public-h4-owner"), opacity: getComputedStyle(h4).opacity,
          ancestorOpacity: getComputedStyle(h4.parentElement).opacity,
          delivery: h4.getAttribute("data-public-card-announcement-delivery"), rect: rect(h4) } : null,
        frame: journey ? { rect: rect(journey), title: rect(journey.querySelector(".public-card-effect-frame-title")),
          materials: [...journey.querySelectorAll("[data-public-card-effect-frame-card-id]")].map((element) => ({
            cardId: element.getAttribute("data-public-card-effect-frame-card-id"), rect: rect(element),
          })) } : null,
        provider: { status: table?.getAttribute("data-public-stage-layout-status") ?? null,
          phase: table?.getAttribute("data-public-stage-layout-phase") ?? null, failure: providerFailure },
        observedReasons: entries.slice(-8).map((entry) => ({ stage: entry.stage, reason: entry.data?.reason ?? null,
          phase: entry.data?.phase ?? null, geometry: entry.data?.frame ?? entry.data?.candidate ?? entry.data?.lastSafe ?? null })),
      };
    }, event.id);
    expect(hiddenH4Diagnostics.h4, JSON.stringify(hiddenH4Diagnostics)).toMatchObject({ owner: "PublicCardDisplay", opacity: "1", ancestorOpacity: "0" });
    expect(hiddenH4Diagnostics.frame?.rect, JSON.stringify(hiddenH4Diagnostics)).toHaveLength(4);
    expect(hiddenH4Diagnostics.frame.title, JSON.stringify(hiddenH4Diagnostics)).toHaveLength(4);
    expect(hiddenH4Diagnostics.frame.materials).toHaveLength(1);
    expect(hiddenH4Diagnostics.frame.materials[0].rect, JSON.stringify(hiddenH4Diagnostics)).toHaveLength(4);
    expect(JSON.stringify(hiddenH4Diagnostics)).not.toContain(owner.token);
    expect(JSON.stringify(hiddenH4Diagnostics)).not.toContain(unusedPrivateCard.id);

    await restorePublicH4OpaqueAncestor(page);
    await assertCommittedPhysicalJourney(page, event, followUpAttack, owner.name);
    await assertCommittedPhysicalJourney(targetPage, event, followUpAttack, owner.name);
    await page.waitForTimeout(4_200);
    await expect(ownerJourney).toHaveAttribute("data-public-card-journey-phase", /^(move|parked)$/);
    const ownerState = await stateFor(request, room, owner);
    expect(ownerState.currentAction).toMatchObject({ kind: "response", actorId: target.id, requirement: "dodge" });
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
    expect(JSON.stringify(trace)).not.toContain(unusedPrivateCard.id);
    expect(JSON.stringify(trace)).not.toContain(owner.token);
  } finally {
    await restorePublicH4OpaqueAncestor(page);
    await targetPage.close();
  }
});
