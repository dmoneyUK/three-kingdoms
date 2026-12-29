import { expect, test } from "@playwright/test";

const API = "http://127.0.0.1:3137";
const card = (kind, id, suit = "♠", rank = "7") => ({ id, kind, suit, rank });

async function seedGame(request, players, turnSeat = 0) {
  const response = await request.post(`${API}/__test/seed-playing-game`, {
    data: { phase: "play", turnSeat, players },
  });
  if (!response.ok()) throw new Error(`seed game failed: ${await response.text()}`);
  return response.json();
}

async function openGame(page, seed, playerIndex = 0, viewport = { width: 390, height: 844 }, query = "") {
  const member = seed.players[playerIndex];
  await page.setViewportSize(viewport);
  await page.addInitScript(({ code, token, name }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
  }, { code: seed.code, token: member.token, name: member.name });
  await page.goto(`${API}/${query ? `?${query}` : ""}`);
  await expect(page.locator(".game-shell")).toBeVisible();
}

async function roomView(request, seed, playerIndex) {
  const token = seed.players[playerIndex].token;
  const response = await request.get(`${API}/api/rooms?code=${seed.code}&token=${token}`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function controlledRoomView(request, code, token, viewerId) {
  const query = new URLSearchParams({ code, token, ...(viewerId ? { testViewerId: viewerId } : {}) });
  const response = await request.get(`${API}/api/rooms?${query}`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function tapMobile(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const bounds = await locator.boundingBox();
  expect(bounds, "the intended mobile control has a visible touch target").toBeTruthy();
  await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
}

async function act(request, seed, playerIndex, action, extra = {}) {
  const before = await roomView(request, seed, playerIndex);
  expect(before.isMyAction, `${action} actor owns CurrentAction`).toBe(true);
  expect(before.currentAction.legalActions, `${action} is authorized by CurrentAction`).toContain(action);
  const context = before.currentAction.negationWindowId
    ? { context: { windowId: before.currentAction.negationWindowId } }
    : {};
  const response = await request.post(`${API}/api/rooms`, {
    data: { action, code: seed.code, token: seed.players[playerIndex].token, ...context, ...extra },
  });
  if (!response.ok()) throw new Error(`${action} failed: ${await response.text()}`);
  return response.json();
}

async function passEmptyResponses(request, seed) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let advanced = false;
    for (let playerIndex = 0; playerIndex < seed.players.length; playerIndex += 1) {
      const view = await roomView(request, seed, playerIndex);
      const current = view.currentAction;
      if (!view.isMyAction || !current) continue;
      if (current.kind === "response" && current.legalActions.includes("decline_response") && !(current.options?.length ?? 0)) {
        await act(request, seed, playerIndex, "decline_response");
        advanced = true;
        break;
      }
      if (current.kind === "trigger" && current.legalActions.includes("decline_trigger") && !(current.triggerOptions?.length ?? 0)) {
        await act(request, seed, playerIndex, "decline_trigger");
        advanced = true;
        break;
      }
    }
    if (!advanced) return;
  }
  throw new Error("The real room did not finish its empty response decisions.");
}

async function playCardThroughPage(page, cardId, targetName, { confirmTimeout } = {}) {
  await page.locator(`[data-hand-card-id="${cardId}"] .game-card`).click();
  await page.getByRole("button", { name: `Select ${targetName}`, exact: true }).click();
  const confirm = page.locator('[data-console-surface="local-operation"] button.primary');
  await expect(confirm).toBeVisible();
  await expect(confirm).toBeEnabled(confirmTimeout ? { timeout: confirmTimeout } : undefined);
  const responsePromise = page.waitForResponse((response) => {
    if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
    try { return JSON.parse(response.request().postData() ?? "{}").action === "play_card"; }
    catch { return false; }
  });
  await confirm.click();
  const response = await responsePromise;
  if (!response.ok()) throw new Error(`play_card failed: ${await response.text()}`);
}

async function expectTargetPool(page, title, instruction, cta, { mergeOnMobile = true, accessibleName = `${title} target card selection` } = {}) {
  const pool = page.locator(".card-pool-panel--actor-target-select");
  const stage = page.locator(".card-pool-target-stage");
  const viewportWidth = await page.evaluate(() => innerWidth);
  const centralPhoneLayout = viewportWidth <= 520 && await stage.getAttribute("data-target-card-pool-layout") === "central";
  const mergedPhoneSelection = centralPhoneLayout && mergeOnMobile;
  if (viewportWidth <= 520) {
    const layout = await stage.getAttribute("data-target-card-pool-layout");
    expect(layout, `mobile forced choice must merge: ${await stage.getAttribute("data-target-card-pool-merge-miss")}`).toBe("central");
  }
  if (mergedPhoneSelection) await expect(stage).toHaveAttribute("data-target-card-pool-ready", "true", { timeout: 12_000 });
  await expect(pool).toBeVisible({ timeout: mergedPhoneSelection ? 12_000 : undefined });
  const titleNode = pool.locator(".card-pool-panel__title");
  const instructionNode = pool.locator(".card-pool-panel__instruction");
  if (mergedPhoneSelection) {
    const mergedTitle = (await titleNode.innerText()).replace(/\s+/g, " ").trim();
    expect(mergedTitle).toMatch(/^.+ choosing a card to (take|discard) from .+\.$/);
    await expect(instructionNode).toHaveText("Choose one card");
    await expect(pool).toHaveAccessibleName(`${mergedTitle} Choose one card.`);
    await expect(page.locator(".public-card-display-journey-copy")).toHaveCount(0);
    await expect(page.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toHaveCount(0);
  } else {
    await expect(pool).toHaveAccessibleName(accessibleName);
    await expect(titleNode).toHaveText(title);
    await expect(instructionNode).toHaveText(instruction);
  }
  await expect(pool.getByRole("button", { name: cta, exact: true })).toBeVisible();
  await expect(page.locator(".target-card-picker-overlay")).toHaveCount(0);
  const geometry = await pool.evaluate((element) => {
    const stage = element.parentElement;
    const table = stage?.parentElement;
    const panel = element.getBoundingClientRect();
    const stageStyle = stage ? getComputedStyle(stage) : null;
    const panelStyle = getComputedStyle(element);
    return {
      left: panel.left, top: panel.top, right: panel.right, bottom: panel.bottom,
      width: panel.width,
      viewportWidth: innerWidth, viewportHeight: innerHeight,
      stageRect: stage && (() => { const rect = stage.getBoundingClientRect(); return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }; })(),
      tableRect: table && (() => { const rect = table.getBoundingClientRect(); return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }; })(),
      stageLayout: stage?.getAttribute("data-target-card-pool-layout"),
      stageReady: stage?.getAttribute("data-target-card-pool-ready"),
      stageWidth: stage?.getBoundingClientRect().width,
      centerLane: table && (() => {
        const board = table.querySelector(".player-board");
        const sides = [...(board?.querySelectorAll(":scope > [data-side-column]") ?? [])].map((seat) => seat.getBoundingClientRect()).filter((rect) => rect.width > 0);
        const left = Math.max(table.getBoundingClientRect().left + 8, ...sides.filter((rect) => rect.right < table.getBoundingClientRect().left + table.getBoundingClientRect().width / 2).map((rect) => rect.right + 8));
        const right = Math.min(table.getBoundingClientRect().right - 8, ...sides.filter((rect) => rect.left > table.getBoundingClientRect().left + table.getBoundingClientRect().width / 2).map((rect) => rect.left - 8));
        return { left, right, width: right - left, midpoint: (left + right) / 2 };
      })(),
      stagePointerEvents: stageStyle?.pointerEvents,
      panelWidthCss: panelStyle.width,
      panelMaxWidthCss: panelStyle.maxWidth,
      stageMeasuredTop: stage?.getAttribute("data-target-card-pool-top"),
      stageInlineTop: stage?.style.top,
      children: [...element.children].map((child) => {
        const rect = child.getBoundingClientRect();
        const style = getComputedStyle(child);
        return { className: child.className, width: rect.width, cssWidth: style.width, maxWidth: style.maxWidth, flex: style.flex };
      }),
      panelPointerEvents: getComputedStyle(element).pointerEvents,
      withinTable: Boolean(table && panel.left >= table.getBoundingClientRect().left - 1
        && panel.right <= table.getBoundingClientRect().right + 1
        && panel.top >= table.getBoundingClientRect().top - 1
        && panel.bottom <= table.getBoundingClientRect().bottom + 1),
      touches: [...element.querySelectorAll(".card-pool-panel__target-select, .card-pool-panel__target-info, .card-pool-panel__tab, .card-pool-panel__confirm")].map((button) => {
        const rect = button.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }),
      targetRow: (() => {
        const row = element.querySelector(".card-pool-panel__target-public-zones");
        if (!row) return null;
        const rowRect = row.getBoundingClientRect();
        return {
          left: rowRect.left, right: rowRect.right, clientWidth: row.clientWidth, scrollWidth: row.scrollWidth,
          cards: [...row.querySelectorAll(".card-pool-panel__target-public-position, .card-pool-panel__target-public-face")].map((choice) => {
            const rect = choice.getBoundingClientRect();
            return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
          }),
        };
      })(),
      obstacles: [...document.querySelectorAll(".opponent-player-card, .public-card-display-journey-copy, .public-card-journey-card.is-current, .public-activity-chip, .visible-countdown, .stage-system-cluster, .opponent-inspection-floating-shell, .local-player-dock, .local-hand-section, .turn-controls")]
        .map((obstacle) => ({ element: obstacle, rect: obstacle.getBoundingClientRect(), style: getComputedStyle(obstacle) }))
        .filter(({ rect, style }) => style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0)
        .map(({ element: obstacle, rect }) => ({
          name: obstacle.className,
          rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
          separated: panel.right <= rect.left || rect.right <= panel.left || panel.bottom <= rect.top || rect.bottom <= panel.top,
        })),
    };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.top).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth);
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.viewportHeight);
  expect(geometry.right - geometry.left, JSON.stringify(geometry)).toBeLessThanOrEqual(geometry.viewportWidth - 16);
  expect(geometry.withinTable, JSON.stringify(geometry)).toBe(true);
  expect(geometry.stagePointerEvents).toBe("none");
  expect(geometry.panelPointerEvents).toBe("auto");
  expect(geometry.touches.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
  const overlappingObstacles = geometry.obstacles.filter(({ separated }) => !separated);
  if (mergedPhoneSelection) {
    expect(overlappingObstacles.every(({ name }) => String(name).includes("public-card-journey-card")), JSON.stringify(geometry)).toBe(true);
  } else expect(overlappingObstacles, JSON.stringify(geometry)).toEqual([]);
  if (mergedPhoneSelection) {
    expect(geometry.stageReady).toBe("true");
    expect(geometry.stageWidth).toBeLessThanOrEqual(geometry.centerLane.width + 1);
    expect(Math.abs((geometry.left + geometry.right) / 2 - geometry.centerLane.midpoint), JSON.stringify(geometry)).toBeLessThanOrEqual(4);
    expect(geometry.targetRow.cards.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
    if (geometry.targetRow.cards.length === 3) {
      expect(geometry.targetRow.cards.every(({ left, right }) => left >= geometry.targetRow.left - 1 && right <= geometry.targetRow.right + 1)).toBe(true);
      expect(geometry.targetRow.scrollWidth).toBeLessThanOrEqual(geometry.targetRow.clientWidth + 1);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(geometry.viewportWidth);
  const miniBadges = pool.locator('[data-target-card-public-zone="equipment"] .card-pool-panel__target-public-face > .played-card > i, [data-target-card-public-zone="judgement"] .card-pool-panel__target-public-face > .played-card > i');
  for (const badge of await miniBadges.all()) {
    const badgeGeometry = await badge.evaluate((element) => {
      const style = getComputedStyle(element);
      const secondary = element.querySelector("small");
      return {
        width: style.width, height: style.minHeight, left: style.left, top: style.top, fontSize: style.fontSize,
        secondaryFontSize: secondary ? getComputedStyle(secondary).fontSize : null,
      };
    });
    expect(badgeGeometry).toMatchObject({ width: "12px", height: "16px", left: "2px", top: "2px", fontSize: "6.5px" });
    if (badgeGeometry.secondaryFontSize) expect(badgeGeometry.secondaryFontSize).toBe("5.5px");
  }
  return pool;
}

async function expectTargetChoiceCue(page, { actor = false, sourceName = "SOURCE", targetName = "TARGET", action = "Steal" } = {}) {
  const activityCue = page.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]');
  const pool = page.locator(".card-pool-panel--actor-target-select");
  const stage = page.locator(".card-pool-target-stage");
  const merged = actor && await page.evaluate(() => innerWidth <= 520)
    && await stage.getAttribute("data-target-card-pool-layout") === "central";
  if (merged) {
    await expect(activityCue).toHaveCount(0);
    const verb = action === "Steal" ? "take" : "discard";
    await expect(pool).toHaveAccessibleName(`${sourceName} choosing a card to ${verb} from ${targetName}. Choose one card.`);
    return null;
  }
  const expected = `Waiting for ${sourceName} to choose a card from ${targetName}.`;
  await expect(activityCue).toBeVisible();
  await expect(activityCue).toHaveAttribute("aria-label", expected);
  await expect(activityCue.locator("strong")).toHaveText(expected);
  return activityCue;
}

function fourPlayers(source, target) {
  return [
    { name: "SOURCE", role: "Rebel", hero: source.hero ?? "zhao-yun", hp: 4, maxHp: 4, hand: source.hand, equipment: source.equipment },
    { name: "TARGET", role: "Loyalist", hero: target.hero ?? "sun-quan", hp: 4, maxHp: 4, hand: target.hand, equipment: target.equipment, judgement: target.judgement },
    { name: "THIRD", role: "Lord", hero: "guo-jia", hp: 4, maxHp: 4, hand: [] },
    { name: "FOURTH", role: "Renegade", hero: "zhou-yu", hp: 4, maxHp: 4, hand: [] },
  ];
}

const STANDARD_ROLES_BY_SEAT_COUNT = {
  4: ["Lord", "Loyalist", "Rebel", "Renegade"],
  5: ["Lord", "Loyalist", "Rebel", "Rebel", "Renegade"],
  6: ["Lord", "Loyalist", "Rebel", "Rebel", "Rebel", "Renegade"],
  8: ["Lord", "Loyalist", "Loyalist", "Rebel", "Rebel", "Rebel", "Rebel", "Renegade"],
};
const MOBILE_TEST_HEROES = ["cao-cao", "simayi", "zhao-yun", "xiahou-dun", "sun-quan", "guo-jia", "zhang-liao", "gongsun-zan"];

function responsivePlayers(seatCount, {
  sourceName = "SOURCE",
  targetName = "TARGET",
  sourceHand,
  targetHand = [],
  equipment,
  judgement = [],
  sourceSeat = 0,
  targetSeat = 1,
}) {
  const roles = STANDARD_ROLES_BY_SEAT_COUNT[seatCount];
  if (!roles) throw new Error(`Unsupported responsive seat count: ${seatCount}`);
  return roles.map((role, seat) => ({
    name: seat === sourceSeat ? sourceName : seat === targetSeat ? targetName : `OBSERVER ${seat + 1}`,
    role,
    hero: MOBILE_TEST_HEROES[seat],
    hp: 4,
    maxHp: 4,
    hand: seat === sourceSeat ? sourceHand : seat === targetSeat ? targetHand : [],
    ...(seat === targetSeat && equipment ? { equipment } : {}),
    ...(seat === targetSeat && judgement.length ? { judgement } : {}),
  }));
}

async function expectRootJourneyReveal(page, { eventId, cardId, actorId }) {
  const display = page.locator('[data-public-card-display="true"]');
  await expect(display).toHaveAttribute("data-public-card-renderer-kind", "single-target-journey");
  await expect(display).toHaveAttribute("data-public-card-root-event-id", eventId);
  await expect(display).toHaveAttribute("data-public-card-id", cardId);
  const root = page.locator(`[data-public-card-journey-event-id="${eventId}"][data-public-card-journey-role="root"]`);
  await expect(root).toHaveCount(1);
  await expect(root).toHaveAttribute("data-public-card-journey-card-id", cardId);
  await expect(root).toHaveAttribute("data-public-card-journey-actor-id", actorId);
  await expect(root).toHaveAttribute("data-public-card-journey-phase", "reveal");
  await expect(root).toHaveAttribute("data-public-card-journey-reveal-started-at", /.+/);
  const rect = await root.boundingBox();
  expect(rect, "the authentic root CardFace paints at the battlefield centre").toBeTruthy();
  expect(rect.width).toBeGreaterThanOrEqual(85);
  expect(rect.height).toBeGreaterThanOrEqual(125);
  return {
    root,
    revealStartedAt: await root.getAttribute("data-public-card-journey-reveal-started-at"),
  };
}

async function expectRootJourneyParkedByAuthor(page, { eventId, cardId, actorId, revealStartedAt }) {
  const root = page.locator(`[data-public-card-journey-event-id="${eventId}"][data-public-card-journey-role="root"]`);
  await expect(root).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 15_000 });
  await expect(root).toHaveAttribute("data-public-card-journey-card-id", cardId);
  const layoutPending = await root.getAttribute("data-public-card-journey-layout-pending") === "true";
  if (layoutPending) {
    // A same-viewer layout can remain pending after a new panel is committed.
    // Accept only the last genuine author reservation, never a guessed slot.
    await expect(root).toHaveAttribute("data-public-card-journey-preserve-authentic-position", "true");
    await expect(root).toHaveAttribute("data-public-card-journey-author-reservation", "true");
  }
  await expect(root).toHaveAttribute("data-public-card-journey-actor-id", actorId);
  if (revealStartedAt) await expect(root).toHaveAttribute("data-public-card-journey-reveal-started-at", revealStartedAt);
  const geometry = await root.evaluate((element) => {
    const card = element.getBoundingClientRect();
    const actor = [...document.querySelectorAll("[data-player-anchor]")]
      .find((candidate) => candidate.getAttribute("data-player-anchor") === element.getAttribute("data-public-card-journey-actor-id"));
    const hero = actor?.querySelector(".local-hero-card, .opponent-hero-target, .opponent-hero-card") ?? actor;
    const anchorRect = actor?.getBoundingClientRect();
    const heroRect = hero?.getBoundingClientRect();
    const table = document.querySelector(".play-table")?.getBoundingClientRect();
    const gapX = heroRect ? Math.max(0, heroRect.left - card.right, card.left - heroRect.right) : Infinity;
    const gapY = heroRect ? Math.max(0, heroRect.top - card.bottom, card.top - heroRect.bottom) : Infinity;
    const anchorGapX = anchorRect ? Math.max(0, anchorRect.left - card.right, card.left - anchorRect.right) : Infinity;
    const anchorGapY = anchorRect ? Math.max(0, anchorRect.top - card.bottom, card.top - anchorRect.bottom) : Infinity;
    const overlapsAuthorHero = Boolean(heroRect && card.left < heroRect.right && heroRect.left < card.right
      && card.top < heroRect.bottom && heroRect.top < card.bottom);
    const overlapsOtherAnchors = [...document.querySelectorAll("[data-player-anchor]")]
      .filter((candidate) => candidate !== actor)
      .map((candidate) => candidate.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .filter((rect) => card.left < rect.right && rect.left < card.right && card.top < rect.bottom && rect.top < card.bottom)
      .length;
    return {
      visible: getComputedStyle(element).visibility !== "hidden" && element.getAttribute("aria-hidden") !== "true",
      layoutPending: element.getAttribute("data-public-card-journey-layout-pending") === "true",
      preserveAuthenticPosition: element.getAttribute("data-public-card-journey-preserve-authentic-position") === "true",
      width: card.width,
      height: card.height,
      left: card.left,
      top: card.top,
      targetLeft: element.hasAttribute("data-public-card-journey-target-left")
        ? Number(element.getAttribute("data-public-card-journey-target-left")) : null,
      targetTop: element.hasAttribute("data-public-card-journey-target-top")
        ? Number(element.getAttribute("data-public-card-journey-target-top")) : null,
      reservationLeft: element.hasAttribute("data-public-card-journey-author-reservation-left")
        ? Number(element.getAttribute("data-public-card-journey-author-reservation-left")) : null,
      reservationTop: element.hasAttribute("data-public-card-journey-author-reservation-top")
        ? Number(element.getAttribute("data-public-card-journey-author-reservation-top")) : null,
      authorAnchor: actor?.getAttribute("data-player-anchor"),
      authorAnchorKind: actor?.classList.contains("local-player-dock") ? "local-dock" : "opponent-seat",
      authorSide: actor?.getAttribute("data-side-column"),
      authorRect: anchorRect && { left: anchorRect.left, top: anchorRect.top, right: anchorRect.right, bottom: anchorRect.bottom },
      heroRect: heroRect && { left: heroRect.left, top: heroRect.top, right: heroRect.right, bottom: heroRect.bottom },
      heroGap: Math.hypot(gapX, gapY),
      authorAnchorGap: Math.hypot(anchorGapX, anchorGapY),
      overlapsAuthorHero,
      authorSeatPosition: actor?.classList.contains("local-player-dock")
        ? "local-dock"
        : actor?.getAttribute("data-side-column") ?? (anchorRect && table && anchorRect.top + anchorRect.height / 2 < table.top + table.height * 0.38 ? "top" : "other-seat"),
      centreDistance: table ? Math.hypot(card.left + card.width / 2 - (table.left + table.width / 2), card.top + card.height / 2 - (table.top + table.height / 2)) : null,
      overlapsOtherAnchors,
      layoutReason: element.getAttribute("data-public-card-journey-layout-reason"),
    };
  });
  expect(geometry.visible, JSON.stringify(geometry)).toBe(true);
  expect(geometry.width, JSON.stringify(geometry)).toBeCloseTo(48, 0);
  expect(geometry.height, JSON.stringify(geometry)).toBeCloseTo(72, 0);
  const expectedLeft = geometry.layoutPending ? geometry.reservationLeft : geometry.targetLeft;
  const expectedTop = geometry.layoutPending ? geometry.reservationTop : geometry.targetTop;
  expect(expectedLeft, JSON.stringify(geometry)).not.toBeNull();
  expect(expectedTop, JSON.stringify(geometry)).not.toBeNull();
  expect(Math.abs(geometry.left - expectedLeft), JSON.stringify(geometry)).toBeLessThan(1);
  expect(Math.abs(geometry.top - expectedTop), JSON.stringify(geometry)).toBeLessThan(1);
  expect(geometry.authorAnchorGap, JSON.stringify(geometry)).toBeLessThanOrEqual(14);
  expect(geometry.overlapsAuthorHero, JSON.stringify(geometry)).toBe(false);
  expect(geometry.overlapsOtherAnchors, JSON.stringify(geometry)).toBe(0);
  return { root, geometry };
}

async function expectNegationJourneyCardParkedByAuthor(page, { eventId, cardId, actorId, ordinal }) {
  const response = page.locator(`[data-public-card-journey-event-id="${eventId}"]`);
  await expect(response).toHaveCount(1);
  await expect(response).toHaveAttribute("data-public-card-journey-card-id", cardId);
  await expect(response).toHaveAttribute("data-public-card-journey-actor-id", actorId);
  await expect(response).toHaveAttribute("data-public-card-journey-ordinal", String(ordinal));
  await expect(response).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 15_000 });
  await expect(response).toHaveAttribute("data-public-card-journey-layout-pending", "false", { timeout: 15_000 });
  const geometry = await response.evaluate((element) => {
    const card = element.getBoundingClientRect();
    const actor = [...document.querySelectorAll("[data-player-anchor]")]
      .find((candidate) => candidate.getAttribute("data-player-anchor") === element.getAttribute("data-public-card-journey-actor-id"));
    const anchor = actor?.getBoundingClientRect();
    const gapX = anchor ? Math.max(0, anchor.left - card.right, card.left - anchor.right) : Infinity;
    const gapY = anchor ? Math.max(0, anchor.top - card.bottom, card.top - anchor.bottom) : Infinity;
    return { width: card.width, height: card.height, gap: Math.hypot(gapX, gapY), visible: getComputedStyle(element).visibility !== "hidden" };
  });
  expect(geometry.visible, JSON.stringify(geometry)).toBe(true);
  expect(geometry.width, JSON.stringify(geometry)).toBeCloseTo(48, 0);
  expect(geometry.height, JSON.stringify(geometry)).toBeCloseTo(72, 0);
  expect(geometry.gap, JSON.stringify(geometry)).toBeLessThanOrEqual(14);
}

async function expectRootJourneyVisibleWhileAuthorAnchorIsUnavailable(page, eventId) {
  const root = page.locator(`[data-public-card-journey-event-id="${eventId}"][data-public-card-journey-role="root"]`);
  await expect(root).toHaveAttribute("data-public-card-journey-layout-pending", "true", { timeout: 10_000 });
  const state = await root.evaluate((element) => ({
    phase: element.getAttribute("data-public-card-journey-phase"),
    rect: (() => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    })(),
    visibility: getComputedStyle(element).visibility,
    pointerEvents: getComputedStyle(element).pointerEvents,
    ariaHidden: element.getAttribute("aria-hidden"),
    targetLeft: element.getAttribute("data-public-card-journey-target-left"),
    targetTop: element.getAttribute("data-public-card-journey-target-top"),
  }));
  expect(state.phase).toMatch(/^(reveal|parked)$/);
  expect(state.rect.width, JSON.stringify(state)).toBeGreaterThan(0);
  expect(state.rect.height, JSON.stringify(state)).toBeGreaterThan(0);
  expect(state.visibility, JSON.stringify(state)).not.toBe("hidden");
  expect(state.pointerEvents).toBe("none");
  expect(state.ariaHidden).not.toBe("true");
  expect(state.targetLeft).toBeNull();
  expect(state.targetTop).toBeNull();
}

async function openRealTargetCardDecision({ page, request, kind, viewport, handCount = 4, equipment = true, judgement = true, seatCount = 4 }) {
  const prefix = `real-${kind.toLowerCase()}-${viewport.width}-${handCount}`;
  const material = card(kind, `${prefix}-material`);
  const hidden = Array.from({ length: handCount }, (_, index) => card("Peach", `${prefix}-hidden-${index}`));
  const weapon = equipment ? card("ZhugeCrossbow", `${prefix}-weapon`, "♦", "A") : null;
  const armor = equipment ? card("NioShield", `${prefix}-armor`) : null;
  const delayed = judgement ? card("Lightning", `${prefix}-judgement`) : null;
  const targetEquipment = equipment ? { weapon, armor } : undefined;
  const targetJudgement = judgement ? [delayed] : undefined;
  const seedPlayers = seatCount === 4
    ? fourPlayers({ hand: [material] }, { hand: hidden, equipment: targetEquipment, judgement: targetJudgement })
    : responsivePlayers(seatCount, {
      sourceHand: [material], targetHand: hidden, equipment: targetEquipment, judgement: targetJudgement,
    });
  const seed = await seedGame(request, seedPlayers);
  await openGame(page, seed, 0, viewport);
  await playCardThroughPage(page, material.id, "TARGET");
  await passEmptyResponses(request, seed);

  const actorView = await roomView(request, seed, 0);
  const expectedKeys = [
    ...hidden.map((_, index) => `hand:${index}`),
    ...(equipment ? [weapon.id, armor.id] : []),
    ...(judgement ? [delayed.id] : []),
  ];
  expect(actorView.currentAction).toMatchObject({ kind: "target_card", actorId: seed.players[0].id });
  expect(actorView.currentAction.legalActions).toContain("choose_target_card");
  expect(actorView.currentAction.targetCardSelection).toMatchObject({ targetId: seed.players[1].id, eligibleKeys: expectedKeys });
  for (const concealed of hidden) expect(JSON.stringify(actorView.currentAction)).not.toContain(concealed.id);

  const title = kind === "Dismantle" ? "Burning Bridge" : "Steal";
  const instruction = "Choose one card";
  const dialog = await expectTargetPool(page, title, instruction, `Confirm ${title} selection`);
  return { seed, actorView, dialog, hidden, weapon, armor, delayed, title };
}

