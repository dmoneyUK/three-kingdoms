import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { AI_STAGING_TARGET, verifyAiStagingConfig } from "../scripts/verify-ai-staging-config.mjs";
import { prepareAiStagingConfig } from "../scripts/prepare-ai-staging-config.mjs";
import { classifyStagingMigrationLedger, createStagingResetSql } from "../scripts/rebuild-ai-staging-d1.mjs";

const rootDirectory = fileURLToPath(new URL("../", import.meta.url));

function validConfig() {
  return {
    name: AI_STAGING_TARGET.workerName,
    workers_dev: true,
    preview_urls: false,
    vars: {
      BOT_AI_ENABLED: "false",
      BOT_DEMO_ENABLED: "true",
      BOT_TEST_MODE_ENABLED: "false",
      BOT_DIAGNOSTICS_ENABLED: "false",
      BOT_DIAGNOSTICS_PRIVATE_STAGING: "false",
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
  };
}

test("accepts the isolated Staging targets with Production runtime parity", () => {
  assert.deepEqual(verifyAiStagingConfig(validConfig()), {
    workerName: AI_STAGING_TARGET.workerName,
    databaseBinding: "DB",
    databaseId: AI_STAGING_TARGET.databaseId,
    canonicalMigrationDirectory: fileURLToPath(new URL("../drizzle/production", import.meta.url)),
    productionDatabaseExcluded: true,
    workersDev: true,
    previewUrls: false,
    productionRuntimeVarsMatch: true,
    productionObservabilityMatch: true,
    botProgressQueueName: AI_STAGING_TARGET.queueName,
    botProgressQueueSettingsMatch: true,
    botProgressDurableObjectBound: true,
    cleanupCronEnabled: false,
  });
});

test("flattens the audited Staging overlay onto the built Worker without production bindings", async () => {
  const source = JSON.parse(await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  const outputPath = `${rootDirectory}/dist/server/wrangler.ai-staging.json`;
  const built = {
    name: source.name,
    main: "index.js",
    assets: { directory: "../client" },
    d1_databases: [{ binding: "DB", database_name: source.d1_databases[0].database_name,
      database_id: source.d1_databases[0].database_id, migrations_dir: "../../drizzle" }],
  };
  const config = prepareAiStagingConfig(built, source, outputPath, rootDirectory);
  assert.equal(config.name, AI_STAGING_TARGET.workerName);
  assert.equal(config.workers_dev, true);
  assert.equal(config.preview_urls, false);
  assert.equal(config.main, built.main);
  assert.equal(config.assets.directory, built.assets.directory);
  assert.equal(config.d1_databases[0].database_id, AI_STAGING_TARGET.databaseId);
  assert.equal(config.d1_databases[0].migrations_dir, "../../drizzle/production");
  assert.equal(config.queues.producers[0].queue, AI_STAGING_TARGET.queueName);
  assert.equal(config.migrations[0].tag, "aip-bot-progress-v1");
  assert.equal(JSON.stringify(config).includes(AI_STAGING_TARGET.productionDatabaseId), false);
  assert.deepEqual(verifyAiStagingConfig(config, { configPath: outputPath, rootDir: rootDirectory }), {
    workerName: AI_STAGING_TARGET.workerName,
    databaseBinding: "DB",
    databaseId: AI_STAGING_TARGET.databaseId,
    canonicalMigrationDirectory: fileURLToPath(new URL("../drizzle/production", import.meta.url)),
    productionDatabaseExcluded: true,
    workersDev: true,
    previewUrls: false,
    productionRuntimeVarsMatch: true,
    productionObservabilityMatch: true,
    botProgressQueueName: AI_STAGING_TARGET.queueName,
    botProgressQueueSettingsMatch: true,
    botProgressDurableObjectBound: true,
    cleanupCronEnabled: false,
  });
});

test("AI Staging mirrors Production migrations, runtime vars, observability, Queue and DO", async () => {
  const path = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));
  const config = JSON.parse(await readFile(path, "utf8"));
  const staging = config.env?.["ai-staging"];

  assert.equal(config.triggers, undefined, "Production has no Cron trigger");
  assert.equal(staging?.triggers, undefined, "Staging has no Cron trigger");
  assert.equal(config.observability, undefined);
  assert.equal(staging?.observability, undefined);
  assert.equal(config.version_metadata, undefined);
  assert.equal(staging?.version_metadata, undefined);
  assert.deepEqual(staging?.vars, config.vars, "all runtime feature flags match Production");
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
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), name: "three-kingdoms" }), /Worker name/);
  const built = { name: "three-kingdoms", d1_databases: [{ database_id: AI_STAGING_TARGET.databaseId }] };
  assert.throws(() => prepareAiStagingConfig(built, {}, `${rootDirectory}/dist/server/wrangler.ai-staging.json`, rootDirectory), /not the expected Production Worker artifact/);
  const config = validConfig();
  config.d1_databases[0].database_id = AI_STAGING_TARGET.productionDatabaseId;
  assert.throws(() => verifyAiStagingConfig(config), /expected Staging/);
  const embedded = { ...validConfig(), metadata: AI_STAGING_TARGET.productionDatabaseId };
  assert.throws(() => verifyAiStagingConfig(embedded), /contains the production/);
});

