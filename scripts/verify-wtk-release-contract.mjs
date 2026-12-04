import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const VALIDATION_WORKFLOW = ".github/workflows/deploy.yml";
export const VALIDATION_WORKFLOW_NAME = "WTK Validation";
export const PROVENANCE_ARTIFACT_PREFIX = "wtk-release-provenance";
export const REQUIRED_VALIDATION_CHECKS = Object.freeze([
  "Lint and fast tests",
  "API tests",
  "Browser startup and room smoke (1 test)",
  "Release contract tests",
  "Release provenance",
]);

export const RELEASE_TARGETS = Object.freeze({
  "wtk-staging": Object.freeze({
    branch: "integration",
    workerName: "three-kingdoms-ai-staging",
    url: "https://three-kingdoms-ai-staging.dai-jinge.workers.dev",
    databaseName: "three-kingdoms-ai-staging-db",
    databaseId: "62616495-59ea-4a9c-b669-2d3267a83cab",
    migrationsDir: "drizzle",
  }),
  "wtk-production": Object.freeze({
    branch: "main",
    workerName: "three-kingdoms",
    url: "https://three-kingdoms.dai-jinge.workers.dev",
    databaseName: "three-kingdoms-db",
    databaseId: "3151997a-f69e-4a45-ab51-9e4fd062aeb3",
    migrationsDir: "drizzle",
  }),
});

export const FORBIDDEN_DATABASE_IDS = Object.freeze([
  "00000000-0000-0000-0000-000000000000",
]);

const PRODUCTION_TARGET = RELEASE_TARGETS["wtk-production"];
const REQUIRED_PROVENANCE_SCHEMA = 1;
const MUTATION_PATHS_ENABLED = false;

function isCommitSha(value) {
  return typeof value === "string" && /^[0-9a-f]{40}$/.test(value);
}

function isSha256(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function isAllowedValidationRef(eventName, ref) {
  if (eventName === "push") return typeof ref === "string" && /^refs\/heads\/[A-Za-z0-9._/-]+$/.test(ref);
  if (eventName === "pull_request") return typeof ref === "string" && /^refs\/pull\/\d+\/(?:merge|head)$/.test(ref);
  return false;
}

function normaliseEntries(entries) {
  return [...entries]
    .map(({ path, content }) => ({ path: String(path).replaceAll("\\", "/"), content }))
    .sort((left, right) => left.path.localeCompare(right.path));
}

export function digestEntries(entries) {
  const hash = createHash("sha256");
  for (const { path, content } of normaliseEntries(entries)) {
    hash.update(path, "utf8");
    hash.update("\0", "utf8");
    hash.update(content);
    hash.update("\0", "utf8");
  }
  return hash.digest("hex");
}

export function provenanceArtifactName(runAttempt) {
  return `${PROVENANCE_ARTIFACT_PREFIX}-${runAttempt}`;
}

export function validateMainWranglerConfig(config) {
  const errors = [];
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return ["main_wrangler_config_invalid"];
  }

  if (config.name !== PRODUCTION_TARGET.workerName) errors.push("main_worker_target_mismatch");
  const databases = Array.isArray(config.d1_databases) ? config.d1_databases : [];
  const database = databases.find((candidate) => candidate?.binding === "DB");
  if (!database
    || database.database_name !== PRODUCTION_TARGET.databaseName
    || database.database_id !== PRODUCTION_TARGET.databaseId
    || database.migrations_dir !== PRODUCTION_TARGET.migrationsDir) {
    errors.push("main_d1_target_mismatch");
  }

  return errors;
}

export function hasBotRuntimeBindings(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) return false;
  const runtimeConfig = JSON.stringify({
    durableObjects: config.durable_objects ?? null,
    queues: config.queues ?? null,
    vars: config.vars ?? null,
    environments: config.env ?? null,
  });
  return /BOT_(?:PROGRESS_DO|CONTINUATIONS|AI_ENABLED|DEMO_ENABLED|TEST_MODE_ENABLED|DIAGNOSTICS)/.test(runtimeConfig);
}

