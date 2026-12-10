import assert from "node:assert/strict";
import test from "node:test";
import { verifyAiStagingDeployment } from "../scripts/verify-ai-staging-deployment.mjs";

const sourceSha = "eeeeb641a2574c517948648c89ecaa53532a88f1";
const deployTag = `aip-staging-46899723466-1-${sourceSha}`;
const versionId = "01c30779-b02f-4ca4-8844-5b8f3af2a581";

function evidence() {
  return {
    deployments: [
      {
        created_on: "2026-12-02T14:19:40.704186Z",
        annotations: { "workers/message": "AIP-CD-SIMPLE-01 aip-staging-46899723466-1-eeee..." },
        versions: [{ version_id: versionId, percentage: 100 }],
      },
    ],
    versionEvidence: {
      versions: [
        {
          id: versionId,
          metadata: { created_on: "2026-12-02T14:19:40.704186Z" },
          annotations: { "workers/tag": deployTag },
        },
      ],
    },
  };
}

test("cross-checks the active deployment against full version tag metadata", () => {
  assert.deepEqual(verifyAiStagingDeployment(evidence(), { sourceSha, deployTag }), {
    workerName: "three-kingdoms-ai-staging",
    sourceSha,
    deployTag,
    versionId,
    createdOn: "2026-12-02T14:19:40.704186Z",
  });
});

test("rejects a version whose full tag does not match the current source", () => {
  const value = evidence();
  value.versionEvidence.versions[0].annotations["workers/tag"] = `${deployTag.slice(0, -1)}0`;
  assert.throws(() => verifyAiStagingDeployment(value, { sourceSha, deployTag }), /not bound/);
});
