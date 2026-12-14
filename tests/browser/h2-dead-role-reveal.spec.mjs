import { expect, test } from "@playwright/test";

async function replaceFixtureRoom(page, { status, phase, targetAlive, targetHp, targetRole, targetName, targetIsTestPlayer = false, targetIsBot = false, targetBotStatus = "waiting_for_human" }) {
  await page.evaluate(({ status, phase, targetAlive, targetHp, targetRole, targetName, targetIsTestPlayer, targetIsBot, targetBotStatus }) => {
    window.__updateBrowserRoom((room) => ({
      ...room,
      status,
      phase,
      players: room.players.map((player) => player.id === "p2"
        ? { ...player, name: targetName, alive: targetAlive, hp: targetHp, role: targetRole, isTestPlayer: targetIsTestPlayer, isBot: targetIsBot, botStatus: targetIsBot ? targetBotStatus : undefined, isHost: false }
        : player),
    }));
  }, { status, phase, targetAlive, targetHp, targetRole, targetName, targetIsTestPlayer, targetIsBot, targetBotStatus });
}

async function roleGeometry(page) {
  return page.locator('[data-player-anchor="p2"]').evaluate((seat) => {
    const role = seat.querySelector(".opponent-public-role");
    const name = seat.querySelector(".opponent-player-name");
    const target = seat.querySelector(".opponent-hero-target");
    const heroCard = seat.querySelector(".opponent-hero-card");
    const botStatus = seat.querySelector(".bot-status-chip");
    const lordBadge = seat.querySelector(".opponent-lord-badge");
    const seatRect = seat.getBoundingClientRect();
    const heroCardRect = heroCard.getBoundingClientRect();
    const roleRect = role.getBoundingClientRect();
    const nameRect = name.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const botStatusRect = botStatus?.getBoundingClientRect() ?? null;
    const lordBadgeRect = lordBadge?.getBoundingClientRect() ?? null;
    const sample = document.elementFromPoint(roleRect.left + roleRect.width / 2, roleRect.top + roleRect.height / 2);
    const overlaps = (left, right) => Boolean(left && right && left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top);
    return {
      role: { left: roleRect.left, right: roleRect.right, top: roleRect.top, bottom: roleRect.bottom, width: roleRect.width, height: roleRect.height },
      seat: { left: seatRect.left, right: seatRect.right, top: seatRect.top, bottom: seatRect.bottom },
      heroCard: { left: heroCardRect.left, right: heroCardRect.right, top: heroCardRect.top, bottom: heroCardRect.bottom },
      name: { left: nameRect.left, right: nameRect.right, top: nameRect.top, bottom: nameRect.bottom, title: name.title },
      botStatus: botStatusRect && { left: botStatusRect.left, right: botStatusRect.right, top: botStatusRect.top, bottom: botStatusRect.bottom },
      lordBadge: lordBadgeRect && { left: lordBadgeRect.left, right: lordBadgeRect.right, top: lordBadgeRect.top, bottom: lordBadgeRect.bottom },
      target: { left: targetRect.left, right: targetRect.right, top: targetRect.top, bottom: targetRect.bottom, width: targetRect.width, height: targetRect.height },
      tagName: role.tagName,
      tabIndex: role.tabIndex,
      pointerEvents: getComputedStyle(role).pointerEvents,
      clipped: role.scrollWidth > role.clientWidth || role.scrollHeight > role.clientHeight,
      roleNameOverlap: roleRect.left < nameRect.right && roleRect.right > nameRect.left && roleRect.top < nameRect.bottom && roleRect.bottom > nameRect.top,
      roleBotStatusOverlap: overlaps(roleRect, botStatusRect),
      roleLordBadgeOverlap: overlaps(roleRect, lordBadgeRect),
      insideSeat: roleRect.left >= seatRect.left && roleRect.right <= seatRect.right && roleRect.top >= seatRect.top && roleRect.bottom <= seatRect.bottom,
      insideHeroCard: roleRect.left >= heroCardRect.left && roleRect.right <= heroCardRect.right && roleRect.top >= heroCardRect.top && roleRect.bottom <= heroCardRect.bottom,
      hitTargetAtRole: sample?.classList.contains("opponent-hero-target") ?? false,
    };
  });
}

