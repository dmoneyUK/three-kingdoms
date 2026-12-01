import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createStagingAccessLease, injectStagingAccessConfig, stagingAccessTag } from "../scripts/prepare-ai-staging-access.mjs";

const sha = "a".repeat(40);

test("lease is random-token-free in generated config and bound to run attempt", async () => {
  const lease = createStagingAccessLease({ runId: "123", runAttempt: "2", sha, deadlineEpochMs: 2_000_000, nowEpochMs: 1_000_000, token: "synthetic-run-token-12345678901234567890" });
  assert.equal(lease.versionTag, stagingAccessTag({ runId: "123", runAttempt: "2", sha }));
  assert.equal(lease.digest.length, 64);
  const dir = await mkdtemp(join(tmpdir(), "aip-staging-access-"));
  const configPath = join(dir, "wrangler.json");
  await writeFile(configPath, JSON.stringify({ targetEnvironment: "ai-staging", vars: { BOT_DIAGNOSTICS_PRIVATE_STAGING: "true" } }));
  const result = await injectStagingAccessConfig(configPath, {
    STAGING_ACCESS_DIGEST: lease.digest,
    STAGING_ACCESS_EXPIRES_AT_EPOCH_MS: String(lease.expiresAtEpochMs),
    STAGING_ACCESS_VERSION_TAG: lease.versionTag,
  });
  const config = JSON.parse(await readFile(configPath, "utf8"));
  assert.equal(config.vars.STAGING_ACCESS_DIGEST, lease.digest);
  assert.equal(config.vars.STAGING_ACCESS_REQUIRED, "true");
  assert.equal(config.vars.STAGING_ACCESS_VERSION_TAG, lease.versionTag);
  assert.equal(JSON.stringify(config).includes(lease.token), false);
  assert.equal(result.bearerPresent, false);
});
