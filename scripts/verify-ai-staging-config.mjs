import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const AI_STAGING_TARGET = Object.freeze({
  workerName: "three-kingdoms-ai-staging",
  databaseName: "three-kingdoms-ai-staging-db",
  databaseId: "62616495-59ea-4a9c-b669-2d3267a83cab",
  productionDatabaseId: "3151997a-f69e-4a45-ab51-9e4fd062aeb3",
  queueName: "three-kingdoms-ai-staging-bot-progress",
  deadLetterQueueName: "three-kingdoms-ai-staging-bot-progress-dlq",
});

const productionRuntimeVars = Object.freeze({
  BOT_AI_ENABLED: "false",
  BOT_DEMO_ENABLED: "true",
  BOT_TEST_MODE_ENABLED: "false",
  BOT_DIAGNOSTICS_ENABLED: "false",
  BOT_DIAGNOSTICS_PRIVATE_STAGING: "false",
});

function queueRetryCount(consumer) {
  return consumer.max_retries ?? 2;
}

export function verifyAiStagingConfig(config, { configPath = resolve("wrangler.jsonc"), rootDir = process.cwd() } = {}) {
  if (config?.targetEnvironment !== "ai-staging") {
    throw new Error("generated config is not targeted at ai-staging");
  }
  if (config?.name !== AI_STAGING_TARGET.workerName) {
    throw new Error("generated Worker name is not the Staging Worker");
  }
  if (config?.workers_dev !== true) {
    throw new Error("Staging Worker must have workers_dev enabled");
  }
  if (config?.preview_urls !== false) {
    throw new Error("Staging Worker preview URLs must be disabled");
  }
  if (config?.version_metadata !== undefined) {
    throw new Error("Staging Worker runtime bindings must match Production");
  }
  if (config?.vars?.BOT_ISSUE_DIAGNOSTICS_ENABLED !== "true") {
    throw new Error("AI Staging must enable sanitized Bot issue diagnostics");
  }
  if (config?.observability?.enabled !== true || config?.observability?.head_sampling_rate !== 1
    || config?.observability?.logs?.enabled !== true || config?.observability?.logs?.persist !== true
    || config?.observability?.logs?.head_sampling_rate !== 1
    || config?.observability?.logs?.invocation_logs !== false) {
    throw new Error("AI Staging must persist unsampled custom issue logs while disabling ordinary invocation logs");
  }
  for (const [key, expectedValue] of Object.entries(productionRuntimeVars)) {
    if (config?.vars?.[key] !== expectedValue) {
      throw new Error(`${key} must match the Production runtime value ${expectedValue}`);
    }
  }
  const retiredAccessVars = [
    "BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT",
    "STAGING_ACCESS_REQUIRED",
    "STAGING_ACCESS_DIGEST",
    "STAGING_ACCESS_EXPIRES_AT_EPOCH_MS",
    "STAGING_ACCESS_VERSION_TAG",
  ];
  const serializedConfig = JSON.stringify(config);
  if (retiredAccessVars.some((key) => serializedConfig.includes(key))) {
    throw new Error("Staging config must not contain retired access or hourly-limit bypass variables");
  }
  if (config?.triggers?.crons?.length || Object.hasOwn(config ?? {}, "crons")) {
    throw new Error("the AI Staging Worker must not have a Cron trigger");
  }
  if (!Array.isArray(config?.d1_databases) || config.d1_databases.length !== 1) {
    throw new Error("generated config must contain exactly one D1 binding");
  }

  const [database] = config.d1_databases;
  if (database?.binding !== "DB") {
    throw new Error("the sole D1 binding must be DB");
  }
  if (database?.database_name !== AI_STAGING_TARGET.databaseName) {
    throw new Error("DB is not bound to the Staging database name");
  }
  if (database?.database_id !== AI_STAGING_TARGET.databaseId) {
    throw new Error("DB is not bound to the expected Staging database ID");
  }
  if (typeof database?.migrations_dir !== "string"
    || resolve(dirname(configPath), database.migrations_dir) !== resolve(rootDir, "drizzle/production")) {
    throw new Error("AI Staging must use the canonical Production migration directory");
  }
  if (serializedConfig.includes(AI_STAGING_TARGET.productionDatabaseId)) {
    throw new Error("generated config contains the production D1 database ID");
  }
  const queueProducer = config?.queues?.producers?.find((producer) => producer?.binding === "BOT_CONTINUATIONS");
  if (queueProducer?.queue !== AI_STAGING_TARGET.queueName) {
    throw new Error("AI Staging must bind the isolated Bot progress Queue producer");
  }
  const queueConsumer = config?.queues?.consumers?.find((consumer) => consumer?.queue === AI_STAGING_TARGET.queueName);
  if (!queueConsumer || queueConsumer.max_batch_size !== 1 || queueConsumer.max_batch_timeout !== 1
    || queueRetryCount(queueConsumer) !== 10
    || queueConsumer.dead_letter_queue !== AI_STAGING_TARGET.deadLetterQueueName) {
    throw new Error("AI Staging Bot progress Queue delivery settings must match Production");
  }
  const durableBinding = config?.durable_objects?.bindings?.find((binding) => binding?.name === "BOT_PROGRESS_DO");
  if (durableBinding?.class_name !== "BotProgressAlarm") {
    throw new Error("AI Staging must bind the Production Bot progress Durable Object class");
  }
  const migrations = config?.migrations ?? [];
  if (migrations.length !== 1 || !migrations[0]?.tag || migrations[0]?.new_sqlite_classes?.length !== 1
    || migrations[0].new_sqlite_classes[0] !== "BotProgressAlarm") {
    throw new Error("AI Staging must register the isolated Bot progress Durable Object migration");
  }

  return Object.freeze({
    workerName: AI_STAGING_TARGET.workerName,
    databaseBinding: "DB",
    databaseId: AI_STAGING_TARGET.databaseId,
    canonicalMigrationDirectory: resolve(dirname(configPath), database.migrations_dir),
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
}

async function main() {
  const configPath = resolve(process.argv[2] ?? "dist/server/wrangler.json");
  let config;
  try {
    config = JSON.parse(await readFile(configPath, "utf8"));
  } catch {
    throw new Error("generated Staging Wrangler config is missing or invalid JSON");
  }

  console.log(JSON.stringify(verifyAiStagingConfig(config, { configPath, rootDir: resolve(".") })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Staging target verification failed: ${error.message}`);
    process.exitCode = 1;
  });
}
