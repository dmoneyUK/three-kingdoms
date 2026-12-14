import { expect, test } from "@playwright/test";

const API = "http://127.0.0.1:3137";
const secretDrawIds = ["ux3-log01-private-peach", "ux3-log01-private-dodge"];
const harvest = { id: "ux3-log01-harvest", kind: "BumperHarvest", suit: "♥", rank: "3" };
const publicEquipment = { id: "ux3-log01-public-equipment", kind: "BlueSteelSword", suit: "♠", rank: "2" };
const deck = [
  { id: secretDrawIds[0], kind: "Peach", suit: "♦", rank: "8" },
  { id: secretDrawIds[1], kind: "Dodge", suit: "♣", rank: "9" },
  { id: "ux3-log01-harvest-pool-1", kind: "Attack", suit: "♠", rank: "7" },
  { id: "ux3-log01-harvest-pool-2", kind: "Duel", suit: "♥", rank: "10" },
  { id: "ux3-log01-harvest-pool-3", kind: "Attack", suit: "♦", rank: "J" },
  { id: "ux3-log01-harvest-pool-4", kind: "Duel", suit: "♣", rank: "Q" },
  { id: "ux3-log01-harvest-pool-5", kind: "Attack", suit: "♥", rank: "K" },
  { id: "ux3-log01-harvest-pool-6", kind: "Duel", suit: "♦", rank: "A" },
  { id: "ux3-log01-harvest-pool-7", kind: "Attack", suit: "♣", rank: "2" },
  { id: "ux3-log01-harvest-pool-8", kind: "Duel", suit: "♠", rank: "5" },
];

