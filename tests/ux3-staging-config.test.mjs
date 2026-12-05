import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  DEFAULT_GENERATED_CONFIG_PATH,
  UX3_STAGING_D1_SENTINEL,
  verifyUx3StagingConfig,
} from "../scripts/verify-ux3-staging-config.mjs";

const LOCAL_FIXTURE_D1_ID = "8a5a0648-1c23-4adf-9a38-f9c6449711a0";
const EXPECTED_PRODUCTION_D1_ID = "3151997a-f69e-4a45-ab51-9e4fd062aeb3";
const EXPECTED_STAGING_D1_ID = "62616495-59ea-4a9c-b669-2d3267a83cab";
const UX3_WORKFLOW = readFileSync(new URL("../.github/workflows/ux3-ci.yml", import.meta.url), "utf8");

const BASE_CONFIG = Object.freeze({
  targetEnvironment: "ai-staging",
  name: "three-kingdoms-ai-staging",
  topLevelName: "three-kingdoms",
  definedEnvironments: ["ai-staging"],
  workers_dev: true,
  preview_urls: false,
  routes: [],
  triggers: { crons: [] },
  vars: {},
  d1_databases: [
    {
      binding: "DB",
      database_name: "three-kingdoms-ai-staging-db",
      database_id: EXPECTED_STAGING_D1_ID,
      migrations_dir: "../../drizzle",
    },
  ],
  kv_namespaces: [],
  r2_buckets: [],
  services: [],
  durable_objects: { bindings: [] },
  queues: { producers: [], consumers: [] },
  ai_search: [],
  ai_search_namespaces: [],
  vectorize: [],
  workflows: [],
});

const guardScript = fileURLToPath(new URL("../scripts/verify-ux3-staging-config.mjs", import.meta.url));
const cloneConfig = () => structuredClone(BASE_CONFIG);

test("preparation accepts the generated config for the existing shared Staging target", () => {
  const result = verifyUx3StagingConfig(cloneConfig(), { mode: "preparation" });
  assert.deepEqual(result, { mode: "preparation", databaseIdClass: "shared-staging" });
});

test("the generated ../../drizzle path resolves from the actual generated config location", () => {
  const result = verifyUx3StagingConfig(cloneConfig(), {
    mode: "preparation",
    configPath: DEFAULT_GENERATED_CONFIG_PATH,
  });
  assert.deepEqual(result, { mode: "preparation", databaseIdClass: "shared-staging" });
});

test("preparation permits only empty legacy binding and unsafe defaults", () => {
  const config = cloneConfig();
  config.wasm_modules = [];
  config.text_blobs = [];
  config.data_blobs = [];
  config.unsafe_hello_world = [];
  config.unsafe = {};
  assert.deepEqual(
    verifyUx3StagingConfig(config, { mode: "preparation" }),
    { mode: "preparation", databaseIdClass: "shared-staging" },
  );
});

test("preparation accepts a local fixture UUID only when separately supplied", () => {
  const config = cloneConfig();
  config.d1_databases[0].database_id = LOCAL_FIXTURE_D1_ID;
  assert.throws(() => verifyUx3StagingConfig(config, { mode: "preparation" }), /explicitly allowed local fixture/);
  assert.deepEqual(
    verifyUx3StagingConfig(config, { mode: "preparation", localD1Id: LOCAL_FIXTURE_D1_ID }),
    { mode: "preparation", databaseIdClass: "local-fixture" },
  );
});

test("offline hosted validation requires the approved shared Staging UUID and permits only its D1 remote flag", () => {
  const config = cloneConfig();
  config.d1_databases[0].remote = true;
  assert.throws(() => verifyUx3StagingConfig(config, { mode: "hosted" }), /approved shared Staging database UUID/);
  assert.deepEqual(
    verifyUx3StagingConfig(config, { mode: "hosted", expectedD1Id: EXPECTED_STAGING_D1_ID }),
    { mode: "hosted", databaseIdClass: "hosted-expected" },
  );
});