test("rejects runtime, migration or observability drift from Production", () => {
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), vars: { ...validConfig().vars, BOT_TEST_MODE_ENABLED: "true" } }), /BOT_TEST_MODE_ENABLED/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), vars: { ...validConfig().vars, BOT_DIAGNOSTICS_ENABLED: "true" } }), /BOT_DIAGNOSTICS_ENABLED/);
  assert.throws(() => verifyAiStagingConfig({ ...validConfig(), observability: { enabled: true } }), /observability settings must match Production/);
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

test("Staging reset runs only for the exact legacy ledger or reports the canonical chain", () => {
  const legacy = ["0000_old.sql", "0001_old.sql"];
  const canonical = ["0000_prod.sql", "0001_prod.sql"];
  assert.equal(classifyStagingMigrationLedger(legacy, legacy, canonical), "reset-required");
  assert.equal(classifyStagingMigrationLedger(canonical, legacy, canonical), "already-canonical");
  assert.throws(() => classifyStagingMigrationLedger(["0000_old.sql"], legacy, canonical), /neither the approved legacy chain/);
  assert.throws(() => classifyStagingMigrationLedger(["0000_prod.sql", "0001_old.sql"], legacy, canonical), /neither the approved legacy chain/);
});

test("Staging schema reset drops dependent tables before parents and clears only migration history", () => {
  const sql = createStagingResetSql([
    { type: "table", name: "rooms", sql: "CREATE TABLE rooms (id TEXT PRIMARY KEY)" },
    { type: "table", name: "players", sql: "CREATE TABLE players (id TEXT PRIMARY KEY)" },
    { type: "table", name: "shared_response_window_submissions", sql: "CREATE TABLE child (room_id TEXT REFERENCES rooms(id), player_id TEXT REFERENCES players(id))" },
    { type: "trigger", name: "room_touch", sql: "CREATE TRIGGER room_touch" },
    { type: "table", name: "d1_migrations", sql: "CREATE TABLE d1_migrations (name TEXT)" },
  ]);
  assert.ok(sql.indexOf("DROP TRIGGER IF EXISTS \"room_touch\"") < sql.indexOf("DROP TABLE IF EXISTS \"rooms\""));
  assert.ok(sql.indexOf("DROP TABLE IF EXISTS \"shared_response_window_submissions\"") < sql.indexOf("DROP TABLE IF EXISTS \"rooms\""));
  assert.ok(sql.indexOf("DROP TABLE IF EXISTS \"shared_response_window_submissions\"") < sql.indexOf("DROP TABLE IF EXISTS \"players\""));
  assert.match(sql, /DELETE FROM d1_migrations;\n$/);
  assert.doesNotMatch(sql, /DROP TABLE IF EXISTS "d1_migrations"/);
  assert.throws(() => createStagingResetSql([{ type: "table", name: "unexpected-table;DROP", sql: "CREATE TABLE" }]), /unexpected SQLite object name/);
});