test("mandatory target-card picker keeps actor inspection and TEST SWITCH touchable", async ({ browser, request }, testInfo) => {
  test.setTimeout(90_000);
  const name = `BCP2 SWITCH ${Date.now().toString(36).toUpperCase()}`;
  const createResponse = await request.post(`${API}/api/rooms`, { data: { action: "create", name } });
  const created = await createResponse.json();
  expect(createResponse.status()).toBe(201);
  const { code, token } = { code: created.room.code, token: created.token };
  const post = async (action, values = {}) => {
    const response = await request.post(`${API}/api/rooms`, { data: { action, name, code, token, ...values } });
    const body = await response.json();
    expect(response.status(), `${action}: ${body.error ?? "unexpected response"}`).toBeLessThan(300);
    return body.room;
  };

  let room = await post("add_test_players");
  room = await post("enable_test_room");
  room = await post("configure_test_hands", {
    presetId: "custom",
    expectedRevision: 0,
    handsBySeat: { 0: ["Steal"], 1: ["Peach", "Dodge"], 2: ["Attack"], 3: ["Attack"] },
  });
  room = await post("start");
  for (let selections = 0; room.status === "heroes" && selections < 8; selections++) {
    const hero = room.myHeroOptions.find((candidate) => candidate.hp >= 4);
    expect(hero, "the active TEST seat has a four-HP Standard hero available").toBeTruthy();
    room = await post("choose_hero", { heroId: hero.id });
  }
  expect(room.status).toBe("playing");
  const source = room.players.find((player) => player.seat === 0);
  const target = room.players.find((player) => player.seat === 1);
  const controlledAction = async (action, values = {}) => {
    const actorId = room.currentAction?.actorId ?? room.actionPlayerId;
    const context = {
      actionRevision: room.actionRevision,
      meId: room.meId,
      phase: room.phase,
      pendingKind: room.pending?.kind ?? null,
      actorId,
    };
    room = await post(action, { ...values, context });
  };

  let playedSteal = false;
  for (let attempt = 0; attempt < 24 && !playedSteal; attempt++) {
    const actorId = room.currentAction?.actorId ?? room.actionPlayerId;
    if (actorId === source.id && room.phase?.startsWith("draw")) await controlledAction("draw");
    else if (actorId === source.id && room.phase?.startsWith("play")) {
      const steal = room.myHand.find((held) => held.kind === "Steal");
      expect(steal, "the source holds the configured Steal card").toBeTruthy();
      await controlledAction("play_card", { cardId: steal.id, targetId: target.id });
      playedSteal = true;
    } else if (room.phase?.startsWith("draw")) await controlledAction("draw");
    else if (room.phase?.startsWith("play")) await controlledAction("end_turn");
    else if (room.phase === "discard") {
      const active = room.players.find((player) => player.id === room.meId);
      const required = Math.max(0, room.myHand.length - (active?.hp ?? 0));
      await controlledAction("discard_cards", { cardIds: room.myHand.slice(0, required).map((held) => held.id) });
    } else if (room.currentAction?.kind === "trigger" && room.currentAction.legalActions.includes("decline_trigger")) {
      await controlledAction("decline_trigger");
    } else throw new Error(`Unexpected ${room.phase} (actor ${actorId ?? "none"}, pending ${room.pending?.kind ?? "none"}, action ${room.currentAction?.kind ?? "none"}) while preparing Steal.`);
  }
  expect(playedSteal).toBe(true);

  let current = await controlledRoomView(request, code, token);
  const windowId = current.currentAction?.negationWindowId;
  if (windowId) {
    for (const player of current.players.filter((candidate) => candidate.alive)) {
      current = await controlledRoomView(request, code, token);
      if (current.phase !== "response" || current.currentAction?.negationWindowId !== windowId) break;
      const response = await request.post(`${API}/api/rooms`, {
        data: { action: "decline_response", name, code, token, context: {
          actionRevision: current.actionRevision, meId: player.id, phase: "response", pendingKind: "response", windowId,
        } },
      });
      expect(response.status(), `Negation pass for ${player.name}`).toBeLessThan(300);
    }
  }
  current = await controlledRoomView(request, code, token);
  expect(current.pendingTargetCard?.actorId).toBe(source.id);

  const context = await browser.newContext({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  try {
    const page = await context.newPage();
    await page.addInitScript(({ roomCode, sessionToken, playerName }) => {
      localStorage.setItem("three-realms-session", JSON.stringify({ code: roomCode, token: sessionToken, name: playerName }));
    }, { roomCode: code, sessionToken: token, playerName: name });
    await page.goto(`${API}/`);
    const dialog = await expectTargetPool(page, "Steal", "Choose one card", "Confirm Steal selection");
    const hidden = dialog.getByRole("button", { name: "Choose hidden Hand position 1" });
    await expect(hidden).toBeEnabled({ timeout: 15_000 });
    await tapMobile(page, hidden);
    await expect(hidden).toHaveAttribute("aria-pressed", "true");

    const actorAction = await controlledRoomView(request, code, token, source.id);
    const inspectorTrigger = page.locator(`.opponent-player-card[data-player-anchor="${target.id}"] .opponent-hero-target`);
    await tapMobile(page, inspectorTrigger);
    const inspection = page.locator(`.opponent-inspection-panel[data-inspect-player-id="${target.id}"]`);
    await expect(inspection).toBeVisible();
    await tapMobile(page, inspectorTrigger);
    await expect(hidden).toHaveAttribute("aria-pressed", "true");

    const spectator = room.players.find((player) => player.seat === 2);
    const targetView = await controlledRoomView(request, code, token, target.id);
    const privateTargetCardIds = targetView.myHand.map((held) => held.id);
    await tapMobile(page, page.getByTestId(`test-view-switch-${spectator.id}`));
    await expect(page.locator(`.local-player-dock[data-player-anchor="${spectator.id}"]`)).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const spectatorView = await controlledRoomView(request, code, token, spectator.id);
    expect(spectatorView.isMyAction).toBe(false);
    expect(spectatorView.currentAction?.targetCardSelection).toBeUndefined();
    for (const cardId of privateTargetCardIds) {
      expect(JSON.stringify(spectatorView)).not.toContain(cardId);
    }

    await tapMobile(page, page.getByTestId(`test-view-switch-${source.id}`));
    await expect(page.locator(`.local-player-dock[data-player-anchor="${source.id}"]`)).toBeVisible();
    await expect(dialog).toBeVisible();
    await expect(hidden).toHaveAttribute("aria-pressed", "false");
    await expect(dialog.getByRole("button", { name: "Confirm Steal selection", exact: true })).toBeDisabled();
    const actorAfterReturn = await controlledRoomView(request, code, token, source.id);
    expect(actorAfterReturn.actionRevision).toBe(actorAction.actionRevision);
    await page.screenshot({ path: testInfo.outputPath("steal-picker-actor-return-390x700.png"), animations: "disabled" });
    await testInfo.attach("steal-picker-actor-return-390x700", { path: testInfo.outputPath("steal-picker-actor-return-390x700.png"), contentType: "image/png" });
  } finally {
    await context.close();
  }
});

async function attachScreenshot(testInfo, name, page) {
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, animations: "disabled" });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

for (const kind of ["Steal", "Dismantle"]) {
  test(`real ${kind} gameplay reaches the shared pool from the server target-card decision`, async ({ page, request, browser }) => {
    const material = card(kind, `real-${kind.toLowerCase()}-material`);
    const hidden = [card("Peach", `real-${kind.toLowerCase()}-hidden-a`), card("Dodge", `real-${kind.toLowerCase()}-hidden-b`)];
    const shield = card("NioShield", `real-${kind.toLowerCase()}-shield`);
    const delayed = card("Lightning", `real-${kind.toLowerCase()}-judgement`);
    const seed = await seedGame(request, fourPlayers(
      { hand: [material] },
      { hand: hidden, equipment: { armor: shield }, judgement: [delayed] },
    ));
    await openGame(page, seed);
    await playCardThroughPage(page, material.id, "TARGET");
    await passEmptyResponses(request, seed);

    if (kind === "Dismantle") {
      const publicCardDisplay = page.locator('[data-public-card-display="true"]');
      await expect(publicCardDisplay).toHaveCount(1);
      const announcement = publicCardDisplay.locator('[data-public-card-announcement="true"]');
      if (await page.evaluate(() => innerWidth) > 520) {
        await expect(announcement).toHaveCount(1);
        await expect(announcement).toContainText("SOURCE played [Burning Bridges] on TARGET.");
        await expect(announcement.locator("small,span,strong")).toHaveCount(0);
      }
    }

    const actorView = await roomView(request, seed, 0);
    expect(actorView.currentAction).toMatchObject({ kind: "target_card", actorId: seed.players[0].id });
    expect(actorView.currentAction.legalActions).toContain("choose_target_card");
    expect(actorView.currentAction.targetCardSelection).toMatchObject({
      targetId: seed.players[1].id,
      eligibleKeys: [`hand:0`, `hand:1`, shield.id, delayed.id],
    });
    expect(JSON.stringify(actorView.currentAction)).not.toContain(hidden[0].id);
    expect(JSON.stringify(actorView.currentAction)).not.toContain(hidden[1].id);

    const action = kind === "Steal" ? "Steal" : "Burning Bridge";
    const instruction = "Choose one card";
    const dialog = await expectTargetPool(page, action, instruction, `Confirm ${action} selection`);
    if (kind === "Dismantle" && await page.evaluate(() => innerWidth) <= 520) {
      await expect(page.locator('[data-public-card-display="true"] [data-public-card-announcement="true"]')).toHaveCount(0);
    }
    await expect(dialog.getByRole("button", { name: /^Choose hidden Hand position \d+$/ })).toHaveCount(2);
    await dialog.getByRole("tab", { name: "EQUIPMENT (1)" }).click();
    await expect(dialog.getByRole("button", { name: "Equipment: Nio Shield", exact: true })).toBeVisible();

    const sourceBeforeObserver = await roomView(request, seed, 0);
    const spectatorPage = await browser.newPage();
    try {
      await openGame(spectatorPage, seed, 2);
      await expect(spectatorPage.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
      if (kind === "Dismantle") {
        await expect(spectatorPage.locator('[data-public-card-display="true"] [data-public-card-announcement="true"]'))
          .toContainText("SOURCE played Burning Bridge on TARGET.");
      }
      const spectatorView = await roomView(request, seed, 2);
      expect(spectatorView.isMyAction).toBe(false);
      expect(spectatorView.currentAction?.targetCardSelection).toBeUndefined();
      const spectatorMarkup = await spectatorPage.locator("body").innerHTML();
      for (const concealed of hidden) {
        expect(JSON.stringify(spectatorView)).not.toContain(concealed.id);
        expect(spectatorMarkup).not.toContain(concealed.id);
      }
      const sourceAfterObserver = await roomView(request, seed, 0);
      expect(sourceAfterObserver.actionRevision).toBe(sourceBeforeObserver.actionRevision);
      expect(sourceAfterObserver.currentAction).toMatchObject({
        actorId: seed.players[0].id,
        kind: "target_card",
        targetCardSelection: sourceBeforeObserver.currentAction.targetCardSelection,
      });
    } finally {
      await spectatorPage.close();
    }

    await dialog.getByRole("tab", { name: "JUDGEMENT (1)" }).click();
    const judgment = dialog.getByRole("button", { name: "Judgement: Lightning", exact: true });
    await judgment.click({ position: { x: 8, y: 8 } });
    await expect(judgment).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.locator(".card-pool-panel__selection-count")).toHaveText("1 / 1 selected");

    const submitPromise = page.waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
      catch { return false; }
    });
    await dialog.getByRole("button", { name: `Confirm ${action} selection` }).click();
    const submitted = await submitPromise;
    if (!submitted.ok()) throw new Error(`${kind} choice failed: ${await submitted.text()}`);
    const requestBody = JSON.parse(submitted.request().postData() ?? "{}");
    expect(requestBody).toMatchObject({ action: "choose_target_card", targetCardZone: "judgement", targetCardId: delayed.id });
    const settled = await submitted.json();
    expect(settled.room.players.find((player) => player.id === seed.players[1].id).judgementCards).toEqual([]);
  });
}

test("T3-F1 R5-C keeps one compact actor zone and preserves choice through park and Inspector", async ({ browser, request }) => {
  test.setTimeout(120_000);
  const prefix = `t3-r5c-${Date.now().toString(36)}`;
  const material = card("Steal", `${prefix}-root`);
  const hidden = Array.from({ length: 8 }, (_, index) => card(index % 2 ? "Dodge" : "Peach", `${prefix}-hidden-${index}`));
  const shield = card("NioShield", `${prefix}-shield`);
  const delayed = card("Lightning", `${prefix}-judgement`);
  const seed = await seedGame(request, fourPlayers(
    { hand: [material] },
    { hand: hidden, equipment: { armor: shield }, judgement: [delayed] },
  ));
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const actorPage = await context.newPage();
  const spectatorPage = await context.newPage();
  try {
    await openGame(actorPage, seed, 0, { width: 390, height: 844 });
    await playCardThroughPage(actorPage, material.id, "TARGET");
    await passEmptyResponses(request, seed);

    const actorView = await roomView(request, seed, 0);
    expect(actorView.currentAction).toMatchObject({ kind: "target_card", actorId: seed.players[0].id });
    expect(actorView.currentAction.legalActions).toContain("choose_target_card");
    expect(actorView.currentAction.targetCardSelection.targetId).toBe(seed.players[1].id);
    expect(actorView.currentAction.targetCardSelection.eligibleKeys).toEqual([
      ...hidden.map((_, index) => `hand:${index}`), shield.id, delayed.id,
    ]);
    const actorStage = actorPage.locator(".card-pool-target-stage[data-target-card-choice-actor]");
    await expect(actorStage).toHaveAttribute("data-target-card-pool-revision", String(actorView.actionRevision));
    const actorPool = await expectTargetPool(actorPage, "Steal", "Choose one card", "Confirm Steal selection");
    const tabs = actorPool.getByRole("tablist", { name: "Target card zones" }).getByRole("tab");
    await expect(tabs).toHaveCount(3);
    await expect(tabs.nth(0)).toHaveAccessibleName("Hand (8)");
    await expect(tabs.nth(1)).toHaveAccessibleName("Equipment (1)");
    await expect(tabs.nth(2)).toHaveAccessibleName("Judgement (1)");
    await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(actorPool.locator(".card-pool-panel__target-public-zones")).toHaveAttribute("data-active-zone", "hand");
    await expect(actorPool.locator(".card-pool-panel__target-public-zone")).toHaveCount(1);
    await expect(actorPool.locator('[data-target-card-public-zone="hand"] .card-pool-panel__target-public-position')).toHaveCount(8);
    await expect(actorPool.locator('[data-target-card-public-zone="equipment"], [data-target-card-public-zone="judgement"]')).toHaveCount(0);
    await expect(actorStage).toHaveAttribute("data-target-card-pool-layout", "central");
    await expect(actorStage).toHaveAttribute("data-target-card-pool-ready", "true");

    await tapMobile(actorPage, tabs.nth(1));
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(actorPool.locator(".card-pool-panel__target-public-zone")).toHaveCount(1);
    await expect(actorPool.locator(".card-pool-panel__target-public-zones")).toHaveAttribute("data-active-zone", "equipment");
    const shieldChoice = actorPool.getByRole("button", { name: "Equipment: Nio Shield", exact: true });
    await expect(shieldChoice).toBeVisible();
    const shieldDetails = actorPool.getByRole("button", { name: "Card details: Equipment: Nio Shield", exact: true });
    await expect(shieldDetails).toBeVisible();
    const shieldDetailsBounds = await shieldDetails.boundingBox();
    expect(shieldDetailsBounds).toMatchObject({ width: 32, height: 32 });
    await tapMobile(actorPage, shieldChoice);
    await expect(shieldChoice).toHaveAttribute("aria-pressed", "true");
    await expect(actorPool.getByRole("button", { name: "Confirm Steal selection", exact: true })).toBeEnabled();
    await tapMobile(actorPage, shieldDetails);
    const cardDetails = actorPage.locator('.card-details-panel[data-card-details-context="public-zone"]');
    await expect(cardDetails).toBeVisible();
    await tapMobile(actorPage, actorPage.getByRole("button", { name: "Close card details" }));
    await expect(cardDetails).toHaveCount(0);
    await expect(shieldChoice).toHaveAttribute("aria-pressed", "true");
    await tapMobile(actorPage, tabs.nth(2));
    await expect(actorPool.locator(".card-pool-panel__target-public-zones")).toHaveAttribute("data-active-zone", "judgement");
    await expect(actorPool.locator(".card-pool-panel__target-public-zone")).toHaveCount(1);
    await expect(actorPool.getByRole("status")).toContainText("Selection retained · EQUIPMENT 1");
    await expect(actorPool.getByRole("button", { name: "Confirm Steal selection", exact: true })).toBeEnabled();

    await openGame(spectatorPage, seed, 2, { width: 390, height: 844 });
    const spectatorView = await roomView(request, seed, 2);
    expect(spectatorView.actionRevision).toBe(actorView.actionRevision);
    expect(spectatorView.currentAction?.targetCardSelection).toBeUndefined();
    const waiting = spectatorPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]');
    const expectedWaiting = `Waiting for ${seed.players[0].name} to choose a card from ${seed.players[1].name}.`;
    await expect(waiting).toBeVisible();
    await expect(waiting).toHaveAttribute("aria-label", expectedWaiting);
    await expect(waiting.locator("strong")).toHaveText(expectedWaiting);
    await expect(spectatorPage.locator(".card-pool-target-stage, .card-pool-panel--target-readonly, .card-pool-panel--actor-target-select")).toHaveCount(0);
    const spectatorMarkup = await spectatorPage.locator("body").innerHTML();
    for (const concealed of hidden) {
      expect(JSON.stringify(spectatorView)).not.toContain(concealed.id);
      expect(spectatorMarkup).not.toContain(concealed.id);
    }
    expect(spectatorMarkup).not.toMatch(/hand:[0-9]+|eligibleKeys|opaqueKey/i);

    const poolGeometry = () => actorStage.evaluate((stage) => {
      const rect = stage.getBoundingClientRect();
      const panel = stage.querySelector(".card-pool-panel").getBoundingClientRect();
      return [rect.left, rect.top, rect.width, rect.height, panel.left, panel.top, panel.width, panel.height];
    });
    const beforePark = await poolGeometry();
    const rootMini = actorPage.locator(`[data-public-card-journey-card-id="${material.id}"]`);
    await expect(rootMini).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 10_000 });
    const afterPark = await poolGeometry();
    afterPark.forEach((value, index) => expect(Math.abs(value - beforePark[index])).toBeLessThanOrEqual(2));

    const inspectOpener = actorPage.locator(`[data-player-anchor="${seed.players[1].id}"] .opponent-hero-target`);
    await tapMobile(actorPage, inspectOpener);
    const inspector = actorPage.locator(`.opponent-inspection-panel[data-inspect-player-id="${seed.players[1].id}"]`);
    await expect(inspector).toBeVisible();
    const duringInspector = await poolGeometry();
    duringInspector.forEach((value, index) => expect(Math.abs(value - beforePark[index])).toBeLessThanOrEqual(2));
    const overlayOrder = await actorStage.evaluate((stage) => {
      const table = stage.closest(".play-table");
      const safeZone = table?.querySelector(":scope > .interaction-safe-zone");
      return {
        poolZ: Number.parseInt(getComputedStyle(stage).zIndex, 10),
        inspectorLayerZ: Number.parseInt(getComputedStyle(safeZone).zIndex, 10),
      };
    });
    expect(overlayOrder.inspectorLayerZ).toBeGreaterThan(overlayOrder.poolZ);
    await tapMobile(actorPage, inspectOpener);
    await expect(inspector).toHaveCount(0);
    const afterInspector = await poolGeometry();
    afterInspector.forEach((value, index) => expect(Math.abs(value - beforePark[index])).toBeLessThanOrEqual(2));
    await expect(actorPool.getByRole("button", { name: "Confirm Steal selection", exact: true })).toBeEnabled();
    await expect(actorPool.getByRole("status")).toContainText("Selection retained · EQUIPMENT 1");

    await tapMobile(actorPage, tabs.nth(1));
    await expect(shieldChoice).toHaveAttribute("aria-pressed", "true");
    await tapMobile(actorPage, shieldChoice);
    await expect(shieldChoice).toHaveAttribute("aria-pressed", "false");
    const useSteal = actorPool.getByRole("button", { name: "Confirm Steal selection", exact: true });
    await expect(useSteal).toBeDisabled();
    await tapMobile(actorPage, tabs.nth(0));
    const handRow = actorPool.locator(".card-pool-panel__target-public-zones");
    const handChoices = actorPool.locator('[data-target-card-public-zone="hand"] .card-pool-panel__target-public-select');
    const handScroll = await handRow.evaluate((row) => ({ clientWidth: row.clientWidth, scrollWidth: row.scrollWidth }));
    expect(handScroll.scrollWidth).toBeGreaterThan(handScroll.clientWidth);
    await expect(handChoices).toHaveCount(8);
    const handScrollBox = await handRow.boundingBox();
    expect(handScrollBox).toBeTruthy();
    const touchStart = await handRow.evaluate((row) => {
      const bounds = row.getBoundingClientRect();
      const lastVisibleChoice = [...row.querySelectorAll(".card-pool-panel__target-public-select")]
        .map((choice) => choice.getBoundingClientRect())
        .filter((rect) => rect.left < bounds.right && rect.right > bounds.left)
        .at(-1);
      return lastVisibleChoice ? {
        x: Math.min(lastVisibleChoice.left + lastVisibleChoice.width / 2, bounds.right - 4),
        y: lastVisibleChoice.top + lastVisibleChoice.height / 2,
      } : null;
    });
    expect(touchStart).toBeTruthy();
    const cdp = await actorPage.context().newCDPSession(actorPage);
    const touch = (x, y) => ({ id: 1, x: Math.round(x), y: Math.round(y), radiusX: 1, radiusY: 1, force: 1 });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch(touchStart.x, touchStart.y)] });
    for (const delta of [25, 50, 75, 100]) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [touch(touchStart.x - delta, touchStart.y)] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    await expect.poll(() => handRow.evaluate((row) => row.scrollLeft), { timeout: 3_000 }).toBeGreaterThan(0);
    const lastHandChoice = handChoices.last();
    const [lastHandBox, handRowBox] = await Promise.all([lastHandChoice.boundingBox(), handRow.boundingBox()]);
    expect(lastHandBox && handRowBox).toBeTruthy();
    expect(lastHandBox.x).toBeGreaterThanOrEqual(handRowBox.x - 1);
    expect(lastHandBox.x + lastHandBox.width).toBeLessThanOrEqual(handRowBox.x + handRowBox.width + 1);
    await tapMobile(actorPage, lastHandChoice);
    await expect(lastHandChoice).toHaveAttribute("aria-pressed", "true");
    await expect(useSteal).toBeEnabled();

    const submit = actorPage.waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
      catch { return false; }
    });
    await tapMobile(actorPage, useSteal);
    const submitted = await submit;
    expect(submitted.ok()).toBe(true);
    expect(JSON.parse(submitted.request().postData() ?? "{}")).toMatchObject({
      action: "choose_target_card", targetCardZone: "hand", targetCardIndex: 7,
    });
    await expect(waiting).toHaveCount(0, { timeout: 8_000 });
    expect((await roomView(request, seed, 2)).pendingTargetCard).toBeNull();
  } finally {
    await context.close();
  }
});

