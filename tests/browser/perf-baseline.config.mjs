import { defineConfig } from "@playwright/test";
import baseConfig from "./playwright.config.mjs";

const viewport = { width: 390, height: 844 };
const workerServers = baseConfig.webServer.filter((server) => server.command === "node tests/browser/worker-server.mjs");

if (workerServers.length !== 1) throw new Error("PERF baseline requires exactly one existing Worker webServer.");

export default defineConfig({
  ...baseConfig,
  testDir: ".",
  testMatch: "**/perf-baseline.spec.mjs",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [["line"]],
  outputDir: "test-results/perf-baseline",
  use: {
    ...baseConfig.use,
    baseURL: "http://127.0.0.1:3137",
    browserName: "chromium",
    viewport,
    deviceScaleFactor: 1,
    isMobile: false,
    headless: true,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  webServer: [{ ...workerServers[0], reuseExistingServer: false }],
});
