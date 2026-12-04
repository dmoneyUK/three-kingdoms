import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  RELEASE_TARGETS,
  REQUIRED_VALIDATION_CHECKS,
  createValidationProvenance,
  digestEntries,
  evaluateReleaseContract,
  hasBotRuntimeBindings,
  selectExactValidationRun,
  validateDispatch,
  validateMainWranglerConfig,
} from "../scripts/verify-wtk-release-contract.mjs";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const FINGERPRINTS = Object.freeze({
  wranglerConfigSha256: "1".repeat(64),
  lockfileSha256: "2".repeat(64),
  migrationManifestSha256: "3".repeat(64),
});

function mainConfig() {
  return {
    name: "three-kingdoms",
    main: "worker/index.ts",
    d1_databases: [{
      binding: "DB",
      database_name: "three-kingdoms-db",
      database_id: "3151997a-f69e-4a45-ab51-9e4fd062aeb3",
      migrations_dir: "drizzle",
    }],
  };
}

function validationJobs() {
  return REQUIRED_VALIDATION_CHECKS.map((name) => ({
    name,
    status: "completed",
    conclusion: "success",
  }));
}

function makeArtifact({ runId = "4810", attempt = 2, sourceSha = SHA_A, ref = "refs/heads/integration", fingerprints = FINGERPRINTS } = {}) {
  return createValidationProvenance({
    repository: "dmoneyUK/three-kingdoms",
    runId,
    runAttempt: attempt,
    eventName: "push",
    ref,
    sourceSha,
    fingerprints,
  });
}

function validInput(overrides = {}) {
  const environment = overrides.dispatch?.targetEnvironment ?? "wtk-staging";
  const branch = RELEASE_TARGETS[environment]?.branch ?? "integration";
  const ref = `refs/heads/${branch}`;
  const sourceSha = overrides.dispatch?.sourceSha ?? SHA_A;
  const runId = overrides.validationRun?.databaseId ?? 4810;
  const attempt = overrides.validationRun?.attempt ?? 2;
  const fingerprints = FINGERPRINTS;
  const artifact = overrides.artifact ?? makeArtifact({ runId: String(runId), attempt, sourceSha, ref, fingerprints });

  const defaults = {
    repository: "dmoneyUK/three-kingdoms",
    dispatch: {
      event: "workflow_dispatch",
      ref,
      sha: sourceSha,
      targetEnvironment: environment,
      sourceSha,
      ...overrides.dispatch,
    },
    branchTipSha: sourceSha,
    validationRun: {
      databaseId: runId,
      attempt,
      event: "push",
      status: "completed",
      conclusion: "success",
      headBranch: branch,
      headSha: sourceSha,
      workflowName: "WTK Validation",
      jobs: validationJobs(),
      ...overrides.validationRun,
    },
    artifact,
    currentSource: {
      config: mainConfig(),
      fingerprints,
      ...overrides.currentSource,
    },
    approvedMigrationManifestSha: FINGERPRINTS.migrationManifestSha256,
    permissions: { contents: "read", actions: "read" },
    mutationPathsEnabled: false,
  };

  return {
    ...defaults,
    ...overrides,
    dispatch: { ...defaults.dispatch, ...overrides.dispatch },
    validationRun: overrides.validationRun === null
      ? null
      : { ...defaults.validationRun, ...overrides.validationRun },
    artifact: Object.hasOwn(overrides, "artifact") ? overrides.artifact : defaults.artifact,
    currentSource: {
      ...defaults.currentSource,
      ...overrides.currentSource,
      fingerprints: {
        ...defaults.currentSource.fingerprints,
        ...overrides.currentSource?.fingerprints,
      },
    },
    permissions: { ...defaults.permissions, ...overrides.permissions },
  };
}

test("positive Staging metadata matches the exact immutable source and remains non-mutating", () => {
  const result = evaluateReleaseContract(validInput());
  assert.deepEqual(result, { valid: true, mutationsAllowed: false, errors: [] });
});

test("positive Production metadata uses only the Main Worker and D1 target", () => {
  const result = evaluateReleaseContract(validInput({
    dispatch: { targetEnvironment: "wtk-production" },
  }));
  assert.equal(result.valid, true, result.errors.join(", "));
  assert.equal(result.mutationsAllowed, false);
});

