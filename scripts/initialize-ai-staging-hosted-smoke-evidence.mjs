import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  createHostedSmokeEvidenceCapture,
  createStagingHostedSmokeEvidence,
} from "./ai-staging-hosted-evidence.mjs";

export async function initializeHostedSmokeEvidence({
  evidenceDir = process.env.STAGING_EVIDENCE_DIR ?? ".wrangler/ai-staging",
  sourceSha = process.env.GITHUB_SHA?.toLowerCase(),
  runId = process.env.GITHUB_RUN_ID,
  readFileImpl = readFile,
  writeFileImpl = writeFile,
  mkdirImpl = mkdir,
} = {}) {
  if (!/^[a-f0-9]{40}$/.test(sourceSha ?? "") || !/^\d{1,24}$/.test(runId ?? "")) {
    throw new Error("Exact source SHA and GitHub run ID are required for sanitized Staging evidence.");
  }
  const deployment = JSON.parse(await readFileImpl(`${evidenceDir}/deployment-evidence.json`, "utf8"));
  if (deployment.sourceSha !== sourceSha || deployment.workerName !== "three-kingdoms-ai-staging"
    || typeof deployment.versionId !== "string" || !/^[a-f0-9-]{36}$/i.test(deployment.versionId)) {
    throw new Error("Exact Staging deployment evidence is required before initializing the smoke record.");
  }
  const capture = createHostedSmokeEvidenceCapture();
  capture.runId = runId;
  const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture });
  await mkdirImpl(evidenceDir, { recursive: true });
  await writeFileImpl(`${evidenceDir}/normal-bot-game-smoke.json`, `${JSON.stringify(evidence, null, 2)}\n`);
  return evidence;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  initializeHostedSmokeEvidence().catch((error) => {
    console.error(error instanceof Error ? error.message.slice(0, 500) : "Staging smoke evidence initialization failed.");
    process.exitCode = 1;
  });
}