export function createValidationProvenance({
  repository,
  runId,
  runAttempt,
  eventName,
  ref,
  sourceSha,
  fingerprints,
}) {
  const errors = [];
  if (typeof repository !== "string" || !/^[^/]+\/[^/]+$/.test(repository)) errors.push("repository_invalid");
  if (!/^\d+$/.test(String(runId ?? ""))) errors.push("run_id_invalid");
  if (!Number.isInteger(Number(runAttempt)) || Number(runAttempt) < 1) errors.push("run_attempt_invalid");
  if (!isCommitSha(sourceSha)) errors.push("source_sha_invalid");
  if (typeof eventName !== "string" || eventName.length === 0) errors.push("event_name_missing");
  if (!isAllowedValidationRef(eventName, ref)) errors.push("ref_invalid");
  if (!isSha256(fingerprints?.wranglerConfigSha256)) errors.push("wrangler_digest_invalid");
  if (!isSha256(fingerprints?.lockfileSha256)) errors.push("lockfile_digest_invalid");
  if (!isSha256(fingerprints?.migrationManifestSha256)) errors.push("migration_digest_invalid");
  if (errors.length > 0) throw new Error(`Cannot create validation provenance: ${errors.join(", ")}`);

  const attempt = Number(runAttempt);
  return {
    schemaVersion: REQUIRED_PROVENANCE_SCHEMA,
    artifactName: provenanceArtifactName(attempt),
    workflowPath: VALIDATION_WORKFLOW,
    workflowName: VALIDATION_WORKFLOW_NAME,
    repository,
    runId: String(runId),
    runAttempt: attempt,
    eventName,
    ref,
    sourceSha,
    fingerprints: {
      wranglerConfigSha256: fingerprints.wranglerConfigSha256,
      lockfileSha256: fingerprints.lockfileSha256,
      migrationManifestSha256: fingerprints.migrationManifestSha256,
    },
  };
}

export function validateDispatch({ event, ref, sha, targetEnvironment, sourceSha }) {
  const errors = [];
  const target = RELEASE_TARGETS[targetEnvironment];
  if (event !== "workflow_dispatch") errors.push("dispatch_event_not_authorized");
  if (!target) errors.push("release_environment_not_allowlisted");
  if (!isCommitSha(sha)) errors.push("dispatch_sha_invalid");
  if (!isCommitSha(sourceSha)) errors.push("source_sha_invalid");
  if (isCommitSha(sha) && isCommitSha(sourceSha) && sha !== sourceSha) errors.push("source_sha_is_stale_or_mismatched");
  if (target && ref !== `refs/heads/${target.branch}`) errors.push("dispatch_ref_not_authorized_for_environment");

  return {
    valid: errors.length === 0,
    errors,
    environment: target ? targetEnvironment : null,
    branch: target?.branch ?? null,
    sourceSha: isCommitSha(sourceSha) ? sourceSha : null,
    ref: typeof ref === "string" ? ref : null,
  };
}

export function selectExactValidationRun(runs, { branch, sourceSha }) {
  if (!Array.isArray(runs)) return null;
  const matches = runs.filter((run) =>
    run
    && run.event === "push"
    && run.status === "completed"
    && run.conclusion === "success"
    && run.headBranch === branch
    && run.headSha === sourceSha
    && run.workflowName === VALIDATION_WORKFLOW_NAME
    && /^\d+$/.test(String(run.databaseId ?? ""))
    && Number.isInteger(Number(run.attempt))
    && Number(run.attempt) >= 1);

  matches.sort((left, right) => {
    const attemptDifference = Number(right.attempt) - Number(left.attempt);
    if (attemptDifference !== 0) return attemptDifference;
    return String(right.createdAt ?? "").localeCompare(String(left.createdAt ?? ""));
  });
  return matches[0] ?? null;
}

function targetMatches(actual, expected) {
  return actual
    && actual.workerName === expected.workerName
    && actual.url === expected.url
    && actual.databaseName === expected.databaseName
    && actual.databaseId === expected.databaseId
    && actual.migrationsDir === expected.migrationsDir;
}

function validateSuccessfulChecks(jobs) {
  if (!Array.isArray(jobs)) return ["validation_jobs_missing"];
  const errors = [];
  for (const requiredName of REQUIRED_VALIDATION_CHECKS) {
    const job = jobs.find((candidate) => candidate?.name === requiredName);
    if (!job) {
      errors.push(`required_check_missing:${requiredName}`);
    } else if (job.status !== "completed" || job.conclusion !== "success") {
      errors.push(`required_check_not_successful:${requiredName}`);
    }
  }
  return errors;
}

