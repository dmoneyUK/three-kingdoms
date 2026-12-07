import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  aggregatePerfSamples,
  classifyPlaywrightFailure,
  parsePerfDiagnostics,
  sanitizePlaywrightProcessStatus,
  sanitizePerfSample,
  validatePerfCheckpointManifest,
  validatePlaywrightDiscovery,
} from "../tests/browser/perf-baseline-metrics.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHECKPOINT_PATH = "tests/browser/perf-checkpoint.json";
const PERF_SOURCE_FILES = [
  "tests/browser/perf-baseline.spec.mjs",
  "tests/browser/perf-baseline.config.mjs",
  "tests/browser/perf-baseline-metrics.mjs",
];
const A_FILES = new Set([
  ...PERF_SOURCE_FILES,
  "tests/perf-baseline-metrics.test.mjs",
  "scripts/run-ux3-perf-baseline.mjs",
  "tests/run-fast-tests.mjs",
  ".github/workflows/staging-ci.yml",
  CHECKPOINT_PATH,
  "UX3_HANDOVER.md",
]);
const B_FILES = new Set([CHECKPOINT_PATH, "UX3_HANDOVER.md"]);
const PARITY_PATHS = new Set([
  ...A_FILES,
  "docs/UX3_DESIGN.md",
  "docs/UX3_AGENT_WORKFLOW.md",
  // Verified docs-only task authority updates can postdate the pinned runtime candidate.
  "docs/UX3_MANAGER_GUIDE.md",
]);
const SHA = /^[0-9a-f]{40}$/;
const UX2_BASELINE = "82de25990edc51e957a34ed3303005558ac5cbae";
const UX3_FE11R = "871481707b48fddc5edde7c6d71e643a7e831f96";
const EXPECTED_LOCK_BLOB = "f825c5e65b307dc8a37fdbb199954b6a82c49e9a";
const EXPECTED_WORKER_BLOB = "5ab11224f5f5b37b1bd66e66f12fa9e13f1f4b91";
const EXPECTED_PLAYWRIGHT_CONFIG_BLOB = "03c9db3ab73ef66b7a51416cba4ee0d5bfc47076";
const SCENARIOS = ["P01", "P02", "P03", "P04"];
const PERF_PORTS = [3137, 9137];
const PORT_PROBE_ATTEMPTS = 12;
const PORT_PROBE_DELAY_MS = 250;
const PORT_PROBE_TIMEOUT_MS = 300;
const FAILED_CATEGORIES = new Set([
  "ci_only_gate", "invalid_sha", "checkout_sha_mismatch", "git_fetch", "git_diff", "manifest_invalid",
  "scope_mismatch", "runtime_parity", "baseline_unavailable", "fixture_mismatch", "worktree", "install",
  "build", "playwright_version", "chromium_unavailable", "browser", "sample_invalid", "sample_incomplete",
  "core_measurement_unavailable", "semantic_or_privacy_parity", "cleanup", "playwright_discovery",
  "playwright_discovery_mismatch", "port_occupied", "port_probe_failed",
]);

class CheckpointError extends Error {
  constructor(category) {
    super(category);
    this.category = category;
  }
}