for (const kind of ["Steal", "Dismantle"]) {
  test(`real ${kind} target choice has identical private-safe progress on four independent mobile views`, async ({ browser, request }, testInfo) => {
    test.setTimeout(90_000);
    const material = card(kind, `four-view-${kind.toLowerCase()}-material`);
    const hidden = card("Peach", `four-view-${kind.toLowerCase()}-hidden`);
    const seed = await seedGame(request, fourPlayers({ hand: [material] }, { hand: [hidden] }));
    const contexts = await Promise.all(seed.players.map(() => browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    })));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));

    try {
      await Promise.all(pages.map((viewerPage, index) => openGame(viewerPage, seed, index, { width: 390, height: 844 })));
      const actorPage = pages[0];
      await playCardThroughPage(actorPage, material.id, "TARGET");

      const preChoiceViews = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
      expect(preChoiceViews[0].pendingNegation).toBeTruthy();
      for (const view of preChoiceViews) expect(view.pendingTargetCard).toBeNull();
      for (const viewerPage of pages) {
        await expect(viewerPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toHaveCount(0);
      }

      await passEmptyResponses(request, seed);
      const choiceViews = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
      const sharedPending = choiceViews[0].pendingTargetCard;
      expect(sharedPending).toMatchObject({
        kind: "target_card",
        sourceId: seed.players[0].id,
        actorId: seed.players[0].id,
        targetId: seed.players[1].id,
        cardKind: kind,
      });
      expect(Object.keys(sharedPending).sort()).toEqual(["actorId", "cardKind", "kind", "sourceId", "targetId"]);
      for (const view of choiceViews) expect(view.pendingTargetCard).toEqual(sharedPending);

      expect(choiceViews[0].currentAction).toMatchObject({ kind: "target_card", actorId: seed.players[0].id });
      expect(choiceViews[0].currentAction.targetCardSelection).toMatchObject({ targetId: seed.players[1].id, eligibleKeys: ["hand:0"] });
      expect(JSON.stringify(choiceViews[0].currentAction)).not.toContain(hidden.id);
      for (let index = 1; index < choiceViews.length; index++) {
        expect(choiceViews[index].currentAction?.targetCardSelection).toBeUndefined();
        expect(JSON.stringify(choiceViews[index].presentationSnapshot)).not.toContain(hidden.id);
        if (index !== 1) expect(JSON.stringify(choiceViews[index])).not.toContain(hidden.id);
      }

      // Each independent mobile context may have been backgrounded while the
      // API advanced the response window. Re-fetch the authoritative current
      // projection before checking its rendered presentation.
      await Promise.all(pages.map((viewerPage, index) => openGame(viewerPage, seed, index, { width: 390, height: 844 })));

      const modalTitle = kind === "Steal" ? "Steal" : "Burning Bridge";
      const sharedLabel = "Waiting for SOURCE to choose a card from TARGET.";
      for (let index = 0; index < pages.length; index++) {
        const viewerPage = pages[index];
        const chip = viewerPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]');
        const actorStage = viewerPage.locator('.card-pool-target-stage[data-target-card-pool-layout="central"]');
        const actorMergesCopy = index === 0 && await actorStage.count() > 0;
        if (actorMergesCopy) {
          await expect(actorStage).toHaveAttribute("data-target-card-pool-ready", "true", { timeout: 12_000 });
          await expect(chip).toHaveCount(0);
          await expect(viewerPage.locator(".public-card-display-journey-copy")).toHaveCount(0);
          const verb = kind === "Steal" ? "take" : "discard";
          await expect(viewerPage.locator(".card-pool-panel__title")).toContainText(`choosing a card to ${verb} from TARGET.`);
          await expect(viewerPage.locator(".card-pool-panel__instruction")).toHaveText("Choose one card");
        } else {
          await expect(chip).toHaveAttribute("data-public-activity-kind", "target-card-choice", { timeout: 15_000 });
          await expect(chip).toBeVisible();
          await expect(chip).toHaveAttribute("aria-label", sharedLabel);
          await expect(chip.locator("strong")).toHaveText(sharedLabel);
          await expect(viewerPage.locator(".public-card-display-journey-copy")).toContainText(`SOURCE played ${modalTitle} on TARGET.`);
        }
        const chipRect = actorMergesCopy ? null : await chip.boundingBox();
        const tableRect = await viewerPage.locator(".play-table").boundingBox();
        expect(tableRect).toBeTruthy();
        if (chipRect) {
          expect(chipRect.x).toBeGreaterThanOrEqual(tableRect.x);
          expect(chipRect.y).toBeGreaterThanOrEqual(tableRect.y);
          expect(chipRect.x + chipRect.width).toBeLessThanOrEqual(tableRect.x + tableRect.width);
          const consoleRect = await viewerPage.locator(".local-player-dock .console-guidance").boundingBox();
          expect(consoleRect).toBeTruthy();
          expect(Math.abs(consoleRect.y - (chipRect.y + chipRect.height))).toBeLessThanOrEqual(2);
        }
        if (chipRect && index !== 1) {
          const layout = await chip.getAttribute("data-public-activity-layout");
          expect(layout).toMatch(/^(?:fixed-lower-center(?:-blocked)?|shared-parked)$/);
        }
        const targetPicker = viewerPage.locator(".card-pool-panel--actor-target-select");
        if (await targetPicker.isVisible().catch(() => false) && chipRect) {
          const pickerRect = await targetPicker.boundingBox();
          expect(pickerRect && (chipRect.x + chipRect.width <= pickerRect.x
            || pickerRect.x + pickerRect.width <= chipRect.x
            || chipRect.y + chipRect.height <= pickerRect.y
            || pickerRect.y + pickerRect.height <= chipRect.y)).toBeTruthy();
        }
        if (chipRect) {
          for (const obstacle of await viewerPage.locator(".public-card-journey-card, .public-card-display-journey-copy").all()) {
            const obstacleRect = await obstacle.boundingBox();
            if (!obstacleRect) continue;
            expect(chipRect.x + chipRect.width <= obstacleRect.x
              || obstacleRect.x + obstacleRect.width <= chipRect.x
              || chipRect.y + chipRect.height <= obstacleRect.y
              || obstacleRect.y + obstacleRect.height <= chipRect.y).toBeTruthy();
          }
          const chipText = `${await chip.innerText()} ${await chip.innerHTML()}`;
          expect(chipText).not.toMatch(/Hand|Equipment|Judgement|hand:|index|eligible|candidate/i);
          expect(chipText).not.toContain(hidden.id);
        }
        if (index > 0) await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
      }

      for (const [index, viewerPage] of pages.entries()) {
        const path = testInfo.outputPath(`${kind.toLowerCase()}-public-choice-view-${index + 1}-390x844.png`);
        await viewerPage.screenshot({ path, animations: "disabled" });
        await testInfo.attach(`${kind.toLowerCase()}-public-choice-view-${index + 1}-390x844`, { path, contentType: "image/png" });
      }

      const instruction = "Choose one card";
      const dialog = await expectTargetPool(actorPage, modalTitle, instruction, `Confirm ${modalTitle} selection`);
      const hiddenCard = dialog.getByRole("button", { name: "Choose hidden Hand position 1", exact: true });
      await hiddenCard.click();
      await expect(hiddenCard).toHaveAttribute("aria-pressed", "true");
      const submitPromise = actorPage.waitForResponse((response) => {
        if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
        try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
        catch { return false; }
      });
      await dialog.getByRole("button", { name: `Confirm ${modalTitle} selection` }).click();
      const submitted = await submitPromise;
      expect(submitted.ok()).toBe(true);
      expect(JSON.parse(submitted.request().postData() ?? "{}")).toMatchObject({
        action: "choose_target_card",
        targetCardZone: "hand",
        targetCardIndex: 0,
      });
      expect((await submitted.json()).room.pendingTargetCard).toBeNull();
      for (let index = 0; index < seed.players.length; index++) {
        expect((await roomView(request, seed, index)).pendingTargetCard).toBeNull();
      }
      for (const viewerPage of pages) {
        await expect(viewerPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toHaveCount(0, { timeout: 15_000 });
      }
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
}

test("settled Steal and Burning Bridges share proven source-to-destination outcomes across six mobile paths", async ({ browser, request }, testInfo) => {
  test.setTimeout(240_000);
  const cases = [
    { effect: "Steal", kind: "Steal", zone: "hand", destination: "hand" },
    { effect: "Steal", kind: "Steal", zone: "equipment", destination: "hand" },
    { effect: "Steal", kind: "Steal", zone: "judgement", destination: "hand" },
    { effect: "Dismantle", kind: "Dismantle", zone: "hand", destination: "discard" },
    { effect: "Dismantle", kind: "Dismantle", zone: "equipment", destination: "discard" },
    { effect: "Dismantle", kind: "Dismantle", zone: "judgement", destination: "discard" },
  ];

  for (const { effect, kind, zone, destination } of cases) {
    const suffix = `settlement-${effect.toLowerCase()}-${zone}`;
    const material = card(kind, `${suffix}-root`);
    const hidden = card("Peach", `${suffix}-hidden-hand`, "♥", "7");
    const equipment = card("NioShield", `${suffix}-equipment`, "♦", "A");
    const judgement = card("Lightning", `${suffix}-judgement`, "♣", "K");
    const seed = await seedGame(request, fourPlayers(
      { hand: [material] },
      { hand: [hidden], equipment: { armor: equipment }, judgement: [judgement] },
    ));
    const contexts = await Promise.all(seed.players.map(() => browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    })));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));

    try {
      await Promise.all(pages.map((viewerPage, index) => openGame(viewerPage, seed, index, { width: 390, height: 844 })));
      await playCardThroughPage(pages[0], material.id, "TARGET");
      await passEmptyResponses(request, seed);

      const kindTitle = kind === "Steal" ? "Steal" : "Burning Bridge";
      const instruction = "Choose one card";
      const dialog = await expectTargetPool(pages[0], kindTitle, instruction, `Confirm ${kindTitle} selection`);
      if (zone === "equipment") await dialog.getByRole("tab", { name: "EQUIPMENT 1" }).click();
      if (zone === "judgement") await dialog.getByRole("tab", { name: "JUDGEMENT 1" }).click();
      const option = zone === "hand"
        ? dialog.getByRole("button", { name: "Choose hidden Hand position 1", exact: true })
        : zone === "equipment"
          ? dialog.getByRole("button", { name: "Equipment: Nio Shield", exact: true })
          : dialog.getByRole("button", { name: "Judgement: Lightning", exact: true });
      await expect(option).toBeVisible();
      const optionBox = await option.boundingBox();
      expect(optionBox, `${effect}/${zone} option has a visible card face`).not.toBeNull();
      await option.click({ position: { x: optionBox.width / 2, y: Math.min(12, optionBox.height * 0.2) } });
      await expect(option).toHaveAttribute("aria-pressed", "true");

      const submitPromise = pages[0].waitForResponse((response) => {
        if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
        try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
        catch { return false; }
      });
      await dialog.getByRole("button", { name: `Confirm ${kindTitle} selection` }).click();
      const submitted = await submitPromise;
      expect(submitted.ok(), `${effect}/${zone} commits successfully`).toBe(true);
      const submission = JSON.parse(submitted.request().postData() ?? "{}");
      expect(submission).toMatchObject({ action: "choose_target_card", targetCardZone: zone });
      if (zone === "hand") expect(submission).toMatchObject({ targetCardIndex: 0 });
      else expect(submission).toMatchObject({ targetCardId: zone === "equipment" ? equipment.id : judgement.id });

      const views = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
      const publicField = effect === "Steal" ? "stealSettlements" : "dismantleSettlements";
      const proof = views[0].presentationV2[publicField][0];
      expect(proof).toMatchObject({
        semantics: "PROVEN",
        sourceId: seed.players[0].id,
        targetId: seed.players[1].id,
        sourceZone: zone,
        affectedCardOwnerId: zone === "judgement" ? null : seed.players[1].id,
        destinationZone: destination,
        destinationOwnerId: destination === "hand" ? seed.players[0].id : null,
      });
      const affected = zone === "hand" ? hidden : zone === "equipment" ? equipment : judgement;
      const publiclyIdentified = effect === "Dismantle" || zone !== "hand";
      expect(Object.hasOwn(proof, "affectedCardFace")).toBe(publiclyIdentified);
      if (publiclyIdentified) expect(proof.affectedCardFace).toEqual(affected);
      else expect(JSON.stringify(proof)).not.toContain(hidden.id);

      for (const view of views) {
        expect(view.pendingTargetCard).toBeNull();
        expect(view.currentAction?.targetCardSelection).toBeUndefined();
        expect(view.presentationV2[publicField]).toEqual(views[0].presentationV2[publicField]);
        expect(view.presentationSnapshot[publicField]).toEqual(views[0].presentationSnapshot[publicField]);
        const publicFields = { presentationV2: view.presentationV2, presentationSnapshot: view.presentationSnapshot, log: view.log };
        const publicWire = JSON.stringify(publicFields);
        const publicLeakFields = Object.entries(publicFields).filter(([, value]) => JSON.stringify(value).includes(hidden.id)).map(([field]) => field);
        expect(publicWire.includes(hidden.id), `${effect}/${zone} public hidden-hand identity privacy; fields=${publicLeakFields.join(",")}`).toBe(effect === "Dismantle" && zone === "hand");
        const timelineHasIdentity = JSON.stringify(view.timeline).includes(hidden.id);
        if (effect === "Steal" && zone === "hand") {
          expect(timelineHasIdentity, `${effect}/${zone} viewer-scoped Hand arrival belongs only to the Taker`).toBe(view.meId === seed.players[0].id);
        } else {
          expect(timelineHasIdentity, `${effect}/${zone} timeline identity follows the committed public face`).toBe(effect === "Dismantle" && zone === "hand");
        }
      }

      const expectedOutcome = effect === "Steal" ? "STEAL_RESOLVED" : "DISMANTLE_RESOLVED";
      const expectedFaceId = publiclyIdentified ? affected.id : null;
      const expectedName = publiclyIdentified ? zone === "hand" ? "Peach" : zone === "equipment" ? "Nio Shield" : "Lightning" : null;
      const expectedPublicFace = publiclyIdentified ? `${affected.suit}${affected.rank}${expectedName}` : null;
      const zoneName = zone[0].toUpperCase() + zone.slice(1);
      const expectedCopy = effect === "Steal"
        ? zone === "hand" ? "SOURCE took 1 hidden card from TARGET (Hand)." : `SOURCE took ${expectedName} from TARGET (${zoneName}).`
        : `SOURCE discarded ${expectedPublicFace} from TARGET (${zoneName}).`;

      await Promise.all(pages.map(async (viewerPage, index) => {
        const journey = viewerPage.locator('[data-public-card-display="true"]');
        await expect(journey).toHaveCount(1);
        await expect(journey).toHaveAttribute("data-public-card-settlement-outcome", expectedOutcome, { timeout: 15_000 });
        await expect(journey).toHaveAttribute("data-public-card-settlement-source-zone", zone);
        await expect(journey).toHaveAttribute("data-public-card-settlement-destination-zone", destination);
        await expect(journey).toHaveAttribute("data-public-card-settlement-affected-card-owner-id", zone === "judgement" ? "none" : seed.players[1].id);
        await expect(journey).toHaveAttribute("data-public-card-settlement-destination-owner-id", destination === "hand" ? seed.players[0].id : "none");
        if (expectedFaceId) await expect(journey).toHaveAttribute("data-public-card-settlement-card-id", expectedFaceId);
        else await expect(journey).not.toHaveAttribute("data-public-card-settlement-card-id");
        const announcement = viewerPage.locator('[data-public-card-announcement="true"]');
        await expect(announcement).toHaveCount(1);
        await expect(announcement).toContainText(expectedCopy);
        if (effect === "Steal") {
          await expect(announcement).toHaveText(expectedCopy);
          await expect(announcement).not.toContainText("into SOURCE's Hand");
        }
        const publicPresenterMarkup = await journey.innerHTML();
        if (effect === "Steal" && zone === "hand") expect(publicPresenterMarkup).not.toContain(hidden.id);
        if (index === 1 && effect === "Steal" && zone === "hand") {
          expect(views[index].privateStealParticipantResult).toMatchObject({
            role: "FORMER_OWNER",
            viewerId: seed.players[index].id,
            physicalCardId: hidden.id,
            card: hidden,
          });
          const privateResult = viewerPage.locator(`[data-public-result-event-id][data-public-result-card-id="${hidden.id}"]`);
          await expect(privateResult).toHaveAttribute("data-public-result-face", "private");
        }
        if (index > 1 && effect === "Steal" && zone === "hand") {
          expect(views[index].privateStealParticipantResult).toBeNull();
          expect(await viewerPage.locator("body").innerHTML()).not.toContain(hidden.id);
        }
      }));

      const screenshotPaths = pages.map((_, index) => testInfo.outputPath(`${effect.toLowerCase()}-${zone}-settlement-view-${index + 1}-390x844.png`));
      const screenshots = await Promise.all(pages.map((viewerPage, index) => viewerPage.screenshot({ path: screenshotPaths[index], animations: "disabled" })));
      for (const [index, screenshot] of screenshots.entries()) {
        await testInfo.attach(`${effect.toLowerCase()}-${zone}-settlement-view-${index + 1}-390x844`, { body: screenshot, contentType: "image/png" });
      }

      await Promise.all(pages.map((viewerPage) => viewerPage.reload()));
      for (const [index, viewerPage] of pages.entries()) {
        await expect(viewerPage.locator(".game-shell")).toBeVisible();
        const replayed = await roomView(request, seed, index);
        expect(replayed.presentationV2[publicField]).toEqual(views[index].presentationV2[publicField]);
        expect(replayed.presentationSnapshot[publicField]).toEqual(views[index].presentationSnapshot[publicField]);
        expect(JSON.stringify(replayed.presentationSnapshot[publicField])).toBe(JSON.stringify(views[0].presentationSnapshot[publicField]));
        await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
      }
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  }
});

