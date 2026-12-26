import { expect, test } from "@playwright/test";

const API = process.env.GAME_TEST_URL ?? "http://127.0.0.1:3137";

test("local protected lobby negotiates and refreshes after a host write", async ({ page }) => {
  test.setTimeout(60_000);
  const created = await page.request.post(`${API}/__test/canonical`, {
    data: { action: "create-protected-lobby", hostName: "Lobby Read Host" },
  });
  expect(created.status()).toBe(201);
  const { token, room } = await created.json();
  await page.addInitScript(({ code, token }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name: "Lobby Read Host" }));
  }, { code: room.code, token });
  const reads = [];
  page.on("response", (response) => {
    const request = response.request();
    if (new URL(response.url()).pathname !== "/api/rooms") return;
    const headers = request.headers();
    reads.push({ method: request.method(), status: response.status(), mode: headers["x-wtk-read-mode"] ?? null,
      viewer: new URL(request.url()).searchParams.has("testViewerId"),
      conditional: Boolean(headers["if-none-match"]), responseMode: response.headers()["x-wtk-read-mode"] ?? null });
  });
  const negotiated = (response) => response.request().method() === "GET"
    && new URL(response.url()).pathname === "/api/rooms"
    && response.request().headers()["x-wtk-read-mode"] === "v1";
  const first = page.waitForResponse((response) => negotiated(response) && response.status() === 200, { timeout: 25_000 })
    .catch(() => { throw new Error(`No negotiated lobby response; sanitized reads: ${JSON.stringify(reads)}`); });
  await page.goto(`${API}/`);
  await expect(page.locator("body")).toHaveAttribute("data-wtk-local-room-read", "v1");
  await expect(page.locator(".lobby-shell")).toBeVisible();
  const full = await first;
  const headers = await full.allHeaders();
  expect(headers["x-wtk-room-instance"]).toMatch(/^[0-9a-f]{64}$/);
  expect(headers["x-wtk-server-now"]).toMatch(/^\d+$/);
  expect(headers["cache-control"]).toBe("private, no-store");
  const unchanged = await page.waitForResponse((response) => negotiated(response) && response.status() === 304);
  const unchangedHeaders = await unchanged.allHeaders();
  expect(unchanged.request().headers()["if-none-match"]).toBe(headers.etag);
  expect(unchangedHeaders.etag).toBe(headers.etag);
  expect(unchangedHeaders["x-wtk-room-instance"]).toBe(headers["x-wtk-room-instance"]);
  expect(unchangedHeaders["x-wtk-server-now"]).toMatch(/^\d+$/);
  await expect(page.locator(".lobby-actions")).toContainText("1 / 6 players");

  const afterWrite = page.waitForResponse((response) => negotiated(response) && response.status() === 200
    && !response.request().headers()["if-none-match"]);
  const write = page.waitForResponse((response) => response.request().method() === "POST"
    && new URL(response.url()).pathname === "/api/rooms"
    && response.request().postDataJSON()?.action === "add_bot");
  await page.getByRole("button", { name: "+ Bot", exact: true }).click();
  expect((await write).status()).toBe(201);
  const fresh = await afterWrite;
  const freshHeaders = await fresh.allHeaders();
  expect(freshHeaders["x-wtk-room-instance"]).toBe(headers["x-wtk-room-instance"]);
  expect(freshHeaders.etag).not.toBe(headers.etag);
  await expect(page.locator(".lobby-actions")).toContainText("2 / 6 players");
});

test("Host Game reaches the production page with server-generated match authority", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${API}/`);
  await expect(page.locator(".entry-title")).toContainText("4–6 players");
  await page.getByPlaceholder("Enter your name").fill("ROOM FLOW TEST");
  await page.getByRole("button", { name: "Host Game" }).click();

  await expect(page.locator(".lobby-shell")).toBeVisible();
  await expect(page.locator(".seat-grid .seat")).toHaveCount(6);
  await expect(page.locator(".lobby-actions")).toContainText("1 / 6 players");
  await page.getByRole("button", { name: /Add 3 Test Players/ }).click();
  await expect(page.locator(".lobby-actions")).toContainText("4 / 6 players");
  await page.getByRole("button", { name: "Start game" }).click();
  await expect(page.locator(".hero-shell")).toBeVisible();

  let finalRoom;
  for (let selection = 0; selection < 4; selection += 1) {
    const firstCandidate = page.getByRole("button", { name: /^Select / }).first();
    await expect(firstCandidate).toBeVisible();
    await expect(firstCandidate).toBeEnabled();
    await firstCandidate.click();
    const confirm = page.getByRole("button", { name: /^Confirm / });
    const responsePromise = page.waitForResponse((response) => {
      if (response.url() !== `${API}/api/rooms` || response.request().method() !== "POST") return false;
      try { return JSON.parse(response.request().postData() ?? "{}").action === "choose_hero"; }
      catch { return false; }
    });
    await confirm.click();
    const heroResponse = await responsePromise;
    expect(heroResponse.ok(), `hero selection ${selection + 1} must be accepted`).toBe(true);
    const result = await heroResponse.json();
    finalRoom = result.room;
    expect(finalRoom.players.filter((player) => player.generalReady)).toHaveLength(selection + 1);
    expect(finalRoom.status).toBe(selection === 3 ? "playing" : "heroes");
    if (selection < 3) {
      const projectedOptionIds = finalRoom.myHeroOptions.map((hero) => hero.id);
      await expect.poll(async () => page.locator(".hero-choice-grid [data-hero-id]").evaluateAll((elements) => elements.map((element) => element.getAttribute("data-hero-id")))).toEqual(projectedOptionIds);
    }
  }

  expect(finalRoom.currentAction).toBeTruthy();
  expect(finalRoom.actionRevision).toBeTruthy();
  await expect(page.locator(".game-shell")).toBeVisible();
  await expect(page.locator(`[data-player-anchor="${finalRoom.meId}"]`)).toBeVisible();
});