test("release allowlist matches the pinned Main and planned Shared Staging identifiers", () => {
  assert.deepEqual(RELEASE_TARGETS["wtk-production"], {
    branch: "main",
    workerName: "three-kingdoms",
    url: "https://three-kingdoms.dai-jinge.workers.dev",
    databaseName: "three-kingdoms-db",
    databaseId: "3151997a-f69e-4a45-ab51-9e4fd062aeb3",
    migrationsDir: "drizzle",
  });
  assert.deepEqual(RELEASE_TARGETS["wtk-staging"], {
    branch: "integration",
    workerName: "three-kingdoms-ai-staging",
    url: "https://three-kingdoms-ai-staging.dai-jinge.workers.dev",
    databaseName: "three-kingdoms-ai-staging-db",
    databaseId: "62616495-59ea-4a9c-b669-2d3267a83cab",
    migrationsDir: "drizzle",
  });
});

test("dispatch validation rejects unauthorized event, branch, environment and non-immutable SHA", async (t) => {
  const base = {
    event: "workflow_dispatch",
    ref: "refs/heads/integration",
    sha: SHA_A,
    targetEnvironment: "wtk-staging",
    sourceSha: SHA_A,
  };
  const cases = [
    ["push event", { event: "push" }, "dispatch_event_not_authorized"],
    ["wrong branch", { ref: "refs/heads/main" }, "dispatch_ref_not_authorized_for_environment"],
    ["unknown environment", { targetEnvironment: "ux3-staging" }, "release_environment_not_allowlisted"],
    ["mismatched source SHA", { sourceSha: SHA_B }, "source_sha_is_stale_or_mismatched"],
    ["abbreviated SHA", { sourceSha: SHA_A.slice(0, 8) }, "source_sha_invalid"],
  ];
  for (const [name, change, expectedError] of cases) {
    await t.test(name, () => {
      const result = validateDispatch({ ...base, ...change });
      assert.equal(result.valid, false);
      assert.ok(result.errors.includes(expectedError), result.errors.join(", "));
    });
  }
});

test("release rejects a stale branch tip even when the old SHA has successful CI", () => {
  const result = evaluateReleaseContract(validInput({ branchTipSha: SHA_B }));
  assert.ok(result.errors.includes("source_sha_is_not_current_branch_tip"));
  assert.equal(result.mutationsAllowed, false);
});

test("release requires a successful push validation for the exact candidate and every named check", async (t) => {
  const cases = [
    ["missing validation", { validationRun: null }, "validation_workflow_mismatch"],
    ["failed validation", { validationRun: { conclusion: "failure" } }, "validation_run_not_successful"],
    ["PR validation", { validationRun: { event: "pull_request" } }, "validation_event_must_be_push"],
    ["wrong source SHA", { validationRun: { headSha: SHA_B } }, "validation_sha_mismatch"],
    ["wrong branch", { validationRun: { headBranch: "main" } }, "validation_branch_mismatch"],
    ["missing required check", { validationRun: { jobs: validationJobs().slice(1) } }, "required_check_missing:Lint and fast tests"],
    ["failed required check", { validationRun: { jobs: [{ ...validationJobs()[0], conclusion: "failure" }, ...validationJobs().slice(1)] } }, "required_check_not_successful:Lint and fast tests"],
  ];
  for (const [name, change, expectedError] of cases) {
    await t.test(name, () => {
      const result = evaluateReleaseContract(validInput(change));
      assert.ok(result.errors.includes(expectedError), result.errors.join(", "));
      assert.equal(result.mutationsAllowed, false);
    });
  }
});

test("release rejects missing, stale or mismatched provenance artifacts", async (t) => {
  const cases = [
    ["missing artifact", { artifact: null }, "provenance_schema_mismatch"],
    ["wrong run id", { artifact: makeArtifact({ runId: "4811" }) }, "provenance_run_mismatch"],
    ["wrong run attempt", { artifact: makeArtifact({ attempt: 1 }) }, "provenance_run_mismatch"],
    ["wrong source SHA", { artifact: makeArtifact({ sourceSha: SHA_B }) }, "provenance_sha_mismatch"],
    ["changed config", { currentSource: { fingerprints: { ...FINGERPRINTS, wranglerConfigSha256: "4".repeat(64) } } }, "provenance_fingerprint_mismatch:wranglerConfigSha256"],
  ];
  for (const [name, change, expectedError] of cases) {
    await t.test(name, () => {
      const result = evaluateReleaseContract(validInput(change));
      assert.ok(result.errors.includes(expectedError), result.errors.join(", "));
    });
  }
});

