import { readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { AI_STAGING_TARGET, verifyAiStagingConfig } from "./verify-ai-staging-config.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`${label} is missing or is not valid JSON.`);
  }
}

export function prepareAiStagingConfig(builtConfig, sourceConfig, outputPath, rootDir = root) {
  if (builtConfig?.name !== "three-kingdoms"
    || builtConfig?.d1_databases?.length !== 1
    || builtConfig.d1_databases[0]?.database_id !== AI_STAGING_TARGET.productionDatabaseId) {
    throw new Error("The build output is not the expected Production Worker artifact; Staging config was not generated.");
  }
  if (sourceConfig?.name !== "three-kingdoms" || sourceConfig.d1_databases?.length !== 1
    || sourceConfig.d1_databases[0]?.database_id !== AI_STAGING_TARGET.productionDatabaseId) {
    throw new Error("The source Wrangler file is not pinned to the expected Production configuration.");
  }
  const staging = sourceConfig.env?.["ai-staging"];
  if (!staging || staging.d1_databases?.length !== 1) {
    throw new Error("The source Wrangler file has no complete isolated AI Staging environment.");
  }

  const config = structuredClone(builtConfig);
  config.name = AI_STAGING_TARGET.workerName;
  config.workers_dev = staging.workers_dev === true;
  config.preview_urls = staging.preview_urls === true;
  config.compatibility_date = sourceConfig.compatibility_date;
  config.compatibility_flags = structuredClone(sourceConfig.compatibility_flags ?? []);
  config.vars = { ...(sourceConfig.vars ?? {}), ...(staging.vars ?? {}) };
  config.d1_databases = structuredClone(staging.d1_databases);
  config.d1_databases[0].migrations_dir = relative(
    dirname(outputPath), resolve(rootDir, staging.d1_databases[0].migrations_dir),
  ).split(sep).join("/");
  config.queues = structuredClone(staging.queues ?? sourceConfig.queues ?? {});
  config.durable_objects = structuredClone(staging.durable_objects ?? sourceConfig.durable_objects ?? {});
  config.migrations = structuredClone(staging.migrations ?? sourceConfig.migrations ?? []);
  for (const key of ["observability", "version_metadata"]) {
    if (Object.hasOwn(staging, key)) config[key] = structuredClone(staging[key]);
    else if (Object.hasOwn(sourceConfig, key)) config[key] = structuredClone(sourceConfig[key]);
    else delete config[key];
  }
  config.triggers = structuredClone(staging.triggers ?? {});
  delete config.env;
  delete config.targetEnvironment;

  verifyAiStagingConfig(config, { configPath: outputPath, rootDir });
  return config;
}

function main() {
  const [builtPath = "dist/server/wrangler.json", outputArg = "dist/server/wrangler.ai-staging.json"] = process.argv.slice(2);
  const sourcePath = resolve(root, "wrangler.jsonc");
  const outputPath = resolve(root, outputArg);
  const config = prepareAiStagingConfig(readJson(resolve(root, builtPath), "Built Worker config"),
    readJson(sourcePath, "Source Wrangler config"), outputPath, root);
  writeFileSync(outputPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  console.log(JSON.stringify({ workerName: config.name, configPath: outputPath,
    databaseId: config.d1_databases[0].database_id, queue: AI_STAGING_TARGET.queueName,
    migrationDirectory: config.d1_databases[0].migrations_dir }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`AI Staging config generation failed: ${error instanceof Error ? error.message : "unknown failure"}`);
    process.exitCode = 1;
  }
}