const preparationRejections = [
  ["rejects a missing generated config", null, /missing or invalid/],
  ["rejects a wrong generated target environment", (c) => { c.targetEnvironment = "production"; }, /targetEnvironment/],
  ["rejects missing or additional environment names", (c) => { c.definedEnvironments = ["ai-staging", "production"]; }, /definedEnvironments/],
  ["rejects a production Worker name", (c) => { c.name = "three-kingdoms"; }, /existing shared Staging Worker/],
  ["rejects a production database name", (c) => { c.d1_databases[0].database_name = "three-kingdoms-db"; }, /existing shared Staging database/],
  ["rejects the production D1 UUID", (c) => { c.d1_databases[0].database_id = EXPECTED_PRODUCTION_D1_ID; }, /protected production database or preparation sentinel/],
  ["rejects the preparation sentinel D1 UUID", (c) => { c.d1_databases[0].database_id = UX3_STAGING_D1_SENTINEL; }, /protected production database or preparation sentinel/],
  ["rejects an unapproved real-looking D1 UUID", (c) => { c.d1_databases[0].database_id = LOCAL_FIXTURE_D1_ID; }, /explicitly allowed local fixture/],
  ["rejects an invalid D1 UUID", (c) => { c.d1_databases[0].database_id = "not-a-uuid"; }, /must be a UUID/],
  ["rejects a missing D1 binding", (c) => { c.d1_databases = []; }, /exactly one D1 binding/],
  ["rejects an additional D1 binding", (c) => { c.d1_databases.push(structuredClone(c.d1_databases[0])); }, /exactly one D1 binding/],
  ["rejects an incorrect D1 binding name", (c) => { c.d1_databases[0].binding = "OTHER"; }, /binding must be DB/],
  ["rejects an incorrect migration directory", (c) => { c.d1_databases[0].migrations_dir = "other"; }, /trusted checkout drizzle directory/],
  ["rejects an unexpected D1 option", (c) => { c.d1_databases[0].preview_database_id = LOCAL_FIXTURE_D1_ID; }, /not an allowed field/],
  ["rejects disabled workers.dev", (c) => { c.workers_dev = false; }, /workers_dev must be true/],
  ["rejects a missing workers.dev guard", (c) => { delete c.workers_dev; }, /workers_dev must be true/],
  ["rejects preview URLs", (c) => { c.preview_urls = true; }, /preview_urls must be false/],
  ["rejects a missing preview URL guard", (c) => { delete c.preview_urls; }, /preview_urls must be false/],
  ["rejects a worker route", (c) => { c.routes = [{ pattern: "example.com/*" }]; }, /routes must be absent or empty/],
  ["rejects a custom domain", (c) => { c.custom_domains = ["example.com"]; }, /custom_domains must be absent or empty/],
  ["rejects a Cron trigger", (c) => { c.triggers.crons = ["*/5 * * * *"]; }, /triggers.crons must be empty/],
  ["rejects remote D1 mode", (c) => { c.d1_databases[0].remote = true; }, /not an allowed field|remote binding is forbidden/],
  ["rejects an extra KV binding", (c) => { c.kv_namespaces = [{ binding: "CACHE", id: "x" }]; }, /additional binding/],
  ["rejects an extra R2 binding", (c) => { c.r2_buckets = [{ binding: "ASSETS", bucket_name: "x" }]; }, /additional binding/],
  ["rejects an extra service binding", (c) => { c.services = [{ binding: "AI", service: "worker" }]; }, /additional binding/],
  ["rejects an extra Durable Object binding", (c) => { c.durable_objects.bindings = [{ name: "X", class_name: "X" }]; }, /additional binding/],
  ["rejects an extra queue binding", (c) => { c.queues.producers = [{ binding: "BOT_QUEUE", queue: "x" }]; }, /additional binding|Bot flag/],
  ["rejects an unknown extra binding collection", (c) => { c.custom_bindings = [{ name: "X" }]; }, /additional binding/],
  ["rejects the local test capability even when disabled", (c) => { c.vars.WTK_TEST_CAPABILITIES = "0"; }, /WTK_TEST_CAPABILITIES/],
  ["rejects a nested local test capability", (c) => { c.dev = { WTK_TEST_CAPABILITIES: "1" }; }, /WTK_TEST_CAPABILITIES/],
  ["rejects any Bot flag, including a false flag", (c) => { c.vars.BOT_PLAYER_ENABLED = false; }, /Bot flag/],
  ["rejects AI flags even when disabled", (c) => { c.vars.AI_PLAYER_ENABLED = false; }, /AI flag/],
  ["rejects camel-case Bot flags", (c) => { c.vars.botPlayerEnabled = false; }, /Bot flag/],
  ["rejects camel-case AI flags", (c) => { c.vars.aiPlayerEnabled = false; }, /AI flag/],
];

