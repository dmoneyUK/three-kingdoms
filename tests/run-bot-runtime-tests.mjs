import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const requested = new Set(process.argv.slice(2));
const mode = requested.has("--hero-normal-paced") ? "hero-normal-paced"
  : requested.has("--d83-normal-paced") ? "d83-normal-paced"
  : requested.has("--runtime") ? "runtime" : requested.has("--cards") ? "cards" : "all";
const files = mode === "d83-normal-paced"
  ? ["tests/d83-normal-paced-smoke.test.mjs"]
  : mode === "runtime" || mode === "hero-normal-paced"
    ? ["tests/api/bot-runtime-integration.test.mjs"]
    : mode === "cards"
      ? ["tests/api/bot-card-scenarios.test.mjs"]
      : ["tests/api/bot-runtime-integration.test.mjs", "tests/api/bot-card-scenarios.test.mjs"];
const localEnv = { ...process.env, CLOUDFLARE_ENV: "ai-staging", WRANGLER_LOG_PATH: process.env.WRANGLER_LOG_PATH ?? ".wrangler/bot-runtime-build.log" };
for (const key of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CF_API_TOKEN", "CF_ACCOUNT_ID"]) delete localEnv[key];

const buildStarted = performance.now();
const build = spawnSync("npm", ["run", "build"], { cwd: root, env: localEnv, encoding: "utf8", timeout: 60_000 });
process.stdout.write(build.stdout ?? "");
process.stderr.write(build.stderr ?? "");
if (build.status !== 0) {
  process.exitCode = build.status ?? 1;
  throw new Error(`The isolated local AI Staging Worker build failed (${build.error?.message ?? build.signal ?? build.status}).`);
}
const config = JSON.parse(readFileSync(new URL("../dist/server/wrangler.json", import.meta.url), "utf8"));
if (config.targetEnvironment !== "ai-staging" || config.name !== "three-kingdoms-ai-staging"
  || config.d1_databases?.[0]?.database_name !== "three-kingdoms-ai-staging-db"
  || config.queues?.producers?.[0]?.binding !== "BOT_CONTINUATIONS"
  || config.queues?.consumers?.[0]?.max_batch_size !== 1
  || config.durable_objects?.bindings?.[0]?.name !== "BOT_PROGRESS_DO") {
  throw new Error("Refusing Bot runtime tests: generated config is not the isolated AI Staging Worker/D1/Queue/DO target.");
}
console.log(`Bot runtime local staging build: ${(performance.now() - buildStarted).toFixed(0)}ms; no remote deploy command is used.`);

const port = Number(process.env.GAME_TEST_PORT ?? 3157);
const inspectorPort = Number(process.env.GAME_TEST_INSPECTOR_PORT ?? 9257);
const testEnv = {
  ...localEnv,
  GAME_TEST_AI_STAGING_RUNTIME: "1",
  GAME_TEST_FILES: files.join(","),
  GAME_TEST_PORT: String(port),
  GAME_TEST_URL: `http://127.0.0.1:${port}`,
  GAME_TEST_INSPECTOR_PORT: String(inspectorPort),
};
if (mode !== "d83-normal-paced" && mode !== "hero-normal-paced") testEnv.GAME_TEST_BOT_FAST_PACING = "true";
else delete testEnv.GAME_TEST_BOT_FAST_PACING;
// Keep the ten-second local smoke deterministic while still using the normal
// canonical deck, real Bot decisions, and automatic Worker/D1/DO/Queue path.
testEnv.GAME_TEST_BOT_DECK_SEED = "aip-d76-c07-v1";
// This dedicated local shard creates multiple four-Bot rooms in one D1; the
// regular API suite separately verifies the default hourly cap.
testEnv.GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT = "true";
delete testEnv.CLOUDFLARE_ENV;
if (process.env.GAME_TEST_NAME_PATTERN) testEnv.GAME_TEST_NAME_PATTERN = process.env.GAME_TEST_NAME_PATTERN;
if (mode === "d83-normal-paced") {
  testEnv.GAME_TEST_BOT_TIMING_SUMMARY = "true";
  testEnv.GAME_TEST_BOT_TIMING_EXPECT_HEROES = "8";
}
if (mode === "hero-normal-paced") testEnv.GAME_TEST_BOT_TIMING_SUMMARY = "true";
const runner = spawn(process.execPath, ["tests/run-tests.mjs"], { cwd: root, env: testEnv, stdio: "inherit" });
const code = await new Promise((resolve, reject) => {
  runner.once("error", reject);
  runner.once("exit", (status, signal) => resolve(status ?? (signal ? 1 : 0)));
});
process.exit(Number(code));
