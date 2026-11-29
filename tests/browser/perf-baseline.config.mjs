import { defineConfig, chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";
import baseConfig from "./playwright.config.mjs";

const apiOrigin = "http://127.0.0.1:3137";
const viewport = { width: 390, height: 844 };

export default defineConfig({
  ...baseConfig,
  testDir: ".",
  testMatch: "**/perf-baseline.spec.mjs",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  globalSetup: fileURLToPath(import.meta.url),
  reporter: [["line"]],
  outputDir: "test-results/perf-baseline",
  use: {
    ...baseConfig.use,
    browserName: "chromium",
    viewport,
    deviceScaleFactor: 1,
    isMobile: false,
    headless: true,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  webServer: baseConfig.webServer.map((server) => ({ ...server, reuseExistingServer: false })),
});

export async function globalSetup() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: false });
  try {
    const response = await context.request.post(`${apiOrigin}/__test/seed-playing-game`, {
      data: {
        phase: "play",
        turnSeat: 1,
        players: [
          { name: "PERF WARMUP ONE", role: "Lord", hero: "guan-yu", hp: 4, maxHp: 4, hand: [] },
          { name: "PERF WARMUP TWO", role: "Loyalist", hero: "simayi", hp: 4, maxHp: 4, hand: [] },
          { name: "PERF WARMUP THREE", role: "Rebel", hero: "zhao-yun", hp: 4, maxHp: 4, hand: [] },
          { name: "PERF WARMUP FOUR", role: "Renegade", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [] },
        ],
      },
    });
    if (!response.ok()) throw new Error("seed");
    const room = await response.json();
    const viewer = room.players[0];
    const page = await context.newPage();
    await page.addInitScript(({ code, token, name }) => {
      localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
    }, { code: room.code, token: viewer.token, name: viewer.name });
    await page.goto(`${apiOrigin}/`);
    await page.waitForSelector(".game-shell", { state: "visible", timeout: 15_000 });
    await page.reload();
    await page.waitForSelector(".game-shell", { state: "visible", timeout: 15_000 });
    await page.close();
  } catch {
    throw new Error("UX3 performance warmup failed.");
  } finally {
    await context.close();
    await browser.close();
  }
}