function emit(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function fail(category) {
  emit({ marker: "CHECKPOINT_FAILED", failureCategory: FAILED_CATEGORIES.has(category) ? category : "sample_invalid" });
  process.exitCode = 1;
}

function git(args, category = "git_diff", { cwd = ROOT, encoding = "utf8" } = {}) {
  const result = spawnSync("git", args, { cwd, encoding, maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  if (result.error || result.status !== 0) throw new CheckpointError(category);
  return result.stdout;
}

function ensureCommit(sha) {
  try {
    git(["cat-file", "-e", `${sha}^{commit}`], "baseline_unavailable");
  } catch {
    try {
      git(["fetch", "--no-tags", "--depth=1", "origin", sha], "git_fetch");
      git(["cat-file", "-e", `${sha}^{commit}`], "baseline_unavailable");
    } catch (error) {
      if (error instanceof CheckpointError) throw error;
      throw new CheckpointError("git_fetch");
    }
  }
}

function commitFile(sha, path, encoding = "utf8") {
  return git(["show", `${sha}:${path}`], "baseline_unavailable", { encoding });
}

function changedPaths(beforeSha, afterSha) {
  return git(["diff", "--name-only", beforeSha, afterSha], "git_diff").split(/\r?\n/).filter(Boolean);
}

function assertAllowed(paths, allowed) {
  if (paths.some((path) => !allowed.has(path))) throw new CheckpointError("scope_mismatch");
}

function parseManifest(afterSha) {
  let manifest;
  try {
    manifest = JSON.parse(commitFile(afterSha, CHECKPOINT_PATH));
  } catch {
    throw new CheckpointError("manifest_invalid");
  }
  try {
    manifest = validatePerfCheckpointManifest(manifest);
  } catch {
    throw new CheckpointError("manifest_invalid");
  }
  if (manifest.checkpoint === "PERF-01A" && manifest.candidateSha !== UX3_FE11R) {
    throw new CheckpointError("manifest_invalid");
  }
  return manifest;
}

function assertRuntimeParity(candidateSha, afterSha) {
  const paths = changedPaths(candidateSha, afterSha);
  assertAllowed(paths, PARITY_PATHS);
}

function readProfileAt(sha) {
  const lockBlob = git(["rev-parse", `${sha}:package-lock.json`], "baseline_unavailable").trim();
  const workerBlob = git(["rev-parse", `${sha}:tests/browser/worker-server.mjs`], "baseline_unavailable").trim();
  const configBlob = git(["rev-parse", `${sha}:tests/browser/playwright.config.mjs`], "baseline_unavailable").trim();
  if (lockBlob !== EXPECTED_LOCK_BLOB || workerBlob !== EXPECTED_WORKER_BLOB || configBlob !== EXPECTED_PLAYWRIGHT_CONFIG_BLOB) {
    throw new CheckpointError("fixture_mismatch");
  }
  let lock;
  try {
    lock = JSON.parse(commitFile(sha, "package-lock.json"));
  } catch {
    throw new CheckpointError("fixture_mismatch");
  }
  const packages = lock.packages ?? {};
  return {
    test: packages["node_modules/@playwright/test"]?.version,
    playwright: packages["node_modules/playwright"]?.version,
    core: packages["node_modules/playwright-core"]?.version,
  };
}

function captureSpawn(command, args, { cwd, env, category, maxBytes = 32 * 1024 * 1024, allowNonzero = false } = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      cwd,
      env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    activeChild = child;
    const stdout = [];
    let bytes = 0;
    let overflow = false;
    let spawnError = false;
    const capture = (chunk) => {
      if (overflow) return;
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        overflow = true;
        return;
      }
      stdout.push(Buffer.from(chunk));
    };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    child.once("error", () => {
      activeChild = null;
      spawnError = true;
      if (!allowNonzero) rejectPromise(new CheckpointError(category));
    });
    child.once("close", (code, signal) => {
      activeChild = null;
      if (!allowNonzero && (interrupted || overflow || spawnError || code !== 0)) {
        rejectPromise(new CheckpointError(category));
        return;
      }
      const output = Buffer.concat(stdout).toString("utf8");
      resolvePromise(allowNonzero ? { code, signal, output, spawnError, outputTruncated: overflow } : output);
    });
  });
}

let activeChild = null;
let interrupted = false;
let worktreeRoot = null;
const worktrees = [];

function interrupt(signal) {
  interrupted = true;
  if (!activeChild || activeChild.exitCode !== null) return;
  try {
    if (process.platform !== "win32" && activeChild.pid) process.kill(-activeChild.pid, signal);
    else activeChild.kill(signal);
  } catch {
    // The process may have exited between the state check and signal.
  }
}

process.once("SIGINT", () => interrupt("SIGINT"));
process.once("SIGTERM", () => interrupt("SIGTERM"));

function makeChildEnv(sourceSha) {
  const env = { ...process.env, NEXT_PUBLIC_BUILD_SHA: sourceSha };
  delete env.CLOUDFLARE_ENV;
  return env;
}

async function installAndBuild(path, sourceSha) {
  const env = makeChildEnv(sourceSha);
  await captureSpawn("npm", ["ci"], { cwd: path, env, category: "install" });
  emit({ marker: "STAGE_COMPLETE", stage: "install", sourceSha });
  await captureSpawn("npm", ["run", "build"], { cwd: path, env, category: "build" });
  emit({ marker: "STAGE_COMPLETE", stage: "build", sourceSha });
  const version = await captureSpawn("npx", ["playwright", "--version"], { cwd: path, env, category: "playwright_version" });
  return version.trim();
}

function worktreePath(label, sha, ordinal) {
  const path = join(worktreeRoot, `${ordinal}-${label}`);
  try {
    git(["worktree", "add", "--detach", path, sha], "worktree");
  } catch {
    throw new CheckpointError("worktree");
  }
  worktrees.push(path);
  return path;
}

function copyHarness(destination) {
  for (const path of PERF_SOURCE_FILES) {
    copyFileSync(join(ROOT, path), join(destination, path));
  }
}

