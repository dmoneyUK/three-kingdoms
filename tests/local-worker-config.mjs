import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

export const LOCAL_WORKER_PROFILES = Object.freeze(["legacy-api", "bot-runtime", "browser"]);
export const LOCAL_TEST_D1_NAME = "three-kingdoms-test-db";
export const LOCAL_TEST_D1_ID = "00000000-0000-4000-8000-000000000001";
export const LOCAL_TEST_QUEUE_NAME = "three-kingdoms-test-bot-progress";
export const LOCAL_TEST_DLQ_NAME = "three-kingdoms-test-bot-progress-dlq";
export const PRODUCTION_MIGRATION_DIRECTORY = "drizzle/production";

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_PRODUCTION_BUILD_CONFIG = resolve(REPOSITORY_ROOT, "dist/server/wrangler.json");
const PRODUCTION_WORKER_NAME = "three-kingdoms";
const PRODUCTION_D1_NAME = "three-kingdoms-db";
const PRODUCTION_D1_ID = "3151997a-f69e-4a45-ab51-9e4fd062aeb3";
const PRODUCTION_QUEUE_NAME = "three-kingdoms-bot-progress";
const PRODUCTION_DLQ_NAME = "three-kingdoms-bot-progress-dlq";
const PRODUCTION_DO_CLASS = "BotProgressAlarm";
const LOCAL_ONLY_ENV_KEYS = new Set([
  "GAME_TEST_PROFILE",
  "GAME_TEST_AI_STAGING_RUNTIME",
  "GAME_TEST_FILES",
  "GAME_TEST_PORT",
  "GAME_TEST_URL",
  "GAME_TEST_INSPECTOR_PORT",
  "GAME_TEST_NAME_PATTERN",
  "GAME_TEST_BOT_FAST_PACING",
  "GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT",
  "GAME_TEST_BOT_SCHEDULER_AUTOMATIC",
  "GAME_TEST_BOT_DECK_SEED",
  "GAME_TEST_BOT_TIMING_SUMMARY",
  "GAME_TEST_BOT_TIMING_EXPECT_HEROES",
  "GAME_TEST_EXPECT_TARGET_CARD_ISSUE_LOGS",
  "GAME_TEST_BOT_FLAGS_VARIANT",
  "GAME_TEST_A04_READER",
]);
const PROFILE_ENV_KEYS = Object.freeze({
  "legacy-api": new Set([
    "GAME_TEST_BOT_FAST_PACING",
    "GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT",
    "GAME_TEST_BOT_SCHEDULER_AUTOMATIC",
    "GAME_TEST_BOT_DECK_SEED",
  ]),
  "bot-runtime": new Set([
    "GAME_TEST_A04_READER",
    "GAME_TEST_BOT_FAST_PACING",
    "GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT",
    "GAME_TEST_BOT_DECK_SEED",
    "GAME_TEST_BOT_TIMING_SUMMARY",
    "GAME_TEST_BOT_TIMING_EXPECT_HEROES",
    "GAME_TEST_EXPECT_TARGET_CARD_ISSUE_LOGS",
    "GAME_TEST_BOT_FLAGS_VARIANT",
  ]),
  browser: new Set(),
});
const SAFE_SYSTEM_ENV_KEYS = ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "CI", "LANG", "LC_ALL", "XDG_CACHE_HOME", "NO_COLOR", "FORCE_COLOR"];

function fail(message) {
  throw new Error(`[local-worker-config] ${message}`);
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    fail(`${label} is missing or invalid JSON: ${path}`);
  }
}

function assertNoRemoteBindings(value, path = "config") {
  if (!value || typeof value !== "object") return;
  if (value.remote === true) fail(`remote:true is forbidden in ${path}.`);
  for (const [key, child] of Object.entries(value)) assertNoRemoteBindings(child, `${path}.${key}`);
}