test("T3-F1 keeps the authentic Steal and Burning Bridges root at its author across phone viewers", async ({ browser, request }, testInfo) => {
  test.setTimeout(360_000);
  const scenarios = [
    { seats: 4, viewport: { width: 390, height: 700 }, sourceSeat: 0, effect: "Steal" },
    { seats: 4, viewport: { width: 390, height: 844 }, sourceSeat: 1, effect: "Dismantle" },
    { seats: 6, viewport: { width: 440, height: 894 }, sourceSeat: 2, effect: "Steal" },
    { seats: 8, viewport: { width: 480, height: 900 }, sourceSeat: 3, effect: "Dismantle" },
  ];

  for (const scenario of scenarios) {
    const label = `${scenario.effect.toLowerCase()}-${scenario.seats}p-${scenario.viewport.width}x${scenario.viewport.height}-source-seat-${scenario.sourceSeat + 1}`;
    const sourceName = "SOURCE";
    const targetName = "TARGET";
    const targetSeat = (scenario.sourceSeat + 1) % scenario.seats;
    const rootCard = card(scenario.effect, `t3-f1-${label}-root`);
    const hidden = card("Peach", `t3-f1-${label}-hidden`, "♥", "4");
    const seed = await seedGame(request, responsivePlayers(scenario.seats, {
      sourceName,
      targetName,
      sourceHand: [rootCard],
      targetHand: [hidden],
      sourceSeat: scenario.sourceSeat,
      targetSeat,
    }), scenario.sourceSeat);
    const viewerSeats = Array.from({ length: Math.min(4, scenario.seats) }, (_, index) => (scenario.sourceSeat + index) % scenario.seats);
    const contexts = await Promise.all(viewerSeats.map(() => browser.newContext({
      viewport: scenario.viewport,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    })));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));

    try {
      await Promise.all(pages.map((page, index) => openGame(page, seed, viewerSeats[index], scenario.viewport)));
      const actorPage = pages[0];
      await playCardThroughPage(actorPage, rootCard.id, targetName);
      const actorState = await roomView(request, seed, scenario.sourceSeat);
      const rootEvent = actorState.timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === rootCard.id);
      expect(rootEvent, `${label} commits one real root event`).toBeTruthy();
      const sourceId = seed.players[scenario.sourceSeat].id;
      const targetId = seed.players[targetSeat].id;
      expect(rootEvent.player).toBe(sourceName);

      const revealStates = await Promise.all(pages.map((page) => expectRootJourneyReveal(page, {
        eventId: rootEvent.id,
        cardId: rootCard.id,
        actorId: sourceId,
      })));
      const revealScreenshots = await Promise.all(pages.map((page) => page.screenshot({ animations: "disabled" })));
      for (const [index, screenshot] of revealScreenshots.entries()) {
        await testInfo.attach(`t3-f1-${label}-reveal-viewer-${viewerSeats[index] + 1}`, { body: screenshot, contentType: "image/png" });
      }

      const temporarilyHideAnchor = scenario.seats === 4 && scenario.viewport.height === 700;
      const originalAnchorDisplays = temporarilyHideAnchor
        ? await Promise.all(pages.map((page) => page.evaluate((id) => {
          const anchor = [...document.querySelectorAll("[data-player-anchor]")]
            .find((candidate) => candidate.getAttribute("data-player-anchor") === id);
          if (!anchor) throw new Error("the authentic root author anchor is present before the retry check");
          const originalDisplay = anchor.style.display;
          anchor.style.display = "none";
          return originalDisplay;
        }, sourceId)))
        : [];

      const revealWait = Math.max(...revealStates.map(({ revealStartedAt }) => 4600 - (Date.now() - Date.parse(revealStartedAt))));
      if (revealWait > 0) await new Promise((resolve) => setTimeout(resolve, revealWait));
      if (temporarilyHideAnchor) {
        await Promise.all(pages.map((page) => expectRootJourneyVisibleWhileAuthorAnchorIsUnavailable(page, rootEvent.id)));
        await Promise.all(pages.map((page, index) => page.evaluate(({ id, display }) => {
          const anchor = [...document.querySelectorAll("[data-player-anchor]")]
            .find((candidate) => candidate.getAttribute("data-player-anchor") === id);
          if (anchor) anchor.style.display = display;
        }, { id: sourceId, display: originalAnchorDisplays[index] })));
      }
      const authorPlacements = [];
      for (const [index, page] of pages.entries()) {
        const result = await expectRootJourneyParkedByAuthor(page, {
          eventId: rootEvent.id,
          cardId: rootCard.id,
          actorId: sourceId,
          revealStartedAt: revealStates[index].revealStartedAt,
        });
        expect(result.geometry.authorAnchor).toBe(sourceId);
        authorPlacements.push({ viewerSeat: viewerSeats[index], ...result.geometry });
      }
      expect(authorPlacements[0].authorSeatPosition).toBe("local-dock");
      expect(authorPlacements.slice(1).every(({ authorSeatPosition }) => authorSeatPosition !== "local-dock")).toBe(true);
      if (scenario.seats >= 6) {
        expect(authorPlacements.slice(1).some(({ authorSeatPosition }) => authorSeatPosition === "left" || authorSeatPosition === "right"))
          .toBe(true);
      }
      console.log(`T3-F1 measured author parking ${label}: ${JSON.stringify(authorPlacements)}`);

      // With no Negation in any Hand, each player declines the real window. The
      // same committed root must survive the Negation -> target-card choice UI.
      await passEmptyResponses(request, seed);
      const choiceViews = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
      const pending = choiceViews[0].pendingTargetCard;
      expect(pending).toMatchObject({ kind: "target_card", sourceId, actorId: sourceId, targetId, cardKind: scenario.effect });
      for (const view of choiceViews) expect(view.pendingTargetCard).toEqual(pending);
      expect(choiceViews[scenario.sourceSeat].currentAction?.legalActions).toContain("choose_target_card");
      for (const [index, page] of pages.entries()) {
        await expectTargetChoiceCue(page, { actor: index === 0, sourceName, targetName, action: scenario.effect });
        const parked = await expectRootJourneyParkedByAuthor(page, {
          eventId: rootEvent.id,
          cardId: rootCard.id,
          actorId: sourceId,
          revealStartedAt: revealStates[index].revealStartedAt,
        });
        expect(parked.geometry.authorAnchor).toBe(sourceId);
        if (index === 0) await expect(page.locator(".card-pool-panel--actor-target-select")).toBeVisible();
        else await expect(page.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
        expect(await page.locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`).count()).toBe(1);
        const screenshot = await page.screenshot({ animations: "disabled" });
        await testInfo.attach(`t3-f1-${label}-choice-viewer-${viewerSeats[index] + 1}`, { body: screenshot, contentType: "image/png" });
      }
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  }
});

test("ST-DM-NEG-UX-01 keeps Steal PAC, H4, and root stable across four mobile viewers", async ({ browser, request }, testInfo) => {
  test.setTimeout(120_000);
  const steal = card("Steal", "t3-r5-b-steal-root");
  const nextRoot = card("Dismantle", "t3-r5-b-second-root", "♦", "8");
  const hidden = card("Peach", "t3-r5-b-hidden-hand", "♥", "4");
  const armor = card("NioShield", "t3-r5-b-target-armor", "♦", "A");
  const sourceSeat = 1;
  const targetSeat = 0;
  const seed = await seedGame(request, responsivePlayers(4, {
    sourceName: "SOURCE",
    targetName: "TARGET",
    sourceHand: [steal, nextRoot],
    targetHand: [hidden],
    equipment: { armor },
    sourceSeat,
    targetSeat,
  }), sourceSeat);
  const viewerSeats = [sourceSeat, targetSeat, 2, 3];
  const contexts = await Promise.all(viewerSeats.map(() => browser.newContext({
    viewport: { width: 440, height: 894 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  })));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));

  try {
    await Promise.all(pages.map((page, index) => openGame(page, seed, viewerSeats[index], { width: 440, height: 894 })));
    // Observe the genuine root before it is played so the short move phase
    // cannot finish before the test attaches its lifecycle recorder.
    await Promise.all(pages.map((page) => page.evaluate(() => {
      window.__t3MovePhases = [];
      const rootSelector = '[data-public-card-journey-role="root"]';
      const observedRoots = new WeakSet();
      const phaseObserver = new MutationObserver((records) => {
        for (const record of records) {
          const root = record.target;
          const phase = root.getAttribute("data-public-card-journey-phase");
          if (!phase) continue;
          window.__t3MovePhases.push({
            eventId: root.getAttribute("data-public-card-journey-event-id"),
            phase,
            transitionDuration: getComputedStyle(root).transitionDuration.split(",")[0].trim(),
          });
        }
      });
      const observeRoots = (node) => {
        if (!(node instanceof Element)) return;
        const candidates = [
          ...(node.matches(rootSelector) ? [node] : []),
          ...node.querySelectorAll(rootSelector),
        ];
        for (const root of candidates) {
          if (observedRoots.has(root)) continue;
          observedRoots.add(root);
          phaseObserver.observe(root, { attributes: true, attributeFilter: ["data-public-card-journey-phase"] });
          const phase = root.getAttribute("data-public-card-journey-phase");
          if (phase) window.__t3MovePhases.push({
            eventId: root.getAttribute("data-public-card-journey-event-id"),
            phase,
            transitionDuration: getComputedStyle(root).transitionDuration.split(",")[0].trim(),
          });
        }
      };
      const treeObserver = new MutationObserver((records) => {
        for (const record of records) for (const node of record.addedNodes) observeRoots(node);
      });
      treeObserver.observe(document.body, { childList: true, subtree: true });
      observeRoots(document.body);
      window.__t3RootTreeObserver = treeObserver;
      window.__t3RootPhaseObserver = phaseObserver;
    })));
    await playCardThroughPage(pages[0], steal.id, "TARGET");
    const actorView = await roomView(request, seed, sourceSeat);
    const rootEvent = actorView.timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === steal.id);
    expect(rootEvent).toBeTruthy();
    await Promise.all(pages.map(async (page) => {
      const chip = page.locator(".public-activity-chip");
      await expect(chip).toBeVisible();
      await expect(chip).toHaveAttribute("data-public-activity-kind", /^(negation|response|target-card-choice)$/);
    }));
    const responseChipGeometry = await Promise.all(pages.map((page) => page.locator(".public-activity-chip").evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, width: rect.width, center: rect.left + rect.width / 2, bottom: rect.bottom, layout: element.getAttribute("data-public-activity-layout") };
    })));
    for (const geometry of responseChipGeometry) expect(geometry.layout).toMatch(/^fixed-lower-center(?:-blocked)?$/);
    for (const geometry of responseChipGeometry.slice(1)) {
      expect(Math.abs(geometry.center - responseChipGeometry[0].center)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.width - responseChipGeometry[0].width)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.bottom - responseChipGeometry[0].bottom)).toBeLessThanOrEqual(1);
    }
    const authorId = seed.players[sourceSeat].id;
    // The public card can finish its short reveal while the four authenticated
    // views settle on the committed response checkpoint. Capture the genuine
    // root now, then assert its stable parked author anchor below.
    const reveal = await Promise.all(pages.map(async (page) => {
      const display = page.locator('[data-public-card-display="true"]');
      await expect(display).toHaveAttribute("data-public-card-renderer-kind", "single-target-journey");
      await expect(display).toHaveAttribute("data-public-card-root-event-id", rootEvent.id);
      await expect(display).toHaveAttribute("data-public-card-id", steal.id);
      const root = page.locator(`[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-role="root"]`);
      await expect(root).toHaveCount(1);
      await expect(root).toHaveAttribute("data-public-card-journey-card-id", steal.id);
      await expect(root).toHaveAttribute("data-public-card-journey-actor-id", authorId);
      return { root, revealStartedAt: await root.getAttribute("data-public-card-journey-reveal-started-at") };
    }));
    // The authentic root can be mounted in a hidden layout-pending frame while
    // viewer geometry is measured. Start the uninterrupted handoff monitor
    // after its first visible paint, then catch any later disappearance.
    await Promise.all(reveal.map(({ root }) => expect(root).toBeVisible({ timeout: 5_000 })));
    const initialActionKey = await pages[0].locator('[data-public-card-display="true"]').getAttribute("data-public-card-action-key");
    await Promise.all(pages.map((page, index) => page.evaluate(({ eventId, actor }) => {
      const root = document.querySelector(`[data-public-card-journey-event-id="${eventId}"][data-public-card-journey-role="root"]`);
      if (!root) throw new Error("ST-DM root must be mounted before monitoring its move.");
      window.__t3HandoffMonitor = {
        startedAt: performance.now(),
        frames: 0,
        firstFailure: null,
        readyAt: null,
        timedOut: false,
      };
      const sampleHandoff = () => {
        const monitor = window.__t3HandoffMonitor;
        if (!monitor || monitor.readyAt !== null || monitor.timedOut) return;
        const currentRoot = document.querySelector(`[data-public-card-journey-event-id="${eventId}"][data-public-card-journey-role="root"]`);
        const rect = currentRoot?.getBoundingClientRect();
        const style = currentRoot ? getComputedStyle(currentRoot) : null;
        monitor.frames += 1;
        if (!monitor.firstFailure && (!currentRoot || !rect || rect.width <= 0 || rect.height <= 0
          || style?.display === "none" || style?.visibility === "hidden" || Number(style?.opacity ?? 0) <= 0)) {
          monitor.firstFailure = {
            phase: currentRoot?.getAttribute("data-public-card-journey-phase") ?? null,
            visibility: style?.visibility ?? null,
            display: style?.display ?? null,
            opacity: style?.opacity ?? null,
            layoutPending: currentRoot?.getAttribute("data-public-card-journey-layout-pending") ?? null,
            rect: rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null,
            renderer: document.querySelector('[data-public-card-display="true"]')?.getAttribute("data-public-card-renderer-kind") ?? null,
            displays: [...document.querySelectorAll('[data-public-card-display="true"]')].map((display) => ({
              rootEventId: display.getAttribute("data-public-card-root-event-id"),
              sourceId: display.getAttribute("data-public-card-source-id"),
              actionKey: display.getAttribute("data-public-card-action-key"),
            })),
          };
        }
        const readyStage = document.querySelector('.card-pool-target-stage[data-target-card-pool-ready="true"]');
        const actorPool = readyStage?.querySelector(".card-pool-panel--actor-target-select");
        const spectatorStatus = document.querySelector('.public-activity-chip[data-public-activity-kind="target-card-choice"]');
        const visibleHandoff = actor ? actorPool : spectatorStatus;
        const handoffStyle = visibleHandoff ? getComputedStyle(visibleHandoff) : null;
        if (visibleHandoff && handoffStyle?.display !== "none" && handoffStyle.visibility !== "hidden"
          && visibleHandoff.getBoundingClientRect().width > 0) {
          monitor.readyAt = performance.now();
          return;
        }
        if (performance.now() - monitor.startedAt > 12_000) {
          monitor.timedOut = true;
          return;
        }
        requestAnimationFrame(sampleHandoff);
      };
      requestAnimationFrame(sampleHandoff);
    }, { eventId: rootEvent.id, actor: index === 0 })));

    const parkedBeforeAnchorLoss = await Promise.all(pages.map((page, index) => expectRootJourneyParkedByAuthor(page, {
      eventId: rootEvent.id,
      cardId: steal.id,
      actorId: authorId,
      revealStartedAt: reveal[index].revealStartedAt,
    })));
    const originalAnchorDisplay = await pages[1].evaluate((id) => {
      const anchor = [...document.querySelectorAll("[data-player-anchor]")]
        .find((candidate) => candidate.getAttribute("data-player-anchor") === id);
      if (!anchor) throw new Error("the genuine remote author anchor is present before the temporary layout loss");
      const display = anchor.style.display;
      anchor.style.display = "none";
      return display;
    }, authorId);
    const retainedRoot = pages[1].locator(`[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-role="root"]`);
    await expect(retainedRoot).toHaveAttribute("data-public-card-journey-layout-pending", "true");
    const retainedGeometry = await retainedRoot.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        visible: getComputedStyle(element).visibility !== "hidden" && element.getAttribute("aria-hidden") !== "true",
        phase: element.getAttribute("data-public-card-journey-phase"),
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      };
    });
    expect(retainedGeometry.visible, JSON.stringify(retainedGeometry)).toBe(true);
    expect(retainedGeometry.phase).toBe("parked");
    expect(retainedGeometry.rect.left).toBeCloseTo(parkedBeforeAnchorLoss[1].geometry.left, 0);
    expect(retainedGeometry.rect.top).toBeCloseTo(parkedBeforeAnchorLoss[1].geometry.top, 0);
    await pages[1].evaluate(({ id, display }) => {
      const anchor = [...document.querySelectorAll("[data-player-anchor]")]
        .find((candidate) => candidate.getAttribute("data-player-anchor") === id);
      if (anchor) anchor.style.display = display;
    }, { id: authorId, display: originalAnchorDisplay });
    await expectRootJourneyParkedByAuthor(pages[1], {
      eventId: rootEvent.id,
      cardId: steal.id,
      actorId: authorId,
      revealStartedAt: reveal[1].revealStartedAt,
    });

    await passEmptyResponses(request, seed);
    const choiceProjection = await roomView(request, seed, sourceSeat);
    expect(choiceProjection.currentAction).toMatchObject({ kind: "target_card", actorId: authorId });
    expect(choiceProjection.pendingTargetCard).toMatchObject({ kind: "target_card", actorId: authorId, sourceId: authorId });
    await Promise.all(pages.map((page) => page.evaluate(() => { window.__t3ChoiceProjectionConfirmedAt = performance.now(); })));
    const waitingPool = await expectTargetPool(pages[0], "Steal", "Choose one card", "Confirm Steal selection");
    const spectatorActivity = pages[1].locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]');
    await expect(pages[1].locator(".card-pool-target-stage--spectator, .card-pool-panel--target-readonly")).toHaveCount(0);
    await expect(spectatorActivity).toBeVisible();
    await expect(spectatorActivity.locator("strong")).toHaveText("Waiting for SOURCE to choose a card from TARGET.");
    const choiceChipGeometry = await Promise.all(pages.slice(1).map((page) => page.locator(".public-activity-chip").evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, width: rect.width, center: rect.left + rect.width / 2, bottom: rect.bottom, layout: element.getAttribute("data-public-activity-layout") };
    })));
    for (const geometry of choiceChipGeometry) expect(geometry.layout).toMatch(/^fixed-lower-center(?:-blocked)?$/);
    for (const geometry of choiceChipGeometry.slice(1)) {
      expect(Math.abs(geometry.center - choiceChipGeometry[0].center)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.width - choiceChipGeometry[0].width)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.bottom - choiceChipGeometry[0].bottom)).toBeLessThanOrEqual(1);
    }
    await expect(pages[0].locator('[data-public-card-display="true"]')).toHaveAttribute("data-public-card-renderer-kind", "single-target-journey");
    await expect(pages[0].locator(`[data-public-card-static-event-id="${rootEvent.id}"]`)).toHaveCount(0);
    const handoffEvidence = await Promise.all(pages.map(async (page) => {
      await page.waitForFunction(() => window.__t3HandoffMonitor?.readyAt !== null, null, { timeout: 5_000 });
      return page.evaluate(() => {
        const monitor = window.__t3HandoffMonitor;
        const confirmedAt = window.__t3ChoiceProjectionConfirmedAt;
        return {
          viewerId: document.querySelector('[data-public-card-display="true"]')?.getAttribute("data-public-card-viewer-id"),
          frames: monitor?.frames ?? 0,
          firstFailure: monitor?.firstFailure ?? null,
          timedOut: monitor?.timedOut ?? false,
          readyLatencyMs: monitor?.readyAt === null || confirmedAt === undefined
            ? null
            : Math.max(0, monitor.readyAt - confirmedAt),
        };
      });
    }));
    for (const evidence of handoffEvidence) {
      expect(evidence.frames, JSON.stringify(evidence)).toBeGreaterThan(0);
      expect(evidence.firstFailure, JSON.stringify(evidence)).toBeNull();
      expect(evidence.timedOut, JSON.stringify(evidence)).toBe(false);
      expect(evidence.readyLatencyMs, JSON.stringify(evidence)).not.toBeNull();
      expect(evidence.readyLatencyMs, JSON.stringify(evidence)).toBeLessThan(5_000);
    }
    await expect(waitingPool.getByRole("button", { name: "Choose hidden Hand position 1", exact: true })).toBeEnabled();
    const phaseEvidence = await pages[0].evaluate((eventId) => window.__t3MovePhases.filter((entry) => entry.eventId === eventId), rootEvent.id);
    const phaseNames = phaseEvidence.map(({ phase }) => phase);
    expect(phaseNames.indexOf("reveal")).toBeGreaterThanOrEqual(0);
    expect(phaseNames.indexOf("move")).toBeGreaterThan(phaseNames.indexOf("reveal"));
    expect(phaseNames.indexOf("parked")).toBeGreaterThan(phaseNames.indexOf("move"));
    expect(["0.38s", "380ms"]).toContain(phaseEvidence[phaseNames.indexOf("move")].transitionDuration);

    for (const [index, page] of pages.entries()) {
      await expect(page.locator('[data-public-card-display="true"]')).toHaveAttribute("data-public-card-renderer-kind", "single-target-journey");
      await expect(page.locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`)).toHaveCount(1);
      await expect(page.locator(`[data-public-card-static-event-id="${rootEvent.id}"]`)).toHaveCount(0);
      if (index !== 0) {
        await expect(page.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
        await expect(page.locator(".card-pool-panel--target-readonly")).toHaveCount(0);
      }
    }
    await Promise.all(pages.map((page, index) => expectRootJourneyParkedByAuthor(page, {
      eventId: rootEvent.id,
      cardId: steal.id,
      actorId: authorId,
      revealStartedAt: reveal[index].revealStartedAt,
    })));

    const hiddenChoice = waitingPool.getByRole("button", { name: "Choose hidden Hand position 1", exact: true });
    await tapMobile(pages[0], hiddenChoice);
    const submit = pages[0].waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
      catch { return false; }
    });
    await tapMobile(pages[0], waitingPool.getByRole("button", { name: "Confirm Steal selection", exact: true }));
    expect((await submit).ok()).toBe(true);
    const settledProjection = await roomView(request, seed, sourceSeat);
    const settlement = settledProjection.presentationSnapshot.stealSettlements.find((proof) => proof.rootEventId === rootEvent.id);
    expect(settlement).toMatchObject({ semantics: "PROVEN", outcome: "STEAL_RESOLVED", sourceZone: "hand" });
    expect(settlement).not.toHaveProperty("affectedCardFace");

    let settledActionKey = null;
    for (const [index, page] of pages.entries()) {
      const display = page.locator('[data-public-card-display="true"]');
      await expect(display).toHaveAttribute("data-public-card-motion", "single-target");
      await expect(display).toHaveAttribute("data-public-card-renderer-kind", "single-target-journey");
      await expect(display).toHaveAttribute("data-public-card-root-event-id", rootEvent.id);
      await expect(page.locator(`[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-role="root"]`)).toHaveCount(1);
      await expect(page.locator(`[data-public-card-static-event-id="${rootEvent.id}"]`)).toHaveCount(0);
      await expect(display).toHaveAttribute("data-public-card-settlement-outcome", "STEAL_RESOLVED", { timeout: 15_000 });
      await expect(page.locator('[data-public-card-target-result="true"], .public-target-card-result')).toHaveCount(0);
      const h4 = display.locator('[data-public-card-announcement="true"]');
      await expect(h4).toBeVisible();
      await expect(h4).toHaveText("SOURCE took 1 hidden card from TARGET (Hand).");
      await expect(h4.locator("b")).toHaveAttribute("aria-label", "SOURCE took one concealed card from TARGET's Hand into SOURCE's Hand. The stolen card identity is not public.");
      expect(await display.innerHTML()).not.toContain(hidden.id);
      const h4Geometry = await h4.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, viewportWidth: innerWidth, viewportHeight: innerHeight };
      });
      expect(h4Geometry.left).toBeGreaterThanOrEqual(0);
      expect(h4Geometry.top).toBeGreaterThanOrEqual(0);
      expect(h4Geometry.right).toBeLessThanOrEqual(440);
      expect(h4Geometry.bottom).toBeLessThanOrEqual(h4Geometry.viewportHeight);
      expect(h4Geometry.scrollWidth).toBeLessThanOrEqual(h4Geometry.clientWidth + 1);
      expect(h4Geometry.scrollHeight).toBeLessThanOrEqual(h4Geometry.clientHeight + 1);
      if (index === 0) settledActionKey = await display.getAttribute("data-public-card-action-key");
    }
    const parkedAfterSettlement = await Promise.all(pages.map((page) => expectRootJourneyParkedByAuthor(page, {
      eventId: rootEvent.id,
      cardId: steal.id,
      actorId: authorId,
    })));
    await testInfo.attach("st-dm-steal-root-after-settlement.json", {
      body: Buffer.from(JSON.stringify({
        eventId: rootEvent.id,
        cardId: steal.id,
        actorId: authorId,
        viewers: parkedAfterSettlement.map(({ geometry }, index) => ({
          viewerId: viewerSeats[index] === sourceSeat ? authorId : seed.players[viewerSeats[index]].id,
          phase: "parked",
          layoutPending: geometry.layoutPending,
          layoutReason: geometry.layoutReason,
          authorAnchorType: geometry.authorAnchorKind,
          authorAnchor: geometry.authorAnchor,
          authorRect: geometry.authorRect,
          renderedMiniRect: { left: geometry.left, top: geometry.top, width: geometry.width, height: geometry.height },
          authorAnchorGap: geometry.authorAnchorGap,
        })),
        sourceRerender: "proven Steal settlement before the next separate root",
      }, null, 2)),
      contentType: "application/json",
    });
    const switchPage = pages[1];
    const h4AfterSwitchTarget = switchPage.locator(`[data-public-card-settlement-event-id="${settlement.eventId}"] [data-public-card-announcement="true"]`);
    await expect(h4AfterSwitchTarget).toBeVisible();
    const switchedViewerId = seed.players[2].id;
    await switchPage.getByTestId(`test-view-switch-${switchedViewerId}`).click();
    await expect(switchPage.locator(`.local-player-dock[data-player-anchor="${switchedViewerId}"]`)).toBeVisible();
    await expect(h4AfterSwitchTarget).toHaveText("SOURCE took 1 hidden card from TARGET (Hand).");
    await expectRootJourneyParkedByAuthor(switchPage, {
      eventId: rootEvent.id,
      cardId: steal.id,
      actorId: authorId,
      revealStartedAt: reveal[1].revealStartedAt,
    });
    await expect(h4AfterSwitchTarget).toBeHidden({ timeout: 4_000 });
    const turnChipGeometry = await Promise.all(pages.map((page) => page.locator(".public-activity-chip").evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, width: rect.width, center: rect.left + rect.width / 2, bottom: rect.bottom, layout: element.getAttribute("data-public-activity-layout") };
    })));
    for (const geometry of turnChipGeometry) expect(geometry.layout).toMatch(/^fixed-lower-center(?:-blocked)?$/);
    for (const geometry of turnChipGeometry.slice(1)) {
      expect(Math.abs(geometry.center - turnChipGeometry[0].center)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.width - turnChipGeometry[0].width)).toBeLessThanOrEqual(1);
      expect(Math.abs(geometry.bottom - turnChipGeometry[0].bottom)).toBeLessThanOrEqual(1);
    }
    await expect(pages[1].locator(`[data-public-card-settlement-event-id="${settlement.eventId}"] [data-public-card-announcement="true"]`)).toHaveCount(0);
    expect(settledActionKey).not.toBe(initialActionKey);
    expect(JSON.stringify(await roomView(request, seed, targetSeat))).not.toContain(hidden.id);

    await playCardThroughPage(pages[0], nextRoot.id, "TARGET");
    await passEmptyResponses(request, seed);
    const nextRootState = await roomView(request, seed, sourceSeat);
    const nextRootEvent = nextRootState.timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === nextRoot.id);
    expect(nextRootEvent).toBeTruthy();
    expect(nextRootEvent.id).not.toBe(rootEvent.id);
    for (const page of pages) {
      const display = page.locator('[data-public-card-display="true"]');
      await expect(display).toHaveAttribute("data-public-card-root-event-id", nextRootEvent.id);
      await expect(page.locator(`[data-public-card-journey-event-id="${nextRootEvent.id}"][data-public-card-journey-role="root"]`)).toHaveCount(1);
      await expect(page.locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`)).toHaveCount(0);
      await expect(page.locator(`[data-public-card-static-event-id="${rootEvent.id}"]`)).toHaveCount(0);
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("T3 settlement stays shared across mobile sizes, 4/5/6/8 seats, reloads, and a fast next Stratagem", async ({ browser, request }, testInfo) => {
  test.setTimeout(360_000);
  const scenarios = [
    { seats: 4, viewport: { width: 390, height: 844 }, effect: "Steal", kind: "Steal", zone: "hand", extraRoot: true },
    { seats: 5, viewport: { width: 390, height: 700 }, effect: "Steal", kind: "Steal", zone: "hand" },
    { seats: 6, viewport: { width: 440, height: 894 }, effect: "Dismantle", kind: "Dismantle", zone: "equipment", equipmentOnly: true, longNames: true },
    { seats: 8, viewport: { width: 480, height: 900 }, effect: "Steal", kind: "Steal", zone: "judgement", reducedMotion: true },
    { seats: 4, viewport: { width: 390, height: 700 }, effect: "Dismantle", kind: "Dismantle", zone: "hand", oneCard: true },
  ];
  const selectedScenarios = process.env.T3_CASE
    ? scenarios.filter((scenario) => `${scenario.effect.toLowerCase()}-${scenario.zone}-${scenario.seats}p-${scenario.viewport.width}x${scenario.viewport.height}` === process.env.T3_CASE)
    : scenarios;

  for (const scenario of selectedScenarios) {
    const label = `${scenario.effect.toLowerCase()}-${scenario.zone}-${scenario.seats}p-${scenario.viewport.width}x${scenario.viewport.height}`;
    const rootCard = card(scenario.kind, `t3-${label}-root`);
    const nextRoot = scenario.extraRoot ? card("Dismantle", `t3-${label}-next-root`, "♦", "8") : null;
    const hiddenHand = scenario.equipmentOnly ? [] : scenario.oneCard
      ? [card("Peach", `t3-${label}-target-one-card`, "♥", "3")]
      : [card("Peach", `t3-${label}-target-hidden-one`, "♥", "7"), card("Dodge", `t3-${label}-target-hidden-two`, "♣", "4")];
    const equipment = scenario.equipmentOnly || scenario.extraRoot ? { armor: card("NioShield", `t3-${label}-armor`, "♦", "A") } : undefined;
    const judgement = scenario.zone === "judgement" ? [card("Lightning", `t3-${label}-judgement`, "♠", "K")] : [];
    const sourceName = scenario.longNames ? "SOURCE WITH A LONG MOBILE PLAYER NAME" : "SOURCE";
    const targetName = scenario.longNames ? "TARGET WITH A LONG MOBILE PLAYER NAME" : "TARGET";
    const seed = await seedGame(request, responsivePlayers(scenario.seats, {
      sourceName,
      targetName,
      sourceHand: [rootCard, ...(nextRoot ? [nextRoot] : [])],
      targetHand: hiddenHand,
      equipment,
      judgement,
    }));
    const viewerIndexes = scenario.seats === 4 ? [0, 1, 2, 3] : [0, 1, 2, scenario.seats - 1];
    const contexts = await Promise.all(viewerIndexes.map(() => browser.newContext({
      viewport: scenario.viewport,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    })));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));
    const activityPlacementLogs = pages.map(() => []);
    for (const [index, viewerPage] of pages.entries()) {
      viewerPage.on("console", async (message) => {
        if (!message.text().includes("[U13-B-G activity-chip placement]")) return;
        const values = await Promise.all(message.args().map((argument) => argument.jsonValue().catch(() => null)));
        activityPlacementLogs[index].push(values);
      });
    }

    try {
      if (scenario.reducedMotion) await Promise.all(pages.map((viewerPage) => viewerPage.emulateMedia({ reducedMotion: "reduce" })));
      await Promise.all(pages.map(async (viewerPage, index) => {
        const query = scenario.longNames || process.env.T3_DIAGNOSTICS === "1" ? "publicActivityChipDiagnostics=1" : "";
        if (scenario.seats === 8 && index === 3) {
          const member = seed.players[viewerIndexes[index]];
          await viewerPage.setViewportSize(scenario.viewport);
          await viewerPage.goto(`${API}/api/health`);
          await viewerPage.evaluate((session) => localStorage.setItem("three-realms-session", JSON.stringify(session)), {
            code: seed.code,
            token: member.token,
            name: member.name,
          });
          await viewerPage.goto(`${API}/${query ? `?${query}` : ""}`);
          await expect(viewerPage.locator(".game-shell")).toBeVisible();
          return;
        }
        await openGame(viewerPage, seed, viewerIndexes[index], scenario.viewport, query);
      }));
      await playCardThroughPage(pages[0], rootCard.id, targetName);

      const rootState = await roomView(request, seed, 0);
      const rootEvent = rootState.timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === rootCard.id);
      expect(rootEvent, `${label} has one genuine public root event`).toBeTruthy();
      await passEmptyResponses(request, seed);

      const choosingViews = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
      const pending = choosingViews[0].pendingTargetCard;
      expect(pending).toMatchObject({ kind: "target_card", sourceId: seed.players[0].id, targetId: seed.players[1].id, actorId: seed.players[0].id, cardKind: scenario.kind });
      for (const [index, view] of choosingViews.entries()) {
        expect(view.pendingTargetCard, `${label} pending state is shared with seat ${index}`).toEqual(pending);
        if (index === 0) {
          expect(view.currentAction?.targetCardSelection?.targetId).toBe(seed.players[1].id);
          expect(view.currentAction?.legalActions).toContain("choose_target_card");
        } else {
          expect(view.currentAction?.targetCardSelection).toBeUndefined();
        }
      }

      for (const [index, viewerPage] of pages.entries()) {
        const actorPage = index === 0;
        const choiceCue = await expectTargetChoiceCue(viewerPage, { actor: actorPage, sourceName, targetName, action: scenario.effect }).catch(async (error) => {
          await new Promise((resolve) => setTimeout(resolve, 50));
          const traces = activityPlacementLogs[index].map((args) => args[1]).filter(Boolean).map(({ measuredAt, chip, safeBounds, outcome, chosen, candidates }) => ({
            measuredAt,
            chip,
            safeBounds,
            outcome,
            chosen,
            rejectedCandidates: outcome?.startsWith("hidden") ? candidates?.map(({ verticalStep, horizontalOffset, rejectedBy }) => ({ verticalStep, horizontalOffset, rejectedBy })) : undefined,
          }));
          const geometry = await viewerPage.evaluate(() => {
            const chip = document.querySelector(".public-activity-chip");
            const table = document.querySelector(".play-table");
            const rect = (element) => {
              const box = element.getBoundingClientRect();
              return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
            };
            const chipStyle = chip ? getComputedStyle(chip) : null;
            const heading = chip?.querySelector("strong");
            const headingStyle = heading ? getComputedStyle(heading) : null;
            return { kind: chip?.dataset.publicActivityKind, layout: chip?.dataset.publicActivityLayout, matchesMobileRule: matchMedia("(max-width: 520px)").matches, chip: chip ? { rect: rect(chip), width: chip.offsetWidth, height: chip.offsetHeight, text: chip.innerText, textContent: chip.textContent, cssWidth: chipStyle?.width, cssMaxWidth: chipStyle?.maxWidth } : null, heading: heading ? { text: heading.textContent, width: heading.getBoundingClientRect().width, cssWidth: headingStyle?.width, cssFontSize: headingStyle?.fontSize, cssWhiteSpace: headingStyle?.whiteSpace } : null, table: table ? rect(table) : null };
          });
          console.log(`T3 target-choice placement failure ${label} viewer ${index}: ${JSON.stringify({ geometry, traces })}`);
          throw error;
        });
        if (choiceCue) {
          const expectedWaiting = `Waiting for ${sourceName} to choose a card from ${targetName}.`;
          await expect(choiceCue).toHaveAttribute("aria-label", expectedWaiting);
          await expect(choiceCue.locator("strong")).toHaveText(expectedWaiting);
          const cueGeometry = await choiceCue.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height, viewportWidth: innerWidth, viewportHeight: innerHeight };
          });
          expect(cueGeometry.left).toBeGreaterThanOrEqual(0);
          expect(cueGeometry.top).toBeGreaterThanOrEqual(0);
          expect(cueGeometry.right).toBeLessThanOrEqual(cueGeometry.viewportWidth);
          expect(cueGeometry.bottom).toBeLessThanOrEqual(cueGeometry.viewportHeight);
          expect(cueGeometry.width).toBeLessThanOrEqual(250);
          const cueRect = await choiceCue.boundingBox();
          for (const obstacle of await viewerPage.locator(
            ".card-pool-panel--actor-target-select, .public-card-display-journey-copy, .public-card-journey-card, .player-square, .visible-countdown",
          ).all()) {
            if (!await obstacle.isVisible()) continue;
            const obstacleRect = await obstacle.boundingBox();
            if (!cueRect || !obstacleRect) continue;
            const separated = cueRect.x + cueRect.width <= obstacleRect.x || obstacleRect.x + obstacleRect.width <= cueRect.x
              || cueRect.y + cueRect.height <= obstacleRect.y || obstacleRect.y + obstacleRect.height <= cueRect.y;
            expect(separated,
              `${label} viewer ${index} cue avoids ${await obstacle.getAttribute("class")}: ${JSON.stringify({ cue: cueRect, obstacle: obstacleRect, placements: activityPlacementLogs[index].map((values) => values[1]) })}`).toBe(true);
          }
        }
        const display = viewerPage.locator('[data-public-card-display="true"]');
        await expect(display).toHaveCount(1);
        await expect(display).toHaveAttribute("data-public-card-root-event-id", rootEvent.id);
        await expect(display).toHaveAttribute("data-public-card-id", rootCard.id);
        const rootCardRepresentations = viewerPage.locator(
          `[data-public-card-journey-event-id="${rootEvent.id}"][data-public-card-journey-role="root"]`,
        );
        await expect(rootCardRepresentations).toHaveCount(1);
        if (actorPage) {
          await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toBeVisible();
        } else {
          await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
        }
        expect(await viewerPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(scenario.viewport.width);
        if (scenario.reducedMotion) {
          expect(await viewerPage.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
        }
      }

      const choosingScreenshots = await Promise.all(pages.map(async (viewerPage, index) => ({
        index,
        bytes: await viewerPage.screenshot({ animations: "disabled" }),
      })));
      for (const { index, bytes } of choosingScreenshots) {
        await testInfo.attach(`t3-${label}-choosing-view-${index + 1}`, { body: bytes, contentType: "image/png" });
      }

      // Let the actor leave the real picker open while every separate client polls.
      for (let sample = 0; sample < 4; sample += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        for (const [index, viewerPage] of pages.entries()) {
          await expectTargetChoiceCue(viewerPage, { actor: index === 0, sourceName, targetName, action: scenario.effect });
        }
        const sampleViews = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
        for (const view of sampleViews) expect(view.pendingTargetCard).toEqual(pending);
      }

      if (scenario.seats === 8) {
        const reconnectingObserver = pages[1];
        await reconnectingObserver.reload();
        await expect(reconnectingObserver.locator(".game-shell")).toBeVisible();
        await expect(reconnectingObserver.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toBeVisible();
        await expect(reconnectingObserver.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
        const nextPoll = reconnectingObserver.waitForResponse((response) => response.request().method() === "GET"
          && response.url().startsWith(`${API}/api/rooms?`), { timeout: 8_000 });
        await nextPoll;
        await expect(reconnectingObserver.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toBeVisible();

        const switchingViewer = pages[3];
        const switchedIndex = 6;
        await switchingViewer.goto(`${API}/api/health`);
        await switchingViewer.evaluate(({ code, token, name }) => {
          localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
        }, { code: seed.code, token: seed.players[switchedIndex].token, name: seed.players[switchedIndex].name });
        await switchingViewer.goto(`${API}/`);
        await expect(switchingViewer.locator(`.local-player-dock[data-player-anchor="${seed.players[switchedIndex].id}"]`)).toBeVisible();
        await expect(switchingViewer.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toBeVisible();
        expect(await roomView(request, seed, switchedIndex).then((view) => view.pendingTargetCard)).toEqual(pending);
        viewerIndexes[3] = switchedIndex;
      }

      const modalTitle = scenario.kind === "Steal" ? "Steal" : "Burning Bridge";
      const instruction = "Choose one card";
      const dialog = await expectTargetPool(pages[0], modalTitle, instruction, `Confirm ${modalTitle} selection`);
      const populatedZoneCount = [hiddenHand.length > 0, Boolean(equipment), judgement.length > 0].filter(Boolean).length;
      if (populatedZoneCount > 1) {
        if (scenario.zone === "equipment") await dialog.getByRole("tab", { name: "EQUIPMENT 1" }).click();
        if (scenario.zone === "judgement") await dialog.getByRole("tab", { name: "JUDGEMENT 1" }).click();
      } else {
        await expect(dialog.getByRole("tab")).toHaveCount(0);
      }
      const choice = scenario.zone === "hand"
        ? dialog.getByRole("button", { name: "Choose hidden Hand position 1", exact: true })
        : scenario.zone === "equipment"
          ? dialog.getByRole("button", { name: "Equipment: Nio Shield", exact: true })
          : dialog.getByRole("button", { name: "Judgement: Lightning", exact: true });
      await expect(choice).toBeVisible();
      await expect(choice).toBeEnabled();

      // The current real root must remain singular and attributable when the actor confirms promptly.
      const rootRenderer = await pages[0].locator('[data-public-card-display="true"]').getAttribute("data-public-card-renderer-kind");
      expect(rootRenderer).toBe("single-target-journey");
      const rootPhase = await pages[0].locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`).getAttribute("data-public-card-journey-phase");
      expect(["reveal", "move", "parked"]).toContain(rootPhase);
      await tapMobile(pages[0], choice);
      await expect(choice).toHaveAttribute("aria-pressed", "true");
      const use = dialog.getByRole("button", { name: `Confirm ${modalTitle} selection`, exact: true });
      await expect(use).toBeEnabled();
      const submitPromise = pages[0].waitForResponse((response) => {
        if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
        try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
        catch { return false; }
      });
      await tapMobile(pages[0], use);
      const submitted = await submitPromise;
      expect(submitted.ok(), `${label} touch confirmation succeeds`).toBe(true);
      expect(JSON.parse(submitted.request().postData() ?? "{}").targetCardZone).toBe(scenario.zone);

      const settledViewsPromise = Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
      const publicField = scenario.kind === "Steal" ? "stealSettlements" : "dismantleSettlements";
      const affected = scenario.zone === "hand" ? hiddenHand[0]
        : scenario.zone === "equipment" ? equipment.armor : judgement[0];
      const faceIsPublic = scenario.kind === "Dismantle" || scenario.zone !== "hand";
      const outcome = scenario.kind === "Steal" ? "STEAL_RESOLVED" : "DISMANTLE_RESOLVED";
      const cardLabel = faceIsPublic ? scenario.zone === "equipment" ? "Nio Shield" : scenario.zone === "judgement" ? "Lightning" : "Peach" : null;
      const sourceZoneLabel = scenario.zone[0].toUpperCase() + scenario.zone.slice(1);
      const visibleSourceName = scenario.seats === 8 ? "Cao Cao" : sourceName;
      const visibleTargetName = scenario.seats === 8 ? "Simayi" : targetName;
      const expectedCopy = scenario.kind === "Steal"
        ? scenario.zone === "hand"
          ? `${visibleSourceName} took 1 hidden card from ${visibleTargetName} (Hand).`
          : `${visibleSourceName} took ${cardLabel} from ${visibleTargetName} (${sourceZoneLabel}).`
        : `${visibleSourceName} discarded ${cardLabel} from ${visibleTargetName} (${sourceZoneLabel}).`;
      await Promise.all(pages.map(async (viewerPage, index) => {
        const display = viewerPage.locator('[data-public-card-display="true"]');
        await expect(display).toHaveCount(1);
        await expect(display).toHaveAttribute("data-public-card-root-event-id", rootEvent.id);
        await expect(display).toHaveAttribute("data-public-card-settlement-outcome", outcome, { timeout: 15_000 });
        await expect(display).toHaveAttribute("data-public-card-settlement-source-zone", scenario.zone, { timeout: 15_000 });
        await expect(display).toHaveAttribute("data-public-card-settlement-destination-zone", scenario.kind === "Steal" ? "hand" : "discard", { timeout: 15_000 });
        if (scenario.kind === "Steal" && scenario.zone === "hand") {
          await expect(viewerPage.locator('[data-public-card-target-result="true"], .public-target-card-result')).toHaveCount(0);
          expect(await display.innerHTML()).not.toContain(affected.id);
          if (index !== 0) expect(await viewerPage.locator("body").innerHTML()).not.toContain(affected.id);
        }
        const announcement = viewerPage.locator('[data-public-card-announcement="true"]');
        await expect(announcement).toHaveText(expectedCopy);
        const copyGeometry = await announcement.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height, clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight, viewportWidth: innerWidth, viewportHeight: innerHeight };
        });
        expect(copyGeometry.left).toBeGreaterThanOrEqual(0);
        expect(copyGeometry.top).toBeGreaterThanOrEqual(0);
        expect(copyGeometry.right).toBeLessThanOrEqual(copyGeometry.viewportWidth);
        expect(copyGeometry.bottom).toBeLessThanOrEqual(copyGeometry.viewportHeight);
        expect(copyGeometry.scrollWidth).toBeLessThanOrEqual(copyGeometry.clientWidth + 1);
        expect(copyGeometry.scrollHeight).toBeLessThanOrEqual(copyGeometry.clientHeight + 1);
        const screenshot = await viewerPage.screenshot({ animations: "disabled" });
        await testInfo.attach(`t3-${label}-settled-view-${index + 1}`, { body: screenshot, contentType: "image/png" });
        if (scenario.reducedMotion) {
          await new Promise((resolve) => setTimeout(resolve, 750));
          await expect(display).toHaveAttribute("data-public-card-settlement-outcome", outcome);
        }
      }));

      const settledViews = await settledViewsPromise;
      const proofByViewer = settledViews.map((view) => view.presentationV2[publicField].find((entry) => entry.rootEventId === rootEvent.id));
      const proof = proofByViewer[0];
      expect(proof).toMatchObject({ semantics: "PROVEN", rootEventId: rootEvent.id, sourceId: seed.players[0].id, targetId: seed.players[1].id });
      expect(proofByViewer.every((entry) => JSON.stringify(entry) === JSON.stringify(proof))).toBe(true);
      expect(Object.hasOwn(proof, "affectedCardFace")).toBe(faceIsPublic);
      if (faceIsPublic) expect(proof.affectedCardFace).toEqual(affected);
      else expect(JSON.stringify(proof)).not.toContain(affected.id);
      for (const [index, view] of settledViews.entries()) {
        expect(view.pendingTargetCard).toBeNull();
        expect(view.currentAction?.targetCardSelection).toBeUndefined();
        if (scenario.kind === "Steal" && scenario.zone === "hand") {
          if (index === 0) {
            expect(view.privateStealResult).toMatchObject({
              semantics: "PRIVATE_PROVEN",
              eventId: proof.eventId,
              rootEventId: rootEvent.id,
              rootResolutionId: proof.rootResolutionId,
              sourceId: seed.players[0].id,
              targetId: seed.players[1].id,
              sourceZone: "hand",
              card: affected,
            });
          } else {
            expect(view.privateStealResult).toBeNull();
          }
        }
        expect(view.presentationSnapshot[publicField].find((entry) => entry.rootEventId === rootEvent.id)).toEqual(proof);
        expect(view.timeline.filter((event) => event?.id === rootEvent.id)).toHaveLength(1);
        const publicWire = JSON.stringify({ presentationV2: view.presentationV2, presentationSnapshot: view.presentationSnapshot, timeline: view.timeline, log: view.log });
        const hiddenId = hiddenHand[0]?.id;
        if (hiddenId) expect(publicWire.includes(hiddenId)).toBe(scenario.kind === "Dismantle" && scenario.zone === "hand");
        const browserViewerIndex = viewerIndexes.indexOf(index);
        if (hiddenId && scenario.kind === "Steal" && scenario.zone === "hand" && browserViewerIndex >= 0 && index !== 0) {
          expect(await pages[browserViewerIndex].locator("body").innerHTML()).not.toContain(hiddenId);
        }
      }
      await Promise.all(pages.map((viewerPage) => viewerPage.reload()));
      for (const [index, viewerPage] of pages.entries()) {
        await expect(viewerPage.locator(".game-shell")).toBeVisible();
        await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
        const replayed = await roomView(request, seed, viewerIndexes[index]);
        expect(replayed.presentationV2[publicField].find((entry) => entry.rootEventId === rootEvent.id)).toEqual(proof);
      }

      if (scenario.extraRoot) {
        await playCardThroughPage(pages[0], nextRoot.id, targetName);
        const nextRootState = await roomView(request, seed, 0);
        const nextRootEvent = nextRootState.timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === nextRoot.id);
        expect(nextRootEvent).toBeTruthy();
        expect(nextRootEvent.id).not.toBe(rootEvent.id);
        await passEmptyResponses(request, seed);
        for (const viewerPage of pages) {
          await expect(viewerPage.locator('[data-public-card-display="true"]')).toHaveCount(1);
          await expect(viewerPage.locator('[data-public-card-display="true"]')).toHaveAttribute("data-public-card-root-event-id", nextRootEvent.id);
          await expect(viewerPage.locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`)).toHaveCount(0);
        }
        const nextDialog = await expectTargetPool(pages[0], "Burning Bridge", "Choose one card", "Confirm Burning Bridge selection");
        await nextDialog.getByRole("tab", { name: "EQUIPMENT 1" }).click();
        const armorChoice = nextDialog.getByRole("button", { name: "Equipment: Nio Shield", exact: true });
        await expect(armorChoice).toBeEnabled();
        await tapMobile(pages[0], armorChoice);
        const nextUse = nextDialog.getByRole("button", { name: "Confirm Burning Bridge selection", exact: true });
        const nextSubmissionPromise = pages[0].waitForResponse((response) => {
          if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
          try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
          catch { return false; }
        });
        await tapMobile(pages[0], nextUse);
        expect((await nextSubmissionPromise).ok()).toBe(true);
        const nextProofs = await Promise.all(seed.players.map(async (_, index) => {
          const view = await roomView(request, seed, index);
          const entry = view.presentationV2.dismantleSettlements.find((candidate) => candidate.rootEventId === nextRootEvent.id);
          expect(view.timeline.filter((event) => event?.id === nextRootEvent.id)).toHaveLength(1);
          return entry;
        }));
        expect(nextProofs.every((entry) => JSON.stringify(entry) === JSON.stringify(nextProofs[0]))).toBe(true);
        for (const viewerPage of pages) {
          const display = viewerPage.locator('[data-public-card-display="true"]');
          await expect(display).toHaveAttribute("data-public-card-root-event-id", nextRootEvent.id);
          await expect(display).toHaveAttribute("data-public-card-settlement-card-id", equipment.armor.id);
          await expect(viewerPage.locator(
            `[data-public-card-journey-event-id="${nextRootEvent.id}"][data-public-card-journey-role="root"]`,
          )).toHaveCount(1);
        }
      }
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  }
});

test("PUBLIC-INSPECT-REVEAL-01 keeps a committed Steal reveal clear of Inspector and PAC", async ({ browser, request }, testInfo) => {
  test.setTimeout(90_000);
  const steal = card("Steal", "inspect-reveal-real-steal");
  const negation = card("Negation", "inspect-reveal-private-negation", "♣", "K");
  const seed = await seedGame(request, fourPlayers(
    { hand: [steal] },
    { hero: "huang-yueying", hand: [negation] },
  ));
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
  })));
  const [sourcePage, targetPage, inspectorPage] = await Promise.all(contexts.map((context) => context.newPage()));

  try {
    await Promise.all([
      openGame(sourcePage, seed, 0, { width: 390, height: 844 }),
      openGame(targetPage, seed, 1, { width: 390, height: 844 }),
      openGame(inspectorPage, seed, 2, { width: 390, height: 844 }),
    ]);
    await playCardThroughPage(sourcePage, steal.id, "TARGET");
    const responseView = await roomView(request, seed, 1);
    expect(responseView.currentAction).toMatchObject({ kind: "response", actorId: seed.players[1].id });
    const windowId = responseView.currentAction.negationWindowId;
    expect(windowId).toBeTruthy();
    const held = await request.post(`${API}/__test/negation-window-clock`, { data: { code: seed.code, windowId, mode: "hold" } });
    expect(await held.json()).toEqual({ adjusted: true });
    await expect(targetPage.getByRole("button", { name: /Pass/i })).toBeEnabled();
    await expect(targetPage.locator(".console-guidance")).toContainText(/Negation|Pass/);
    await expect(inspectorPage.locator(".console-guidance .decision-status strong")).toHaveText("No Negation available. Pass.");
    await expect(inspectorPage.getByRole("button", { name: "Pass", exact: true })).toBeEnabled();

    const rootEvent = responseView.timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === steal.id);
    expect(rootEvent).toBeTruthy();
    await expectRootJourneyReveal(inspectorPage, {
      eventId: rootEvent.id,
      cardId: steal.id,
      actorId: seed.players[0].id,
    });
    const inspectTrigger = inspectorPage.locator(`.opponent-player-card[data-player-anchor="${seed.players[1].id}"] .opponent-hero-target`);
    await tapMobile(inspectorPage, inspectTrigger);
    const inspection = inspectorPage.locator(`.opponent-inspection-panel[data-inspect-player-id="${seed.players[1].id}"]`);
    await expect(inspection).toHaveCount(1);
    const geometry = await inspectorPage.evaluate(({ eventId }) => {
      const table = document.querySelector(".play-table");
      const card = document.querySelector(`[data-public-card-journey-event-id="${eventId}"][data-public-card-journey-role="root"]`);
      const inspector = document.querySelector(".opponent-inspection-floating-shell");
      const layer = document.querySelector(".opponent-inspection-layer");
      const pac = table?.querySelector(".public-activity-chip");
      const rect = (element) => {
        if (!element) return null;
        const value = element.getBoundingClientRect();
        return { left: value.left, top: value.top, right: value.right, bottom: value.bottom, width: value.width, height: value.height };
      };
      const overlaps = (first, second) => Boolean(first && second
        && first.left < second.right && second.left < first.right
        && first.top < second.bottom && second.top < first.bottom);
      const cardRect = rect(card);
      const inspectorRect = rect(inspector);
      const pacRect = rect(pac);
      const tableRect = rect(table);
      const seats = [...document.querySelectorAll(".opponent-player-card")].map(rect).filter(Boolean);
      const countdown = rect(document.querySelector(".visible-countdown"));
      const stageSystemCluster = rect(document.querySelector(".stage-system-cluster"));
      const localDock = rect(document.querySelector(".local-player-dock"));
      const localHand = rect(document.querySelector(".local-hand-rail"));
      const protectedRects = [...seats, countdown, stageSystemCluster, localDock, localHand]
        .filter((value) => value && value.width > 0 && value.height > 0);
      const topSeatBottom = Math.max(...seats.map((value) => value.bottom));
      const viewport = window.visualViewport;
      const safeTop = Math.max(tableRect.top + 8, topSeatBottom + 8, viewport?.offsetTop ?? 0);
      const safeBottom = Math.min(tableRect.bottom - 8, pacRect?.top ? pacRect.top - 8 : tableRect.bottom - 8,
        (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - 8);
      const currentRevealCount = document.querySelectorAll('.public-card-journey-card[data-public-card-journey-phase="reveal"]').length;
      return {
        phase: card?.getAttribute("data-public-card-journey-phase"),
        revealCount: currentRevealCount,
        card: cardRect,
        table: tableRect,
        pac: pacRect,
        inspector: inspectorRect,
        seats,
        countdown,
        stageSystemCluster,
        localDock,
        localHand,
        inspectorVisible: Boolean(inspector && getComputedStyle(inspector).visibility !== "hidden" && getComputedStyle(inspector).display !== "none"),
        inspectorSuspended: layer?.getAttribute("data-public-reveal-suspended") === "true",
        inspectorAriaHidden: layer?.getAttribute("aria-hidden") === "true",
        inspectorInert: layer?.inert === true,
        cardOverlapsPac: overlaps(cardRect, pacRect),
        cardOverlapsInspector: overlaps(cardRect, inspectorRect),
        cardOverlapsProtected: protectedRects.some((value) => overlaps(cardRect, value)),
        cardCenterXError: cardRect && tableRect ? Math.abs((cardRect.left + cardRect.right) / 2 - (tableRect.left + tableRect.right) / 2) : null,
        cardWithinSafeVerticalLane: Boolean(cardRect && cardRect.top >= safeTop && cardRect.bottom <= safeBottom),
      };
    }, { eventId: rootEvent.id });
    await testInfo.attach("public-inspect-reveal-390x844-geometry.json", {
      body: JSON.stringify(geometry, null, 2), contentType: "application/json",
    });
    console.log("PUBLIC-INSPECT-REVEAL-01 measured mobile geometry", geometry);
    expect(geometry.phase, JSON.stringify(geometry)).toBe("reveal");
    expect(geometry.revealCount, JSON.stringify(geometry)).toBe(1);
    expect(geometry.card?.width, JSON.stringify(geometry)).toBeGreaterThanOrEqual(85);
    expect(geometry.card?.height, JSON.stringify(geometry)).toBeGreaterThanOrEqual(125);
    expect(geometry.cardCenterXError, JSON.stringify(geometry)).toBeLessThanOrEqual(8);
    expect(geometry.cardWithinSafeVerticalLane, JSON.stringify(geometry)).toBe(true);
    expect(geometry.cardOverlapsPac, JSON.stringify(geometry)).toBe(false);
    expect(!geometry.inspectorVisible || !geometry.cardOverlapsInspector, JSON.stringify(geometry)).toBe(true);
    if (geometry.cardOverlapsInspector) {
      expect(geometry.inspectorSuspended, JSON.stringify(geometry)).toBe(true);
      expect(geometry.inspectorAriaHidden, JSON.stringify(geometry)).toBe(true);
      expect(geometry.inspectorInert, JSON.stringify(geometry)).toBe(true);
    }
    expect(geometry.cardOverlapsProtected, JSON.stringify(geometry)).toBe(false);

    const passSubmission = inspectorPage.waitForResponse((response) => response.url() === `${API}/api/rooms`
      && response.request().method() === "POST"
      && response.request().postDataJSON()?.action === "decline_response");
    await inspectorPage.getByRole("button", { name: "Pass", exact: true }).click();
    expect((await passSubmission).ok()).toBe(true);

    const revealStartedAt = await inspectorPage.locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`).getAttribute("data-public-card-journey-reveal-started-at");
    await expect(inspectorPage.locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`)).toHaveAttribute("data-public-card-journey-phase", "parked", { timeout: 12_000 });
    await expect(inspection).toBeVisible();
    await expect(inspectorPage.locator(".opponent-inspection-layer")).not.toHaveAttribute("aria-hidden", "true");
    expect(await inspectorPage.locator(".opponent-inspection-layer").evaluate((element) => element.inert)).toBe(false);
    await expect(inspectorPage.locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`)).toHaveAttribute("data-public-card-journey-reveal-started-at", revealStartedAt);
    expect(await inspectorPage.locator(`[data-public-card-journey-event-id="${rootEvent.id}"]`).count()).toBe(1);
    expect(JSON.stringify(await roomView(request, seed, 2).then((view) => view))).not.toContain(negation.id);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("T3 counter-Negation keeps Steal private until the restored root opens its shared picker", async ({ browser, request }, testInfo) => {
  test.setTimeout(150_000);
  const steal = card("Steal", "t3-counter-steal-root");
  const actorNegation = card("Negation", "t3-counter-steal-counter");
  const targetNegation = card("Negation", "t3-counter-steal-first-negation");
  const hidden = card("Peach", "t3-counter-steal-hidden", "♥", "4");
  const seed = await seedGame(request, fourPlayers(
    { hand: [steal, actorNegation] },
    { hand: [targetNegation, hidden] },
  ));
  const contexts = await Promise.all(seed.players.map(() => browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3,
  })));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));

  async function commitNegationAndPassWindow(winnerIndex, negationCardId) {
    const opened = await roomView(request, seed, winnerIndex);
    const windowId = opened.currentAction?.negationWindowId;
    expect(windowId).toBeTruthy();
    const held = await request.post(`${API}/__test/negation-window-clock`, { data: { code: seed.code, windowId, mode: "hold" } });
    expect(await held.json()).toEqual({ adjusted: true });
    await act(request, seed, winnerIndex, "respond", { providerId: "negation_card", cardId: negationCardId });
    for (const [index, player] of seed.players.entries()) {
      if (index === winnerIndex) continue;
      const passed = await request.post(`${API}/api/rooms`, { data: { action: "decline_response", code: seed.code, token: player.token, context: { windowId } } });
      expect(passed.ok(), `${player.name} passes Negation window ${windowId}`).toBe(true);
    }
    return roomView(request, seed, winnerIndex);
  }

  try {
    await Promise.all(pages.map((viewerPage, index) => openGame(viewerPage, seed, index, { width: 390, height: 844 })));
    await playCardThroughPage(pages[0], steal.id, "TARGET");
    let states = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
    const rootEvent = states[0].timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === steal.id);
    expect(rootEvent).toBeTruthy();
    expect(states[0].pendingTargetCard).toBeNull();
    for (const state of states) expect(state.pendingTargetCard).toBeNull();
    const initialRevealStates = await Promise.all(pages.map((page) => expectRootJourneyReveal(page, {
      eventId: rootEvent.id,
      cardId: steal.id,
      actorId: seed.players[0].id,
    })));
    for (const viewerPage of pages) {
      await expect(viewerPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toHaveCount(0);
      await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
    }

    await commitNegationAndPassWindow(1, targetNegation.id);
    states = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
    expect(states[0].pendingNegation).toBeTruthy();
    expect(states[0].pendingNegation.responseTarget).toContain("Negation");
    for (const state of states) expect(state.pendingTargetCard).toBeNull();
    const targetNegationEvent = states[0].timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === targetNegation.id);
    expect(targetNegationEvent).toBeTruthy();
    await Promise.all(pages.map((page) => expectNegationJourneyCardParkedByAuthor(page, {
      eventId: targetNegationEvent.id,
      cardId: targetNegation.id,
      actorId: seed.players[1].id,
      ordinal: 2,
    })));
    for (const viewerPage of pages) {
      await expect(viewerPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toHaveCount(0);
      await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
    }

    await commitNegationAndPassWindow(0, actorNegation.id);
    const counterViews = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
    const actorNegationEvent = counterViews[0].timeline.find((event) => event?.type === "card" && event.action === "play" && event.card?.id === actorNegation.id);
    expect(actorNegationEvent).toBeTruthy();
    for (const page of pages) {
      const counter = page.locator(`[data-public-card-journey-event-id="${actorNegationEvent.id}"]`);
      await expect(counter).toHaveCount(1);
      await expect(counter).toHaveAttribute("data-public-card-journey-card-id", actorNegation.id);
      await expect(counter).toHaveAttribute("data-public-card-journey-actor-id", seed.players[0].id);
      await expect(counter).toHaveAttribute("data-public-card-journey-ordinal", "3");
    }
    await passEmptyResponses(request, seed);
    states = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
    const pending = states[0].pendingTargetCard;
    expect(pending).toMatchObject({ kind: "target_card", cardKind: "Steal", sourceId: seed.players[0].id, targetId: seed.players[1].id });
    expect(states[0].presentationSnapshot.rootAction?.rootEventId).toBe(rootEvent.id);
    for (const state of states) expect(state.pendingTargetCard).toEqual(pending);
    for (const [index, viewerPage] of pages.entries()) {
      const parked = await expectRootJourneyParkedByAuthor(viewerPage, {
        eventId: rootEvent.id,
        cardId: steal.id,
        actorId: seed.players[0].id,
        revealStartedAt: initialRevealStates[index].revealStartedAt,
      });
      expect(parked.geometry.authorAnchor).toBe(seed.players[0].id);
    }
    for (const [index, viewerPage] of pages.entries()) {
      await expectTargetChoiceCue(viewerPage, { actor: index === 0, action: "Steal" });
      await expect(viewerPage.locator('[data-public-card-display="true"]')).toHaveAttribute("data-public-card-root-event-id", rootEvent.id);
      if (index === 0) await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toBeVisible();
      else await expect(viewerPage.locator(".card-pool-panel--actor-target-select")).toHaveCount(0);
      if (index !== 0) expect(JSON.stringify(states[index].presentationSnapshot)).not.toContain(hidden.id);
    }
    const dialog = await expectTargetPool(pages[0], "Steal", "Choose one card", "Confirm Steal selection");
    const hiddenChoice = dialog.getByRole("button", { name: "Choose hidden Hand position 1", exact: true });
    await expect(hiddenChoice, "the legal target-card choice stays touchable after counter-Negation restores Steal").toBeEnabled();
    await tapMobile(pages[0], hiddenChoice);
    const use = dialog.getByRole("button", { name: "Confirm Steal selection", exact: true });
    await expect(hiddenChoice).toHaveAttribute("aria-pressed", "true");
    await expect(use, "the actor can submit the selected legal target-card choice").toBeEnabled();
    const submissionPromise = pages[0].waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
      catch { return false; }
    });
    await tapMobile(pages[0], use);
    expect((await submissionPromise).ok()).toBe(true);
    states = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
    for (const state of states) {
      expect(state.pendingTargetCard).toBeNull();
      expect(JSON.stringify(state.presentationSnapshot.stealSettlements)).not.toContain(hidden.id);
      expect(state.presentationSnapshot.stealSettlements[0].rootEventId).toBe(rootEvent.id);
    }
    for (const [index, viewerPage] of pages.entries()) {
      await expect(viewerPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toHaveCount(0);
      const display = viewerPage.locator('[data-public-card-display="true"]');
      await expect(display).toHaveAttribute("data-public-card-root-event-id", rootEvent.id);
      if (index > 0) expect(await viewerPage.locator("body").innerHTML()).not.toContain(hidden.id);
    }
    const screenshots = await Promise.all(pages.map((viewerPage) => viewerPage.screenshot({ animations: "disabled" })));
    for (const [index, screenshot] of screenshots.entries()) await testInfo.attach(`t3-counter-negation-view-${index + 1}-390x844`, { body: screenshot, contentType: "image/png" });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

for (const kind of ["Steal", "Dismantle"]) {
  test(`Negated ${kind} never publishes the target-card choice cue to mobile viewers`, async ({ browser, request }, testInfo) => {
    test.setTimeout(90_000);
    const material = card(kind, `four-view-negated-${kind.toLowerCase()}-material`);
    const negation = card("Negation", `four-view-negated-${kind.toLowerCase()}-negation`);
    const seed = await seedGame(request, fourPlayers({ hand: [material] }, { hand: [negation] }));
    const contexts = await Promise.all(seed.players.map(() => browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
    })));
    const pages = await Promise.all(contexts.map((context) => context.newPage()));

    try {
      await Promise.all(pages.map((viewerPage, index) => openGame(viewerPage, seed, index, { width: 390, height: 844 })));
      await playCardThroughPage(pages[0], material.id, "TARGET");
      const responseViews = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
      expect(responseViews[0].pendingNegation).toBeTruthy();
      for (const view of responseViews) expect(view.pendingTargetCard).toBeNull();
      for (const viewerPage of pages) {
        await expect(viewerPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toHaveCount(0);
      }

      const targetView = await roomView(request, seed, 1);
      expect(targetView.currentAction.legalActions).toContain("respond");
      await act(request, seed, 1, "respond", { providerId: "negation_card", cardId: negation.id });
      await passEmptyResponses(request, seed);

      const negatedViews = await Promise.all(seed.players.map((_, index) => roomView(request, seed, index)));
      for (const view of negatedViews) {
        expect(view.pendingNegation).toBeNull();
        expect(view.pendingTargetCard).toBeNull();
        const settlements = kind === "Steal"
          ? view.presentationSnapshot.stealSettlements
          : view.presentationSnapshot.dismantleSettlements;
        expect(settlements).toEqual([], "a Negated root must not publish a successful target-card movement");
      }
      for (const viewerPage of pages) {
        await expect(viewerPage.locator('.public-activity-chip[data-public-activity-kind="target-card-choice"]')).toHaveCount(0, { timeout: 15_000 });
        const announcements = (await viewerPage.locator('[data-public-card-announcement="true"]').allTextContents()).join(" ");
        expect(announcements).not.toMatch(/\b(?:took|discarded)\b/i, "Negated roots must not announce a successful target-card movement");
      }

      for (const [index, viewerPage] of pages.entries()) {
        const path = testInfo.outputPath(`${kind.toLowerCase()}-negated-no-choice-view-${index + 1}-390x844.png`);
        await viewerPage.screenshot({ path, animations: "disabled" });
        await testInfo.attach(`${kind.toLowerCase()}-negated-no-choice-view-${index + 1}-390x844`, { path, contentType: "image/png" });
      }
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
}

test("real Sima Yi Retaliation is compact, deselectable, private, and actor-only at 390x700", async ({ browser, request }, testInfo) => {
  test.setTimeout(90_000);
  const attack = card("Attack", "real-retaliation-attack");
  const hidden = [
    card("Peach", "real-retaliation-hidden-a"),
    card("Dodge", "real-retaliation-hidden-b", "♣", "J"),
    card("Attack", "real-retaliation-hidden-c"),
    card("Steal", "real-retaliation-hidden-d"),
    card("Dismantle", "real-retaliation-hidden-e"),
  ];
  const seed = await seedGame(request, fourPlayers(
    { hand: [attack, ...hidden] },
    { hero: "simayi", hand: [card("Peach", "real-retaliation-target-peach")] },
  ));
  const actorContext = await browser.newContext({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const observerContext = await browser.newContext({ viewport: { width: 440, height: 766 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const formerOwnerContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  try {
    const actorPage = await actorContext.newPage();
    await openGame(actorPage, seed, 1, { width: 390, height: 700 });
    await act(request, seed, 0, "play_card", { cardId: attack.id, targetId: seed.players[1].id });
    await act(request, seed, 1, "decline_response");

    const reaction = await roomView(request, seed, 1);
    const option = reaction.currentAction.triggerOptions.find((entry) => entry.effectId === "sima_yi_fankui");
    expect(reaction.currentAction.kind).toBe("trigger");
    expect(reaction.currentAction.legalActions).toEqual(expect.arrayContaining(["trigger", "decline_trigger"]));
    expect(option?.selection).toMatchObject({ type: "target_cards", targetId: seed.players[0].id, min: 1, max: 1, eligibleKeys: ["hand:0", "hand:1", "hand:2", "hand:3", "hand:4"] });
    for (const hiddenCard of hidden) expect(JSON.stringify(reaction.currentAction)).not.toContain(hiddenCard.id);

    const observerPage = await observerContext.newPage();
    await openGame(observerPage, seed, 2, { width: 440, height: 766 });
    const observerView = await roomView(request, seed, 2);
    expect(observerView.isMyAction).toBe(false);
    expect(observerView.currentAction?.actorId).toBe(seed.players[1].id);
    expect(JSON.stringify(observerView)).not.toContain(hidden[0].id);
    expect(JSON.stringify(observerView)).not.toContain(hidden[1].id);
    await expect(observerPage.locator(".target-card-picker-panel")).toHaveCount(0);

    const skill = actorPage.getByRole("button", { name: "Retaliation", exact: true });
    const dock = actorPage.locator(`.local-player-dock[data-player-anchor="${seed.players[1].id}"]`);
    const duplicate = dock.locator('[data-action-extras="true"]').getByRole("button", { name: /Retaliation/ });
    await expect(skill).toBeEnabled({ timeout: 15_000 });
    await expect(duplicate).toHaveCount(0);
    await tapMobile(actorPage, skill);
    await expect(skill).toHaveAttribute("aria-pressed", "true");
    const dialog = await expectTargetPool(actorPage, "RETALIATION", "Choose 1 card to obtain", "Confirm Retaliation selection", { mergeOnMobile: false, accessibleName: "Retaliation target card selection" });
    await expect(actorPage.locator(".card-pool-target-stage")).toHaveAttribute("data-retaliation-pool", "true");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    const skip = dialog.getByRole("button", { name: "Skip Retaliation", exact: true });
    const confirm = dialog.getByRole("button", { name: "Confirm Retaliation selection", exact: true });
    await expect(skip).toBeEnabled();
    await expect(confirm).toBeDisabled();
    const handRail = dialog.locator(".card-pool-panel__target-public-backs");
    await expect(handRail).toHaveAttribute("data-hand-scrollable", "true");
    const lastHiddenCard = dialog.getByRole("button", { name: "Choose hidden Hand position 5", exact: true });
    const handOverflow = await handRail.evaluate((element) => element.scrollWidth > element.clientWidth + 1);
    const scrollCue = dialog.locator(".card-pool-panel__scroll-hint");
    await expect(dialog.getByRole("button", { name: /^Choose hidden Hand position [1-5]$/ })).toHaveCount(5);
    if (handOverflow) {
      await expect(scrollCue).toBeVisible();
      await handRail.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
    } else {
      await expect(scrollCue).toHaveCount(0);
    }
    const lastCardReachability = await handRail.evaluate((row) => {
      const card = row.querySelector('[aria-label="Choose hidden Hand position 5"]');
      if (!card) return null;
      const rowBox = row.getBoundingClientRect();
      const cardBox = card.getBoundingClientRect();
      return {
        left: cardBox.left >= rowBox.left - 1,
        right: cardBox.right <= rowBox.right + 1,
        inViewport: cardBox.left >= 0 && cardBox.right <= innerWidth && cardBox.top >= 0 && cardBox.bottom <= innerHeight,
      };
    });
    expect(lastCardReachability).toEqual({ left: true, right: true, inViewport: true });
    await expect(lastHiddenCard).not.toContainText(/Peach|Dodge|real-retaliation/);
    const actionRects = await Promise.all([skip, confirm].map((button) => button.evaluate((element) => {
      const { x, y, right, bottom } = element.getBoundingClientRect();
      return { x, y, right, bottom };
    })));
    expect(Math.abs(actionRects[0].y - actionRects[1].y)).toBeLessThan(2);
    expect(actionRects[0].right).toBeLessThan(actionRects[1].x + 2);
    expect(actionRects.every(({ bottom }) => bottom <= 700)).toBe(true);

    const hiddenPosition = dialog.getByRole("button", { name: "Choose hidden Hand position 2" });
    await expect(hiddenPosition).not.toContainText(/Peach|Dodge|real-retaliation/);
    await tapMobile(actorPage, hiddenPosition);
    await expect(hiddenPosition).toHaveAttribute("aria-pressed", "true");
    await expect(confirm).toBeEnabled();
    await tapMobile(actorPage, hiddenPosition);
    await expect(hiddenPosition).toHaveAttribute("aria-pressed", "false");
    await expect(confirm).toBeDisabled();
    await tapMobile(actorPage, hiddenPosition);
    await expect(hiddenPosition).toHaveAttribute("aria-pressed", "true");
    await actorPage.screenshot({ path: testInfo.outputPath("bcp3-retaliation-390x700.png") });

    const actionPosts = [];
    actorPage.on("request", (requestEvent) => {
      if (requestEvent.url() !== `${API}/api/rooms` || requestEvent.method() !== "POST") return;
      try { actionPosts.push(JSON.parse(requestEvent.postData() ?? "{}")); } catch { /* Non-JSON form request. */ }
    });
    const beforeInspection = await roomView(request, seed, 1);
    const inspectionOpener = actorPage.locator(`[data-player-anchor="${seed.players[0].id}"] .opponent-hero-target`);
    await tapMobile(actorPage, inspectionOpener);
    const inspection = actorPage.locator(`.opponent-inspection-panel[data-inspect-player-id="${seed.players[0].id}"]`);
    await expect(inspection).toBeVisible();
    await tapMobile(actorPage, inspectionOpener);
    await expect(inspection).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(hiddenPosition).toHaveAttribute("aria-pressed", "true");
    expect((await roomView(request, seed, 1)).actionRevision).toBe(beforeInspection.actionRevision);

    await tapMobile(actorPage, actorPage.getByTestId("hand-card-inspection-action").first());
    const cardDetailsAction = actorPage.getByTestId("hand-card-details-action").first();
    await expect(cardDetailsAction).toBeVisible();
    await tapMobile(actorPage, cardDetailsAction);
    const privateCardDetails = actorPage.locator('.card-details-panel[data-card-details-context="private-hand"]');
    await expect(privateCardDetails).toBeVisible();
    await tapMobile(actorPage, actorPage.getByRole("button", { name: "Close card details" }));
    await expect(privateCardDetails).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(hiddenPosition).toHaveAttribute("aria-pressed", "true");
    expect((await roomView(request, seed, 1)).actionRevision).toBe(beforeInspection.actionRevision);
    expect(actionPosts).toEqual([]);

    const submitPromise = actorPage.waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try {
        const body = JSON.parse(response.request().postData() ?? "{}");
        return body.action === "trigger" && body.providerId === "sima_yi_fankui";
      } catch { return false; }
    });
    await tapMobile(actorPage, confirm);
    const submitted = await submitPromise;
    expect(submitted.ok()).toBe(true);
    expect(JSON.parse(submitted.request().postData() ?? "{}")).toMatchObject({
      action: "trigger", providerId: "sima_yi_fankui", cardKeys: ["hand:1"],
    });
    await expect(dialog).toHaveCount(0);
    expect(actionPosts).toHaveLength(1);
    expect(actionPosts[0]).toMatchObject({ action: "trigger", providerId: "sima_yi_fankui", cardKeys: ["hand:1"] });
    await expect(duplicate).toHaveCount(0);
    await expect.poll(async () => (await roomView(request, seed, 1)).myHand.map((held) => held.id)).toContain(hidden[1].id);

    const committedRoom = await submitted.json();
    const acquisitionEvent = committedRoom.room.timeline.find((event) => event.publicCardAcquisitionSettlement?.acquisitionKind === "RETALIATION");
    expect(acquisitionEvent, "the committed public result retains the real Retaliation event").toBeTruthy();
    const settlementId = acquisitionEvent.id;
    const rootEventId = acquisitionEvent.publicCardAcquisitionSettlement.rootEventId;
    const actorResult = actorPage.locator(`.public-result-card[data-public-result-event-id="${settlementId}"]`);
    const actorH4 = actorPage.locator(`[data-public-h4-event-id="${settlementId}"]`);
    await expect(actorResult).toHaveAttribute("data-public-result-layout", "placed", { timeout: 15_000 });
    await expect(actorResult).toHaveAttribute("data-public-result-face", "private");
    await expect(actorResult).toHaveAttribute("data-public-result-card-id", hidden[1].id);
    await expect(actorH4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE");
    await expect(actorH4).toContainText("Retaliation");
    await expect(actorH4).toContainText("J♣ Dodge");
    await expect(actorH4).not.toContainText("played Steal");
    await expect(actorPage.locator(`.public-card-display[data-public-card-root-event-id="${rootEventId}"][data-public-card-kind="Steal"]`)).toHaveCount(0);

    const formerOwnerPage = await formerOwnerContext.newPage();
    await openGame(formerOwnerPage, seed, 0, { width: 390, height: 844 });
    const formerOwnerResult = formerOwnerPage.locator(`.public-result-card[data-public-result-event-id="${settlementId}"]`);
    const formerOwnerH4 = formerOwnerPage.locator(`[data-public-h4-event-id="${settlementId}"]`);
    await expect(formerOwnerResult).toHaveAttribute("data-public-result-face", "private", { timeout: 15_000 });
    await expect(formerOwnerResult).toHaveAttribute("data-public-result-card-id", hidden[1].id);
    await expect(formerOwnerH4).toContainText("J♣ Dodge");

    const observerResult = observerPage.locator(`.public-result-card[data-public-result-event-id="${settlementId}"]`);
    const observerH4 = observerPage.locator(`[data-public-h4-event-id="${settlementId}"]`);
    await expect(observerResult).toHaveAttribute("data-public-result-face", "anonymous-back", { timeout: 15_000 });
    await expect(observerResult).not.toHaveAttribute("data-public-result-card-id", hidden[1].id);
    await expect(observerH4).toContainText("a Hand card");
    await expect(observerH4).not.toContainText("J♣ Dodge");
    await expect(observerH4).not.toContainText("played Steal");
    const observerSettlement = (await roomView(request, seed, 2)).presentationSnapshot.cardAcquisitionSettlements
      .find((entry) => entry.eventId === settlementId);
    expect(observerSettlement).toMatchObject({ acquisitionKind: "RETALIATION", sourceZone: "hand", outcome: "RETALIATION_RESOLVED" });
    expect(observerSettlement.affectedCardFace).toBeUndefined();
    expect(JSON.stringify(await roomView(request, seed, 2))).not.toContain(hidden[1].id);
  } finally {
    await actorContext.close();
    await observerContext.close();
    await formerOwnerContext.close();
  }
});

test("Retaliation Skip is a distinct authorized server action at 440x766", async ({ browser, request }, testInfo) => {
  test.setTimeout(90_000);
  const attack = card("Attack", "retaliation-skip-attack");
  const hidden = card("Dodge", "retaliation-skip-hidden");
  const seed = await seedGame(request, fourPlayers(
    { hand: [attack, hidden] },
    { hero: "simayi", hand: [card("Peach", "retaliation-skip-target-peach")] },
  ));
  const context = await browser.newContext({ viewport: { width: 440, height: 766 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  try {
    const page = await context.newPage();
    await openGame(page, seed, 1, { width: 440, height: 766 });
    await act(request, seed, 0, "play_card", { cardId: attack.id, targetId: seed.players[1].id });
    await act(request, seed, 1, "decline_response");
    const actorView = await roomView(request, seed, 1);
    expect(actorView.currentAction.legalActions).toContain("decline_trigger");

    const skill = page.getByRole("button", { name: "Retaliation", exact: true });
    await expect(skill).toBeEnabled({ timeout: 15_000 });
    await tapMobile(page, skill);
    const dialog = page.locator('.card-pool-target-stage[data-retaliation-pool="true"] .card-pool-panel--actor-target-select');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName("Retaliation target card selection");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    const confirm = dialog.getByRole("button", { name: "Confirm Retaliation selection", exact: true });
    await expect(confirm).toBeDisabled();
    const skip = dialog.getByRole("button", { name: "Skip", exact: true });
    await expect(skip).toBeEnabled();
    const actionStyles = await Promise.all([skip, confirm].map((button) => button.evaluate((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        lineHeight: style.lineHeight,
        letterSpacing: style.letterSpacing,
        textTransform: style.textTransform,
        display: style.display,
        alignItems: style.alignItems,
        justifyContent: style.justifyContent,
        height: rect.height,
        width: rect.width,
        x: rect.x,
        y: rect.y,
        right: rect.right,
        bottom: rect.bottom,
        backgroundColor: style.backgroundColor,
        borderRadius: style.borderRadius,
        borderWidth: style.borderWidth,
      };
    })));
    const [skipStyle, confirmStyle] = actionStyles;
    for (const property of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "textTransform", "display", "alignItems", "justifyContent", "height", "width", "borderRadius", "borderWidth"]) {
      expect(skipStyle[property], `${property} matches the Confirm action`).toBe(confirmStyle[property]);
    }
    expect(skipStyle.height).toBe(44);
    expect(skipStyle.width).toBeGreaterThanOrEqual(88);
    expect(skipStyle.width).toBeLessThanOrEqual(104);
    expect(skipStyle.fontSize).toBe("10px");
    expect(skipStyle.backgroundColor).toBe("rgb(139, 48, 42)");
    expect(confirmStyle.backgroundColor).toBe("rgb(190, 155, 83)");
    await expect(skip).toHaveText("Skip");
    await expect(confirm).toHaveText("Confirm");
    const footerItems = await dialog.locator(".card-pool-panel__footer > *").evaluateAll((items) => items.map((element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.x, right: rect.right, top: rect.top, bottom: rect.bottom };
    }));
    expect(footerItems).toHaveLength(2);
    expect(footerItems.every((rect) => rect.x >= 0 && rect.right <= 440 && rect.bottom <= 766)).toBe(true);
    expect(footerItems[0].right).toBeLessThanOrEqual(footerItems[1].x + 2);
    const rects = await Promise.all([skip, confirm].map((button) => button.evaluate((element) => {
      const { x, y, right, bottom } = element.getBoundingClientRect();
      return { x, y, right, bottom };
    })));
    expect(Math.abs(rects[0].y - rects[1].y)).toBeLessThan(2);
    expect(rects.every(({ bottom }) => bottom <= 766)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("bcp3-retaliation-440x766-skip.png") });

    const actionPosts = [];
    page.on("request", (requestEvent) => {
      if (requestEvent.url() !== `${API}/api/rooms` || requestEvent.method() !== "POST") return;
      try { actionPosts.push(JSON.parse(requestEvent.postData() ?? "{}")); } catch { /* Non-JSON form request. */ }
    });
    const skipPromise = page.waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "decline_trigger"; }
      catch { return false; }
    });
    await tapMobile(page, skip);
    const skipped = await skipPromise;
    expect(skipped.ok()).toBe(true);
    expect(JSON.parse(skipped.request().postData() ?? "{}").action).toBe("decline_trigger");
    await expect(dialog).toHaveCount(0);
    expect(actionPosts).toHaveLength(1);
    expect(actionPosts[0].action).toBe("decline_trigger");
    expect(actionPosts.some((body) => body.action === "trigger")).toBe(false);
    expect((await roomView(request, seed, 1)).myHand.map((held) => held.id)).not.toContain(hidden.id);
  } finally {
    await context.close();
  }
});

for (const weapon of ["FrostSword", "KirinBow"]) {
  test(`real ${weapon} Attack reaction reaches and submits through its shared target pool`, async ({ browser, page, request }) => {
    const attack = card("Attack", `real-${weapon.toLowerCase()}-attack`, weapon === "KirinBow" ? "♥" : "♠");
    const mounts = weapon === "KirinBow"
      ? { offensiveHorse: card("FerganaSteed", "real-kirin-offensive-mount"), defensiveHorse: card("Shadowrunner", "real-kirin-defensive-mount") }
      : { offensiveHorse: card("FerganaSteed", "real-frost-public-mount") };
    const targetHand = weapon === "FrostSword"
      ? [card("Peach", "real-frost-hidden-a"), card("Dodge", "real-frost-hidden-b")]
      : [card("Peach", "real-kirin-hidden")];
    const targetEquipment = weapon === "KirinBow"
      ? { ...mounts, armor: card("NioShield", "real-kirin-unrelated-armor") }
      : mounts;
    const seed = await seedGame(request, fourPlayers(
      { hand: [attack], equipment: { weapon: card(weapon, `real-${weapon.toLowerCase()}-weapon`) } },
      { hand: targetHand, equipment: targetEquipment },
    ));
    if (weapon === "KirinBow") await page.setViewportSize({ width: 390, height: 844 });
    await openGame(page, seed);
    const materialOwnerPage = weapon === "KirinBow"
      ? await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })
      : null;
    if (materialOwnerPage) await openGame(materialOwnerPage, seed, 1, { width: 390, height: 844 });
    await playCardThroughPage(page, attack.id, "TARGET");
    await act(request, seed, 1, "decline_response");

    const current = await roomView(request, seed, 0);
    const expectedProvider = weapon === "FrostSword" ? "frost_sword_damage_about_to_apply" : "kirin_bow_damage_about_to_apply";
    const option = current.currentAction.triggerOptions.find((entry) => entry.effectId === expectedProvider);
    expect(current.currentAction.kind).toBe("trigger");
    expect(option?.selection?.type).toBe("target_cards");
    expect(option.selection.targetId).toBe(seed.players[1].id);
    expect(option.selection.eligibleKeys).toHaveLength(weapon === "FrostSword" ? 3 : 2);

    if (weapon === "FrostSword") {
      const stage = page.locator('.card-pool-target-stage[data-trigger-target-pool="true"]');
      const dialog = stage.locator('.card-pool-panel--actor-target-select[aria-label="Frost Sword target card selection"]');
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      await expect(stage).toHaveAttribute("data-target-card-pool-layout", "central");
      await expect(stage).toHaveAttribute("data-target-card-pool-ready", "true");
      await expect(dialog.locator(".card-pool-panel__title")).toHaveText("FROST SWORD");
      await expect(dialog.locator(".card-pool-panel__instruction")).toHaveText("Choose 2 cards to discard");
      const skip = dialog.getByRole("button", { name: "Skip Frost Sword" });
      if (current.currentAction.legalActions.includes("decline_trigger")) await expect(skip).toBeVisible();
      else await expect(skip).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: /Cancel|Clear selection|Back/ })).toHaveCount(0);
      const positions = dialog.locator('[data-target-card-public-zone="hand"] .card-pool-panel__target-select');
      await expect(positions).toHaveCount(2);
      await positions.nth(0).click();
      await dialog.getByRole("tab", { name: "Equipment (1)" }).click();
      const equipment = dialog.locator('[data-target-card-public-zone="equipment"] .card-pool-panel__target-select');
      await expect(equipment).toHaveCount(1);
      await equipment.click();
      await expect(dialog.locator(".card-pool-decision-footer__count")).toHaveText("2 / 2 selected");
      await expect(dialog.locator(".card-pool-panel__selected-zone")).toContainText("Selection retained · HAND");
      const use = dialog.getByRole("button", { name: "Confirm Frost Sword selection" });
      await expect(use).toBeEnabled();
      await dialog.getByRole("tab", { name: "Hand (2)" }).click();
      await positions.nth(0).click();
      await expect(dialog.locator(".card-pool-decision-footer__count")).toHaveText("1 / 2 selected");
      await expect(use).toBeDisabled();
      await positions.nth(0).click();
      await dialog.getByRole("tab", { name: "Equipment (1)" }).click();
      await expect(use).toBeEnabled();
      const submitPromise = page.waitForResponse((response) => {
        if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
        try { const body = JSON.parse(response.request().postData() ?? "{}"); return body.action === "trigger" && body.providerId === expectedProvider; }
        catch { return false; }
      });
      await use.click();
      const submitted = await submitPromise;
      expect(submitted.ok()).toBe(true);
      expect(JSON.parse(submitted.request().postData() ?? "{}").cardKeys).toEqual(["hand:0", "real-frost-public-mount"]);
      await expect.poll(async () => (await roomView(request, seed, 0)).currentAction.kind !== "trigger").toBe(true);
      const settled = await roomView(request, seed, 0);
      const materialOwner = settled.players.find((player) => player.id === seed.players[1].id);
      const targetBefore = current.players.find((player) => player.id === seed.players[1].id);
      expect(materialOwner?.equipmentCards.some((item) => item.id === "real-frost-public-mount")).toBe(false);
      expect(materialOwner?.handCount).toBe((targetBefore?.handCount ?? 0) - 1);
      expect(materialOwner?.hp).toBe(targetBefore?.hp);
    } else {
      const targetView = current.players.find((player) => player.id === option.selection.targetId);
      expect(targetView).toBeTruthy();
      expect(targetView.equipmentCards.some((item) => item.id === "real-kirin-unrelated-armor")).toBe(true);
      const eligibleIds = option.selection.eligibleKeys;
      expect(eligibleIds).toHaveLength(2);
      expect(eligibleIds.every((id) => targetView.equipmentCards.some((item) => item.id === id))).toBe(true);
      expect(eligibleIds).not.toContain("real-kirin-unrelated-armor");

      const stage = page.locator('.card-pool-target-stage[data-trigger-target-pool="true"]');
      const pool = stage.locator(".card-pool-panel--actor-target-select");
      await expect(pool).toBeVisible({ timeout: 15_000 });
      await expect(stage).toHaveAttribute("data-target-card-pool-layout", "central");
      await expect(stage).toHaveAttribute("data-target-card-pool-ready", "true");
      await expect(pool).toHaveAccessibleName(`${targetView.name} · Kirin Bow Mount discard selection`);
      await expect(pool).toHaveClass(/card-pool-panel--compact-density/);
      await expect(pool.locator(".card-pool-panel__title")).toHaveText("KIRIN BOW");
      await expect(pool.locator(".card-pool-panel__instruction")).toHaveText("Choose 1 Mount to discard");
      await expect(page.locator(".target-card-picker-overlay, .target-card-picker-panel--zones")).toHaveCount(0);
      await expect(pool.locator(".card-pool-decision-footer")).toHaveCount(1);
      await expect(pool.getByRole("button", { name: /Cancel|Clear selection|Back/ })).toHaveCount(0);
      await expect(pool.locator(".card-pool-panel__target-public-zone")).toHaveCount(1);
      await expect(pool.locator('[data-target-card-public-zone="equipment"]')).toBeVisible();
      await expect(pool.locator('[data-target-card-public-zone="hand"], [data-target-card-public-zone="judgement"], [role="tab"]')).toHaveCount(0);
      const publicFaces = pool.locator("[data-public-card-id]");
      await expect(publicFaces).toHaveCount(2);
      expect(await publicFaces.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-public-card-id")))).toEqual(eligibleIds);
      const faceGeometry = await publicFaces.evaluateAll((elements) => elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }));
      expect(faceGeometry).toEqual([{ width: 50, height: 75 }, { width: 50, height: 75 }]);
      expect(faceGeometry.every(({ width, height }) => Math.abs(width / height - 2 / 3) < 0.005)).toBe(true);

      const selectionCount = pool.locator(".card-pool-decision-footer__count");
      await expect(selectionCount).toHaveText("0/1");
      await expect(selectionCount).toHaveAttribute("role", "status");
      await expect(selectionCount).toHaveAttribute("aria-label", "0 / 1 selected");
      const confirm = pool.getByRole("button", { name: "Confirm Kirin Bow selection", exact: true });
      const skip = pool.getByRole("button", { name: "Skip Kirin Bow", exact: true });
      const skipAvailable = current.currentAction.legalActions.includes("decline_trigger");
      if (skipAvailable) await expect(skip).toBeVisible();
      else await expect(skip).toHaveCount(0);
      const compactGeometry = await pool.evaluate((panel) => {
        const rect = (selector) => {
          const element = panel.querySelector(selector);
          if (!element) return null;
          const box = element.getBoundingClientRect();
          return { x: box.x, y: box.y, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
        };
        const heading = rect(".card-pool-panel__heading");
        const zone = rect('[data-target-card-public-zone="equipment"]');
        const zoneTitle = rect(".card-pool-panel__target-public-zone-title");
        const faceRail = rect(".card-pool-panel__target-public-faces");
        const footer = rect(".card-pool-decision-footer");
        const count = rect(".card-pool-decision-footer__count");
        const actions = rect(".card-pool-decision-footer__actions");
        const panelBounds = panel.getBoundingClientRect();
        const buttons = [...panel.querySelectorAll(".card-pool-decision-footer__button")].map((button) => {
          const box = button.getBoundingClientRect();
          return { text: button.textContent.trim(), width: box.width, height: box.height, clientWidth: button.clientWidth, scrollWidth: button.scrollWidth };
        });
        return {
          panelWidth: panelBounds.width,
          headingZoneGap: zone && heading ? zone.y - heading.bottom : null,
          zoneTitleRailGap: faceRail && zoneTitle ? faceRail.y - zoneTitle.bottom : null,
          footerWidth: footer?.width ?? null,
          footerInsidePanel: footer !== null && footer.x >= panelBounds.x && footer.right <= panelBounds.right,
          countInsidePanel: count !== null && count.x >= panelBounds.x && count.right <= panelBounds.right,
          countActionsGap: count && actions ? actions.y - count.bottom : null,
          buttons,
        };
      });
      expect(compactGeometry.panelWidth).toBeLessThan(260);
      expect(compactGeometry.headingZoneGap).toBeGreaterThanOrEqual(0);
      expect(compactGeometry.headingZoneGap).toBeLessThanOrEqual(3);
      expect(compactGeometry.zoneTitleRailGap).toBeGreaterThanOrEqual(0);
      expect(compactGeometry.zoneTitleRailGap).toBeLessThanOrEqual(3);
      expect(compactGeometry.footerInsidePanel).toBe(true);
      expect(compactGeometry.countInsidePanel).toBe(true);
      expect(compactGeometry.buttons).toHaveLength(skipAvailable ? 2 : 1);
      for (const action of compactGeometry.buttons) {
        expect(action.height).toBeGreaterThanOrEqual(44);
        expect(action.clientWidth).toBeGreaterThanOrEqual(action.scrollWidth);
      }
      if (skipAvailable) {
        expect(compactGeometry.countActionsGap).toBeGreaterThanOrEqual(0);
        expect(compactGeometry.buttons.map(({ text, width }) => ({ text, width }))).toEqual([
          { text: "Skip", width: 72 },
          { text: "Confirm", width: 72 },
        ]);
      } else expect(compactGeometry.buttons[0]).toMatchObject({ text: "Confirm", width: 72 });

      const collisionCheck = await page.evaluate(() => {
        const panel = document.querySelector('.card-pool-target-stage[data-trigger-target-pool="true"] .card-pool-panel--actor-target-select');
        if (!panel) return { missing: true, overlaps: [] };
        const panelRect = panel.getBoundingClientRect();
        const overlaps = [...document.querySelectorAll([
          ".player-square", ".opponent-player-card[data-player-anchor]", ".local-player-dock",
          '[data-console-guidance="true"]', '[data-console-surface="local-operation"]',
          '[data-public-card-announcement="true"]', '[data-public-activity-chip="true"]',
          ".visible-countdown", "[data-inspector]",
        ].join(","))].filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none"
            && panelRect.left < rect.right && panelRect.right > rect.left && panelRect.top < rect.bottom && panelRect.bottom > rect.top;
        }).map((element) => element.className?.baseVal ?? element.className ?? element.tagName);
        return { missing: false, overlaps };
      });
      expect(collisionCheck.missing).toBe(false);
      expect(collisionCheck.overlaps).toEqual([]);

      await expect(confirm).toBeDisabled();

      const chosenId = eligibleIds[0];
      const choice = pool.locator(`[data-public-card-id="${chosenId}"]`);
      const choiceButton = choice.locator(".card-pool-panel__target-public-select");
      await choiceButton.click();
      await expect(choiceButton).toHaveAttribute("aria-pressed", "true");
      await expect(confirm).toBeEnabled();
      await expect(selectionCount).toHaveText("1/1");
      await expect(selectionCount).toHaveAttribute("aria-label", "1 / 1 selected");
      await choiceButton.click();
      await expect(choiceButton).toHaveAttribute("aria-pressed", "false");
      await expect(confirm).toBeDisabled();
      await expect(selectionCount).toHaveText("0/1");
      await expect(selectionCount).toHaveAttribute("aria-label", "0 / 1 selected");
      await choiceButton.click();
      await expect(confirm).toBeEnabled();
      await expect(selectionCount).toHaveText("1/1");
      await expect(selectionCount).toHaveAttribute("aria-label", "1 / 1 selected");

      const detailsAction = choice.getByRole("button", { name: /Card details:/ });
      await detailsAction.click();
      const details = page.locator('.card-details-panel[data-card-details-context="public-zone"]');
      await expect(details).toBeVisible();
      await expect(details).toHaveAttribute("data-card-details-card-id", chosenId);
      await page.getByRole("button", { name: "Close card details" }).click();
      await expect(details).toHaveCount(0);
      await expect(choiceButton).toHaveAttribute("aria-pressed", "true");
      await expect(confirm).toBeEnabled();

      const submitPromise = page.waitForResponse((response) => {
        if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
        try {
          const body = JSON.parse(response.request().postData() ?? "{}");
          return body.action === "trigger" && body.providerId === expectedProvider;
        } catch { return false; }
      });
      await confirm.click();
      const submitted = await submitPromise;
      expect(submitted.ok()).toBe(true);
      expect(JSON.parse(submitted.request().postData() ?? "{}")).toMatchObject({ action: "trigger", providerId: expectedProvider, cardKeys: [chosenId] });
      if (weapon === "KirinBow") {
        const effectFrame = page.locator('.public-card-journey-card[data-public-card-journey-phase="reveal"] .public-card-effect-frame-panel[data-public-card-frame-effect-id="kirin_bow_damage_about_to_apply"]');
        await expect(effectFrame).toBeVisible({ timeout: 15_000 });
        const placement = await page.evaluate(() => {
          const frame = [...document.querySelectorAll('.public-card-effect-frame-panel[data-public-card-frame-effect-id="kirin_bow_damage_about_to_apply"]')]
            .find((element) => element.getAttribute("data-public-card-frame-card-event-id"));
          const h4 = [...document.querySelectorAll('[data-public-card-announcement="true"][data-public-card-announcement-fixed-upper="true"][data-public-card-announcement-positioned="true"]')]
            .find((element) => {
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
            });
          const pac = document.querySelector('[data-public-activity-chip="true"]');
          const box = (element) => {
            if (!element) return null;
            const rect = element.getBoundingClientRect();
            return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
          };
          const face = frame?.querySelector('[data-public-card-effect-frame-card-id]');
          const title = frame?.querySelector('.public-card-effect-frame-title');
          const protectedSelectors = [
            ".opponent-player-card[data-player-anchor]", ".player-square", ".player-board-status", ".visible-countdown",
            ".stage-system-cluster", ".local-player-dock", ".console-guidance", ".opponent-inspection-floating-shell",
            ".card-details-panel", ".hero-details-panel", ".interaction-stage-dying", ".dying-handoff-compact",
            ".card-pool-target-stage", ".battlefield-choice-stage",
          ];
          const protectedRects = [...document.querySelectorAll(protectedSelectors.join(","))].flatMap((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return style.display === "none" || style.visibility === "hidden" || rect.width <= 0 || rect.height <= 0 ? [] : [box(element)];
          });
          return {
            frame: box(frame), h4: box(h4), pac: box(pac), face: box(face), title: box(title),
            cardId: face?.getAttribute("data-public-card-effect-frame-card-id") ?? null,
            faceText: face?.textContent ?? "", titleText: title?.textContent ?? "",
            journeyCards: frame?.getAttribute("data-public-card-frame-card-event-id")
              ? document.querySelectorAll(`[data-public-card-journey-event-id="${CSS.escape(frame.getAttribute("data-public-card-frame-card-event-id"))}"]`).length : 0,
            protectedRects,
          };
        });
        expect(placement.frame).toBeTruthy();
        expect(placement.h4).toBeTruthy();
        expect(placement.pac).toBeTruthy();
        expect(placement.cardId).toBe(chosenId);
        expect(placement.titleText).toContain("KIRIN BOW");
        expect(placement.faceText.trim().length).toBeGreaterThan(0);
        expect(placement.journeyCards).toBe(1);
        expect(placement.frame.top - placement.h4.bottom).toBeGreaterThanOrEqual(5);
        expect(placement.pac.top - placement.frame.bottom).toBeGreaterThanOrEqual(5);
        expect(placement.face.left).toBeGreaterThanOrEqual(placement.frame.left);
        expect(placement.face.top).toBeGreaterThanOrEqual(placement.frame.top);
        expect(placement.face.right).toBeLessThanOrEqual(placement.frame.right);
        expect(placement.face.bottom).toBeLessThanOrEqual(placement.frame.bottom);
        const overlaps = (left, right) => left.left < right.right && left.right > right.left
          && left.top < right.bottom && left.bottom > right.top;
        expect(placement.protectedRects.some((rect) => overlaps(placement.frame, rect))).toBe(false);
        if (materialOwnerPage) {
          const ownerFrame = materialOwnerPage.locator('.public-card-effect-frame-panel[data-public-card-frame-effect-id="kirin_bow_damage_about_to_apply"]');
          await expect(ownerFrame).toBeVisible({ timeout: 15_000 });
          await expect(ownerFrame.locator('[data-public-card-effect-frame-card-id]')).toHaveAttribute("data-public-card-effect-frame-card-id", chosenId);
        }
      }
      await expect.poll(async () => {
        const latest = await roomView(request, seed, 0);
        const target = latest.players.find((player) => player.id === option.selection.targetId);
        return latest.currentAction.kind !== "trigger" && target?.hp === targetView.hp - 1 && !target.equipmentCards.some((item) => item.id === chosenId);
      }).toBe(true);
      const settled = await roomView(request, seed, 0);
      const settledTarget = settled.players.find((player) => player.id === option.selection.targetId);
      expect(settledTarget.equipmentCards.map((item) => item.id)).toContain(eligibleIds.find((id) => id !== chosenId));
      expect(settledTarget.equipmentCards.map((item) => item.id)).toContain("real-kirin-unrelated-armor");
      expect(settledTarget.equipmentCards.map((item) => item.id)).not.toContain(chosenId);
      expect(settledTarget.hp).toBe(targetView.hp - 1);
      if (materialOwnerPage) {
        const parkedLabel = materialOwnerPage.locator('.public-card-journey-card[data-public-card-journey-phase="parked"][data-public-card-journey-actor-id] > .public-card-lust-cost-parked');
        await expect(parkedLabel).toHaveCount(1, { timeout: 15_000 });
        await expect(parkedLabel).toBeVisible();
        const parkedGeometry = await parkedLabel.evaluate((label) => {
          const card = label.closest(".public-card-journey-card");
          const table = label.closest(".play-table");
          const ownerId = card?.getAttribute("data-public-card-journey-actor-id") ?? null;
          const anchor = ownerId ? [...document.querySelectorAll("[data-player-anchor]")]
            .find((element) => element.getAttribute("data-player-anchor") === ownerId && element.classList.contains("local-player-dock")) : null;
          const pac = document.querySelector("[data-public-activity-chip='true']");
          const consoleGuidance = document.querySelector(".local-player-dock .console-guidance");
          const rect = (element) => {
            if (!element) return null;
            const style = getComputedStyle(element);
            if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return null;
            const box = element?.getBoundingClientRect();
            return box && box.width > 0 && box.height > 0 ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom } : null;
          };
          return {
            ownerId, localAnchor: Boolean(anchor), label: rect(label), card: rect(card), table: rect(table), pac: rect(pac), console: rect(consoleGuidance),
            parkingPlacement: card?.getAttribute("data-public-card-journey-effect-parking-placement") ?? null,
            parkingOwnerId: card?.getAttribute("data-public-card-journey-effect-parking-owner-id") ?? null,
          };
        });
        expect(parkedGeometry.ownerId).toBe(seed.players[1].id);
        expect(parkedGeometry.localAnchor).toBe(true);
        expect(parkedGeometry.label).toBeTruthy();
        expect(parkedGeometry.card).toBeTruthy();
        expect(parkedGeometry.table).toBeTruthy();
        expect(parkedGeometry.parkingPlacement, JSON.stringify(parkedGeometry)).toBe("above-pac");
        expect(parkedGeometry.parkingOwnerId).toBe(seed.players[1].id);
        expect(parkedGeometry.label.left).toBeGreaterThanOrEqual(parkedGeometry.table.left + 8);
        expect(parkedGeometry.label.right).toBeLessThanOrEqual(parkedGeometry.table.right - 8);
        if (parkedGeometry.pac) {
          expect(parkedGeometry.label.bottom, JSON.stringify(parkedGeometry)).toBeLessThanOrEqual(parkedGeometry.pac.top - 8);
        }
      }
    }
  });
}

