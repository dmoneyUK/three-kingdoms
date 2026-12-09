import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const templateRoot = realpathSync(resolve(fileURLToPath(new URL("../", import.meta.url))));
const STAGING = Object.freeze({
  worker: "three-kingdoms-ai-staging",
  url: "https://three-kingdoms-ai-staging.dai-jinge.workers.dev",
  database: "three-kingdoms-ai-staging-db",
  databaseId: "62616495-59ea-4a9c-b669-2d3267a83cab",
  productionDatabaseId: "3151997a-f69e-4a45-ab51-9e4fd062aeb3",
  botQueue: "three-kingdoms-ai-staging-bot-progress",
  botDlq: "three-kingdoms-ai-staging-bot-progress-dlq",
  durableObject: "BotProgressAlarm",
  migrationTag: "aip-bot-progress-v1",
});

const TRUSTED_SOURCE_BLOBS = Object.freeze({
  "package.json": "b4984c0589ec2da795fd7e4f24a39bb3778463ba",
  "package-lock.json": "9c877132fae69e25cf9e38c7493dac4b8538efdc",
  "scripts/verify-ai-staging-config.mjs": "27544d2863006a562ddd25fea3a868bb2e3fa7dd",
  "scripts/rebuild-ai-staging-d1.mjs": "7c72a9b3ffb30870fc0e1f5bef5986d00168cfd7",
  "scripts/verify-ai-staging-deployment.mjs": "8a9933856b2e1c437aee7525c095ebff36faac2f",
});

const FORBIDDEN_HOSTED_GAME_STEPS = [
  "run-ai-staging-hosted-smoke.mjs",
  "initialize-ai-staging-hosted-smoke-evidence.mjs",
  "close-ai-staging-smoke-room.mjs",
  "STAGING_PRIVATE_ROOM_CONTEXT",
  "normal idle expiry",
  "Require successful smoke",
];

function gitBlobSha(buffer) {
  return createHash("sha1").update(Buffer.concat([
    Buffer.from(`blob ${buffer.length}\0`),
    buffer,
  ])).digest("hex");
}

function readText(root, path) {
  return readFileSync(resolve(root, path), "utf8");
}

