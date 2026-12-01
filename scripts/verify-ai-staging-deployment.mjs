import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const AI_STAGING_DEPLOYMENT_TARGET = Object.freeze({
  workerName: "three-kingdoms-ai-staging",
  databaseId: "62616495-59ea-4a9c-b669-2d3267a83cab",
  productionDatabaseId: "3151997a-f69e-4a45-ab51-9e4fd062aeb3",
});

function records(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.result)) return value.result;
  if (Array.isArray(value?.deployments)) return value.deployments;
  return [];
}

export function verifyAiStagingDeployment(value, { sourceSha, deployTag, workerName = AI_STAGING_DEPLOYMENT_TARGET.workerName } = {}) {
  if (typeof sourceSha !== "string" || !/^[0-9a-f]{40}$/i.test(sourceSha)) throw new Error("deployment evidence requires the full source SHA");
  if (typeof deployTag !== "string" || !deployTag.includes(sourceSha.toLowerCase())) throw new Error("deployment evidence requires the source-bound Staging tag");
  const deployments = records(value).filter((entry) => entry && typeof entry === "object");
  const deployment = [...deployments].sort((left, right) => String(right.created_on ?? right.createdOn ?? "").localeCompare(String(left.created_on ?? left.createdOn ?? "")))[0];
  if (!deployment) throw new Error("Cloudflare returned no Staging deployment evidence");
  const encoded = JSON.stringify(deployment);
  if (!encoded.includes(sourceSha.toLowerCase()) || !encoded.includes(deployTag)) {
    throw new Error("latest Staging deployment is not bound to the current source SHA and deployment tag");
  }
  const versions = Array.isArray(deployment.versions) ? deployment.versions : [];
  const versionId = versions[0]?.version_id ?? versions[0]?.versionId;
  if (typeof versionId !== "string" || !versionId) throw new Error("Staging deployment evidence has no version ID");
  return Object.freeze({ workerName, sourceSha: sourceSha.toLowerCase(), deployTag, versionId, createdOn: deployment.created_on ?? deployment.createdOn ?? null });
}

async function main() {
  const path = resolve(process.argv[2] ?? ".wrangler/ai-staging/deployments.json");
  const value = JSON.parse(await readFile(path, "utf8"));
  const evidence = verifyAiStagingDeployment(value, {
    sourceSha: process.env.GITHUB_SHA,
    deployTag: process.env.STAGING_DEPLOY_TAG,
  });
  console.log(JSON.stringify(evidence));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Staging deployment verification failed: ${error.message}`);
    process.exitCode = 1;
  });
}