export function evaluateReleaseContract(input) {
  const errors = [];
  const dispatch = input?.dispatch ?? {};
  const target = RELEASE_TARGETS[dispatch.targetEnvironment];
  const expectedRef = target ? `refs/heads/${target.branch}` : null;
  const sourceSha = dispatch.sourceSha;
  const validation = input?.validationRun ?? {};
  const artifact = input?.artifact ?? {};
  const currentSource = input?.currentSource ?? {};

  if (dispatch.event !== "workflow_dispatch") errors.push("dispatch_event_not_authorized");
  if (!target) errors.push("release_environment_not_allowlisted");
  if (!isCommitSha(dispatch.sha) || !isCommitSha(sourceSha)) errors.push("source_sha_invalid");
  if (isCommitSha(dispatch.sha) && isCommitSha(sourceSha) && dispatch.sha !== sourceSha) errors.push("source_sha_is_stale_or_mismatched");
  if (expectedRef && dispatch.ref !== expectedRef) errors.push("dispatch_ref_not_authorized_for_environment");
  if (isCommitSha(sourceSha) && input?.branchTipSha !== sourceSha) errors.push("source_sha_is_not_current_branch_tip");

  const validationAttempt = Number(validation.attempt);
  const validationRunId = String(validation.databaseId ?? "");
  if (validation.workflowName !== VALIDATION_WORKFLOW_NAME) errors.push("validation_workflow_mismatch");
  if (validation.event !== "push") errors.push("validation_event_must_be_push");
  if (validation.status !== "completed" || validation.conclusion !== "success") errors.push("validation_run_not_successful");
  if (target && validation.headBranch !== target.branch) errors.push("validation_branch_mismatch");
  if (expectedRef && validation.headBranch && `refs/heads/${validation.headBranch}` !== expectedRef) errors.push("validation_ref_mismatch");
  if (!isCommitSha(validation.headSha) || validation.headSha !== sourceSha) errors.push("validation_sha_mismatch");
  if (!/^\d+$/.test(validationRunId) || !Number.isInteger(validationAttempt) || validationAttempt < 1) errors.push("validation_run_identity_invalid");
  errors.push(...validateSuccessfulChecks(validation.jobs));

  if (artifact.schemaVersion !== REQUIRED_PROVENANCE_SCHEMA) errors.push("provenance_schema_mismatch");
  if (artifact.workflowPath !== VALIDATION_WORKFLOW || artifact.workflowName !== VALIDATION_WORKFLOW_NAME) errors.push("provenance_workflow_mismatch");
  if (artifact.repository !== input?.repository) errors.push("provenance_repository_mismatch");
  if (artifact.runId !== validationRunId || Number(artifact.runAttempt) !== validationAttempt) errors.push("provenance_run_mismatch");
  if (artifact.eventName !== "push" || artifact.ref !== expectedRef) errors.push("provenance_event_or_ref_mismatch");
  if (artifact.sourceSha !== sourceSha) errors.push("provenance_sha_mismatch");
  if (artifact.artifactName !== provenanceArtifactName(validationAttempt)) errors.push("provenance_artifact_name_mismatch");

  const currentFingerprints = currentSource.fingerprints ?? {};
  const artifactFingerprints = artifact.fingerprints ?? {};
  for (const key of ["wranglerConfigSha256", "lockfileSha256", "migrationManifestSha256"]) {
    if (!isSha256(currentFingerprints[key]) || artifactFingerprints[key] !== currentFingerprints[key]) {
      errors.push(`provenance_fingerprint_mismatch:${key}`);
    }
  }

  errors.push(...validateMainWranglerConfig(currentSource.config));

  if (!target) {
    // Continue collecting independent policy failures without selecting a target.
  } else {
    const requestedTarget = input?.targetDescriptor ?? target;
    if (!targetMatches(requestedTarget, target)) errors.push("release_target_not_allowlisted");
    if (FORBIDDEN_DATABASE_IDS.includes(requestedTarget?.databaseId)) errors.push("sentinel_database_id_forbidden");
    if (dispatch.targetEnvironment === "wtk-staging"
      && (requestedTarget?.workerName === PRODUCTION_TARGET.workerName
        || requestedTarget?.databaseId === PRODUCTION_TARGET.databaseId)) {
      errors.push("production_target_forbidden_for_staging");
    }
    if (dispatch.targetEnvironment === "wtk-production"
      && requestedTarget?.workerName === RELEASE_TARGETS["wtk-staging"].workerName) {
      errors.push("staging_target_forbidden_for_production");
    }
  }

  const approvedMigrationSha = input?.approvedMigrationManifestSha;
  const currentMigrationSha = currentFingerprints.migrationManifestSha256;
  if (!isSha256(approvedMigrationSha)) errors.push("approved_migration_manifest_missing");
  else if (approvedMigrationSha !== currentMigrationSha) errors.push("migration_manifest_not_approved_for_environment");

  const permissions = input?.permissions;
  if (permissions?.contents !== "read"
    || permissions?.actions !== "read"
    || Object.values(permissions ?? {}).some((permission) => permission !== "read")) {
    errors.push("release_job_permissions_not_read_only");
  }
  if (input?.mutationPathsEnabled !== false) errors.push("release_mutation_paths_must_remain_disabled");

  return {
    valid: errors.length === 0,
    mutationsAllowed: false,
    errors,
  };
}

