import { access, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { redactSensitiveText } from "./staging-room-reconnect-diagnostics.mjs";

const ALLOWED = /^(?:staging-rejoin-diagnostics(?:[-_][A-Za-z0-9.-]+)?|staging-safe-summary)\.(?:json|txt)$/i;
const FORBIDDEN = /(?:https?:\/\/|bearer\s+|authorization\s*[:=]|cookie\s*[:=]|(?:session[_-]?token|access[_-]?token|room[_-]?token|token)\s*[:=]\s*(?!\[REDACTED\]))/i;

function exactKeys(value, keys, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join("\u0000") !== [...keys].sort().join("\u0000")) {
    throw new Error(`staging artifact schema rejected: ${label}`);
  }
}

function safeCount(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`staging artifact schema rejected: ${label}`);
}

function validateDiagnostics(value) {
  exactKeys(value, ["startedAt", "phases", "ready", "session", "requests", "failure"], "diagnostics");
  safeCount(value.startedAt, "diagnostics.startedAt");
  if (typeof value.ready !== "boolean" || !Array.isArray(value.phases)) throw new Error("staging artifact schema rejected: diagnostics state");
  for (const phase of value.phases) {
    exactKeys(phase, ["name", "at"], "diagnostics.phase");
    if (typeof phase.name !== "string" || !/^[a-z0-9_]{1,64}$/.test(phase.name)) throw new Error("staging artifact schema rejected: diagnostics.phase.name");
    safeCount(phase.at, "diagnostics.phase.at");
  }
  exactKeys(value.session, ["beforeReload", "afterReload"], "diagnostics.session");
  for (const stage of [value.session.beforeReload, value.session.afterReload]) {
    exactKeys(stage, ["present", "codeMatches", "tokenPresent", "matches"], "diagnostics.session.stage");
    if (Object.values(stage).some((entry) => typeof entry !== "boolean")) throw new Error("staging artifact schema rejected: diagnostics.session.stage");
  }
  exactKeys(value.requests, ["totalStarted", "totalCompleted", "totalFailed", "started", "completed", "failed", "expected", "unrelated", "statusCounts", "errorCodes", "byKind"], "diagnostics.requests");
  for (const key of ["totalStarted", "totalCompleted", "totalFailed", "started", "completed", "failed", "expected", "unrelated"]) safeCount(value.requests[key], `diagnostics.requests.${key}`);
  if (value.requests.statusCounts === null || typeof value.requests.statusCounts !== "object" || Array.isArray(value.requests.statusCounts)) throw new Error("staging artifact schema rejected: diagnostics.statusCounts");
  for (const [status, count] of Object.entries(value.requests.statusCounts)) {
    if (!/^[1-5]\d\d$/.test(status)) throw new Error("staging artifact schema rejected: diagnostics.statusCounts.key");
    safeCount(count, "diagnostics.statusCounts.value");
  }
  if (value.requests.errorCodes === null || typeof value.requests.errorCodes !== "object" || Array.isArray(value.requests.errorCodes)) throw new Error("staging artifact schema rejected: diagnostics.errorCodes");
  for (const [code, count] of Object.entries(value.requests.errorCodes)) {
    if (code !== "1102") throw new Error("staging artifact schema rejected: diagnostics.errorCodes.key");
    safeCount(count, "diagnostics.errorCodes.value");
  }
  exactKeys(value.requests.byKind, ["navigation", "assets", "api"], "diagnostics.requests.byKind");
  for (const kind of Object.values(value.requests.byKind)) {
    exactKeys(kind, ["started", "completed", "failed"], "diagnostics.requests.byKind.entry");
    for (const count of Object.values(kind)) safeCount(count, "diagnostics.requests.byKind.count");
  }
  if (value.failure !== null) {
    exactKeys(value.failure, ["category", "status", "cloudflareErrorCode", "rayId"], "diagnostics.failure");
    if (!/^(?:unknown|navigation_error|api_http_error|api_request_failed|response_timeout|resource_limit_1102)$/.test(value.failure.category)) throw new Error("staging artifact schema rejected: diagnostics.failure.category");
    if (value.failure.status !== null && (!Number.isSafeInteger(value.failure.status) || value.failure.status < 100 || value.failure.status > 599)) throw new Error("staging artifact schema rejected: diagnostics.failure.status");
    if (value.failure.cloudflareErrorCode !== null && value.failure.cloudflareErrorCode !== "1102") throw new Error("staging artifact schema rejected: diagnostics.failure.cloudflareErrorCode");
    if (value.failure.rayId !== null && (typeof value.failure.rayId !== "string" || !/^[a-f0-9]{8,32}$/i.test(value.failure.rayId))) throw new Error("staging artifact schema rejected: diagnostics.failure.rayId");
  }
}

