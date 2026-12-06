import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_MARKER = "STAGING_PREDEP_EXPECTED";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TAG_PATTERN = /^(?:aip|ux3)-staging-[1-9][0-9]*-[1-9][0-9]*-[0-9a-f]{40}$/;
const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** @typedef {{ versionId: string, tag: string, createdOn: string, percentage: 100 }} StagingBaseline */

function fail(message) {
  throw new Error(message);
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function unwrapArray(value, wrappers, label) {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) fail(`${label} has an unknown response shape`);

  const present = wrappers.filter((key) => Object.hasOwn(value, key));
  if (present.length !== 1 || !Array.isArray(value[present[0]])) {
    fail(`${label} has a missing, conflicting, or unknown response shape`);
  }
  return value[present[0]];
}

function requireUuid(value, label) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) fail(`${label} is not a valid lowercase UUID`);
  return value;
}

function requireTimestamp(value, label) {
  if (typeof value !== "string" || !TIMESTAMP_PATTERN.test(value) || !Number.isFinite(Date.parse(value))) {
    fail(`${label} is missing or invalid`);
  }
  return { value, epoch: Date.parse(value) };
}

/**
 * Reads the one immutable expected baseline tuple embedded in this checkout's handover.
 * @param {string} text
 * @returns {{ versionId: string, tag: string }}
 */
export function parseExpected(text) {
  if (typeof text !== "string") fail("Handover text is missing");
  const markedLines = text.split(/\r?\n/).filter((line) => line.includes(EXPECTED_MARKER));
  if (markedLines.length !== 1) fail("Handover must contain exactly one predeployment expectation line");

  const match = markedLines[0].match(/^STAGING_PREDEP_EXPECTED version=([^ ]+) tag=([^ ]+)$/);
  if (!match) fail("Handover predeployment expectation line is malformed");
  const [, versionId, tag] = match;
  requireUuid(versionId, "Handover version ID");
  if (!TAG_PATTERN.test(tag)) fail("Handover deployment tag is malformed");
  return Object.freeze({ versionId, tag });
}

function duplicateGuard(records, keyFor, label) {
  const seen = new Set();
  for (const record of records) {
    if (!isRecord(record)) fail(`${label} contains an invalid entry`);
    const key = keyFor(record);
    if (seen.has(key)) fail(`${label} contains duplicate entries`);
    seen.add(key);
  }
}

function getDeploymentTimestamp(record) {
  return requireTimestamp(record.created_on ?? record.createdOn, "Deployment timestamp");
}

function getVersionId(record, label) {
  return requireUuid(record.version_id ?? record.versionId, label);
}

function getMetadataId(record) {
  return requireUuid(record.id ?? record.version_id ?? record.versionId, "Version metadata ID");
}

/**
 * Confirms that the actual latest deployment is the exact baseline recorded in this checkout.
 * @param {unknown} deploymentValue Wrangler deployments JSON
 * @param {unknown} versionValue Wrangler versions JSON
 * @param {{versionId: string, tag: string}} expected
 * @returns {StagingBaseline}
 */
export function verifyBaseline(deploymentValue, versionValue, expected) {
  const expectedId = requireUuid(expected?.versionId, "Expected version ID");
  if (typeof expected?.tag !== "string" || !TAG_PATTERN.test(expected.tag)) fail("Expected deployment tag is malformed");

  const deployments = unwrapArray(deploymentValue, ["result", "deployments"], "Deployments response");
  if (deployments.length === 0) fail("Deployments response is empty");
  duplicateGuard(
    deployments,
    (record) => {
      const id = record.id;
      if (id !== undefined) return `id:${requireUuid(id, "Deployment ID")}`;
      const timestamp = getDeploymentTimestamp(record).value;
      return `record:${timestamp}:${JSON.stringify(record.versions ?? null)}`;
    },
    "Deployments response",
  );

  const datedDeployments = deployments.map((record) => ({ record, timestamp: getDeploymentTimestamp(record) }));
  const latestEpoch = Math.max(...datedDeployments.map(({ timestamp }) => timestamp.epoch));
  const latestMatches = datedDeployments.filter(({ timestamp }) => timestamp.epoch === latestEpoch);
  if (latestMatches.length !== 1) fail("Latest deployment timestamp is ambiguous");
  const latest = latestMatches[0];

  const traffic = latest.record.versions;
  if (!Array.isArray(traffic) || traffic.length === 0) fail("Latest deployment has no version traffic records");
  duplicateGuard(
    traffic,
    (record) => getVersionId(record, "Deployment version ID"),
    "Latest deployment traffic",
  );

  const active = traffic.filter((record) => {
    if (typeof record.percentage !== "number" || !Number.isFinite(record.percentage) || record.percentage < 0 || record.percentage > 100) {
      fail("Deployment traffic percentage is invalid");
    }
    return record.percentage > 0;
  });
  if (active.length !== 1 || active[0].percentage !== 100) {
    fail("Latest deployment must route 100% traffic to exactly one version");
  }
  const versionId = getVersionId(active[0], "Active deployment version ID");
  if (versionId !== expectedId) fail("Current Staging version differs from the recorded baseline");

  const versions = unwrapArray(versionValue, ["versions", "result"], "Versions response");
  if (versions.length === 0) fail("Versions response is empty");
  duplicateGuard(versions, getMetadataId, "Versions response");
  const matching = versions.filter((record) => getMetadataId(record) === versionId);
  if (matching.length !== 1) fail("Active version metadata is missing or ambiguous");
  const tag = matching[0].annotations?.["workers/tag"];
  if (tag !== expected.tag) fail("Current Staging tag differs from the recorded baseline");

  return Object.freeze({
    versionId,
    tag,
    createdOn: latest.timestamp.value,
    percentage: 100,
  });
}

