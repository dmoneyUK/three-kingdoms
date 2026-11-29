import { defineConfig } from "@playwright/test";
import baseConfig from "./playwright.config.mjs";

const viewport = { width: 390, height: 844 };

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
