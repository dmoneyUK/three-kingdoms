import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { AI_STAGING_TARGET, verifyAiStagingConfig } from "../scripts/verify-ai-staging-config.mjs";
import {
  assertCanonicalMigrationLedger,
  assertCanonicalMigrationPrefix,
  createStagingResetSql,
  verifyCanonicalMigrationPrefix,
} from "../scripts/rebuild-ai-staging-d1.mjs";

const rootDirectory = fileURLToPath(new URL("../", import.meta.url));

function validConfig() {
  return {
    targetEnvironment: "ai-staging",
    name: AI_STAGING_TARGET.workerName,
    workers_dev: true,
    preview_urls: false,
    vars: {
      BOT_AI_ENABLED: "false",
      BOT_DEMO_ENABLED: "true",
      BOT_TEST_MODE_ENABLED: "false",
      BOT_DIAGNOSTICS_ENABLED: "false",
      BOT_DIAGNOSTICS_PRIVATE_STAGING: "false",
      BOT_ISSUE_DIAGNOSTICS_ENABLED: "true",
    },
    d1_databases: [{
      binding: "DB",
      database_name: AI_STAGING_TARGET.databaseName,
      database_id: AI_STAGING_TARGET.databaseId,
      migrations_dir: "drizzle/production",
    }],
    queues: {
      producers: [{ binding: "BOT_CONTINUATIONS", queue: AI_STAGING_TARGET.queueName }],
      consumers: [{ queue: AI_STAGING_TARGET.queueName, max_batch_size: 1, max_batch_timeout: 1,
        max_retries: 10, dead_letter_queue: AI_STAGING_TARGET.deadLetterQueueName }],
    },
    durable_objects: { bindings: [{ name: "BOT_PROGRESS_DO", class_name: "BotProgressAlarm" }] },
    migrations: [{ tag: "aip-bot-progress-v1", new_sqlite_classes: ["BotProgressAlarm"] }],
    observability: { enabled: true, head_sampling_rate: 1,
      logs: { enabled: true, persist: true, head_sampling_rate: 1, invocation_logs: false } },
  };
}

test("accepts isolated Staging targets with bounded sanitized issue logging", () => {
  assert.deepEqual(verifyAiStagingConfig(validConfig()), {
    workerName: AI_STAGING_TARGET.workerName,
    databaseBinding: "DB",
    databaseId: AI_STAGING_TARGET.databaseId,
    canonicalMigrationDirectory: fileURLToPath(new URL("../drizzle/production", import.meta.url)),
    productionDatabaseExcluded: true,
    workersDev: true,
    previewUrls: false,
    productionRuntimeVarsMatch: true,
    stagingIssueDiagnosticsEnabled: true,
    stagingWorkersLogsPersisted: true,
    ordinaryInvocationLogsDisabled: true,
    botProgressQueueName: AI_STAGING_TARGET.queueName,
    botProgressQueueSettingsMatch: true,
    botProgressDurableObjectBound: true,
    cleanupCronEnabled: false,
  });
});

test("AI Staging mirrors Production runtime except isolated diagnostics and retains the same migrations, Queue and DO", async () => {
  const path = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));
  const config = JSON.parse(await readFile(path, "utf8"));
  const staging = config.env?.["ai-staging"];

  assert.equal(config.triggers, undefined, "Production has no Cron trigger");
  assert.equal(staging?.triggers, undefined, "Staging has no Cron trigger");
  assert.equal(config.observability, undefined);
  assert.deepEqual(staging?.observability, { enabled: true, head_sampling_rate: 1,
    logs: { enabled: true, persist: true, head_sampling_rate: 1, invocation_logs: false } });
  assert.equal(config.version_metadata, undefined);
  assert.equal(staging?.version_metadata, undefined);
  assert.equal(config.vars?.BOT_ISSUE_DIAGNOSTICS_ENABLED, "false", "Production keeps the issue logger disabled");
  assert.equal(staging?.vars?.BOT_ISSUE_DIAGNOSTICS_ENABLED, "true", "only AI Staging enables sanitized issue logs");
  assert.deepEqual({ ...staging?.vars, BOT_ISSUE_DIAGNOSTICS_ENABLED: config.vars?.BOT_ISSUE_DIAGNOSTICS_ENABLED }, config.vars,
    "all gameplay runtime flags match Production");
  assert.equal(config.d1_databases?.[0]?.migrations_dir, "drizzle/production");
  assert.equal(staging?.d1_databases?.[0]?.migrations_dir, config.d1_databases?.[0]?.migrations_dir);
  assert.notEqual(staging?.d1_databases?.[0]?.database_id, config.d1_databases?.[0]?.database_id,
    "Staging keeps a separate D1 database ID");
  assert.equal(staging?.d1_databases?.[0]?.database_name, AI_STAGING_TARGET.databaseName);
  assert.equal(config.queues?.consumers?.[0]?.max_retries, 10);
  assert.equal(staging?.queues?.consumers?.[0]?.max_retries, config.queues?.consumers?.[0]?.max_retries);
  assert.equal(staging?.queues?.consumers?.[0]?.max_batch_size, config.queues?.consumers?.[0]?.max_batch_size);
  assert.equal(staging?.queues?.consumers?.[0]?.max_batch_timeout, config.queues?.consumers?.[0]?.max_batch_timeout);
  assert.notEqual(staging?.queues?.producers?.[0]?.queue, config.queues?.producers?.[0]?.queue,
    "Production and Staging keep separate Queues");
  assert.equal(staging?.queues?.consumers?.[0]?.dead_letter_queue, AI_STAGING_TARGET.deadLetterQueueName);
  assert.deepEqual(staging?.durable_objects?.bindings, config.durable_objects?.bindings);
  assert.equal(staging?.migrations?.[0]?.new_sqlite_classes?.[0], config.migrations?.[0]?.new_sqlite_classes?.[0]);
  assert.equal(staging?.migrations?.[0]?.tag, "aip-bot-progress-v1", "the isolated Staging DO namespace retains its own migration identity");
});

