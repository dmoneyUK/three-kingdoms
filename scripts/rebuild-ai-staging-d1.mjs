import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AI_STAGING_TARGET, verifyAiStagingConfig } from "./verify-ai-staging-config.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const sqliteObjectName = /^[A-Za-z_][A-Za-z0-9_]*$/;
const protectedD1Objects = new Set(["d1_migrations", "_cf_KV"]);

function exactSequence(actual, expected) {
  return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
}

export function classifyStagingMigrationLedger(actual, legacy, canonical) {
  if (exactSequence(actual, canonical)) return "already-canonical";
  if (exactSequence(actual, legacy)) return "reset-required";
  throw new Error("AI Staging migration ledger is neither the approved legacy chain nor the canonical Production chain; no reset was performed.");
}

function quoteIdentifier(value) {
  if (!sqliteObjectName.test(value)) throw new Error("Staging schema contains an unexpected SQLite object name; reset refused.");
  return `"${value}"`;
}

function childFirstTables(objects) {
  const tables = objects.filter((object) => object.type === "table");
  const names = new Set(tables.map(({ name }) => name));
  const childrenByParent = new Map([...names].map((name) => [name, []]));
  for (const table of tables) {
    for (const match of String(table.sql ?? "").matchAll(/\bREFERENCES\s+[`"']?([A-Za-z_][A-Za-z0-9_]*)/gi)) {
      const parent = match[1];
      if (names.has(parent)) childrenByParent.get(parent).push(table.name);
    }
  }

  const complete = new Set();
  const active = new Set();
  const ordered = [];
  function visit(name) {
    if (complete.has(name)) return;
    if (active.has(name)) throw new Error("Staging schema has a cyclic foreign-key dependency; reset refused.");
    active.add(name);
    for (const child of childrenByParent.get(name) ?? []) visit(child);
    active.delete(name);
    complete.add(name);
    ordered.push(name);
  }
  for (const name of [...names].sort()) visit(name);
  return ordered;
}

export function createStagingResetSql(objects) {
  const supportedTypes = new Set(["table", "view", "trigger"]);
  const resettable = objects.filter((object) => !protectedD1Objects.has(object.name) && !object.name.startsWith("sqlite_"));
  if (resettable.some((object) => !supportedTypes.has(object.type))) {
    throw new Error("Staging schema contains an unsupported SQLite object type; reset refused.");
  }
  const statements = [];
  for (const object of resettable.filter(({ type }) => type === "trigger").sort((a, b) => a.name.localeCompare(b.name))) {
    statements.push(`DROP TRIGGER IF EXISTS ${quoteIdentifier(object.name)}`);
  }
  for (const object of resettable.filter(({ type }) => type === "view").sort((a, b) => a.name.localeCompare(b.name))) {
    statements.push(`DROP VIEW IF EXISTS ${quoteIdentifier(object.name)}`);
  }
  const tables = resettable.filter(({ type }) => type === "table");
  for (const table of childFirstTables(tables)) statements.push(`DROP TABLE IF EXISTS ${quoteIdentifier(table)}`);
  statements.push("DELETE FROM d1_migrations");
  return `${statements.join(";\n")};\n`;
}

function migrationNames(directory) {
  return readdirSync(directory).filter((name) => name.endsWith(".sql")).sort();
}

function executeWrangler(wranglerPath, args, options) {
  try {
    return execFileSync(process.execPath, [wranglerPath, ...args], options);
  } catch (error) {
    const detail = String(error?.stderr ?? error?.message ?? "")
      .replace(/(?:Bearer\s+)[^\s]+/gi, "Bearer <redacted>")
      .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "<redacted>")
      .slice(-800);
    throw new Error(`Staging-only Wrangler D1 command failed${detail ? `: ${detail}` : "."}`);
  }
}

function wranglerJson(wranglerPath, configPath, command) {
  const stdout = executeWrangler(wranglerPath, ["d1", "execute", AI_STAGING_TARGET.databaseName,
    "--remote", "--yes", "--json", "--config", configPath, "--command", command],
  { cwd: root, env: process.env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  const parsed = JSON.parse(stdout);
  if (!Array.isArray(parsed) || parsed.some((entry) => entry?.success !== true || !Array.isArray(entry.results))) {
    throw new Error("Cloudflare returned an incomplete D1 result; Staging reset stopped.");
  }
  return parsed.flatMap((entry) => entry.results);
}

function assertStagingConfig(configPath) {
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  verifyAiStagingConfig(config, { configPath, rootDir: root });
  return config;
}

function runReset(configPath, wranglerPath) {
  const config = assertStagingConfig(configPath);
  const database = config.d1_databases[0];
  if (database.database_name !== AI_STAGING_TARGET.databaseName || database.database_id !== AI_STAGING_TARGET.databaseId) {
    throw new Error("The reset target must be the pinned AI Staging D1 database.");
  }
  const legacy = migrationNames(resolve(root, "drizzle"));
  const canonical = migrationNames(resolve(root, "drizzle/production"));
  const current = wranglerJson(wranglerPath, configPath, "SELECT name FROM d1_migrations ORDER BY id").map(({ name }) => name);
  const state = classifyStagingMigrationLedger(current, legacy, canonical);
  if (state === "already-canonical") {
    return { state, databaseId: database.database_id, migrationCount: canonical.length };
  }

  const objects = wranglerJson(wranglerPath, configPath,
    "SELECT type, name, sql FROM sqlite_master WHERE type IN ('table','view','trigger') AND name NOT LIKE 'sqlite_%' AND name NOT IN ('d1_migrations','_cf_KV') ORDER BY type, name");
  const sql = createStagingResetSql(objects);
  const scratch = mkdtempSync(resolve(tmpdir(), "wtk-ai-staging-reset-"));
  const sqlPath = resolve(scratch, "reset.sql");
  try {
    writeFileSync(sqlPath, sql, { mode: 0o600 });
    executeWrangler(wranglerPath, ["d1", "execute", AI_STAGING_TARGET.databaseName,
      "--remote", "--yes", "--config", configPath, "--file", sqlPath],
    { cwd: root, env: process.env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  const remainingLedger = wranglerJson(wranglerPath, configPath, "SELECT name FROM d1_migrations ORDER BY id");
  const remainingObjects = wranglerJson(wranglerPath, configPath,
    "SELECT name FROM sqlite_master WHERE type IN ('table','view','trigger') AND name NOT LIKE 'sqlite_%' AND name NOT IN ('d1_migrations','_cf_KV')");
  if (remainingLedger.length !== 0 || remainingObjects.length !== 0) {
    throw new Error("AI Staging schema reset did not finish cleanly; migration apply was not started.");
  }
  return { state: "reset", databaseId: database.database_id, droppedObjectCount: objects.length, migrationCount: 0 };
}

function verifyCanonical(configPath, wranglerPath) {
  const config = assertStagingConfig(configPath);
  const canonical = migrationNames(resolve(root, "drizzle/production"));
  const current = wranglerJson(wranglerPath, configPath, "SELECT name FROM d1_migrations ORDER BY id").map(({ name }) => name);
  if (!exactSequence(current, canonical)) {
    throw new Error("AI Staging D1 migration ledger does not exactly match the canonical Production chain.");
  }
  return { state: "canonical", databaseId: config.d1_databases[0].database_id, migrationCount: canonical.length };
}

function main() {
  const [mode, configArg] = process.argv.slice(2);
  if (!new Set(["--reset-if-legacy", "--verify-canonical"]).has(mode)) {
    throw new Error("Specify --reset-if-legacy or --verify-canonical and the generated AI Staging config path.");
  }
  const configPath = resolve(configArg ?? "dist/server/wrangler.json");
  const wranglerPath = resolve(root, "node_modules/wrangler/bin/wrangler.js");
  const result = mode === "--reset-if-legacy" ? runReset(configPath, wranglerPath) : verifyCanonical(configPath, wranglerPath);
  console.log(JSON.stringify(result));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`AI Staging D1 safety step failed: ${error instanceof Error ? error.message.slice(0, 1_000) : "unknown failure"}`);
    process.exitCode = 1;
  }
}