function assertProductionBuildConfig(config, configPath) {
  if (!config || typeof config !== "object" || Array.isArray(config)) fail("the generated Worker config must be an object.");
  if (config.name !== PRODUCTION_WORKER_NAME || config.targetEnvironment !== undefined || config.env !== undefined) {
    fail("expected the default Production build for Worker three-kingdoms; staging or named-environment artifacts are rejected.");
  }
  if (config.remote === true) fail("a remote Worker target is forbidden.");
  assertNoRemoteBindings(config);
  for (const key of Object.keys(config.vars ?? {})) {
    if (/(?:token|secret|password|credential|api.?key)/i.test(key)) fail("secret-like values are not allowed in the generated Worker vars.");
  }

  const databases = config.d1_databases;
  if (!Array.isArray(databases) || databases.length !== 1) fail("the default build must contain exactly one Production D1 binding.");
  const database = databases[0];
  if (database.binding !== "DB" || database.database_name !== PRODUCTION_D1_NAME || database.database_id !== PRODUCTION_D1_ID) {
    fail("the default build D1 binding does not match the verified Production resource.");
  }
  const migrationPath = resolve(dirname(configPath), database.migrations_dir ?? "");
  if (migrationPath !== resolve(REPOSITORY_ROOT, PRODUCTION_MIGRATION_DIRECTORY) || !existsSync(migrationPath)) {
    fail("the default build must resolve its D1 migrations to drizzle/production.");
  }
  if (config.main !== "index.js" || !existsSync(resolve(dirname(configPath), config.main))) {
    fail("the default Production Worker entry must be the built dist/server/index.js.");
  }

  const durableBindings = config.durable_objects?.bindings;
  if (!Array.isArray(durableBindings) || durableBindings.length !== 1
    || durableBindings[0]?.name !== "BOT_PROGRESS_DO" || durableBindings[0]?.class_name !== PRODUCTION_DO_CLASS) {
    fail("the default build is missing the Production BotProgressAlarm binding.");
  }
  if (!Array.isArray(config.migrations)
    || !config.migrations.some((migration) => migration?.new_sqlite_classes?.includes(PRODUCTION_DO_CLASS))) {
    fail("the default build is missing the BotProgressAlarm SQLite migration.");
  }
  const producers = config.queues?.producers;
  const consumers = config.queues?.consumers;
  if (!Array.isArray(producers) || producers.length !== 1
    || producers[0]?.binding !== "BOT_CONTINUATIONS" || producers[0]?.queue !== PRODUCTION_QUEUE_NAME
    || !Array.isArray(consumers) || consumers.length !== 1
    || consumers[0]?.queue !== PRODUCTION_QUEUE_NAME || consumers[0]?.max_batch_size !== 1
    || consumers[0]?.max_batch_timeout !== 1 || consumers[0]?.max_retries !== 10
    || consumers[0]?.dead_letter_queue !== PRODUCTION_DLQ_NAME) {
    fail("the default build does not match the verified Production Queue and DLQ contract.");
  }
  return { database, migrationPath };
}

export function inspectProductionBuild(configPath = DEFAULT_PRODUCTION_BUILD_CONFIG) {
  if (!existsSync(configPath)) return { valid: false, reason: "default Production build artifact is missing." };
  try {
    const config = readJson(configPath, "default Production build artifact");
    const resources = assertProductionBuildConfig(config, configPath);
    const entryPath = resolve(dirname(configPath), config.main);
    const entryMtime = fileMtimeMs(entryPath);
    const newestSourceMtime = newestTrackedSourceMtime();
    if (newestSourceMtime > entryMtime) return { valid: false, reason: "default Production build artifact is older than tracked source files." };
    return { valid: true, config, ...resources };
  } catch (error) {
    return { valid: false, reason: error instanceof Error ? error.message.replace(/^\[local-worker-config\] /, "") : "invalid Production build artifact." };
  }
}

function fileMtimeMs(path) {
  try { return statSync(path).mtimeMs; }
  catch { return 0; }
}

function newestTrackedSourceMtime() {
  // Include modified/untracked build inputs so a standalone runtime run can
  // safely rebuild an artifact after local source edits.
  const status = spawnSync("git", ["status", "--porcelain", "-z"], { cwd: REPOSITORY_ROOT, encoding: "utf8" });
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: REPOSITORY_ROOT, encoding: "utf8" });
  if (status.status !== 0 || listed.status !== 0) return Number.POSITIVE_INFINITY;
  const sourcePaths = new Set(listed.stdout.split("\0").filter(isBuildInputPath));
  for (const entry of status.stdout.split("\0")) {
    if (entry.length >= 4) {
      const path = entry.slice(3);
      if (isBuildInputPath(path)) sourcePaths.add(path);
    }
  }
  let latest = 0;
  for (const path of sourcePaths) {
    latest = Math.max(latest, fileMtimeMs(resolve(REPOSITORY_ROOT, path)));
  }
  return latest;
}

