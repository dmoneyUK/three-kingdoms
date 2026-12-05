import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const AI_STAGING_TARGET = Object.freeze({
  workerName: "three-kingdoms-ai-staging",
  databaseName: "three-kingdoms-ai-staging-db",
  databaseId: "62616495-59ea-4a9c-b669-2d3267a83cab",
  productionDatabaseId: "3151997a-f69e-4a45-ab51-9e4fd062aeb3",
});

export function verifyAiStagingConfig(config) {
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
  if (config?.version_metadata?.binding !== "CF_VERSION_METADATA") {
    throw new Error("Staging Worker must bind its deployed version metadata");
  }
  if (config?.observability?.enabled !== true || config?.observability?.logs?.enabled === false) {
    throw new Error("Cloudflare Workers Logs must be enabled in the effective Staging config");
  }
  if (config?.observability?.head_sampling_rate !== 1) {
    throw new Error("Staging Workers Logs head_sampling_rate must be 1");
  }
  if (config?.observability?.logs?.invocation_logs !== false) {
    throw new Error("AI Staging automatic invocation logs must be disabled without sampling custom logs");
  }
  if (config?.observability?.logs?.head_sampling_rate !== undefined && config.observability.logs.head_sampling_rate !== 1) {
    throw new Error("Staging Workers Logs sampling rate must be 1");
  }
  if (config?.vars?.BOT_AI_ENABLED !== "false") {
    throw new Error("BOT_AI_ENABLED must be the string false");
  }
  if (config?.vars?.BOT_DEMO_ENABLED !== "true") {
    throw new Error("BOT_DEMO_ENABLED must be the string true in the verified Staging deployment config");
  }
  if (config?.vars?.BOT_TEST_MODE_ENABLED !== "true") {
    throw new Error("BOT_TEST_MODE_ENABLED must be the string true only in the verified AI Staging config");
  }
  if (config?.vars?.BOT_DIAGNOSTICS_ENABLED !== "true") {
    throw new Error("BOT_DIAGNOSTICS_ENABLED must be the string true only in the verified Staging deployment config");
  }
  if (config?.vars?.BOT_DIAGNOSTICS_PRIVATE_STAGING !== "true") {
    throw new Error("BOT_DIAGNOSTICS_PRIVATE_STAGING must be the string true only in the verified Staging deployment config");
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
    throw new Error("Staging config must not contain retired run-bound access or hourly-limit bypass variables");
  }
  if (config?.vars?.BOT_DIAGNOSTICS_PRIVATE_STAGING === "true" && config.targetEnvironment !== "ai-staging") {
    throw new Error("private Bot diagnostics may only be enabled for AI Staging");
  }
  if (config?.triggers?.crons?.length || Object.hasOwn(config ?? {}, "crons")) {
    throw new Error("the AI Staging Worker must not have a Cron trigger; cleanup is lazy and bounded");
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
  if (JSON.stringify(config).includes(AI_STAGING_TARGET.productionDatabaseId)) {
    throw new Error("generated config contains the production D1 database ID");
  }
  const queueName = "three-kingdoms-ai-staging-bot-progress";
  const queueProducer = config?.queues?.producers?.find((producer) => producer?.binding === "BOT_CONTINUATIONS");
  if (queueProducer?.queue !== queueName) {
    throw new Error("AI Staging must bind the isolated Bot progress Queue producer");
  }
  const queueConsumer = config?.queues?.consumers?.find((consumer) => consumer?.queue === queueName);
  if (!queueConsumer || queueConsumer.max_batch_size !== 1 || queueConsumer.max_batch_timeout !== 1) {
    throw new Error("AI Staging Bot progress Queue must use one-message, short-timeout delivery");
  }
  const durableBinding = config?.durable_objects?.bindings?.find((binding) => binding?.name === "BOT_PROGRESS_DO");
  if (durableBinding?.class_name !== "BotProgressAlarm") {
    throw new Error("AI Staging must bind the room Bot progress Durable Object");
  }
  if (!config?.migrations?.some((migration) => migration?.new_sqlite_classes?.includes("BotProgressAlarm"))) {
    throw new Error("AI Staging must include the additive Bot progress Durable Object migration");
  }

  return Object.freeze({
    workerName: AI_STAGING_TARGET.workerName,
    databaseBinding: "DB",
    stagingDatabaseIdMatches: true,
    productionDatabaseExcluded: true,
    workersDev: true,
    previewUrls: false,
    workersLogsEnabled: true,
    automaticInvocationLogsDisabled: true,
    headSamplingRate: 1,
    botAiEnabled: false,
    botDemoEnabled: true,
    botTestModeEnabled: true,
    botDemoHourlyAddLimitDisabled: false,
    botDiagnosticsEnabled: true,
    privateStagingBotDiagnosticsEnabled: true,
    publicStaging: true,
    versionMetadataBound: true,
    cleanupCronEnabled: false,
    botProgressQueueName: queueName,
    botProgressDurableObjectBound: true,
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

  const evidence = verifyAiStagingConfig(config);
  console.log(JSON.stringify(evidence));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Staging target verification failed: ${error.message}`);
    process.exitCode = 1;
  });
}
