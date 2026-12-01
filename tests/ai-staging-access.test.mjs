import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { STAGING_ACCESS_HEADER, stagingIngressDeniedResponse, verifyStagingIngress } from "../worker/staging-access.mjs";

const token = "run-bound-token-".padEnd(48, "x");
const tag = `aip-staging-123-1-${"a".repeat(40)}`;
const env = {
  BOT_DIAGNOSTICS_PRIVATE_STAGING: "true",
  STAGING_ACCESS_REQUIRED: "true",
  STAGING_ACCESS_DIGEST: createHash("sha256").update(token).digest("hex"),
  STAGING_ACCESS_EXPIRES_AT_EPOCH_MS: "2000000",
  STAGING_ACCESS_VERSION_TAG: tag,
  CF_VERSION_METADATA: { id: "version-1", tag },
};

test("run-bound Staging ingress accepts only the current lease and version", async () => {
  const request = new Request("https://three-kingdoms-ai-staging.dai-jinge.workers.dev/api/health", { headers: { [STAGING_ACCESS_HEADER]: token } });
  const result = await verifyStagingIngress(request, env, 1_000_000);
  assert.equal(result.allowed, true);
  assert.equal(result.versionTag, tag);
});

test("missing, historical, expired and wrong-version access fail before dynamic routing", async () => {
  const url = "https://three-kingdoms-ai-staging.dai-jinge.workers.dev/api/rooms";
  assert.equal((await verifyStagingIngress(new Request(url), env, 1_000_000)).reason, "staging_access_missing");
  assert.equal((await verifyStagingIngress(new Request(url, { headers: { [STAGING_ACCESS_HEADER]: "historical-token-only" } }), env, 1_000_000)).reason, "staging_access_missing");
  assert.equal((await verifyStagingIngress(new Request(url, { headers: { [STAGING_ACCESS_HEADER]: token } }), { ...env, STAGING_ACCESS_EXPIRES_AT_EPOCH_MS: "1000" }, 1_000_000)).reason, "staging_access_expired");
  assert.equal((await verifyStagingIngress(new Request(url, { headers: { [STAGING_ACCESS_HEADER]: token } }), { ...env, CF_VERSION_METADATA: { tag: "aip-staging-other" } }, 1_000_000)).reason, "staging_access_config_invalid");
  assert.equal(stagingIngressDeniedResponse("staging_access_invalid").status, 403);
});

test("public static assets do not become a credential transport", async () => {
  const staticRequest = new Request("https://three-kingdoms-ai-staging.dai-jinge.workers.dev/_next/static/app.js");
  assert.equal((await verifyStagingIngress(staticRequest, env, 1_000_000)).allowed, true);
  const navigation = new Request("https://three-kingdoms-ai-staging.dai-jinge.workers.dev/");
  assert.equal((await verifyStagingIngress(navigation, env, 1_000_000)).allowed, false);
});

test("local and production behavior stays unchanged when the explicit gate is absent", async () => {
  const result = await verifyStagingIngress(new Request("https://example.test/api/rooms"), { BOT_DIAGNOSTICS_PRIVATE_STAGING: "true" }, 1_000_000);
  assert.equal(result.allowed, true);
});