test("release rejects wrong environment targets and UX3's offline sentinel D1 id", async (t) => {
  const cases = [
    ["production Worker on Staging", { targetDescriptor: RELEASE_TARGETS["wtk-production"] }, "release_target_not_allowlisted"],
    ["sentinel D1 id", { targetDescriptor: { ...RELEASE_TARGETS["wtk-staging"], databaseId: "00000000-0000-0000-0000-000000000000" } }, "sentinel_database_id_forbidden"],
    ["production D1 id on Staging", { targetDescriptor: { ...RELEASE_TARGETS["wtk-staging"], databaseId: RELEASE_TARGETS["wtk-production"].databaseId } }, "production_target_forbidden_for_staging"],
    ["Staging Worker on Production", { dispatch: { targetEnvironment: "wtk-production" }, targetDescriptor: RELEASE_TARGETS["wtk-staging"] }, "release_target_not_allowlisted"],
  ];
  for (const [name, change, expectedError] of cases) {
    await t.test(name, () => {
      const result = evaluateReleaseContract(validInput(change));
      assert.ok(result.errors.includes(expectedError), result.errors.join(", "));
      assert.equal(result.mutationsAllowed, false);
    });
  }
});

test("migration release fails without an environment-approved exact manifest digest", async (t) => {
  const cases = [
    ["approval missing", undefined, "approved_migration_manifest_missing"],
    ["wrong migration digest", "5".repeat(64), "migration_manifest_not_approved_for_environment"],
  ];
  for (const [name, digest, expectedError] of cases) {
    await t.test(name, () => {
      const result = evaluateReleaseContract(validInput({ approvedMigrationManifestSha: digest }));
      assert.ok(result.errors.includes(expectedError), result.errors.join(", "));
    });
  }
});

test("mutation stays disabled even when every release metadata check passes", () => {
  const result = evaluateReleaseContract(validInput({ mutationPathsEnabled: true }));
  assert.ok(result.errors.includes("release_mutation_paths_must_remain_disabled"));
  assert.equal(result.mutationsAllowed, false);
});

test("release job permissions are read-only", () => {
  const valid = evaluateReleaseContract(validInput());
  const invalid = evaluateReleaseContract(validInput({ permissions: { contents: "write", actions: "read", idToken: "write" } }));
  const invalidOidc = evaluateReleaseContract(validInput({ permissions: { contents: "read", actions: "read", idToken: "write" } }));
  assert.equal(valid.valid, true, valid.errors.join(", "));
  assert.ok(invalid.errors.includes("release_job_permissions_not_read_only"));
  assert.ok(invalidOidc.errors.includes("release_job_permissions_not_read_only"));
});

test("main Wrangler config proves the pinned Production target and does not invent Bot bindings", () => {
  assert.deepEqual(validateMainWranglerConfig(mainConfig()), []);
  assert.ok(validateMainWranglerConfig({ ...mainConfig(), name: "three-kingdoms-ai-staging" }).includes("main_worker_target_mismatch"));
  assert.equal(hasBotRuntimeBindings(mainConfig()), false);
  assert.equal(hasBotRuntimeBindings({
    ...mainConfig(),
    durable_objects: { bindings: [{ name: "BOT_PROGRESS_DO", class_name: "BotProgressAlarm" }] },
  }), true);
  assert.deepEqual(validateMainWranglerConfig({
    ...mainConfig(),
    durable_objects: { bindings: [{ name: "BOT_PROGRESS_DO", class_name: "BotProgressAlarm" }] },
  }), []);
});