for (const kind of ["Dismantle", "Steal"]) {
  for (const viewport of [
    { width: 390, height: 700 },
    { width: 390, height: 844 },
    { width: 440, height: 766 },
    { width: 480, height: 900 },
  ]) {
    test(`real ${kind === "Dismantle" ? "Burning Bridge" : kind} shared pool remains compact and touchable at ${viewport.width}×${viewport.height}`, async ({ browser, request }, testInfo) => {
      const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
      const { seed, dialog: pool, hidden, title } = await openRealTargetCardDecision({ page, request, kind, viewport });
      const tabs = pool.getByRole("tab");
      const use = pool.getByRole("button", { name: `Confirm ${title} selection`, exact: true });
      const hiddenPositions = pool.locator('.card-pool-panel__target-choice[data-choice-key-type="concealed-position"]');
      const [panelBox, useBox, rowGeometry, positions] = await Promise.all([
        pool.boundingBox(), use.boundingBox(), pool.locator(".card-pool-panel__target-row").evaluate((row) => ({
          width: row.getBoundingClientRect().width,
          clientWidth: row.clientWidth,
          scrollWidth: row.scrollWidth,
          overflowX: getComputedStyle(row).overflowX,
        })), hiddenPositions.evaluateAll((elements) => elements.map((element) => {
          const box = element.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height };
        })),
      ]);
      expect(panelBox && useBox).toBeTruthy();
      expect(rowGeometry.width).toBeLessThanOrEqual(panelBox.width);
      expect(rowGeometry.clientWidth).toBeGreaterThanOrEqual(68);
      expect(rowGeometry.scrollWidth).toBeGreaterThanOrEqual(rowGeometry.clientWidth);
      expect(rowGeometry.overflowX).toBe("auto");
      await expect(tabs).toHaveCount(3);
      await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
      await expect(tabs.nth(0)).toHaveText("HAND 4");
      await expect(tabs.nth(1)).toHaveText("EQUIPMENT 2");
      await expect(tabs.nth(2)).toHaveText("JUDGEMENT 1");
      await expect(hiddenPositions).toHaveCount(4);
      expect(positions.every((box) => box.width >= 44 && box.height >= 44)).toBe(true);
      expect(positions[0].x).toBeGreaterThanOrEqual(panelBox.x);
      expect(positions[0].x + positions[0].width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
      for (const privateCard of hidden) expect(await page.locator("body").innerHTML()).not.toContain(privateCard.id);
      await expect(use).toBeDisabled();
      await expect(pool.locator(".card-pool-panel__tabpanel .card-pool-panel__target-choice")).toHaveCount(4);

      const firstHidden = pool.getByRole("button", { name: "Choose hidden Hand position 2", exact: true });
      await firstHidden.scrollIntoViewIfNeeded();
      await tapMobile(page, firstHidden);
      await expect(firstHidden).toHaveAttribute("aria-pressed", "true");
      await expect(use).toBeEnabled();
      await expect(pool.locator(".card-pool-panel__selection-count")).toHaveText("1 / 1 selected");

      await tapMobile(page, tabs.nth(1));
      await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
      await expect(pool.locator(".card-pool-panel__tabpanel .card-pool-panel__target-choice")).toHaveCount(2);
      await expect(pool.getByRole("status")).toContainText("Selection retained · HAND 4");
      const actionBeforeInfo = await roomView(request, seed, 0);
      const info = pool.getByRole("button", { name: "Card details: Equipment: Nio Shield", exact: true });
      await expect(info).toBeVisible();
      await tapMobile(page, info);
      const details = page.locator('.card-details-panel[data-card-details-context="public-zone"]');
      await expect(details).toBeVisible();
      await tapMobile(page, page.getByRole("button", { name: "Close card details" }));
      await expect(details).toHaveCount(0);
      await expect(pool.getByRole("status")).toContainText("Selection retained · HAND 4");
      await expect(pool.locator(".card-pool-panel__selection-count")).toHaveText("1 / 1 selected");
      await tapMobile(page, tabs.nth(0));
      await expect(pool.getByRole("button", { name: "Choose hidden Hand position 2", exact: true })).toHaveAttribute("aria-pressed", "true");
      await tapMobile(page, tabs.nth(1));
      const actionAfterInfo = await roomView(request, seed, 0);
      expect(actionAfterInfo.actionRevision).toBe(actionBeforeInfo.actionRevision);

      await tapMobile(page, tabs.nth(2));
      await expect(pool.locator(".card-pool-panel__tabpanel .card-pool-panel__target-choice")).toHaveCount(1);
      await expect(pool.getByRole("status")).toContainText("Selection retained · HAND 4");
      await expect(use).toBeEnabled();
      await expect(pool.locator(".target-card-picker-overlay")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await attachScreenshot(testInfo, `${title.toLowerCase().replaceAll(" ", "-")}-shared-pool-${viewport.width}x${viewport.height}`, page);
    });
  }
}

test("real Steal and Burning Bridge pools stay centred inside 5/6/8-seat phone lanes", async ({ browser, request }) => {
  test.setTimeout(150_000);
  const scenarios = [
    { seatCount: 5, kind: "Dismantle", viewport: { width: 390, height: 844 } },
    { seatCount: 6, kind: "Steal", viewport: { width: 390, height: 844 } },
    { seatCount: 8, kind: "Dismantle", viewport: { width: 390, height: 844 } },
    { seatCount: 8, kind: "Steal", viewport: { width: 440, height: 894 } },
  ];
  const page = await browser.newPage({ viewport: scenarios[0].viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  try {
    for (const scenario of scenarios) {
      await page.setViewportSize(scenario.viewport);
      const { title } = await openRealTargetCardDecision({ ...scenario, page, request });
      const instruction = "Choose one card";
      const pool = await expectTargetPool(page, title, instruction, `Confirm ${title} selection`);
      const geometry = await pool.evaluate((element) => {
        const panel = element.getBoundingClientRect();
        const stage = element.parentElement;
        const table = stage?.parentElement;
        const board = table?.querySelector(".player-board");
        const seats = [...(board?.querySelectorAll(":scope > [data-side-column]") ?? [])].map((seat) => seat.getBoundingClientRect()).filter((rect) => rect.width > 0);
        const center = table ? (table.getBoundingClientRect().left + table.getBoundingClientRect().right) / 2 : 0;
        const left = Math.max(table?.getBoundingClientRect().left ?? 0, ...seats.filter((rect) => rect.right < center).map((rect) => rect.right + 8));
        const right = Math.min(table?.getBoundingClientRect().right ?? innerWidth, ...seats.filter((rect) => rect.left > center).map((rect) => rect.left - 8));
        return {
          panelLeft: panel.left,
          panelRight: panel.right,
          laneLeft: left,
          laneRight: right,
          laneMidpoint: (left + right) / 2,
          panelMidpoint: (panel.left + panel.right) / 2,
          seats,
        };
      });
      expect(geometry.panelLeft).toBeGreaterThanOrEqual(geometry.laneLeft - 1);
      expect(geometry.panelRight).toBeLessThanOrEqual(geometry.laneRight + 1);
      expect(Math.abs(geometry.panelMidpoint - geometry.laneMidpoint), JSON.stringify(geometry)).toBeLessThanOrEqual(4);
      expect(await page.locator(".local-player-dock").isVisible()).toBe(true);
    }
  } finally {
    await page.close();
  }
});

test("real Burning Bridge omits empty Judgement and keeps available zones in tabs", async ({ browser, request }, testInfo) => {
  const viewport = { width: 390, height: 844 };
  const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const { dialog: pool } = await openRealTargetCardDecision({ page, request, kind: "Dismantle", viewport, judgement: false });
  const tabs = pool.getByRole("tab");
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0)).toHaveText("HAND 4");
  await expect(tabs.nth(1)).toHaveText("EQUIPMENT 2");
  await expect(pool.getByRole("tab", { name: /JUDGEMENT/i })).toHaveCount(0);
  await expect(pool.locator(".card-pool-panel__target-row")).toHaveCount(1);
  await tapMobile(page, tabs.nth(1));
  await expect(pool.locator(".card-pool-panel__target-row .card-pool-panel__target-choice")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  await attachScreenshot(testInfo, "burning-bridge-hand-equipment-tabs-390", page);
});

test("real Burning Bridge one-card Hand-only choice submits the anonymous position", async ({ browser, request }, testInfo) => {
  const viewport = { width: 390, height: 700 };
  const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const { dialog: pool, actorView } = await openRealTargetCardDecision({ page, request, kind: "Dismantle", viewport, handCount: 1, equipment: false, judgement: false });
  const handCard = pool.getByRole("button", { name: "Choose hidden Hand position 1", exact: true });
  const use = pool.getByRole("button", { name: "Confirm Burning Bridge selection", exact: true });
  const targetStage = page.locator('.card-pool-target-stage[data-target-card-pool-layout="central"]');
  await expect(pool.getByRole("tab")).toHaveCount(0);
  expect(actorView.currentAction.targetCardSelection.eligibleKeys).toEqual(["hand:0"]);
  await expect(targetStage).toHaveAttribute("data-target-card-pool-root-overlap", "true");
  const overlapLayering = await targetStage.evaluate((stage) => {
    const rootEventId = stage.getAttribute("data-target-card-pool-root-event-id");
    const root = [...document.querySelectorAll(".public-card-journey-card[data-public-card-journey-role='root']")]
      .find((card) => card.getAttribute("data-public-card-journey-event-id") === rootEventId);
    const display = root?.closest(".public-card-display-journey");
    const panel = stage.querySelector(".card-pool-panel--actor-target-select");
    if (!root || !display || !panel) return null;
    const rootRect = root.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const x = (Math.max(rootRect.left, panelRect.left) + Math.min(rootRect.right, panelRect.right)) / 2;
    const y = (Math.max(rootRect.top, panelRect.top) + Math.min(rootRect.bottom, panelRect.bottom)) / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      rootEventId,
      rootRole: root.getAttribute("data-public-card-journey-role"),
      overlapWidth: Math.min(rootRect.right, panelRect.right) - Math.max(rootRect.left, panelRect.left),
      overlapHeight: Math.min(rootRect.bottom, panelRect.bottom) - Math.max(rootRect.top, panelRect.top),
      hitInsidePanel: Boolean(hit?.closest(".card-pool-panel--actor-target-select")),
      stageZIndex: Number.parseInt(getComputedStyle(stage).zIndex, 10),
      displayZIndex: Number.parseInt(getComputedStyle(display).zIndex, 10),
    };
  });
  expect(overlapLayering).toBeTruthy();
  expect(overlapLayering.rootRole).toBe("root");
  expect(overlapLayering.overlapWidth).toBeGreaterThan(0);
  expect(overlapLayering.overlapHeight).toBeGreaterThan(0);
  expect(overlapLayering.hitInsidePanel).toBe(true);
  expect(overlapLayering.stageZIndex).toBeGreaterThan(overlapLayering.displayZIndex);
  await expect(handCard).toBeVisible();
  await expect(use).toBeDisabled();
  await tapMobile(page, handCard);
  await expect(handCard).toHaveAttribute("aria-pressed", "true");
  await expect(use).toBeEnabled();
  const oneChoiceWidth = await pool.evaluate((element) => element.getBoundingClientRect().width);

  const submitPromise = page.waitForResponse((response) => {
    if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
    try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
    catch { return false; }
  });
  await tapMobile(page, use);
  const submitted = await submitPromise;
  expect(submitted.ok()).toBe(true);
  expect(JSON.parse(submitted.request().postData() ?? "{}")).toMatchObject({
    action: "choose_target_card", targetCardZone: "hand", targetCardIndex: 0,
  });
  await attachScreenshot(testInfo, "burning-bridge-one-card-hand-only-390x700", page);

  const threeChoice = await openRealTargetCardDecision({ page, request, kind: "Dismantle", viewport, handCount: 3, equipment: false, judgement: false });
  const threeRow = threeChoice.dialog.locator(".card-pool-panel__target-row");
  const threeGeometry = await threeRow.evaluate((element) => ({
    left: element.getBoundingClientRect().left,
    right: element.getBoundingClientRect().right,
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    cards: [...element.querySelectorAll(".card-pool-panel__target-choice")].map((choice) => {
      const rect = choice.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
    }),
  }));
  const threeChoiceWidth = await threeChoice.dialog.evaluate((element) => element.getBoundingClientRect().width);
  expect(Math.abs(threeChoiceWidth - oneChoiceWidth)).toBeLessThanOrEqual(2);
  expect(threeGeometry.cards).toHaveLength(3);
  expect(threeGeometry.cards.every(({ width, height }) => width >= 44 && height >= 44)).toBe(true);
  expect(threeGeometry.cards.every(({ left, right }) => left >= threeGeometry.left - 1 && right <= threeGeometry.right + 1)).toBe(true);
  expect(threeGeometry.scrollWidth).toBeLessThanOrEqual(threeGeometry.clientWidth + 1);
  await attachScreenshot(testInfo, "burning-bridge-three-hand-choices-390x700", page);

  const fiveChoice = await openRealTargetCardDecision({ page, request, kind: "Dismantle", viewport, handCount: 5, equipment: false, judgement: false });
  const fiveRow = fiveChoice.dialog.locator(".card-pool-panel__target-row");
  const fiveGeometry = await fiveRow.evaluate((element) => ({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }));
  expect(Math.abs(await fiveChoice.dialog.evaluate((element) => element.getBoundingClientRect().width) - oneChoiceWidth)).toBeLessThanOrEqual(2);
  expect(fiveGeometry.scrollWidth).toBeGreaterThan(fiveGeometry.clientWidth);
});

test("real Burning Bridge equipment-only choice omits empty zones and submits the public card", async ({ browser, request }, testInfo) => {
  const viewport = { width: 390, height: 700 };
  const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const { seed, dialog: pool, armor } = await openRealTargetCardDecision({ page, request, kind: "Dismantle", viewport, handCount: 0, judgement: false });
  const equipmentCard = pool.getByRole("button", { name: "Equipment: Nio Shield", exact: true });
  const use = pool.getByRole("button", { name: "Confirm Burning Bridge selection", exact: true });
  await expect(pool.getByRole("tab")).toHaveCount(0);
  await expect(pool.locator(".card-pool-panel__target-row .card-pool-panel__target-choice")).toHaveCount(2);
  await expect(use).toBeDisabled();
  await equipmentCard.tap({ position: { x: 8, y: 8 } });
  await expect(equipmentCard).toHaveAttribute("aria-pressed", "true");
  await expect(use).toBeEnabled();

  const submitPromise = page.waitForResponse((response) => {
    if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
    try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
    catch { return false; }
  });
  await tapMobile(page, use);
  const submitted = await submitPromise;
  expect(submitted.ok()).toBe(true);
  expect(JSON.parse(submitted.request().postData() ?? "{}")).toMatchObject({
    action: "choose_target_card", targetCardZone: "equipment", targetCardId: armor.id,
  });
  await attachScreenshot(testInfo, "burning-bridge-equipment-only-390x700", page);
  expect((await roomView(request, seed, 0)).currentAction?.kind).not.toBe("target_card");
});

test("real Burning Bridge Hand-only pool scrolls horizontally without page overflow", async ({ browser, request }, testInfo) => {
  test.setTimeout(60_000);
  const viewport = { width: 390, height: 844 };
  const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const { dialog: pool, actorView } = await openRealTargetCardDecision({ page, request, kind: "Dismantle", viewport, handCount: 10, equipment: false, judgement: false });
  const row = pool.locator(".card-pool-panel__target-public-zones");
  const positions = pool.locator(".card-pool-panel__target-public-position");
  const choices = positions.locator(".card-pool-panel__target-public-select");
  const geometry = await row.evaluate((element) => ({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth }));
  expect(actorView.currentAction.targetCardSelection.eligibleKeys).toEqual(Array.from({ length: 10 }, (_, index) => `hand:${index}`));
  await expect(positions).toHaveCount(10);
  expect(geometry.scrollWidth).toBeGreaterThan(geometry.clientWidth);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);

  const dockGuidance = page.locator(".local-player-dock .decision-status");
  await expect(dockGuidance).toContainText("Choose one card to discard from TARGET");
  const firstChoice = await choices.first().boundingBox();
  const scrollBox = await row.boundingBox();
  expect(firstChoice && scrollBox).toBeTruthy();
  const startX = firstChoice.x + firstChoice.width / 2;
  const startY = firstChoice.y + firstChoice.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const touch = (x, y) => ({ id: 1, x: Math.round(x), y: Math.round(y), radiusX: 1, radiusY: 1, force: 1 });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch(startX, startY)] });
  for (const fraction of [0.75, 0.5, 0.25, 0]) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [touch(startX - scrollBox.width * fraction, startY)] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await expect.poll(() => row.evaluate((element) => element.scrollLeft), { timeout: 3_000 }).toBeGreaterThan(0);
  await expect(choices.first()).toHaveAttribute("aria-pressed", "false");

  const lastPosition = positions.last();
  const [lastBox, rowBox] = await Promise.all([lastPosition.boundingBox(), row.boundingBox()]);
  expect(lastBox.x).toBeGreaterThanOrEqual(rowBox.x - 1);
  expect(lastBox.x + lastBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
  await tapMobile(page, choices.last());
  await expect(choices.last()).toHaveAttribute("aria-pressed", "true");
  const submittedPromise = page.waitForResponse((response) => {
    if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
    try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
    catch { return false; }
  });
  await tapMobile(page, pool.getByRole("button", { name: "Confirm Burning Bridge selection", exact: true }));
  const submitted = await submittedPromise;
  expect(submitted.ok()).toBe(true);
  expect(JSON.parse(submitted.request().postData() ?? "{}")).toMatchObject({ action: "choose_target_card", targetCardZone: "hand", targetCardIndex: 9 });
  await attachScreenshot(testInfo, "burning-bridge-large-hand-contained-overflow-390", page);
});