function validateSummary(value) {
  exactKeys(value, ["status", "tests", "failed", "categories"], "summary");
  if (!/^(?:passed|failed|timedout|interrupted|unknown)$/.test(value.status)) throw new Error("staging artifact schema rejected: summary.status");
  safeCount(value.tests, "summary.tests");
  safeCount(value.failed, "summary.failed");
  if (value.failed > value.tests || value.categories === null || typeof value.categories !== "object" || Array.isArray(value.categories)) throw new Error("staging artifact schema rejected: summary counts");
  for (const [category, count] of Object.entries(value.categories)) {
    if (!/^[a-z0-9_]{1,64}$/.test(category)) throw new Error("staging artifact schema rejected: summary.category");
    safeCount(count, "summary.category.count");
  }
}

function canonicalizeArtifact(name, text) {
  if (name.endsWith(".json")) {
    let value;
    try { value = JSON.parse(text); } catch { throw new Error("staging artifact schema rejected: invalid JSON"); }
    if (name.startsWith("staging-rejoin-diagnostics")) validateDiagnostics(value);
    else validateSummary(value);
    return `${JSON.stringify(value)}\n`;
  }
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.some((line) => !/^\[staging-safe\] (?:passed|failed|timedout|interrupted|unknown) (?:test_\d+ errors=\d+|\d+\/\d+ (?:passed|failed|timedout|interrupted|unknown))$/.test(line))) {
    throw new Error("staging artifact schema rejected: reporter text");
  }
  return `${lines.join("\n")}\n`;
}

export function sanitizeStagingArtifact(name, value, secrets = []) {
  if (typeof name !== "string" || !ALLOWED.test(name)) return null;
  const text = redactSensitiveText(typeof value === "string" ? value : JSON.stringify(value ?? null), secrets);
  if (FORBIDDEN.test(text) || /(?:\.har|trace|screenshot|network)/i.test(name)) throw new Error("staging artifact safety scan failed");
  return canonicalizeArtifact(name, text);
}

async function filesUnder(root) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(path));
    else files.push(path);
  }
  return files;
}

/** Copy only an explicit, sanitized allowlist into the CI upload directory. */
export async function prepareSanitizedStagingArtifacts({ inputDir, outputDir, secrets = [] } = {}) {
  if (typeof inputDir !== "string" || typeof outputDir !== "string") throw new Error("artifact directories are required");
  const resolvedInput = resolve(inputDir);
  const resolvedOutput = resolve(outputDir);
  if (resolvedOutput === resolvedInput || resolvedOutput.startsWith(`${resolvedInput}/`)) throw new Error("artifact output must be separate from input");
  await mkdir(dirname(resolvedOutput), { recursive: true, mode: 0o700 });
  const temporaryOutput = await mkdtemp(join(dirname(resolvedOutput), ".staging-safe-artifacts-"));
  const copied = [];
  let backup = null;
  try {
    for (const source of await filesUnder(resolvedInput)) {
      const name = source.split(/[/\\]/).pop() ?? "";
      if (!ALLOWED.test(name)) continue;
      const sanitized = sanitizeStagingArtifact(name, await readFile(source, "utf8"), secrets);
      if (sanitized === null) continue;
      const destination = join(temporaryOutput, name);
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
      await writeFile(destination, sanitized, { encoding: "utf8", mode: 0o600 });
      copied.push(relative(temporaryOutput, destination));
    }
    try { await access(resolvedOutput); } catch { /* no previous publication */ }
    try {
      await access(resolvedOutput);
      backup = await mkdtemp(join(dirname(resolvedOutput), ".staging-safe-artifacts-old-"));
      await rm(backup, { recursive: true, force: true });
      await rename(resolvedOutput, backup);
    } catch { /* no previous publication */ }
    await rename(temporaryOutput, resolvedOutput);
    if (backup) await rm(backup, { recursive: true, force: true });
  } catch (error) {
    await rm(temporaryOutput, { recursive: true, force: true }).catch(() => {});
    if (backup) {
      try { await access(resolvedOutput); } catch { await rename(backup, resolvedOutput).catch(() => {}); }
    }
    throw error;
  }
  return copied.sort();
}