test("pull request validation provenance supports merge refs but cannot satisfy a push release", () => {
  const provenance = createValidationProvenance({
    repository: "dmoneyUK/three-kingdoms",
    runId: "4810",
    runAttempt: 1,
    eventName: "pull_request",
    ref: "refs/pull/42/merge",
    sourceSha: SHA_A,
    fingerprints: FINGERPRINTS,
  });
  assert.equal(provenance.eventName, "pull_request");
  assert.equal(provenance.ref, "refs/pull/42/merge");
  const result = evaluateReleaseContract(validInput({ artifact: provenance }));
  assert.ok(result.errors.includes("provenance_event_or_ref_mismatch"));
  assert.equal(result.mutationsAllowed, false);
});

test("exact validation selector ignores PR, wrong-branch, failed and stale-SHA runs", () => {
  const runs = [
    { databaseId: 1, attempt: 1, event: "pull_request", status: "completed", conclusion: "success", headBranch: "integration", headSha: SHA_A, workflowName: "WTK Validation" },
    { databaseId: 2, attempt: 1, event: "push", status: "completed", conclusion: "failure", headBranch: "integration", headSha: SHA_A, workflowName: "WTK Validation" },
    { databaseId: 3, attempt: 1, event: "push", status: "completed", conclusion: "success", headBranch: "main", headSha: SHA_A, workflowName: "WTK Validation" },
    { databaseId: 4, attempt: 1, event: "push", status: "completed", conclusion: "success", headBranch: "integration", headSha: SHA_B, workflowName: "WTK Validation" },
    { databaseId: 5, attempt: 2, event: "push", status: "completed", conclusion: "success", headBranch: "integration", headSha: SHA_A, workflowName: "WTK Validation" },
  ];
  assert.equal(selectExactValidationRun(runs, { branch: "integration", sourceSha: SHA_A }).databaseId, 5);
  assert.equal(selectExactValidationRun(runs.slice(0, 4), { branch: "integration", sourceSha: SHA_A }), null);
});

test("migration manifest digest is stable by path order and changes with content", () => {
  const first = [{ path: "drizzle/0001.sql", content: "CREATE TABLE a;" }, { path: "drizzle/meta/_journal.json", content: "{}" }];
  const reordered = [...first].reverse();
  assert.equal(digestEntries(first), digestEntries(reordered));
  assert.notEqual(digestEntries(first), digestEntries([{ ...first[0], content: "DROP TABLE a;" }, first[1]]));
});

test("Main validation is CI-only and both foundation workflows contain no Cloudflare mutation path", async () => {
  const validation = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
  const release = await readFile(new URL("../.github/workflows/wtk-release.yml", import.meta.url), "utf8");

  for (const forbidden of [
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID",
    "cloudflare/wrangler-action",
    "wrangler deploy",
    "migrations apply three-kingdoms-db --remote",
    "migrations apply three-kingdoms-ai-staging-db --remote",
  ]) {
    assert.equal(validation.includes(forbidden), false, `main validation contains ${forbidden}`);
    assert.equal(release.includes(forbidden), false, `release gate contains ${forbidden}`);
  }
  assert.doesNotMatch(validation, /\$\{\{\s*secrets\./i);
  assert.doesNotMatch(release, /\$\{\{\s*secrets\./i);
  assert.doesNotMatch(validation, /wrangler[^\n]*(?:--remote|deploy)|migrations apply[^\n]*--remote/i);
  assert.doesNotMatch(release, /wrangler[^\n]*(?:--remote|deploy)|migrations apply[^\n]*--remote/i);
  assert.match(validation, /branches:\s*\[main, integration\]/);
  assert.equal((validation.match(/ref: \$\{\{ github\.sha \}\}/g) ?? []).length, 5);
  assert.equal((validation.match(/persist-credentials: false/g) ?? []).length, 5);
  assert.match(validation, /name:\s*Release contract tests/);
  assert.match(validation, /name:\s*Release provenance/);
  assert.match(release, /workflow_dispatch:/);
  assert.match(release, /name: \$\{\{ needs\.dispatch-guard\.outputs\.environment \}\}/);
  assert.match(release, /WTK_APPROVED_MIGRATION_MANIFEST_SHA/);
  assert.match(release, /queue:\s*max/);
  assert.match(release, /MUTATIONS_DISABLED|mutation paths remain disabled|mutation paths are disabled/i);
});