test("§10.22 real Steal Hand(4) uses the compact shared target pool and submits normally", async ({ browser, request }) => {
  test.setTimeout(60_000);
  const viewport = { width: 390, height: 844 };
  const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  try {
    const { seed, dialog: pool, hidden } = await openRealTargetCardDecision({ page, request, kind: "Steal", viewport, handCount: 4 });
    const handTab = pool.getByRole("tab", { name: "Hand (4)", exact: true });
    const handPositions = pool.locator('[data-target-card-public-zone="hand"] .card-pool-panel__target-public-position');
    const emptySelectionMessage = pool.locator(".card-pool-panel__selected-zone.is-empty");
    const use = pool.getByRole("button", { name: "Confirm Steal selection", exact: true });

    await expect(handTab).toHaveAttribute("aria-selected", "true");
    await expect(pool.locator(".card-pool-panel__target-public-zone-title"), "the tab is the single visible label for the active zone").toHaveCount(0);
    await expect(pool.locator('[data-target-card-public-zone="hand"]')).toHaveAttribute("aria-label", "Hand: 4 face-down cards");
    await expect(handPositions).toHaveCount(4);
    await expect(pool.locator('[data-target-card-public-zone="hand"] .card-pool-panel__target-public-select')).toHaveCount(4);
    await expect(emptySelectionMessage).toHaveAttribute("aria-hidden", "true");
    expect(await emptySelectionMessage.evaluate((element) => element.getBoundingClientRect().height)).toBe(0);
    expect(await page.locator(".game-shell").innerHTML()).not.toContain(hidden[0].id);

    const useGeometry = await use.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { width: rect.width, height: rect.height, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, textOverflow: style.textOverflow };
    });
    expect(useGeometry.width).toBeLessThan(150);
    expect(useGeometry.height).toBeGreaterThanOrEqual(44);
    expect(useGeometry.scrollWidth).toBeLessThanOrEqual(useGeometry.clientWidth + 1);
    expect(useGeometry.textOverflow).not.toBe("ellipsis");
    await expect(use).toBeDisabled();

    const firstHandChoice = pool.getByRole("button", { name: "Choose hidden Hand position 1", exact: true });
    await tapMobile(page, firstHandChoice);
    await expect(firstHandChoice).toHaveAttribute("aria-pressed", "true");
    await expect(use).toBeEnabled();

    const submitPromise = page.waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
      catch { return false; }
    });
    await tapMobile(page, use);
    const submitted = await submitPromise;
    expect(submitted.ok()).toBe(true);
    expect(JSON.parse(submitted.request().postData() ?? "{}")).toMatchObject({
      action: "choose_target_card", targetCardZone: "hand", targetCardIndex: 0,
    });
    expect((await roomView(request, seed, 0)).currentAction?.kind).not.toBe("target_card");
  } finally {
    await page.close();
  }
});

