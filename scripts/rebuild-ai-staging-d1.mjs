import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AI_STAGING_TARGET, verifyAiStagingConfig } from "./verify-ai-staging-config.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const sqliteObjectName = /^[A-Za-z_][A-Za-z0-9_]*$/;
const protectedD1Objects = new Set(["d1_migrations", "_cf_KV"]);
const canonicalLedgerQuery = "SELECT name FROM d1_migrations ORDER BY id";

function exactSequence(actual, expected) {
  return actual.length === expected.length && actual.every((value, index) => value === expected[index]);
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

// Offline-only historical SQL builder retained for regression tests; the CLI never executes it.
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

function readMigrationLedger(wranglerPath, configPath) {
  const stdout = executeWrangler(wranglerPath, ["d1", "execute", AI_STAGING_TARGET.databaseName,
    "--remote", "--yes", "--json", "--config", configPath, "--command", canonicalLedgerQuery],
  { cwd: root, env: process.env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  const parsed = JSON.parse(stdout);
  if (!Array.isArray(parsed) || parsed.some((entry) => entry?.success !== true || !Array.isArray(entry.results))) {
    throw new Error("Cloudflare returned an incomplete migration-ledger result; verification stopped.");
  }
  return parsed.flatMap((entry) => entry.results);
}

function assertStagingConfig(configPath) {
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  verifyAiStagingConfig(config, { configPath, rootDir: root });
  return config;
}

export function assertCanonicalMigrationPrefix(actual, canonical) {
  if (!Array.isArray(actual) || !Array.isArray(canonical) || actual.length === 0 || actual.length > canonical.length
    || new Set(actual).size !== actual.length || !exactSequence(actual, canonical.slice(0, actual.length))) {
    throw new Error("AI Staging migration ledger is not a nonempty exact ordered prefix of the canonical Production chain.");
  }
  return { state: actual.length === canonical.length ? "canonical" : "canonical-prefix", migrationCount: actual.length };
}

export function assertCanonicalMigrationLedger(actual, canonical) {
  if (!Array.isArray(actual) || !Array.isArray(canonical) || !exactSequence(actual, canonical)) {
    throw new Error("AI Staging D1 migration ledger does not exactly match the canonical Production chain.");
  }
  return { state: "canonical", migrationCount: canonical.length };
}

export function verifyCanonicalMigrationPrefix({ config, canonical, validateConfig, readLedger }) {
  if (typeof validateConfig !== "function" || typeof readLedger !== "function") {
    throw new Error("Canonical-prefix verification requires configuration and ledger readers.");
  }
  validateConfig(config);
  const rows = readLedger(canonicalLedgerQuery);
  const actual = Array.isArray(rows) ? rows.map((row) => row?.name) : rows;
  const result = assertCanonicalMigrationPrefix(actual, canonical);
  return { ...result, databaseId: config.d1_databases[0].database_id, canonicalMigrationCount: canonical.length };
}

function verifyCanonicalPrefix(configPath, wranglerPath) {
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const canonical = migrationNames(resolve(root, "drizzle/production"));
  return verifyCanonicalMigrationPrefix({
    config,
    canonical,
    validateConfig: (value) => verifyAiStagingConfig(value, { configPath, rootDir: root }),
    readLedger: (query) => {
      if (query !== canonicalLedgerQuery) throw new Error("Only the canonical migration ledger may be read.");
      return readMigrationLedger(wranglerPath, configPath);
    },
  });
}

function verifyCanonical(configPath, wranglerPath) {
  const config = assertStagingConfig(configPath);
  const canonical = migrationNames(resolve(root, "drizzle/production"));
  const current = readMigrationLedger(wranglerPath, configPath).map(({ name }) => name);
  const result = assertCanonicalMigrationLedger(current, canonical);
  return { ...result, databaseId: config.d1_databases[0].database_id };
}

function main() {
  const [mode, configArg] = process.argv.slice(2);
  if (mode === "--reset-if-legacy") {
    throw new Error("--reset-if-legacy is retired; Staging database reset is not available.");
  }
  if (!new Set(["--verify-canonical-prefix", "--verify-canonical"]).has(mode)) {
    throw new Error("Specify --verify-canonical-prefix or --verify-canonical and the generated AI Staging config path.");
  }
  const configPath = resolve(configArg ?? "dist/server/wrangler.json");
  const wranglerPath = resolve(root, "node_modules/wrangler/bin/wrangler.js");
  const result = mode === "--verify-canonical-prefix"
    ? verifyCanonicalPrefix(configPath, wranglerPath)
    : verifyCanonical(configPath, wranglerPath);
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