function isBuildInputPath(path) {
  return Boolean(path) && /\.(?:ts|tsx|js|mjs|json|jsonc|css|svg)$/.test(path)
    && !/^(?:tests|docs|\.github|dist|node_modules|\.wrangler)\//.test(path);
}

export function resolveLocalWorkerProfile(sourceEnv = process.env) {
  const requested = sourceEnv.GAME_TEST_PROFILE;
  const legacyRuntimeFlag = sourceEnv.GAME_TEST_AI_STAGING_RUNTIME === "1";
  if (requested !== undefined && !LOCAL_WORKER_PROFILES.includes(requested)) {
    fail(`unknown profile ${JSON.stringify(requested)}; expected one of ${LOCAL_WORKER_PROFILES.join(", ")}.`);
  }
  if (requested && legacyRuntimeFlag && requested !== "bot-runtime") {
    fail("GAME_TEST_PROFILE conflicts with the legacy GAME_TEST_AI_STAGING_RUNTIME compatibility flag.");
  }
  if (requested) return requested;
  if (legacyRuntimeFlag) {
    console.warn("[local-worker-config] GAME_TEST_AI_STAGING_RUNTIME is deprecated; mapping it to the local bot-runtime profile.");
    return "bot-runtime";
  }
  return "legacy-api";
}

export function buildLocalProcessEnvironment(profile, sourceEnv = process.env) {
  if (!LOCAL_WORKER_PROFILES.includes(profile)) fail(`unsupported profile ${JSON.stringify(profile)}.`);
  const output = {};
  for (const key of SAFE_SYSTEM_ENV_KEYS) if (sourceEnv[key] !== undefined) output[key] = sourceEnv[key];
  if (sourceEnv.WRANGLER_LOG_PATH !== undefined) output.WRANGLER_LOG_PATH = sourceEnv.WRANGLER_LOG_PATH;
  const commonRunnerKeys = profile === "browser" ? [] : [
    "GAME_TEST_FILES", "GAME_TEST_PORT", "GAME_TEST_URL", "GAME_TEST_INSPECTOR_PORT", "GAME_TEST_NAME_PATTERN",
  ];
  for (const key of commonRunnerKeys) if (sourceEnv[key] !== undefined) output[key] = sourceEnv[key];
  for (const key of LOCAL_ONLY_ENV_KEYS) {
    if (key !== "GAME_TEST_AI_STAGING_RUNTIME" && key !== "GAME_TEST_PROFILE" && sourceEnv[key] !== undefined) output[key] = sourceEnv[key];
  }
  for (const key of [...LOCAL_ONLY_ENV_KEYS]) {
    const genericKey = ["GAME_TEST_FILES", "GAME_TEST_PORT", "GAME_TEST_URL", "GAME_TEST_INSPECTOR_PORT", "GAME_TEST_NAME_PATTERN"].includes(key);
    if (key.startsWith("GAME_TEST_") && key !== "GAME_TEST_PROFILE" && !PROFILE_ENV_KEYS[profile].has(key)
      && (!genericKey || profile === "browser")) delete output[key];
  }
  output.GAME_TEST_PROFILE = profile;
  return output;
}