async function installedChromiumVersion(path, env) {
  const executablePathScript = "import { chromium } from '@playwright/test'; process.stdout.write(chromium.executablePath());";
  const executablePath = (await captureSpawn(process.execPath, ["--input-type=module", "-e", executablePathScript], {
    cwd: path,
    env,
    category: "chromium_unavailable",
  })).trim();
  if (!executablePath || !existsSync(executablePath)) throw new CheckpointError("chromium_unavailable");
  return captureSpawn(executablePath, ["--version"], { cwd: path, env, category: "chromium_unavailable" });
}

function probeLoopbackPort(port) {
  return new Promise((resolvePromise) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    let settled = false;
    const finish = (state) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolvePromise(state);
    };
    socket.setTimeout(PORT_PROBE_TIMEOUT_MS);
    socket.once("connect", () => finish("occupied"));
    socket.once("error", (error) => finish(error?.code === "ECONNREFUSED" ? "free" : "unknown"));
    socket.once("timeout", () => finish("unknown"));
  });
}

async function assertPerfPortsFree(reference, sourceSha) {
  for (const port of PERF_PORTS) {
    let state = "unknown";
    for (let attempt = 0; attempt < PORT_PROBE_ATTEMPTS; attempt += 1) {
      state = await probeLoopbackPort(port);
      if (state === "free") break;
      if (attempt + 1 < PORT_PROBE_ATTEMPTS) await new Promise((resolvePromise) => setTimeout(resolvePromise, PORT_PROBE_DELAY_MS));
    }
    if (state !== "free") {
      const category = state === "occupied" ? "port_occupied" : "port_probe_failed";
      emit({ marker: "PORT_CHECK_FAILED", reference, sourceSha, port, category });
      throw new CheckpointError(category);
    }
  }
  emit({ marker: "PORT_CHECK_COMPLETE", reference, sourceSha, ports: PERF_PORTS });
}

function emitPlaywrightFailure(result, reference, sourceSha) {
  emit({
    marker: "PLAYWRIGHT_FAILURE",
    reference,
    sourceSha,
    stage: result.stage,
    category: result.spawnError ? "unknown" : result.failureCategory,
    exitCode: result.exitCode,
    exitSignal: result.exitSignal,
    durationMs: result.durationMs,
    spawnError: result.spawnError,
    outputTruncated: result.outputTruncated,
  });
}

async function runPlaywrightStage(path, args, env, stage, reference, sourceSha) {
  const startedAt = performance.now();
  emit({ marker: "PLAYWRIGHT_STAGE_STARTED", stage, reference, sourceSha });
  let childResult;
  try {
    childResult = await captureSpawn("npx", args, { cwd: path, env, category: "browser", allowNonzero: true });
  } catch {
    childResult = { code: null, signal: null, output: "", spawnError: true, outputTruncated: false };
  }
  const status = sanitizePlaywrightProcessStatus({
    stage,
    code: childResult.code,
    signal: childResult.signal,
    durationMs: performance.now() - startedAt,
  });
  const result = {
    ...status,
    spawnError: childResult.spawnError,
    outputTruncated: childResult.outputTruncated,
    failureCategory: classifyPlaywrightFailure(childResult.output),
    output: childResult.output,
  };
  emit({
    marker: "PLAYWRIGHT_STAGE_FINISHED",
    stage: result.stage,
    reference,
    sourceSha,
    exitCode: result.exitCode,
    exitSignal: result.exitSignal,
    durationMs: result.durationMs,
    spawnError: result.spawnError,
    outputTruncated: result.outputTruncated,
  });
  return result;
}

function playwrightTestArgs(extraArgs = []) {
  return [
    "playwright", "test", "--config", "tests/browser/perf-baseline.config.mjs", "--workers=1", "--retries=0", "--repeat-each=3",
    ...extraArgs,
  ];
}