async function seedGame(request) {
  const response = await request.post(`${API}/__test/seed-playing-game`, {
    data: {
      phase: "draw",
      turnSeat: 0,
      players: [
        { name: "HISTORY SOURCE", role: "Lord", hero: "cao-cao", hp: 4, maxHp: 4, hand: [harvest, publicEquipment] },
        { name: "HISTORY OBSERVER", role: "Loyalist", hero: "sun-quan", hp: 4, maxHp: 4, hand: [] },
        { name: "HISTORY THIRD", role: "Rebel", hero: "guo-jia", hp: 4, maxHp: 4, hand: [] },
        { name: "HISTORY FOURTH", role: "Renegade", hero: "zhou-yu", hp: 4, maxHp: 4, hand: [] },
      ],
      deck,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

async function openViewer(page, seed, playerIndex) {
  const player = seed.players[playerIndex];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(({ code, token, name }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
  }, { code: seed.code, token: player.token, name: player.name });
  await page.goto(`${API}/`);
  await expect(page.locator(".game-shell")).toBeVisible();
  await expect(page.locator(`.local-player-dock[data-player-anchor="${player.id}"]`)).toBeVisible();
}

async function readRoom(request, seed, playerIndex) {
  const player = seed.players[playerIndex];
  const response = await request.get(`${API}/api/rooms?${new URLSearchParams({ code: seed.code, token: player.token })}`);
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

async function expandGameMessages(page) {
  const systemMenu = page.getByRole("button", { name: "System menu" });
  await expect(systemMenu).toHaveAttribute("aria-expanded", "false");
  await systemMenu.click();
  const messages = page.locator("aside.game-messages");
  const toggle = messages.getByRole("button", { name: "Expand game messages" });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(messages.getByText("Observed public messages in this session; some messages may be missing.", { exact: true })).toBeVisible();
  return messages.locator(".stage-system-game-messages-list");
}

test("accepted local Worker history shows public play and Harvest completion to distinct viewers, never private draw data", async ({ page, request, browser }) => {
  test.setTimeout(90_000);
  const seed = await seedGame(request);
  const observerPage = await browser.newPage();
  try {
    const initialSource = await readRoom(request, seed, 0);
    expect(initialSource.phase).toBe("draw");
    expect(initialSource.currentAction?.legalActions).toContain("draw");

    const draw = await request.post(`${API}/api/rooms`, {
      data: { action: "draw", code: seed.code, token: seed.players[0].token },
    });
    expect(draw.ok(), await draw.text()).toBeTruthy();
    const afterDraw = await readRoom(request, seed, 0);
    expect(afterDraw.myHand.map(({ id }) => id)).toEqual([harvest.id, publicEquipment.id, ...secretDrawIds]);
    expect(afterDraw.phase).toMatch(/^play/);

    await Promise.all([openViewer(page, seed, 0), openViewer(observerPage, seed, 1)]);
    const sourceMessages = await expandGameMessages(page);
    const observerMessages = await expandGameMessages(observerPage);

    const equipped = await request.post(`${API}/api/rooms`, {
      data: { action: "play_card", code: seed.code, token: seed.players[0].token, cardId: publicEquipment.id },
    });
    expect(equipped.ok(), await equipped.text()).toBeTruthy();

    const play = await request.post(`${API}/api/rooms`, {
      data: { action: "play_card", code: seed.code, token: seed.players[0].token, cardId: harvest.id },
    });
    expect(play.ok(), await play.text()).toBeTruthy();

    let finalSource = null;
    for (let attempt = 0; attempt < seed.players.length * 4; attempt += 1) {
      finalSource = await readRoom(request, seed, 0);
      const timeline = finalSource.timelineHistory ?? finalSource.timeline ?? [];
      if (timeline.some((entry) => entry?.type === "message" && entry.message === "Bumper Harvest finishes resolving.")) break;

      const action = finalSource.currentAction;
      if (action?.kind === "response") {
        const windowId = action.negationWindowId;
        expect(windowId, "the actual response window supplies its current server identity").toBeTruthy();
        let passCount = 0;
        for (let responderIndex = 0; responderIndex < seed.players.length; responderIndex += 1) {
          const responder = seed.players[responderIndex];
          const responderView = await readRoom(request, seed, responderIndex);
          if (responderView.currentAction?.negationWindowId !== windowId
            || !responderView.currentAction?.legalActions?.includes("decline_response")) continue;
          const passed = await request.post(`${API}/api/rooms`, {
            data: {
              action: "decline_response",
              code: seed.code,
              token: responder.token,
              context: {
                actionRevision: responderView.actionRevision,
                meId: responder.id,
                phase: "response",
                pendingKind: "response",
                windowId,
              },
            },
          });
          expect(passed.ok(), await passed.text()).toBeTruthy();
          passCount += 1;
        }
        if (passCount === 0) {
          const expired = await request.post(`${API}/__test/negation-window-clock`, {
            data: { code: seed.code, windowId, mode: "expire" },
          });
          expect(expired.ok(), await expired.text()).toBeTruthy();
          expect(await expired.json()).toMatchObject({ adjusted: true });
          const advanced = await request.post(`${API}/api/rooms`, {
            data: { action: "advance_timers", code: seed.code, token: seed.players[0].token },
          });
          expect(advanced.ok(), await advanced.text()).toBeTruthy();
        }
        continue;
      }
      expect(action?.kind, JSON.stringify({ phase: finalSource.phase, action, pendingHarvest: finalSource.pendingHarvest })).toBe("harvest");
      const actorIndex = seed.players.findIndex(({ id }) => id === action.actorId);
      expect(actorIndex, "the current server-authorized Harvest actor is in this room").toBeGreaterThanOrEqual(0);
      const actorView = await readRoom(request, seed, actorIndex);
      expect(actorView.isMyAction).toBe(true);
      expect(actorView.currentAction?.kind).toBe("harvest");
      expect(actorView.currentAction?.legalActions).toContain("choose_harvest");
      const cardId = actorView.pendingHarvest?.availableIds?.[0];
      expect(cardId, "the actual local Worker exposes a current legal pool choice to its actor").toBeTruthy();
      const choice = await request.post(`${API}/api/rooms`, {
        data: { action: "choose_harvest", code: seed.code, token: seed.players[actorIndex].token, cardId },
      });
      expect(choice.ok(), await choice.text()).toBeTruthy();
    }

    expect(finalSource, "the source view is read from the local Worker/D1 after each committed choice").toBeTruthy();
    const finalTimeline = finalSource.timelineHistory ?? finalSource.timeline ?? [];
    expect(finalTimeline.some((entry) => entry?.type === "message" && entry.message === "Bumper Harvest finishes resolving.")).toBe(true);

    for (const [viewerPage, messages] of [[page, sourceMessages], [observerPage, observerMessages]]) {
      await expect(messages).toContainText("Bumper Harvest finishes resolving.", { timeout: 20_000 });
      await expect(messages).toContainText(/HISTORY SOURCE equips .*Blue Steel Sword/);
      const renderedMessages = await messages.innerText();
      expect(renderedMessages).not.toContain("draws 2 cards");
      expect(renderedMessages).not.toMatch(/ux3-log01-private-(?:peach|dodge)/i);
      const geometry = await viewerPage.evaluate(() => {
        const trigger = document.querySelector(".stage-system-menu-trigger");
        const popup = document.querySelector(".stage-system-menu-actions");
        const triggerBox = trigger?.getBoundingClientRect();
        const popupBox = popup?.getBoundingClientRect();
        return {
          viewportWidth: innerWidth,
          pageWidth: document.documentElement.scrollWidth,
          trigger: triggerBox ? { width: triggerBox.width, height: triggerBox.height, left: triggerBox.left, right: triggerBox.right } : null,
          popup: popupBox ? { left: popupBox.left, right: popupBox.right } : null,
          rows: document.querySelectorAll("#stage-system-game-messages-list > p").length,
        };
      });
      expect(geometry.trigger?.width).toBeGreaterThanOrEqual(44);
      expect(geometry.trigger?.height).toBeGreaterThanOrEqual(44);
      expect(geometry.trigger?.left).toBeGreaterThanOrEqual(0);
      expect(geometry.trigger?.right).toBeLessThanOrEqual(geometry.viewportWidth);
      expect(geometry.popup?.left).toBeGreaterThanOrEqual(0);
      expect(geometry.popup?.right).toBeLessThanOrEqual(geometry.viewportWidth);
      expect(geometry.pageWidth).toBeLessThanOrEqual(geometry.viewportWidth);
      expect(geometry.rows).toBeLessThanOrEqual(50);
    }

    for (const viewerPage of [page, observerPage]) {
      await viewerPage.setViewportSize({ width: 1440, height: 900 });
      await expect(viewerPage.locator(".stage-system-game-messages-list")).toContainText("Bumper Harvest finishes resolving.");
      const width = await viewerPage.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(1440);
    }
  } finally {
    await observerPage.close();
  }
});