function applyProfileVars(config, profile, sourceEnv) {
  const vars = {
    ...(config.vars ?? {}),
    BOT_AI_ENABLED: "false",
    BOT_DEMO_ENABLED: "true",
    BOT_TEST_MODE_ENABLED: "false",
    BOT_DIAGNOSTICS_ENABLED: profile === "browser" ? "false" : "true",
    BOT_DIAGNOSTICS_PRIVATE_STAGING: "false",
    BOT_ISSUE_DIAGNOSTICS_ENABLED: profile === "bot-runtime" ? "true" : "false",
    WTK_TEST_CAPABILITIES: "1",
    BOT_POSTWRITE_SCHEDULER_ENABLED: "false",
  };
  const demoOverride = profile === "browser" ? sourceEnv.BROWSER_BOT_DEMO_ENABLED : undefined;
  if (demoOverride !== undefined) {
    if (demoOverride !== "true" && demoOverride !== "false") fail("BROWSER_BOT_DEMO_ENABLED must be true or false when set.");
    vars.BOT_DEMO_ENABLED = demoOverride;
  }
  if (sourceEnv.GAME_TEST_BOT_FAST_PACING === "true") vars.BOT_TEST_FAST_PACING = "true";
  if (sourceEnv.GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT === "true") vars.BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT = "true";
  if (profile === "legacy-api" && sourceEnv.GAME_TEST_BOT_SCHEDULER_AUTOMATIC === "true") {
    vars.BOT_POSTWRITE_SCHEDULER_ENABLED = "true";
  }
  const seed = sourceEnv.GAME_TEST_BOT_DECK_SEED;
  if (seed !== undefined && /^[A-Za-z0-9_-]{1,64}$/.test(seed)) vars.BOT_TEST_DECK_SEED = seed;
  const flagVariant = sourceEnv.GAME_TEST_BOT_FLAGS_VARIANT;
  if (flagVariant !== undefined) {
    if (profile !== "bot-runtime") fail("GAME_TEST_BOT_FLAGS_VARIANT is available only to the bot-runtime profile.");
    if (flagVariant === "bot-demo-disabled") {
      vars.BOT_DEMO_ENABLED = "false";
      vars.BOT_TEST_MODE_ENABLED = "true";
    } else if (flagVariant === "bot-test-mode-disabled") {
      vars.BOT_DEMO_ENABLED = "true";
      vars.BOT_TEST_MODE_ENABLED = "false";
    } else {
      fail(`unsupported bot-runtime flags variant ${JSON.stringify(flagVariant)}.`);
    }
    // The real feature flags must decide the All-Bot route; test capabilities
    // would otherwise make testModeEnabled() true even when the env flag is off.
    vars.WTK_TEST_CAPABILITIES = "0";
  }
  return vars;
}

function deriveConfig(sourceConfig, profile, sourceEnv) {
  const config = structuredClone(sourceConfig);
  config.name = "three-kingdoms-test";
  delete config.env;
  delete config.targetEnvironment;
  delete config.definedEnvironments;

  const database = config.d1_databases[0];
  database.database_name = LOCAL_TEST_D1_NAME;
  database.database_id = LOCAL_TEST_D1_ID;
  database.migrations_dir = "../../drizzle/production";

  config.vars = applyProfileVars(config, profile, sourceEnv);
  if (profile === "legacy-api") {
    delete config.durable_objects;
    delete config.queues;
    delete config.migrations;
  } else {
    config.queues.producers[0].queue = LOCAL_TEST_QUEUE_NAME;
    config.queues.consumers[0].queue = LOCAL_TEST_QUEUE_NAME;
    config.queues.consumers[0].dead_letter_queue = LOCAL_TEST_DLQ_NAME;
  }
  return config;
}