function verifyWorkflowText(source) {
  assert.match(source, /^on:\n {2}workflow_call:\s*$/m, "the template must only be callable, not self-triggering");
  assert.doesNotMatch(source, /^\s+(?:push|pull_request|pull_request_target|workflow_dispatch):/m);
  for (const job of ["staging-lint-fast", "staging-api", "staging-config", "staging-browser", "staging-publish"]) {
    assert.match(source, new RegExp(`^  ${job}:`, "m"), `missing required job ${job}`);
  }
  const publishAt = source.indexOf("  staging-publish:");
  assert.notEqual(publishAt, -1);
  const publish = source.slice(publishAt);
  const validationJobs = source.slice(0, publishAt);
  assert.match(publish, /needs: \[staging-lint-fast, staging-api, staging-config, staging-browser\]/);
  assert.match(validationJobs, /check-source \.\s+--template \.shared-staging-template\s+--workflow-sha "\$\{\{ job\.workflow_sha \}\}"/);
  assert.doesNotMatch(publish, /check-source/);
  assert.match(publish, /github\.event_name == 'push'/);
  assert.match(publish, /refs\/heads\/feature\/smart-bot-player/);
  assert.match(publish, /refs\/heads\/ux3/);
  assert.match(publish, /name: ai-staging/);
  assert.match(publish, /group: cloudflare-deploy-refs\/heads\/feature\/smart-bot-player/);
  assert.match(publish, /queue: max/);
  assert.match(publish, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(publish, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
  assert.doesNotMatch(publish, /secrets\.WTK_STAGING_CLOUDFLARE_/);
  assert.doesNotMatch(publish, /WTK_STAGING_MIGRATION_AUTHORIZATION_SHA/);
  assert.match(publish, /d1 execute "\$STAGING_DATABASE" --remote --yes --json/);
  assert.match(publish, /verify-room-safety/);
  assert.match(publish, /git merge-base origin\/main/);
  assert.match(publish, /verify-main-delta/);
  assert.match(source, /node-version: "22\.13\.0"/);
  assert.match(source, /npm ci/);
  assert.match(source, /npm run lint/);
  assert.match(source, /npm run build/);
  assert.match(source, /npm run test:fast/);
  assert.match(source, /npm run test:api/);
  assert.match(source, /npm run test:browser:smoke/);
  assert.match(source, /playwright install --with-deps chromium/);
  assert.match(source, /verify-ai-staging-config\.mjs/);
  assert.match(source, /rebuild-ai-staging-d1\.mjs --verify-canonical-prefix/);
  assert.match(source, /d1 migrations apply "\$STAGING_DATABASE" --remote/);
  assert.match(source, /verify-shared-staging-contract\.mjs verify-published/);
  assert.match(source, /verify-shared-staging-contract\.mjs verify-final/);
  assert.match(source, /\/api\/health/);
  assert.match(source, /\$STAGING_URL\//);
  assert.match(source, /three-kingdoms-ai-staging/);
  assert.match(source, /62616495-59ea-4a9c-b669-2d3267a83cab|STAGING_DATABASE/);
  assert.doesNotMatch(source, /3151997a-f69e-4a45-ab51-9e4fd062aeb3/);
  for (const blocked of FORBIDDEN_HOSTED_GAME_STEPS) {
    assert.equal(source.includes(blocked), false, `forbidden live game step remains: ${blocked}`);
  }
  assert.doesNotMatch(publish, /(?:--request\s+POST|-X\s+POST|--data(?:-raw|-binary)?\b)/i);
  assert.doesNotMatch(publish, /GAME_TEST_URL|STAGING_PRIVATE_ROOM_CONTEXT|scripts\/.*smoke/i);
  assert.doesNotMatch(validationJobs, /CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
  assert.doesNotMatch(source, /continue-on-error:\s*true/);
  verifyOfflinePolicyMatrix();
  return { workflowCallOnly: true, jobs: 5, hostedGameSmoke: "NOT_RUN_BY_POLICY", browser: "LOCAL_ONLY" };
}

function publishAllowed({ eventName, repository = "dmoneyUK/three-kingdoms", ref }) {
  return eventName === "push"
    && repository === "dmoneyUK/three-kingdoms"
    && ["refs/heads/feature/smart-bot-player", "refs/heads/ux3"].includes(ref);
}

function migrationAction({ state, sourceSha, authorizedSha }) {
  if (state === "canonical") return "NOOP";
  if (state === "canonical-prefix" && sourceSha && sourceSha === authorizedSha) return "APPLY";
  return "BLOCK";
}

function activeRoomSummary(payload) {
  assert.ok(Array.isArray(payload) && payload.length === 1 && payload[0]?.success === true
    && Array.isArray(payload[0].results) && payload[0].results.length === 1,
  "Cloudflare returned an incomplete active-room safety query");
  const countValue = payload[0].results[0]?.active_room_count;
  const count = typeof countValue === "number" ? countValue : Number(countValue);
  assert.ok(Number.isSafeInteger(count) && count >= 0, "active-room query returned an invalid aggregate count");
  return { status: count === 0 ? "CLEAR" : "BLOCKED", activeRoomCount: count };
}

function assertDocsOnlyMainDelta(paths) {
  const materialPaths = paths.filter((path) => path && !/\.md$/i.test(path));
  assert.equal(materialPaths.length, 0,
    `Main has newer material changes than this candidate: ${materialPaths.join(", ") || "unknown path"}`);
  return { status: "PASS", mainDeltaPaths: paths.filter(Boolean), newerMaterial: false };
}

function verifyActiveRoomSafety(path) {
  const summary = activeRoomSummary(JSON.parse(readFileSync(path, "utf8")));
  if (summary.status !== "CLEAR") {
    throw new Error(`Shared Staging has ${summary.activeRoomCount} active lobby/playing room(s); publish blocked. No room data was read or changed.`);
  }
  return summary;
}

function verifyOfflinePolicyMatrix() {
  const permittedPushes = [
    { eventName: "push", ref: "refs/heads/feature/smart-bot-player" },
    { eventName: "push", ref: "refs/heads/ux3" },
  ];
  for (const scenario of permittedPushes) assert.equal(publishAllowed(scenario), true);
  const blockedEvents = [
    { eventName: "pull_request", ref: "refs/heads/feature/smart-bot-player" },
    { eventName: "pull_request", ref: "refs/heads/ux3" },
    { eventName: "pull_request_target", ref: "refs/heads/ux3" },
    { eventName: "pull_request_review", ref: "refs/heads/ux3" },
    { eventName: "workflow_dispatch", ref: "refs/heads/ux3" },
    { eventName: "push", ref: "refs/heads/main" },
    { eventName: "push", repository: "fork/three-kingdoms", ref: "refs/heads/ux3" },
    { eventName: "push", ref: "refs/heads/other" },
  ];
  for (const scenario of blockedEvents) assert.equal(publishAllowed(scenario), false);
  const sha = "a".repeat(40);
  assert.equal(migrationAction({ state: "canonical", sourceSha: sha, authorizedSha: "" }), "NOOP");
  assert.equal(migrationAction({ state: "canonical-prefix", sourceSha: sha, authorizedSha: sha }), "APPLY");
  assert.equal(migrationAction({ state: "canonical-prefix", sourceSha: sha, authorizedSha: "" }), "BLOCK");
  assert.equal(migrationAction({ state: "canonical-prefix", sourceSha: sha, authorizedSha: "b".repeat(40) }), "BLOCK");
  assert.equal(migrationAction({ state: "unknown", sourceSha: sha, authorizedSha: sha }), "BLOCK");
  assert.deepEqual(activeRoomSummary([{ success: true, results: [{ active_room_count: 0 }] }]), { status: "CLEAR", activeRoomCount: 0 });
  assert.deepEqual(activeRoomSummary([{ success: true, results: [{ active_room_count: "2" }] }]), { status: "BLOCKED", activeRoomCount: 2 });
  assert.throws(() => activeRoomSummary([{ success: false, results: [] }]), /incomplete active-room safety query/);
  assert.deepEqual(assertDocsOnlyMainDelta(["docs/WTK_SHARED_STAGING_CI.md", "INTEGRATION_HANDOVER.md"]), {
    status: "PASS", mainDeltaPaths: ["docs/WTK_SHARED_STAGING_CI.md", "INTEGRATION_HANDOVER.md"], newerMaterial: false,
  });
  assert.throws(() => assertDocsOnlyMainDelta(["worker/index.ts"]), /newer material changes/);
  verifyVersionEvidenceMatrix();
}

function verifyVersionEvidenceMatrix() {
  const directory = mkdtempSync(resolve(tmpdir(), "wtk-shared-staging-evidence-"));
  const sourceSha = "a".repeat(40);
  const otherSha = "b".repeat(40);
  const baselineId = "10000000-0000-4000-8000-000000000001";
  const publishedId = "10000000-0000-4000-8000-000000000002";
  const deploymentPath = resolve(directory, "deployments.json");
  const versionPath = resolve(directory, "versions.json");
  const baselinePath = resolve(directory, "baseline.json");
  const publishedPath = resolve(directory, "published.json");
  const finalPath = resolve(directory, "final.json");
  const fixture = (versionId, tag, createdOn) => ({
    deployments: [{ created_on: createdOn, versions: [{ version_id: versionId, percentage: 100 }] }],
    versions: [{ id: versionId, annotations: { "workers/tag": tag }, metadata: { sourceSha: tag.slice(-40) } }],
  });
  const writeFixture = (value) => {
    writeFileSync(deploymentPath, JSON.stringify(value.deployments));
    writeFileSync(versionPath, JSON.stringify(value.versions));
  };
  try {
    const baselineTag = `wtk-staging-1-1-${otherSha}`;
    writeFixture(fixture(baselineId, baselineTag, "2026-12-07T00:00:00.000Z"));
    const baseline = captureBaseline(deploymentPath, versionPath, baselinePath);
    assert.deepEqual(baseline, {
      versionId: baselineId,
      tag: baselineTag,
      createdOn: "2026-12-07T00:00:00.000Z",
      sourceSha: otherSha,
    });
    assert.deepEqual(verifySameBaseline(deploymentPath, versionPath, baselinePath), baseline);

    const deployTag = `wtk-staging-2-1-${sourceSha}`;
    writeFixture(fixture(publishedId, deployTag, "2026-12-07T00:05:00.000Z"));
    const published = verifyPublished(deploymentPath, versionPath, sourceSha, deployTag, baselinePath, publishedPath);
    assert.equal(published.versionId, publishedId);
    assert.equal(published.sourceSha, sourceSha);
    assert.equal(published.trafficPercent, 100);
    assert.throws(() => verifyPublished(deploymentPath, versionPath, otherSha, deployTag, baselinePath, publishedPath), /exact source SHA/);

    const final = verifyFinal(deploymentPath, versionPath, sourceSha, deployTag, publishedPath, finalPath);
    assert.equal(final.versionId, publishedId);
    assert.equal(final.finalReadback, true);
    assert.throws(() => verifyFinal(deploymentPath, versionPath, otherSha, deployTag, publishedPath, finalPath));
    const invalid = fixture(publishedId, deployTag, "2026-12-07T00:05:00.000Z");
    invalid.deployments[0].versions[0].percentage = 50;
    writeFixture(invalid);
    assert.throws(() => verifyFinal(deploymentPath, versionPath, sourceSha, deployTag, publishedPath, finalPath), /100 percent/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function verifyCaller(root, expectedWorkflowSha) {
  const path = ".github/workflows/staging-ci.yml";
  const callerFile = resolve(root, path);
  assert.equal(existsSync(callerFile), true, "candidate must contain the shared Staging CI caller");
  assert.equal(existsSync(resolve(root, ".github/workflows/ai-staging.yml")), false,
    "branch-specific AI Staging callers must be removed");
  assert.equal(existsSync(resolve(root, ".github/workflows/ux3-ci.yml")), false,
    "branch-specific UX3 callers must be removed");
  const caller = readText(root, path);
  assert.match(caller, /push:[\s\S]*?branches: \[feature\/smart-bot-player, ux3\]/);
  assert.match(caller, /pull_request:\s*\n\s+branches: \[main\]/);
  assert.match(caller, /^\s+secrets:\s+inherit\s*$/m, "caller must pass the existing repository deployment secrets to the reusable workflow");
  const uses = [...caller.matchAll(/^\s+uses:\s+(\S+)\s*$/gm)].map((match) => match[1]);
  assert.equal(uses.length, 1, "caller must contain one reusable-workflow call and no copied Actions");
  assert.match(uses[0], /^dmoneyUK\/three-kingdoms\/\.github\/workflows\/staging-ci-reusable\.yml@[0-9a-f]{40}$/);
  if (expectedWorkflowSha !== undefined) {
    assert.match(expectedWorkflowSha, /^[0-9a-f]{40}$/);
    assert.equal(uses[0].split("@").at(-1), expectedWorkflowSha, "caller must reference this exact immutable workflow commit");
  }
  assert.doesNotMatch(caller, /^\s+(?:run|with):|CLOUDFLARE|WRANGLER|STAGING_URL|hosted|smoke|room|cleanup|migration/im);
  assert.doesNotMatch(caller, /^\s+(?:workflow_dispatch|workflow_run|pull_request_target):/m);
  return { path, branches: ["feature/smart-bot-player", "ux3"], workflowSha: uses[0].split("@").at(-1) };
}

function verifySource(sourceRoot, workflowPath, expectedWorkflowSha) {
  const root = realpathSync(resolve(sourceRoot));
  const caller = verifyCaller(root, expectedWorkflowSha);
  const mismatches = [];
  for (const [path, expected] of Object.entries(TRUSTED_SOURCE_BLOBS)) {
    const absolute = resolve(root, path);
    if (!existsSync(absolute)) {
      mismatches.push(`${path}: missing`);
      continue;
    }
    const actual = gitBlobSha(readFileSync(absolute));
    if (actual !== expected) mismatches.push(`${path}: ${actual}`);
  }

  const packageJson = JSON.parse(readText(root, "package.json"));
  assert.equal(packageJson.scripts?.["test:fast"], "node tests/run-fast-tests.mjs");
  assert.equal(packageJson.scripts?.["test:api"], "node tests/run-api-suite.mjs");
  assert.equal(packageJson.scripts?.["test:browser:smoke"], "playwright test --config tests/browser/playwright.config.mjs tests/browser/room-creation-real-gameplay.spec.mjs tests/browser/public-outcome-h4-render-real-gameplay.spec.mjs tests/browser/local-selected-hand-above-skill.spec.mjs --workers=1");
  const browserConfig = readText(root, "tests/browser/playwright.config.mjs");
  assert.match(browserConfig, /http:\/\/127\.0\.0\.1:4177/);
  assert.match(browserConfig, /http:\/\/127\.0\.0\.1:3137/);
  assert.match(browserConfig, /node tests\/browser\/worker-server\.mjs/);
  assert.doesNotMatch(browserConfig, /STAGING_URL|three-kingdoms-ai-staging|workers\.dev/);
  const apiRunner = readText(root, "tests/run-api-suite.mjs");
  assert.match(apiRunner, /GAME_TEST_PROFILE: "legacy-api"/);
  assert.match(apiRunner, /tests\/run-bot-runtime-tests\.mjs/);
  assert.match(apiRunner, /GAME_TEST_PROFILE: "bot-runtime"/);
  assert.match(apiRunner, /http:\/\/localhost:/);
  assert.doesNotMatch(apiRunner, /run-ai-staging-hosted-smoke|close-ai-staging-smoke-room|workers\.dev/);
  const browserServer = readText(root, "tests/browser/worker-server.mjs");
  assert.match(browserServer, /createLocalWorkerConfig\(\{ profile: "browser"/);
  assert.match(browserServer, /127\.0\.0\.1:3137/);
  assert.doesNotMatch(browserServer, /STAGING_URL|workers\.dev/);
  const workflow = readFileSync(resolve(workflowPath ?? resolve(templateRoot, ".github/workflows/staging-ci-reusable.yml")), "utf8");
  const workflowResult = verifyWorkflowText(workflow);

  const baselineMigrations = readdirSync(resolve(templateRoot, "drizzle/production"))
    .filter((name) => name.endsWith(".sql")).sort();
  const candidateMigrationsRoot = resolve(root, "drizzle/production");
  const candidateMigrations = readdirSync(candidateMigrationsRoot)
    .filter((name) => name.endsWith(".sql")).sort();
  assert.ok(candidateMigrations.length >= baselineMigrations.length, "canonical migrations may not be removed");
  for (let index = 0; index < baselineMigrations.length; index += 1) {
    const name = baselineMigrations[index];
    assert.equal(candidateMigrations[index], name, "canonical migration sequence must remain append-only");
    assert.deepEqual(readFileSync(resolve(candidateMigrationsRoot, name)), readFileSync(resolve(templateRoot, "drizzle/production", name)), `executed migration changed: ${name}`);
  }

  if (mismatches.length) {
    throw new Error(`Shared source safety baseline changed; reviewed template update required: ${mismatches.join("; ")}`);
  }
  return { sourceRoot: root, caller, pinnedBlobs: Object.keys(TRUSTED_SOURCE_BLOBS).length, canonicalMigrationPrefix: baselineMigrations.length, candidateMigrationCount: candidateMigrations.length, localBrowser: true, botRuntime: true, workflowResult };
}

function verifyConfig(sourceRoot, configPath) {
  const root = realpathSync(resolve(sourceRoot));
  const configAbsolute = realpathSync(resolve(configPath));
  const expectedConfig = realpathSync(resolve(root, "dist/server/wrangler.json"));
  assert.equal(configAbsolute, expectedConfig, "only the candidate default Staging build may be verified");
  const config = JSON.parse(readFileSync(configAbsolute, "utf8"));
  assert.equal(config.name, STAGING.worker);
  assert.deepEqual(config.d1_databases?.map(({ binding, database_name, database_id }) => ({ binding, database_name, database_id })), [
    { binding: "DB", database_name: STAGING.database, database_id: STAGING.databaseId },
  ]);
  assert.deepEqual(config.durable_objects?.bindings, [{ name: "BOT_PROGRESS_DO", class_name: STAGING.durableObject }]);
  assert.deepEqual(config.migrations, [{ tag: STAGING.migrationTag, new_sqlite_classes: [STAGING.durableObject] }]);
  assert.deepEqual(config.queues?.producers, [{ binding: "BOT_CONTINUATIONS", queue: STAGING.botQueue }]);
  assert.deepEqual(config.queues?.consumers, [{
    queue: STAGING.botQueue,
    max_batch_size: 1,
    max_batch_timeout: 1,
    max_retries: 10,
    dead_letter_queue: STAGING.botDlq,
  }]);
  const forbidden = JSON.stringify(config);
  assert.equal(forbidden.includes(STAGING.productionDatabaseId), false);
  assert.equal(config.triggers?.crons?.length ?? 0, 0);
  assert.equal(config.vars?.BOT_AI_ENABLED, "false");
  assert.equal(config.vars?.BOT_DEMO_ENABLED, "true");
  assert.equal(config.vars?.BOT_TEST_MODE_ENABLED, "false");
  assert.equal(config.vars?.BOT_DIAGNOSTICS_ENABLED, "false");
  assert.equal(config.vars?.BOT_DIAGNOSTICS_PRIVATE_STAGING, "false");
  const migrationsPath = realpathSync(resolve(dirname(configAbsolute), config.d1_databases[0].migrations_dir));
  assert.equal(migrationsPath, resolve(root, "drizzle/production"));
  return { worker: config.name, database: config.d1_databases[0].database_id, migrationDirectory: "drizzle/production" };
}

function records(value, keys) {
  if (Array.isArray(value)) return value;
  for (const key of keys) if (Array.isArray(value?.[key])) return value[key];
  return [];
}

function currentDeployment(deploymentsValue) {
  const deployments = records(deploymentsValue, ["result", "deployments"])
    .filter((entry) => entry && typeof entry === "object")
    .sort((left, right) => String(right.created_on ?? right.createdOn ?? "").localeCompare(String(left.created_on ?? left.createdOn ?? "")));
  assert.ok(deployments.length, "Cloudflare returned no Staging deployment version");
  const deployment = deployments[0];
  const versions = Array.isArray(deployment.versions) ? deployment.versions : [];
  assert.equal(versions.length, 1, "Staging must have exactly one active Worker Version");
  assert.equal(Number(versions[0].percentage), 100, "Staging Worker Version must receive 100 percent traffic");
  const versionId = versions[0].version_id ?? versions[0].versionId;
  assert.equal(typeof versionId, "string");
  assert.ok(versionId);
  return { deployment, versionId };
}

function versionMetadata(versionsValue, versionId) {
  const versions = records(versionsValue, ["versions", "result"]);
  const version = versions.find((entry) => (entry?.id ?? entry?.version_id ?? entry?.versionId) === versionId);
  assert.ok(version, "the active Worker Version metadata is missing");
  const tag = version.annotations?.["workers/tag"];
  assert.equal(typeof tag, "string");
  assert.ok(tag);
  return { version, tag };
}

function loadJson(path) {
  return JSON.parse(readFileSync(resolve(path), "utf8"));
}

function captureBaseline(deploymentsPath, versionsPath, outputPath) {
  const { deployment, versionId } = currentDeployment(loadJson(deploymentsPath));
  const { tag, version } = versionMetadata(loadJson(versionsPath), versionId);
  const baseline = {
    versionId,
    tag,
    createdOn: deployment.created_on ?? deployment.createdOn ?? null,
    sourceSha: (tag.match(/[0-9a-f]{40}$/i) ?? [])[0]?.toLowerCase() ?? null,
  };
  const encoded = JSON.stringify(version);
  if (baseline.sourceSha) assert.ok(encoded.toLowerCase().includes(baseline.sourceSha), "baseline tag and metadata SHA disagree");
  writeFileSync(resolve(outputPath), `${JSON.stringify(baseline)}\n`);
  return baseline;
}

function verifySameBaseline(deploymentsPath, versionsPath, baselinePath) {
  const expected = loadJson(baselinePath);
  const { versionId } = currentDeployment(loadJson(deploymentsPath));
  const { tag } = versionMetadata(loadJson(versionsPath), versionId);
  assert.equal(versionId, expected.versionId, "Staging Worker Version changed while Migration was in progress");
  assert.equal(tag, expected.tag, "Staging deployment tag changed while Migration was in progress");
  return expected;
}

function verifyPublished(deploymentsPath, versionsPath, sourceSha, deployTag, baselinePath, outputPath) {
  assert.match(sourceSha, /^[0-9a-f]{40}$/i);
  const baseline = loadJson(baselinePath);
  const { deployment, versionId } = currentDeployment(loadJson(deploymentsPath));
  assert.notEqual(versionId, baseline.versionId, "Staging publish did not create a new Worker Version");
  const { tag, version } = versionMetadata(loadJson(versionsPath), versionId);
  assert.equal(tag, deployTag, "the active Worker Version tag does not match this run");
  assert.ok(JSON.stringify(version).toLowerCase().includes(sourceSha.toLowerCase()), "the Worker Version metadata is not bound to the exact source SHA");
  const result = { versionId, tag, sourceSha: sourceSha.toLowerCase(), trafficPercent: 100, createdOn: deployment.created_on ?? deployment.createdOn ?? null };
  writeFileSync(resolve(outputPath), `${JSON.stringify(result)}\n`);
  return result;
}

function verifyFinal(deploymentsPath, versionsPath, sourceSha, deployTag, deployedPath, outputPath) {
  const expected = loadJson(deployedPath);
  const { deployment, versionId } = currentDeployment(loadJson(deploymentsPath));
  const { tag, version } = versionMetadata(loadJson(versionsPath), versionId);
  assert.equal(versionId, expected.versionId, "final Staging Worker Version differs from the published version");
  assert.equal(tag, deployTag);
  assert.equal(expected.sourceSha, sourceSha.toLowerCase());
  assert.ok(JSON.stringify(version).toLowerCase().includes(sourceSha.toLowerCase()), "final Worker Version metadata lost the source SHA");
  const result = { ...expected, trafficPercent: 100, finalReadback: true, createdOn: deployment.created_on ?? deployment.createdOn ?? null };
  writeFileSync(resolve(outputPath), `${JSON.stringify(result)}\n`);
  return result;
}

function main(args) {
  const [mode, ...values] = args;
  if (mode === "check-source") {
    const [sourceRoot, flag, templateDir, shaFlag, expectedWorkflowSha] = values;
    assert.equal(flag, "--template");
    assert.ok(templateDir);
    assert.equal(shaFlag, "--workflow-sha");
    assert.ok(expectedWorkflowSha);
    const saved = templateRoot;
    const result = verifySource(sourceRoot, resolve(templateDir, ".github/workflows/staging-ci-reusable.yml"), expectedWorkflowSha);
    console.log(JSON.stringify({ ...result, templateRoot: saved }));
    return;
  }
  if (mode === "check-template") {
    const workflowPath = resolve(values[0] ?? resolve(templateRoot, ".github/workflows/staging-ci-reusable.yml"));
    console.log(JSON.stringify(verifyWorkflowText(readFileSync(workflowPath, "utf8"))));
    return;
  }
  if (mode === "verify-config") {
    assert.equal(values.length, 2);
    console.log(JSON.stringify(verifyConfig(values[0], values[1])));
    return;
  }
  if (mode === "verify-room-safety") {
    assert.equal(values.length, 1);
    console.log(JSON.stringify(verifyActiveRoomSafety(values[0])));
    return;
  }
  if (mode === "verify-main-delta") {
    assert.equal(values.length, 1);
    const paths = readText(templateRoot, values[0]).split(/\r?\n/);
    console.log(JSON.stringify(assertDocsOnlyMainDelta(paths)));
    return;
  }
  if (mode === "capture-baseline") {
    assert.equal(values.length, 3);
    console.log(JSON.stringify(captureBaseline(...values)));
    return;
  }
  if (mode === "assert-baseline") {
    assert.equal(values.length, 3);
    console.log(JSON.stringify(verifySameBaseline(...values)));
    return;
  }
  if (mode === "verify-published") {
    assert.equal(values.length, 6);
    console.log(JSON.stringify(verifyPublished(...values)));
    return;
  }
  if (mode === "verify-final") {
    assert.equal(values.length, 6);
    console.log(JSON.stringify(verifyFinal(...values)));
    return;
  }
  throw new Error("usage: verify-shared-staging-contract.mjs <check-template|check-source|verify-config|verify-room-safety|verify-main-delta|capture-baseline|assert-baseline|verify-published|verify-final> ...");
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`Shared Staging contract check failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
}