async function readCurrentSourceEvidence(rootDirectory) {
  const root = resolve(rootDirectory);
  const wranglerText = await readFile(resolve(root, "wrangler.jsonc"));
  const lockfileText = await readFile(resolve(root, "package-lock.json"));
  let wranglerConfig;
  try {
    wranglerConfig = JSON.parse(wranglerText.toString("utf8"));
  } catch {
    throw new Error("wrangler.jsonc is not valid JSON at this foundation baseline; release check fails closed");
  }

  const trackedMigrationPaths = execFileSync("git", ["ls-files", "-z", "--", "drizzle"], {
    cwd: root,
    encoding: "buffer",
  }).toString("utf8").split("\0").filter(Boolean);
  if (trackedMigrationPaths.length === 0) throw new Error("No tracked Drizzle migration files were found");
  const migrationEntries = await Promise.all(trackedMigrationPaths.map(async (path) => ({
    path,
    content: await readFile(resolve(root, path)),
  })));

  return {
    config: wranglerConfig,
    fingerprints: {
      wranglerConfigSha256: createHash("sha256").update(wranglerText).digest("hex"),
      lockfileSha256: createHash("sha256").update(lockfileText).digest("hex"),
      migrationManifestSha256: digestEntries(migrationEntries),
    },
  };
}

function appendGitHubOutput(key, value) {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (outputFile) {
    return writeFile(outputFile, `${key}=${value}\n`, { flag: "a" });
  }
  return Promise.resolve();
}