async function createPrivateStealScenario(request) {
  const name = `Steal result ${Date.now().toString(36)}`;
  const createdResponse = await request.post(`${API}/api/rooms`, { data: { action: "create", name } });
  const created = await createdResponse.json();
  expect(createdResponse.status()).toBe(201);
  const { code, token } = { code: created.room.code, token: created.token };
  const post = async (action, values = {}) => {
    const response = await request.post(`${API}/api/rooms`, { data: { action, name, code, token, ...values } });
    const body = await response.json();
    expect(response.status(), `${action}: ${body.error ?? "unexpected response"}`).toBeLessThan(300);
    return body.room;
  };
  let room = await post("add_test_players");
  room = await post("enable_test_room");
  room = await post("configure_test_hands", {
    presetId: "custom",
    expectedRevision: 0,
    handsBySeat: { 0: ["Steal"], 1: ["Peach"], 2: [], 3: [] },
  });
  room = await post("start");
  for (let selections = 0; room.status === "heroes" && selections < 8; selections++) {
    const hero = room.myHeroOptions.find((candidate) => candidate.hp >= 4);
    expect(hero).toBeTruthy();
    room = await post("choose_hero", { heroId: hero.id });
  }
  expect(room.status).toBe("playing");
  const source = room.players.find((player) => player.seat === 0);
  const target = room.players.find((player) => player.seat === 1);
  const otherViewers = room.players.filter((player) => player.id !== source.id && player.id !== target.id);
  const controlledAction = async (action, values = {}) => {
    const actorId = room.currentAction?.actorId ?? room.actionPlayerId;
    room = await post(action, { ...values, context: {
      actionRevision: room.actionRevision,
      meId: room.meId,
      phase: room.phase,
      pendingKind: room.pending?.kind ?? null,
      actorId,
    } });
  };
  let playedSteal = false;
  let stealCard = null;
  for (let attempt = 0; attempt < 24 && !playedSteal; attempt++) {
    const actorId = room.currentAction?.actorId ?? room.actionPlayerId;
    if (actorId === source.id && room.phase?.startsWith("draw")) await controlledAction("draw");
    else if (actorId === source.id && room.phase?.startsWith("play")) {
      stealCard = room.myHand.find((held) => held.kind === "Steal") ?? null;
      expect(stealCard).toBeTruthy();
      await controlledAction("play_card", { cardId: stealCard.id, targetId: target.id });
      playedSteal = true;
    } else if (room.phase?.startsWith("draw")) await controlledAction("draw");
    else if (room.phase?.startsWith("play")) await controlledAction("end_turn");
    else if (room.phase === "discard") {
      const active = room.players.find((player) => player.id === room.meId);
      const required = Math.max(0, room.myHand.length - (active?.hp ?? 0));
      await controlledAction("discard_cards", { cardIds: room.myHand.slice(0, required).map((card) => card.id) });
    } else if (room.currentAction?.kind === "trigger" && room.currentAction.legalActions.includes("decline_trigger")) {
      await controlledAction("decline_trigger");
    } else throw new Error(`Unexpected ${room.phase} (${room.currentAction?.kind ?? "no action"}) while preparing the private Steal result.`);
  }
  expect(playedSteal).toBe(true);
  let current = await controlledRoomView(request, code, token);
  const windowId = current.currentAction?.negationWindowId;
  if (windowId) {
    for (const player of current.players.filter((candidate) => candidate.alive)) {
      current = await controlledRoomView(request, code, token);
      if (current.phase !== "response" || current.currentAction?.negationWindowId !== windowId) break;
      const response = await request.post(`${API}/api/rooms`, {
        data: { action: "decline_response", name, code, token, context: {
          actionRevision: current.actionRevision, meId: player.id, phase: "response", pendingKind: "response", windowId,
        } },
      });
      expect(response.status(), `Negation pass for ${player.name}`).toBeLessThan(300);
    }
  }
  current = await controlledRoomView(request, code, token);
  expect(current.pendingTargetCard?.actorId).toBe(source.id);
  const stolenCard = (await controlledRoomView(request, code, token, target.id)).myHand[0];
  expect(stolenCard).toBeTruthy();
  const fixture = { code, players: room.players.map((player) => ({ ...player, token })) };
  return { name, code, token, source, target, otherViewers, stolenCard, seed: fixture };
}

async function confirmPrivateStealResult(page, request, scenario) {
  const { code, seed, source, target, token, stolenCard } = scenario;
  await openGame(page, seed, 0, { width: 390, height: 844 });
  const choiceView = await controlledRoomView(request, code, token, source.id);
  expect(choiceView.pendingTargetCard).toMatchObject({ cardKind: "Steal", actorId: source.id, targetId: target.id });
  expect((await controlledRoomView(request, code, token, target.id)).myHand).toContainEqual(stolenCard);
  const pool = page.locator(".card-pool-panel--actor-target-select");
  await expect(pool).toBeVisible({ timeout: 15_000 });
  await expect(pool.getByRole("button", { name: "Confirm Steal selection", exact: true })).toBeVisible();
  const hiddenChoice = pool.getByRole("button", { name: "Choose hidden Hand position 1", exact: true });
  await tapMobile(page, hiddenChoice);
  const submit = page.waitForResponse((response) => {
    if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
    try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
    catch { return false; }
  });
  await tapMobile(page, pool.getByRole("button", { name: "Confirm Steal selection", exact: true }));
  expect((await submit).ok()).toBe(true);
  const result = page.locator("[data-public-result-event-id]");
  await expect(result).toHaveCount(1);
  await expect(result).toHaveAttribute("data-public-result-face", "private", { timeout: 20_000 });
  return result;
}

test("§10.36.1 concealed-Hand Steal result is private to each authorized participant and retires on observer switch", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const scenario = await createPrivateStealScenario(request);
  const { code, token, source, target, otherViewers, stolenCard } = scenario;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const page = await context.newPage();
  try {
    const result = await confirmPrivateStealResult(page, request, scenario);
    const settlementEventId = await result.getAttribute("data-public-result-event-id");
    expect(settlementEventId).toBeTruthy();
    const actorProof = await controlledRoomView(request, code, token, source.id);
    expect(actorProof.privateStealParticipantResult).toMatchObject({ role: "TAKER", viewerId: source.id, physicalCardId: stolenCard.id, card: stolenCard });
    await expect(result).toHaveAttribute("data-public-result-card-id", stolenCard.id);
    const takerLabel = await page.locator(".public-result-card-layer").getAttribute("aria-label");
    expect(takerLabel).toContain(await result.locator(".card-name-mark").innerText());
    expect(takerLabel).toContain(`${stolenCard.rank} ${stolenCard.suit}`);
    const duplicatePrivateDraw = await page.locator(".private-draw-stage .played-card").evaluateAll((faces, expected) => faces.some((face) => {
      const rank = face.querySelector("i")?.childNodes[0]?.textContent?.trim();
      const suit = face.querySelector("i small")?.textContent?.trim();
      const name = face.querySelector(".card-name-mark")?.textContent?.trim();
      return rank === expected.rank && suit === expected.suit && name === expected.kind;
    }), stolenCard);
    expect(duplicatePrivateDraw).toBe(false, "the stolen physical card is not also shown as a private Hand-arrival receipt");
    const publicCopy = (await page.locator('[data-public-card-announcement="true"], .public-activity-chip').allInnerTexts()).join(" ");
    for (const privateIdentity of [stolenCard.id, stolenCard.kind, `${stolenCard.rank}${stolenCard.suit}`]) {
      expect(publicCopy).not.toContain(privateIdentity);
    }
    await expect(page.locator(".public-activity-chip")).toBeVisible();

    await page.getByTestId(`test-view-switch-${target.id}`).click();
    await expect(page.locator(`.local-player-dock[data-player-anchor="${target.id}"]`)).toBeVisible();
    const formerOwnerView = await controlledRoomView(request, code, token, target.id);
    expect(formerOwnerView.privateStealParticipantResult).toMatchObject({ role: "FORMER_OWNER", viewerId: target.id, physicalCardId: stolenCard.id, card: stolenCard });
    await expect(result).toHaveAttribute("data-public-result-face", "private", { timeout: 5_000 });
    await expect(result).toHaveAttribute("data-public-result-card-id", stolenCard.id);
    const ownerLabel = await page.locator(".public-result-card-layer").getAttribute("aria-label");
    expect(ownerLabel).toContain(await result.locator(".card-name-mark").innerText());
    expect(ownerLabel).toContain(`${stolenCard.rank} ${stolenCard.suit}`);

    const observer = otherViewers[0];
    await page.getByTestId(`test-view-switch-${observer.id}`).click();
    await expect(page.locator(`.local-player-dock[data-player-anchor="${observer.id}"]`)).toBeVisible();
    const observerView = await controlledRoomView(request, code, token, observer.id);
    expect(observerView.privateStealParticipantResult).toBeNull();
    expect(JSON.stringify(observerView)).not.toContain(stolenCard.id);
    await expect(page.locator(`[data-public-result-event-id="${settlementEventId}"]`)).toHaveCount(0);
    await expect(page.locator(".public-result-card-layer")).toHaveCount(0);
    await expect(page.locator(`[data-public-result-card-id="${stolenCard.id}"]`)).toHaveCount(0);

    const fourthView = await controlledRoomView(request, code, token, otherViewers[1].id);
    expect(fourthView.privateStealParticipantResult).toBeNull();
    expect(JSON.stringify(fourthView)).not.toContain(stolenCard.id);
    await page.reload();
    await expect(page.locator(".game-shell")).toBeVisible();
    await expect(page.locator('[data-public-result-face="private"]')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("§10.65 authorized private Steal result stays face up until its result owner retires", async ({ browser, request }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const page = await context.newPage();
  try {
    const viewport = { width: 390, height: 844 };
    const { seed, dialog } = await openRealTargetCardDecision({
      page, request, kind: "Steal", viewport, handCount: 5, equipment: false, judgement: false,
    });
    const hiddenChoice = dialog.getByRole("button", { name: "Choose hidden Hand position 1", exact: true });
    await tapMobile(page, hiddenChoice);
    const submit = page.waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
      catch { return false; }
    });
    await tapMobile(page, dialog.getByRole("button", { name: "Confirm Steal selection", exact: true }));
    expect((await submit).ok()).toBe(true);

    const result = page.locator("[data-public-result-event-id]");
    await expect(result).toHaveCount(1);
    await expect(result).toHaveAttribute("data-public-result-face", "private", { timeout: 20_000 });
    const oldSettlementEventId = await result.getAttribute("data-public-result-event-id");
    const oldRootEventId = await result.getAttribute("data-public-result-root-event-id");
    expect(oldSettlementEventId).toBeTruthy();
    expect(oldRootEventId).toBeTruthy();
    await result.evaluate((element) => {
      const changes = [element.getAttribute("data-public-result-face")];
      const faceObserver = new MutationObserver((records) => {
        for (const record of records) {
          if (record.attributeName === "data-public-result-face") changes.push(element.getAttribute("data-public-result-face"));
        }
      });
      faceObserver.observe(element, { attributes: true, attributeFilter: ["data-public-result-face"] });
      const removalObserver = new MutationObserver(() => {
        if (element.isConnected) return;
        faceObserver.disconnect();
        removalObserver.disconnect();
        window.__stealResultLifecycleAudit = { faceChanges: changes, retired: true };
      });
      removalObserver.observe(document.body, { childList: true, subtree: true });
      window.__stealResultLifecycleAudit = { faceChanges: changes, retired: false };
    });

    // Commit a different player's real end-turn/discard before the private
    // result's normal read period expires. The new public Discard must own H4
    // and its zone transition; the old Steal owner must disappear, never turn
    // into an anonymous back or remain centred behind the new owner.
    const sourceTurn = await roomView(request, seed, 0);
    if (sourceTurn.currentAction.legalActions.includes("draw")) await act(request, seed, 0, "draw");
    await act(request, seed, 0, "end_turn");
    const targetDraw = await roomView(request, seed, 1);
    if (targetDraw.currentAction.legalActions.includes("draw")) await act(request, seed, 1, "draw");
    await act(request, seed, 1, "end_turn");
    const targetTurn = await roomView(request, seed, 1);
    expect(targetTurn.currentAction.legalActions).toContain("discard_cards");
    const target = targetTurn.players.find((player) => player.id === seed.players[1].id);
    const requiredDiscardCount = Math.max(0, targetTurn.myHand.length - (target?.hp ?? 0));
    expect(requiredDiscardCount, "the real turn has cards above the server-proven hand limit").toBeGreaterThan(0);
    const discardedCardIds = targetTurn.myHand.slice(0, requiredDiscardCount).map((held) => held.id);
    expect(discardedCardIds).toHaveLength(requiredDiscardCount);
    await act(request, seed, 1, "discard_cards", { cardIds: discardedCardIds });
    const afterDiscard = await roomView(request, seed, 1);
    const discardEvent = [...afterDiscard.timeline].reverse().find((event) => {
      if (event.action !== "discard" || event.presentation === false) return false;
      const cards = event.type === "card" ? [event.card] : event.type === "cards" ? event.cards : [];
      return cards.some((held) => discardedCardIds.includes(held.id));
    });
    expect(discardEvent).toBeTruthy();
    const discardH4 = page.locator(`[data-public-card-announcement="true"][data-public-h4-event-id="${discardEvent.id}"]`);
    await expect(discardH4).toHaveCount(1, { timeout: 15_000 });
    await expect(discardH4).toBeVisible({ timeout: 15_000 });
    await expect(discardH4).toContainText(/TARGET.*discarded 2 cards/i);
    await expect(discardH4).toHaveAttribute("data-public-h4-owner", /^(PublicDiscardAnnouncementLayer|PublicInteractionAnnouncementLayer|PublicCardDisplay)$/);
    const discardTransitions = page.locator(`[data-public-zone-transition-event-id="${discardEvent.id}"]`);
    await expect(discardTransitions).toHaveCount(requiredDiscardCount, { timeout: 15_000 });
    await expect(discardTransitions.first()).toBeVisible();
    const transitionCardIds = await discardTransitions.evaluateAll((elements) => elements.map((element) => element.getAttribute("data-public-zone-transition-card-id")).sort());
    expect(transitionCardIds).toEqual([...discardedCardIds].sort());
    await expect(page.locator(`[data-public-result-event-id="${oldSettlementEventId}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-public-result-root-event-id="${oldRootEventId}"]`)).toHaveCount(0);
    const lifecycle = await page.evaluate(() => window.__stealResultLifecycleAudit);
    expect(lifecycle).toMatchObject({ retired: true });
    expect(lifecycle.faceChanges).not.toContain("anonymous-back");
  } finally {
    await context.close();
  }
});

test("ordinary concealed-Hand Steal retires after its exact visible sibling H4 and unlocks the next play without refresh", async ({ browser, request }) => {
  test.setTimeout(60_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
  const page = await context.newPage();
  try {
    const material = card("Steal", "visible-read-material");
    const followUp = card("Attack", "visible-read-follow-up");
    const hidden = [card("Peach", "visible-read-hidden-a"), card("Peach", "visible-read-hidden-b")];
    const seed = await seedGame(request, fourPlayers({ hand: [material, followUp] }, { hand: hidden }));
    const viewport = { width: 390, height: 844 };
    await openGame(page, seed, 0, viewport);
    await playCardThroughPage(page, material.id, "TARGET");
    await passEmptyResponses(request, seed);
    const dialog = await expectTargetPool(page, "Steal", "Choose one card", "Confirm Steal selection");
    await tapMobile(page, dialog.getByRole("button", { name: "Choose hidden Hand position 1", exact: true }));
    const submit = page.waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_target_card"; }
      catch { return false; }
    });
    await tapMobile(page, dialog.getByRole("button", { name: "Confirm Steal selection", exact: true }));
    expect((await submit).ok()).toBe(true);

    const result = page.locator("[data-public-result-event-id]");
    await expect(result).toHaveCount(1);
    await expect(result).toHaveAttribute("data-public-result-face", "private", { timeout: 20_000 });
    await expect(result).toHaveAttribute("data-public-result-layout", "placed");
    await expect(result).toBeVisible();
    const settlementEventId = await result.getAttribute("data-public-result-event-id");
    expect(settlementEventId).toBeTruthy();
    const display = page.locator(`[data-public-card-display="true"][data-public-card-settlement-event-id="${settlementEventId}"]`);
    await expect(display).toHaveCount(1);
    await expect(display).toHaveAttribute("data-public-card-settlement-outcome", "STEAL_RESOLVED");
    await expect(display).toHaveAttribute("data-public-card-ready", "true");
    const h4 = page.locator(`[data-public-card-announcement="true"][data-public-h4-event-id="${settlementEventId}"][data-public-card-announcement-event-id="${settlementEventId}"]`);
    await expect(h4).toHaveCount(1);
    await expect(h4).toHaveAttribute("data-public-card-announcement-delivery", "VISIBLE");
    await expect(h4).toBeVisible();
    expect(await display.locator('[data-public-card-announcement="true"]').count()).toBe(0,
      "the exact settlement H4 is a sibling of the journey display in the real DOM");

    const endTurn = page.locator('[data-console-surface="local-operation"] button[data-end-turn-block-reason]');
    await expect(endTurn).toBeDisabled();
    await expect(endTurn).toHaveAttribute("data-next-operation-commit-block-reason", "current-operation-presentation-pending");
    await expect(result).toHaveCount(0, { timeout: 6_000 });
    await expect(endTurn).toBeEnabled({ timeout: 3_000 });
    await expect(endTurn).not.toHaveAttribute("data-next-operation-commit-block-reason", "current-operation-presentation-pending");

    const afterRead = await roomView(request, seed, 0);
    expect(afterRead.isMyAction).toBe(true);
    expect(afterRead.currentAction?.legalActions).toContain("play_card");
    await playCardThroughPage(page, followUp.id, "TARGET");
  } finally {
    await context.close();
  }
});