for (const [title, mutate, expected] of preparationRejections) {
  test(`preparation ${title}`, () => {
    if (!mutate) {
      assert.throws(() => verifyUx3StagingConfig(mutate, { mode: "preparation" }), expected);
      return;
    }
    const config = cloneConfig();
    mutate(config);
    assert.throws(() => verifyUx3StagingConfig(config, { mode: "preparation" }), expected);
  });
}

test("preparation rejects an absolute migration path ending in drizzle", () => {
  const config = cloneConfig();
  config.d1_databases[0].migrations_dir = join(tmpdir(), "untrusted-checkout", "drizzle");
  assert.throws(
    () => verifyUx3StagingConfig(config, { mode: "preparation" }),
    /trusted checkout drizzle directory/,
  );
});

test("preparation rejects a traversal migration path ending in drizzle", () => {
  const config = cloneConfig();
  config.d1_databases[0].migrations_dir = "../../../tmp/drizzle";
  assert.throws(
    () => verifyUx3StagingConfig(config, { mode: "preparation" }),
    /trusted checkout drizzle directory/,
  );
});

test("preparation rejects a generated config path outside the trusted checkout", () => {
  const config = cloneConfig();
  assert.throws(
    () => verifyUx3StagingConfig(config, {
      mode: "preparation",
      configPath: join(tmpdir(), "untrusted-checkout", "dist", "server", "wrangler.json"),
    }),
    /generated config path must be inside the trusted checkout/,
  );
});

for (const key of ["wasm_modules", "text_blobs", "data_blobs"]) {
  test(`preparation rejects an active ${key} legacy binding map`, () => {
    const config = cloneConfig();
    config[key] = [{ binding: "UNSAFE_BINDING", name: "active" }];
    assert.throws(
      () => verifyUx3StagingConfig(config, { mode: "preparation" }),
      /legacy named binding map must be empty/,
    );
  });
}

