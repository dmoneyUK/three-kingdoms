import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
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
const WP2B_READER_SOURCE_SHA = "c75abee08c68bd197c3d00ff4f8184999b9e9474";
const WP2B_READER_SUPPORT_ACTION = "__wp2b_read_support_v1";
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
  "GAME_TEST_WP2B_READER",
]);
const PROFILE_ENV_KEYS = Object.freeze({
  "legacy-api": new Set([
    "GAME_TEST_BOT_FAST_PACING",
    "GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT",
    "GAME_TEST_BOT_SCHEDULER_AUTOMATIC",
    "GAME_TEST_BOT_DECK_SEED",
  ]),
  "bot-runtime": new Set([
    "GAME_TEST_BOT_FAST_PACING",
    "GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT",
    "GAME_TEST_BOT_DECK_SEED",
    "GAME_TEST_WP2B_READER",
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
  const wp2bReaderOrigin = wp2bReaderSupportOrigin(profile, sourceEnv);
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
  if (wp2bReaderOrigin) output.GAME_TEST_URL = wp2bReaderOrigin;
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

function wp2bReaderSupportOrigin(profile, sourceEnv) {
  const setting = sourceEnv.GAME_TEST_WP2B_READER;
  if (setting === undefined) return null;
  if (setting !== "1") fail("GAME_TEST_WP2B_READER must be 1 when set.");
  if (profile !== "bot-runtime") fail("WP2-B reader support is available only in the isolated bot-runtime profile.");
  if (sourceEnv.CI === "true" || sourceEnv.CI === "1") fail("WP2-B reader support is local-only and unavailable in CI.");
  const portValue = sourceEnv.GAME_TEST_PORT ?? "3137";
  if (typeof portValue !== "string" || !/^\d+$/.test(portValue)) {
    fail("WP2-B reader support requires GAME_TEST_PORT to be a decimal port from 1 through 65535.");
  }
  const port = Number(portValue);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    fail("WP2-B reader support requires GAME_TEST_PORT to be a decimal port from 1 through 65535.");
  }
  const origin = `http://127.0.0.1:${port}`;
  if (sourceEnv.GAME_TEST_URL !== undefined && sourceEnv.GAME_TEST_URL !== origin) {
    fail("WP2-B reader support requires GAME_TEST_URL to equal its derived loopback origin.");
  }
  return origin;
}

function createWp2bReaderEntry(baseConfigPath, supportOrigin, supportSecretHash) {
  if (resolve(baseConfigPath) !== DEFAULT_PRODUCTION_BUILD_CONFIG) {
    fail("WP2-B reader support requires the unchanged default Production build artifact.");
  }
  const pinnedFiles = [
    "app/api/rooms/read-snapshot.ts",
    "app/api/rooms/read-version.ts",
    "app/api/rooms/canonical/read-control.ts",
    "app/api/rooms/canonical/types.ts",
  ];
  for (const path of pinnedFiles) {
    const pinned = spawnSync("git", ["rev-parse", `${WP2B_READER_SOURCE_SHA}:${path}`], { cwd: REPOSITORY_ROOT, encoding: "utf8" });
    const current = spawnSync("git", ["hash-object", resolve(REPOSITORY_ROOT, path)], { cwd: REPOSITORY_ROOT, encoding: "utf8" });
    if (pinned.status !== 0 || current.status !== 0 || pinned.stdout.trim() !== current.stdout.trim()) {
      fail("WP2-B reader source or import closure differs from immutable c75abee08 blobs.");
    }
  }

  const outputPath = join(dirname(baseConfigPath), `wtk-wp2b-reader-${process.pid}-${randomUUID()}.js`);
  const sourcePath = resolve(REPOSITORY_ROOT, "app/api/rooms/read-snapshot.ts");
  const probeSql = `SELECT control.room_uuid, room.code AS room_code,
    guest.id AS guest_id, guest.ready AS guest_ready, control.projection_revision, control.acked_through,
    (SELECT COUNT(*) FROM canonical_write_permit permit WHERE permit.room_uuid = control.room_uuid) AS permit_count,
    (SELECT COUNT(*) FROM canonical_tx_step step WHERE step.room_uuid = control.room_uuid) AS scratch_count
  FROM canonical_room_control control
  JOIN rooms room ON room.id = control.room_uuid
  JOIN players guest ON guest.room_id = control.room_uuid AND guest.id = ?2
  WHERE control.room_uuid = ?1
    AND room.host_player_id <> guest.id
    AND room.write_protocol = 1
    AND room.status = 'lobby'
    AND control.protocol = 1
    AND control.lifecycle = 'active'
    AND guest.token_hash = ?3`;
  const contents = String.raw`
import worker from "./index.js";
export { BotProgressAlarm } from "./index.js";
import { readVersionedRoom } from "__WP2B_READER_SOURCE__";

const SUPPORT_ACTION = "__WP2B_SUPPORT_ACTION__";
const SUPPORT_ORIGIN = ${JSON.stringify(supportOrigin)};
const SUPPORT_SECRET_SHA256 = ${JSON.stringify(supportSecretHash)};
const WRITER_STATE_PROBE_SQL = ${JSON.stringify(probeSql)};
const SUPPORT_BARRIER_TIMEOUT_MS = 5000;
const SCENARIO_READY_STATES = Object.freeze({
  retry_success: [true],
  retry_exhaustion: [true, false],
  same_value_replay: [true],
});

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
  });
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function controlFence(results, statementCount) {
  const index = statementCount === 4 ? 0 : statementCount === 5 ? 3 : -1;
  const rows = index < 0 ? null : results?.[index]?.results;
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!isRecord(row) || typeof row.room_uuid !== "string"
    || !Number.isSafeInteger(row.projection_revision)) return null;
  return { roomUuid: row.room_uuid, projectionRevision: row.projection_revision };
}

function createReadFacade(database, trace, expectedRoomId, afterMetadata) {
  const rawByProxy = new WeakMap();
  const wrapStatement = (statement, sql) => {
    const proxy = new Proxy(statement, {
      get(target, property) {
        if (property === "bind") {
          return (...values) => {
            const bound = Reflect.apply(target.bind, target, values);
            return bound && typeof bound === "object" ? wrapStatement(bound, sql) : bound;
          };
        }
        if (["run", "exec"].includes(String(property))) {
          return () => {
            trace.supportError = true;
            trace.readerWriteAttempts += 1;
            throw new Error("WP2-B reader write blocked");
          };
        }
        if (["first", "all", "raw"].includes(String(property))) {
          return () => {
            trace.supportError = true;
            trace.readerUnbatchedQueries += 1;
            throw new Error("WP2-B reader unbatched query blocked");
          };
        }
        const value = Reflect.get(target, property, target);
        if (typeof value === "function") {
          return () => {
            trace.supportError = true;
            trace.readerUnknownStatements += 1;
            throw new Error("WP2-B reader statement operation blocked");
          };
        }
        return value;
      },
    });
    rawByProxy.set(proxy, { raw: statement, sql });
    return proxy;
  };

  return new Proxy(database, {
    get(target, property) {
      if (property === "prepare") {
        return (sql) => {
          if (typeof sql !== "string") {
            trace.supportError = true;
            trace.readerUnknownStatements += 1;
            throw new Error("WP2-B reader query was not a fixed SQL statement");
          }
          return wrapStatement(Reflect.apply(target.prepare, target, [sql]), sql);
        };
      }
      if (property === "batch") {
        return async (statements) => {
          if (!Array.isArray(statements)) {
            trace.supportError = true;
            trace.readerUnknownStatements += 1;
            throw new Error("WP2-B reader batch was not an array");
          }
          const tracked = statements.map((statement) => rawByProxy.get(statement));
          if (tracked.some((record) => !record || typeof record.sql !== "string")) {
            trace.supportError = true;
            trace.readerUnknownStatements += 1;
            throw new Error("WP2-B reader batch contained an untracked statement");
          }
          const sql = tracked.map((record) => record.sql);
          const writes = sql.filter((value) => !/^\s*SELECT\b/i.test(value)).length;
          if (writes > 0) {
            trace.supportError = true;
            trace.readerWriteAttempts += writes;
            throw new Error("WP2-B reader write blocked");
          }

          const statementCount = statements.length;
          trace.batchStatementCounts.push(statementCount);
          let results;
          try {
            results = await Reflect.apply(target.batch, target, [tracked.map((record) => record.raw)]);
          } catch (error) {
            trace.supportError = true;
            throw error;
          }
          const fence = controlFence(results, statementCount);
          trace.roomUuidChecks.push(Boolean(fence && fence.roomUuid === expectedRoomId));
          trace.projectionRevisions.push(fence?.projectionRevision ?? null);
          if (statementCount === 4) {
            try {
              await afterMetadata(fence);
            } catch (error) {
              trace.supportError = true;
              throw error;
            }
          } else if (statementCount === 5 && trace.pendingTransition) {
            trace.pendingTransition.fullRevision = fence?.projectionRevision ?? null;
            trace.pendingTransition = null;
          }
          return results;
        };
      }
      if (property === "exec") {
        return () => {
          trace.supportError = true;
          trace.readerWriteAttempts += 1;
          throw new Error("WP2-B reader write blocked");
        };
      }
      const value = Reflect.get(target, property, target);
      if (typeof value === "function") {
        return () => {
          trace.supportError = true;
          trace.readerUnknownStatements += 1;
          throw new Error("WP2-B reader database operation blocked");
        };
      }
      return value;
    },
  });
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readWriterState(database, input, trace) {
  trace.writerProbeReads += 1;
  const row = await database.prepare(WRITER_STATE_PROBE_SQL)
    .bind(input.roomUuid, input.viewerId, input.guestTokenHash).first();
  if (!isRecord(row) || row.room_uuid !== input.roomUuid || row.room_code !== input.code
    || row.guest_id !== input.viewerId || (row.guest_ready !== 0 && row.guest_ready !== 1)
    || !Number.isSafeInteger(row.projection_revision) || row.projection_revision < 0
    || !Number.isSafeInteger(row.acked_through) || row.acked_through < 0
    || !Number.isSafeInteger(row.permit_count) || row.permit_count < 0
    || !Number.isSafeInteger(row.scratch_count) || row.scratch_count < 0) return null;
  return {
    roomUuid: row.room_uuid,
    roomCode: row.room_code,
    guestId: row.guest_id,
    guestReady: row.guest_ready,
    projectionRevision: row.projection_revision,
    ackedThrough: row.acked_through,
    permitCount: row.permit_count,
    scratchCount: row.scratch_count,
  };
}

async function applyReadyMutation(request, worker, env, ctx, input, ready, trace, beforeFence) {
  const before = await readWriterState(env.DB, input, trace);
  const beforeFenceMatched = Boolean(before && beforeFence?.roomUuid === input.roomUuid
    && before.roomUuid === input.roomUuid && before.projectionRevision === beforeFence.projectionRevision
    && before.permitCount === 0 && before.scratchCount === 0);
  if (!beforeFenceMatched) {
    const transition = {
      acknowledged: false,
      roomCodeMatched: false,
      readyStateMatched: false,
      beforeFenceMatched: false,
      sameRoomUuid: Boolean(before && before.roomUuid === input.roomUuid),
      databaseReadyMatched: false,
      beforeRevision: before?.projectionRevision ?? null,
      beforeAckedThrough: before?.ackedThrough ?? null,
      projectionRevisionDelta: null,
      expectedProjectionRevisionDelta: null,
      ackedThroughDelta: null,
      receiptAcknowledged: false,
      permitCountAfter: before?.permitCount ?? null,
      scratchCountAfter: before?.scratchCount ?? null,
      afterRevision: null,
      fullRevision: null,
    };
    trace.writerTransitions.push(transition);
    trace.pendingTransition = transition;
    return;
  }
  const mutation = new Request(new URL("/api/rooms", request.url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "set_ready", code: input.code, token: input.guestToken,
      actorId: input.viewerId, ready }),
  });
  const response = await worker.fetch(mutation, env, ctx);
  const body = await response.json().catch(() => null);
  const room = isRecord(body) && isRecord(body.room) ? body.room : null;
  const players = room && Array.isArray(room.players) ? room.players : [];
  const guest = players.find((player) => isRecord(player) && player.id === input.viewerId);
  const after = await readWriterState(env.DB, input, trace);
  const expectedReady = ready ? 1 : 0;
  const expectedProjectionRevisionDelta = before?.guestReady === expectedReady ? 0 : 1;
  const projectionRevisionDelta = before && after
    ? after.projectionRevision - before.projectionRevision : null;
  const ackedThroughDelta = before && after ? after.ackedThrough - before.ackedThrough : null;
  const receiptAcknowledged = Boolean(after && ackedThroughDelta === 1
    && after.permitCount === 0 && after.scratchCount === 0);
  const databaseReadyMatched = after?.guestReady === expectedReady;
  const roomMeIdMatched = room?.meId === input.viewerId;
  const roomCodeMatched = room?.code === input.code;
  const readyStateMatched = guest?.ready === ready;
  const transition = {
    acknowledged: response.status === 200 && roomMeIdMatched && roomCodeMatched && readyStateMatched && beforeFenceMatched
      && Boolean(after && after.roomUuid === input.roomUuid && after.roomCode === input.code
        && after.guestId === input.viewerId) && databaseReadyMatched
      && projectionRevisionDelta === expectedProjectionRevisionDelta && receiptAcknowledged,
    roomMeIdMatched,
    roomCodeMatched,
    readyStateMatched,
    beforeFenceMatched,
    sameRoomUuid: Boolean(before && after && before.roomUuid === input.roomUuid && after.roomUuid === input.roomUuid),
    databaseReadyMatched,
    beforeRevision: before?.projectionRevision ?? null,
    beforeAckedThrough: before?.ackedThrough ?? null,
    projectionRevisionDelta,
    expectedProjectionRevisionDelta,
    ackedThroughDelta,
    afterAckedThrough: after?.ackedThrough ?? null,
    receiptAcknowledged,
    permitCountAfter: after?.permitCount ?? null,
    scratchCountAfter: after?.scratchCount ?? null,
    afterRevision: after?.projectionRevision ?? null,
    fullRevision: null,
  };
  trace.writerTransitions.push(transition);
  trace.pendingTransition = transition;
}

async function handleSupportRequest(request, env, ctx) {
  let body;
  try { body = await request.clone().json(); } catch { return null; }
  if (!isRecord(body) || body.action !== SUPPORT_ACTION) return null;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (new URL(request.url).origin !== SUPPORT_ORIGIN || env.WTK_WP2B_READ_SUPPORT !== "1"
    || env.WTK_TEST_CAPABILITIES !== "1" || typeof body.supportSecret !== "string"
    || !uuidPattern.test(body.supportSecret) || await sha256(body.supportSecret) !== SUPPORT_SECRET_SHA256) {
    return json({ kind: "forbidden" }, 403);
  }

  const scenario = body.scenario;
  if (typeof scenario !== "string" || !Object.hasOwn(SCENARIO_READY_STATES, scenario)) {
    return json({ kind: "invalid_request" }, 400);
  }
  const transitionStates = SCENARIO_READY_STATES[scenario];
  if (typeof body.code !== "string" || !/^[A-Z0-9]{5}$/i.test(body.code)
    || typeof body.roomUuid !== "string" || !uuidPattern.test(body.roomUuid)
    || typeof body.viewerId !== "string" || !uuidPattern.test(body.viewerId)
    || typeof body.guestToken !== "string" || body.guestToken.length < 16 || body.guestToken.length > 256) {
    return json({ kind: "invalid_request" }, 400);
  }
  const input = { code: body.code.toUpperCase(), roomUuid: body.roomUuid, viewerId: body.viewerId, guestToken: body.guestToken };
  const trace = {
    batchStatementCounts: [], roomUuidChecks: [], projectionRevisions: [],
    readerWriteAttempts: 0, readerUnbatchedQueries: 0, readerUnknownStatements: 0,
    writerProbeReads: 0,
    writerTransitions: [], pendingTransition: null, supportError: false, timedOut: false,
  };
  input.guestTokenHash = await sha256(input.guestToken);
  let metadataIndex = 0;
  const readerDb = createReadFacade(env.DB, trace, input.roomUuid, async (fence) => {
    const ready = transitionStates[metadataIndex];
    metadataIndex += 1;
    if (ready === undefined) return;
    if (!fence || fence.roomUuid !== input.roomUuid) {
      trace.supportError = true;
      return;
    }
    try {
      await applyReadyMutation(request, worker, env, ctx, input, ready, trace, fence);
      if (!trace.writerTransitions.at(-1)?.acknowledged) trace.supportError = true;
    } catch (error) {
      trace.supportError = true;
      throw error;
    }
  });

  let readResult;
  let timeoutHandle;
  try {
    const readerPromise = readVersionedRoom(readerDb, {
      code: input.code,
      expectedRoomId: input.roomUuid,
      credentialHash: input.guestTokenHash,
      requestedViewerId: input.viewerId,
      selection: "explicit",
      variant: {
        kind: "ordinary",
        schemaCapability: "protocol_aware",
        projectionSchemaVersion: "wp2b-local-support-v1",
        configVariant: "wp2b-local-support-v1",
      },
    });
    const timeoutPromise = new Promise((resolve, reject) => {
      timeoutHandle = setTimeout(() => {
        trace.timedOut = true;
        trace.supportError = true;
        reject(new Error("WP2-B support barrier timed out"));
      }, SUPPORT_BARRIER_TIMEOUT_MS);
    });
    readResult = await Promise.race([readerPromise, timeoutPromise]);
  } catch {
    trace.supportError = true;
  } finally {
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
  }
  if (trace.supportError || trace.timedOut || trace.pendingTransition
    || trace.writerTransitions.some((transition) => !transition.acknowledged)) {
    return json({ kind: "support_error", scenario, timedOut: trace.timedOut,
      batchStatementCounts: trace.batchStatementCounts,
      readerWriteAttempts: trace.readerWriteAttempts, readerUnbatchedQueries: trace.readerUnbatchedQueries,
      readerUnknownStatements: trace.readerUnknownStatements });
  }

  const resultKind = readResult.kind === "unavailable" ? "unavailable" : readResult.kind;
  const resultReason = readResult.kind === "unavailable" ? readResult.reason : null;
  const protectedRead = readResult.kind === "protected" ? readResult : null;
  const resolvedMemberGrantMatches = Boolean(protectedRead && protectedRead.selection === "resolved"
    && protectedRead.currentGrant.kind === "member" && protectedRead.currentGrant.viewerId === input.viewerId
    && protectedRead.effectiveViewerId === input.viewerId);
  const exhaustedWithoutSnapshot = Boolean(readResult.kind === "unavailable" && resultReason === "retry_exhausted"
    && !Object.hasOwn(readResult, "snapshot"));
  const readerOutcomeMatches = scenario === "retry_exhaustion"
    ? exhaustedWithoutSnapshot : Boolean(protectedRead && resolvedMemberGrantMatches);
  const transitions = trace.writerTransitions.map((transition) => ({
    acknowledged: transition.acknowledged,
    roomMeIdMatched: transition.roomMeIdMatched,
    roomCodeMatched: transition.roomCodeMatched,
    readyStateMatched: transition.readyStateMatched,
    beforeFenceMatched: transition.beforeFenceMatched,
    sameRoomUuid: transition.sameRoomUuid,
    databaseReadyMatched: transition.databaseReadyMatched,
    beforeProjectionRevision: transition.beforeRevision,
    afterProjectionRevision: transition.afterRevision,
    fullBatchProjectionRevision: transition.fullRevision,
    beforeAckedThrough: transition.beforeAckedThrough,
    afterAckedThrough: transition.afterAckedThrough,
    projectionRevisionDelta: transition.projectionRevisionDelta,
    expectedProjectionRevisionDelta: transition.expectedProjectionRevisionDelta,
    ackedThroughDelta: transition.ackedThroughDelta,
    receiptAcknowledged: transition.receiptAcknowledged,
    permitCountAfter: transition.permitCountAfter,
    scratchCountAfter: transition.scratchCountAfter,
    fullBatchMatchesReadback: Number.isSafeInteger(transition.afterRevision)
      && Number.isSafeInteger(transition.fullRevision) && transition.afterRevision === transition.fullRevision,
  }));
  const finalSnapshotMatchesFence = Boolean(protectedRead
    && protectedRead.fence.roomUuid === input.roomUuid
    && protectedRead.snapshot.room.id === input.roomUuid
    && trace.projectionRevisions.at(-1) === protectedRead.fence.projectionRevision);
  const firstProjectionRevision = trace.projectionRevisions[0];
  const readerProjectionRevisionDeltas = trace.projectionRevisions.map((revision) =>
    Number.isSafeInteger(firstProjectionRevision) && Number.isSafeInteger(revision)
      ? revision - firstProjectionRevision : null);
  return json({
    kind: "wp2b_reader_support",
    scenario,
    readerCalls: 1,
    batchStatementCounts: trace.batchStatementCounts,
    readerProjectionRevisions: trace.projectionRevisions,
    readerProjectionRevisionDeltas,
    roomUuidPinned: trace.roomUuidChecks.length === trace.batchStatementCounts.length
      && trace.roomUuidChecks.every(Boolean),
    writerProbeReads: trace.writerProbeReads,
    projectionRevisionDeltas: transitions.map((transition) => transition.projectionRevisionDelta),
    writerTransitions: transitions,
    readerWriteAttempts: trace.readerWriteAttempts,
    readerUnbatchedQueries: trace.readerUnbatchedQueries,
    readerUnknownStatements: trace.readerUnknownStatements,
    resultKind,
    resultReason,
    readerOutcomeMatches,
    resolvedMemberGrantMatches,
    exhaustedWithoutSnapshot,
    selectedGuest: resolvedMemberGrantMatches,
    finalSnapshotMatchesFence,
    nonDatabaseBindingsPassedToReader: 0,
  });
}

export default {
  ...worker,
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/__test/canonical") {
      try {
        const response = await handleSupportRequest(request, env, ctx);
        if (response) return response;
      } catch {
        return json({ kind: "support_error" }, 503);
      }
    }
    return worker.fetch(request, env, ctx);
  },
};
`;
  let readerEntry;
  try {
    const source = contents
      .replace('"__WP2B_READER_SOURCE__"', () => JSON.stringify(sourcePath))
      .replace("__WP2B_SUPPORT_ACTION__", WP2B_READER_SUPPORT_ACTION);
    const require = createRequire(import.meta.url);
    require("esbuild").buildSync({
      stdin: { resolveDir: dirname(baseConfigPath), sourcefile: "wp2b-reader-entry.mjs", contents: source },
      outfile: outputPath,
      bundle: true,
      format: "esm",
      platform: "neutral",
      target: "es2022",
      external: ["./index.js"],
    });
    readerEntry = outputPath;
  } catch {
    rmSync(outputPath, { force: true });
    fail("WP2-B private local reader wrapper could not be built.");
  }
  return readerEntry;
}

export function createLocalWorkerConfig({ profile, sourceEnv = process.env, baseConfigPath = DEFAULT_PRODUCTION_BUILD_CONFIG } = {}) {
  if (!LOCAL_WORKER_PROFILES.includes(profile)) fail(`unsupported profile ${JSON.stringify(profile)}.`);
  const wp2bReaderOrigin = wp2bReaderSupportOrigin(profile, sourceEnv);
  const build = inspectProductionBuild(baseConfigPath);
  if (!build.valid) fail(`default Production build is invalid or stale: ${build.reason}`);
  const productionConfig = build.config;
  const { migrationPath } = build;
  const devVarsPath = join(dirname(baseConfigPath), ".dev.vars");
  if (existsSync(devVarsPath)) fail("a .dev.vars file beside the built Worker is forbidden for shared local tests.");

  const config = deriveConfig(productionConfig, profile, sourceEnv);
  const configPath = join(dirname(baseConfigPath), `wrangler.local-${profile}-${process.pid}-${randomUUID()}.json`);
  const statePath = mkdtempSync(join(tmpdir(), `wtk-${profile}-state-`));
  const wp2bSupportSecret = wp2bReaderOrigin ? randomUUID() : null;
  let readerEntryPath = null;
  try {
    if (wp2bReaderOrigin) {
      if (config.vars?.WTK_TEST_CAPABILITIES !== "1") {
        fail("WP2-B reader support requires the local test capability binding.");
      }
      const wp2bSupportSecretHash = createHash("sha256").update(wp2bSupportSecret, "utf8").digest("hex");
      readerEntryPath = createWp2bReaderEntry(baseConfigPath, wp2bReaderOrigin, wp2bSupportSecretHash);
      config.main = basename(readerEntryPath);
      config.vars = { ...config.vars, WTK_WP2B_READ_SUPPORT: "1" };
    }
    assertLocalTestConfig(config, profile);
    writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    rmSync(configPath, { force: true });
    if (readerEntryPath) rmSync(readerEntryPath, { force: true });
    rmSync(statePath, { recursive: true, force: true });
    throw error;
  }

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    rmSync(configPath, { force: true });
    if (readerEntryPath) rmSync(readerEntryPath, { force: true });
    rmSync(statePath, { recursive: true, force: true });
  };
  const environment = buildLocalProcessEnvironment(profile, sourceEnv);
  if (wp2bSupportSecret) environment.GAME_TEST_WP2B_SUPPORT_SECRET = wp2bSupportSecret;
  return {
    profile,
    config,
    configPath,
    statePath,
    databaseName: LOCAL_TEST_D1_NAME,
    migrationPath,
    migrationRelativePath: PRODUCTION_MIGRATION_DIRECTORY,
    environment,
    localFlags: ["--local", "--persist-to", statePath],
    cleanup,
  };
}
