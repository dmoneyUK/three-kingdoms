import { createHash, randomBytes } from "node:crypto";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const SHA = /^[0-9a-f]{40}$/i;
const TAG = /^aip-staging-[A-Za-z0-9-]{1,112}$/;
const DIGEST = /^[0-9a-f]{64}$/;

function required(env, name) {
  const value = String(env[name] ?? "");
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function stagingAccessTag({ runId, runAttempt, sha }) {
  if (!/^\d+$/.test(String(runId)) || !/^\d+$/.test(String(runAttempt)) || !SHA.test(String(sha))) {
    throw new Error("run-bound Staging access identity is invalid");
  }
  return `aip-staging-${runId}-${runAttempt}-${String(sha).toLowerCase()}`;
}

export function createStagingAccessLease({ runId, runAttempt, sha, deadlineEpochMs, nowEpochMs = Date.now(), token = randomBytes(32).toString("base64url") } = {}) {
  const tag = stagingAccessTag({ runId, runAttempt, sha });
  const deadline = Number(deadlineEpochMs);
  const now = Number(nowEpochMs);
  if (!Number.isSafeInteger(deadline) || !Number.isSafeInteger(now) || deadline <= now) throw new Error("Staging access deadline is invalid");
  if (typeof token !== "string" || token.length < 32 || token.length > 256) throw new Error("Staging access bearer is invalid");
  const digest = createHash("sha256").update(token, "utf8").digest("hex");
  return Object.freeze({ token, digest, expiresAtEpochMs: deadline, versionTag: tag });
}

async function generate(env = process.env) {
  const githubEnv = required(env, "GITHUB_ENV");
  const lease = createStagingAccessLease({
    runId: required(env, "GITHUB_RUN_ID"),
    runAttempt: required(env, "GITHUB_RUN_ATTEMPT"),
    sha: required(env, "GITHUB_SHA"),
    deadlineEpochMs: required(env, "STAGING_LIFECYCLE_DEADLINE_EPOCH_MS"),
  });
  await appendFile(githubEnv, [
    `STAGING_ACCESS_TOKEN=${lease.token}`,
    `STAGING_ACCESS_DIGEST=${lease.digest}`,
    `STAGING_ACCESS_EXPIRES_AT_EPOCH_MS=${lease.expiresAtEpochMs}`,
    `STAGING_ACCESS_VERSION_TAG=${lease.versionTag}`,
  ].join("\n") + "\n", { mode: 0o600 });
  process.stdout.write(`::add-mask::${lease.token}\n`);
  console.log(JSON.stringify({ phase: "staging_access_lease", ok: true, versionTag: lease.versionTag, expiresAtEpochMs: lease.expiresAtEpochMs }));
}

export async function injectStagingAccessConfig(configPath, env = process.env) {
  const path = resolve(configPath);
  const config = JSON.parse(await readFile(path, "utf8"));
  const vars = config?.vars;
  if (!vars || typeof vars !== "object" || Array.isArray(vars)) throw new Error("generated Staging config vars are missing");
  const digest = required(env, "STAGING_ACCESS_DIGEST").toLowerCase();
  const expiresAtEpochMs = required(env, "STAGING_ACCESS_EXPIRES_AT_EPOCH_MS");
  const versionTag = required(env, "STAGING_ACCESS_VERSION_TAG");
  if (!DIGEST.test(digest) || !/^\d+$/.test(expiresAtEpochMs) || !TAG.test(versionTag)) throw new Error("generated Staging access lease is invalid");
  if (vars.BOT_DIAGNOSTICS_PRIVATE_STAGING !== "true" || config.targetEnvironment !== "ai-staging") throw new Error("run-bound access may only be injected into AI Staging");
  config.vars = {
    ...vars,
    STAGING_ACCESS_REQUIRED: "true",
    STAGING_ACCESS_DIGEST: digest,
    STAGING_ACCESS_EXPIRES_AT_EPOCH_MS: expiresAtEpochMs,
    STAGING_ACCESS_VERSION_TAG: versionTag,
  };
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  return Object.freeze({ configPath: path, versionTag, expiresAtEpochMs: Number(expiresAtEpochMs), digestPresent: true, bearerPresent: false });
}

async function main() {
  const mode = process.argv[2];
  if (mode === "generate") return generate();
  if (mode === "inject") {
    const result = await injectStagingAccessConfig(process.argv[3] ?? "dist/server/wrangler.json");
    console.log(JSON.stringify({ phase: "staging_access_config", ok: true, result }));
    return;
  }
  throw new Error("usage: prepare-ai-staging-access.mjs <generate|inject> [config]");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  main().catch((error) => { console.error(`Staging access preparation failed: ${error.message}`); process.exitCode = 1; });
}