function assertLocalTestConfig(config, profile) {
  assertNoRemoteBindings(config);
  if (config.name !== "three-kingdoms-test" || config.d1_databases?.length !== 1
    || config.d1_databases[0]?.binding !== "DB"
    || config.d1_databases[0]?.database_name !== LOCAL_TEST_D1_NAME
    || config.d1_databases[0]?.database_id !== LOCAL_TEST_D1_ID
    || config.d1_databases[0]?.migrations_dir !== "../../drizzle/production") {
    fail(`${profile} did not derive an isolated local D1/Worker config from the Production build.`);
  }
  if (config.d1_databases[0].database_name === PRODUCTION_D1_NAME || config.d1_databases[0].database_id === PRODUCTION_D1_ID) {
    fail(`${profile} still references the Production D1 resource.`);
  }
  if (profile === "legacy-api") {
    if (config.durable_objects || config.queues || config.migrations) fail("legacy-api must not bind Bot DO, Queue or DO migrations.");
  } else {
    const producer = config.queues?.producers?.find((entry) => entry?.binding === "BOT_CONTINUATIONS");
    const consumer = config.queues?.consumers?.find((entry) => entry?.queue === LOCAL_TEST_QUEUE_NAME);
    const durable = config.durable_objects?.bindings?.find((entry) => entry?.name === "BOT_PROGRESS_DO");
    if (producer?.queue !== LOCAL_TEST_QUEUE_NAME || consumer?.max_batch_size !== 1
      || consumer?.max_batch_timeout !== 1 || consumer?.max_retries !== 10
      || consumer?.dead_letter_queue !== LOCAL_TEST_DLQ_NAME || durable?.class_name !== PRODUCTION_DO_CLASS
      || !config.migrations?.some((migration) => migration?.new_sqlite_classes?.includes(PRODUCTION_DO_CLASS))) {
      fail(`${profile} does not retain the local BotProgressAlarm, Queue, DLQ and SQLite migration bindings.`);
    }
    if (JSON.stringify(config).includes(PRODUCTION_QUEUE_NAME) || JSON.stringify(config).includes(PRODUCTION_DLQ_NAME)) {
      fail(`${profile} still references a Production Queue or DLQ.`);
    }
  }
  const validTestCapabilities = config.vars?.WTK_TEST_CAPABILITIES === "1"
    || profile === "bot-runtime" && config.vars?.WTK_TEST_CAPABILITIES === "0";
  if (config.vars?.BOT_AI_ENABLED !== "false" || !validTestCapabilities
    || config.vars?.BOT_DIAGNOSTICS_PRIVATE_STAGING !== "false"
    || config.vars?.BOT_ISSUE_DIAGNOSTICS_ENABLED !== (profile === "bot-runtime" ? "true" : "false")) {
    fail(`${profile} has unsafe local runtime variables.`);
  }
}