/**
 * Confirms the read immediately before publishing is unchanged from the first preflight receipt.
 * @param {StagingBaseline} initial
 * @param {StagingBaseline} current
 * @returns {StagingBaseline}
 */
export function verifyUnchanged(initial, current) {
  for (const [label, value] of [["Initial", initial], ["Current", current]]) {
    const fields = isRecord(value) ? Object.keys(value).sort() : [];
    if (fields.join(",") !== "createdOn,percentage,tag,versionId") fail(`${label} baseline receipt has an unknown shape`);
    if (!isRecord(value)
      || typeof value.versionId !== "string"
      || typeof value.tag !== "string"
      || typeof value.createdOn !== "string"
      || value.percentage !== 100) {
      fail(`${label} baseline receipt is malformed`);
    }
    requireUuid(value.versionId, `${label} baseline version ID`);
    if (!TAG_PATTERN.test(value.tag)) fail(`${label} baseline tag is malformed`);
    requireTimestamp(value.createdOn, `${label} baseline timestamp`);
  }

  if (initial.versionId !== current.versionId || initial.tag !== current.tag || initial.createdOn !== current.createdOn || initial.percentage !== current.percentage) {
    fail("Staging baseline changed during predeployment checks");
  }
  return Object.freeze({
    versionId: current.versionId,
    tag: current.tag,
    createdOn: current.createdOn,
    percentage: 100,
  });
}

function parseCliOptions(args) {
  const [mode, ...rest] = args;
  if (mode !== "capture" && mode !== "compare") fail("Expected CLI mode is missing");
  const allowed = new Set(mode === "capture" ? ["--deployments", "--versions", "--receipt"] : ["--initial", "--deployments", "--versions", "--receipt"]);
  const options = new Map();
  for (let index = 0; index < rest.length; index += 2) {
    const key = rest[index];
    const value = rest[index + 1];
    if (!allowed.has(key) || typeof value !== "string" || value.startsWith("--") || options.has(key)) fail("CLI arguments are invalid");
    options.set(key, value);
  }
  for (const key of allowed) if (!options.has(key)) fail("CLI arguments are incomplete");
  return { mode, options };
}

async function readJson(path, label) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    fail(`${label} could not be read as JSON`);
  }
}

async function runCli() {
  const { mode, options } = parseCliOptions(process.argv.slice(2));
  const path = (key) => resolve(options.get(key));
  const handover = await readFile(resolve(process.cwd(), "UX3_HANDOVER.md"), "utf8");
  const expected = parseExpected(handover);
  const current = verifyBaseline(
    await readJson(path("--deployments"), "Deployments response"),
    await readJson(path("--versions"), "Versions response"),
    expected,
  );

  let receipt = current;
  if (mode === "compare") {
    const initial = await readJson(path("--initial"), "Initial baseline receipt");
    receipt = verifyUnchanged(initial, current);
  }

  await writeFile(path("--receipt"), `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx" });
  process.stdout.write(`${JSON.stringify({ phase: mode === "capture" ? "staging_predeploy_baseline" : "staging_predeploy_unchanged", workerName: "three-kingdoms-ai-staging", ...receipt })}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runCli().catch((error) => {
    process.stderr.write(`Shared Staging preflight failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
