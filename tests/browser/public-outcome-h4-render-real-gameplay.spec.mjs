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
        case "duplicate": {
          const duplicate = element.cloneNode(true);
          if (duplicate instanceof HTMLElement) duplicate.dataset.publicCardAnnouncementDelivery = "VISIBLE";
          element.parentElement?.append(duplicate);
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
    if (caseName === "duplicate") clone?.remove();
    if (caseName === "wrong-owner") element.dataset.publicH4Owner = owner;
    if (caseName === "wrong-event") element.dataset.publicH4EventId = eventId;
    delete element.dataset.ux3HotfixH4Case;
    delete window.__ux3HotfixH4MutationBackup;
  }, mode);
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
    const shiftConsoleSeam = async (viewer, consoleOffset) => viewer.evaluate((offset) => {
      const table = document.querySelector(".play-table");
      const consoleGuidance = document.querySelector(".local-player-dock .console-guidance");
      if (!(table instanceof HTMLElement) || !(consoleGuidance instanceof HTMLElement)) throw new Error("PAC reflow anchors are missing");
      table.style.transformOrigin = "top left";
      table.style.transform = "translate(6px, 4px) scale(0.98)";
      consoleGuidance.style.transform = `translateY(${offset}px)`;
      const bounds = table.getBoundingClientRect();
      return { left: bounds.left, top: bounds.top, scaleX: bounds.width / table.offsetWidth, scaleY: bounds.height / table.offsetHeight };
    }, consoleOffset);
    const actorGeometry = await shiftConsoleSeam(page, -14);
    expect(actorGeometry.left).not.toBe(0);
    expect(actorGeometry.top).not.toBe(0);
    expect(actorGeometry.scaleX).not.toBeCloseTo(1, 2);
    expect(actorGeometry.scaleY).not.toBeCloseTo(1, 2);
    const actorPac = page.locator(".play-table [data-public-activity-chip='true']");
    await expect(actorPac).toHaveAttribute("data-public-activity-layout", "shared-safe-reflow", { timeout: 10_000 });
    await expect.poll(async () => {
      const trace = await page.evaluate(() => JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null"));
      return trace?.entries?.findLast((entry) => entry.stage === "public-activity-shared-transition"
        && entry.data?.reason === "same-scene-safe-reflow" && entry.data?.eventId === rootEvent.id)?.data ?? null;
    }).toMatchObject({ reason: "same-scene-safe-reflow", eventId: rootEvent.id, publicCardId: attack.id, viewerId: attacker.id });
    const reflowTrace = await page.evaluate((eventId) => {
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return trace?.entries?.findLast((entry) => entry.stage === "public-activity-shared-transition"
        && entry.data?.reason === "same-scene-safe-reflow" && entry.data?.eventId === eventId)?.data ?? null;
    }, rootEvent.id);
    const pacGeometry = await actorPac.evaluate((chip) => {
      const table = chip.closest(".play-table");
      const tableRect = table.getBoundingClientRect();
      const chipRect = chip.getBoundingClientRect();
      const scaleX = tableRect.width / table.offsetWidth;
      const scaleY = tableRect.height / table.offsetHeight;
      return {
        client: { left: chipRect.left, top: chipRect.top, right: chipRect.right, bottom: chipRect.bottom, width: chipRect.width, height: chipRect.height },
        local: { left: (chipRect.left - tableRect.left) / scaleX - table.clientLeft, top: (chipRect.top - tableRect.top) / scaleY - table.clientTop },
        styled: { left: Number.parseFloat(chip.style.left), top: Number.parseFloat(chip.style.top) },
      };
    });
    expect(reflowTrace.rect).toMatchObject({ left: expect.any(Number), top: expect.any(Number), right: expect.any(Number), bottom: expect.any(Number) });
    for (const edge of ["left", "top", "right", "bottom"]) expect(Math.abs(reflowTrace.rect[edge] - pacGeometry.client[edge])).toBeLessThan(2);
    expect(Math.abs(pacGeometry.local.left - pacGeometry.styled.left)).toBeLessThan(2);
    expect(Math.abs(pacGeometry.local.top - pacGeometry.styled.top)).toBeLessThan(2);

    const defenderGeometry = await shiftConsoleSeam(defenderPage, -14);
    expect(defenderGeometry.scaleX).not.toBeCloseTo(1, 2);
    expect(defenderGeometry.scaleY).not.toBeCloseTo(1, 2);
    const defenderPac = defenderPage.locator(".play-table [data-public-activity-chip='true']");
    await expect(defenderPac).toHaveAttribute("data-public-activity-layout", "shared-safe-reflow", { timeout: 10_000 });
    await assertNoRendererFailure(defenderPage, defenderFailures);

    const defenderState = await stateFor(request, room, defender);
    expect(defenderState.currentAction.legalActions).toContain("respond");
    const answered = await postAcceptedAction(request, room, defender, { action: "respond", cardId: dodge.id });
    const responseEvent = answered.room.timeline.find((event) => event.type === "card" && event.card?.id === dodge.id);
    expect(responseEvent).toBeTruthy();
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
  const sourceFailures = watchRendererFailures(page);
  const observerFailures = watchRendererFailures(observerPage);
  try {
    const source = await openPlayer(page, room, 0);
    const negator = room.players[1];
    const passer = room.players[2];
    const observer = await openPlayer(observerPage, room, 3);
    const played = await postAcceptedAction(request, room, source, { action: "play_card", cardId: drawTwo.id });
    const rootEvent = played.room.timeline.find((event) => event.type === "card" && event.card?.id === drawTwo.id);
    const rootWindowId = played.room.currentAction?.negationWindowId;
    expect(rootEvent).toBeTruthy();
    expect(rootWindowId).toBeTruthy();
    const heldRootWindow = await request.post(`${API}/__test/negation-window-clock`, {
      data: { code: room.code, windowId: rootWindowId, mode: "hold" },
    });
    expect(heldRootWindow.ok()).toBeTruthy();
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
        await expect(journey).toHaveAttribute("data-public-card-journey-reveal-started-at", /.+/);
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
    const source = await openPlayer(sourcePage, room, 0, { trace: false });
    const observer = await openPlayer(observerPage, room, 2, { trace: false });
    const target = await openPlayer(targetPage, room, 3, { trace: false });
    await expect(targetPage.getByTestId(`test-view-switch-${observer.id}`)).toBeVisible();
    const hiddenResultStyle = await targetPage.addStyleTag({
      content: ".public-result-card[data-public-result-event-id] { opacity: 0 !important; }",
    });
    await targetPage.evaluate(() => {
      window.__ux3PrivateResultSeenWrites = [];
      const originalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("wtk:private-acquisition-result:v1:")) window.__ux3PrivateResultSeenWrites.push(key);
        return originalSetItem.call(this, key, value);
      };
    });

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

    await targetPage.getByTestId(`test-view-switch-${observer.id}`).click();
    await expect(targetPage.locator(`.local-player-dock[data-player-anchor="${observer.id}"]`)).toBeVisible();
    const switchedObserverResult = targetPage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(switchedObserverResult).toHaveAttribute("data-public-result-face", "anonymous-back", { timeout: 15_000 });
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBeNull();
    await targetPage.waitForTimeout(180);
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope),
      "the unmounted hidden result must not leave a stale animation-frame callback").toBeNull();

    const observerResult = observerPage.locator(`[data-public-result-event-id="${settlement.id}"]`);
    await expect(observerResult).toHaveAttribute("data-public-result-face", "anonymous-back", { timeout: 15_000 });
    await expect(observerResult).not.toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    await expect(observerPage.locator(".public-result-card-layer")).toHaveAttribute("aria-label", "Concealed Hand card result; identity hidden");
    const observerLeaks = await observerPage.evaluate(({ cardId, key }) => ({
      body: document.body.innerText.includes(cardId),
      accessibility: [...document.querySelectorAll("[aria-label]")].some((element) => element.getAttribute("aria-label")?.includes(cardId)),
      scopeInDom: document.body.innerHTML.includes(key),
      scopeStored: Object.keys(sessionStorage).includes(key),
    }), { cardId: acquiredCard.id, key: scope });
    expect(observerLeaks).toEqual({ body: false, accessibility: false, scopeInDom: false, scopeStored: false });
    const observerProjection = await stateFor(request, room, observer);
    expect(observerProjection.privateStealParticipantResult).toBeNull();
    expect(JSON.stringify(observerProjection)).not.toContain(acquiredCard.id);
    await assertNoRendererFailure(observerPage, observerFailures);

    await targetPage.getByTestId(`test-view-switch-${target.id}`).click();
    await expect(targetPage.locator(`.local-player-dock[data-player-anchor="${target.id}"]`)).toBeVisible();
    await expect(targetResult).toHaveAttribute("data-public-result-face", "private");
    expect(await targetPage.evaluate((key) => sessionStorage.getItem(key), scope)).toBeNull();
    await hiddenResultStyle.evaluate((style) => style.remove());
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

    await targetPage.getByTestId(`test-view-switch-${observer.id}`).click();
    await expect(switchedObserverResult).toHaveAttribute("data-public-result-face", "anonymous-back");
    await expect(switchedObserverResult).not.toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    await targetPage.getByTestId(`test-view-switch-${target.id}`).click();
    await expect(targetResult).toHaveAttribute("data-public-result-face", "anonymous-back");
    await expect(targetResult).not.toHaveAttribute("data-public-result-card-id", acquiredCard.id);
    expect(await targetPage.evaluate((key) => window.__ux3PrivateResultSeenWrites.filter((entry) => entry === key).length, scope)).toBe(1);
    const observerPageProjection = await stateFor(request, room, observer);
    expect(observerPageProjection.privateStealParticipantResult).toBeNull();
  } finally {
    await Promise.all([targetPage.close(), sourcePage.close(), observerPage.close()]);
  }
});