function extractSamples(input, expectedReference, expectedSha) {
  let samples;
  try {
    samples = input.map((sample) => sanitizePerfSample(sample));
  } catch {
    throw new CheckpointError("sample_invalid");
  }
  if (samples.some((sample) => sample.reference !== expectedReference || sample.sourceSha !== expectedSha)) {
    throw new CheckpointError("sample_invalid");
  }
  if (samples.length !== SCENARIOS.length * 3) throw new CheckpointError("sample_incomplete");
  const aggregates = {};
  for (const scenarioId of SCENARIOS) {
    const scenarioSamples = samples.filter((sample) => sample.scenarioId === scenarioId);
    if (scenarioSamples.length !== 3) throw new CheckpointError("sample_incomplete");
    const aggregate = aggregatePerfSamples(scenarioSamples);
    if (!aggregate.comparable || !aggregate.semanticParity || !aggregate.privacyParity) {
      throw new CheckpointError("semantic_or_privacy_parity");
    }
    const coreGet = scenarioSamples.every((sample) => sample.network.get.requests > 0
      && sample.network.get.responseBodyRead === sample.network.get.completed
      && sample.network.get.responseBodyReadFailures === 0
      && sample.network.get.failed === 0);
    const corePost = scenarioId === "P03" || scenarioSamples.every((sample) => sample.network.post.requests > 0
      && sample.network.post.requestBodyRead === sample.network.post.requests
      && sample.network.post.requestBodyReadFailures === 0
      && sample.network.post.responseBodyRead === sample.network.post.completed
      && sample.network.post.responseBodyReadFailures === 0
      && sample.network.post.failed === 0);
    if (!coreGet || !corePost) throw new CheckpointError("core_measurement_unavailable");
    aggregates[scenarioId] = aggregate;
  }
  return { samples, aggregates };
}

async function runReference({ label, sha, ordinal, expectedPlaywrightVersion = null, expectedChromiumVersion = null }) {
  const path = worktreePath(label, sha, ordinal);
  const version = await installAndBuild(path, sha);
  if (!version || (expectedPlaywrightVersion && version !== expectedPlaywrightVersion)) throw new CheckpointError("playwright_version");
  const env = makeChildEnv(sha);
  const browserVersion = await installedChromiumVersion(path, env);
  if (!browserVersion || (expectedChromiumVersion && browserVersion !== expectedChromiumVersion)) throw new CheckpointError("chromium_unavailable");
  copyHarness(path);
  const diagnosticsPath = join(worktreeRoot, `diagnostics-${ordinal}-${label}.ndjson`);
  writeFileSync(diagnosticsPath, "", { flag: "wx" });
  const playwrightEnv = {
    ...env,
    UX3_PERF_REFERENCE: label,
    UX3_PERF_SOURCE_SHA: sha,
    UX3_PERF_DIAGNOSTICS_PATH: diagnosticsPath,
  };
  await assertPerfPortsFree(label, sha);
  const preflight = await runPlaywrightStage(
    path,
    playwrightTestArgs(["--list"]),
    playwrightEnv,
    "playwright_list",
    label,
    sha,
  );
  if (preflight.exitCode !== 0 || preflight.spawnError || preflight.outputTruncated) {
    emitPlaywrightFailure(preflight, label, sha);
    throw new CheckpointError("playwright_discovery");
  }
  const discovery = validatePlaywrightDiscovery(preflight.output);
  if (!discovery) {
    emit({
      marker: "PLAYWRIGHT_DISCOVERY_FAILED",
      reference: label,
      sourceSha: sha,
      stage: preflight.stage,
      category: "playwright_discovery_mismatch",
      expectedScenarioCount: 4,
      expectedRepeatCaseCount: 12,
    });
    throw new CheckpointError("playwright_discovery_mismatch");
  }
  emit({ marker: "PLAYWRIGHT_PREFLIGHT_COMPLETE", reference: label, sourceSha: sha, ...discovery });

  await assertPerfPortsFree(label, sha);
  const browserStartedAt = performance.now();
  const browserResult = await runPlaywrightStage(
    path,
    playwrightTestArgs(),
    playwrightEnv,
    "playwright_tests",
    label,
    sha,
  );

  let diagnostics;
  try {
    diagnostics = parsePerfDiagnostics(readFileSync(diagnosticsPath, "utf8"), { reference: label, sourceSha: sha });
  } catch {
    throw new CheckpointError("sample_invalid");
  }
  for (const diagnostic of diagnostics) {
    if (diagnostic.type === "sample") emit({ marker: "SAMPLE", ...diagnostic.sample });
    else if (diagnostic.type === "progress") emit({ marker: "SCENARIO_PROGRESS", ...diagnostic });
    else emit({ marker: "SCENARIO_FAILED", ...diagnostic });
  }

  if (browserResult.exitCode !== 0 || browserResult.spawnError || browserResult.outputTruncated) {
    emitPlaywrightFailure(browserResult, label, sha);
    if (!diagnostics.some((diagnostic) => diagnostic.type === "failure")) {
      emit({
        marker: "SCENARIO_FAILED",
        reference: label,
        sourceSha: sha,
        scenarioId: null,
        ordinal: null,
        step: browserResult.stage,
        category: browserResult.failureCategory,
        durationMs: Math.max(0, Number((performance.now() - browserStartedAt).toFixed(3))),
      });
    }
    throw new CheckpointError("browser");
  }

  const completedSamples = diagnostics.filter((diagnostic) => diagnostic.type === "sample").map((diagnostic) => diagnostic.sample);
  const result = extractSamples(completedSamples, label, sha);
  emit({ marker: "REFERENCE_COMPLETE", reference: label, sourceSha: sha });
  for (const scenarioId of SCENARIOS) emit({ marker: "AGGREGATE", ...result.aggregates[scenarioId] });
  return { ...result, playwrightVersion: version, chromiumVersion: browserVersion };
}