function createA04ReaderEntry(baseConfigPath) {
  const readerSha = "36867b6f8397aa36af2a7934533cc88bc9eb8351";
  const directory = mkdtempSync(join(tmpdir(), "wtk-a04-reader-"));
  const entry = join(dirname(baseConfigPath), `wtk-a04-reader-${randomUUID()}.js`);
  try {
    for (const path of ["read-snapshot.ts", "read-version.ts", "canonical/read-control.ts", "canonical/types.ts"]) {
      const source = spawnSync("git", ["show", `${readerSha}:app/api/rooms/${path}`], { cwd: REPOSITORY_ROOT, encoding: "utf8" });
      if (source.status !== 0) fail("The pinned A04 reader is unavailable.");
      const target = join(directory, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, source.stdout);
    }
    const source = `
import worker from "./index.js";
export { BotProgressAlarm } from "./index.js";
import { loadVersionedReadMetadata, loadVersionedRoomSnapshot } from ${JSON.stringify(join(directory, "read-snapshot.ts"))};
export default { ...worker, async fetch(request, env, ctx) {
  const url = new URL(request.url);
  if (request.method !== "POST" || url.pathname !== "/__test/a04-reader") return worker.fetch(request, env, ctx);
  const reply = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
  if (env.WTK_TEST_CAPABILITIES !== "1" || env.WTK_A04_READER !== "1" || url.hostname !== "127.0.0.1") return reply({ kind: "denied" }, 403);
  try {
    const body = await request.json();
    if (!body || typeof body.code !== "string" || typeof body.roomUuid !== "string" || typeof body.viewerId !== "string"
      || typeof body.token !== "string" || !["shared", "negation"].includes(body.kind)) return reply({ kind: "invalid" }, 400);
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.token));
    const credentialHash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
    const scope = { code: body.code, expectedRoomId: body.roomUuid, credentialHash, requestedViewerId: body.viewerId,
      variant: { kind: "ordinary", schemaCapability: "protocol_aware", projectionSchemaVersion: "a04-local", configVariant: "a04-local" } };
    let batches = 0, writes = 0;
    const tracked = new WeakMap();
    const wrap = (raw, sql) => {
      const proxy = new Proxy(raw, { get(target, key) {
        if (key === "bind") return (...args) => wrap(target.bind(...args), sql);
        return () => { writes++; throw new Error("blocked"); };
      } });
      tracked.set(proxy, { raw, sql });
      return proxy;
    };
    const db = { prepare(sql) { return wrap(env.DB.prepare(sql), sql); }, async batch(statements) {
      const rows = statements.map(s => tracked.get(s));
      if (rows.some(r => !r || !/^\\s*SELECT\\b/i.test(r.sql))) { writes++; throw new Error("blocked"); }
      batches++;
      return env.DB.batch(rows.map(r => r.raw));
    } };
    const meta = await loadVersionedReadMetadata(db, scope);
    const full = await loadVersionedRoomSnapshot(db, scope);
    const valid = meta.kind === "protected" && full.kind === "protected"
      && meta.fence.roomUuid === body.roomUuid && full.fence.roomUuid === body.roomUuid
      && meta.fence.projectionRevision === full.fence.projectionRevision
      && meta.currentGrant.kind === "test_controller" && full.currentGrant.kind === "test_controller"
      && meta.effectiveViewerId === body.viewerId && full.effectiveViewerId === body.viewerId
      && meta.currentGrant.viewerId === body.viewerId && full.currentGrant.viewerId === body.viewerId;
    const rows = full.kind === "protected" ? full.snapshot.activeWindowSubmissions : [];
    const selected = rows.filter(r => r.player_id === body.viewerId
      && r.kind === (body.kind === "shared" ? "shared_response_window" : "negation_window"));
    let choiceMatches = false;
    if (selected.length === 1) {
      const choice = JSON.parse(selected[0].submission_json);
      choiceMatches = JSON.stringify(choice) === JSON.stringify(body.choice);
    }
    return reply({ kind: "a04-reader", valid, batches, writes, selectedRows: selected.length, choiceMatches });
  } catch { return reply({ kind: "reader-error" }, 503); }
} };
`;
    createRequire(import.meta.url)("esbuild").buildSync({ stdin: { contents: source, resolveDir: dirname(baseConfigPath) },
      outfile: entry, bundle: true, format: "esm", platform: "neutral", target: "es2022", external: ["./index.js"] });
    return entry;
  } catch (error) {
    rmSync(entry, { force: true });
    throw error;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function createLocalWorkerConfig({ profile, sourceEnv = process.env, baseConfigPath = DEFAULT_PRODUCTION_BUILD_CONFIG } = {}) {
  if (!LOCAL_WORKER_PROFILES.includes(profile)) fail(`unsupported profile ${JSON.stringify(profile)}.`);
  const build = inspectProductionBuild(baseConfigPath);
  if (!build.valid) fail(`default Production build is invalid or stale: ${build.reason}`);
  const productionConfig = build.config;
  const { migrationPath } = build;
  const devVarsPath = join(dirname(baseConfigPath), ".dev.vars");
  if (existsSync(devVarsPath)) fail("a .dev.vars file beside the built Worker is forbidden for shared local tests.");

  const config = deriveConfig(productionConfig, profile, sourceEnv);
  assertLocalTestConfig(config, profile);
  const configPath = join(dirname(baseConfigPath), `wrangler.local-${profile}-${process.pid}-${randomUUID()}.json`);
  const statePath = mkdtempSync(join(tmpdir(), `wtk-${profile}-state-`));
  let readerEntry;
  try {
    if (sourceEnv.GAME_TEST_A04_READER === "1") {
      if (profile !== "bot-runtime" || sourceEnv.CI === "true" || sourceEnv.CI === "1"
        || resolve(baseConfigPath) !== DEFAULT_PRODUCTION_BUILD_CONFIG) fail("A04 reader requires isolated local bot-runtime.");
      readerEntry = createA04ReaderEntry(baseConfigPath);
      config.main = readerEntry.split("/").at(-1);
      config.vars = { ...config.vars, WTK_A04_READER: "1" };
    }
    writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    if (readerEntry) rmSync(readerEntry, { force: true });
    rmSync(statePath, { recursive: true, force: true });
    throw error;
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    rmSync(configPath, { force: true });
    if (readerEntry) rmSync(readerEntry, { force: true });
    rmSync(statePath, { recursive: true, force: true });
  };
  return {
    profile,
    config,
    configPath,
    statePath,
    databaseName: LOCAL_TEST_D1_NAME,
    migrationPath,
    migrationRelativePath: PRODUCTION_MIGRATION_DIRECTORY,
    environment: buildLocalProcessEnvironment(profile, sourceEnv),
    localFlags: ["--local", "--persist-to", statePath],
    cleanup,
  };
}