test("rejects a default build artifact or Production D1 binding", () => {
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), targetEnvironment: "production" }), /not targeted/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), name: "three-kingdoms" }), /Worker name/);
  const config = validConfig();
  config.d1_databases[0].database_id = AI_STAGING_TARGET.productionDatabaseId;
  assert.throws(() => verifyAiStagingConfig(config), /expected Staging/);
  const embedded = { ...validConfig(), metadata: AI_STAGING_TARGET.productionDatabaseId };
  assert.throws(() => verifyAiStagingConfig(embedded), /contains the production/);
});

test("resolves the generated Staging migration path relative to its Worker config", () => {
  const config = { ...validConfig(), d1_databases: [{ ...validConfig().d1_databases[0], migrations_dir: "../../drizzle/production" }] };
  const configPath = `${rootDirectory}/dist/server/wrangler.json`;
  assert.equal(verifyAiStagingConfig(config, { configPath, rootDir: rootDirectory }).canonicalMigrationDirectory,
    fileURLToPath(new URL("../drizzle/production", import.meta.url)));
});

test("rejects unsafe runtime, missing issue logs, migration, or observability drift", () => {
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), vars: { ...validConfig().vars, BOT_TEST_MODE_ENABLED: "true" } }), /BOT_TEST_MODE_ENABLED/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), vars: { ...validConfig().vars, BOT_DIAGNOSTICS_ENABLED: "true" } }), /BOT_DIAGNOSTICS_ENABLED/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), vars: { ...validConfig().vars, BOT_ISSUE_DIAGNOSTICS_ENABLED: "false" } }), /enable sanitized Bot issue diagnostics/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), observability: { enabled: true } }), /persist unsampled custom issue logs/);
  const invocationLogsEnabled = validConfig();
  invocationLogsEnabled.observability.logs.invocation_logs = true;
  assert.throws(() => verifyAiStagingConfig(invocationLogsEnabled), /disabling ordinary invocation logs/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), version_metadata: { binding: "CF_VERSION_METADATA" } }), /runtime bindings must match Production/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), d1_databases: [{ ...validConfig().d1_databases[0], migrations_dir: "drizzle" }] }), /canonical Production migration/);
  const config = validConfig();
  config.queues.consumers[0].max_retries = 2;
  assert.throws(() => verifyAiStagingConfig(config), /delivery settings must match Production/);
});

test("rejects unsafe target flags, retired access variables, Cron, or extra D1 bindings", () => {
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), workers_dev: false }), /workers_dev/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), preview_urls: true }), /preview URLs/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), vars: { ...validConfig().vars, STAGING_ACCESS_REQUIRED: "true" } }), /retired access/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), triggers: { crons: ["*/15 * * * *"] } }), /must not have a Cron/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), d1_databases: [...validConfig().d1_databases, {}] }), /exactly one/);
});

test("canonical-prefix verifier validates the pinned config before reading only the migration ledger", () => {
  const canonical = ["0000_prod.sql", "0001_prod.sql", "0002_prod.sql"];
  const config = validConfig();
  let validated = false;
  const readQueries = [];
  const result = verifyCanonicalMigrationPrefix({
    config,
    canonical,
    validateConfig: (candidate) => {
      assert.deepEqual(verifyAiStagingConfig(candidate), verifyAiStagingConfig(config));
      validated = true;
    },
    readLedger: (queryText) => {
      assert.equal(validated, true, "the Staging config and pinned D1 identity are checked first");
      readQueries.push(queryText);
      return canonical.slice(0, 2).map((name) => ({ name }));
    },
  });
  assert.deepEqual(result, {
    state: "canonical-prefix", migrationCount: 2, databaseId: AI_STAGING_TARGET.databaseId, canonicalMigrationCount: 3,
  });
  assert.deepEqual(readQueries, ["SELECT name FROM d1_migrations ORDER BY id"]);
});