async function main() {
  if (process.env.CI !== "true" || process.env.GITHUB_ACTIONS !== "true") throw new CheckpointError("ci_only_gate");
  const beforeSha = process.env.BEFORE_SHA;
  const afterSha = process.env.AFTER_SHA;
  if (!SHA.test(beforeSha ?? "") || !SHA.test(afterSha ?? "")) throw new CheckpointError("invalid_sha");
  if (git(["rev-parse", "HEAD"], "checkout_sha_mismatch").trim() !== afterSha) throw new CheckpointError("checkout_sha_mismatch");
  ensureCommit(beforeSha);
  const changedFromPush = changedPaths(beforeSha, afterSha);
  if (!changedFromPush.includes(CHECKPOINT_PATH)) {
    return { marker: "SKIPPED_NOT_CHECKPOINT" };
  }

  const manifest = parseManifest(afterSha);
  assertAllowed(changedFromPush, manifest.checkpoint === "PERF-01A" ? A_FILES : B_FILES);
  const candidateSha = manifest.candidateSha;
  ensureCommit(candidateSha);
  assertRuntimeParity(candidateSha, afterSha);

  let references;
  if (manifest.checkpoint === "PERF-01A") {
    references = [
      { label: "UX2", sha: UX2_BASELINE },
      { label: "UX3_FE11R", sha: UX3_FE11R },
    ];
  } else {
    references = [
      { label: "UX3_FE11R", sha: UX3_FE11R },
      { label: "UX3_CANDIDATE", sha: candidateSha },
    ];
  }
  for (const reference of references) ensureCommit(reference.sha);

  const profiles = references.map((reference) => readProfileAt(reference.sha));
  if (profiles.some((profile) => !profile.test || !profile.playwright || !profile.core)
    || profiles.some((profile) => JSON.stringify(profile) !== JSON.stringify(profiles[0]))) {
    throw new CheckpointError("playwright_version");
  }
  if (process.versions.node !== "22.13.0") throw new CheckpointError("playwright_version");

  const parent = process.env.RUNNER_TEMP || tmpdir();
  worktreeRoot = mkdtempSync(join(parent, "ux3-perf-baseline-"));
  const first = await runReference({ ...references[0], ordinal: 1 });
  const second = await runReference({
    ...references[1],
    ordinal: 2,
    expectedPlaywrightVersion: first.playwrightVersion,
    expectedChromiumVersion: first.chromiumVersion,
  });
  const chromiumMatch = first.chromiumVersion.match(/\b(\d+(?:\.\d+){1,3})\b/);
  if (process.platform !== "linux" || !chromiumMatch) throw new CheckpointError("chromium_unavailable");
  emit({
    marker: "RUNNER_PROFILE",
    runnerOS: "linux",
    nodeVersion: process.versions.node,
    chromiumVersion: chromiumMatch[1],
    fixtureVersion: 1,
    viewportWidth: 390,
    viewportHeight: 844,
    deviceScaleFactor: 1,
    buildMode: "production",
  });
  if (Object.keys(first.aggregates).join(",") !== Object.keys(second.aggregates).join(",")) {
    throw new CheckpointError("semantic_or_privacy_parity");
  }
  return {
    marker: "CHECKPOINT_COMPLETE",
    checkpoint: manifest.checkpoint,
    candidateSha,
    attempt: manifest.attempt,
  };
}

async function execute() {
  let successful = false;
  let outcome = null;
  try {
    outcome = await main();
    successful = true;
  } catch (error) {
    fail(error instanceof CheckpointError ? error.category : "sample_invalid");
  } finally {
    if (worktrees.length) {
      for (const path of [...worktrees].reverse()) {
        try {
          git(["worktree", "remove", "--force", path], "cleanup");
        } catch {
          successful = false;
          if (!process.exitCode) fail("cleanup");
        }
      }
    }
    if (worktreeRoot) {
      try { rmSync(worktreeRoot, { recursive: true, force: true }); }
      catch {
        successful = false;
        if (!process.exitCode) fail("cleanup");
      }
    }
    if (successful && outcome) emit(outcome);
  }
}

await execute();
