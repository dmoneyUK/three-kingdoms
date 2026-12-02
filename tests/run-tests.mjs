import { spawn } from "node:child_process";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseTestTimings } from "./test-timing.mjs";

const port = Number(process.env.GAME_TEST_PORT ?? 3137);
const inspectorPort = Number(process.env.GAME_TEST_INSPECTOR_PORT ?? (port + 6000));
const url = process.env.GAME_TEST_URL ?? `http://localhost:${port}`;
const wranglerCli = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
let server = null;
let output = "";
const testStatePath = mkdtempSync(join(tmpdir(), "three-kingdoms-test-state-"));
const discoveredApiTestFiles = readdirSync(new URL("./api/", import.meta.url))
  .filter((file) => file.endsWith(".test.mjs"))
  .sort()
  .map((file) => `tests/api/${file}`);
const requestedApiTestFiles = process.env.GAME_TEST_FILES?.split(",").filter(Boolean);
const apiTestFiles = requestedApiTestFiles?.length ? requestedApiTestFiles : discoveredApiTestFiles;

// Apply the same tracked migrations the production deploy uses before the API
// suite creates a room. Every run gets a fresh OS temp directory and never
// touches a developer's persistent .wrangler database.
const migration = spawnSync(process.execPath, [wranglerCli, "d1", "migrations", "apply", "three-kingdoms-db", "--local", "--persist-to", testStatePath, "-c", "dist/server/wrangler.json"], { cwd: new URL("../", import.meta.url), env: { ...process.env }, encoding: "utf8" });
if (migration.status !== 0) {
  rmSync(testStatePath, { recursive: true, force: true });
  throw new Error(`Failed to initialize local D1 for tests.\n${migration.stdout}\n${migration.stderr}`);
}

const wranglerArgs = [wranglerCli, "dev", "-c", "dist/server/wrangler.json", "--assets", "dist/client", "--port", String(port), "--inspector-port", String(inspectorPort), "--local", "--persist-to", testStatePath, "--var", "WTK_TEST_CAPABILITIES:1", "--var", "BOT_DEMO_ENABLED:true"];
if (process.env.GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT === "true") wranglerArgs.push("--var", "BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT:true");
if (process.env.GAME_TEST_BOT_SCHEDULER_AUTOMATIC === "true") wranglerArgs.push("--var", "BOT_POSTWRITE_SCHEDULER_ENABLED:true");
wranglerArgs.push("--var", "BOT_DIAGNOSTICS_ENABLED:true", "--show-interactive-dev-session=false");
server = spawn(process.execPath, wranglerArgs, { cwd: new URL("../", import.meta.url), env: { ...process.env, GAME_TEST_STATE_PATH: testStatePath }, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", (chunk) => { output += chunk; });
server.stderr.on("data", (chunk) => { output += chunk; });

async function waitForServer() {
  if (!server) return;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw new Error(`Test server stopped early.\n${output}`);
    try { if ((await fetch(url)).ok) return; } catch { /* Server is still starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for the test server.\n${output}`);
}

try {
  await waitForServer();
  console.log("[api-test-worker] ready");
  const startedAt = performance.now();
  const tests = spawn(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1", ...apiTestFiles], { cwd: new URL("../", import.meta.url), env: { ...process.env, GAME_TEST_URL: url, GAME_TEST_STATE_PATH: testStatePath }, stdio: ["ignore", "pipe", "pipe"] });
  let testOutput = "";
  for (const stream of [tests.stdout, tests.stderr]) stream.on("data", (chunk) => { const text = chunk.toString(); testOutput += text; process.stdout.write(text); });
  process.exitCode = await new Promise((resolve) => tests.on("exit", resolve)) ?? 1;
  const durationMs = performance.now() - startedAt;
  const timings = parseTestTimings(testOutput).sort((a, b) => b.duration - a.duration);
  const testCount = Number(testOutput.match(/^\s*(?:#|ℹ)\s+tests\s+(\d+)\s*$/m)?.[1] ?? 0);
  console.log(`\nTiming: API tests=${testCount}, duration=${(durationMs / 1000).toFixed(2)}s, files=${apiTestFiles.length}`);
  console.log("Top 10 slowest API tests:");
  for (const entry of timings.slice(0, 10)) console.log(`  ${(entry.duration / 1000).toFixed(2)}s  ${entry.name}`);
  if (process.exitCode !== 0) process.stderr.write(`\nTest server output:\n${output}\n`);
} finally {
  if (server) { try { await fetch(`${url}/__test/cleanup-capabilities`); } catch { /* The server may already have exited. */ } }
  server?.kill("SIGTERM");
  rmSync(testStatePath, { recursive: true, force: true });
}

// Cloudflare's development server can leave worker handles alive in CI. Exit
// explicitly, but preserve the test result instead of masking failures.
process.exit(process.exitCode ?? 0);