test("the R6 workflow deploys only the shared Staging target after all CI jobs", () => {
  const deployJob = UX3_WORKFLOW.split("  deploy-staging:")[1];
  assert.ok(deployJob, "workflow has a dedicated Staging deployment job");
  assert.match(deployJob, /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/ux3'/);
  assert.match(deployJob, /needs: \[staging-config, lint-fast, api, browser-smoke\]/);
  assert.match(deployJob, /group: cloudflare-deploy-refs\/heads\/feature\/smart-bot-player/,
    "UX3 Staging shares the active AI Staging workflow lock without changing the AI branch");
  assert.match(deployJob, /cancel-in-progress: false/);
  assert.match(deployJob, /CLOUDFLARE_ENV: ai-staging/);
  assert.match(deployJob, /--config dist\/server\/wrangler\.json/);
  assert.match(deployJob, /wrangler deploy --config dist\/server\/wrangler\.json --name three-kingdoms-ai-staging/);
  assert.match(deployJob, /three-kingdoms-ai-staging\.dai-jinge\.workers\.dev/);
  assert.match(deployJob, /git merge-base --is-ancestor origin\/main/);
  assert.doesNotMatch(deployJob, /three-kingdoms\.dai-jinge\.workers\.dev|3151997a-f69e-4a45-ab51-9e4fd062aeb3|--name three-kingdoms(?:\s|$)|wrangler d1 .*migrations apply/,
    "the CI workflow must never publish to Production or mutate remote D1 migrations");
});

test("preparation rejects active unsafe settings", () => {
  const config = cloneConfig();
  config.unsafe = { bindings: [{ name: "ACTIVE_UNSAFE_BINDING" }] };
  assert.throws(
    () => verifyUx3StagingConfig(config, { mode: "preparation" }),
    /unsafe setting is forbidden/,
  );
});

test("preparation rejects a non-empty unsafe hello-world default", () => {
  const config = cloneConfig();
  config.unsafe_hello_world = ["active"];
  assert.throws(
    () => verifyUx3StagingConfig(config, { mode: "preparation" }),
    /unsafe setting is forbidden/,
  );
});

test("preparation rejects a remote flag anywhere outside the D1 entry", () => {
  const config = cloneConfig();
  config.unexpected = { remote: true };
  assert.throws(() => verifyUx3StagingConfig(config, { mode: "preparation" }), /remote binding is forbidden/);
});

test("secret-like generated values are rejected without echoing their contents", () => {
  const config = cloneConfig();
  config.vars.CLOUDFLARE_API_TOKEN = "do-not-print-this";
  assert.throws(() => verifyUx3StagingConfig(config, { mode: "preparation" }), (error) => {
    assert.match(error.message, /secret-like value/);
    assert.doesNotMatch(error.message, /do-not-print-this/);
    return true;
  });
});

test("hosted mode rejects the preparation sentinel and protected or mismatched IDs", () => {
  const sentinel = cloneConfig();
  sentinel.d1_databases[0].database_id = UX3_STAGING_D1_SENTINEL;
  assert.throws(
    () => verifyUx3StagingConfig(sentinel, { mode: "hosted", expectedD1Id: EXPECTED_STAGING_D1_ID }),
    /protected production database or preparation sentinel/,
  );

  for (const id of [EXPECTED_PRODUCTION_D1_ID, LOCAL_FIXTURE_D1_ID]) {
    const config = cloneConfig();
    config.d1_databases[0].database_id = id;
    assert.throws(
      () => verifyUx3StagingConfig(config, { mode: "hosted", expectedD1Id: EXPECTED_STAGING_D1_ID }),
      /protected production database or preparation sentinel|does not match/,
    );
  }
});

test("hosted mode rejects a remote binding outside the explicitly allowed D1", () => {
  const config = cloneConfig();
  config.d1_databases[0].database_id = EXPECTED_STAGING_D1_ID;
  config.unexpected = { remote: true };
  assert.throws(
    () => verifyUx3StagingConfig(config, { mode: "hosted", expectedD1Id: EXPECTED_STAGING_D1_ID }),
    /remote binding is forbidden/,
  );
});

test("CLI rejects unreadable and invalid generated configs without echoing content", () => {
  const directory = mkdtempSync(join(tmpdir(), "ux3-staging-config-test-"));
  const invalidJson = join(directory, "invalid.json");
  writeFileSync(invalidJson, "private-token-value {", "utf8");
  try {
    const missing = spawnSync(process.execPath, [
      guardScript, "--mode", "preparation", "--config", join(directory, "missing.json"),
    ], { encoding: "utf8" });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /could not be read/);

    const invalid = spawnSync(process.execPath, [
      guardScript, "--mode", "preparation", "--config", invalidJson,
    ], { encoding: "utf8" });
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /missing or invalid JSON/);
    assert.doesNotMatch(invalid.stderr, /private-token-value/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