test("protected public target choices preserve clocked play and the original Attack", async ({ page, request }) => {
  test.setTimeout(90_000);
  const post = async (action, values = {}) => {
    const response = await request.post(`${API}/api/rooms`, { data: { action, ...values } });
    expect(response.status(), `${action} is accepted by the protected room`).toBe(200);
    return response.json();
  };
  const created = await request.post(`${API}/__test/canonical`, {
    data: { action: "create-protected-lobby", hostName: "Public Target Host" },
  });
  expect(created.status()).toBe(201);
  const { room: lobby, token } = await created.json();
  const code = lobby.code;
  await post("add_test_players", { code, token, count: 3, name: "Public Target Host" });
  const enabled = await post("enable_test_room", { code, token });
  await post("configure_test_hands", {
    code, token, presetId: "custom", expectedRevision: enabled.room.testHandPreset.revision,
    handsBySeat: {
      0: ["NioShield", "Lightning", "Dismantle", "Steal"],
      1: ["FrostSword", "Dismantle", "Steal", "Attack"],
      2: ["EightTrigrams", "Lightning", "Dismantle", "Steal"],
      3: ["BlueSteelSword", "Dismantle", "Steal", "Attack"],
    },
  });
  let { room } = await post("start", { code, token });
  const selectedHeroes = new Set();
  for (let i = 0; room.status === "heroes" && i < 4; i++) {
    const actor = room.players.find((player) => player.id === room.currentAction?.actorId);
    expect(Boolean(actor)).toBe(true);
    const heroId = actor.role === "Lord" ? "zhang-fei"
      : ["guan-yu", "zhao-yun", "sun-quan"].find((id) => !selectedHeroes.has(id));
    expect(room.myHeroOptions.some((option) => option.id === heroId), "the hero is a legal selection").toBe(true);
    selectedHeroes.add(heroId);
    ({ room } = await post("choose_hero", { code, token, heroId }));
  }
  expect(room.status).toBe("playing");
  const seats = [...room.players].sort((a, b) => a.seat - b.seat);
  const lord = seats.find((player) => player.role === "Lord");
  expect(Boolean(lord)).toBe(true);
  const target = lord.seat % 2 === 0 ? lord : seats[(lord.seat + 1) % 4];
  const source = seats[(target.seat + 1) % 4];
  expect(target.seat % 2).toBe(0);

  const read = async (viewerId) => {
    const query = new URLSearchParams({ code, token, testViewerId: viewerId });
    const response = await request.get(`${API}/api/rooms?${query}`, { headers: { "X-WTK-Read-Mode": "v1" } });
    expect(response.status(), "the authorized viewer read succeeds").toBe(200);
    return response.json();
  };
  const actAs = async (view, action, values = {}) => {
    expect(view.currentAction?.legalActions.includes(action), `${action} is legal for this viewer`).toBe(true);
    const windowId = view.currentAction?.negationWindowId;
    return post(action, {
      code, token, testViewerId: view.meId, ...values, ...(windowId ? { windowId } : {}),
      context: {
        actionRevision: view.actionRevision, meId: view.meId, phase: view.phase,
        pendingKind: view.pending?.kind ?? null, actorId: view.actionPlayerId,
        ...(windowId ? { windowId } : {}),
      },
    });
  };
  const waitForTurn = async (player, phase) => {
    await expect.poll(async () => {
      const view = await read(player.id);
      return view.isMyTurn && view.phase === phase && view.isMyAction;
    }, { message: `the controlled seat reaches its real ${phase} phase` }).toBe(true);
    return read(player.id);
  };
  const prepareTurn = async (player, kinds) => {
    let view = await waitForTurn(player, "draw");
    await actAs(view, "draw");
    view = await waitForTurn(player, "play");
    for (const kind of kinds) {
      const held = view.myHand.find((card) => card.kind === kind);
      expect(Boolean(held), `the setup ${kind} is in the active hand`).toBe(true);
      await actAs(view, "play_card", { cardId: held.id });
      view = await waitForTurn(player, "play");
    }
    await actAs(view, "end_turn");
  };
  if (lord.id !== target.id) {
    const weapon = lord.seat === 1 ? "FrostSword" : "BlueSteelSword";
    await prepareTurn(lord, [weapon]);
  }
  await prepareTurn(target, [target.seat === 0 ? "NioShield" : "EightTrigrams", "Lightning"]);
  const sourceBeforeDraw = await waitForTurn(source, "draw");
  const attack = sourceBeforeDraw.myHand.find((card) => card.kind === "Attack");
  const roots = ["Dismantle", "Steal"].map((kind) => sourceBeforeDraw.myHand.find((card) => card.kind === kind));
  await actAs(sourceBeforeDraw, "draw");
  await waitForTurn(source, "play");
  const targetView = await read(target.id);
  const targetPublic = targetView.players.find((player) => player.id === target.id);
  const choices = [targetPublic.equipmentCards.find((card) => card.kind === "NioShield" || card.kind === "EightTrigrams"),
    targetPublic.judgementCards.find((card) => card.kind === "Lightning")];
  expect(Boolean(attack && roots.every(Boolean) && choices.every(Boolean)), "the real setup exposes the required physical cards").toBe(true);

  const scopedRead = (rootEventId = null, zone = null, selectedId = null) => async (response) => {
    const req = response.request();
    if (!response.url().startsWith(`${API}/api/rooms?`) || req.method() !== "GET" || response.status() !== 200
      || req.headers()["x-wtk-read-mode"] !== "v1" || req.headers()["if-none-match"]) return false;
    try {
      const view = await response.json();
      if (view.meId !== source.id) return false;
      if (!rootEventId) return true;
      const proofs = zone === "equipment" ? view.presentationSnapshot?.dismantleSettlements : view.presentationSnapshot?.stealSettlements;
      return Boolean(proofs?.some((proof) => proof.rootEventId === rootEventId && proof.affectedCardFace?.id === selectedId));
    } catch { return false; }
  };
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(({ code, token, name }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
  }, { code, token, name: lobby.hostName ?? "Public Target Host" });
  await page.goto(API);
  await expect(page.locator(".game-shell")).toBeVisible();
  const dock = page.locator(".local-player-dock");
  if (await dock.getAttribute("data-player-anchor") !== source.id) {
    await page.getByTestId(`test-view-switch-${source.id}`).click();
  }
  await expect(dock).toHaveAttribute("data-player-anchor", source.id);
  let instance;
  const passNegation = async () => {
    for (let i = 0; i < 12; i++) {
      const view = await read(source.id);
      if (!view.currentAction?.negationWindowId) return;
      let passed = false;
      for (const seat of seats) {
        const viewer = await read(seat.id);
        if (viewer.currentAction?.negationWindowId && viewer.currentAction.legalActions.includes("decline_response")) {
          await actAs(viewer, "decline_response");
          passed = true;
          break;
        }
      }
      if (!passed) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("The authorized Negation window did not settle within the bounded actions.");
  };
  const readPairedTargetScope = (revision, cardId) => page.evaluate(({ code, viewer, revision, cardId }) => {
    const shell = document.querySelector(".game-shell");
    const key = shell && Object.keys(shell).find((name) => name.startsWith("__reactFiber$"));
    let fiber = key ? shell[key] : null;
    while (fiber && !fiber.memoizedProps?.roomSessionStore) fiber = fiber.return;
    const pair = fiber?.memoizedProps?.roomSessionStore?.getPairedSnapshot();
    const room = pair?.room, view = pair?.sessionView, action = room?.currentAction;
    return {
      epoch: view?.epoch ?? null, instance: view?.instance ?? null,
      matches: Boolean(view?.active && Number.isSafeInteger(view.epoch) && view.instance
        && view.roomCode === code && room?.code === code && view.viewerId === viewer && room.meId === viewer
        && room.actionRevision === revision && action?.kind === "target_card" && action.actorId === viewer
        && action.legalActions?.includes("choose_target_card") && action.targetCardSelection?.eligibleKeys?.includes(cardId)),
    };
  }, { code, viewer: source.id, revision, cardId });
  let alignmentStage = null, alignmentSequence = 0, latestAlignmentRead = null;
  const observeAlignmentRead = async (response) => {
    const index = alignmentStage;
    const req = response.request();
    if (index === null || req.method() !== "GET" || !response.url().startsWith(`${API}/api/rooms?`)
      || req.headers()["x-wtk-read-mode"] !== "v1") return;
    const query = new URL(req.url()).searchParams;
    if (query.get("code") !== code || query.get("token") !== token || query.get("testViewerId") !== source.id) return;
    if (response.status() === 304) return;
    const sequence = ++alignmentSequence;
    latestAlignmentRead = { sequence, matches: false };
    const headers = response.headers();
    const body = response.status() === 200 ? await response.json().catch(() => null) : null;
    if (alignmentStage !== index || latestAlignmentRead?.sequence !== sequence) return;
    const action = body?.currentAction;
    const serverNow = Number(headers["x-wtk-server-now"]);
    latestAlignmentRead = { sequence, instance: headers["x-wtk-room-instance"] ?? null, revision: body?.actionRevision,
      matches: Boolean(headers["x-wtk-read-mode"] === "v1" && headers["x-wtk-room-instance"]
        && Number.isSafeInteger(serverNow) && serverNow > 0 && body?.code === code && body.meId === source.id
        && action?.kind === "target_card" && action.actorId === source.id && action.legalActions?.includes("choose_target_card")
        && action.targetCardSelection?.eligibleKeys?.includes(choices[index].id)) };
  };
  page.on("response", observeAlignmentRead);
  try {
  for (let i = 0; i < roots.length; i++) {
    alignmentStage = i;
    latestAlignmentRead = null;
    const initialRead = i === 0 ? page.waitForResponse(scopedRead()) : null;
    await test.step(`Play protected ${i === 0 ? "Dismantle" : "Steal"}`, () =>
      playCardThroughPage(page, roots[i].id, target.name, { confirmTimeout: 20_000 }));
    await passNegation();
    await expect.poll(async () => (await read(source.id)).currentAction?.kind,
      { message: "the source owns the real public target choice" }).toBe("target_card");
    if (initialRead) {
      const initialHeaders = await (await initialRead).allHeaders();
      instance = initialHeaders["x-wtk-room-instance"];
      expect(Boolean(initialHeaders["x-wtk-read-mode"] === "v1" && instance && Number(initialHeaders["x-wtk-server-now"]) > 0),
        "the public choice has a negotiated instance and server clock").toBe(true);
    }
    const decision = await read(source.id);
    const root = decision.presentationSnapshot?.rootAction;
    expect(root?.semantics).toBe("PROVEN");
    expect(decision.currentAction.targetCardSelection.eligibleKeys.includes(choices[i].id)).toBe(true);
    let fixedScope = null;
    await expect.poll(async () => {
      const read = latestAlignmentRead;
      if (!read?.matches || read.revision !== decision.actionRevision || read.instance !== instance) return false;
      const pair = await readPairedTargetScope(decision.actionRevision, choices[i].id);
      if (latestAlignmentRead !== read || !pair.matches || pair.instance !== read.instance) return false;
      fixedScope = { epoch: pair.epoch, instance: pair.instance };
      return true;
    }, { timeout: 20_000, message: "the mounted target and authorized v1 read share one current scope" }).toBe(true);
    const requireFixedScope = async () => {
      const pair = await readPairedTargetScope(decision.actionRevision, choices[i].id);
      const read = latestAlignmentRead;
      if (!fixedScope || !pair.matches || pair.epoch !== fixedScope.epoch || pair.instance !== fixedScope.instance
        || !read?.matches || read.revision !== decision.actionRevision || read.instance !== fixedScope.instance) {
        throw new Error("The selected target's session scope is no longer current.");
      }
    };
    const title = i === 0 ? "Burning Bridge" : "Steal";
    const zone = i === 0 ? "equipment" : "judgement";
    const pool = page.locator(".card-pool-panel--actor-target-select");
    const stage = page.locator(".card-pool-target-stage[data-target-card-choice-action-revision]");
    const confirm = pool.getByRole("button", { name: `Confirm ${title} selection`, exact: true });
    const recentReads = [];
    let clickReturned = false;
    let postCount = 0;
    let postMatches = false;
    let postResponse = null;
    let proofResponse = null;
    const isChoicePost = (req) => {
      if (req.url() !== `${API}/api/rooms` || req.method() !== "POST") return false;
      try { return req.postDataJSON()?.action === "choose_target_card"; } catch { return false; }
    };
    const observeRequest = (req) => {
      if (!isChoicePost(req)) return;
      postCount += 1;
      const payload = req.postDataJSON();
      postMatches = payload.targetCardZone === zone && payload.targetCardId === choices[i].id;
    };
    const matchesProof = scopedRead(root.rootEventId, zone, choices[i].id);
    const observeRead = async (response) => {
      const req = response.request();
      if (isChoicePost(req)) { postResponse = response; return; }
      if (!response.url().startsWith(`${API}/api/rooms?`) || req.method() !== "GET") return;
      const headers = response.headers();
      const instanceMatches = Boolean(instance && headers["x-wtk-room-instance"] === instance);
      const hasProof = instanceMatches && await matchesProof(response).catch(() => false);
      if (hasProof) proofResponse = response;
      recentReads.push({ status: response.status(), v1: req.headers()["x-wtk-read-mode"] === "v1", instanceMatches, hasProof });
      if (recentReads.length > 4) recentReads.shift();
    };
    page.on("request", observeRequest);
    page.on("response", observeRead);
    let selectionStage = "align";
    let submission;
    let successorResponse;
    let domProbe = null;
    try {
      expect(typeof decision.actionRevision).toBe("string");
      await expect(pool).toHaveAccessibleName(`${title} target card selection`);
      await expect(stage).toHaveAttribute("data-target-card-choice-action-revision", decision.actionRevision);
      await expect(stage).toHaveAttribute("data-target-card-pool-ready", "true");
      selectionStage = "select";
      await pool.getByRole("tab", { name: i === 0 ? "EQUIPMENT (1)" : "JUDGEMENT (1)" }).click();
      const choiceName = i === 0
        ? (choices[i].kind === "NioShield" ? "Equipment: Nio Shield" : "Equipment: Eight Trigrams Formation")
        : "Judgement: Lightning";
      const choice = pool.getByRole("button", { name: choiceName, exact: true });
      await choice.click();
      selectionStage = "selection-scope";
      await requireFixedScope();
      await expect(choice).toHaveAttribute("aria-pressed", "true");
      selectionStage = "confirm-ready";
      await expect(pool.locator(".card-pool-decision-footer__count")).toHaveText("1 / 1 selected", { timeout: 3_000 });
      await expect(confirm).toBeEnabled({ timeout: 3_000 });
      domProbe = await confirm.evaluateHandle((button, expected) => {
        const stageSelector = ".card-pool-target-stage[data-target-card-choice-action-revision]";
        const panelSelector = ".card-pool-panel--actor-target-select";
        const firstStage = button.closest(stageSelector);
        const count = () => document.querySelector(`${panelSelector} .card-pool-decision-footer__count`)?.textContent?.trim();
        const paired = () => {
          const shell = document.querySelector(".game-shell");
          const key = shell && Object.keys(shell).find((name) => name.startsWith("__reactFiber$"));
          let fiber = key ? shell[key] : null;
          while (fiber && !fiber.memoizedProps?.roomSessionStore) fiber = fiber.return;
          return fiber?.memoizedProps?.roomSessionStore?.getPairedSnapshot() ?? null;
        };
        const scope = () => {
          const pair = paired();
          const room = pair?.room;
          const view = pair?.sessionView;
          const action = room?.currentAction;
          return {
            present: Boolean(pair && room && view),
            paired: Boolean(room && view?.active && room.code === expected.code && view.roomCode === expected.code
              && room.meId === view.viewerId),
            epochMatches: Boolean(view && view.epoch === expected.epoch),
            instanceMatches: Boolean(view?.instance && view.instance === expected.instance),
            viewerMatches: Boolean(view?.viewerId === expected.viewer && room?.meId === expected.viewer),
            actionMatches: Boolean(action?.kind === "target_card" && action.actorId === expected.viewer
              && action.legalActions?.includes("choose_target_card") && room?.actionRevision === expected.revision),
            eligibleMatches: Boolean(action?.targetCardSelection?.eligibleKeys?.includes(expected.card)),
          };
        };
        const evidence = { initiallyComplete: count() === "1 / 1 selected", clickCaptured: false,
          sameButton: false, completeAtClick: false, stageReplaced: false, stageRemoved: false,
          clearedAfterComplete: false, atClick: null, atFirstChange: null };
        const sample = () => {
          const stage = document.querySelector(stageSelector);
          const replaced = Boolean(stage && firstStage && stage !== firstStage);
          const removed = Boolean(firstStage && !firstStage.isConnected && !stage);
          const cleared = evidence.initiallyComplete && count() === "0 / 1 selected";
          evidence.stageReplaced ||= replaced;
          evidence.stageRemoved ||= removed;
          evidence.clearedAfterComplete ||= cleared;
          if (!evidence.atFirstChange && (replaced || removed || cleared)) evidence.atFirstChange = scope();
        };
        const onClick = (event) => {
          const target = event.target instanceof Element ? event.target.closest('button[data-pool-action="confirm"]') : null;
          if (!target?.closest(panelSelector)) return;
          evidence.clickCaptured = true;
          evidence.sameButton = target === button;
          evidence.completeAtClick = count() === "1 / 1 selected";
          evidence.atClick = scope();
          document.removeEventListener("click", onClick, true);
        };
        const observer = new MutationObserver(sample);
        observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true,
          attributes: true, attributeFilter: ["data-target-card-choice-action-revision", "data-target-card-pool-ready"] });
        document.addEventListener("click", onClick, true);
        let stopped = false;
        return { clickScope() { return evidence.atClick; }, stop() {
          if (!stopped) {
            sample();
            observer.disconnect();
            document.removeEventListener("click", onClick, true);
            stopped = true;
          }
          return evidence;
        } };
      }, { code, viewer: source.id, instance: fixedScope.instance, epoch: fixedScope.epoch,
        revision: decision.actionRevision, card: choices[i].id });
      selectionStage = "confirm-scope";
      await requireFixedScope();
      selectionStage = "confirm-click";
      await confirm.click({ timeout: 3_000 });
      clickReturned = true;
      const clickScope = await domProbe.evaluate((probe) => probe.clickScope());
      selectionStage = "click-scope";
      if (!clickScope?.present || !clickScope.paired || !clickScope.epochMatches || !clickScope.instanceMatches
        || !clickScope.viewerMatches || !clickScope.actionMatches || !clickScope.eligibleMatches) {
        throw new Error("The target scope changed before the confirm click.");
      }
      selectionStage = "post-response";
      await expect.poll(() => Boolean(postResponse), { timeout: 20_000, message: "the choice POST returns" }).toBe(true);
      expect(postCount, "exactly one choice was sent").toBe(1);
      expect(postMatches, "the sent choice matches the selected physical card").toBe(true);
      expect(postResponse.status(), "the choice POST succeeds").toBe(200);
      selectionStage = "successor-proof";
      await expect.poll(() => Boolean(proofResponse), { timeout: 20_000, message: "the scoped physical successor is read" }).toBe(true);
      submission = postResponse;
      successorResponse = proofResponse;
    } catch {
      const domEvidence = domProbe ? await domProbe.evaluate((probe) => probe.stop()).catch(() => null) : null;
      const latest = await read(source.id).catch(() => null);
      const ui = await page.evaluate(({ expectedRevision, latestRevision }) => {
        const stage = document.querySelector(".card-pool-target-stage[data-target-card-choice-action-revision]");
        const panel = document.querySelector(".card-pool-panel--actor-target-select");
        const revision = stage?.getAttribute("data-target-card-choice-action-revision");
        const zone = panel?.querySelector("[data-active-zone]")?.getAttribute("data-active-zone");
        const count = panel?.querySelector(".card-pool-decision-footer__count")?.textContent?.match(/^(\d+) \/ (\d+) selected$/);
        return { stagePresent: Boolean(stage), ready: stage?.getAttribute("data-target-card-pool-ready") === "true",
          revisionMatchesExpected: Boolean(revision && revision === expectedRevision),
          revisionMatchesLatest: Boolean(revision && revision === latestRevision),
          zone: ["hand", "equipment", "judgement"].includes(zone ?? "") ? zone : null,
          selected: count ? Number(count[1]) : null,
          confirmEnabled: Boolean(panel?.querySelector("button.primary:not(:disabled)")) };
      }, { expectedRevision: decision.actionRevision, latestRevision: latest?.actionRevision }).catch(() => null);
      throw new Error(`Public target ${selectionStage} diagnostic: ${JSON.stringify({ ui, recentReads, domEvidence,
        clickReturned, postCount, postMatches, postStatus: postResponse?.status() ?? null, proofSeen: Boolean(proofResponse),
        sameRevision: Boolean(latest && latest.actionRevision === decision.actionRevision),
        sameRoot: Boolean(latest && latest.presentationSnapshot?.rootAction?.rootEventId === root.rootEventId),
        ownsDecision: latest?.currentAction?.kind === "target_card",
        choiceEligible: Boolean(latest?.currentAction?.targetCardSelection?.eligibleKeys?.includes(choices[i].id)) })}`);
    } finally {
      if (domProbe) {
        await domProbe.evaluate((probe) => probe.stop()).catch(() => {});
        await domProbe.dispose().catch(() => {});
      }
      page.off("request", observeRequest);
      page.off("response", observeRead);
    }
    expect(submission.ok(), "the public choice is accepted").toBe(true);
    expect(JSON.parse(submission.request().postData() ?? "{}")).toMatchObject({
      action: "choose_target_card", targetCardZone: zone, targetCardId: choices[i].id,
    });
    const headers = await successorResponse.allHeaders();
    expect(headers["x-wtk-read-mode"] === "v1" && headers["x-wtk-room-instance"] === instance && Number(headers["x-wtk-server-now"]) > 0,
      "the full authorized successor uses the same instance and a server clock").toBe(true);
    const successor = await successorResponse.json();
    const proof = (i === 0 ? successor.presentationSnapshot.dismantleSettlements : successor.presentationSnapshot.stealSettlements)
      .find((entry) => entry.rootEventId === root.rootEventId);
    expect(proof).toMatchObject({
      semantics: "PROVEN", sourceId: source.id, targetId: target.id, sourceZone: zone,
      destinationZone: i === 0 ? "discard" : "hand", destinationOwnerId: i === 0 ? null : source.id,
      affectedCardFace: { id: choices[i].id },
    });
    expect(successor.myHand.some((card) => card.id === choices[i].id)).toBe(i === 1);
    const observer = await read(target.id);
    const ownReceipts = successor.timeline.filter((event) => event.privateHandTransfer?.rootEventId === root.rootEventId);
    const observerReceipts = observer.timeline.filter((event) => event.privateHandTransfer?.rootEventId === root.rootEventId);
    expect(ownReceipts.length).toBe(i === 1 ? 1 : 0);
    expect(observerReceipts.length).toBe(0);
    expect(JSON.stringify({ players: successor.players, presentation: successor.presentationSnapshot }).includes(attack.id),
      "the unplayed private Attack is absent from public presentation").toBe(false);
    await expect(page.locator(`[data-hand-card-id="${attack.id}"] .game-card`)).toBeVisible();
    const endTurn = page.locator('[data-console-surface="local-operation"] button.end');
    await expect(endTurn).toBeEnabled({ timeout: 20_000 });
    await expect(endTurn).not.toHaveAttribute("data-next-operation-commit-block-reason", "current-operation-presentation-pending");
  }
  } finally {
    alignmentStage = null;
    page.off("response", observeAlignmentRead);
  }

  await test.step("Continue with the original Attack", () =>
    playCardThroughPage(page, attack.id, target.name, { confirmTimeout: 20_000 }));
  await expect.poll(async () => {
    const view = await read(target.id);
    return view.currentAction?.legalActions.includes("decline_response") ?? false;
  }, { message: "the original Attack reaches the target's response" }).toBe(true);
  const response = await read(target.id);
  await actAs(response, "decline_response");
  await expect.poll(async () => (await read(target.id)).players.find((player) => player.id === target.id).hp,
    { message: "the original Attack resolves against the selected target" }).toBe(targetView.players.find((player) => player.id === target.id).hp - 1);
});