async function targetGeometry(page) {
  return page.locator('[data-player-anchor="p2"] .opponent-hero-target').evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });
}

test("UX3-ROLE-REVEAL-01 renders passive public identity at phone and desktop sizes", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/tests/browser/fixture.html?state=normal&count=4&equipmentCase=empty");
  await expect(page.locator(".game-shell")).toBeVisible();

  const mobileTargetBefore = await targetGeometry(page);
  await replaceFixtureRoom(page, {
    status: "playing", phase: "dying", targetAlive: true, targetHp: 0, targetRole: "Rebel",
    targetName: "A Very Long Defeated Opponent Name",
  });
  await expect(page.locator('[data-player-anchor="p2"] .opponent-public-role')).toHaveCount(0);
  await replaceFixtureRoom(page, {
    status: "playing", phase: "play", targetAlive: false, targetHp: 0, targetRole: "Lord",
    targetName: "A Very Long Defeated Opponent Name", targetIsBot: true,
  });
  const mobileRole = page.getByLabel("Public role: Lord", { exact: true });
  await expect(mobileRole).toBeVisible();
  await expect(mobileRole).toHaveText("Lord");
  await expect(page.getByTestId("bot-status-p2")).toBeVisible();
  await expect(page.locator('[data-player-anchor="p2"] .opponent-lord-badge')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("role-reveal-mobile-390x844.png"), fullPage: true });

  const mobileGeometry = await roleGeometry(page);
  expect(mobileGeometry.insideSeat).toBe(true);
  expect(mobileGeometry.insideHeroCard).toBe(true);
  expect(mobileGeometry.roleNameOverlap).toBe(false);
  expect(mobileGeometry.roleBotStatusOverlap).toBe(false);
  expect(mobileGeometry.roleLordBadgeOverlap).toBe(false);
  expect(mobileGeometry.clipped).toBe(false);
  expect(mobileGeometry.tagName).toBe("SPAN");
  expect(mobileGeometry.tabIndex).toBeLessThan(0);
  expect(mobileGeometry.pointerEvents).toBe("none");
  expect(mobileGeometry.hitTargetAtRole).toBe(true);
  expect(mobileGeometry.name.title).toBe("A Very Long Defeated Opponent Name");
  const mobileTargetAfter = await targetGeometry(page);
  expect(mobileTargetAfter).toEqual(mobileTargetBefore);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/tests/browser/fixture.html?state=normal&count=10&equipmentCase=empty");
  await expect(page.locator(".game-shell")).toBeVisible();
  await replaceFixtureRoom(page, {
    status: "finished", phase: "play", targetAlive: true, targetHp: 2, targetRole: "Loyalist",
    targetName: "A Very Long Finished Opponent Name",
  });
  const desktopRole = page.getByLabel("Public role: Loyalist", { exact: true });
  await expect(desktopRole).toBeVisible();
  await expect(desktopRole).toHaveText("Loyalist");
  await page.screenshot({ path: testInfo.outputPath("role-reveal-desktop-1440x1000.png"), fullPage: true });

  const desktopGeometry = await roleGeometry(page);
  expect(desktopGeometry.insideSeat).toBe(true);
  expect(desktopGeometry.roleNameOverlap).toBe(false);
  expect(desktopGeometry.clipped).toBe(false);
  expect(desktopGeometry.pointerEvents).toBe("none");
  expect(desktopGeometry.hitTargetAtRole).toBe(true);
  expect(desktopGeometry.name.title).toBe("A Very Long Finished Opponent Name");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/tests/browser/fixture.html?state=normal&count=4&equipmentCase=empty");
  await replaceFixtureRoom(page, {
    status: "playing", phase: "play", targetAlive: true, targetHp: 3, targetRole: "Rebel",
    targetName: "Switch Candidate", targetIsTestPlayer: true,
  });
  await expect(page.locator('[data-player-anchor="p2"] .opponent-public-role')).toHaveCount(0);
  await page.getByTestId("test-view-switch-p2").click();
  await expect(page.locator('.local-player-dock[data-player-anchor="p2"]')).toBeVisible();
  await expect(page.locator(".local-hero-role")).toHaveAccessibleName("Role: Rebel");
  await expect(page.locator(".opponent-public-role")).toHaveCount(0);
});
