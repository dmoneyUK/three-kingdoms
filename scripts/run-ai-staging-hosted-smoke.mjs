import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  captureHostedSmokeRecord,
  createHostedSmokeEvidenceCapture,
  createStagingHostedSmokeEvidence,
} from "./ai-staging-hosted-evidence.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const evidenceDir = process.env.STAGING_EVIDENCE_DIR ?? ".wrangler/ai-staging";
const evidencePath = `${evidenceDir}/normal-bot-game-smoke.json`;
const deployEvidencePath = `${evidenceDir}/deployment-evidence.json`;
const sourceSha = process.env.GITHUB_SHA?.toLowerCase();
const runId = process.env.GITHUB_RUN_ID;
const stagingUrl = process.env.STAGING_URL;
const smokeMaximumMs = 180_000;

function childResult(child) {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code: code ?? 1, signal }));
  });
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([childResult(child).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5_000))]);
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
}

async function main() {
  if (!/^[0-9a-f]{40}$/.test(sourceSha ?? "") || stagingUrl !== "https://three-kingdoms-ai-staging.dai-jinge.workers.dev") {
    throw new Error("Exact source SHA and the isolated AI Staging URL are required.");
  }
  const deployment = JSON.parse(await readFile(deployEvidencePath, "utf8"));
  if (deployment.sourceSha !== sourceSha || deployment.workerName !== "three-kingdoms-ai-staging"
    || typeof deployment.versionId !== "string" || !/^[0-9a-f-]{36}$/i.test(deployment.versionId)) {
    throw new Error("The active Staging version is not bound to the current source SHA.");
  }

  const capture = createHostedSmokeEvidenceCapture();
  capture.runId = runId;
  capture.sourceSha = sourceSha;
  capture.versionId = deployment.versionId;
  const child = spawn(process.execPath, ["--import", "tsx", "tests/api/four-bot-headless-integration.mjs", "--normal-bot-game"], {
    cwd: root,
    env: { ...process.env, GAME_TEST_URL: stagingUrl, STAGING_SOURCE_SHA: sourceSha,
      STAGING_RUN_ID: runId, STAGING_VERSION_ID: deployment.versionId },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let primaryFailure = null;
  let timeout = null;
  let timedOut = false;
  const readLines = (stream) => {
    let buffer = "";
    stream.on("data", (chunk) => {
      const text = chunk.toString();
      process.stdout.write(text);
      buffer += text;
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        captureHostedSmokeRecord(capture, buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
      }
      if (buffer.length > 16_000) buffer = "";
    });
    stream.on("end", () => { if (buffer.trim()) captureHostedSmokeRecord(capture, buffer); });
  };
  readLines(child.stdout);
  readLines(child.stderr);

  try {
    timeout = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, smokeMaximumMs);
    const result = await childResult(child);
    clearTimeout(timeout);
    timeout = null;
    if (timedOut) throw new Error(`Normal Staging Bot game smoke exceeded ${smokeMaximumMs}ms.`);
    if (result.code !== 0) throw new Error("Normal Staging Bot game smoke failed; see the bounded phase and progress records above.");
    if (!capture.roomCreated || !capture.smoke || capture.smoke.status !== "playing"
      || capture.smoke.humanSeatCount !== 1 || capture.smoke.botSeatCount !== 3
      || capture.smoke.selectedBotHeroes !== 3 || capture.smoke.heroSelectionCompleted !== true
      || capture.smoke.botGameActions < 1 || capture.smoke.botTurnHandoff !== true
      || capture.smoke.stableHumanDecision !== true || capture.smoke.privateIsolation !== true
      || capture.smoke.elapsedMs > smokeMaximumMs) {
      throw new Error("Normal Staging Bot game smoke did not meet its genuine-room, progression, handoff and privacy assertions.");
    }
    if (capture.sourceSha !== sourceSha || capture.runId !== runId || capture.versionId !== deployment.versionId
      || !capture.roomCorrelation) {
      throw new Error("Normal Staging smoke evidence is missing its exact run, source, version or room correlation.");
    }
    console.log(`Validated one ordinary human plus three-Bot game on Staging version ${deployment.versionId}.`);
  } catch (error) {
    primaryFailure = error;
    throw error;
  } finally {
    if (timeout) clearTimeout(timeout);
    await stopChild(child);
    const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture });
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(`Sanitized normal-game Staging evidence: ${evidencePath}`);
  }
  if (primaryFailure) throw primaryFailure;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message.slice(0, 1_000) : "AI Staging normal-game smoke failed.");
  process.exitCode = 1;
});