test("visible-H4 equipment holds fail closed for unsafe paint, identity, connection, or duplicates", async ({ browser, request }) => {
  test.setTimeout(180_000);
  const cases = ["hidden", "opacity-zero", "display-none", "hidden-ancestor", "disconnected", "duplicate", "wrong-owner", "wrong-event"];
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

        if (mode === "duplicate") {
          await expect(page.locator(`[data-public-h4-event-id="${event.id}"]`)).toHaveCount(2);
        } else if (mode === "disconnected") {
          await expect(page.locator(`[data-public-card-announcement-event-id="${event.id}"]`)).toHaveCount(0);
        } else if (mode === "wrong-owner") {
          await expect(page.locator(`[data-public-card-announcement-event-id="${event.id}"]`)).toHaveAttribute("data-public-h4-owner", "WrongOwner");
        } else if (mode === "wrong-event") {
          await expect(page.locator(`[data-public-card-announcement-event-id="${event.id}"]`)).toHaveAttribute("data-public-h4-event-id", "wrong-event");
        }

        await expect.poll(async () => {
          const diagnostic = await page.evaluate((eventId) => {
            const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
            const journey = [...document.querySelectorAll(".public-card-journey-card")]
              .find((element) => element.getAttribute("data-public-card-journey-event-id") === eventId);
            const h4Copies = [...document.querySelectorAll("[data-public-card-announcement-event-id]")]
              .filter((element) => element.getAttribute("data-public-card-announcement-event-id") === eventId)
              .map((element) => {
                const rect = element.getBoundingClientRect();
                let paintEnabled = element.isConnected && rect.width > 0 && rect.height > 0;
                for (let ancestor = element; paintEnabled && ancestor instanceof HTMLElement; ancestor = ancestor.parentElement) {
                  const style = getComputedStyle(ancestor);
                  paintEnabled = style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0.01;
                }
                return {
                  owner: element.getAttribute("data-public-h4-owner"),
                  h4EventId: element.getAttribute("data-public-h4-event-id"),
                  delivery: element.getAttribute("data-public-card-announcement-delivery"),
                  paintEnabled,
                };
              });
            const revealFailures = trace?.entries?.filter((entry) => entry.stage === "public-stage-reveal-first-paint"
              && entry.data?.eventId === eventId).slice(-6).map((entry) => ({
              reason: entry.data?.reason ?? null,
              h4Visible: entry.data?.h4Visible ?? null,
              timerStatus: entry.data?.timerStatus ?? null,
            })) ?? [];
            const validMatchingH4 = h4Copies.filter((copy) => copy.owner === "PublicCardDisplay" && copy.h4EventId === eventId);
            return {
              hasMatchingH4Failure: revealFailures.some((entry) => entry.reason === "matching-h4-not-paint-enabled"),
              providerRejected: h4Copies.length > 1 || validMatchingH4.length !== 1 || !validMatchingH4[0]?.paintEnabled,
              validMatchingVisibleCount: validMatchingH4.filter((copy) => copy.paintEnabled).length,
              revealFailures,
              provider: {
                scope: document.querySelector(".play-table")?.getAttribute("data-public-stage-layout-scope") ?? null,
                status: document.querySelector(".play-table")?.getAttribute("data-public-stage-layout-status") ?? null,
                phase: document.querySelector(".play-table")?.getAttribute("data-public-stage-layout-phase") ?? null,
                generation: document.querySelector(".play-table")?.getAttribute("data-public-stage-layout-generation") ?? null,
              },
              journey: journey ? {
                phase: journey.getAttribute("data-public-card-journey-phase"),
                layoutPending: journey.getAttribute("data-public-card-journey-layout-pending"),
                revealStarted: Boolean(journey.getAttribute("data-public-card-journey-reveal-started-at")),
              } : null,
              h4Copies,
            };
          }, event.id);
          return {
            ...diagnostic,
            pageErrors: rendererFailuresByPage.get(page)?.pageErrorDetails ?? [],
          };
        }, { timeout: 15_000 }).toMatchObject({ providerRejected: true });
        await page.waitForTimeout(4_250);
        await expect(journey).toHaveAttribute("data-public-card-journey-phase", "reveal");
        expect(await journey.getAttribute("data-public-card-journey-reveal-started-at")).toBeNull();
        const heldH4State = await page.evaluate((eventId) => {
          const copies = [...document.querySelectorAll("[data-public-card-announcement-event-id]")]
            .filter((element) => element.getAttribute("data-public-card-announcement-event-id") === eventId);
          const valid = copies.filter((element) => element.getAttribute("data-public-h4-owner") === "PublicCardDisplay"
            && element.getAttribute("data-public-h4-event-id") === eventId);
          const visible = valid.filter((element) => {
            const rect = element.getBoundingClientRect();
            let paintEnabled = element.isConnected && rect.width > 0 && rect.height > 0;
            for (let ancestor = element; paintEnabled && ancestor instanceof HTMLElement; ancestor = ancestor.parentElement) {
              const style = getComputedStyle(ancestor);
              paintEnabled = style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0.01;
            }
            return paintEnabled;
          }).length;
          return { copyCount: copies.length, validVisibleCount: visible };
        }, event.id);
        expect(heldH4State.copyCount).toBe(mode === "disconnected" ? 0 : mode === "duplicate" ? 2 : 1);
        expect(heldH4State.validVisibleCount).toBe(mode === "duplicate" ? 2 : 0);
        await assertNoRendererFailure(page, failures);
        const trace = await page.evaluate(() => JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null"));
        expect(JSON.stringify(trace)).not.toContain(actor.token);
        expect(JSON.stringify(trace)).not.toContain(privateCard.id);
        if (mode === "duplicate") {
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
        await expect(page.locator(`[data-public-zone-transition-event-id="${event.id}"]`)).toHaveCount(1);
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
    await page.addStyleTag({ content: `
      body[data-ux3-hide-public-h4="true"] .public-card-display:has([data-public-h4-event-id]) { opacity: 0 !important; }
    ` });
    await page.evaluate(() => { document.body.dataset.ux3HidePublicH4 = "true"; });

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
    await expect(ownerJourney).toHaveCount(1);
    await expect(ownerFrame).not.toBeVisible();
    expect(await ownerJourney.getAttribute("data-public-card-journey-reveal-started-at")).toBeNull();
    await page.waitForTimeout(4_200);
    await expect(ownerJourney).toHaveCount(1);
    await expect(ownerJourney).toHaveAttribute("data-public-card-journey-phase", "reveal");
    expect(await ownerJourney.getAttribute("data-public-card-journey-reveal-started-at")).toBeNull();
    const hiddenAncestorTrace = await page.evaluate((eventId) => {
      const trace = JSON.parse(sessionStorage.getItem("wtk.game-ux-trace.document.v2") ?? "null");
      return trace?.entries?.filter((entry) => entry.stage === "public-stage-reveal-first-paint"
        && entry.data?.eventId === eventId && entry.data?.reason === "matching-h4-not-paint-enabled") ?? [];
    }, event.id);
    expect(hiddenAncestorTrace.length).toBeGreaterThan(0);
    const roundedFailureRect = hiddenAncestorTrace[0].data.frame;
    if (Array.isArray(roundedFailureRect)) {
      expect(roundedFailureRect).toHaveLength(4);
      expect(roundedFailureRect.every((value) => Number.isFinite(value) && Math.round(value * 2) / 2 === value)).toBe(true);
    } else {
      expect(roundedFailureRect).toMatchObject({ left: expect.any(Number), top: expect.any(Number), right: expect.any(Number), bottom: expect.any(Number) });
      expect(["left", "top", "right", "bottom"].every((edge) => Number.isFinite(roundedFailureRect[edge]))).toBe(true);
    }

    await page.evaluate(() => { delete document.body.dataset.ux3HidePublicH4; });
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
    await targetPage.close();
  }
});