async function writeJson(path, value) {
  await mkdir(resolve(path, ".."), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

async function runCli(argv) {
  const [command, ...args] = argv;
  if (command === "--write-validation-provenance") {
    const outputPath = args[0];
    if (!outputPath) throw new Error("Usage: --write-validation-provenance <output-file>");
    const current = await readCurrentSourceEvidence(process.cwd());
    const configErrors = validateMainWranglerConfig(current.config);
    if (configErrors.length > 0) throw new Error(`Main config did not match its pinned release target: ${configErrors.join(", ")}`);
    const provenance = createValidationProvenance({
      repository: process.env.GITHUB_REPOSITORY,
      runId: process.env.GITHUB_RUN_ID,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT,
      eventName: process.env.GITHUB_EVENT_NAME,
      ref: process.env.GITHUB_REF,
      sourceSha: process.env.GITHUB_SHA,
      fingerprints: current.fingerprints,
    });
    await writeJson(outputPath, provenance);
    process.stdout.write(`Created sanitized provenance for ${provenance.sourceSha}; no build or runtime artifact was packaged.\n`);
    return;
  }

  if (command === "--validate-dispatch") {
    const outputPath = args[0];
    if (!outputPath) throw new Error("Usage: --validate-dispatch <output-file>");
    const result = validateDispatch({
      event: process.env.GITHUB_EVENT_NAME,
      ref: process.env.GITHUB_REF,
      sha: process.env.GITHUB_SHA,
      targetEnvironment: process.env.WTK_RELEASE_ENVIRONMENT,
      sourceSha: process.env.WTK_SOURCE_SHA,
    });
    if (!result.valid) throw new Error(`Release dispatch rejected: ${result.errors.join(", ")}`);
    await writeJson(outputPath, result);
    await appendGitHubOutput("environment", result.environment);
    await appendGitHubOutput("branch", result.branch);
    await appendGitHubOutput("source_sha", result.sourceSha);
    process.stdout.write(`Dispatch metadata valid for ${result.environment} at ${result.sourceSha}; mutation paths remain disabled.\n`);
    return;
  }

  if (command === "--select-validation-run") {
    const runsPath = args[0];
    const outputPath = args[1];
    if (!runsPath || !outputPath) throw new Error("Usage: --select-validation-run <run-list.json> <output-file>");
    const dispatch = JSON.parse(await readFile(resolve(process.cwd(), ".wtk-release/dispatch.json"), "utf8"));
    const runs = JSON.parse(await readFile(runsPath, "utf8"));
    const selected = selectExactValidationRun(runs, { branch: dispatch.branch, sourceSha: dispatch.sourceSha });
    if (!selected) throw new Error("No successful full validation run exists for the exact current branch SHA");
    const selection = {
      runId: String(selected.databaseId),
      runAttempt: Number(selected.attempt),
      artifactName: provenanceArtifactName(Number(selected.attempt)),
    };
    await writeJson(outputPath, selection);
    await appendGitHubOutput("run_id", selection.runId);
    await appendGitHubOutput("run_attempt", selection.runAttempt);
    await appendGitHubOutput("artifact_name", selection.artifactName);
    return;
  }

  if (command === "--verify-release") {
    const directory = args[0];
    if (!directory) throw new Error("Usage: --verify-release <metadata-directory>");
    const root = resolve(directory);
    const selection = JSON.parse(await readFile(resolve(root, "validation-selection.json"), "utf8"));
    const validationRun = JSON.parse(await readFile(resolve(root, "validation-run.json"), "utf8"));
    const artifact = JSON.parse(await readFile(resolve(root, "provenance/wtk-release-provenance.json"), "utf8"));
    const branchTipSha = (await readFile(resolve(root, "branch-tip.txt"), "utf8")).trim();
    const currentSource = await readCurrentSourceEvidence(process.cwd());
    const validationMatchesSelection = String(validationRun.databaseId) === selection.runId
      && Number(validationRun.attempt) === selection.runAttempt
      && selection.artifactName === provenanceArtifactName(Number(validationRun.attempt));
    const result = evaluateReleaseContract({
      repository: process.env.GITHUB_REPOSITORY,
      dispatch: {
        event: process.env.GITHUB_EVENT_NAME,
        ref: process.env.GITHUB_REF,
        sha: process.env.GITHUB_SHA,
        targetEnvironment: process.env.WTK_RELEASE_ENVIRONMENT,
        sourceSha: process.env.WTK_SOURCE_SHA,
      },
      branchTipSha,
      validationRun: validationMatchesSelection ? validationRun : { ...validationRun, databaseId: "" },
      artifact,
      currentSource,
      approvedMigrationManifestSha: process.env.WTK_APPROVED_MIGRATION_MANIFEST_SHA,
      permissions: { contents: "read", actions: "read" },
      mutationPathsEnabled: MUTATION_PATHS_ENABLED,
    });
    if (!result.valid) throw new Error(`Release contract rejected: ${result.errors.join(", ")}`);
    process.stdout.write(`Exact source and provenance checks passed for ${process.env.WTK_RELEASE_ENVIRONMENT}. No migration or deployment ran; mutation paths are disabled in INT-FND-01.\n`);
    return;
  }

  throw new Error("Usage: verify-wtk-release-contract.mjs --write-validation-provenance <file> | --validate-dispatch <file> | --select-validation-run <runs.json> <selection.json> | --verify-release <directory>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.stack ?? error.message}\n`);
    process.exitCode = 1;
  });
}