test("canonical-prefix verifier rejects an unpinned target before any ledger read", () => {
  const config = validConfig();
  config.d1_databases[0].database_id = AI_STAGING_TARGET.productionDatabaseId;
  let queried = false;
  assert.throws(() => verifyCanonicalMigrationPrefix({
    config,
    canonical: ["0000_prod.sql"],
    validateConfig: (candidate) => verifyAiStagingConfig(candidate),
    readLedger: () => { queried = true; return [{ name: "0000_prod.sql" }]; },
  }), /expected Staging/);
  assert.equal(queried, false);
});

test("canonical-prefix verifier accepts full or partial prefixes and rejects every non-prefix ledger", () => {
  const canonical = ["0000_prod.sql", "0001_prod.sql", "0002_prod.sql"];
  assert.deepEqual(assertCanonicalMigrationPrefix(canonical, canonical), { state: "canonical", migrationCount: 3 });
  assert.deepEqual(assertCanonicalMigrationPrefix(canonical.slice(0, 1), canonical), { state: "canonical-prefix", migrationCount: 1 });
  for (const invalid of [
    [],
    ["0000_old.sql"],
    [canonical[0], "0001_old.sql"],
    [canonical[0], canonical[2]],
    [canonical[1], canonical[0]],
    [...canonical, "0003_extra.sql"],
    [canonical[0], canonical[0]],
  ]) {
    assert.throws(() => assertCanonicalMigrationPrefix(invalid, canonical), /nonempty exact ordered prefix/);
  }
  assert.throws(() => assertCanonicalMigrationLedger(canonical.slice(0, 2), canonical), /does not exactly match/,
    "the post-migration exact check must reject a partial ledger");
});

test("retired reset CLI rejects before reading a config or accessing Wrangler", () => {
  const scriptPath = fileURLToPath(new URL("../scripts/rebuild-ai-staging-d1.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [scriptPath, "--reset-if-legacy", "/path/that/does/not/exist.json"], {
    cwd: rootDirectory,
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--reset-if-legacy is retired/);
  assert.doesNotMatch(result.stderr, /ENOENT|Wrangler|Cloudflare/);
});

test("the executable D1 verifier exposes no remote reset, schema query, scratch, or --file path", async () => {
  const script = await readFile(new URL("../scripts/rebuild-ai-staging-d1.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(script, /sqlite_master|--file|mkdtempSync|tmpdir|rmSync|writeFileSync/);
  assert.match(script, /SELECT name FROM d1_migrations ORDER BY id/);
});

test("offline historical SQL helper preserves Cloudflare-managed _cf_KV", () => {
  const sql = createStagingResetSql([
    { type: "table", name: "rooms", sql: "CREATE TABLE rooms (id TEXT PRIMARY KEY)" },
    { type: "table", name: "players", sql: "CREATE TABLE players (id TEXT PRIMARY KEY)" },
    { type: "table", name: "_cf_KV", sql: "CREATE TABLE _cf_KV (key TEXT PRIMARY KEY)" },
    { type: "table", name: "shared_response_window_submissions", sql: "CREATE TABLE child (room_id TEXT REFERENCES rooms(id), player_id TEXT REFERENCES players(id))" },
    { type: "trigger", name: "room_touch", sql: "CREATE TRIGGER room_touch" },
    { type: "table", name: "d1_migrations", sql: "CREATE TABLE d1_migrations (name TEXT)" },
  ]);
  assert.ok(sql.indexOf("DROP TRIGGER IF EXISTS \"room_touch\"") < sql.indexOf("DROP TABLE IF EXISTS \"rooms\""));
  assert.ok(sql.indexOf("DROP TABLE IF EXISTS \"shared_response_window_submissions\"") < sql.indexOf("DROP TABLE IF EXISTS \"rooms\""));
  assert.ok(sql.indexOf("DROP TABLE IF EXISTS \"shared_response_window_submissions\"") < sql.indexOf("DROP TABLE IF EXISTS \"players\""));
  assert.match(sql, /DELETE FROM d1_migrations;\n$/);
  assert.doesNotMatch(sql, /DROP TABLE IF EXISTS "d1_migrations"/);
  assert.doesNotMatch(sql, /DROP TABLE IF EXISTS "_cf_KV"/, "the Cloudflare-managed D1 key-value table is preserved");
  assert.throws(() => createStagingResetSql([{ type: "table", name: "unexpected-table;DROP", sql: "CREATE TABLE" }]), /unexpected SQLite object name/);
});
